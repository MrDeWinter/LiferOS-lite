// Training's Stage 4 on the computer, in Chrome: an agent's suggested change shown with what it
// changes, Accept putting it into the routine; an agent's own change with Undo; Strong's CSV brought in, its names
// matched and checked, only the last week earning XP, taken back whole; every workout out as Strong's CSV; the
// Training coach on the Training tab and in Settings. Runs on its own UI-only dev server (5178), as the test person,
// with no Business (the Coach says so). Run: npm run test:training:stage4
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, TEST_PERSON as ME, check, finish, outDir, profileDir, puppeteer as loadPuppeteer, sleep } from '../helpers.mjs';

const { createServer } = await import('vite');
const react = (await import('@vitejs/plugin-react')).default;
const tailwindcss = (await import('@tailwindcss/vite')).default;
const { gevShellPlugin } = await import('../../vite-plugins/gevShell.mjs');
const { gevContainerUnitsPlugin } = await import('../../vite-plugins/gevContainerUnits.mjs');

const PORT = 5178;
const ORIGIN = `http://localhost:${PORT}`;
const shots = outDir('training', 'stage4');
const downloads = path.join(shots, 'downloads');
fs.rmSync(downloads, { recursive: true, force: true });
fs.mkdirSync(downloads, { recursive: true });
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
  userDataDir: (fs.rmSync(profileDir('training-stage4'), { recursive: true, force: true }), profileDir('training-stage4')),
  args: ['--no-first-run', '--no-default-browser-check'],
});

