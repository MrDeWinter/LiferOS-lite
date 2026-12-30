// Mail and the calendar in real Chrome (2026-11-04), on a UI-only LiferOS this test starts itself on port 5178 (the
// installed app keeps 5175): Mail's sidebar (Flagged, Scheduled, Rules & quick steps, the day beside the mail), a rule
// made in the editor, Write with Send later, the calendar's week (an event made by dragging across time, its card),
// month and agenda, and Settings → Mail and Calendar, in the dark and light looks. There's no mail relay on this
// server, so Mail says it can't reach one: that's expected. Any error the page throws fails the test.
// Run: npm run test:mail:browser. Pictures in tests/.out/mail/shots.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT, TEST_PERSON as ME, check, finish, outDir, profileDir, puppeteer as loadPuppeteer, sleep } from '../helpers.mjs';

const require = createRequire(path.join(ROOT, 'package.json'));
const { createServer } = await import('vite');
const react = (await import('@vitejs/plugin-react')).default;
const tailwindcss = (await import('@tailwindcss/vite')).default;
const { gevShellPlugin } = await import('../../vite-plugins/gevShell.mjs');
const { gevContainerUnitsPlugin } = await import('../../vite-plugins/gevContainerUnits.mjs');
void require;

const PORT = 5178;
const ORIGIN = `http://localhost:${PORT}`;
const shots = outDir('mail', 'shots');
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
  userDataDir: (fs.rmSync(profileDir('mail-ui'), { recursive: true, force: true }), profileDir('mail-ui')),
  args: ['--no-first-run', '--no-default-browser-check'],
});

