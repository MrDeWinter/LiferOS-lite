// The social relay (vite-plugins/social/relay.mjs) at LiferOS's own address, /api/liferos/social/<action>, in the
// desktop suite. The hosted web build serves the same module at the same address (netlify/functions/social.mjs).

import { handleSocialAction, SocialError } from './social/relay.mjs';

const PREFIX = '/api/liferos/social/';
// A message's pictures travel base64-encoded in the request: up to four, each shrunk by the page first.
const MAX_BODY = 40 * 1024 * 1024;
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 120;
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

// A network's sign-in comes back to LiferOS's own address with a code. In a browser the window that was opened for it hands
// the code to the page that asked (postMessage). In the desktop app the sign-in opens in the person's own browser, which
// can't reach the app's window, so that page leaves the code here (oauth-result) and the app's window asks for it
// (oauth-wait). Only in memory, only for ten minutes, and only for what looks like LiferOS's own sign-in.
const returned = new Map(); // state -> { result, at }
const waiting = new Map(); // state -> [resolve]
const KEEP_MS = 10 * 60 * 1000;
const WAIT_MS = 25_000;

function leave(body) {
  const state = typeof body?.state === 'string' ? body.state.slice(0, 200) : '';
  if (!state.startsWith('liferos-social.')) return false;
  const result = { state, code: typeof body.code === 'string' ? body.code.slice(0, 2000) : undefined, error: typeof body.error === 'string' ? body.error.slice(0, 200) : undefined, error_description: typeof body.error_description === 'string' ? body.error_description.slice(0, 500) : undefined };
  for (const [key, entry] of returned) if (Date.now() - entry.at > KEEP_MS) returned.delete(key);
  if (returned.size > 20) returned.delete(returned.keys().next().value);
  const asking = waiting.get(state);
  if (asking?.length) {
    waiting.delete(state);
    for (const resolve of asking) resolve(result);
  } else returned.set(state, { result, at: Date.now() });
  return true;
}

function collect(body) {
  const state = typeof body?.state === 'string' ? body.state.slice(0, 200) : '';
  const have = returned.get(state);
  if (have) {
    returned.delete(state);
    return Promise.resolve(have.result);
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      waiting.set(state, (waiting.get(state) ?? []).filter((r) => r !== done));
      resolve(null);
    }, WAIT_MS);
    const done = (result) => {
      clearTimeout(timer);
      resolve(result);
    };
    waiting.set(state, [...(waiting.get(state) ?? []), done]);
  });
}

export function socialRelayPlugin() {
  return {
    name: 'liferos-social-relay',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith(PREFIX)) return next();
        const reply = (status, json) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify(json));
        };
        if (req.method !== 'POST') return reply(405, { error: 'Social requests are sent with POST.' });
        // Only LiferOS's own pages may use it (a site elsewhere can't make your browser call it).
        let sameOrigin = false;
        try {
          sameOrigin = Boolean(req.headers.origin) && new URL(req.headers.origin).host === req.headers.host;
        } catch {
          sameOrigin = false;
        }
        if (!sameOrigin) return reply(403, { error: 'Only LiferOS itself can use its social relay.' });
        if (tooMany(req.socket.remoteAddress ?? 'local')) return reply(429, { error: 'Too many social requests in a minute. Wait a moment.' });
        const action = req.url.slice(PREFIX.length).split('?')[0];
        let body;
        try {
          body = JSON.parse((await readBody(req)) || '{}');
        } catch (error) {
          return reply(error?.status === 413 ? 413 : 400, { error: error?.status === 413 ? 'That’s too much to send in one go.' : 'LiferOS sent the relay something it couldn’t read.' });
        }
        if (action === 'oauth-result') return leave(body) ? reply(200, { ok: true }) : reply(400, { error: 'That isn’t one of LiferOS’s sign-ins.' });
        if (action === 'oauth-wait') return reply(200, { result: await collect(body) });
        try {
          reply(200, await handleSocialAction(action, body));
        } catch (error) {
          if (error instanceof SocialError) return reply(error.status, { error: error.message });
          console.error('[social relay]', error);
          reply(500, { error: 'Something went wrong in LiferOS’s social relay.' });
        }
      });
    },
  };
}
