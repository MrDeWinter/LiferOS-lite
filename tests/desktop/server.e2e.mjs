// The desktop app's own server (desktop/server.mjs) in Chrome, without Vite: the built LiferOS (dist-desktop) opens,
// and the wings that need the computer work through it: Odin's globe and its data, The Company's board (The Business
// through the server's proxy, its live-updates websocket too), Automation and focus
// sessions. Nothing throws on the page.
//
// It starts the server on port 5176 with throwaway folders for WhatsApp, phones, AI connections, focus sessions,
// Odin and Automation, so your own are never touched; The Business is the one on this computer (port 3100), read only.
// Needs: a desktop build (npm run build:desktop). Run: node tests/desktop/server.e2e.mjs

import { fork } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CHROME, ROOT, TEST_PERSON as ME, check, fail, finish, outDir, puppeteer, sleep } from '../helpers.mjs';

const PORT = 5176;
const ORIGIN = `http://localhost:${PORT}`;
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'liferos-desktop-'));
const env = { ...process.env, LIFEROS_PORT: String(PORT), LIFEROS_BUSINESS_SYNC: 'off' };
for (const name of ['whatsapp', 'relay', 'connections', 'activity', 'odin', 'activepieces']) {
  fs.mkdirSync(path.join(data, name));
  env[`LIFEROS_${name.toUpperCase()}_DIR`] = path.join(data, name);
}

const server = fork(path.join(ROOT, 'desktop', 'server.mjs'), [], { env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
let log = '';
server.stdout.on('data', (d) => (log += d));
server.stderr.on('data', (d) => (log += d));
const ready = await new Promise((resolve) => {
  server.on('message', (m) => m?.type === 'ready' && resolve(true));
  server.on('exit', () => resolve(false));
  setTimeout(() => resolve(false), 60_000);
});
check(ready, 'the desktop server starts and says it’s ready', ready ? '' : log.slice(-1500));

const browser = await puppeteer().launch({ executablePath: CHROME, headless: true, args: ['--no-first-run', '--window-size=1400,900', '--enable-unsafe-swiftshader'] });
const shots = outDir('desktop', 'shots');
const errors = [];
const settle = () => sleep(1200);

async function clickText(page, scope, text) {
  const clicked = await page.evaluate(
    (scopeSelector, wanted) => {
      const root = document.querySelector(scopeSelector) ?? document.body;
      const all = [...root.querySelectorAll('button, a, li, span, div')];
      const matches = all.filter((el) => el.textContent?.trim() === wanted && el.offsetParent !== null);
      const hit = matches.find((el) => !matches.some((other) => other !== el && el.contains(other)));
      hit?.click();
      return Boolean(hit);
    },
    scope,
    text,
  );
  if (!clicked) fail(`couldn’t find “${text}” to click`);
}

try {
  if (!ready) throw new Error('no server');
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 1400, height: 900 });
  page.on('pageerror', (error) => errors.push(error.message));
  const sockets = [];
  page.on('response', (response) => response.status() === 101 && sockets.push(response.url()));
  const client = await page.createCDPSession();
  await client.send('Network.enable');
  client.on('Network.webSocketCreated', ({ url }) => sockets.push(url));

  await page.evaluateOnNewDocument((me) => {
    if (sessionStorage.getItem('liferos.test.seeded')) return;
    sessionStorage.setItem('liferos.test.seeded', 'yes');
    sessionStorage.setItem('liferos.stayLocal', 'yes');
    localStorage.setItem('liferos.people.v1', JSON.stringify({ people: [{ id: me, name: 'Sam Carter', role: '', title: '', avatar: '🦊', color: 'violet', setUp: true }], activeId: me }));
  }, ME);
  await page.goto(ORIGIN, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.app-sidebar', { timeout: 30000 });
  check(true, 'the built LiferOS opens from the desktop server');

  // Odin: the globe and its data.
  await clickText(page, '.app-sidebar', 'Odin');
  const globe = await page.waitForSelector('.gev-native-wrapper canvas', { timeout: 60000 }).catch(() => null);
  check(Boolean(globe), 'Odin’s globe loads (its code is loaded when Odin opens)');
  const geocode = await page.evaluate(async () => (await fetch('/api/geocode?q=Valletta')).status);
  check(geocode === 200, 'Odin’s data comes through the desktop server', String(geocode));
  await sleep(4000);
  await page.screenshot({ path: path.join(shots, 'odin.png') });

  // The Company: the board, with The Business behind the server's proxy.
  await clickText(page, '.app-sidebar', 'The Company');
  await sleep(8000);
  const company = await page.evaluate(() => document.body.innerText);
  check(!/isn’t running|couldn’t be started|Something went wrong/i.test(company), 'The Company’s board opens', company.slice(0, 300));
  const business = await page.evaluate(async () => {
    const r = await fetch('/api/companies');
    return { status: r.status, json: r.headers.get('content-type')?.includes('json') };
  });
  check(business.status === 200 && business.json, 'The Business answers through the desktop server’s proxy', JSON.stringify(business));
  check(sockets.some((url) => /\/api\/companies\/[^/]+\/events\/ws/.test(url)), 'the board’s live updates connect (websocket through the proxy)', sockets.join(' | '));
  await page.screenshot({ path: path.join(shots, 'company.png') });

  // The Temple's focus sessions.
  const focus = await page.evaluate(async () => (await (await fetch('/api/liferos/activity/status', { method: 'POST' })).json()).available);
  check(focus === true, 'focus sessions are available on this computer', String(focus));

  // Automation.
  await clickText(page, '.app-sidebar', 'Automation');
  await sleep(3000);
  check(!(await page.$('.desktop-only')), 'Automation opens as itself, not the website’s card');
  await page.screenshot({ path: path.join(shots, 'automation.png') });

  check(errors.length === 0, 'nothing threw on the page', errors.join(' | '));
  await context.close();
} catch (error) {
  fail(`the test stopped: ${error instanceof Error ? error.stack : String(error)}`);
} finally {
  await browser.close();
  server.send({ type: 'stop' });
  await new Promise((resolve) => {
    server.on('exit', resolve);
    setTimeout(resolve, 5000);
  });
  fs.rmSync(data, { recursive: true, force: true });
}
console.log(`Pictures: ${shots}`);
finish();
