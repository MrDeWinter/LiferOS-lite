// What LiferOS's own tests share: where things are, a check that counts failures, The Business's API, and a
// temporary organization that's deleted afterwards whatever happens (tests never use the person's own).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const OUT = path.join(ROOT, 'tests', '.out');
// LIFEROS_TEST_ORIGIN / LIFEROS_TEST_BUSINESS: another LiferOS or Business (the desktop app's server on a spare port,
// The Business from a downloaded part).
export const ORIGIN = process.env.LIFEROS_TEST_ORIGIN ?? 'http://localhost:5175';
export const BUSINESS = process.env.LIFEROS_TEST_BUSINESS ?? 'http://127.0.0.1:3100/api';
export const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/**
 * The person browser tests are, never a real profile's id: what this computer keeps per person (WhatsApp, phones,
 * AI connections, focus sessions) belongs to its real people, and a test window signed in as one of them would
 * act for them there (tell WhatsApp and the phone their CRM is empty, take in their messages, answer their agents).
 */
export const TEST_PERSON = 'e2e-tester';

/** Puppeteer, from Odin's folder (LiferOS itself doesn't depend on it). */
export const puppeteer = () => createRequire(path.join(ROOT, 'core', 'gods-eye-view', 'package.json'))('puppeteer');

let failed = 0;
export function check(ok, name, detail = '') {
  if (!ok) failed += 1;
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${String(detail).slice(0, 500)}` : ''}`);
  return ok;
}
export const failures = () => failed;
export function fail(message) {
  failed += 1;
  console.log(`✗ ${message}`);
}
/** Ends the test with a summary and its exit code. */
export function finish() {
  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exit(failed ? 1 : 0);
}

export async function call(method, route, body, base = BUSINESS) {
  const response = await fetch(`${base}${route}`, { method, headers: { 'content-type': 'application/json', accept: 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  if (!response.ok) throw new Error(`${method} ${route} → ${response.status} ${JSON.stringify(json).slice(0, 300)}`);
  return json;
}

/** Says what has to be running for a test, and stops it if it isn't. */
export async function needs({ liferos = false, business = false }) {
  const missing = [];
  if (liferos && !(await fetch(ORIGIN).then((r) => r.ok, () => false))) missing.push(`LiferOS's dev server (npm run dev, ${ORIGIN})`);
  if (business && !(await fetch(`${BUSINESS}/health`).then((r) => r.ok, () => false))) missing.push('The Business (open The Company once, or GET /api/liferos/paperclip/status)');
  if (missing.length) {
    console.log(`This test needs ${missing.join(' and ')} running.`);
    process.exit(2);
  }
}

/**
 * A temporary organization in The Business for `run`, deleted afterwards; the journal companion's adapter is
 * removed again if the test added it.
 */
export async function withTemporaryOrganization(name, run) {
  const adapterThere = (await call('GET', '/adapters')).some((a) => a.type === 'liferos_fast_chat');
  const { id } = await call('POST', '/companies', { name: `${name} (temporary test)` });
  try {
    return await run(id);
  } finally {
    await call('DELETE', `/companies/${id}`).then(
      () => console.log('temporary organization deleted'),
      (error) => console.log(`COULD NOT DELETE the temporary organization ${id}: ${error.message}`),
    );
    if (!adapterThere && (await call('GET', '/adapters')).some((a) => a.type === 'liferos_fast_chat')) {
      await call('DELETE', '/adapters/liferos_fast_chat').then(() => console.log('the fast chat adapter removed again'), () => undefined);
    }
  }
}

/** A recorded sentence for Chrome's fake microphone (made with Windows' voices the first time). */
export function speechFile(name) {
  const file = path.join(ROOT, 'tests', 'fixtures', name);
  if (!fs.existsSync(file)) execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'tests', 'fixtures', 'make-speech.ps1')], { stdio: 'inherit' });
  return file;
}

/**
 * A browser profile kept between runs (so the voice downloads once). Outside the repo, so Chrome's thousands of files
 * don't stir LiferOS's dev server, which watches it, and at a short path: Chrome's cache fails without saying so when
 * its path is too long for Windows.
 */
export function profileDir(name) {
  const dir = path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'LiferOS', 'test-profiles', name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function outDir(...parts) {
  const dir = path.join(OUT, ...parts);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
