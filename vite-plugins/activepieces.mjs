import { execSync } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { startInBackground } from './background.mjs';

/**
 * Activepieces (core/activepieces) inside LiferOS's dev server — the
 * Automation wing. See core/activepieces/LIFEROS.md.
 *
 * - Started once on demand as a background service (API, worker, engine and
 *   the builder's web dev server, via upstream's own turbo "serve" tasks) and
 *   left running, so LiferOS restarts don't cost a cold start.
 * - Runs the MIT community edition with its embedded database and in-memory
 *   queue: no Docker, Postgres or Redis.
 * - Its data and secrets live in ~/.liferos/activepieces, never inside the
 *   repo, so personal flows and connection secrets can't be published.
 * - Everything is passed as environment variables; upstream's .env.dev is
 *   left untouched (dotenv doesn't override variables that are already set).
 */
// In the desktop app, Automation is a part downloaded when switched on (vite-plugins/parts.mjs): Activepieces' production
// build with its own Node.js and Deno, its API serving the builder on the same port (desktop/server.mjs sets these). In
// development, core/activepieces in development mode, through upstream's turbo "serve".
const PRODUCTION = Boolean(process.env.LIFEROS_ACTIVEPIECES_ROOT);
const ROOT = PRODUCTION ? path.resolve(process.env.LIFEROS_ACTIVEPIECES_ROOT) : path.resolve(import.meta.dirname, '..', 'core', 'activepieces');
const NODE = process.env.LIFEROS_ACTIVEPIECES_NODE || process.execPath;
const LAUNCH = path.join(import.meta.dirname, 'activepieces', 'launch.mjs');
const TURBO = path.join(ROOT, 'node_modules', 'turbo', 'bin', 'turbo');
// LIFEROS_ACTIVEPIECES_DIR: another folder, for tests (with ACTIVEPIECES_PORT pointing at a stand-in).
const DATA_DIR = process.env.LIFEROS_ACTIVEPIECES_DIR || path.join(os.homedir(), '.liferos', 'activepieces');
const SECRETS_FILE = path.join(DATA_DIR, 'secrets.env');
const LOG_FILE = path.join(DATA_DIR, 'server.log');
const API_PORT = Number(process.env.ACTIVEPIECES_PORT) || 3200; // Paperclip owns 3100
const WEB_PORT = PRODUCTION ? API_PORT : 4200; // in production the API serves the builder
const API = `http://127.0.0.1:${API_PORT}`;
export const ACTIVEPIECES_WEB_URL = `http://localhost:${WEB_PORT}`;
// LiferOS's own address, which shows the builder in a frame. In production Activepieces' API sends these as its
// frame-ancestors, so they must be LiferOS's real port (5175, or LIFEROS_PORT); its development server didn't check.
const LIFEROS_PORT = Number(process.env.LIFEROS_PORT) || 5175;
const LIFEROS_ORIGINS = [`http://localhost:${LIFEROS_PORT}`, `http://127.0.0.1:${LIFEROS_PORT}`];

// ---- Instance secrets --------------------------------------------------------

/**
 * The sign-in secret, generated once per machine. It has to be passed in:
 * otherwise upstream's .env.dev supplies its shared dev secret. The encryption
 * key for saved connections is deliberately not set here — Activepieces
 * generates one itself and keeps it next to its database (config/settings.json),
 * and overriding it would make already-saved connections unreadable.
 */
