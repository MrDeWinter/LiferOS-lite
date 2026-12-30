// LiferOS's side of LiferCompanion, the Android app that was Relay (vite-plugins/relay/server.mjs), in the
// desktop suite:
//   GET  /relay/setup               the page the pairing code opens on the phone
//   GET  /relay/update              the page for installing the newest LiferCompanion by hand, over an old one
//   GET  /relay/version             which LiferCompanion this computer hands out
//   GET  /relay/LiferCompanion.apk  the app itself (built by npm run relay:build, or Settings → Phone); also at
//                                   /relay/LiferOS-Relay.apk, where Relays from before the rename fetch updates
//   POST /api/liferos/relay/phone   the phone: everything sealed with its own key
//   POST /api/liferos/relay/<x>     LiferOS's pages, on this computer only
// Building it from Settings runs scripts/relay-build.mjs in a hidden console (background.mjs), so Gradle and
// Java never open a window.
//
// From any other device (a phone on the home Wi-Fi, or away from home through Tailscale), this computer answers
// only those: networkGuardPlugin turns away everything else that doesn't come from this computer itself, so the
// home network, a café's Wi-Fi and the tailnet reach LiferCompanion's door and nothing more of LiferOS.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APK_FILE, RELAY_DIR, handlePageAction, handlePhone, setupPage, startRelay, updatePage } from './relay/server.mjs';
import { isTailnetAddress } from './relay/tailscale.mjs';
import { startInBackground } from './background.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BUILD_SCRIPT = path.join(ROOT, 'scripts', 'relay-build.mjs');
const PAGE_PREFIX = '/api/liferos/relay/';
const PAGE_BODY = 1024 * 1024;
// A window's answer to the phone can carry a picture or a file (an email's, a card's).
const ANSWER_BODY = 8 * 1024 * 1024;
// A phone catching up after days away sends many texts at once.
const PHONE_BODY = 8 * 1024 * 1024;

const bare = (address) => String(address ?? '').replace(/^::ffff:/, '');
const APK_PATHS = new Set(['/relay/LiferCompanion.apk', '/relay/LiferOS-Relay.apk']);
/** What another device (a phone, at home or through Tailscale) may reach. */
const PHONE_PATHS = new Set(['/relay/setup', '/relay/update', '/relay/version', ...APK_PATHS, `${PAGE_PREFIX}phone`]);

/** Whether a request came in on this computer's Tailscale address (from a device on the tailnet). */
export const throughTailscale = (req) => isTailnetAddress(req.socket?.localAddress);

/**
 * Whether a request came from this computer itself: loopback, or one of this computer's own addresses (a page
 * opened at its home-network address). A request through Tailscale never counts, whoever sent it.
 */
export function fromThisComputer(req) {
  if (throughTailscale(req)) return false;
  const address = bare(req.socket?.remoteAddress);
  if (!address) return false;
  if (address === '::1' || address.startsWith('127.')) return true;
  return Object.values(os.networkInterfaces())
    .flat()
    .some((i) => i && bare(i.address) === address);
}

/**
 * Comes first among LiferOS's plugins: a request from any other device reaches only LiferCompanion's door
 * (above), never LiferOS's pages, modules, server parts, The Business behind `/api` (which trusts every request
 * as its admin), or the live-reload connection. LiferOS listens on every address so phones can reach that door
 * over the home Wi-Fi; on a café's Wi-Fi the same door is all anyone nearby finds.
 */
export function networkGuardPlugin() {
  return {
    name: 'liferos-network-guard',
    enforce: 'pre',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (fromThisComputer(req)) return next();
        const url = req.url?.split('?')[0] ?? '';
        if (PHONE_PATHS.has(url)) return next();
        res.statusCode = 403;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end('LiferOS answers only on this computer. Other devices reach only LiferCompanion’s door; elsewhere, use the LiferOS website.');
      });
      server.httpServer?.prependListener('upgrade', (req, socket) => {
        if (!fromThisComputer(req)) socket.destroy();
      });
    },
  };
}

function readBody(req, limit) {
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
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const isAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
};

