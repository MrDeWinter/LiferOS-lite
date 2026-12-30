import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { startInBackground } from './background.mjs';

/**
 * Paperclip (core/paperclip) inside LiferOS's dev server — the Company wing.
 *
 * - Server: Paperclip's own API server (embedded Postgres, port 3100), started
 *   once on demand as a background service and left running, so LiferOS
 *   restarts don't cost a database restart. API-only (SERVE_UI=false):
 *   LiferOS draws the board itself.
 * - Board: Paperclip's real UI, built as one ES module by
 *   core/paperclip/ui/vite.liferos.config.ts into ui/dist-liferos and served
 *   at /paperclip-embed/. Rebuilt automatically when ui/src changes.
 * - API: every /api request LiferOS doesn't handle itself (God's Eye View's
 *   routes are registered first) is forwarded to Paperclip, including its
 *   live-update websockets.
 * - Static files the board asks for by absolute path (/brands/…, /fonts/…)
 *   come from Paperclip's public folder.
 */
// In the desktop app, The Business is a part downloaded when switched on (vite-plugins/parts.mjs): its folder and the
// Node.js it brings come from there (desktop/server.mjs sets these); in development, core/paperclip and this Node.
const ROOT = process.env.LIFEROS_PAPERCLIP_ROOT ? path.resolve(process.env.LIFEROS_PAPERCLIP_ROOT) : path.resolve(import.meta.dirname, '..', 'core', 'paperclip');
const NODE = process.env.LIFEROS_PAPERCLIP_NODE || process.execPath;
const UI = path.join(ROOT, 'ui');
const SERVER = path.join(ROOT, 'server');
const EMBED_DIR = path.join(UI, 'dist-liferos');
const EMBED_ENTRY = path.join(EMBED_DIR, 'paperclip-embed.js');
const PUBLIC_DIR = path.join(UI, 'public');
const PORT = Number(process.env.PAPERCLIP_PORT) || 3100;
const TARGET = `http://127.0.0.1:${PORT}`;
const LOG_FILE = path.join(ROOT, '.liferos-server.log');

const TYPES = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
};

// ---- Instance secrets --------------------------------------------------------

// Secrets `paperclipai onboard` normally writes to the instance's .env. LiferOS
// starts the server directly and never runs onboard, so without this the
// server has no agent JWT secret: every agent run gets no PAPERCLIP_API_KEY,
// acts without an identity, and the adapters leave out their API instructions
// (the Director was seen searching env vars and openapi.json for a key).
const INSTANCE_SECRETS = ['PAPERCLIP_AGENT_JWT_SECRET', 'PAPERCLIP_TOOL_ACTION_SIGNING_SECRET'];

/** The .env the server loads (server/src/config.ts → resolvePaperclipEnvPath). */
function instanceEnvFile() {
  if (process.env.PAPERCLIP_CONFIG) return path.join(path.dirname(path.resolve(process.env.PAPERCLIP_CONFIG)), '.env');
  const home = process.env.PAPERCLIP_HOME?.trim() ? path.resolve(process.env.PAPERCLIP_HOME.trim()) : path.join(os.homedir(), '.paperclip');
  return path.join(home, 'instances', process.env.PAPERCLIP_INSTANCE_ID?.trim() || 'default', '.env');
}

/** Adds any missing secret; never rewrites or removes an existing line. Returns the names it added. */
function ensureInstanceSecrets() {
  const file = instanceEnvFile();
  let text = '';
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      console.warn(`[paperclip] couldn't read ${file}: ${error.message}`);
      return [];
    }
  }
  const has = (name) => process.env[name]?.trim() || new RegExp(`^\\s*${name}\\s*=\\s*\\S`, 'm').test(text);
  const missing = INSTANCE_SECRETS.filter((name) => !has(name));
  if (missing.length === 0) return [];
  const header = text ? '' : '# Paperclip environment variables\n# Created by LiferOS (vite-plugins/paperclip.mjs), as `paperclipai onboard` would.\n';
  const lines = missing.map((name) => `${name}=${randomBytes(32).toString('hex')}`).join('\n');
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${header}${text && !text.endsWith('\n') ? '\n' : ''}${lines}\n`, { flag: text ? 'a' : 'wx', mode: 0o600 });
    return missing;
  } catch (error) {
    console.warn(`[paperclip] couldn't write agent secrets to ${file}: ${error.message}`);
    return [];
  }
}