function instanceSecrets() {
  const wanted = {
    AP_JWT_SECRET: () => randomBytes(32).toString('hex'),
  };
  let text = '';
  try {
    text = fs.readFileSync(SECRETS_FILE, 'utf8');
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  const values = Object.fromEntries(
    text.split(/\r?\n/).map((line) => line.match(/^\s*([A-Z_]+)\s*=\s*(\S+)\s*$/)).filter(Boolean).map((m) => [m[1], m[2]]),
  );
  const missing = Object.keys(wanted).filter((name) => !values[name]);
  if (missing.length) {
    for (const name of missing) values[name] = wanted[name]();
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const header = '# Activepieces secrets for this machine, created by LiferOS (vite-plugins/activepieces.mjs).\n# Changing AP_JWT_SECRET only signs everyone out.\n';
    const lines = Object.keys(wanted).map((name) => `${name}=${values[name]}`).join('\n');
    fs.writeFileSync(SECRETS_FILE, `${header}${lines}\n`, { mode: 0o600 });
  }
  return Object.fromEntries(Object.keys(wanted).map((name) => [name, values[name]]));
}

/**
 * The worker signs in to the API with a token. Upstream's .env.dev ships one
 * signed with its shared dev secret, which our own AP_JWT_SECRET rejects
 * ("Socket.IO connection error: Authentication error" — no flow would ever
 * run), so issue one signed with our secret, shaped like the API's own
 * accessTokenManager.generateWorkerToken().
 */
function workerToken(secret) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const header = encode({ alg: 'HS256', typ: 'JWT', kid: '1' });
  const payload = encode({ id: `liferos-worker-${randomBytes(6).toString('hex')}`, type: 'WORKER', iat: now, exp: now + 100 * 365 * 24 * 3600, iss: 'activepieces' });
  const signature = createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${signature}`;
}

/** The engine spawns Deno directly, so it needs the real binary, not npm's shim script. */
function denoPath() {
  if (process.env.AP_DENO_PATH) return process.env.AP_DENO_PATH;
  if (process.env.LIFEROS_ACTIVEPIECES_DENO) return process.env.LIFEROS_ACTIVEPIECES_DENO;
  try {
    const globalRoot = execSync('npm root -g', { encoding: 'utf8', windowsHide: true }).trim();
    const binary = path.join(globalRoot, 'deno', process.platform === 'win32' ? 'deno.exe' : 'deno');
    return fs.existsSync(binary) ? binary : null;
  } catch {
    return null;
  }
}

// ---- One copy per machine ------------------------------------------------------

// Several LiferOS dev servers can be running at once (each loads this plugin),
// and each one used to start its own Activepieces: two copies then fought over
// the ports and the database. A launch now takes an exclusive lock file first,
// and nothing starts while another launch is alive or the ports are taken.
const LOCK_FILE = path.join(DATA_DIR, 'launch.lock');
const START_TIMEOUT_MS = 600_000; // the first start compiles four packages

function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

/** The recorded launch if its process is still running (and started since this boot), else null. */
function liveLaunch() {
  let lock;
  try {
    lock = JSON.parse(fs.readFileSync(LOCK_FILE, 'utf8'));
  } catch {
    return null;
  }
  const bootedAt = Date.now() - os.uptime() * 1000;
  if (Number.isInteger(lock?.pid) && lock.startedAt > bootedAt && pidAlive(lock.pid)) return lock;
  fs.rmSync(LOCK_FILE, { force: true });
  return null;
}

/**
 * Whether the Activepieces on our ports is ours to sign people in to: launched from this LiferOS's data folder (its
 * lock is live), or an API named on purpose (ACTIVEPIECES_PORT, as the tests' stand-in is). One launched from another
 * data folder (a test LiferOS's, or the person's own while this is a test server) never is, or this LiferOS's accounts
 * would be tried against it.
 */
const ours = () => Boolean(process.env.ACTIVEPIECES_PORT) || Boolean(liveLaunch());
const NOT_OURS = 'Automation on this computer was started by another LiferOS, with its own data, so this one doesn’t sign anyone in to it. Use Automation in the LiferOS that started it, or close that one first.';

/** Atomically claims the right to launch; false if another dev server got there first. */
function claimLaunch() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  try {
    fs.writeFileSync(LOCK_FILE, JSON.stringify({ pid: process.pid, startedAt: Date.now() }), { flag: 'wx' });
    return true;
  } catch (error) {
    if (error?.code === 'EEXIST') return false;
    throw error;
  }
}

function portInUse(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    socket.setTimeout(1000);
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('timeout', () => { socket.destroy(); resolve(false); });
    socket.once('error', () => resolve(false));
  });
}

// ---- Server ------------------------------------------------------------------

async function healthy(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
    return res.ok;
  } catch {
    return false;
  }
}

const STARTING = 'Starting Activepieces (the first start builds it and sets up its database — a few minutes)…';

/** Starts Activepieces; returns an error message, or null once it's on its way. Call with the launch lock held. */
function startServer() {
  if (PRODUCTION) {
    if (!fs.existsSync(path.join(ROOT, 'packages', 'server', 'api', 'dist', 'src', 'bootstrap.js'))) return 'Automation isn’t set up on this computer yet.';
  } else if (!fs.existsSync(TURBO)) return 'Activepieces isn’t installed yet — run `bun install` in core/activepieces (see LIFEROS.md).';
  const deno = denoPath();
  if (!deno) return PRODUCTION ? 'Automation’s code runner (Deno) is missing from its part: set it up again.' : 'Deno isn’t installed — run `npm install -g deno` (see core/activepieces/LIFEROS.md).';
  const secrets = instanceSecrets();
  // Electron's "run as Node" switch (the desktop app's server has it) mustn't reach what Activepieces starts.
  const { ELECTRON_RUN_AS_NODE: _electron, ...inherited } = process.env;
  // Development: Node runs turbo's launcher directly, like the Paperclip server, in the background with no window for
  // it or anything it starts (background.mjs). `--env-mode=loose` because upstream's turbo.json only passes a short
  // allowlist of variables to its tasks — in the default strict mode every setting below was dropped and .env.dev's
  // values (port 3000, a database inside the repo, the shared dev secret) won.
  // Production (the desktop app's part): the API and the worker as Activepieces' image runs them (launch.mjs).
  const command = PRODUCTION
    ? { command: NODE, args: [LAUNCH] }
    : { command: process.execPath, args: [TURBO, 'run', 'serve', '--filter=web', '--filter=api', '--filter=@activepieces/engine', '--filter=worker', '--ui=stream', '--env-mode=loose'] };
  let pid;
  try {
    pid = startInBackground({
      ...command,
      cwd: ROOT,
      logFile: LOG_FILE,
      env: {
        ...inherited,
        // The part's Node.js first, for anything Activepieces starts.
        ...(PRODUCTION ? { PATH: [path.dirname(NODE), process.env.PATH || ''].join(path.delimiter), NODE_ENV: 'production' } : {}),
        ...secrets,
        AP_WORKER_TOKEN: workerToken(secrets.AP_JWT_SECRET),
        AP_EDITION: 'ce',
        AP_ENVIRONMENT: PRODUCTION ? 'prod' : 'dev',
        AP_PORT: String(API_PORT),
        AP_API_PROXY_TARGET: API,
        AP_FRONTEND_URL: ACTIVEPIECES_WEB_URL,
        AP_WEBHOOK_URL: `http://localhost:${API_PORT}`,
        // The Automation wing shows the builder in a frame on LiferOS's page.
        AP_ALLOWED_EMBED_ORIGINS: LIFEROS_ORIGINS.join(','),
        AP_CONFIG_PATH: path.join(DATA_DIR, 'config'),
        AP_CACHE_PATH: path.join(DATA_DIR, 'cache'),
        AP_CACHE_BASE_PATH: path.join(DATA_DIR, 'worker-cache'),
        AP_DB_TYPE: 'PGLITE',
        AP_QUEUE_MODE: 'MEMORY',
        AP_REDIS_TYPE: 'MEMORY',
        AP_DENO_PATH: deno,
        AP_PIECES_SYNC_MODE: 'OFFICIAL_AUTO',
        AP_TELEMETRY_ENABLED: 'false',
        AP_QUEUE_UI_ENABLED: 'false',
        // Our fork's switches (see core/activepieces/LIFEROS.md):
        AP_SKIP_TYPECHECK: 'true', // no type-check overlay over the builder
        AP_SKIP_DEV_SEED: 'true', // no dev@ap.com / 12345678 owner account; LiferOS makes its own
        AP_LISTEN_HOST: '127.0.0.1', // API reachable from this computer only
        AP_WEB_HOST: '127.0.0.1', // builder reachable from this computer only
        VITE_LIFEROS: 'true', // the builder leaves out paid features and what LiferOS does itself
        AP_LOG_PRETTY: 'false',
        AP_LOG_LEVEL: 'info',
      },
    });
  } catch (error) {
    return `Activepieces couldn’t be started: ${error instanceof Error ? error.message : String(error)}`;
  }
  // The lock now names the launched process, so it stays live exactly as long as Activepieces runs.
  fs.writeFileSync(LOCK_FILE, JSON.stringify({ pid, startedAt: Date.now() }));
  return null;
}

