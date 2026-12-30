// The mail relay (vite-plugins/mail/relay.mjs) at LiferOS's own address, /api/liferos/mail/<action>,
// in the desktop suite. The hosted web build serves the same module at the same address.

import { handleMailAction, MAX_SEND_ATTACHMENT_BYTES } from './mail/relay.mjs';

const PREFIX = '/api/liferos/mail/';
// A sent email's files go up base64-encoded (about a third bigger), plus the text.
const MAX_BODY = Math.ceil(MAX_SEND_ATTACHMENT_BYTES * 1.4) + 1024 * 1024;
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 300;
const recent = new Map(); // address -> { at, count }

function tooMany(address) {
  const now = Date.now();
  const entry = recent.get(address);
  if (!entry || now - entry.at > WINDOW_MS) {
    recent.set(address, { at: now, count: 1 });
    return false;
  }
  entry.count += 1;
  return entry.count > MAX_PER_WINDOW;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('too big'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export function mailRelayPlugin() {
  return {
    name: 'liferos-mail-relay',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith(PREFIX)) return next();
        const reply = (status, json) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify(json));
        };
        if (req.method !== 'POST') return reply(405, { error: 'Mail requests are sent with POST.' });
        // Only LiferOS's own pages may use it (a site elsewhere can't make your browser call it).
        let sameOrigin = false;
        try {
          sameOrigin = Boolean(req.headers.origin) && new URL(req.headers.origin).host === req.headers.host;
        } catch {
          sameOrigin = false;
        }
        if (!sameOrigin) return reply(403, { error: 'Only LiferOS itself can use its mail relay.' });
        if (tooMany(req.socket.remoteAddress || 'unknown')) return reply(429, { error: 'Too many mail requests at once. Wait a minute and try again.' });

        let body;
        try {
          body = JSON.parse((await readBody(req)) || '{}');
        } catch (error) {
          return reply(error?.status === 413 ? 413 : 400, { error: error?.status === 413 ? 'That’s too much to send in one email.' : 'The mail request wasn’t readable.' });
        }
        const action = req.url.slice(PREFIX.length).split('?')[0];
        const result = await handleMailAction(action, body);
        if (result.binary) {
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/octet-stream');
          res.setHeader('Cache-Control', 'no-store');
          res.setHeader('X-Mail-File-Name', encodeURIComponent(result.name));
          res.setHeader('X-Mail-File-Type', result.type);
          res.end(result.binary);
          return;
        }
        reply(result.status, result.json);
      });
    },
  };
}