// ---- Paperclip server --------------------------------------------------------

let serverState = { state: 'unknown', message: null, startedAt: 0 };

/** 'ok'; 'database' when it answers but has lost its database (Paperclip's health says 503); 'no' otherwise. */
async function health() {
  try {
    const res = await fetch(`${TARGET}/api/health`, { signal: AbortSignal.timeout(2500) });
    return res.ok ? 'ok' : res.status === 503 ? 'database' : 'no';
  } catch {
    return 'no';
  }
}

async function healthy() {
  return (await health()) === 'ok';
}

// A Paperclip whose embedded database stopped and couldn't be started again (its own recovery tries three times in a
// second) keeps its port and answers every request with an error until it's started again. After this long, LiferOS
// does that itself.
const LOST_DATABASE_MS = 90_000;
// A start is waited for this long while what was started is still running: on a cold boot, with Windows scanning the
// part's files, the server's first line came three minutes after it was started (2026-12-03).
const START_WAIT_MS = 180_000;
const SLOW_START_WAIT_MS = 600_000;
let startedPid = 0;
let databaseLostSince = 0;
let restartingLost = false;

function stillRunning(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

// The Paperclip listening on its port, and its tsx launcher, only when their command lines are this Business's own
// (its folder): another program on the port is never touched.
const STOP_LISTENING_SCRIPT = [
  '$root = $env:LIFEROS_PAPERCLIP_ROOT',
  '$conn = Get-NetTCPConnection -LocalPort ([int]$env:LIFEROS_PAPERCLIP_PORT) -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1',
  'if (-not $conn) { return }',
  '$p = Get-CimInstance Win32_Process -Filter "ProcessId=$($conn.OwningProcess)"',
  'if (-not $p -or -not $p.CommandLine -or -not $p.CommandLine.Contains($root)) { return }',
  '$parent = Get-CimInstance Win32_Process -Filter "ProcessId=$($p.ParentProcessId)"',
  'Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue',
  'if ($parent -and $parent.CommandLine -and $parent.CommandLine.Contains($root)) { Stop-Process -Id $parent.ProcessId -Force -ErrorAction SilentlyContinue }',
  '"$($p.ProcessId)"',
].join('\n');

function stopListeningServer() {
  if (process.platform !== 'win32') return '';
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', STOP_LISTENING_SCRIPT], {
    windowsHide: true,
    timeout: 30_000,
    encoding: 'utf8',
    env: { ...process.env, LIFEROS_PAPERCLIP_ROOT: ROOT, LIFEROS_PAPERCLIP_PORT: String(PORT) },
  });
  return (result.stdout || '').trim();
}

// Paperclip's embedded Postgres processes whose parent is gone (Paperclip's server stopped, e.g. its console was
// closed while a terminal was being cleaned up). One left behind keeps the database's shared memory, and every
// later start fails with "pre-existing shared memory block is still in use". Only these orphans are ended (twice
// round: a leftover main process first, then the workers it leaves); a database whose server is running has a
// living parent and is never touched. Postgres replays its log on the next start, so nothing is lost.
// Only this Business's own database (its data folder, `-D <home>\instances\<id>\db`): another Business on this computer
// (a test's, or the desktop app's beside a development one) keeps its database whatever state it's in.
const ORPHANS_SCRIPT = [
  '$ended = @()',
  '$own = "-D " + $env:LIFEROS_PAPERCLIP_DB',
  'foreach ($round in 1..2) {',
  '  $all = Get-CimInstance Win32_Process',
  '  $alive = @{}; foreach ($p in $all) { $alive[[int]$p.ProcessId] = $true }',
  "  foreach ($p in $all | Where-Object { $_.Name -eq 'postgres.exe' -and $_.CommandLine -like '*embedded-postgres*' -and $_.CommandLine.Contains($own) -and -not $alive.ContainsKey([int]$_.ParentProcessId) }) {",
  '    Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue; $ended += $p.ProcessId',
  '  }',
  '  Start-Sleep -Milliseconds 400',
  '}',
  // The database's postmaster.pid names the process that wrote it. After the computer restarts, Windows hands that
  // number to something else (on 2026-12-15 a svchost.exe), Paperclip takes the database for running, can't reach it,
  // and refuses to start ("its data directory belongs to another instance") on every try. A pid file whose process
  // isn't a Postgres is left over from a database that's gone, and Postgres itself treats it so: it's removed.
  '$pidFile = Join-Path $env:LIFEROS_PAPERCLIP_DB "postmaster.pid"',
  '$stale = ""',
  'if (Test-Path -LiteralPath $pidFile) {',
  '  $first = (Get-Content -LiteralPath $pidFile -TotalCount 1 -ErrorAction SilentlyContinue)',
  '  $num = 0',
  '  if ([int]::TryParse("$first".Trim(), [ref]$num) -and $num -gt 0) {',
  '    $owner = Get-CimInstance Win32_Process -Filter "ProcessId=$num" -ErrorAction SilentlyContinue',
  "    if (-not $owner -or $owner.Name -ne 'postgres.exe') { Remove-Item -LiteralPath $pidFile -Force -ErrorAction SilentlyContinue; $stale = \"$num\" }",
  '  }',
  '}',
  '($ended -join ",") + "|" + $stale',
].join('\n');