async function ensureServer() {
  // Not /api/v1/health: in the all-in-one mode it waits for markWorkerHealthy(),
  // which nothing in Activepieces ever calls, so it answers 503 forever. The
  // public flags endpoint answers once the API serves from its database; asking
  // it through the builder's own proxy as well proves the builder talks to this API.
  const [api, web, proxied] = await Promise.all([
    healthy(`${API}/api/v1/flags`),
    healthy(ACTIVEPIECES_WEB_URL),
    healthy(`${ACTIVEPIECES_WEB_URL}/api/v1/flags`),
  ]);
  if (api && web && proxied) return ours() ? { state: 'ready', message: null } : { state: 'failed', message: NOT_OURS };

  const launch = liveLaunch();
  if (launch) {
    if (Date.now() - launch.startedAt < START_TIMEOUT_MS) return { state: 'starting', message: STARTING };
    return { state: 'failed', message: `Activepieces is running but never became ready — see ${LOG_FILE}.` };
  }
  // The desktop app: Automation runs only on its part's own Node.js. A part set up after this server started is used
  // once it has started again (which setting it up does). "Starting", not failed: the wing keeps asking, and its next
  // question, to the restarted server, starts it.
  if (process.env.LIFEROS_DESKTOP && !process.env.LIFEROS_ACTIVEPIECES_NODE) return { state: 'starting', message: 'Setting up Automation…' };
  const busy = [];
  for (const port of new Set([API_PORT, WEB_PORT])) if (await portInUse(port)) busy.push(port);
  if (busy.length) {
    return { state: 'failed', message: `Port ${busy.join(' and ')} is already in use by another program, so Activepieces can’t start. Close it and reopen this wing.` };
  }
  if (!claimLaunch()) return { state: 'starting', message: STARTING };
  let error;
  try {
    error = startServer();
  } catch (thrown) {
    error = `Activepieces couldn’t be started: ${thrown?.message || thrown}`;
  }
  if (error) {
    fs.rmSync(LOCK_FILE, { force: true });
    return { state: 'failed', message: error };
  }
  return { state: 'starting', message: STARTING };
}

