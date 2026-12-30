// The desktop app's downloadable parts, end to end in Chrome, as a tester meets them: The Company (and Automation,
// when its part is built) shows "Set up …"; clicking it downloads the real part (from release/parts, as a file:
// address), checks its SHA-256, unpacks it and starts LiferOS's server again (as the desktop app does on code 75);
// then the wing opens from the part, on the part's own Node.js. Also: a damaged download is refused in words.
//
// Everything runs apart from your own LiferOS: the desktop server on port 5176, The Business on 3110 with its own home,
// Automation on 3210, throwaway folders. Needs a desktop build (npm run build:desktop) and the parts built
// (node scripts/desktop-parts.mjs business|automation). Run: node tests/desktop/parts.e2e.mjs

import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CHROME, ROOT, TEST_PERSON as ME, check, fail, finish, outDir, puppeteer, sleep } from '../helpers.mjs';

const PORT = 5176;
const ORIGIN = `http://localhost:${PORT}`;
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'liferos-parts-'));
const partsDir = path.join(data, 'parts');
const shots = outDir('desktop', 'shots');

const zipOf = (prefix) => fs.readdirSync(path.join(ROOT, 'release', 'parts')).filter((f) => f.startsWith(prefix) && f.endsWith('.zip')).map((f) => path.join(ROOT, 'release', 'parts', f))[0];
const hashOf = (file) =>
  new Promise((resolve) => {
    const hash = createHash('sha256');
    fs.createReadStream(file).on('data', (d) => hash.update(d)).on('end', () => resolve(hash.digest('hex')));
  });
const keyOf = (zip) => /-([0-9a-f]{16})\.zip$/.exec(zip)[1];

const business = zipOf('LiferOS-Business-');
const automation = zipOf('LiferOS-Automation-');
if (!business) {
  console.log('Build The Business part first: node scripts/desktop-parts.mjs business');
  process.exit(2);
}
const catalog = { parts: {} };
for (const [name, zip] of [['business', business], ['automation', automation]]) {
  if (!zip) continue;
  catalog.parts[name] = { key: keyOf(zip), url: pathToFileURL(zip).href, sha256: await hashOf(zip), size: fs.statSync(zip).size };
}
fs.writeFileSync(path.join(data, 'catalog.json'), JSON.stringify(catalog));

const env = {
  ...process.env,
  LIFEROS_PORT: String(PORT),
  LIFEROS_DESKTOP: 'test',
  LIFEROS_PARTS_DIR: partsDir,
  LIFEROS_PARTS_CATALOG: path.join(data, 'catalog.json'),
  PAPERCLIP_PORT: '3110',
  PAPERCLIP_HOME: path.join(data, 'paperclip-home'),
  ACTIVEPIECES_PORT: '3210',
};
for (const name of ['whatsapp', 'relay', 'connections', 'activity', 'odin', 'activepieces']) {
  fs.mkdirSync(path.join(data, name));
  env[`LIFEROS_${name.toUpperCase()}_DIR`] = path.join(data, name);
}

