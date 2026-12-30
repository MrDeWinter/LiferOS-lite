// LiferOS's own server in the desktop app: the built LiferOS (dist-desktop, `vite build --mode desktop`) with every
// server part (vite-plugins/serverPlugins.mjs), the way `npm run dev` serves them, without Vite. Started by the
// desktop app (desktop/main.cjs) as a Node process of its own; it also runs by itself:
//
//   node desktop/server.mjs
//
// Each server part is a Vite plugin: its configureServer gets a stand-in for Vite's server with the parts they use
// (middlewares, the HTTP server, the port) and stand-ins that do nothing for what only development has (the file
// watcher, hot reload). After the parts, /api goes on to The Business (Paperclip, port 3100) as Vite's proxy sent it,
// websockets too, and everything else is the built LiferOS, with index.html for The Company's own addresses.
//
// Odin's keys are in ~/.liferos/odin/.env (its key setup saves there, so updating the app never touches them); in
// development, Odin's own .env is read first. When the key setup asks for a restart, this process ends with code 75
// and the desktop app starts it again.

import childProcess from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv, promisify } from 'node:util';
import httpProxy from 'http-proxy';

// ---- No windows ---------------------------------------------------------------------------------------------------
// In the desktop app this server runs on the app's own program, which has no console, so every program it starts
// (PowerShell, tar, a service's Node) would get a console window of its own, which anyone could close by mistake. In
// development they shared the dev server's terminal. So everything started from here is hidden unless it says
// otherwise, before any server part loads (they're imported below, and the named imports follow the change).
if (process.platform === 'win32') {
  const optionsAt = (name, args) => (name !== 'exec' && name !== 'execSync' && Array.isArray(args[1]) ? 2 : 1);
  const hidden = (name, args) => {
    const all = [...args];
    for (let i = 1; i < all.length; i++) {
      const value = all[i];
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        if (value.windowsHide === undefined) all[i] = { ...value, windowsHide: true };
        return all;
      }
    }
    all.splice(optionsAt(name, all), 0, { windowsHide: true });
    return all;
  };
  for (const name of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) {
    const original = childProcess[name];
    const wrapped = function (...args) {
      return original.apply(this, hidden(name, args));
    };
    // promisify(exec) and promisify(execFile) answer { stdout, stderr } through their own version: kept, hidden too.
    if (original[promisify.custom]) wrapped[promisify.custom] = (...args) => original[promisify.custom](...hidden(name, args));
    childProcess[name] = wrapped;
  }
  syncBuiltinESMExports();
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.resolve(process.env.LIFEROS_DIST ?? path.join(ROOT, 'dist-desktop'));
const PORT = Number(process.env.LIFEROS_PORT) || 5175;
const BUSINESS = `http://127.0.0.1:${Number(process.env.PAPERCLIP_PORT) || 3100}`;
export const RESTART_CODE = 75;

// ---- Odin's keys, before the server parts load (they read process.env) ---------------------------------------------

const ODIN_KEYS_DIR = process.env.LIFEROS_ODIN_DIR ?? path.join(os.homedir(), '.liferos', 'odin');
const odinNames = new Set();
for (const file of [path.join(ROOT, 'core', 'gods-eye-view', '.env'), path.join(ODIN_KEYS_DIR, '.env')]) {
  let values = {};
  try {
    values = parseEnv(fs.readFileSync(file, 'utf8'));
  } catch {
    continue;
  }
  for (const [name, value] of Object.entries(values)) {
    odinNames.add(name);
    // The key setup's own file is the newer word on a key; neither overrides what the process was started with.
    if (process.env[name] === undefined || file.startsWith(ODIN_KEYS_DIR)) process.env[name] = value;
  }
}
// Background services (The Business, Automation) start without Odin's keys (vite-plugins/background.mjs).
process.env.LIFEROS_ODIN_ENV_NAMES = [...odinNames].join(',');

