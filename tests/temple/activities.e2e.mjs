// Runs, walks and rides in real Chrome, on a UI-only LiferOS this test starts itself on
// port 5178 (the installed app keeps 5175), as the test person on this computer. A run is saved the way the phone
// saves one (the window's own answer, `temple/activity-save`, its track in a file as the phone sends it), twice, and
// kept once; its page is asked for as the phone asks; then the Training tab's Activities: the week, the list, the
// run's page (the map, the numbers, the graphs read along the way, the table view, splits, zones), a weekly distance
// and its XP, shoes and their distance, km and miles, and Delete with the route. Both looks. Any error the page throws
// fails the test. Run: npm run test:training:activities. Pictures in tests/.out/training/activities.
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
const shots = outDir('training', 'activities');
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
  userDataDir: (fs.rmSync(profileDir('training-activities'), { recursive: true, force: true }), profileDir('training-activities')),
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
const fill = async (page, selector, value) => {
  await page.click(selector);
  await page.keyboard.down('Control');
  await page.keyboard.press('a');
  await page.keyboard.up('Control');
  await page.keyboard.press('Backspace');
  await page.type(selector, value);
};
const openTemple = async (page) => {
  await page.evaluate(() => localStorage.setItem('liferos.temple.tab', 'training'));
  await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await page.waitForSelector('.app-toolbar', { timeout: 240_000 });
  await clickText(page, '.app-sidebar button, .app-sidebar a', 'The Temple');
  await page.waitForSelector('.temple', { timeout: 60_000 });
};
const section = async (page, name) => {
  await clickText(page, '.training .segmented-control button, .training [role="radio"], .training button', name);
  await sleep(300);
};