function endOrphanDatabases() {
  if (process.platform !== 'win32') return;
  const database = path.join(path.dirname(instanceEnvFile()), 'db');
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ORPHANS_SCRIPT], { windowsHide: true, timeout: 30_000, encoding: 'utf8', env: { ...process.env, LIFEROS_PAPERCLIP_DB: database } });
  const [ended = '', stale = ''] = (result.stdout || '').trim().split('|');
  if (ended) {
    console.warn(`[paperclip] Ended leftover database processes from a Paperclip that had stopped (${ended}); starting it again.`);
    fs.appendFileSync(LOG_FILE, `[LiferOS] Ended leftover embedded Postgres processes ${ended} before starting.\n`);
  }
  if (stale) {
    console.warn(`[paperclip] Removed the database's leftover pid file (it named process ${stale}, which isn't its database any more).`);
    fs.appendFileSync(LOG_FILE, `[LiferOS] Removed a leftover postmaster.pid naming process ${stale}, which isn't a Postgres, before starting.\n`);
  }
}

function startServer() {
  // Development installs tsx with the server; the desktop app's part has it at the top (one hoisted node_modules).
  const tsx = [path.join(SERVER, 'node_modules', 'tsx', 'dist', 'cli.mjs'), path.join(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs')].find((file) => fs.existsSync(file));
  if (!tsx) {
    serverState = { state: 'failed', message: process.env.LIFEROS_DESKTOP ? 'The Business isn’t set up on this computer yet.' : 'Paperclip isn’t installed yet — see core/paperclip/LIFEROS.md.', startedAt: Date.now() };
    return;
  }
  ensureInstanceSecrets();
  endOrphanDatabases();
  // Electron's "run as Node" switch (the desktop app's server has it) mustn't reach agents: an agent's own app built on
  // Electron (Antigravity's CLI) would start as plain Node too.
  const { ELECTRON_RUN_AS_NODE: _electron, ...inherited } = process.env;
  try {
    // In the background, with no window for it or anything it starts (background.mjs).
    startedPid = startInBackground({
      command: NODE,
      args: [tsx, 'src/index.ts'],
      cwd: SERVER,
      logFile: LOG_FILE,
      env: {
        ...inherited,
        // Paperclip's scripts call pnpm 9; this folder puts a corepack shim first. In the desktop app, the Node.js the
        // part brings comes next, so agents that start node, npm or npx find it.
        PATH: [path.join(ROOT, '.liferos-bin'), ...(NODE !== process.execPath ? [path.dirname(NODE)] : []), process.env.PATH || ''].join(path.delimiter),
        PORT: String(PORT),
        SERVE_UI: 'false',
        PAPERCLIP_UI_DEV_MIDDLEWARE: 'false',
        PAPERCLIP_MIGRATION_AUTO_APPLY: 'true',
        PAPERCLIP_MIGRATION_PROMPT: 'never',
        PAPERCLIP_TELEMETRY_DISABLED: '1',
        DO_NOT_TRACK: '1',
      },
    });
  } catch (error) {
    serverState = { state: 'failed', message: `Paperclip couldn’t be started: ${error instanceof Error ? error.message : String(error)}`, startedAt: Date.now() };
    return;
  }
  serverState = { state: 'starting', message: 'Starting Paperclip (first start sets up its database — about 30 seconds)…', startedAt: Date.now() };
}

// Everything of this Business, for Restart: the runner LiferOS started (by its id, only while it's still the runner),
// and every Paperclip server of its own folder (tsx and the Node it starts, whose command lines name the folder and
// src/index.ts), each with what it started (its database, agents' runs). Another program is never touched.
const STOP_ALL_SCRIPT = [
  '$root = $env:LIFEROS_PAPERCLIP_ROOT',
  "$rootSlash = $root.Replace('\\', '/')",
  '$runner = [int]$env:LIFEROS_PAPERCLIP_RUNNER',
  '$stopped = @()',
  'foreach ($p in Get-CimInstance Win32_Process) {',
  '  $cmd = $p.CommandLine',
  '  if (-not $cmd) { continue }',
  "  $mine = ($runner -gt 0 -and $p.ProcessId -eq $runner -and $cmd.Contains('background-runner')) -or (($cmd.Contains($root) -or $cmd.Contains($rootSlash)) -and $cmd.Contains('index.ts'))",
  '  if ($mine) { & taskkill.exe /PID $p.ProcessId /T /F 2>$null | Out-Null; $stopped += $p.ProcessId }',
  '}',
  '$stopped -join ","',
].join('\n');

let restarting = null;

/** Restart, from the wing's button: whatever state The Business is in (failed, hung, or running), it starts afresh. */
function restartServer() {
  restarting ??= (async () => {
    try {
      let stopped = '';
      if (process.platform === 'win32') {
        const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', STOP_ALL_SCRIPT], {
          windowsHide: true,
          timeout: 60_000,
          encoding: 'utf8',
          env: { ...process.env, LIFEROS_PAPERCLIP_ROOT: ROOT, LIFEROS_PAPERCLIP_RUNNER: String(stillRunning(startedPid) ? startedPid : 0) },
        });
        stopped = (result.stdout || '').trim();
      } else if (stillRunning(startedPid)) {
        try {
          process.kill(startedPid);
        } catch {}
      }
      fs.appendFileSync(LOG_FILE, `\n[LiferOS] Restart asked for from The Company${stopped ? `; stopped ${stopped}` : ''}.\n`);
      console.warn(`[paperclip] Restarting The Business${stopped ? ` (stopped ${stopped})` : ''}.`);
      startedPid = 0;
      databaseLostSince = 0;
      // Its port is freed a moment after it stops.
      for (let i = 0; i < 20 && (await portTaken()); i++) await new Promise((r) => setTimeout(r, 500));
      if (await portTaken()) {
        serverState = { state: 'failed', message: `Another program is using The Business’s port (${PORT}), so it can’t start there.`, startedAt: Date.now() };
        return serverState;
      }
      startServer();
      return serverState;
    } finally {
      restarting = null;
    }
  })();
  return restarting;
}