// LiferCompanion: the release brings the phone app built and signed by LiferOS's maker (desktop/companion), since a
// computer with only the desktop app can't build it. Put where phones are offered updates (vite-plugins/relay), when
// it's newer than what this computer has.
{
  const bundled = path.join(ROOT, 'desktop', 'companion');
  const relayDir = process.env.LIFEROS_RELAY_DIR ?? path.join(os.homedir(), '.liferos', 'relay');
  const read = (file) => {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return null;
    }
  };
  const offered = read(path.join(bundled, 'apk.json'));
  const here = read(path.join(relayDir, 'apk.json'));
  // Phones are offered no LiferCompanion newer than the one this app came with (vite-plugins/relay/server.mjs, apkForPhone):
  // a newer one built on this computer may ask for things this LiferOS can't answer yet.
  if (offered?.versionCode) process.env.LIFEROS_COMPANION_UP_TO = String(offered.versionCode);
  if (offered && fs.existsSync(path.join(bundled, 'LiferOS-Relay.apk')) && (!here || offered.versionCode > here.versionCode || !fs.existsSync(path.join(relayDir, 'LiferOS-Relay.apk')))) {
    fs.mkdirSync(relayDir, { recursive: true });
    fs.copyFileSync(path.join(bundled, 'LiferOS-Relay.apk'), path.join(relayDir, 'LiferOS-Relay.apk'));
    fs.copyFileSync(path.join(bundled, 'apk.json'), path.join(relayDir, 'apk.json'));
    console.log(`[liferos] LiferCompanion ${offered.versionName} is ready for phones`);
  }
}

// Python, when the app brings it (desktop/python): Odin's forecasting is set up from it.
if (!process.env.LIFEROS_PYTHON && fs.existsSync(path.join(ROOT, 'desktop', 'python', 'python.exe'))) process.env.LIFEROS_PYTHON = path.join(ROOT, 'desktop', 'python', 'python.exe');

// The Business and Automation, where they've been set up as parts (vite-plugins/parts.mjs): their plugins read this.
const { partEnvironment } = await import('../vite-plugins/parts.mjs');
for (const [name, value] of Object.entries(partEnvironment())) process.env[name] ??= value;

const { serverPlugins } = await import('../vite-plugins/serverPlugins.mjs');

// ---- Middlewares, as connect runs them -----------------------------------------------------------------------------

const stack = []; // { route, handle }

function use(route, handle) {
  if (typeof route === 'function') stack.push({ route: '', handle: route });
  else stack.push({ route: route.replace(/\/+$/, ''), handle });
  return middlewares;
}
const middlewares = { use, handle: run };

function run(req, res, done) {
  let index = 0;
  const original = req.url;
  const next = (error) => {
    req.url = original;
    const layer = stack[index++];
    if (!layer) return done(error);
    if (layer.route) {
      const pathPart = original.split('?')[0];
      if (!(pathPart === layer.route || pathPart.startsWith(`${layer.route}/`))) return next(error);
      // Like connect: the handler sees the address after its route.
      req.url = original.slice(layer.route.length) || '/';
      if (!req.url.startsWith('/')) req.url = `/${req.url}`;
    }
    try {
      if (error) {
        if (layer.handle.length === 4) return layer.handle(error, req, res, next);
        return next(error);
      }
      if (layer.handle.length === 4) return next();
      const result = layer.handle(req, res, next);
      if (result && typeof result.catch === 'function') result.catch(next);
    } catch (thrown) {
      next(thrown);
    }
  };
  next();
}

// ---- The server, and what the parts get of it ----------------------------------------------------------------------

const httpServer = http.createServer();
const quiet = { add() {}, on() {}, off() {}, unwatch() {} };
const viteStandIn = {
  middlewares,
  httpServer,
  config: { root: ROOT, mode: 'production', command: 'serve', server: { port: PORT } },
  watcher: quiet,
  ws: { send() {}, on() {}, off() {} },
  moduleGraph: { getModuleById: () => undefined, invalidateModule() {} },
  environments: {},
  // Odin's key setup saved new keys: start again so every part reads them.
  restart: async () => {
    console.log('[liferos] restarting for new settings');
    setTimeout(() => process.exit(RESTART_CODE), 200);
  },
};

const { guard, parts } = serverPlugins({ odinKeysDir: ODIN_KEYS_DIR });
for (const plugin of [guard, ...parts]) {
  try {
    await plugin.configureServer?.(viteStandIn);
  } catch (error) {
    console.error(`[liferos] ${plugin.name} couldn’t start:`, error);
  }
}