const today = (() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
})();

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
  watch(page, 'first');
  await page.goto(`${ORIGIN}/src/lib/temple/days.ts`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await page.evaluate((me) => {
    sessionStorage.setItem('liferos.stayLocal', 'yes');
    localStorage.setItem('liferos.people.v1', JSON.stringify({ people: [{ id: me, name: 'Sam Carter', role: '', title: '', avatar: '🦊', color: 'violet', setUp: true }], activeId: me }));
    localStorage.setItem('liferos.theme', 'dark');
    localStorage.setItem('liferos.temple.training.section', 'plan');
    localStorage.setItem('liferos.desktop.welcomed', '1');
  }, ME);
  await openTemple(page);
  await page.waitForSelector('.training', { timeout: 60_000 });
  await page.emulateFocusedPage(true);
  errors.length = 0;

  // ---- A run saved as the phone saves one ----
  const saved = await page.evaluate(
    async (me, day) => {
      const { encodeTrack, metresBetween } = await import('/src/lib/training/track.ts');
      const { answerTraining } = await import('/src/lib/companion/training.ts');
      const { saveItem } = await import('/src/lib/temple/store.ts');
      const health = await import('/src/lib/temple/healthStore.ts');
      // A body, so the formulas have something to go on (as the Body tab keeps it).
      saveItem({ kind: 'body', id: health.bodyItemId(me), title: 'Body', heightCm: 178, weightKg: 72, sex: 'male', birthYear: 1990, createdAt: new Date().toISOString() });
      // No real service is asked: the weather a new run looks up by itself (Open-Meteo) is switched off here.
      saveItem({ kind: 'training', id: `training-${me}`, title: 'Training', schedule: 'weekly', unit: 'kg', restSeconds: 90, lookups: { weather: false }, createdAt: new Date().toISOString() });
      // A loop round a park: 1,800 s at about 2.9 m/s, a hill in the middle, heart rate climbing, a phone's cadence.
      const start = new Date(`${day}T07:00:00`);
      const points = [];
      let metres = 0;
      for (let t = 0; t <= 1800; t++) {
        if (t) metres += 2.9 + 0.25 * Math.sin(t / 200);
        const a = (metres / 5300) * 2 * Math.PI;
        points.push({
          t,
          lat: 55.692 + 0.0062 * Math.sin(a) + 0.000004 * Math.sin(t * 1.7),
          lng: 12.548 + 0.0125 * Math.cos(a) + 0.000004 * Math.cos(t * 1.3),
          alt: 14 + 18 * Math.max(0, Math.sin(a * 2)) + 0.2 * Math.sin(t / 3),
          hr: Math.round(118 + Math.min(52, t / 32) + 2 * Math.sin(t / 15)),
          cad: 166 + (t % 4),
        });
      }
      // How long the loop really is (without the wobble): what the distance should come to.
      let truth = 0;
      for (let i = 1; i < points.length; i++) truth += metresBetween(points[i - 1].lat, points[i - 1].lng, points[i].lat, points[i].lng);
      const id = 'workout-phone-e2erun0001';
      const track = encodeTrack({ id, start: start.toISOString(), from: { alt: 'barometer', hr: 'strap', cad: 'phone' }, laps: [900] }, points);
      const json = JSON.stringify(track);
      const data = btoa(String.fromCharCode(...new TextEncoder().encode(json)));
      const workout = {
        id,
        day,
        title: 'Morning run',
        startedAt: start.toISOString(),
        endedAt: new Date(start.getTime() + 1800_000).toISOString(),
        exercises: [],
        steps: 5100,
        activity: { sport: 'run', distanceM: 5200, movingS: 1790, elapsedS: 1800, timerS: 1800, splits: [], splitUnit: 'km', felt: 6, sensors: ['gps', 'barometer', 'strap', 'steps'] },
      };
      const job = (op, args) => ({ id: `ask-${op}`, area: 'temple', op, args, device: { id: 'phone-e2e', name: 'Pixel', access: {} } });
      const first = await answerTraining(job('activity-save', { workout, files: [{ name: 'track.json', type: 'application/json', data }] }), me);
      // Sent again (its answer was lost): kept once.
      const again = await answerTraining(job('activity-save', { workout, files: [{ name: 'track.json', type: 'application/json', data }] }), me);
      const pageAnswer = await answerTraining(job('activity', { id }), me);
      const { workoutsState } = await import('/src/lib/training/workoutStore.ts');
      const kept = workoutsState().workouts.filter((w) => w.id === id);
      return {
        bytes: json.length,
        truth,
        first: { saved: first.saved, xp: first.xp, distance: first.activity?.summary?.distanceM, splits: first.activity?.summary?.splits?.length, samples: first.activity?.samples?.length, route: first.activity?.route?.coords?.length, zones: first.activity?.zones?.length, kcal: first.activity?.summary?.kcal, effort: first.activity?.summary?.effort, ascent: first.activity?.summary?.ascentM, laps: first.activity?.summary?.laps?.length, recent: first.training?.recent?.[0]?.activity?.sport },
        again: { saved: again.saved, xp: again.xp },
        page: { id: pageAnswer.activity?.id, samples: pageAnswer.activity?.samples?.length },
        kept: kept.length,
        exercise: kept[0]?.exercises?.[0]?.exercise,
        set: kept[0]?.exercises?.[0]?.sets?.[0],
      };
    },
    ME,
    today,
  );
  console.log(JSON.stringify(saved));
  check(saved.first.saved === true && saved.kept === 1, 'a run from the phone is saved, with its route', JSON.stringify(saved.first));
  check(Math.abs(saved.first.distance - saved.truth) / saved.truth < 0.02, 'its distance is worked out from the route (within 2% of the loop’s length)', `${saved.first.distance} of ${Math.round(saved.truth)} m`);
  check(saved.first.splits === Math.ceil(saved.first.distance / 1000) && saved.first.laps === 2, 'splits per km and the lap pressed', `${saved.first.splits} splits, ${saved.first.laps} laps`);
  check(saved.first.samples > 100 && saved.first.route > 50 && saved.first.zones === 5, 'its page comes back with graphs, the route and zones', JSON.stringify(saved.first));
  check(saved.first.kcal > 200 && saved.first.effort > 20 && saved.first.ascent > 20, 'calories, the effort score and the climbing', JSON.stringify(saved.first));
  check(saved.first.xp >= 58, 'it earned its minutes’ XP (2 a minute, more with the effort bonus)', String(saved.first.xp));
  check(saved.again.saved === true && saved.kept === 1, 'sent twice, it’s kept once');
  check(saved.page.id === 'workout-phone-e2erun0001' && saved.page.samples > 100, 'the phone can ask for its page again');
  check(saved.exercise === 'activity:run' && Math.abs(saved.set?.metres - saved.first.distance) < 1 && saved.set?.steps === 5100, 'the workout holds the run as its exercise, the distance and steps in its set', JSON.stringify(saved.set));
  check(saved.first.recent === 'run', 'Training’s answer to the phone lists it as a run');
  check(saved.bytes < 60_000, `the half-hour route is small (${Math.round(saved.bytes / 1000)} KB)`);

  // ---- The Activities section ----
  await section(page, 'Activities');
  await page.waitForSelector('.activities-row', { timeout: 15_000 });
  const listed = await page.evaluate(() => ({ rows: document.querySelectorAll('.activities-row').length, line: document.querySelector('.activities-row__meta')?.textContent ?? '', shape: Boolean(document.querySelector('.activities-row__shape svg path')), week: document.querySelector('.activities-week__value')?.textContent ?? '' }));
  check(listed.rows === 1 && listed.shape && /km/.test(listed.line) && /\/km/.test(listed.line), 'the run is listed with its route’s shape, distance and pace', JSON.stringify(listed));
  check(listed.week === `${(saved.first.distance / 1000).toFixed(1)} km`, 'this week’s distance counts it', listed.week);
  await page.screenshot({ path: path.join(shots, 'activities-dark.png') });

  // A weekly distance it already passed: 30 XP on its day.
  await clickText(page, '.activities-week button', 'Set a weekly distance');
  await page.waitForSelector('.crm-dialog input', { timeout: 5000 });
  await fill(page, '.crm-dialog input[inputmode="decimal"]', '4');
  await clickText(page, '.crm-dialog button[type="submit"]', 'Save');
  await sleep(600);
  const goal = await page.evaluate(async (day) => {
    const temple = await import('/src/lib/temple/store.ts');
    const entries = temple.templeState().days[day]?.entries ?? {};
    const key = Object.keys(entries).find((k) => k.startsWith('training:distance-week:'));
    return { key, xp: key ? entries[key].xp['vitality.conditioning'] : 0, bar: Boolean(document.querySelector('.activities-week__track span')) };
  }, today);
  check(goal.xp === 30 && goal.bar, 'reaching the weekly distance earns 30 XP, and the week shows a bar', JSON.stringify(goal));

  // Shoes, picked for runs (once the weekly distance's dialog has gone).
  await page.waitForFunction(() => !document.querySelector('.crm-dialog'), { timeout: 5000 }).catch(() => null);
  await clickText(page, '.activities-gear button', 'Add');
  await page.waitForSelector('.crm-dialog', { timeout: 5000 });
  await page.type('.crm-dialog input[placeholder="Trail shoes"]', 'Pegasus 41');
  await fill(page, '.crm-dialog .activities-two input[inputmode="decimal"]', '120');
  await clickText(page, '.crm-dialog button[type="submit"]', 'Save');
  await page.waitForSelector('.activities-gear__row', { timeout: 5000 });
  const shoes = await page.evaluate(() => document.querySelector('.activities-gear__row')?.textContent ?? '');
  check(/Pegasus 41/.test(shoes) && /120 km of 700 km/.test(shoes), 'shoes are added with what they had already and when to replace them', shoes);

  // ---- The run's page ----
  await page.waitForFunction(() => !document.querySelector('.crm-dialog'), { timeout: 5000 }).catch(() => null);
  await sleep(300);
  await page.click('.activities-row');
  await page.waitForSelector('.activity-page', { timeout: 10_000 });
  await page.waitForSelector('.activity-chart__plot path', { timeout: 15_000 });
  const pageFacts = await page.evaluate(() => ({
    facts: [...document.querySelectorAll('.activity-fact__label')].map((e) => e.textContent),
    charts: [...document.querySelectorAll('.activity-chart__title')].map((e) => e.textContent?.trim()),
    splits: document.querySelectorAll('.activity-table tbody tr').length,
    zones: document.querySelectorAll('.activity-zones li').length,
  }));
  check(['Distance', 'Moving time', 'Average pace', 'Climbed', 'Heart rate', 'Cadence', 'Calories', 'Effort score', 'How it felt'].every((f) => pageFacts.facts.includes(f)), 'its numbers: distance, time, pace, climbing, heart rate, cadence, calories, effort, how it felt', pageFacts.facts.join(', '));
  check(['Pace', 'Heart rate', 'Elevation', 'Cadence', 'Power (estimated)'].every((c) => pageFacts.charts.includes(c)), 'a graph for each measure, power said to be estimated', pageFacts.charts.join(', '));
  check(pageFacts.splits >= 6 && pageFacts.zones === 5, 'splits and heart-rate zones', JSON.stringify(pageFacts));
  // Read a graph along the way: the pointer, then the keyboard.
  const plot = await page.$('.activity-chart__plot');
  await page.evaluate((el) => el.scrollIntoView({ block: 'center' }), plot);
  await sleep(300);
  const box = await plot.boundingBox();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2);
  await sleep(200);
  const read = await page.evaluate(() => [...document.querySelectorAll('.activity-chart__read')].map((e) => e.textContent));
  check(read.every((r) => / at 2\.\d+ km/.test(r ?? '')), 'pointing halfway reads every graph at the same place', read.join(' | '));
  await page.focus('.activity-chart__plot');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  const keyed = await page.evaluate(() => document.querySelector('.activity-chart__read')?.textContent);
  check(/ at /.test(keyed ?? ''), 'and the arrow keys move along it', keyed);
  // The map, when this Chrome can draw it (WebGL); the page carries on either way.
  await page.waitForFunction(() => document.querySelector('.activity-map canvas') || document.querySelector('.activity-map--none'), { timeout: 30_000 }).catch(() => null);
  const map = await page.evaluate(() => ({ canvas: Boolean(document.querySelector('.activity-map canvas')), none: document.querySelector('.activity-map--none')?.textContent ?? null, credit: document.querySelector('.activity-credit')?.textContent ?? '' }));
  check(map.canvas || map.none !== null, 'the map is drawn (or says plainly why it can’t be)', JSON.stringify(map));
  check(/OpenStreetMap/.test(map.credit) && /OpenFreeMap/.test(map.credit), 'the map’s data is credited');
  // Drawn whole (its streets too) when the map says it's idle; a picture of it as it is on screen.
  const idle = await page.waitForSelector('.activity-map[data-idle]', { timeout: 90_000 }).then(() => true, () => false);
  check(idle || map.none !== null, 'the map finishes drawing (route and streets)');
  await page.evaluate(() => document.querySelector('.activity-page__map')?.scrollIntoView({ block: 'start' }));
  await sleep(500);
  await page.screenshot({ path: path.join(shots, 'run-map-dark.png') });
  await page.screenshot({ path: path.join(shots, 'run-page-dark.png'), fullPage: true });
  await clickText(page, '.activity-section button', 'Show as a table');
  await page.waitForSelector('.activity-section .activity-table', { timeout: 5000 });
  const tableRows = await page.evaluate(() => document.querySelectorAll('.activity-section:first-of-type .activity-table tbody tr, .activity-table-wrap .activity-table tbody tr').length);
  check(tableRows > 15, 'the graphs as a table, a row every quarter km', String(tableRows));
  await clickText(page, '.activity-section button', 'Show as graphs');

  // The light look.
  await page.evaluate(() => {
    localStorage.setItem('liferos.theme', 'light');
    document.documentElement.classList.remove('dark');
  });
  await page.waitForSelector('.activity-map[data-idle]', { timeout: 45_000 }).catch(() => null);
  await sleep(500);
  await page.screenshot({ path: path.join(shots, 'run-map-light.png') });
  await page.screenshot({ path: path.join(shots, 'run-page-light.png'), fullPage: true });

  // Miles: the page and the list follow.
  await clickText(page, '.activity-page__head button', 'Activities');
  await clickText(page, '.activities-week .segmented-control button, .activities-week [role="radio"], .activities-week button', 'Miles');
  await sleep(400);
  const miles = await page.evaluate(() => document.querySelector('.activities-week__value')?.textContent ?? '');
  check(/mi/.test(miles), 'miles when chosen', miles);
  await clickText(page, '.activities-week .segmented-control button, .activities-week [role="radio"], .activities-week button', 'Kilometres');

  // ---- Delete: the run goes with its route ----
  await page.waitForSelector('.activities-row', { timeout: 10_000 });
  await page.click('.activities-row');
  await page.waitForSelector('.activity-page', { timeout: 10_000 });
  await page.click('.activity-page__head .icon-btn');
  await page.waitForSelector('.confirm-dialog', { timeout: 5000 });
  await clickText(page, '.confirm-dialog button', 'Delete');
  await page.waitForSelector('.activities-list', { timeout: 10_000 });
  await sleep(500);
  const gone = await page.evaluate(async () => {
    const { workoutsState } = await import('/src/lib/training/workoutStore.ts');
    const { loadTrack } = await import('/src/lib/training/trackStore.ts');
    return { workout: workoutsState().workouts.some((w) => w.id === 'workout-phone-e2erun0001'), track: Boolean(await loadTrack('workout-phone-e2erun0001')), rows: document.querySelectorAll('.activities-row').length };
  });
  check(!gone.workout && !gone.track && gone.rows === 0, 'deleting the run takes its route too', JSON.stringify(gone));

  // ---- On the clock: a strength session with a strap's heart, and intervals with none ----
  const clock = await page.evaluate(
    async (me, day) => {
      const { encodeTrack } = await import('/src/lib/training/track.ts');
      const { answerTraining } = await import('/src/lib/companion/training.ts');
      const { workoutsState } = await import('/src/lib/training/workoutStore.ts');
      const temple = await import('/src/lib/temple/store.ts');
      const job = (op, args) => ({ id: `ask-${op}`, area: 'temple', op, args, device: { id: 'phone-e2e', name: 'Pixel', access: {} } });
      const file = (track) => [{ name: 'track.json', type: 'application/json', data: btoa(JSON.stringify(track)) }];
      // Strength as the phone sends it (TrainingModel.finishWorkout): its sets, its clock, how it felt, the strap every 5 s.
      const start = new Date(`${day}T17:00:00`);
      const gymId = 'workout-phone-e2egym0001';
      const beats = Array.from({ length: 601 }, (_, i) => ({ t: i * 5, hr: Math.round(100 + 35 * Math.abs(Math.sin(i / 12))) }));
      const gym = {
        id: gymId, day, title: 'Push', startedAt: start.toISOString(), endedAt: new Date(start.getTime() + 3000_000).toISOString(),
        exercises: [{ exercise: 'repdb:bench-press', name: 'Barbell Bench Press', category: 'strength', sets: [1, 2, 3, 4].map(() => ({ kind: 'work', reps: 8, weightKg: 60 })) }],
        activity: { sport: 'strength', indoor: true, distanceM: 0, movingS: 3000, elapsedS: 3000, timerS: 3000, splits: [], splitUnit: 'km', felt: 7, sensors: ['strap'] },
      };
      const g1 = await answerTraining(job('workout-save', { workout: gym, files: file(encodeTrack({ id: gymId, start: start.toISOString(), from: { hr: 'strap' } }, beats)) }), me);
      const g2 = await answerTraining(job('workout-save', { workout: gym, files: file(encodeTrack({ id: gymId, start: start.toISOString(), from: { hr: 'strap' } }, beats)) }), me);
      const gymPage = await answerTraining(job('activity', { id: gymId }), me);
      // Intervals from the recorder, indoors with no strap: its clock and how it felt (the phone's own points every second).
      const hiitStart = new Date(`${day}T06:30:00`);
      const hiitId = 'workout-phone-e2ehiit001';
      const ticks = Array.from({ length: 1801 }, (_, t) => ({ t }));
      const hiit = { id: hiitId, day, title: 'Morning intervals', startedAt: hiitStart.toISOString(), endedAt: new Date(hiitStart.getTime() + 1800_000).toISOString(), exercises: [], activity: { sport: 'intervals', indoor: true, distanceM: 0, movingS: 1800, elapsedS: 1800, timerS: 1800, splits: [], splitUnit: 'km', felt: 8, sensors: [] } };
      const h1 = await answerTraining(job('activity-save', { workout: hiit, files: file(encodeTrack({ id: hiitId, start: hiitStart.toISOString(), laps: [600, 1200] }, ticks)) }), me);
      const saved = workoutsState().workouts.filter((w) => w.id === gymId || w.id === hiitId);
      const entries = temple.templeState().days[day]?.entries ?? {};
      const xpOf = (prefix) => Object.entries(entries).filter(([k]) => k.startsWith(prefix)).reduce((n, [, e]) => n + Object.values(e.xp).reduce((a, b) => a + b, 0), 0);
      return {
        g1: { saved: g1.saved, xp: g1.xp }, g2: g2.saved, kept: saved.length,
        gym: saved.find((w) => w.id === gymId)?.activity, gymSets: saved.find((w) => w.id === gymId)?.exercises?.[0]?.sets?.length,
        gymPage: { sets: gymPage.activity?.strength?.sets, lines: gymPage.activity?.strength?.exercises?.map((e) => `${e.name}: ${e.sets}`), samples: gymPage.activity?.samples?.length },
        gymKeys: Object.keys(entries).filter((k) => k.includes(gymId)), gymXp: xpOf(`training:${gymId}`),
        hiit: h1.activity?.summary, hiitXp: h1.xp, hiitKeys: Object.keys(entries).filter((k) => k.includes(hiitId)),
        recent: g1.training?.recent?.slice(0, 3).map((w) => `${w.title}:${w.activity?.sport ?? '-'}`),
      };
    },
    ME,
    today,
  );
  console.log(JSON.stringify(clock));
  // (A gym workout's answer says saved only once it's online; here it's kept in this browser.)
  check(clock.g1.xp === 27 && clock.kept === 2, 'a strength session and intervals from the phone are saved, each once (sent twice)', JSON.stringify(clock.g1));
  check(clock.gym?.sport === 'strength' && clock.gym.avgHr > 100 && clock.gym.zones?.length === 5 && clock.gym.kcalFrom === 'heart' && clock.gym.effortFrom === 'heart' && clock.gym.felt === 7 && clock.gymSets === 4, 'strength keeps its sets, with its heart, zones, calories and effort worked out from the strap', JSON.stringify(clock.gym));
  check(clock.gymXp === 4 * 3 + 15 && !clock.gymKeys.some((k) => k.endsWith(':cardio') || k.endsWith(':moved')), 'its XP is its sets’ alone (nothing more for its clock)', `${clock.gymXp} XP · ${clock.gymKeys.join(', ')}`);
  check(clock.gymPage.sets === 4 && /Barbell Bench Press: 4 × 8 reps at 60 kg/.test(clock.gymPage.lines?.join() ?? '') && clock.gymPage.samples > 50, 'its page for the phone says its sets and draws its heart', JSON.stringify(clock.gymPage));
  check(clock.hiit?.distanceM === 0 && clock.hiit.movingS === 1800 && clock.hiit.kcalFrom === 'kind' && clock.hiit.effortFrom === 'felt' && clock.hiit.laps?.length === 3, 'intervals with no strap: 30 minutes on the clock, calories by the kind, effort by how it felt, three rounds', JSON.stringify(clock.hiit));
  check(clock.hiitXp >= 60 && clock.hiitKeys.includes(`training:workout-phone-e2ehiit001:cardio`) && !clock.hiitKeys.some((k) => k.endsWith(':moved')), 'intervals earn 2 XP a minute, and no distance entry', `${clock.hiitXp} XP · ${clock.hiitKeys.join(', ')}`);
  await section(page, 'Activities');
  await page.waitForFunction(() => document.querySelectorAll('.activities-row').length >= 2, { timeout: 10_000 });
  const clockRows = await page.evaluate(() => [...document.querySelectorAll('.activities-row__meta')].map((m) => m.textContent ?? ''));
  check(clockRows.length === 2 && clockRows.every((l) => !/ km/.test(l)) && clockRows.some((l) => / bpm/.test(l)), 'both are listed with their time (and heart), no distance', clockRows.join(' | '));
  await clickText(page, '.activities-row', 'Push');
  await page.waitForSelector('.activity-page', { timeout: 10_000 });
  const gymShown = await page.evaluate(() => ({ facts: [...document.querySelectorAll('.activity-fact__label')].map((f) => f.textContent), sets: [...document.querySelectorAll('.activity-sets li')].map((l) => l.textContent), charts: [...document.querySelectorAll('.activity-chart__title')].map((c) => c.textContent?.trim()), axis: document.querySelector('.activity-chart__axis')?.textContent ?? '' }));
  check(gymShown.facts.includes('Time') && !gymShown.facts.includes('Distance') && gymShown.sets.some((s) => /Bench Press/.test(s ?? '')), 'strength’s page: its time and its sets, no distance', JSON.stringify(gymShown));
  check(gymShown.charts.includes('Heart rate') && !gymShown.charts.includes('Pace') && /50:00/.test(gymShown.axis), 'its heart drawn along the time', JSON.stringify(gymShown));
  await page.screenshot({ path: path.join(shots, 'activity-strength.png') });

  check(errors.length === 0, 'no errors on the page', errors.join(' | '));
} catch (error) {
  check(false, 'the activities test ran to the end', String(error?.stack ?? error));
} finally {
  await browser.close();
  await server.close();
  finish();
}
