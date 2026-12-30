// The Google relay (vite-plugins/google/relay.mjs) at LiferOS's own address, /api/liferos/google/<action>, in the
// desktop suite. The website serves the same module at the same address (netlify/functions/google.mjs). The sign-in's
// answer comes back through the social relay's door (oauth-result / oauth-wait), since its state is LiferOS's own.

import { GoogleError, handleGoogleAction } from './google/relay.mjs';

const PREFIX = '/api/liferos/google/';
// A page sent to Google Docs travels whole (as a Word file, in base64).
const MAX_BODY = 20 * 1024 * 1024;
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 240;
const recent = new Map();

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

export function googleRelayPlugin() {
  return {
    name: 'liferos-google-relay',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith(PREFIX)) return next();
        const reply = (status, json) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify(json));
        };
        if (req.method !== 'POST') return reply(405, { error: 'Google requests are sent with POST.' });
        let sameOrigin = false;
        try {
          sameOrigin = Boolean(req.headers.origin) && new URL(req.headers.origin).host === req.headers.host;
        } catch {
          sameOrigin = false;
        }
        if (!sameOrigin) return reply(403, { error: 'Only LiferOS itself can use its Google relay.' });
        if (tooMany(req.socket.remoteAddress ?? 'local')) return reply(429, { error: 'Too many Google requests in a minute. Wait a moment.' });
        const action = req.url.slice(PREFIX.length).split('?')[0];
        let body;
        try {
          body = JSON.parse((await readBody(req)) || '{}');
        } catch (error) {
          return reply(error?.status === 413 ? 413 : 400, { error: error?.status === 413 ? 'That’s too much to send in one go.' : 'LiferOS sent the relay something it couldn’t read.' });
        }
        try {
          reply(200, await handleGoogleAction(action, body));
        } catch (error) {
          if (error instanceof GoogleError) return reply(error.status, { error: error.message });
          console.error('[google relay]', error);
          reply(500, { error: 'Something went wrong in LiferOS’s Google relay.' });
        }
      });
    },
  };
}
