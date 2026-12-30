// Runs, walks and rides over time in real Chrome, on a UI-only LiferOS this test starts
// itself on port 5178 (the installed app keeps 5175), as the test person on this computer. A dozen activities over five
// weeks are saved the way the phone saves them (`temple/activity-save`, each with its track), then: the week's distance
// on the plan; Activities' Log (a circle each, opening its page), Totals (weeks, months, the table), Records (best times
// and how they were beaten, the biggest days), Fitness (fitness, fatigue, form, zones by week) and the Heatmap (every
// route on the map); shoes' distance month by month and the reminder when they reach their distance (the bell, opening
// the Temple's activities); a quest of kilometres; the phone's history and heatmap answers; and agents' numbers, with
// routes only through the private part. Both looks. Any error the page throws fails the test.
// Run: npm run test:training:history. Pictures in tests/.out/training/history.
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
const shots = outDir('training', 'history');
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
  protocolTimeout: 180_000,
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  userDataDir: (fs.rmSync(profileDir('training-history'), { recursive: true, force: true }), profileDir('training-history')),
  args: ['--no-first-run', '--no-default-browser-check', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

const errors = [];
const watch = (page, name) => {
  page.on('pageerror', (e) => {
    errors.push(`${name}: ${String(e)}`);
    console.log(`page error (${name}): ${String(e).slice(0, 400)}`);
  });
};
const clickText = async (page, selector, text) => {
  const done = await page.evaluate(
    (sel, t) => {
      const el = [...document.querySelectorAll(sel)].find((e) => e.textContent?.trim() === t) ?? [...document.querySelectorAll(sel)].find((e) => e.textContent?.trim().includes(t));
      if (!el) return false;
      el.click();
      return true;
    },
    selector,
    text,
  );
  if (!done) throw new Error(`nothing to click: ${selector} “${text}”`);
};
const view = async (page, name) => {
  await clickText(page, '.activities-views button, .activities-views [role="radio"]', name);
  await sleep(400);
};
const dayAgo = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
  watch(page, 'first');
  await page.goto(`${ORIGIN}/src/lib/temple/days.ts`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await page.evaluate((me) => {
    sessionStorage.setItem('liferos.stayLocal', 'yes');
    localStorage.setItem('liferos.people.v1', JSON.stringify({ people: [{ id: me, name: 'Sam Carter', role: '', title: '', avatar: '🦊', color: 'violet', setUp: true }], activeId: me }));
    localStorage.setItem('liferos.theme', 'dark');
    localStorage.setItem('liferos.temple.tab', 'training');
    localStorage.setItem('liferos.temple.training.section', 'plan');
    localStorage.setItem('liferos.temple.activities.view', 'recent');
    localStorage.setItem('liferos.desktop.welcomed', '1');
  }, ME);
  await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await page.waitForSelector('.app-toolbar', { timeout: 240_000 });
  await clickText(page, '.app-sidebar button, .app-sidebar a', 'The Temple');
  await page.waitForSelector('.training', { timeout: 60_000 });
  await page.emulateFocusedPage(true);
  errors.length = 0;

  // ---- A dozen activities over five weeks, saved as the phone saves them ----
  const plan = [
    { ago: 34, sport: 'run', km: 5.2, speed: 2.75, hr: true },
    { ago: 31, sport: 'walk', km: 3.4, speed: 1.4 },
    { ago: 27, sport: 'run', km: 6.1, speed: 2.8, hr: true },
    { ago: 24, sport: 'run', km: 5.3, speed: 2.9, hr: true },
    { ago: 20, sport: 'ride', km: 22, speed: 6.5 },
    { ago: 17, sport: 'run', km: 10.4, speed: 2.85, hr: true },
    { ago: 14, sport: 'walk', km: 4.1, speed: 1.45 },
    { ago: 10, sport: 'run', km: 5.4, speed: 3.05, hr: true },
    { ago: 7, sport: 'hike', km: 8, speed: 1.2 },
    { ago: 4, sport: 'run', km: 5.6, speed: 3.15, hr: true, felt: 8 },
    { ago: 2, sport: 'walk', km: 2.8, speed: 1.4 },
    { ago: 0, sport: 'run', km: 5.1, speed: 3.25, hr: true },
  ].map((p) => ({ ...p, day: dayAgo(p.ago) }));
  const saved = await page.evaluate(
    async (me, plan) => {
      const { encodeTrack } = await import('/src/lib/training/track.ts');
      const { answerTraining } = await import('/src/lib/companion/training.ts');
      const { saveItem } = await import('/src/lib/temple/store.ts');
      const health = await import('/src/lib/temple/healthStore.ts');
      saveItem({ kind: 'body', id: health.bodyItemId(me), title: 'Body', heightCm: 178, weightKg: 72, sex: 'male', birthYear: 1990, createdAt: new Date().toISOString() });
      // No real service is asked: the weather a new run looks up by itself (Open-Meteo) is switched off here.
      saveItem({ kind: 'training', id: `training-${me}`, title: 'Training', schedule: 'weekly', unit: 'kg', restSeconds: 90, lookups: { weather: false }, createdAt: new Date().toISOString() });
      // Shoes that will reach their distance (690 km before, 700 km to replace them at).
      saveItem({ kind: 'gear', id: 'gear-e2eshoes01', title: 'Pegasus 41', type: 'shoes', sports: ['run'], isDefault: true, startM: 690_000, replaceAtM: 700_000, createdAt: new Date(Date.now() - 60 * 86400_000).toISOString() });
      const job = (op, args) => ({ id: `ask-${op}-${Math.random()}`, area: 'temple', op, args, device: { id: 'phone-e2e', name: 'Pixel', access: {} } });
      const results = [];
      for (const [k, p] of plan.entries()) {
        const start = new Date(`${p.day}T07:${String(10 + k).padStart(2, '0')}:00`);
        const seconds = Math.round((p.km * 1000) / p.speed);
        const points = [];
        let metres = 0;
        // Round a park, each a circle a little to the side of the last (so the heatmap has paths that overlap and
        // part), as long along the ground as the plan says.
        const radius = 800 + k * 15;
        for (let t = 0; t <= seconds; t++) {
          if (t) metres += p.speed + 0.15 * Math.sin(t / 150);
          const a = metres / radius;
          points.push({
            t,
            lat: 55.692 + (radius * Math.sin(a)) / 111_195 + k * 0.0002,
            lng: 12.548 + (radius * Math.cos(a)) / (111_195 * Math.cos((55.692 * Math.PI) / 180)) + (k % 3) * 0.0004,
            alt: 14 + 16 * Math.max(0, Math.sin(a * 2)),
            ...(p.hr ? { hr: Math.round(122 + Math.min(48, t / 30) + 2 * Math.sin(t / 15)) } : {}),
          });
        }
        const id = `workout-phone-e2ehist${String(k).padStart(2, '0')}`;
        const track = encodeTrack({ id, start: start.toISOString(), from: { alt: 'barometer', ...(p.hr ? { hr: 'strap' } : {}) } }, points);
        const data = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(track))));
        const workout = {
          id,
          day: p.day,
          title: `${p.sport[0].toUpperCase()}${p.sport.slice(1)} ${k + 1}`,
          startedAt: start.toISOString(),
          endedAt: new Date(start.getTime() + seconds * 1000).toISOString(),
          exercises: [],
          activity: { sport: p.sport, distanceM: p.km * 1000, movingS: seconds, elapsedS: seconds, timerS: seconds, splits: [], splitUnit: 'km', felt: p.felt ?? 5, ...(p.sport === 'run' ? { gearId: 'gear-e2eshoes01' } : {}), sensors: ['gps', 'barometer', ...(p.hr ? ['strap'] : [])] },
        };
        const answer = await answerTraining(job('activity-save', { workout, files: [{ name: 'track.json', type: 'application/json', data }] }), me);
        results.push({ id, saved: answer.saved, distance: answer.activity?.summary?.distanceM, bests: Object.keys(answer.activity?.summary?.bests ?? {}) });
      }
      // The phone's history and heatmap, as it asks.
      const history = (await answerTraining(job('activity-history', {}), me)).history;
      const runsOnly = (await answerTraining(job('activity-history', { sport: 'run', weeks: 12 }), me)).history;
      const heat = (await answerTraining(job('heatmap', {}), me)).heatmap;
      return {
        results,
        history: { weeks: history.totals.week.length, months: history.totals.month.length, years: history.totals.year.length, log: history.log.length, records: history.records.map((r) => r.key), fiveK: history.records.find((r) => r.key === '5k'), biggest: history.biggest.map((b) => b.sport), fitness: history.fitness.days.length, now: history.fitness.now, zones: history.zones.weeks.length, zoneSeconds: history.zones.weeks.reduce((s, w) => s + w.seconds.reduce((a, b) => a + b, 0), 0), gear: history.gear, sports: history.sports, all: history.tiles.all },
        runsOnly: { count: runsOnly.tiles.all.count, log: runsOnly.log.length },
        heat: { lines: heat.lines.length, wanted: heat.wanted, done: heat.done, loading: heat.loading },
      };
    },
    ME,
    plan,
  );
  check(saved.results.every((r) => r.saved === true), 'a dozen activities from the phone are saved with their routes', JSON.stringify(saved.results.map((r) => r.saved)));
  check(saved.history.weeks >= 5 && saved.history.months >= 1 && saved.history.years >= 1 && saved.history.log === 8, 'the phone’s history: totals by week, month and year, and 8 weeks of the log', JSON.stringify({ w: saved.history.weeks, m: saved.history.months, y: saved.history.years, log: saved.history.log }));
  check(saved.history.all.count === 12 && Math.abs(saved.history.all.metres - saved.results.reduce((s, r) => s + r.distance, 0)) < 2, 'all time adds up every activity', JSON.stringify(saved.history.all));
  check(['1k', '5k', '10k'].every((k) => saved.history.records.includes(k)), 'best times over 1 km, 5 km and 10 km', saved.history.records.join(', '));
  check(saved.history.fiveK.runs === 7 && saved.history.fiveK.progression.length >= 5, 'the 5 km best and each time it was beaten', JSON.stringify(saved.history.fiveK.progression.map((p) => p.seconds)));
  check(JSON.stringify(saved.history.biggest) === JSON.stringify(['run', 'walk', 'hike', 'ride']), 'the biggest days of each kind', saved.history.biggest.join(', '));
  check(saved.history.fitness >= 30 && saved.history.now && typeof saved.history.now.label === 'string', 'fitness, fatigue and form day by day, with today’s in words', JSON.stringify(saved.history.now));
  check(saved.history.zones === 12 && saved.history.zoneSeconds > 3600, 'time in heart-rate zones, 12 weeks', String(saved.history.zoneSeconds));
  check(saved.history.gear[0]?.wornOn && saved.history.gear[0].months.length === 12, 'the shoes month by month, and the day they reached their distance', JSON.stringify(saved.history.gear[0]));
  check(saved.runsOnly.count === 7 && saved.runsOnly.log === 12, 'one sport’s history, the log further back when asked', JSON.stringify(saved.runsOnly));
  check(saved.heat.wanted === 12 && saved.heat.done === 12 && saved.heat.lines === 12 && !saved.heat.loading, 'the heatmap: a line for every route', JSON.stringify(saved.heat));

  // ---- The week's distance on the plan ----
  await page.waitForSelector('.training-week-distance', { timeout: 15_000 });
  const strip = await page.evaluate(() => document.querySelector('.training-week-distance')?.textContent ?? '');
  check(/This week: .*km/.test(strip) && /activit/.test(strip), 'the plan shows this week’s distance', strip);
  // The wing's own entrance has finished (it fades in after opening; the save above kept it waiting).
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.training-week-distance')).visibility === 'visible', { timeout: 15_000 });
  await page.click('.training-week-distance');
  await page.waitForSelector('.activities', { timeout: 10_000 });

  // ---- Shoes: month by month, and the reminder ----
  await page.waitForSelector('.activities-gear__month', { timeout: 15_000 });
  const months = await page.evaluate(() => ({ bars: document.querySelectorAll('.activities-gear__month').length, filled: [...document.querySelectorAll('.activities-gear__month span')].filter((s) => parseFloat(s.style.height) > 0).length, worn: Boolean(document.querySelector('.activities-gear__worn')) }));
  check(months.bars === 12 && months.filled >= 1 && months.worn, 'shoes show their distance each month and that they’ve reached it', JSON.stringify(months));
  const reminded = await page
    .waitForFunction(
      async () => {
        const { crmState } = await import('/src/lib/crm/store.ts');
        return crmState().notifications.some((n) => n.kind === 'gear' && n.id.startsWith('gear-gear-e2eshoes01'));
      },
      { timeout: 30_000, polling: 500 },
    )
    .then(() => true, () => false);
  check(reminded, 'shoes that reached their distance bring a notification');
  const once = await page.evaluate(async () => {
    const { crmState } = await import('/src/lib/crm/store.ts');
    const { remindWornGear } = await import('/src/lib/training/gearReminder.ts');
    remindWornGear(crmState().notifications.find((n) => n.kind === 'gear').personId);
    return crmState().notifications.filter((n) => n.kind === 'gear').map((n) => n.text);
  });
  check(once.length === 1 && /Pegasus 41 reached 700 km/.test(once[0]), 'once, in words', once.join(' | '));

  // ---- Log ----
  await view(page, 'Log');
  await page.waitForSelector('.activity-log__dot', { timeout: 10_000 });
  const log = await page.evaluate(() => ({ dots: document.querySelectorAll('.activity-log__dot').length, walks: document.querySelectorAll('.activity-log__dot[data-sport="walk"]').length, weeks: document.querySelectorAll('.activity-log__row:not(.activity-log__row--head)').length, more: Boolean([...document.querySelectorAll('.activity-log__more')].length) }));
  check(log.dots === 12 && log.walks === 3 && log.weeks === 12, 'the log: a circle for each activity, walks as rings, 12 weeks', JSON.stringify(log));
  await page.screenshot({ path: path.join(shots, 'log-dark.png'), fullPage: true });
  await page.click('.activity-log__dot');
  await page.waitForSelector('.activity-page', { timeout: 10_000 });
  check(true, 'a circle opens its activity');
  await clickText(page, '.activity-page__head button', 'Activities');
  await page.waitForSelector('.activities-views', { timeout: 10_000 });

  // ---- Totals ----
  await view(page, 'Totals');
  await page.waitForSelector('.activity-bars svg path', { timeout: 10_000 });
  const totals = await page.evaluate(() => ({ bars: document.querySelectorAll('.activity-bars svg path, .activity-bars svg rect[fill]:not([fill="transparent"])').length, tiles: [...document.querySelectorAll('.activity-history__tiles dt')].map((e) => e.textContent) }));
  check(totals.bars >= 5 && ['This week', 'Last week', 'This year', 'All time'].every((t) => totals.tiles.includes(t)), 'totals: a bar a week, and this week, last week, this year, all time', JSON.stringify(totals));
  const svg = await page.$('.activity-bars svg');
  const sbox = await svg.boundingBox();
  await page.mouse.move(sbox.x + sbox.width - 30, sbox.y + sbox.height / 2);
  await sleep(200);
  const tip = await page.evaluate(() => document.querySelector('.temple-tip')?.textContent ?? '');
  check(/Week of/.test(tip) && /km/.test(tip), 'a bar says its week and distance', tip);
  await page.evaluate(() => document.querySelector('.activity-bars svg').focus());
  await page.keyboard.press('ArrowLeft');
  const keyed = await page.evaluate(() => document.querySelector('.temple-tip')?.textContent ?? '');
  check(/Week of/.test(keyed), 'and the arrow keys step through them', keyed);
  await clickText(page, '.activity-history__controls button, .activity-history__controls [role="radio"]', 'Months');
  await sleep(300);
  await page.screenshot({ path: path.join(shots, 'totals-dark.png'), fullPage: true });
  await page.evaluate(() => document.querySelector('.activity-history__panel .temple-panel__head [role="radiogroup"] button:last-child, .activity-history__panel .temple-panel__head button[title="Table"]')?.click());
  await sleep(300);
  const table = await page.evaluate(() => [...document.querySelectorAll('.activity-history__panel .temple-table thead th')].map((e) => e.textContent));
  check(['Distance', 'Moving time', 'Climbing', 'Activities'].every((t) => table.includes(t)), 'the totals as a table', table.join(', '));

  // ---- Records ----
  await view(page, 'Records');
  await page.waitForSelector('.activity-records tbody tr', { timeout: 10_000 });
  const records = await page.evaluate(() => ({ rows: [...document.querySelectorAll('.activity-records tbody th')].map((e) => e.textContent), line: Boolean(document.querySelector('.activity-lines svg path[stroke]')), biggest: [...document.querySelectorAll('.activity-biggest__card h5')].map((e) => e.textContent?.trim()) }));
  check(['1 km', '5 km', '10 km'].every((d) => records.rows.includes(d)) && records.line, 'best times, and the 5 km over time', JSON.stringify(records));
  check(records.biggest.length === 4, 'the biggest days of each kind', records.biggest.join(', '));
  await page.screenshot({ path: path.join(shots, 'records-dark.png'), fullPage: true });

  // ---- Fitness ----
  await view(page, 'Fitness');
  await page.waitForSelector('.activity-lines svg path[stroke]', { timeout: 10_000 });
  const fitness = await page.evaluate(() => ({ lines: document.querySelectorAll('.activity-lines svg path[stroke]').length, legend: [...document.querySelectorAll('.activity-legend li')].map((e) => e.textContent?.trim()), tiles: [...document.querySelectorAll('.activity-history__tiles dt')].map((e) => e.textContent), zoneBars: document.querySelectorAll('.activity-bars svg path, .activity-bars svg rect[opacity]').length }));
  check(fitness.lines >= 3 && ['Fitness', 'Fatigue', 'Form'].every((t) => fitness.tiles.includes(t)), 'fitness and fatigue, and form', JSON.stringify(fitness));
  check(fitness.legend.some((l) => /^Easy/.test(l ?? '')) && fitness.zoneBars >= 5, 'heart-rate zones by week, with what each shade is', JSON.stringify(fitness.legend));
  await page.screenshot({ path: path.join(shots, 'fitness-dark.png'), fullPage: true });

  // ---- The heatmap ----
  await view(page, 'Heatmap');
  await page.waitForFunction(() => document.querySelector('.activity-heatmap canvas') || document.querySelector('.activity-map--none'), { timeout: 45_000 }).catch(() => null);
  const idle = await page.waitForSelector('.activity-heatmap[data-idle]', { timeout: 60_000 }).then(() => true, () => false);
  const heat = await page.evaluate(() => ({ count: document.querySelector('.activity-history__count')?.textContent ?? '', canvas: Boolean(document.querySelector('.activity-heatmap canvas')), none: document.querySelector('.activity-map--none')?.textContent ?? null }));
  check(/12 routes/.test(heat.count), 'the heatmap holds every route', heat.count);
  check((heat.canvas && idle) || heat.none !== null, 'the heatmap is drawn (or says plainly why it can’t be)', JSON.stringify(heat));
  await sleep(500);
  await page.screenshot({ path: path.join(shots, 'heatmap-dark.png') });
  await clickText(page, '.activity-history__controls button, .activity-history__controls [role="radio"]', 'Rides');
  await sleep(300);
  const rides = await page.evaluate(() => document.querySelector('.activity-history__count')?.textContent ?? '');
  check(/^1 route/.test(rides), 'one kind at a time', rides);

  // The light look.
  await page.evaluate(() => {
    localStorage.setItem('liferos.theme', 'light');
    document.documentElement.classList.remove('dark');
  });
  await clickText(page, '.activity-history__controls button, .activity-history__controls [role="radio"]', 'All');
  await page.waitForSelector('.activity-heatmap[data-idle]', { timeout: 60_000 }).catch(() => null);
  await sleep(500);
  await page.screenshot({ path: path.join(shots, 'heatmap-light.png') });
  await view(page, 'Fitness');
  await page.screenshot({ path: path.join(shots, 'fitness-light.png'), fullPage: true });

  // ---- The bell opens the Temple's activities ----
  await page.evaluate(() => localStorage.setItem('liferos.temple.activities.view', 'fitness'));
  await page.click('.app-toolbar button[title="Notifications"]');
  await page.waitForSelector('.crm-notify__list button.crm-notify__item', { timeout: 10_000 });
  await clickText(page, '.crm-notify__list button.crm-notify__item', 'Pegasus 41 reached 700 km');
  await sleep(600);
  const opened = await page.evaluate(() => ({ recent: Boolean(document.querySelector('.activities-gear')), tab: localStorage.getItem('liferos.temple.activities.view') }));
  check(opened.recent && opened.tab === 'recent', 'its notification opens the shoes in the Temple’s activities', JSON.stringify(opened));

  // ---- A quest of kilometres, and agents' numbers ----
  const quests = await page.evaluate(async (me) => {
    const { saveItem, templeState } = await import('/src/lib/temple/store.ts');
    const { questProgress } = await import('/src/lib/temple/quests.ts');
    const { dayKey } = await import('/src/lib/temple/days.ts');
    const quest = { kind: 'quest', id: 'quest-e2ekm', title: 'Walk or run 10 km this month', sub: 'vitality.conditioning', xp: 50, target: 10, repeat: 'month', track: 'foot-km', createdAt: new Date(Date.now() - 40 * 86400_000).toISOString() };
    saveItem(quest);
    const progress = questProgress(quest, templeState().days, dayKey());
    const { runJob } = await import('/src/lib/connector/executor.ts');
    const { normalizeAccess } = await import('/src/lib/connector/areas.mjs');
    const connection = (access) => ({ id: 'conn-e2e', name: 'Coach', app: 'other', access: normalizeAccess(access, null), changesPerHour: 60, createdAt: '', updatedAt: '', tokenHint: '' });
    const job = (tool, args, access) => ({ id: `job-${tool}`, connection: connection(access), tool, args, agent: { name: 'Coach' }, at: new Date().toISOString() });
    const history = await runJob(me, {}, job('temple_activity_history', {}, { temple: { level: 'read' } }));
    const listed = await runJob(me, {}, job('temple_list_workouts', { days: 7 }, { temple: { level: 'read' } }));
    const refused = await runJob(me, {}, job('temple_activity_route', { id: 'workout-phone-e2ehist11' }, { temple: { level: 'full' } }));
    const route = await runJob(me, {}, job('temple_activity_route', { id: 'workout-phone-e2ehist11' }, { temple: { level: 'read', rights: { routes: { read: true } } } }));
    const run = listed.ok ? listed.result.workouts.find((w) => w.activity) : null;
    return {
      quest: progress.count,
      history: history.ok ? { weeks: history.result.weeks.length, bests: history.result.bestTimes.map((b) => b.distance), fitness: Boolean(history.result.fitness.now), gear: history.result.gear[0] } : history.error,
      activity: run ? { keys: Object.keys(run.activity), text: JSON.stringify(run.activity) } : listed,
      refused: refused.ok ? 'answered' : refused.error,
      route: route.ok ? { points: route.result.points.length, first: route.result.points[0] } : route.error,
    };
  }, ME);
  console.log(JSON.stringify(quests).slice(0, 600));
  check(quests.quest >= 10, 'a quest of kilometres on foot counts the month’s runs, walks and hikes', String(quests.quest));
  check(quests.history.weeks >= 5 && quests.history.bests.includes('5 km') && quests.history.fitness && /reachedIt|replaceAt/.test(JSON.stringify(quests.history.gear)), 'agents read the history in numbers', JSON.stringify(quests.history));
  check(quests.activity.keys?.includes('pace') && !/preview|bounds|lat|lng|coords/.test(quests.activity.text), 'an activity’s numbers come with its workout, never where it went', quests.activity.text?.slice(0, 200));
  check(/may not use temple_activity_route/.test(quests.refused), 'routes aren’t given by Full', quests.refused);
  check(quests.route.points > 20 && Math.abs(quests.route.first[0] - 55.69) < 0.02, 'only with the person’s own tick for routes', JSON.stringify(quests.route));

  check(errors.length === 0, 'no errors on the page', errors.join(' | '));
} catch (error) {
  check(false, 'the history test ran to the end', String(error?.stack ?? error));
} finally {
  await browser.close();
  await server.close();
  finish();
}