/** Whether something already listens on Paperclip's port (a Paperclip slow to answer, or another program). */
function portTaken() {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port: PORT });
    socket.setTimeout(1000);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', () => resolve(false));
  });
}

async function ensureServer() {
  if (restarting) {
    serverState = { state: 'starting', message: 'Restarting The Business…', startedAt: Date.now() };
    return serverState;
  }
  const now = await health();
  if (now === 'ok') {
    databaseLostSince = 0;
    serverState = { state: 'ready', message: null, startedAt: serverState.startedAt };
    return serverState;
  }
  if (now === 'database') {
    databaseLostSince ||= Date.now();
    if (Date.now() - databaseLostSince < LOST_DATABASE_MS || restartingLost) {
      serverState = { state: 'starting', message: 'The Business lost its database; waiting for it to come back…', startedAt: serverState.startedAt || Date.now() };
      return serverState;
    }
    restartingLost = true;
    try {
      const stopped = stopListeningServer();
      fs.appendFileSync(LOG_FILE, `\n[LiferOS] The Business had lost its database for ${Math.round((Date.now() - databaseLostSince) / 1000)} s; ${stopped ? `stopped it (${stopped}) and ` : ''}starting it again.\n`);
      console.warn('[paperclip] The Business lost its database; starting it again.');
      databaseLostSince = 0;
      // Its port is freed a moment after it stops.
      for (let i = 0; i < 20 && (await portTaken()); i++) await new Promise((r) => setTimeout(r, 500));
      startServer();
    } finally {
      restartingLost = false;
    }
    return serverState;
  }
  databaseLostSince = 0;
  // Its port is taken but it didn't answer in time (busy, or still starting): never start a second one, which
  // would move to the next port with the same data.
  if (await portTaken()) {
    serverState = { state: 'starting', message: 'The Business is busy or still starting…', startedAt: serverState.startedAt || Date.now() };
    return serverState;
  }
  // The desktop app: The Business runs only on its part's own Node.js. A part set up after this server started is
  // used once it has started again (which setting it up does).
  if (process.env.LIFEROS_DESKTOP && !process.env.LIFEROS_PAPERCLIP_NODE) {
    serverState = { state: 'starting', message: 'Setting up The Business…', startedAt: Date.now() };
    return serverState;
  }
  if (serverState.state === 'starting' && Date.now() - serverState.startedAt < START_WAIT_MS) return serverState;
  if (serverState.state === 'starting' && Date.now() - serverState.startedAt < SLOW_START_WAIT_MS && stillRunning(startedPid)) {
    serverState = { ...serverState, message: 'The Business is still starting (this computer is busy, so it takes longer than usual)…' };
    return serverState;
  }
  if (serverState.state === 'starting') {
    serverState = { state: 'failed', message: `The Business didn’t start. What it said is in ${path.relative(path.resolve(ROOT, '..', '..'), LOG_FILE)}.`, startedAt: Date.now() };
    return serverState;
  }
  if (serverState.state === 'failed' && Date.now() - serverState.startedAt < 30_000) return serverState;
  startServer();
  return serverState;
}

