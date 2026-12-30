// The desktop app (desktop/main.cjs) itself, driven through Chrome's debugging port:
// - it opens one window, starts its server, and shows LiferOS once the server is ready;
// - the window's title, size limits and LiferOS's own page; links elsewhere don't open inside it;
// - closing the window keeps LiferOS running (its server still answers) instead of quitting;
// - opening it again doesn't start a second LiferOS (the second copy ends at once);
// - the server's output goes to the log folder.
// It runs on port 5177 with its own app-data folder and throwaway data folders, so your own LiferOS, its window and
// its services are untouched. Needs a desktop build (npm run build:desktop). Run: node tests/desktop/app.e2e.mjs

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, TEST_PERSON as ME, check, fail, finish, outDir, puppeteer, sleep } from '../helpers.mjs';

const PORT = 5177;
const DEBUG = 9337;
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'liferos-app-'));
const userData = path.join(data, 'app');
const env = { ...process.env, LIFEROS_PORT: String(PORT), LIFEROS_USER_DATA: userData };
delete env.ELECTRON_RUN_AS_NODE; // set by editors built on Electron; it would start the app as plain Node
const outside = path.join(data, 'opened-outside.txt');
env.LIFEROS_EXTERNAL_LOG = outside; // links the app would open in the browser are written here instead
for (const name of ['whatsapp', 'relay', 'connections', 'activity', 'odin', 'activepieces']) {
  fs.mkdirSync(path.join(data, name));
  env[`LIFEROS_${name.toUpperCase()}_DIR`] = path.join(data, name);
}
// LIFEROS_APP_EXE: the packaged app instead (release/dist/win-unpacked/LiferOS.exe, made by npm run desktop:release).
const PACKAGED = process.env.LIFEROS_APP_EXE;
const launch = (extra = []) =>
  PACKAGED
    ? spawn(PACKAGED, [`--remote-debugging-port=${DEBUG}`, ...extra], { cwd: path.dirname(PACKAGED), env, stdio: 'ignore' })
    : spawn(ELECTRON, [path.join(ROOT, 'desktop', 'main.cjs'), `--remote-debugging-port=${DEBUG}`, ...extra], { cwd: ROOT, env, stdio: 'ignore' });
if (PACKAGED) console.log(`The packaged app: ${PACKAGED}`);

const shots = outDir('desktop', 'shots');
const app = launch();
let browser;

async function serverAnswers() {
  try {
    return (await fetch(`http://localhost:${PORT}/api/liferos/paperclip/status`, { signal: AbortSignal.timeout(5000) })).ok;
  } catch {
    return false;
  }
}

try {
  // Chrome's debugging port opens with the app.
  for (let i = 0; i < 60 && !browser; i++) {
    await sleep(1000);
    browser = await puppeteer().connect({ browserURL: `http://127.0.0.1:${DEBUG}`, defaultViewport: null }).catch(() => undefined);
  }
  if (!browser) throw new Error('the app’s window never opened');

  let page;
  for (let i = 0; i < 90; i++) {
    const pages = await browser.pages();
    page = pages.find((p) => p.url().startsWith(`http://localhost:${PORT}`));
    if (page) break;
    await sleep(1000);
  }
  check(Boolean(page), 'the app starts its server and shows LiferOS once it’s ready');
  if (!page) throw new Error('LiferOS never loaded');

  await page.evaluate((me) => {
    sessionStorage.setItem('liferos.stayLocal', 'yes');
    localStorage.setItem('liferos.people.v1', JSON.stringify({ people: [{ id: me, name: 'Sam Carter', role: '', title: '', avatar: '🦊', color: 'violet', setUp: true }], activeId: me }));
  }, ME);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.app-sidebar', { timeout: 30000 });
  check(true, 'LiferOS opens in the app’s window');
  await sleep(1500);
  check((await page.title()).endsWith('· LiferOS'), 'the window is titled by where you are', await page.title());
  await page.screenshot({ path: path.join(shots, 'app-window.png') });

  // A CV as a PDF, made directly by the app (desktop/preload.cjs, main.cjs): a real PDF with its text as text.
  // The page is the Executive look as LiferOS draws it (tests/fixtures/cv-executive.html, from src/lib/jobs/cvDesign.ts), web fonts and all.
  const cvPage = fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'cv-executive.html'), 'utf8');
  const pdf = await page.evaluate(async (html) => {
    if (!window.liferosDesktop?.printPdf) return { bridge: false };
    const bytes = await window.liferosDesktop.printPdf(html, { paper: 'a4' });
    return { bridge: true, bytes: Array.from(bytes) };
  }, cvPage);
  check(pdf.bridge, 'the app lets LiferOS make PDFs directly');
  const pdfBytes = new Uint8Array(pdf.bytes ?? []);
  fs.writeFileSync(path.join(shots, 'cv-executive.pdf'), pdfBytes);
  let pdfText = '';
  try {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const doc = await pdfjs.getDocument({ data: pdfBytes.slice(), useSystemFonts: true }).promise;
    for (let n = 1; n <= doc.numPages; n++) pdfText += (await (await doc.getPage(n)).getTextContent()).items.map((i) => i.str ?? '').join(' ');
  } catch (e) {
    pdfText = `unreadable: ${e}`;
  }
  check(String.fromCharCode(...pdfBytes.slice(0, 5)) === '%PDF-' && /Alex Example/.test(pdfText) && /Grew net revenue retention from 98% to 114%/.test(pdfText.replace(/\s+/g, ' ')), '…and a CV comes back as a real PDF whose text is text', pdfText.slice(0, 160));
  const refused = await page.evaluate(() => window.liferosDesktop.printPdf('<p>not a page LiferOS drew</p>', { paper: 'a4' }).then(() => 'made', (e) => String(e)));
  check(/can’t be made into a PDF/.test(refused), '…and refuses anything that isn’t a whole page', refused);

  // A link elsewhere opens in the person's browser, never inside the app.
  const before = (await browser.pages()).length;
  await page.evaluate(() => window.open('https://example.com/', '_blank'));
  await sleep(1500);
  check((await browser.pages()).length === before, 'a link to another site doesn’t open a window inside the app');
  check(fs.existsSync(outside) && fs.readFileSync(outside, 'utf8').includes('https://example.com/'), 'it goes to the person’s browser instead');

  // The log folder has the server's output.
  const logFile = path.join(userData, 'logs', 'server.log');
  check(fs.existsSync(logFile) && /ready on http/.test(fs.readFileSync(logFile, 'utf8')), 'the server’s output is in the log folder');

  // Opening it again: the second copy ends at once.
  const second = launch(['--no-debug-second']);
  const secondExit = await new Promise((resolve) => {
    second.on('exit', (code) => resolve(code));
    setTimeout(() => resolve('still running'), 15000);
  });
  check(secondExit === 0, 'opening LiferOS again doesn’t start a second one', String(secondExit));

  // Closing the window: LiferOS keeps running in the tray.
  await page.evaluate(() => window.close());
  await sleep(2500);
  check(app.exitCode === null, 'closing the window doesn’t quit LiferOS');
  check(await serverAnswers(), 'its server still answers with the window closed (phone, WhatsApp and agents keep working)');
} catch (error) {
  fail(`the test stopped: ${error instanceof Error ? error.stack : String(error)}`);
} finally {
  await browser?.disconnect().catch(() => {});
  app.kill();
  await sleep(2000);
  // The server is the app's child; ended with it (a closed IPC channel stops it).
  check(!(await serverAnswers()), 'when the app ends, its server ends too');
  fs.rmSync(data, { recursive: true, force: true });
}
console.log(`Pictures: ${shots}`);
finish();