// The server, started again when it asks (code 75), as the desktop app does.
let server;
let restarts = 0;
function startServer() {
  server = fork(path.join(ROOT, 'desktop', 'server.mjs'), [], { env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  server.stdout.on('data', () => {});
  server.stderr.on('data', () => {});
  server.on('exit', (code) => {
    if (code === 75) {
      restarts++;
      startServer();
    }
  });
  return new Promise((resolve) => server.once('message', (m) => m?.type === 'ready' && resolve()));
}
await startServer();

const browser = await puppeteer().launch({ executablePath: CHROME, headless: true, args: ['--no-first-run', '--window-size=1400,900'] });
const errors = [];

async function openWing(page, label) {
  await page.evaluate((wanted) => {
    const all = [...document.querySelectorAll('.app-sidebar button, .app-sidebar li, .app-sidebar span, .app-sidebar div')];
    const matches = all.filter((el) => el.textContent?.trim() === wanted && el.offsetParent !== null);
    matches.find((el) => !matches.some((o) => o !== el && el.contains(o)))?.click();
  }, label);
  await sleep(1500);
}

async function setUp(page, { label, wing, ready }) {
  await openWing(page, wing);
  const before = await page.evaluate(() => document.body.innerText);
  check(before.includes(`Set up ${label}`), `${wing}: offers to set up ${label} first`, before.slice(0, 200));
  await page.screenshot({ path: path.join(shots, `part-${wing.replace(/\s/g, '-').toLowerCase()}-offer.png`) });
  const clicked = await page.evaluate(() => {
    const button = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith('Set it up'));
    button?.click();
    return Boolean(button);
  });
  check(clicked, `${wing}: Set it up`);
  // Downloading, setting up, LiferOS starting again, then the wing itself.
  let sawProgress = false;
  const started = Date.now();
  while (Date.now() - started < 15 * 60_000) {
    const text = await page.evaluate(() => document.body.innerText).catch(() => '');
    if (/Downloading…|Setting it up…/.test(text)) sawProgress = true;
    if (await page.evaluate(ready).catch(() => false)) break;
    await sleep(2000);
  }
  check(sawProgress, `${wing}: says how far the download and setup have come`);
  check(await page.evaluate(ready).catch(() => false), `${wing}: opens from the part once it’s set up`);
}

try {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 1400, height: 900 });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.evaluateOnNewDocument((me, origin) => {
    // Only on LiferOS's own page (this also runs in Automation's builder frame, where storage isn't allowed).
    if (location.origin !== origin) return;
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    sessionStorage.setItem('liferos.stayLocal', 'yes');
    localStorage.setItem('liferos.desktop.welcomed', 'yes');
    localStorage.setItem('liferos.people.v1', JSON.stringify({ people: [{ id: me, name: 'Sam Carter', role: '', title: '', avatar: '🦊', color: 'violet', setUp: true }], activeId: me }));
  }, ME, ORIGIN);
  await page.goto(ORIGIN, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.app-sidebar', { timeout: 30000 });

  // A damaged download is refused in words (a catalog whose checksum is wrong), and nothing is put in.
  const good = catalog.parts.business.sha256;
  catalog.parts.business.sha256 = '0'.repeat(64);
  fs.writeFileSync(path.join(data, 'catalog.json'), JSON.stringify(catalog));
  await openWing(page, 'The Company');
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith('Set it up'))?.click());
  await page.waitForFunction(() => document.body.innerText.includes('damaged on the way'), { timeout: 10 * 60_000 }).catch(() => null);
  check((await page.evaluate(() => document.body.innerText)).includes('damaged on the way'), 'a download that doesn’t match its checksum is refused, in words');
  check(!fs.existsSync(path.join(partsDir, 'business')), 'and nothing is put in');
  catalog.parts.business.sha256 = good;
  fs.writeFileSync(path.join(data, 'catalog.json'), JSON.stringify(catalog));

  // Before setting up: the installed app has no other copy, so The Business isn't started from anywhere else.
  const stray = await fetch('http://127.0.0.1:3110/api/health').then((r) => r.ok, () => false);
  check(!stray, 'before it’s set up, no Business runs from anywhere else');
  await setUp(page, { label: 'The Business', wing: 'The Company', ready: () => document.body.innerText.includes('POWERED BY PAPERCLIP') && !document.body.innerText.includes('Set up The Business') });
  // The server starts again with the part (code 75), then The Business starts from it (its database the first time).
  let fromPart = false;
  for (let i = 0; i < 90 && !fromPart; i++) {
    await sleep(2000);
    fromPart = restarts >= 1 && (await fetch('http://127.0.0.1:3110/api/health').then((r) => r.ok, () => false));
  }
  check(restarts >= 1, 'LiferOS’s server started again by itself to use the part', String(restarts));
  check(fromPart, 'The Business answers, from the part');
  const node = (await import('node:child_process')).spawnSync('powershell.exe', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '${partsDir}*node.exe' }).Count`], { encoding: 'utf8' }).stdout.trim();
  check(Number(node) >= 1, 'it runs on the part’s own Node.js', node);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.app-sidebar', { timeout: 30000 });
  await openWing(page, 'The Company');
  await page.waitForFunction(() => !document.body.innerText.includes('Starting Paperclip'), { timeout: 120000 }).catch(() => null);
  await sleep(4000);
  await page.screenshot({ path: path.join(shots, 'part-company-ready.png') });

  if (automation) {
    const before = restarts;
    await setUp(page, { label: 'Automation', wing: 'Automation', ready: () => document.body.innerText.includes('POWERED BY ACTIVEPIECES') && !document.body.innerText.includes('Set up Automation') });
    // The server starts again with the part, then Activepieces' API (which serves the builder) starts from it.
    let api = false;
    for (let i = 0; i < 150 && !api; i++) {
      await sleep(2000);
      api = restarts > before && (await fetch('http://127.0.0.1:3210/api/v1/flags').then((r) => r.ok, () => false));
    }
    check(restarts > before, 'LiferOS’s server started again by itself for Automation', String(restarts - before));
    check(api, 'Automation’s API answers, from the part');
    const builder = await fetch('http://127.0.0.1:3210/').then(async (r) => r.ok && (await r.text()).includes('<div id="root"'), () => false);
    check(builder, 'its builder is served by the API itself (no development server)');
    const onPartNode = (await import('node:child_process')).spawnSync('powershell.exe', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '${partsDir}\\automation\\node\\node.exe' }).Count`], { encoding: 'utf8' }).stdout.trim();
    check(Number(onPartNode) >= 2, 'it runs on the part’s own Node.js (its API and worker)', onPartNode);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.app-sidebar', { timeout: 30000 });
    await openWing(page, 'Automation');
    await page.waitForFunction(() => !document.body.innerText.includes('Starting Activepieces'), { timeout: 180000 }).catch(() => null);
    await sleep(8000);
    // The builder in its frame: its API lets LiferOS's address frame it (frame-ancestors), and it draws.
    const ancestors = await fetch('http://127.0.0.1:3210/').then((r) => r.headers.get('content-security-policy') ?? '', () => '');
    check(ancestors.includes(`http://localhost:${PORT}`), 'Automation lets LiferOS show its builder in a frame', ancestors);
    const frame = page.frames().find((f) => f.url().startsWith('http://localhost:3210') || f.url().startsWith('http://127.0.0.1:3210'));
    const drawn = frame ? await frame.evaluate(() => document.body?.innerText.trim().length ?? 0).catch(() => 0) : 0;
    check(drawn > 0, 'the builder draws in LiferOS’s frame', `${frame?.url() ?? 'no frame'}: ${drawn} characters`);
    // Built with VITE_LIFEROS: what LiferOS looks after itself (each person's project and its members) isn't offered.
    const builderText = frame ? await frame.evaluate(() => document.body?.innerText ?? '').catch(() => '') : '';
    check(drawn > 0 && !builderText.includes('Add Members'), 'the builder is LiferOS’s edition (no Add Members)', builderText.slice(0, 160));
    await page.screenshot({ path: path.join(shots, 'part-automation-ready.png') });
  } else console.log('(Automation’s part isn’t built yet: skipped)');

  check(errors.length === 0, 'nothing threw on the page', errors.join(' | '));
  await context.close();
} catch (error) {
  fail(`the test stopped: ${error instanceof Error ? error.stack : String(error)}`);
} finally {
  await browser.close();
  server.removeAllListeners('exit');
  server.send?.({ type: 'stop' });
  await sleep(3000);
  // What the test started is stopped before its folder goes: the whole tree behind each test port (LiferOS's
  // background runner and what it runs), then anything still running from the parts folder.
  const { spawnSync } = await import('node:child_process');
  const script = [
    'foreach ($port in 3110, 3210) {',
    '  foreach ($c in (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)) {',
    '    $id = $c.OwningProcess; $top = $id',
    '    for ($i = 0; $i -lt 4; $i++) { $p = Get-CimInstance Win32_Process -Filter "ProcessId=$top"; $up = Get-CimInstance Win32_Process -Filter "ProcessId=$($p.ParentProcessId)"; if ($up -and $up.CommandLine -match "background-runner|launch\\.mjs|tsx") { $top = $up.ProcessId } else { break } }',
    '    taskkill /PID $top /T /F | Out-Null',
    '  }',
    '}',
    `foreach ($r in 1..3) { Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '${partsDir}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; Start-Sleep 1 }`,
  ].join('\n');
  spawnSync('powershell.exe', ['-NoProfile', '-Command', script], { stdio: 'ignore' });
  try {
    fs.rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 1000 });
  } catch (error) {
    console.log(`(the test's folder ${data} is still in use and stays: ${error.code})`);
  }
}
console.log(`Pictures: ${shots}`);
finish();