// ---- After the parts: The Business, then the built LiferOS -------------------------------------------------------

const proxy = httpProxy.createProxyServer({ target: BUSINESS, changeOrigin: false, xfwd: false });
proxy.on('proxyReq', (proxyReq, req) => {
  // As Paperclip's own proxy does: its board's guard trusts the browser's Origin when the Host comes along.
  if (req.headers.host) proxyReq.setHeader('x-forwarded-host', req.headers.host);
  proxyReq.setHeader('x-forwarded-proto', 'http');
});
proxy.on('error', (_error, _req, res) => {
  if (res && 'writeHead' in res && !res.headersSent) {
    res.writeHead(502, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'The Business isn’t running yet.' }));
  } else res?.destroy?.();
});
const BUSINESS_SOCKETS = /^\/api\/(companies\/[^/]+\/events\/ws|environment-custom-image-setup-sessions\/[^/]+\/terminal\/ws)/;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.ktx2': 'image/ktx2',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
  '.czml': 'application/json',
  '.geojson': 'application/geo+json',
  '.topojson': 'application/json',
};

function sendFile(req, res, file, cache) {
  res.writeHead(200, { 'content-type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream', 'cache-control': cache, 'content-length': fs.statSync(file).size });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}

function fromDist(req, res) {
  const pathname = decodeURIComponent((req.url ?? '/').split('?')[0]);
  const file = path.resolve(DIST, `.${pathname}`);
  if (file.startsWith(DIST + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) {
    return sendFile(req, res, file, pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
  }
  // The Company keeps its pages in the address (/LIF/dashboard…): those are LiferOS's page, as in development.
  const wantsPage = pathname === '/' || ((req.headers.accept ?? '').includes('text/html') && !pathname.startsWith('/api/') && !path.extname(pathname));
  if ((req.method === 'GET' || req.method === 'HEAD') && wantsPage) return sendFile(req, res, path.join(DIST, 'index.html'), 'no-cache');
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('Not found');
}

httpServer.on('request', (req, res) => {
  run(req, res, (error) => {
    if (error) {
      console.error('[liferos]', error);
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Something went wrong in LiferOS’s server.' }));
    }
    if ((req.url ?? '').startsWith('/api/') && !req.url.startsWith('/api/liferos/')) return proxy.web(req, res);
    fromDist(req, res);
  });
});

// The Business's live updates and terminals; other parts listen for their own websockets themselves.
httpServer.on('upgrade', (req, socket, head) => {
  if (socket.destroyed) return; // a part (the network guard) already answered it
  if (BUSINESS_SOCKETS.test(req.url ?? '')) proxy.ws(req, socket, head);
});

if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error(`[liferos] There’s no built LiferOS in ${DIST}: build it with npm run build:desktop.`);
  process.exit(1);
}

httpServer.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`[liferos] Port ${PORT} is in use: another LiferOS (or the development server, npm run dev) is running.`);
    process.exit(98);
  }
  throw error;
});

// On every address, as the development server does: LiferCompanion reaches it over the home network and Tailscale
// (the network guard keeps everything but its door closed to every device other than this computer).
httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`[liferos] ready on http://localhost:${PORT}`);
  process.send?.({ type: 'ready', port: PORT });
});

// One part's unexpected failure (a program it starts that isn't there) is written to the log and LiferOS carries on,
// rather than every part stopping with it.
process.on('uncaughtException', (error) => console.error('[liferos] a part failed:', error));
process.on('unhandledRejection', (error) => console.error('[liferos] a part failed:', error));

// Stopping: the parts hear the server close (WhatsApp signs off, the focus watch stops), then this process ends.
// The Business and Automation keep running in the background, as they do between development server restarts.
function stop() {
  httpServer.close(() => process.exit(0));
  httpServer.closeAllConnections();
  setTimeout(() => process.exit(0), 3000).unref();
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, stop);
// Started by the desktop app: when it goes, so does this.
process.on('disconnect', stop);
process.on('message', (message) => message?.type === 'stop' && stop());