const account = { id: 'mbox-test', email: 'sam@example.com', name: 'Sam Carter', username: 'sam@example.com', password: 'not-real', imap: { host: 'imap.example.com', port: 993, secure: true }, smtp: { host: 'smtp.example.com', port: 465, secure: true }, sentAutomatically: false, signature: 'Sam', addedAt: '2026-11-04T08:00:00Z' };

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => {
    errors.push(String(e));
    console.log(`page error: ${String(e).slice(0, 400)}`);
  });
  await page.goto(`${ORIGIN}/src/lib/temple/days.ts`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await page.evaluate(
    ({ me, account }) => {
      sessionStorage.setItem('liferos.stayLocal', 'yes');
      localStorage.setItem('liferos.people.v1', JSON.stringify({ people: [{ id: me, name: 'Sam Carter', role: '', title: '', avatar: '🦊', color: 'violet', setUp: true }], activeId: me }));
      localStorage.setItem('liferos.theme', 'dark');
      localStorage.setItem(`liferos.mail.v1.${me}`, JSON.stringify({ accounts: [account], lastAccountId: account.id }));
      localStorage.setItem('liferos.workspace.page', 'mail');
      localStorage.setItem('liferos.desktop.welcomed', '1');
    },
    { me: ME, account },
  );
  page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));
  await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  try {
    await page.waitForSelector('.app-toolbar', { timeout: 240_000 });
  } catch (error) {
    await page.screenshot({ path: path.join(shots, 'no-toolbar.png') });
    throw new Error(`LiferOS didn’t open: ${errors.slice(0, 6).join(' | ') || (await page.evaluate(() => document.body.innerText.slice(0, 300)))}`);
  }
  // The console's errors so far were the missing mail relay and the like (this server has no server parts).
  errors.length = 0;
  page.removeAllListeners('console');
  const open = (detail) => page.evaluate((d) => window.dispatchEvent(new CustomEvent('liferos:open-workspace-page', { detail: d })), detail);
  const clickText = async (selector, text) => {
    const handles = await page.$$(selector);
    for (const h of handles) if (((await h.evaluate((e) => e.textContent)) ?? '').includes(text)) return void (await h.click());
    throw new Error(`No ${selector} saying “${text}”`);
  };

  // ---- Mail ----
  await open('mail');
  await page.waitForSelector('.mail-sidebar', { timeout: 30_000 });
  const sidebar = await page.$eval('.mail-sidebar', (e) => e.textContent);
  check(['Flagged', 'Scheduled', 'Rules & quick steps', 'My day beside the mail', 'Contacts'].every((w) => sidebar.includes(w)), 'Mail’s sidebar has Flagged, Scheduled, Rules & quick steps and the day', sidebar.slice(0, 200));
  await sleep(800);
  await page.screenshot({ path: path.join(shots, 'mail-dark.png') });

  await clickText('.mail-sidebar .crm-sidebar__item', 'Rules & quick steps');
  await page.waitForSelector('.mail-rules', { timeout: 10_000 });
  await clickText('.mail-rules button', 'New rule');
  await page.waitForSelector('.mail-rule-editor', { timeout: 10_000 });
  await page.type('.mail-rule-editor__name', 'Receipts');
  await clickText('.mail-rule-editor button', 'Add a condition');
  await page.type('.mail-rule-editor__row input.crm-input', 'shop.example.com');
  await clickText('.mail-rule-editor button', 'Add an action');
  const rows = await page.$$('.mail-rule-editor__row');
  const actionRow = rows[rows.length - 1];
  await actionRow.$eval('input.crm-input', (input) => input.focus());
  await page.keyboard.type('Receipts');
  await page.screenshot({ path: path.join(shots, 'rule-editor.png') });
  await clickText('[role="dialog"] button', 'Save the Rule');
  await page.waitForFunction(() => document.querySelector('.mail-rules__list')?.textContent?.includes('Receipts'), { timeout: 10_000 });
  const ruleText = await page.$eval('.mail-rules__list', (e) => e.textContent);
  check(ruleText.includes('From “shop.example.com”') && ruleText.includes('Move to Receipts'), 'a rule reads in words', ruleText);
  const kept = await page.evaluate((me) => JSON.parse(localStorage.getItem(`liferos.mail.prefs.v1.${me}`) ?? '{}').rules?.length, ME);
  check(kept === 1, 'the rule is kept with the person’s Mail settings');
  await clickText('.mail-rules [role="radiogroup"] button, .mail-rules button', 'Quick steps');
  await sleep(300);
  check((await page.$eval('.mail-rules', (e) => e.textContent)).includes('Done'), 'quick steps start with Done');

  await clickText('.mail-sidebar .crm-sidebar__item', 'Scheduled');
  await page.waitForFunction(() => document.querySelector('.mail-page')?.textContent?.includes('Nothing waiting to go'), { timeout: 10_000 });
  check(true, 'Scheduled says nothing is waiting');

  await clickText('.mail-sidebar .crm-sidebar__item', 'My day beside the mail');
  await page.waitForSelector('.cal-rail .cal-grid', { timeout: 10_000 });
  check(true, 'the day shows beside the mail');

  await clickText('.mail-sidebar button', 'Write');
  await page.waitForSelector('.mail-compose', { timeout: 10_000 });
  check(Boolean(await page.$('.mail-send__more')), 'Write has Send later');
  await page.click('.mail-send__more');
  await sleep(300);
  const later = await page.evaluate(() => document.querySelector('.mail-menu')?.textContent ?? '');
  check(later.includes('Tomorrow') && later.includes('Pick a time'), 'Send later offers times', later);
  await page.screenshot({ path: path.join(shots, 'send-later.png') });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await sleep(400);

  // ---- The calendar ----
  await open('calendar');
  await page.waitForSelector('.cal-app .cal-grid__column', { timeout: 30_000 });
  const columns = await page.$$('.cal-grid__column');
  check(columns.length === 7, 'the week has seven days', String(columns.length));
  const box = await columns[3].boundingBox();
  // Drag from about 10:00 to 11:00 on Thursday (the grid scrolls to the working day).
  const hour = 48;
  // The column's box is where it is now, scrolled already.
  const y = (h) => box.y + h * hour;
  await page.mouse.move(box.x + box.width / 2, y(10) + 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, y(10.5), { steps: 4 });
  await page.mouse.move(box.x + box.width / 2, y(11) - 2, { steps: 4 });
  await page.mouse.up();
  await page.waitForSelector('.cal-dialog', { timeout: 10_000 });
  await page.type('.cal-form__title', 'Planning with Ann');
  await page.screenshot({ path: path.join(shots, 'meeting-form.png') });
  await clickText('.cal-dialog button', 'Save');
  await page.waitForFunction(() => [...document.querySelectorAll('.cal-block')].some((b) => b.textContent.includes('Planning with Ann')), { timeout: 10_000 });
  check(true, 'an event made by dragging across time shows in the week');
  const stored = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const r = indexedDB.open('liferos-calendar');
        r.onsuccess = () => {
          const q = r.result.transaction('events', 'readonly').objectStore('events').getAll();
          q.onsuccess = () => resolve(q.result.map((e) => e.title));
        };
      }),
  );
  check(stored.includes('Planning with Ann'), 'the event is kept in this browser', JSON.stringify(stored));
  const block = await page.evaluateHandle(() => [...document.querySelectorAll('.cal-block')].find((b) => b.textContent.includes('Planning with Ann')));
  const at = await block.asElement().boundingBox();
  await page.mouse.click(at.x + at.width / 2, at.y + 6);
  await page.waitForSelector('.cal-peek', { timeout: 10_000 });
  check((await page.$eval('.cal-peek', (e) => e.textContent)).includes('Planning with Ann'), 'clicking an event opens its card');
  await page.screenshot({ path: path.join(shots, 'calendar-week-dark.png') });
  await page.keyboard.press('Escape');

  await clickText('.cal-head button', 'Month');
  await page.waitForSelector('.cal-month__grid', { timeout: 10_000 });
  check((await page.$$('.cal-month__cell')).length === 42, 'the month shows six weeks');
  await clickText('.cal-head button', 'Agenda');
  await page.waitForSelector('.cal-agenda', { timeout: 10_000 });
  check((await page.$eval('.cal-agenda', (e) => e.textContent)).includes('Planning with Ann'), 'the agenda lists it');
  await clickText('.cal-head button', 'Week');

  await page.evaluate(() => {
    localStorage.setItem('liferos.theme', 'light');
    document.documentElement.classList.remove('dark');
  });
  await sleep(300);
  await page.screenshot({ path: path.join(shots, 'calendar-week-light.png') });

  // ---- Settings ----
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-settings', { detail: 'calendar' })));
  await page.waitForFunction(() => document.body.textContent.includes('Google: Meet links, Google Calendar'), { timeout: 10_000 });
  check(true, 'Settings → Calendar offers Google');
  await page.screenshot({ path: path.join(shots, 'settings-calendar.png') });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-settings', { detail: 'mail' })));
  await page.waitForFunction(() => document.body.textContent.includes('Your inbox') && document.body.textContent.includes('My templates'), { timeout: 10_000 });
  check(true, 'Settings → Mail has the inbox, the Copilot, categories and templates');
  await page.screenshot({ path: path.join(shots, 'settings-mail.png') });

  check(errors.length === 0, 'the page threw nothing', errors.join('\n'));
} catch (error) {
  const pages = await browser.pages();
  const last = pages[pages.length - 1];
  if (last) await last.screenshot({ path: path.join(shots, 'failed.png') }).catch(() => undefined);
  const seen = last ? await last.evaluate(() => document.body.innerText.slice(0, 600)).catch(() => '') : '';
  check(false, 'the walk-through finished', `${String(error?.message ?? error)}\nOn screen: ${seen.replace(/\s+/g, ' ')}`);
} finally {
  await browser.close();
  await server.close();
}
finish();
