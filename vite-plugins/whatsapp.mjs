// LiferOS's WhatsApp connector (vite-plugins/whatsapp/connector.mjs) at /api/liferos/whatsapp/<action>.
// Desktop suite only: WhatsApp is linked to this computer, so the web build has no such address and
// LiferOS says WhatsApp works in the desktop suite. Unlike the mail relay, the connector holds a
// signed-in link, so besides coming from LiferOS's own pages, requests must come from this computer
// (the dev server is also reachable from the home network, for the Relay app). Files are opened at
// /api/liferos/whatsapp/file (GET, for <img>, <video>, <audio> and downloads on LiferOS's own pages)
// and sent through /api/liferos/whatsapp/upload (the file itself as the request).

import fs from 'node:fs';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { fileNameOf, handleWhatsAppAction, mediaFileOf, sendFileFor, startWhatsApp, stopWhatsApp } from './whatsapp/connector.mjs';

const PREFIX = '/api/liferos/whatsapp/';
// The numbers of everyone in a big CRM fit easily.
const MAX_BODY = 1024 * 1024;
// A file sent from LiferOS (the same as the connector's limit).
const MAX_FILE = 100 * 1024 * 1024;
// Files a browser may show itself; anything else is downloaded, and nothing is shown as a page.
const INLINE = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'video/mp4', 'video/webm', 'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'application/pdf', 'text/plain']);

const bare = (address) => String(address ?? '').replace(/^::ffff:/, '');

/** The request came from this computer (its own browser), not from elsewhere on the network. */
function fromThisComputer(req) {
  const address = bare(req.socket.remoteAddress);
  if (!address) return false;
  if (address === '::1' || address.startsWith('127.')) return true;
  return Object.values(os.networkInterfaces())
    .flat()
    .some((i) => i && bare(i.address) === address);
}

function readRaw(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error('too big'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

const readBody = async (req) => (await readRaw(req, MAX_BODY)).toString('utf8');

/** A message's file, for LiferOS's own pages on this computer (fetched from WhatsApp the first time). */
async function serveFile(req, res, query, reply) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return reply(405, { error: 'Files are opened with GET.' });
  // Browsers say where a request comes from: only LiferOS's own pages may open these.
  if (req.headers['sec-fetch-site'] !== 'same-origin') return reply(403, { error: 'Only LiferOS itself can open WhatsApp files.' });
  if (!fromThisComputer(req)) return reply(403, { error: 'WhatsApp files open in LiferOS on the computer WhatsApp is linked to.' });
  let found;
  try {
    found = await mediaFileOf(query.get('person'), query.get('id'));
  } catch (error) {
    return reply(error?.status ?? 500, { error: error?.plain ? error.message : 'The file couldn’t be opened.' });
  }
  const { file, entry } = found;
  const size = fs.statSync(file).size;
  const inline = query.get('download') !== '1' && INLINE.has(entry.type);
  res.setHeader('Content-Type', inline ? entry.type : 'application/octet-stream');
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(fileNameOf(entry))}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (entry.type === 'text/plain') res.setHeader('Content-Security-Policy', 'sandbox');
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.setHeader('Accept-Ranges', 'bytes');
  // Part of it, for voice notes and videos the browser skips through.
  let start = 0;
  let end = size - 1;
  const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ''));
  if (range && (range[1] || range[2])) {
    if (range[1]) {
      start = Number(range[1]);
      if (range[2]) end = Math.min(Number(range[2]), size - 1);
    } else start = Math.max(0, size - Number(range[2]));
    if (start > end) {
      res.statusCode = 416;
      res.setHeader('Content-Range', `bytes */${size}`);
      return res.end();
    }
    res.statusCode = 206;
    res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
  } else res.statusCode = 200;
  res.setHeader('Content-Length', String(end - start + 1));
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file, { start, end }).pipe(res);
}

/** A file to send, as the request itself (its name, the number and the words in the address). */
async function receiveFile(req, query, reply) {
  if (req.method !== 'POST') return reply(405, { error: 'Files are sent with POST.' });
  if (Number(req.headers['content-length']) > MAX_FILE) return reply(413, { error: 'That file is too big to send through LiferOS (100 MB at most). Send it with WhatsApp on your phone.' });
  let data;
  try {
    data = await readRaw(req, MAX_FILE);
  } catch (error) {
    return reply(error?.status === 413 ? 413 : 400, { error: error?.status === 413 ? 'That file is too big to send through LiferOS (100 MB at most).' : 'The file didn’t arrive whole. Try again.' });
  }
  try {
    const item = await sendFileFor(query.get('person'), query.get('number'), { data, type: req.headers['content-type'], name: query.get('name'), caption: query.get('caption') });
    return reply(200, { item });
  } catch (error) {
    return reply(error?.status ?? 500, { error: error?.plain ? error.message : 'WhatsApp didn’t take the file. Try again in a moment.' });
  }
}

export function whatsappPlugin() {
  return {
    name: 'liferos-whatsapp',
    configureServer(server) {
      // LIFEROS_WHATSAPP_STANDIN (tests only): a module whose makeSocket (and downloadMedia) stand in for WhatsApp.
      const standIn = process.env.LIFEROS_WHATSAPP_STANDIN;
      void (async () => {
        const module = standIn ? await import(pathToFileURL(standIn).href) : {};
        await startWhatsApp({ port: server.config.server.port ?? null, makeSocket: module.makeSocket, downloadMedia: module.downloadMedia });
      })();
      server.httpServer?.once('close', () => void stopWhatsApp());
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith(PREFIX)) return next();
        const reply = (status, json) => {
          if (res.writableEnded) return;
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify(json));
        };
        const action = req.url.slice(PREFIX.length).split('?')[0];
        const query = new URL(req.url, 'http://liferos.local').searchParams;
        if (action === 'file') return void serveFile(req, res, query, reply);
        if (req.method !== 'POST') return reply(405, { error: 'WhatsApp requests are sent with POST.' });
        let sameOrigin = false;
        try {
          sameOrigin = Boolean(req.headers.origin) && new URL(req.headers.origin).host === req.headers.host;
        } catch {
          sameOrigin = false;
        }
        if (!sameOrigin) return reply(403, { error: 'Only LiferOS itself can use its WhatsApp connection.' });
        if (!fromThisComputer(req)) return reply(403, { error: 'WhatsApp is linked to the computer LiferOS runs on: open LiferOS there to use it.' });
        if (action === 'upload') return void receiveFile(req, query, reply);
        let body;
        try {
          body = JSON.parse((await readBody(req)) || '{}');
        } catch (error) {
          return reply(error?.status === 413 ? 413 : 400, { error: 'The WhatsApp request wasn’t readable.' });
        }
        const result = await handleWhatsAppAction(action, body);
        reply(result.status, result.json);
      });
    },
  };
}
