import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

/**
 * The voices' models, kept on this computer (Whisper to listen, Kokoro to speak: src/lib/odin/speechWorker.ts). The
 * browser's own cache kept the small files but quietly refused Whisper's 1.3 GB encoder, so every start downloaded it
 * again for minutes. Here each file comes from Hugging Face once, is written to disk whole (a `.part` file renamed when
 * complete), and is served from there afterwards; the speech worker asks LiferOS instead of Hugging Face
 * (transformers.js' `remoteHost`). Settings asks for a voice's files as soon as it's chosen (`fetch`), so the first
 * talk doesn't wait either.
 *
 *   GET  /api/liferos/models/<owner>/<model>/resolve/main/<file>   a model's file (downloaded first when it isn't here)
 *   GET  /api/liferos/models/status?files=<model>:<file>,…         which files are here, and a download going on
 *   POST /api/liferos/models/fetch  { files: ['<model>:<file>', …] }  downloads them in the background, one at a time
 *
 * Only Hugging Face, only the models LiferOS's voices use, and only for LiferOS's own pages on this computer.
 * LIFEROS_MODELS_DIR points elsewhere (tests).
 */

const DIR = process.env.LIFEROS_MODELS_DIR || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.liferos'), 'LiferOS', 'models');
const PREFIX = '/api/liferos/models/';
/** The models LiferOS's voices use: nothing else is fetched. */
const MODELS = new Set(['onnx-community/whisper-large-v3-turbo', 'onnx-community/whisper-base', 'onnx-community/Kokoro-82M-v1.0-ONNX']);
const FILE = /^[\w.-]+(\/[\w.-]+)*$/;

const bare = (address) => String(address ?? '').replace(/^::ffff:/, '');

/** A request from this computer itself (not the home network, nor Tailscale). */
function fromThisComputer(req) {
  const address = bare(req.socket.remoteAddress);
  if (address === '::1' || address.startsWith('127.')) return true;
  return Object.values(os.networkInterfaces())
    .flat()
    .some((i) => i && bare(i.address) === address && !/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(address));
}

/** LiferOS's own pages and workers (a cross-site page can't make the browser say same-origin). */
const ownPage = (req) => !req.headers['sec-fetch-site'] || req.headers['sec-fetch-site'] === 'same-origin';

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(body));
}

/** "<model>:<file>" (or a model and a file) checked against what LiferOS's voices use; null when it isn't one. */
function fileOf(model, file) {
  if (!MODELS.has(model) || !FILE.test(file) || file.split('/').includes('..')) return null;
  return { model, file, key: `${model}:${file}`, dest: path.join(DIR, ...model.split('/'), ...file.split('/')) };
}
const fromKey = (key) => {
  const at = String(key ?? '').lastIndexOf(':');
  return at > 0 ? fileOf(key.slice(0, at), key.slice(at + 1)) : null;
};

const sizeOf = (dest) => {
  try {
    return fs.statSync(dest).size;
  } catch {
    return null;
  }
};

/** Downloads going on, by file: how far, and when they're done. */
const downloads = new Map();

/**
 * Gets one file from Hugging Face onto disk (once, however many ask). `onStart` gets the size and `onChunk` each
 * piece as it comes, for the request that started it, so its progress shows while it downloads.
 */
function download(f, { onStart, onChunk } = {}) {
  const going = downloads.get(f.key);
  if (going) return going.done;
  const state = { loaded: 0, total: 0, done: null };
  state.done = (async () => {
    const response = await fetch(`https://huggingface.co/${f.model}/resolve/main/${f.file}`, { headers: { 'user-agent': 'LiferOS (voices on this computer)' } });
    // A file a model doesn't have (transformers.js asks for some that are optional) is said as not found.
    if (response.status === 404) throw Object.assign(new Error(`${f.model} has no ${f.file}.`), { status: 404 });
    if (!response.ok || !response.body) throw new Error(`Hugging Face answered ${response.status} for ${f.file}.`);
    state.total = Number(response.headers.get('content-length')) || 0;
    onStart?.(state.total);
    fs.mkdirSync(path.dirname(f.dest), { recursive: true });
    const part = `${f.dest}.part`;
    const out = fs.createWriteStream(part);
    try {
      for await (const chunk of Readable.fromWeb(response.body)) {
        state.loaded += chunk.length;
        onChunk?.(chunk);
        if (!out.write(chunk)) await new Promise((resolve) => out.once('drain', resolve));
      }
      await new Promise((resolve, reject) => out.end((error) => (error ? reject(error) : resolve())));
      if (state.total && state.loaded !== state.total) throw new Error(`${f.file} came in incomplete.`);
      fs.renameSync(part, f.dest);
    } catch (error) {
      out.destroy();
      fs.rmSync(part, { force: true });
      throw error;
    }
  })().finally(() => downloads.delete(f.key));
  downloads.set(f.key, state);
  return state.done;
}

