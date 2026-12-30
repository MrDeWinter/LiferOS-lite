// Investigations' look-ups (vite-plugins/osint/relay.mjs) at LiferOS's own address, /api/liferos/osint/<action>, in the
// desktop suite. The hosted web build serves the same module at the same address (netlify/functions/osint.mjs).

import { handleOsintAction, OsintError } from './osint/relay.mjs';

const PREFIX = '/api/liferos/osint/';
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 60;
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
      if (size > 64 * 1024) {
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

export function osintRelayPlugin() {
  return {
    name: 'liferos-osint-relay',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith(PREFIX)) return next();
        const reply = (status, json) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify(json));
        };
        if (req.method !== 'POST') return reply(405, { error: 'Look-ups are sent with POST.' });
        // Only LiferOS's own pages may use it (a site elsewhere can't make your browser call it).
        let sameOrigin = false;
        try {
          sameOrigin = Boolean(req.headers.origin) && new URL(req.headers.origin).host === req.headers.host;
        } catch {
          sameOrigin = false;
        }
        if (!sameOrigin) return reply(403, { error: 'Only LiferOS itself can use its look-ups.' });
        if (tooMany(req.socket.remoteAddress ?? 'local')) return reply(429, { error: 'Too many look-ups in a minute. Wait a moment.' });
        let body;
        try {
          body = JSON.parse((await readBody(req)) || '{}');
        } catch (error) {
          return reply(error?.status === 413 ? 413 : 400, { error: error?.status === 413 ? 'That’s too much to send in one go.' : 'LiferOS sent the look-up something it couldn’t read.' });
        }
        try {
          reply(200, await handleOsintAction(req.url.slice(PREFIX.length).split('?')[0], body));
        } catch (error) {
          if (error instanceof OsintError) return reply(error.status, { error: error.message });
          console.error('[osint relay]', error);
          reply(500, { error: 'Something went wrong in LiferOS’s look-ups.' });
        }
      });
    },
  };
}
