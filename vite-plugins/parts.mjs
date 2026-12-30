// The desktop app's downloadable parts: The Business and Automation, each downloaded when the person switches it on
// (Stage B) and kept in %LOCALAPPDATA%\LiferOS\parts\<part> (LIFEROS_PARTS_DIR for tests).
//
// Which download belongs to this version of the app is in desktop/parts.json, written by the release
// (scripts/desktop-release.mjs): each part's key (a fingerprint of what's in it), its address on GitHub, its SHA-256 and
// size. A part is ready when its folder's part.json has that key; a newer key is offered as an update.
//
//   GET  /api/liferos/parts/status            every part: not set up, downloading (how far), setting up, ready,
//                                             an update waiting, or what went wrong
//   POST /api/liferos/parts/install {name}    download, check, unpack, then start LiferOS's server again
//
// From LiferOS's own pages only. In development (no LIFEROS_DESKTOP), the parts are this repository's own core/ folders
// and always ready.

import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import yauzl from 'yauzl';

export const PARTS_DIR = process.env.LIFEROS_PARTS_DIR ? path.resolve(process.env.LIFEROS_PARTS_DIR) : path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local'), 'LiferOS', 'parts');
const CATALOG = process.env.LIFEROS_PARTS_CATALOG ?? path.join(import.meta.dirname, '..', 'desktop', 'parts.json');

export const PART_LABELS = { business: 'The Business', automation: 'Automation' };

/** What the person needs to know about each part, before it's downloaded. */
const PART_ABOUT = {
  business: 'Your AI workforce: The Company, agent chat, the Career coach, the Mail assistant, Odin’s analyses and the journal companion.',
  automation: 'Workflows that run by themselves, connecting hundreds of apps.',
};

const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};

/** This release's parts (desktop/parts.json): name -> { key, url, sha256, size }. */
const catalog = () => readJson(CATALOG)?.parts ?? {};
const installedKey = (name) => readJson(path.join(PARTS_DIR, name, 'part.json'))?.key ?? null;

/** Where a part's things are, once it's set up: what desktop/server.mjs points the services at. */
export function partEnvironment() {
  const env = {};
  // The installed app has no other copy: a part that isn't set up points at its own (missing) folder, so the plugin
  // says it isn't set up rather than looking anywhere else.
  if (process.env.LIFEROS_DESKTOP) {
    env.LIFEROS_PAPERCLIP_ROOT = path.join(PARTS_DIR, 'business', 'paperclip');
    env.LIFEROS_ACTIVEPIECES_ROOT = path.join(PARTS_DIR, 'automation', 'activepieces');
  }
  if (installedKey('business')) {
    env.LIFEROS_PAPERCLIP_ROOT = path.join(PARTS_DIR, 'business', 'paperclip');
    env.LIFEROS_PAPERCLIP_NODE = path.join(PARTS_DIR, 'business', 'node', 'node.exe');
  }
  if (installedKey('automation')) {
    env.LIFEROS_ACTIVEPIECES_ROOT = path.join(PARTS_DIR, 'automation', 'activepieces');
    env.LIFEROS_ACTIVEPIECES_NODE = path.join(PARTS_DIR, 'automation', 'node', 'node.exe');
    env.LIFEROS_ACTIVEPIECES_DENO = path.join(PARTS_DIR, 'automation', 'deno', 'deno.exe');
  }
  return env;
}

const jobs = new Map(); // name -> { state, received, size, message }

function status() {
  const offered = catalog();
  return Object.keys(PART_LABELS).map((name) => {
    const want = offered[name];
    const have = installedKey(name);
    const job = jobs.get(name);
    const base = { name, label: PART_LABELS[name], about: PART_ABOUT[name], size: want?.size ?? null };
    if (job && job.state !== 'done') return { ...base, ...job };
    if (!want) return { ...base, state: have ? 'ready' : 'unavailable', message: have ? null : 'This version of the desktop app doesn’t have it yet.' };
    if (!have) return { ...base, state: 'not-installed' };
    return { ...base, state: have === want.key ? 'ready' : 'update' };
  });
}

/**
 * Unpacks a zip into `into`, file by file (yauzl). Windows' own tar skipped entries it couldn't read in Automation's
 * part; Node also handles paths longer than Windows' old 260-character limit, which a part's node_modules has.
 */
function unzip(zip, into) {
  const root = path.resolve(into);
  return new Promise((resolve, reject) => {
    yauzl.open(zip, { lazyEntries: true, autoClose: true }, (openError, file) => {
      if (openError) return reject(openError);
      let files = 0;
      const fail = (error) => {
        file.close();
        reject(error);
      };
      file.on('error', fail);
      file.on('end', () => resolve(files));
      file.on('entry', (entry) => {
        const name = entry.fileName.replace(/^\.\//, '');
        const target = path.resolve(root, name);
        if (target !== root && !target.startsWith(root + path.sep)) return fail(new Error(`The download has a file outside its folder (${entry.fileName}).`));
        if (!name || name.endsWith('/')) {
          fs.mkdirSync(target, { recursive: true });
          return file.readEntry();
        }
        fs.mkdirSync(path.dirname(target), { recursive: true });
        file.openReadStream(entry, (streamError, stream) => {
          if (streamError) return fail(streamError);
          const out = fs.createWriteStream(target);
          stream.on('error', fail);
          out.on('error', fail);
          out.on('finish', () => {
            files++;
            file.readEntry();
          });
          stream.pipe(out);
        });
      });
      file.readEntry();
    });
  });
}

/**
 * Stops what runs from a part's folder (its Node.js, its database), so an update can replace the folder: Windows won't
 * move or delete a program that's running. Only processes whose program is inside that folder are touched.
 */
function stopPartProcesses(name) {
  const folder = path.join(PARTS_DIR, name);
  if (!fs.existsSync(folder)) return Promise.resolve();
  const script = [
    '$folder = $env:LIFEROS_PART_FOLDER.TrimEnd("\\") + "\\"',
    'foreach ($round in 1..3) {',
    '  $mine = Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($folder, [System.StringComparison]::OrdinalIgnoreCase) }',
    '  if (-not $mine) { break }',
    '  foreach ($p in $mine) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }',
    '  Start-Sleep -Milliseconds 700',
    '}',
  ].join('\n');
  return new Promise((resolve) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, stdio: 'ignore', env: { ...process.env, LIFEROS_PART_FOLDER: folder } });
    child.on('error', () => resolve());
    child.on('exit', () => resolve());
  });
}