const errors = [];
const clickText = async (page, selector, text) => {
  const done = await page.evaluate(
    (sel, t) => {
      const el = [...document.querySelectorAll(sel)].find((e) => e.textContent?.trim().includes(t));
      if (!el) return false;
      el.click();
      return true;
    },
    selector,
    text,
  );
  if (!done) throw new Error(`nothing to click: ${selector} “${text}”`);
};
const inner = (page, selector) => page.evaluate((sel) => document.querySelector(sel)?.innerText ?? '', selector);
const openTemple = async (page) => {
  await page.evaluate(() => localStorage.setItem('liferos.temple.tab', 'training'));
  await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await page.waitForSelector('.app-toolbar', { timeout: 240_000 });
  await clickText(page, '.app-sidebar button, .app-sidebar a', 'The Temple');
  await page.waitForSelector('.training', { timeout: 60_000 });
};
const waitFor = async (page, test, ms = 20_000) => {
  const at = Date.now();
  while (Date.now() - at < ms) {
    if (await page.evaluate(test)) return true;
    await sleep(250);
  }
  return false;
};
const pad = (n) => String(n).padStart(2, '0');
const dayBack = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => errors.push(String(e)));
  const cdp = await page.createCDPSession();
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  await page.goto(`${ORIGIN}/src/lib/temple/days.ts`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await page.evaluate((me) => {
    sessionStorage.setItem('liferos.stayLocal', 'yes');
    localStorage.setItem('liferos.people.v1', JSON.stringify({ people: [{ id: me, name: 'Sam Carter', role: '', title: '', avatar: '🦊', color: 'violet', setUp: true }], activeId: me }));
    localStorage.setItem('liferos.theme', 'dark');
    localStorage.setItem('liferos.temple.training.section', 'plan');
    localStorage.setItem('liferos.desktop.welcomed', '1');
    // A Training coach chosen (no Business runs here, so asking it says so).
    localStorage.setItem(`liferos.training.coach.v1.${me}`, JSON.stringify({ on: true, agent: { id: 'agent-coach', companyId: 'company-x', name: 'Training coach' } }));
  }, ME);
  await openTemple(page);
  await page.emulateFocusedPage(true);
  await waitFor(page, () => !document.querySelector('.training-note[role="status"]'), 60_000);

  // ---- An agent's suggestion and its own change, as the connector saves them ----
  await page.evaluate(async () => {
    const temple = await import('/src/lib/temple/store.ts');
    const at = new Date().toISOString();
    const ex = (exercise, sets, reps, top) => ({ id: exercise, exercise, sets: Array.from({ length: sets }, () => ({ kind: 'work', reps, repsTop: top })), restSeconds: 120, progression: 'double', stepKg: 2.5 });
    const upper = { kind: 'routine', id: 'routine-e2e-upper', title: 'Upper', days: [1, 4], position: 1, exercises: [ex('repdb:bench-press', 4, 6, 8), ex('repdb:barbell-row', 3, 8, 10)], createdAt: at };
    const lower = { kind: 'routine', id: 'routine-e2e-lower', title: 'Lower', days: [2, 5], position: 2, exercises: [ex('repdb:squat', 4, 5, 8)], changedBy: { by: 'Training coach', at, why: 'Squats went up every session, so a fourth set.', before: { title: 'Lower', days: [2, 5], exercises: [ex('repdb:squat', 3, 5, 8)] } }, createdAt: at };
    const change = { kind: 'routine', id: 'routine-e2e-s1', title: 'Upper', days: [1, 4], position: 0, exercises: [ex('repdb:bench-press', 3, 6, 8), ex('repdb:barbell-row', 3, 8, 10), ex('repdb:lat-pulldown', 3, 8, 12)], suggested: { by: 'Training coach', why: 'Your back had half the sets your chest did last week.', at, replaces: 'routine-e2e-upper' }, createdAt: at };
    for (const item of [upper, lower, change]) temple.saveItem(item);
  });
  await page.waitForSelector('.training-suggestion', { timeout: 15_000 });
  // The cards fade in, and hidden words read as none.
  await page.waitForFunction(() => ['.training-suggestion', '.training-coach', '.training-routine'].every((s) => document.querySelector(s)?.innerText.trim()), { timeout: 10_000 }).catch(() => undefined);
  const card = await inner(page, '.training-suggestion');
  check(/A change to Upper/.test(card) && /Adds Lat Pulldown: 3 × 8–12 reps/.test(card) && /Barbell Bench Press: 3 × 6–8 reps \(was 4 × 6–8 reps\)/.test(card) && /Suggested by Training coach/.test(card), 'a suggested change says what it changes, who suggested it and why', card.replace(/\n/g, ' | '));
  const lowerCard = await page.evaluate(() => [...document.querySelectorAll('.training-routine')].find((r) => r.querySelector('.training-routine__title')?.textContent === 'Lower')?.innerText ?? '');
  check(/Changed by Training coach/.test(lowerCard) && /fourth set/.test(lowerCard) && /Undo/.test(lowerCard), 'an agent’s own change says so, with Undo', lowerCard.replace(/\n/g, ' | ').slice(0, 200));
  const strip = await inner(page, '.training-coach');
  check(/Training coach/.test(strip) && /Ask for a look at your training/.test(strip), 'the Training coach can be asked from the Training tab', strip);
  await page.screenshot({ path: path.join(shots, 'suggested-dark.png'), fullPage: true });

  await clickText(page, '.training-suggestion button', 'Accept');
  const accepted = await waitFor(page, () => !document.querySelector('.training-suggestion'));
  const upperNow = await page.evaluate(() => [...document.querySelectorAll('.training-routine')].find((r) => r.querySelector('.training-routine__title')?.textContent === 'Upper')?.innerText ?? '');
  check(accepted && /Lat Pulldown/.test(upperNow), 'Accept puts the change into the routine', upperNow.replace(/\n/g, ' | ').slice(0, 200));
  await page.evaluate(() => [...document.querySelectorAll('.training-routine__changed button')].find((b) => b.textContent?.includes('Undo'))?.click());
  const undone = await waitFor(page, () => !document.querySelector('.training-routine__changed'));
  const sets = await page.evaluate(async () => (await import('/src/lib/temple/store.ts')).templeState().items.find((i) => i.id === 'routine-e2e-lower')?.exercises[0]?.sets.length);
  check(undone && sets === 3, 'Undo puts back what the agent changed', String(sets));

  // The coach, asked without The Business running, says so.
  await clickText(page, '.training-coach button', 'Ask for a look');
  await page.waitForSelector('.training-coach__said', { timeout: 15_000 });
  check(/isn’t running/.test(await inner(page, '.training-coach__said')), 'asking the coach with The Business stopped says so', await inner(page, '.training-coach__said'));

  // ---- Strong's CSV in ----
  const recent = dayBack(2);
  const old = dayBack(30);
  const csv = [
    'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE',
    ...[1, 2, 3, 4].map((n) => `${recent} 18:00:00,"Push Day",1h 2m,"Bench Press (Barbell)",${n},60,8,0,0,"","",`),
    `${recent} 18:00:00,"Push Day",1h 2m,"Bicep Curl (Barbell)",1,25,10,0,0,"","",`,
    `${recent} 18:00:00,"Push Day",1h 2m,"Grandma Carry",1,20,0,40,0,"","",`,
    ...[1, 2, 3].map((n) => `${old} 07:30:00,"Legs",50m,"Squat (Barbell)",${n},100,5,0,0,"","",`),
  ].join('\n');
  const file = path.join(shots, 'strong.csv');
  fs.writeFileSync(file, csv);
  await clickText(page, '.training-recent button', 'Import');
  await page.waitForSelector('.training-import input[type="file"]', { timeout: 10_000 });
  await (await page.$('.training-import input[type="file"]')).uploadFile(file);
  await page.waitForSelector('.training-import__name', { timeout: 20_000 });
  await waitFor(page, () => [...document.querySelectorAll('.training-import__to')].every((t) => !t.textContent?.startsWith('…')));
  const rows = await page.evaluate(() => [...document.querySelectorAll('.training-import__name')].map((r) => `${r.querySelector('.training-import__from')?.textContent} → ${r.querySelector('.training-import__to')?.textContent} [${r.getAttribute('data-certainty')}]`));
  check(/Strong’s export/.test(await inner(page, '.training-import__file')), 'Strong’s export is recognised');
  check(rows.some((r) => /^Bench Press \(Barbell\).*→ Barbell Bench PressMatched \[sure\]/.test(r)), 'a name matched surely', rows.join(' | '));
  check(rows.some((r) => /^Bicep Curl \(Barbell\).*→ Barbell Curl.*\[check\]/.test(r)), 'a likely one, to check', rows.join(' | '));
  check(rows.some((r) => /^Grandma Carry.*Your own exercise/.test(r)), 'one nothing matches becomes the person’s own', rows.join(' | '));
  const preview = await inner(page, '.training-import__preview');
  check(/2 workouts/.test(preview) && /1 done in the last 7 days earns XP/.test(preview), 'the preview says what comes in and what earns XP', preview.replace(/\n/g, ' | '));
  await page.screenshot({ path: path.join(shots, 'import-dark.png') });
  // Leave the barbell curl out, from its picker.
  await page.evaluate(() => [...document.querySelectorAll('.training-import__name')].find((r) => r.textContent?.includes('Bicep Curl (Barbell)'))?.querySelector('button')?.click());
  await clickText(page, '.training-import__picker button', 'Leave it out');
  check(/Left out/.test(await page.evaluate(() => [...document.querySelectorAll('.training-import__name')].find((r) => r.textContent?.includes('Bicep Curl (Barbell)'))?.textContent ?? '')), 'a name can be left out');
  await clickText(page, '.crm-dialog button[type="submit"]', 'Import 2 workouts');
  await page.waitForSelector('.training-import__done', { timeout: 20_000 });
  check(/Brought in 2 workouts/.test(await inner(page, '.training-import__done')), 'it says what came in', await inner(page, '.training-import__done'));
  const kept = await page.evaluate(async () => {
    const w = (await import('/src/lib/training/workoutStore.ts')).workoutsState().workouts.filter((x) => x.imported);
    const temple = (await import('/src/lib/temple/store.ts')).templeState();
    const own = temple.items.filter((i) => i.kind === 'exercise').map((i) => i.title);
    const xp = (id, day) => Object.entries(temple.days[day]?.entries ?? {}).filter(([k]) => k.startsWith(`training:${id}`)).length;
    return { count: w.length, names: w.flatMap((x) => x.exercises.map((e) => e.name)), own, xp: w.map((x) => [x.title, xp(x.id, x.day)]) };
  });
  check(kept.count === 2 && kept.names.includes('Barbell Bench Press') && !kept.names.some((n) => /Barbell Curl/.test(n)) && kept.own.includes('Grandma Carry'), 'the workouts are saved with the library’s names, the own exercise made, the left-out one not', JSON.stringify(kept));
  check(kept.xp.find(([t]) => t === 'Push Day')?.[1] > 0 && kept.xp.find(([t]) => t === 'Legs')?.[1] === 0, 'only the recent one earned XP', JSON.stringify(kept.xp));
  await clickText(page, '.crm-dialog button', 'Done');
  await sleep(400);
  const listed = await inner(page, '.training-recent');
  check(/from Strong/.test(listed), 'Recent workouts say where they came from', listed.replace(/\n/g, ' | ').slice(0, 300));

  // ---- Out as Strong's CSV ----
  await clickText(page, '.training-recent button', 'Export');
  const exported = await (async () => {
    for (let i = 0; i < 40; i++) {
      const f = fs.readdirSync(downloads).find((n) => n.endsWith('.csv'));
      if (f) return fs.readFileSync(path.join(downloads, f), 'utf8');
      await sleep(250);
    }
    return '';
  })();
  check(exported.startsWith('Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps') && /Bench Press \(Barbell\)/.test(exported), 'Export writes Strong’s CSV, its names as Strong writes them', exported.slice(0, 200));

  // ---- The same file again adds nothing; the import is taken back whole ----
  await clickText(page, '.training-recent button', 'Import');
  await page.waitForSelector('.training-import__past', { timeout: 10_000 });
  check(/From Strong.*2 workouts/.test(await inner(page, '.training-import__past')), 'earlier imports are listed', await inner(page, '.training-import__past'));
  await (await page.$('.training-import input[type="file"]')).uploadFile(file);
  await page.waitForSelector('.training-import__preview', { timeout: 20_000 });
  check(/Nothing to bring in/.test(await inner(page, '.training-import__preview')), 'the same file again brings nothing in', await inner(page, '.training-import__preview'));
  await clickText(page, '.training-import__file button', 'Choose another');
  await page.waitForSelector('.training-import__past', { timeout: 10_000 });
  await clickText(page, '.training-import__past button', 'Take back');
  await page.waitForSelector('.confirm-dialog', { timeout: 10_000 });
  await clickText(page, '.confirm-dialog button', 'Take it back');
  const gone = await waitFor(page, async () => !(await import('/src/lib/training/workoutStore.ts')).workoutsState().workouts.some((w) => w.imported));
  check(gone, 'taking it back takes its workouts');
  await clickText(page, '.crm-dialog button', 'Cancel');

  // ---- Settings → The Temple → Training coach ----
  await page.evaluate(async () => (await import('/src/lib/settings.ts')).openSettings('temple'));
  await page.waitForSelector('section[aria-label="Training coach"]', { timeout: 15_000 });
  const settings = await inner(page, 'section[aria-label="Training coach"]');
  check(/Training coach/.test(settings) && /until you accept them/.test(settings), 'Settings has the Training coach, saying its suggestions wait for you', settings.replace(/\n/g, ' | ').slice(0, 300));
  await page.evaluate(() => document.querySelector('section[aria-label="Training coach"]')?.scrollIntoView());
  await page.screenshot({ path: path.join(shots, 'settings-coach-dark.png') });

  check(errors.length === 0, 'nothing threw on the pages', errors.slice(0, 5).join(' | '));
} catch (error) {
  check(false, `the test stopped: ${error instanceof Error ? error.stack : String(error)}`);
} finally {
  await browser.close();
  await server.close();
}
finish();