// ---- Board bundle ------------------------------------------------------------

let embedState = { state: 'unknown', message: null };
let build = null;
let freshCheckedAt = 0;

function newestMtime(dir) {
  let newest = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const time = entry.isDirectory() ? newestMtime(full) : fs.statSync(full).mtimeMs;
    if (time > newest) newest = time;
  }
  return newest;
}

function embedIsFresh() {
  if (!fs.existsSync(EMBED_ENTRY)) return false;
  const built = fs.statSync(EMBED_ENTRY).mtimeMs;
  const inputs = [path.join(UI, 'src'), path.join(UI, 'vite.liferos.config.ts'), path.join(UI, 'liferos-scope-css.mjs')];
  return inputs.every((p) => !fs.existsSync(p) || (fs.statSync(p).isDirectory() ? newestMtime(p) : fs.statSync(p).mtimeMs) <= built);
}

function buildEmbed() {
  const vite = path.join(UI, 'node_modules', 'vite', 'bin', 'vite.js');
  // Without Paperclip's own build tools (a desktop app that doesn't carry them), there's nothing to build with.
  if (!fs.existsSync(vite)) {
    // The desktop app's part brings the board ready-made: unpacking gives its files new dates, so it can look older
    // than its settings files, but there's nothing to build it again with, and nothing that changed.
    embedState = fs.existsSync(EMBED_ENTRY) ? { state: 'ready', message: null } : { state: 'failed', message: 'The Company’s board isn’t part of this LiferOS.' };
    freshCheckedAt = Date.now();
    return;
  }
  embedState = { state: 'building', message: 'Building the Paperclip board for LiferOS (about 15 seconds)…' };
  build = new Promise((resolve) => {
    const child = spawn(process.execPath, [vite, 'build', '--config', 'vite.liferos.config.ts'], {
      cwd: UI,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      // Always a production build: inheriting the dev server's NODE_ENV mixes
      // React's development JSX runtime into a production bundle.
      env: { ...process.env, NODE_ENV: 'production' },
    });
    let output = '';
    child.stdout.on('data', (d) => (output = (output + d).slice(-4000)));
    child.stderr.on('data', (d) => (output = (output + d).slice(-4000)));
    // A build that can't start says so; unhandled, it would take LiferOS's whole server down.
    child.on('error', (error) => {
      embedState = { state: 'failed', message: `Building the Paperclip board couldn’t start: ${error.message}` };
      build = null;
      freshCheckedAt = Date.now();
      resolve();
    });
    child.on('exit', (code) => {
      embedState = code === 0 ? { state: 'ready', message: null } : { state: 'failed', message: `Building the Paperclip board failed:\n${output.slice(-1200)}` };
      if (code !== 0) console.warn('[paperclip] embed build failed\n' + output);
      build = null;
      freshCheckedAt = Date.now();
      resolve();
    });
  });
}