async function install(name, restart) {
  const want = catalog()[name];
  if (!want) throw new Error('This version of the desktop app doesn’t have it.');
  const job = { state: 'downloading', received: 0, size: want.size, message: null };
  jobs.set(name, job);
  fs.mkdirSync(PARTS_DIR, { recursive: true });
  const download = path.join(PARTS_DIR, `${name}.download`);
  const fresh = path.join(PARTS_DIR, `${name}.new`);
  try {
    // 1. Download, hashing as it comes (a test installer's parts are files on this computer: file: addresses).
    let source;
    if (want.url.startsWith('file:')) source = fs.createReadStream(new URL(want.url));
    else {
      const response = await fetch(want.url, { redirect: 'follow' });
      if (!response.ok || !response.body) throw new Error(`GitHub answered ${response.status}`);
      source = response.body;
    }
    const hash = createHash('sha256');
    const out = fs.createWriteStream(download);
    for await (const chunk of source) {
      hash.update(chunk);
      job.received += chunk.length;
      if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
    }
    await new Promise((resolve, reject) => out.end((error) => (error ? reject(error) : resolve())));
    if (hash.digest('hex') !== want.sha256) throw new Error('The download was damaged on the way (its checksum didn’t match). Try again.');

    // 2. Unpack next to the current one, check it, then swap.
    job.state = 'installing';
    fs.rmSync(fresh, { recursive: true, force: true });
    await unzip(download, fresh);
    if (readJson(path.join(fresh, 'part.json'))?.key !== want.key) throw new Error('The download isn’t the part this app expects.');
    const current = path.join(PARTS_DIR, name);
    const old = path.join(PARTS_DIR, `${name}.old`);
    await stopPartProcesses(name);
    fs.rmSync(old, { recursive: true, force: true });
    if (fs.existsSync(current)) fs.renameSync(current, old);
    fs.renameSync(fresh, current);
    fs.rmSync(old, { recursive: true, force: true });
    fs.rmSync(download, { force: true });
    job.state = 'done';
    // 3. LiferOS's server starts again with the part in place (desktop/server.mjs reads partEnvironment()).
    setTimeout(restart, 500);
  } catch (error) {
    Object.assign(job, { state: 'failed', message: error instanceof Error ? error.message : String(error) });
    fs.rmSync(download, { force: true });
    fs.rmSync(fresh, { recursive: true, force: true });
  }
}

/** For tests: unpacks a part's zip as the app does; answers how many files. */
export const unzipForTest = unzip;

export function partsPlugin() {
  return {
    name: 'liferos-parts',
    configureServer(server) {
      const desktop = Boolean(process.env.LIFEROS_DESKTOP);
      const reply = (res, code, value) => {
        res.statusCode = code;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify(value));
      };
      server.middlewares.use('/api/liferos/parts', (req, res) => {
        let sameOrigin = false;
        try {
          // Browsers send no Origin on a same-site GET, so status may come without one; installing never does.
          sameOrigin = req.headers.origin ? new URL(req.headers.origin).host === req.headers.host : req.method === 'GET';
        } catch {
          sameOrigin = false;
        }
        if (!sameOrigin) return reply(res, 403, { error: 'Only LiferOS itself can set up its parts.' });
        const action = (req.url ?? '/').split('?')[0].replace(/^\//, '');
        if (action === 'status' && req.method === 'GET') {
          return reply(res, 200, { desktop, parts: desktop ? status() : Object.keys(PART_LABELS).map((name) => ({ name, label: PART_LABELS[name], about: PART_ABOUT[name], state: 'built-in' })) });
        }
        if (action === 'install' && req.method === 'POST') {
          if (!desktop) return reply(res, 400, { error: 'In development the parts are this folder’s own.' });
          let body = '';
          req.on('data', (chunk) => (body += chunk));
          req.on('end', () => {
            let name;
            try {
              name = JSON.parse(body || '{}').name;
            } catch {
              name = null;
            }
            if (!PART_LABELS[name]) return reply(res, 400, { error: 'Which part?' });
            const running = jobs.get(name);
            if (running && ['downloading', 'installing'].includes(running.state)) return reply(res, 200, { started: false });
            void install(name, () => server.restart());
            reply(res, 200, { started: true });
          });
          return;
        }
        reply(res, 404, { error: 'Unknown request.' });
      });
    },
  };
}