/** Builds Relay in a hidden console and answers when it's done (the script writes how it went). */
function buildInBackground() {
  return new Promise((resolve, reject) => {
    const resultFile = path.join(RELAY_DIR, 'build.json');
    const logFile = path.join(RELAY_DIR, 'build.log');
    fs.mkdirSync(RELAY_DIR, { recursive: true });
    fs.rmSync(resultFile, { force: true });
    fs.writeFileSync(logFile, '');
    let pid;
    try {
      pid = startInBackground({ command: process.execPath, args: [BUILD_SCRIPT], cwd: ROOT, env: process.env, logFile });
    } catch (error) {
      reject(error);
      return;
    }
    const timer = setInterval(() => {
      if (isAlive(pid)) return;
      clearInterval(timer);
      let outcome = null;
      try {
        outcome = JSON.parse(fs.readFileSync(resultFile, 'utf8'));
      } catch {
        outcome = null;
      }
      if (outcome?.ok) resolve();
      else reject(new Error(outcome?.problem ?? 'The build stopped. Its log is in ~/.liferos/relay/build.log.'));
    }, 2000);
  });
}

export function relayPlugin() {
  return {
    name: 'liferos-relay',
    configureServer(server) {
      startRelay({ port: server.config.server.port ?? null, build: buildInBackground });
      server.middlewares.use(async (req, res, next) => {
        const url = req.url?.split('?')[0] ?? '';
        if (!url.startsWith('/relay/') && !url.startsWith(PAGE_PREFIX)) return next();
        const reply = (status, json) => {
          if (res.writableEnded) return;
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify(json));
        };

        // What the phone's browser opens.
        if (req.method === 'GET' && (url === '/relay/setup' || url === '/relay/update')) {
          res.statusCode = 200;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.setHeader('Referrer-Policy', 'no-referrer');
          return res.end(url === '/relay/setup' ? setupPage() : updatePage());
        }
        if (req.method === 'GET' && url === '/relay/version') {
          try {
            return reply(200, JSON.parse(fs.readFileSync(path.join(RELAY_DIR, 'apk.json'), 'utf8')));
          } catch {
            return reply(404, { error: 'LiferCompanion hasn’t been built on this computer yet.' });
          }
        }
        if (req.method === 'GET' && APK_PATHS.has(url)) {
          if (!fs.existsSync(APK_FILE)) {
            res.statusCode = 404;
            res.setHeader('Content-Type', 'text/plain; charset=utf-8');
            return res.end('LiferCompanion hasn’t been built on this computer yet. In LiferOS: Settings → Phone → LiferCompanion → Build LiferCompanion.');
          }
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/vnd.android.package-archive');
          res.setHeader('Content-Disposition', 'attachment; filename="LiferCompanion.apk"');
          res.setHeader('Content-Length', String(fs.statSync(APK_FILE).size));
          res.setHeader('Cache-Control', 'no-store');
          return fs.createReadStream(APK_FILE).pipe(res);
        }

        if (req.method !== 'POST') return reply(405, { error: 'Phone requests are sent with POST.' });

        // The phone, from anywhere on the network: what it sends is sealed with its own key.
        if (url === `${PAGE_PREFIX}phone`) {
          let envelope;
          try {
            envelope = JSON.parse((await readBody(req, PHONE_BODY)) || '{}');
          } catch (error) {
            return reply(error?.status === 413 ? 413 : 400, { error: 'LiferOS couldn’t read that.' });
          }
          const result = await handlePhone(envelope, { local: req.socket.localAddress });
          return reply(result.status, result.json);
        }

        // LiferOS's own pages, on this computer.
        let sameOrigin = false;
        try {
          sameOrigin = Boolean(req.headers.origin) && new URL(req.headers.origin).host === req.headers.host;
        } catch {
          sameOrigin = false;
        }
        if (!sameOrigin) return reply(403, { error: 'Only LiferOS itself can use the phone connection.' });
        if (!fromThisComputer(req) || throughTailscale(req)) return reply(403, { error: 'Phones are set up on the computer LiferOS runs on: open LiferOS there to use this.' });
        let body;
        try {
          body = JSON.parse((await readBody(req, url === `${PAGE_PREFIX}companion-done` ? ANSWER_BODY : PAGE_BODY)) || '{}');
        } catch {
          return reply(400, { error: 'The phone request wasn’t readable.' });
        }
        // A long wait ends when the page stops waiting (it reloaded), so nothing is handed to a window that's gone.
        const gone = new AbortController();
        res.on('close', () => {
          if (!res.writableEnded) gone.abort();
        });
        const result = await handlePageAction(url.slice(PAGE_PREFIX.length), body, { signal: gone.signal });
        reply(result.status, result.json);
      });
    },
  };
}
