// The Academy's Learning view in real Chrome, on a UI-only LiferOS this test starts itself on port 5178 (the installed
// app keeps 5175), as the test person on this computer: four weeks of learning apps, reading (on the phone and on a
// computer), focus and flashcards put on the Temple's record the way LiferOS counts them; the tiles, the stacked chart
// with its tooltip, the table view, 12 weeks by week, the levels, the view remembered, and both looks. Any error the
// page throws fails the test. Run: npm run test:academy:learning. Pictures in tests/.out/academy/learning.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, TEST_PERSON as ME, check as checkThat, finish, outDir, profileDir, puppeteer as loadPuppeteer, sleep } from '../helpers.mjs';

const { createServer } = await import('vite');
const react = (await import('@vitejs/plugin-react')).default;
const tailwindcss = (await import('@tailwindcss/vite')).default;
const { gevShellPlugin } = await import('../../vite-plugins/gevShell.mjs');
const { gevContainerUnitsPlugin } = await import('../../vite-plugins/gevContainerUnits.mjs');

const check = (name, ok, detail = '') => checkThat(ok, name, detail);
const PORT = 5178;
const ORIGIN = `http://localhost:${PORT}`;
const shots = outDir('academy', 'learning');
const server = await createServer({
  configFile: false,
  root: ROOT,
  plugins: [react(), tailwindcss(), gevShellPlugin(), gevContainerUnitsPlugin()],
  resolve: { alias: { '@': path.join(ROOT, 'src') } },
  optimizeDeps: { entries: ['index.html'], exclude: ['@huggingface/transformers', 'kokoro-js'] },
  worker: { format: 'es' },
  server: { port: PORT, strictPort: true, watch: { ignored: ['**/core/**', '**/apps/**', '**/skills/**', '**/tests/.out/**', '**/*.md', '**/dist*/**', '**/release/**'] } },
  logLevel: 'error',
});
await server.listen();

const puppeteer = loadPuppeteer();
const browser = await puppeteer.launch({
  headless: true,
  protocolTimeout: 120_000,
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  userDataDir: (fs.rmSync(profileDir('academy-learning'), { recursive: true, force: true }), profileDir('academy-learning')),
  args: ['--no-first-run', '--no-default-browser-check'],
});

const errors = [];
const dayBack = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const clickText = async (page, selector, text) => {
  const done = await page.evaluate(
    (sel, t) => {
      const el = [...document.querySelectorAll(sel)].find((e) => e.textContent?.trim() === t || e.getAttribute('title') === t);
      if (!el) return false;
      el.click();
      return true;
    },
    selector,
    text,
  );
  if (!done) throw new Error(`nothing to click: ${selector} “${text}”`);
};

