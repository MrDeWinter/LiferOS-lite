// Stand-ins for the website's tests: a Supabase that knows one person in this LiferOS (and one signed-in account
// that isn't in it), and a small Netlify that serves a website build with its functions at their addresses
// (netlify/functions/*.mjs, called with real Requests as Netlify calls them). Nothing here reaches the internet
// or a real Supabase project.

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from '../helpers.mjs';

export const MEMBER = {
  id: '00000000-0000-4000-8000-00000000e2e1',
  email: 'e2e-tester@example.com',
  token: '',
};
export const OUTSIDER = { id: '00000000-0000-4000-8000-00000000e2e2', email: 'outsider@example.com', token: '' };

/** A token supabase-js accepts (unsigned: the stand-in is the only one that reads it). */
function tokenFor(person) {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  return `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: person.id, email: person.email, role: 'authenticated', aud: 'authenticated', iat: now, exp: now + 3600, session_id: `s-${person.id}` })}.c3RhbmQtaW4`;
}
MEMBER.token = tokenFor(MEMBER);
OUTSIDER.token = tokenFor(OUTSIDER);

const userOf = (person) => ({ id: person.id, aud: 'authenticated', role: 'authenticated', email: person.email, user_metadata: { name: 'E2E Tester' }, app_metadata: { provider: 'email' }, created_at: '2026-10-20T00:00:00Z' });

const PERSON_ROW = {
  id: MEMBER.id,
  email: MEMBER.email,
  name: 'E2E Tester',
  avatar: 'ET',
  picture: '',
  role: 'Tester',
  title: '',
  color: 'indigo',
  prefs: { setUp: true },
  progress: {},
  created_at: '2026-10-20T00:00:00Z',
};

function cors(res) {
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-headers', '*');
  res.setHeader('access-control-allow-methods', 'GET, POST, PATCH, PUT, DELETE, HEAD, OPTIONS');
  res.setHeader('access-control-expose-headers', 'content-range, x-total-count');
}

/**
 * The stand-in Supabase. `calls` counts what was asked of it, by path. `tables` gives rows a table answers when read
 * (every other table answers none), e.g. a text waiting for the phone. `writes` keeps every write to a table
 * (method, table, the query and the body), newest last.
 */
export function startSupabase(port, { tables = {} } = {}) {
  const calls = new Map();
  const writes = [];
  /** The Temple's days, by person and day (temple_record). */
  const templeDays = new Map();
  const server = http.createServer((req, res) => {
    cors(res);
    const url = new URL(req.url, `http://127.0.0.1:${port}`);
    calls.set(url.pathname, (calls.get(url.pathname) ?? 0) + 1);
    const send = (status, value) => {
      res.statusCode = status;
      res.setHeader('content-type', 'application/json');
      res.end(value === undefined ? '' : JSON.stringify(value));
    };
    if (req.method === 'OPTIONS') return send(204);
    const bearer = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? '')?.[1];
    const who = bearer === MEMBER.token ? MEMBER : bearer === OUTSIDER.token ? OUTSIDER : null;

    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      if (url.pathname === '/auth/v1/token') {
        const { email } = JSON.parse(body || '{}');
        const person = email === OUTSIDER.email ? OUTSIDER : MEMBER;
        return send(200, { access_token: person.token, token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: `refresh-${person.id}`, user: userOf(person) });
      }
      if (url.pathname === '/auth/v1/user') return who ? send(200, userOf(who)) : send(401, { msg: 'invalid JWT' });
      if (url.pathname === '/auth/v1/logout') return send(204);
      if (url.pathname === '/auth/v1/settings') return send(200, { external: { email: true } });
      if (url.pathname === '/rest/v1/liferos_people') {
        if (!who) return send(401, { message: 'JWT expired' });
        const onlyOne = url.searchParams.get('id');
        if (onlyOne) return send(200, onlyOne === `eq.${MEMBER.id}` && who === MEMBER ? [{ id: MEMBER.id }] : []);
        return send(200, who === MEMBER ? [PERSON_ROW] : []);
      }
      // The Temple's day record, merged as the real temple_record does (add keeps what's there, replace writes over,
      // remove takes out) and answered with the day's entries: answering nothing made the page empty the day.
      if (url.pathname === '/rest/v1/rpc/temple_record') {
        const { p_day, p_add = {}, p_replace = {}, p_remove = [] } = JSON.parse(body || '{}');
        const key = `${who?.id ?? 'nobody'}|${p_day}`;
        const entries = { ...(p_add ?? {}), ...(templeDays.get(key) ?? {}), ...(p_replace ?? {}) };
        for (const k of p_remove ?? []) delete entries[k];
        templeDays.set(key, entries);
        return send(200, entries);
      }
      // Profiles between members (20261208010000_liferos_profile_privacy.sql): the member is the only person here.
      if (url.pathname === '/rest/v1/rpc/liferos_people_seen') return who ? send(200, who === MEMBER ? [PERSON_ROW] : []) : send(401, { message: 'JWT expired' });
      if (url.pathname.startsWith('/rest/v1/rpc/')) return send(200, null);
      const table = url.pathname.slice('/rest/v1/'.length);
      if (req.method !== 'GET' && req.method !== 'HEAD' && url.pathname.startsWith('/rest/v1/')) writes.push({ method: req.method, table, query: url.search, body: (() => { try { return JSON.parse(body || 'null'); } catch { return body; } })() });
      if (req.method === 'GET' && who && Array.isArray(tables[table])) return send(200, tables[table]);
      if (url.pathname.startsWith('/rest/v1/')) return send(req.method === 'GET' || req.method === 'HEAD' ? 200 : 201, []);
      if (url.pathname.startsWith('/storage/v1/')) return send(200, []);
      send(404, { message: 'not in the stand-in' });
    });
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ server, calls, writes, url: `http://127.0.0.1:${port}` })));
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.png': 'image/png', '.woff2': 'font/woff2' };

/** Netlify's functions, by the paths they declare (their `config.path`). */
async function loadFunctions() {
  const dir = path.join(ROOT, 'netlify', 'functions');
  const functions = [];
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.mjs'))) {
    const module = await import(pathToFileURL(path.join(dir, file)).href);
    functions.push({ name: file, prefix: module.config.path.replace(/\*$/, ''), handler: module.default });
  }
  return functions;
}

/**
 * The stand-in Netlify: `dir` served as Netlify serves a site (no catch-all: a missing address is the 404 page),
 * the functions answering at their paths. `requests` lists every /api/ request the page made.
 */
export async function startNetlify(port, dir) {
  const functions = await loadFunctions();
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://localhost:${port}`);
    if (url.pathname.startsWith('/api/')) requests.push(`${req.method} ${url.pathname}`);
    const fn = functions.find((f) => url.pathname.startsWith(f.prefix));
    if (fn) {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const request = new Request(url, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks) });
      const response = await fn.handler(request, {});
      res.statusCode = response.status;
      response.headers.forEach((value, name) => res.setHeader(name, value));
      res.end(Buffer.from(await response.arrayBuffer()));
      return;
    }
    let file = path.join(dir, decodeURIComponent(url.pathname));
    if (url.pathname === '/') file = path.join(dir, 'index.html');
    if (!file.startsWith(dir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.statusCode = 404;
      res.setHeader('content-type', 'text/html; charset=utf-8');
      res.end(fs.readFileSync(path.join(dir, '404.html')));
      return;
    }
    res.setHeader('content-type', TYPES[path.extname(file)] ?? 'application/octet-stream');
    res.end(fs.readFileSync(file));
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ server, requests, url: `http://127.0.0.1:${port}` })));
}