// ---- Accounts and automatic sign-in ------------------------------------------

// Activepieces keeps every flow and saved connection under an account, so each
// LiferOS person gets one — created by LiferOS with a generated password and
// kept only on this computer, so nobody ever sees an Activepieces sign-in form.
// The first person to open Automation on this computer signs up first and owns
// the instance (data.owner); everyone else is invited by that account and
// accepted on their behalf, so Activepieces' sign-up is never open to anyone.
const ACCOUNTS_FILE = path.join(DATA_DIR, 'accounts.json');
const ACCOUNTS_LOCK = path.join(DATA_DIR, 'accounts.lock');
/** Accounts made before the owner was recorded: the first LiferOS profile owned the instance. */
const LEGACY_OWNER = 'author';
const ROLE_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;
const ownerOf = (data, role) => data.owner || (data.accounts[LEGACY_OWNER] ? LEGACY_OWNER : role);

function readAccounts() {
  try {
    const data = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, 'utf8'));
    return data && typeof data.accounts === 'object' ? data : { accounts: {} };
  } catch {
    return { accounts: {} };
  }
}

function writeAccounts(data) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(data, null, 2), { mode: 0o600 });
}

/** Runs `task` while holding a lock file, so two LiferOS dev servers never create the same account twice. */
async function withAccountsLock(task) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const deadline = Date.now() + 60_000;
  for (;;) {
    try {
      fs.writeFileSync(ACCOUNTS_LOCK, String(process.pid), { flag: 'wx' });
      break;
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      const holder = Number(fs.readFileSync(ACCOUNTS_LOCK, 'utf8'));
      if (!pidAlive(holder)) fs.rmSync(ACCOUNTS_LOCK, { force: true });
      else if (Date.now() > deadline) throw new Error('Another LiferOS window is still setting up Activepieces accounts.');
      else await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
  try {
    return await task();
  } finally {
    fs.rmSync(ACCOUNTS_LOCK, { force: true });
  }
}

async function apRequest(method, pathname, { body, token } = {}) {
  const res = await fetch(`${API}/api/v1${pathname}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  let data = text;
  try {
    data = JSON.parse(text);
  } catch {
    // not JSON; keep the text for the error message
  }
  if (!res.ok) {
    const error = new Error(`Activepieces ${method} ${pathname} answered ${res.status}: ${(typeof data === 'string' ? data : JSON.stringify(data)).slice(0, 300)}`);
    error.status = res.status;
    throw error;
  }
  return data;
}

/** Names may not contain "." or "/" in Activepieces. */
const safeName = (value, fallback) => String(value || '').replace(/[./]/g, ' ').trim().slice(0, 60) || fallback;

function signIn(account) {
  return apRequest('POST', '/authentication/sign-in', { body: { email: account.email, password: account.password } });
}

function signUp(account) {
  return apRequest('POST', '/authentication/sign-up', {
    body: { email: account.email, password: account.password, firstName: account.firstName, lastName: 'LiferOS', trackEvents: false, newsLetter: false },
  });
}

/** Signs in, creating the account first if Activepieces doesn't know it yet (e.g. first use, or a fresh database). */
async function sessionFor(role, name, data) {
  let account = data.accounts[role];
  if (!data.owner) {
    data.owner = ownerOf(data, role);
    writeAccounts(data);
  }
  if (!account) {
    account = { email: `${role}@liferos.local`, password: randomBytes(24).toString('base64url'), firstName: safeName(name, 'LiferOS') };
    data.accounts[role] = account;
    writeAccounts(data);
  }
  try {
    return await signIn(account);
  } catch (error) {
    if (error.status !== 401 && error.status !== 403 && error.status !== 404) throw error;
  }
  if (role === data.owner) {
    await signUp(account); // the first account on a fresh database creates the instance and owns it
  } else {
    const owner = await sessionFor(data.owner, null, data);
    const invitation = await apRequest('POST', '/user-invitations', {
      token: owner.token,
      body: { email: account.email, type: 'PLATFORM', platformRole: 'MEMBER' },
    });
    const invitationToken = invitation?.link ? new URL(invitation.link).searchParams.get('token') : null;
    if (invitationToken) await apRequest('POST', '/user-invitations/accept', { body: { invitationToken } });
    await signUp(account);
  }
  return signIn(account);
}

function isLocalRequest(req) {
  const address = req.socket?.remoteAddress || '';
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

// ---- AI apps working in a person's Automation (src/lib/connector/automation.ts) --------------
// The page names the call and the person; LiferOS signs in as them here, so the sign-in never
// reaches the page or the app. Only these calls are passed on.
const ID = '[A-Za-z0-9_-]{8,40}';
const AGENT_CALLS = [
  ['GET', new RegExp(`^/flows(\\?.*)?$`)],
  ['GET', new RegExp(`^/flows/${ID}(\\?.*)?$`)],
  ['POST', /^\/flows$/],
  ['POST', new RegExp(`^/flows/${ID}$`)],
  ['DELETE', new RegExp(`^/flows/${ID}$`)],
  ['GET', new RegExp(`^/flow-runs(\\?.*)?$`)],
  ['GET', new RegExp(`^/flow-runs/${ID}(\\?.*)?$`)],
  ['POST', new RegExp(`^/webhooks/${ID}(/sync)?$`)],
];
/** Signed-in sessions by person, for a while (signing in checks a password hash each time). */
const agentSessions = new Map();
const AGENT_SESSION_MS = 30 * 60_000;

async function agentSession(role, name, fresh = false) {
  const kept = agentSessions.get(role);
  if (!fresh && kept && Date.now() - kept.at < AGENT_SESSION_MS) return kept;
  const signedIn = await withAccountsLock(() => sessionFor(role, name, readAccounts()));
  const session = { token: signedIn.token, projectId: signedIn.projectId, at: Date.now() };
  agentSessions.set(role, session);
  return session;
}

/** The call with the person's project filled in: lists are of their project, and new flows go in it. */
function inProject(method, pathname, body, projectId) {
  if (method === 'GET' && /^\/(flows|flow-runs)(\?|$)/.test(pathname)) {
    const url = new URL(pathname, 'http://x');
    url.searchParams.set('projectId', projectId);
    return { pathname: `${url.pathname}${url.search}`, body };
  }
  if (method === 'POST' && pathname === '/flows') return { pathname, body: { ...(body && typeof body === 'object' ? body : {}), projectId } };
  return { pathname, body };
}

function readJson(req, limit = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error('That’s too big.'), { status: 413 }));
        req.destroy();
      } else chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(Object.assign(new Error('That isn’t JSON.'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

/** What Activepieces said, without its request lines: the message people can act on. */
function plainApError(error) {
  const text = String(error?.message || error);
  const said = text.match(/answered \d+: (.*)$/s)?.[1] ?? text;
  try {
    const parsed = JSON.parse(said);
    return String(parsed.message || parsed.error || said).slice(0, 300);
  } catch {
    return said.slice(0, 300);
  }
}

export function activepiecesPlugin() {
  return {
    name: 'liferos-activepieces',
    configureServer(server) {
      server.middlewares.use('/api/liferos/activepieces/status', async (req, res) => {
        const srv = await ensureServer();
        sendJson(res, 200, { server: srv.state, message: srv.message, url: ACTIVEPIECES_WEB_URL });
      });
      // Hands the wing a signed-in session for the LiferOS person it shows.
      // Only for requests from this computer: it returns a working sign-in.
      // An AI app's call in a person's Automation (Settings → AI connections): from this computer and LiferOS's own page only.
      server.middlewares.use('/api/liferos/activepieces/agent', async (req, res) => {
        if (req.method !== 'POST') return sendJson(res, 405, { error: 'POST only.' });
        const origin = req.headers.origin;
        if (!isLocalRequest(req) || (origin && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))) return sendJson(res, 403, { error: 'Only LiferOS on this computer can do that.' });
        let body;
        try {
          body = await readJson(req);
        } catch (error) {
          return sendJson(res, error.status || 400, { error: error.message });
        }
        const role = String(body.user || '');
        if (!ROLE_PATTERN.test(role)) return sendJson(res, 400, { error: 'Unknown LiferOS person.' });
        const method = String(body.method || 'GET').toUpperCase();
        const asked = String(body.path || '');
        if (!AGENT_CALLS.some(([m, pattern]) => m === method && pattern.test(asked))) return sendJson(res, 400, { error: 'LiferOS doesn’t pass that on to Automation.' });
        if (!(await healthy(`${API}/api/v1/flags`))) {
          const srv = await ensureServer();
          return sendJson(res, 503, { error: srv.state === 'failed' ? srv.message : 'Automation is starting (the first start takes a few minutes). Ask again shortly.' });
        }
        if (!ours()) return sendJson(res, 503, { error: NOT_OURS });
        try {
          let session = await agentSession(role, body.name);
          const call = () => {
            const { pathname, body: sent } = inProject(method, asked, body.body, session.projectId);
            return apRequest(method, pathname, { body: sent, token: session.token });
          };
          let data;
          try {
            data = await call();
          } catch (error) {
            if (error.status !== 401) throw error;
            session = await agentSession(role, body.name, true); // signed out meanwhile (e.g. a new JWT secret)
            data = await call();
          }
          sendJson(res, 200, { data });
        } catch (error) {
          sendJson(res, error.status && error.status < 500 ? error.status : 502, { error: plainApError(error) });
        }
      });
      server.middlewares.use('/api/liferos/activepieces/session', async (req, res) => {
        if (!isLocalRequest(req)) return sendJson(res, 403, { error: 'Automatic sign-in only works on the computer running LiferOS.' });
        const query = new URL(req.url || '/', 'http://localhost').searchParams;
        const role = query.get('user') || '';
        if (!ROLE_PATTERN.test(role)) return sendJson(res, 400, { error: 'Unknown LiferOS person.' });
        if (!ours()) return sendJson(res, 503, { error: NOT_OURS });
        try {
          const response = await withAccountsLock(() => sessionFor(role, query.get('name'), readAccounts()));
          sendJson(res, 200, { response });
        } catch (error) {
          console.warn(`[activepieces] sign-in for ${role} failed: ${error.message}`);
          sendJson(res, 502, { error: `LiferOS couldn’t sign you in to Activepieces: ${error.message}` });
        }
      });
    },
  };
}
