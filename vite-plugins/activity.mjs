// The Temple's time on this computer (vite-plugins/activity/watcher.mjs) at /api/liferos/activity/<action>.
// Desktop suite only, and Windows for now: the watch sees the windows of the computer LiferOS runs on, so the
// web build has no such address and the Temple says it's counted in the desktop suite. Requests come from
// LiferOS's own pages on this computer only (window titles never leave it, not even to the home network).

import os from 'node:os';
import { handleActivity, startActivity, stopActivity } from './activity/watcher.mjs';

const PREFIX = '/api/liferos/activity/';
const MAX_BODY = 64 * 1024;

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

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > MAX_BODY) {
        reject(new Error('too big'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(body || '{}'));
      } catch {
        resolve({});
      }
    });
    req.on('error', reject);
  });
}

export function activityPlugin() {
  return {
    name: 'liferos-activity',
    configureServer(server) {
      startActivity();
      server.httpServer?.once('close', () => void stopActivity());
      server.middlewares.use(async (req, res, next) => {
        const route = req.url?.split('?')[0] ?? '';
        if (!route.startsWith(PREFIX)) return next();
        const reply = (status, json) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify(json));
        };
        if (req.method !== 'POST') return reply(405, { error: 'The watch is asked with POST.' });
        let sameOrigin = false;
        try {
          sameOrigin = Boolean(req.headers.origin) && new URL(req.headers.origin).host === req.headers.host;
        } catch {
          sameOrigin = false;
        }
        if (!sameOrigin) return reply(403, { error: 'Only LiferOS itself can ask about time on this computer.' });
        if (!fromThisComputer(req)) return reply(403, { error: 'Time on this computer is only shown on this computer.' });
        let body;
        try {
          body = await readBody(req);
        } catch {
          return reply(400, { error: 'That request wasn’t readable.' });
        }
        try {
          const result = await handleActivity(route.slice(PREFIX.length), body);
          reply(result.status, result.json);
        } catch (error) {
          reply(500, { error: `The watch couldn’t answer: ${error instanceof Error ? error.message : String(error)}` });
        }
      });
    },
  };
}