function ensureEmbed() {
  if (build) return embedState;
  if (embedState.state === 'ready' && Date.now() - freshCheckedAt < 5000) return embedState;
  freshCheckedAt = Date.now();
  if (embedIsFresh()) embedState = { state: 'ready', message: null };
  else if (embedState.state !== 'failed' || !fs.existsSync(EMBED_ENTRY)) buildEmbed();
  return embedState;
}

// ---- Static files -----------------------------------------------------------

function sendFile(res, file) {
  res.writeHead(200, {
    'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
  });
  fs.createReadStream(file).pipe(res);
}

function safeJoin(base, rel) {
  const full = path.resolve(base, `.${decodeURIComponent(rel)}`);
  return full.startsWith(base + path.sep) ? full : null;
}

// Paths the board requests from the site root; LiferOS doesn't use them.
const PUBLIC_PREFIXES = ['/brands/', '/fonts/InterVariable', '/paperclip-thinking.svg', '/announcement-preview.svg'];

// ---- Forwarding -------------------------------------------------------------

function forwardHeaders(proxy) {
  // Same as Paperclip's own vite proxy: its board mutation guard trusts the
  // browser's Origin when the original Host is passed along.
  proxy.on('proxyReq', (proxyReq, req) => {
    if (req.headers.host) proxyReq.setHeader('x-forwarded-host', req.headers.host);
    proxyReq.setHeader('x-forwarded-proto', req.socket?.encrypted ? 'https' : 'http');
  });
  proxy.on('error', () => {}); // "server not up yet" is reported by /api/liferos/paperclip/status
}

export function paperclipPlugin() {
  return {
    name: 'liferos-paperclip',
    config() {
      return {
        server: {
          proxy: {
            // Live updates and terminals are websockets; only these paths are
            // upgraded, so nothing else on /api is touched.
            '^/api/(companies/[^/]+/events/ws|environment-custom-image-setup-sessions/[^/]+/terminal/ws)': {
              target: TARGET,
              ws: true,
              configure: forwardHeaders,
            },
            '/api': { target: TARGET, configure: forwardHeaders },
          },
        },
      };
    },
    configureServer(server) {
      const added = ensureInstanceSecrets();
      if (added.length) {
        healthy().then((running) => {
          if (running) {
            console.warn(`[paperclip] Added ${added.join(', ')} to ${instanceEnvFile()}. The Paperclip server already running on port ${PORT} started without them — stop it once so LiferOS restarts it, or agents keep running without their API key.`);
          }
        });
      }
      server.middlewares.use('/api/liferos/paperclip/status', async (req, res) => {
        const [srv, embed] = [await ensureServer(), ensureEmbed()];
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        const version = embed.state === 'ready' && fs.existsSync(EMBED_ENTRY) ? Math.round(fs.statSync(EMBED_ENTRY).mtimeMs) : null;
        res.end(JSON.stringify({ server: srv.state, embed: embed.state, message: srv.message || embed.message, version }));
      });
      server.middlewares.use('/api/liferos/paperclip/restart', async (req, res) => {
        const reply = (status, json) => {
          res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify(json));
        };
        if (req.method !== 'POST') return reply(405, { error: 'The Business is restarted with POST.' });
        let sameOrigin = false;
        try {
          sameOrigin = Boolean(req.headers.origin) && new URL(req.headers.origin).host === req.headers.host;
        } catch {
          sameOrigin = false;
        }
        if (!sameOrigin) return reply(403, { error: 'Only LiferOS itself can restart The Business.' });
        try {
          const srv = await restartServer();
          reply(200, { server: srv.state, message: srv.message });
        } catch (error) {
          reply(500, { error: error instanceof Error ? error.message : String(error) });
        }
      });
      server.middlewares.use('/paperclip-embed', (req, res, next) => {
        const file = safeJoin(EMBED_DIR, (req.url || '/').split('?')[0]);
        if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) return next();
        sendFile(res, file);
      });
      server.middlewares.use((req, res, next) => {
        const url = (req.url || '').split('?')[0];
        if (req.method !== 'GET' || !PUBLIC_PREFIXES.some((p) => url.startsWith(p))) return next();
        const file = safeJoin(PUBLIC_DIR, url);
        if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) return next();
        sendFile(res, file);
      });
    },
  };
}