/** Serves a model's file: from disk, or straight from its download (the first to ask), or once it's on disk. */
async function serve(req, res, f) {
  const typeOf = (file) => (file.endsWith('.json') ? 'application/json' : 'application/octet-stream');
  const fromDisk = () => {
    res.statusCode = 200;
    res.setHeader('content-type', typeOf(f.file));
    res.setHeader('content-length', String(sizeOf(f.dest)));
    res.setHeader('cache-control', 'no-store');
    fs.createReadStream(f.dest).pipe(res);
  };
  if (sizeOf(f.dest) !== null) return fromDisk();
  if (downloads.has(f.key)) {
    await downloads.get(f.key).done;
    return fromDisk();
  }
  let started = false;
  await download(f, {
    onStart: (total) => {
      started = true;
      res.statusCode = 200;
      res.setHeader('content-type', typeOf(f.file));
      if (total) res.setHeader('content-length', String(total));
      res.setHeader('cache-control', 'no-store');
    },
    onChunk: (chunk) => res.write(chunk),
  }).catch((error) => {
    if (started) res.destroy(error);
    throw error;
  });
  res.end();
}

/** Which of these files are here, and how far a download of any of them has got. */
function status(keys) {
  const files = keys.map(fromKey).filter(Boolean);
  const here = files.filter((f) => sizeOf(f.dest) !== null);
  const going = files.map((f) => downloads.get(f.key)).filter(Boolean);
  return {
    files: files.length,
    here: here.length,
    bytesHere: here.reduce((n, f) => n + (sizeOf(f.dest) ?? 0), 0),
    downloading: going.length ? { loaded: going.reduce((n, d) => n + d.loaded, 0), total: going.reduce((n, d) => n + d.total, 0) } : null,
    queued: queue.length,
    ...(lastProblem ? { problem: lastProblem } : {}),
  };
}

/** Files asked for in the background, fetched one at a time. */
const queue = [];
let running = false;
let lastProblem = null;
async function drain() {
  if (running) return;
  running = true;
  lastProblem = null;
  try {
    while (queue.length) {
      const f = queue.shift();
      if (sizeOf(f.dest) !== null) continue;
      await download(f).catch((error) => {
        if (error?.status !== 404) lastProblem = error instanceof Error ? error.message : String(error);
      });
    }
  } finally {
    running = false;
  }
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 64 * 1024) throw new Error('Too much asked at once.');
    chunks.push(chunk);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
}

export function modelsPlugin() {
  return {
    name: 'liferos-models',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? '', 'http://localhost');
        if (!url.pathname.startsWith(PREFIX)) return next();
        if (!fromThisComputer(req) || !ownPage(req)) return send(res, 403, { error: 'Only LiferOS on this computer may use its voices’ files.' });
        const rest = decodeURIComponent(url.pathname.slice(PREFIX.length));
        try {
          if (rest === 'status' && req.method === 'GET') return send(res, 200, status((url.searchParams.get('files') ?? '').split(',').filter(Boolean)));
          if (rest === 'fetch' && req.method === 'POST') {
            const asked = (await readJson(req)).files;
            const keys = Array.isArray(asked) ? asked.map(String).slice(0, 40) : [];
            for (const f of keys.map(fromKey).filter(Boolean)) if (sizeOf(f.dest) === null && !queue.some((q) => q.key === f.key)) queue.push(f);
            void drain();
            return send(res, 200, status(keys));
          }
          const m = /^([\w.-]+\/[\w.-]+)\/resolve\/[\w.-]+\/(.+)$/.exec(rest);
          const f = m ? fileOf(m[1], m[2]) : null;
          if (!f || req.method !== 'GET') return send(res, 404, { error: 'LiferOS doesn’t keep that file.' });
          await serve(req, res, f);
        } catch (error) {
          if (!res.headersSent) send(res, error?.status === 404 ? 404 : 502, { error: error instanceof Error ? error.message : String(error) });
        }
      });
    },
  };
}