try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => {
    errors.push(String(e));
    console.log(`page error: ${String(e).slice(0, 400)}`);
  });
  await page.setViewport({ width: 1360, height: 1000 });
  await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await page.evaluate((me) => {
    sessionStorage.setItem('liferos.stayLocal', 'yes');
    localStorage.setItem('liferos.people.v1', JSON.stringify({ people: [{ id: me, name: 'Sam Carter', role: '', title: '', avatar: '🦊', color: 'violet', setUp: true }], activeId: me }));
    localStorage.setItem('liferos.theme', 'light');
    localStorage.setItem('liferos.desktop.welcomed', '1');
    localStorage.setItem('liferos.academy.view', 'learning');
  }, ME);
  await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await page.waitForSelector('.app-toolbar', { timeout: 240_000 });
  await clickText(page, '.app-sidebar button, .app-sidebar a', 'The Academy').catch(async () => {
    await page.evaluate(() => [...document.querySelectorAll('.app-sidebar button, .app-sidebar a')].find((e) => e.textContent?.includes('Academy'))?.click());
  });
  await page.waitForSelector('.learning-view', { timeout: 60_000 });
  check('the Academy opens on Learning, remembered in this browser', true);

  await page.waitForSelector('.learning-view .crm-dash__empty', { timeout: 30_000 });
  check('with nothing counted, the chart says where time comes from', (await page.$eval('.learning-view .crm-dash__empty', (e) => e.textContent ?? '')).includes('Learning apps'));

  // Four weeks of the record, as LiferOS writes it: learning apps per phone per day, reading sessions (phone) and a
  // computer's reading, focus time on a computer, a Deep focus session, flashcard reviews.
  const days = Array.from({ length: 30 }, (_, i) => dayBack(i));
  await page.evaluate(async (list) => {
    const temple = await import('/src/lib/temple/store.ts');
    const at = (day) => new Date(`${day}T12:00:00`).toISOString();
    const changes = list.map((day, i) => {
      const add = {};
      if (i % 2 === 0) add['learning:phone-a'] = { kind: 'learning-time', label: 'learning', at: at(day), xp: { 'knowledge.academy': 10 }, amount: 20 };
      if (i % 3 === 0) add[`reading:phone-${i}`] = { kind: 'reading-time', label: 'reading', at: at(day), xp: { 'knowledge.reading': 15 }, amount: 30 };
      if (i % 4 === 0) add['computer:reading:pc'] = { kind: 'reading-time', label: 'reading', at: at(day), xp: { 'knowledge.reading': 5 }, amount: 10 };
      if (i % 2 === 1) add['computer:focus:pc'] = { kind: 'focus-time', label: 'focus', at: at(day), xp: { 'dexterity.focus': 45 }, amount: 90 };
      if (i === 1) add['deep:s1'] = { kind: 'deep-focus', label: 'deep', at: at(day), xp: { 'dexterity.focus': 10 }, amount: 50 };
      if (i % 5 === 0) add['cards:deck'] = { kind: 'cards', label: 'cards', at: at(day), xp: { 'knowledge.remembering': 20 }, amount: 12 };
      return { day, add };
    });
    temple.record(changes);
  }, days);
  await page.waitForFunction(() => document.querySelectorAll('.learning-view .crm-dash__mark').length >= 28, { timeout: 30_000 });

  // In the last 28 days (i = 0..27): learning 14 × 20, reading 10 × 30 + 7 × 10, focus 14 × 90, cards 6 × 12.
  const tiles = await page.$$eval('.learning-view__tiles .crm-dash__tile', (els) => els.map((e) => [e.querySelector('.crm-dash__tile-label')?.textContent?.trim(), e.querySelector('.crm-dash__tile-value')?.textContent?.trim()]));
  check('Learning apps: 4 h 40 min in four weeks', tiles[0]?.[1] === '4 h 40 min', JSON.stringify(tiles));
  check('Reading, phone and computer together: 6 h 10 min', tiles[1]?.[1] === '6 h 10 min', JSON.stringify(tiles));
  check('Focus: 21 h (a Deep focus session isn’t counted twice)', tiles[2]?.[1] === '21 h', JSON.stringify(tiles));
  check('Flashcards reviewed: 72', tiles[3]?.[1] === '72', JSON.stringify(tiles));
  const marks = await page.$$eval('.learning-view .crm-dash__card[data-wide] .crm-dash__mark', (els) => els.length);
  check('a column for each of the 28 days', marks === 28, String(marks));
  const legend = await page.$$eval('.learning-view .crm-dash__legend li', (els) => els.map((e) => e.textContent?.trim()));
  check('a key names the three kinds of time', legend.join('|') === 'Learning apps|Reading|Focus', legend.join('|'));
  const summary = await page.$eval('.learning-view__summary', (e) => e.textContent ?? '');
  check('the days with learning are counted', summary.includes('28 days with learning'), summary);

  // The tooltip: yesterday (index 1) had focus and the Deep focus session.
  const yesterday = (await page.$$('.learning-view .crm-dash__card[data-wide] .crm-dash__mark'))[26];
  await yesterday.evaluate((el) => el.focus());
  await sleep(200);
  const tip = await page.$eval('.learning-view .crm-dash__tip', (e) => e.textContent ?? '').catch(() => '');
  check('focusing a column shows its tooltip, with the Deep focus session', tip.includes('Focus: 1 h 30 min') && tip.includes('1 Deep focus session'), tip);
  await page.screenshot({ path: path.join(shots, 'learning-light.png'), fullPage: true });

  // The table view.
  await page.evaluate(() => (document.activeElement instanceof HTMLElement || document.activeElement instanceof SVGElement) && document.activeElement.blur());
  await page.click('.learning-view .crm-dash__card[data-wide] .segmented__item[data-value="table"]');
  await page.waitForSelector('.learning-view .crm-dash__table', { timeout: 10_000 });
  const rows = await page.$$eval('.learning-view .crm-dash__card[data-wide] .crm-dash__table tbody tr', (els) => els.length);
  check('the table lists each day', rows === 28, String(rows));

  // Twelve weeks, week by week.
  await clickText(page, '.learning-view__bar .segmented__item', '12 weeks');
  await sleep(300);
  const title = await page.$eval('.learning-view .crm-dash__card[data-wide] .crm-dash__card-title', (e) => e.textContent ?? '');
  check('12 weeks shows time each week', title === 'Time each week', title);

  // The levels.
  const levels = await page.$$eval('.learning-levels__name', (els) => els.map((e) => e.textContent?.trim()));
  check('the levels it grows: Academy, Reading, Remembering, Focus', levels.length === 4 && levels[0].startsWith('Academy') && levels[3].startsWith('Focus'), levels.join('|'));

  // Dark.
  await page.evaluate(() => {
    localStorage.setItem('liferos.theme', 'dark');
    document.documentElement.classList.add('dark');
  });
  await clickText(page, '.learning-view__bar .segmented__item', '4 weeks');
  await sleep(400);
  await page.screenshot({ path: path.join(shots, 'learning-dark.png'), fullPage: true });

  // Narrow.
  await page.setViewport({ width: 820, height: 1000 });
  await sleep(400);
  await page.screenshot({ path: path.join(shots, 'learning-narrow.png'), fullPage: true });

  check('no errors on the page', errors.length === 0, errors.join('\n'));
} catch (error) {
  check(`the test ran to its end (${String(error?.message ?? error).slice(0, 300)})`, false);
} finally {
  await browser.close();
  await server.close();
}
finish();
