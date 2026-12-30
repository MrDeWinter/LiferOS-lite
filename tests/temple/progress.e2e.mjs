// Training's progress in real Chrome, on a UI-only LiferOS this test starts itself on
// port 5178 (the installed app keeps 5175), as the test person on this computer, with workouts saved the way the
// phone's are: each routine exercise's next target with its reason, the plate calculator, the Progress view (the
// week's muscles on a body with the person's own photo as the face, bests over time with its table, bodyweight),
// changing a past workout and adding one by hand, a goal reached by itself, and the day's training in the evening
// review; both looks. RepDB's library is downloaded for real (it needs a connection). Any error the page throws fails
// the test. Run: npm run test:training:progress. Pictures in tests/.out/training/progress.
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
const shots = outDir('training', 'progress');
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
  userDataDir: (fs.rmSync(profileDir('training-progress'), { recursive: true, force: true }), profileDir('training-progress')),
  args: ['--no-first-run', '--no-default-browser-check'],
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
const text = (page, selector) => page.evaluate((sel) => [...document.querySelectorAll(sel)].map((e) => e.textContent?.trim() ?? ''), selector);
const openTemple = async (page, tab = 'training') => {
  await page.evaluate((t) => localStorage.setItem('liferos.temple.tab', t), tab);
  await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await page.waitForSelector('.app-toolbar', { timeout: 240_000 });
  await clickText(page, '.app-sidebar button, .app-sidebar a', 'The Temple');
  await page.waitForSelector('.temple', { timeout: 60_000 });
};
const section = async (page, name) => {
  await clickText(page, '.training .segmented-control button, .training [role="radio"], .training button', name);
  await sleep(300);
};

/** Workouts saved as the phone's are (the window's own store), days before today. */
async function saveWorkouts(page, list) {
  await page.evaluate(async (items) => {
    const store = await import('/src/lib/training/workoutStore.ts');
    const sync = await import('/src/lib/training/sync.ts');
    const temple = await import('/src/lib/temple/store.ts');
    for (const w of items) await store.saveWorkout(w);
    sync.syncTrainingXp(temple.templeState().personId);
  }, list);
}

const dayBack = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const at = (day, hour, minute = 0) => new Date(`${day}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00`).toISOString();

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
  watch(page, 'first');
  await page.goto(`${ORIGIN}/src/lib/temple/days.ts`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  // A profile photo (drawn here: a face-like gradient), as Settings → Profile keeps it.
  const picture = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(48, 40, 6, 48, 48, 60);
    grad.addColorStop(0, '#f3c9a8');
    grad.addColorStop(1, '#6b3f2a');
    g.fillStyle = grad;
    g.fillRect(0, 0, 96, 96);
    g.fillStyle = '#2a1a12';
    g.fillRect(30, 38, 8, 6);
    g.fillRect(58, 38, 8, 6);
    return c.toDataURL('image/webp', 0.8);
  });
  await page.evaluate(
    (me, pic) => {
      sessionStorage.setItem('liferos.stayLocal', 'yes');
      localStorage.setItem('liferos.people.v1', JSON.stringify({ people: [{ id: me, name: 'Sam Carter', role: '', title: '', avatar: '🦊', color: 'violet', setUp: true, picture: pic }], activeId: me }));
      localStorage.setItem('liferos.theme', 'dark');
      localStorage.setItem('liferos.temple.training.section', 'plan');
      localStorage.setItem('liferos.desktop.welcomed', '1');
    },
    ME,
    picture,
  );
  await openTemple(page);
  await page.waitForSelector('.training', { timeout: 60_000 });
  await page.emulateFocusedPage(true);
  errors.length = 0;

  // ---- Before any workout: the body shows all the same ----
  await section(page, 'Progress');
  await page.waitForSelector('.muscle-map__figure', { timeout: 15_000 });
  const empty = await page.evaluate(() => ({ figures: document.querySelectorAll('.muscle-map__figure').length, marked: [...document.querySelectorAll('.muscle-map__muscle')].filter((p) => p.getAttribute('data-mark') !== 'none').length, face: Boolean(document.querySelector('.muscle-map__figure image')) }));
  check(empty.figures === 2 && empty.marked === 0 && empty.face, 'with no workouts yet, the body shows, every muscle untrained, with the photo', JSON.stringify(empty));
  await page.screenshot({ path: path.join(shots, 'progress-empty-dark.png') });
  await section(page, 'Plan');

  // ---- A plan, and what was done ----
  await clickText(page, '.training-starter', 'Upper and lower');
  await page.waitForSelector('.training-routine', { timeout: 10_000 });
  await page.waitForFunction(() => !document.querySelector('.training-note'), { timeout: 60_000 }).catch(() => null);
  const upper = await page.evaluate(async () => {
    const temple = await import('/src/lib/temple/store.ts');
    const r = temple.templeState().items.find((i) => i.kind === 'routine' && i.title === 'Upper');
    return { id: r.id, exercises: r.exercises.map((e) => ({ ref: e.exercise, sets: e.sets.filter((s) => s.kind === 'work').length, reps: e.sets.find((s) => s.kind === 'work')?.reps, top: e.sets.find((s) => s.kind === 'work')?.repsTop })) };
  });
  const bench = upper.exercises[0];
  // Three sessions of the first exercise: the last with every set at the top of its range, so the next adds weight.
  const session = (n, day, kg, reps) => ({
    id: `workout-phone-e2eprogress${n}`,
    day,
    title: 'Upper',
    routineId: upper.id,
    startedAt: at(day, 18),
    endedAt: at(day, 18, 55),
    exercises: [
      { exercise: bench.ref, name: 'Barbell Bench Press', category: 'strength', primary: ['pectoralis_major'], secondary: ['triceps_brachii', 'anterior_deltoid'], met: 5, sets: reps.map((r, i) => ({ kind: 'work', reps: r, weightKg: kg, at: at(day, 18, 10 + i * 4) })) },
      { exercise: upper.exercises[1].ref, name: 'Row', category: 'strength', primary: ['latissimus_dorsi', 'rhomboids'], secondary: ['biceps_brachii'], sets: [8, 8, 8].map((r, i) => ({ kind: 'work', reps: r, weightKg: 50, at: at(day, 18, 30 + i * 4) })) },
    ],
    device: 'test',
    updatedAt: at(day, 19),
  });
  const top = bench.top ?? bench.reps;
  await saveWorkouts(page, [session(1, dayBack(9), 60, Array(bench.sets).fill(bench.reps)), session(2, dayBack(5), 62.5, Array(bench.sets).fill(bench.reps)), session(3, dayBack(1), 62.5, Array(bench.sets).fill(top))]);
  await page.waitForSelector('.training-next-time', { timeout: 10_000 });
  const next = await text(page, '.training-next-time');
  check(next.some((t) => /Next time: .* at 65 kg/.test(t) && /reached .* at 62\.5 kg last time, so 65 kg/.test(t)), 'a routine exercise says its next target and why', next.join(' | '));
  await page.screenshot({ path: path.join(shots, 'plan-next-time-dark.png') });

  // ---- The plate calculator, from the suggested weight ----
  await clickText(page, '.training-next-time button', '65 kg');
  await page.waitForSelector('.training-bar', { timeout: 5000 });
  const plates = await text(page, '.training-plates__line');
  check(plates[0] === 'Each side: 20 + 2.5 kg.', 'the plate calculator says which plates go on each side', plates.join(' | '));
  await page.screenshot({ path: path.join(shots, 'plates-dark.png') });
  // A gym without 2.5s or 1.25s: the nearest it can make.
  await clickText(page, '.crm-dialog .temple-days__day', '2.5 kg');
  await sleep(100);
  await clickText(page, '.crm-dialog .temple-days__day', '1.25 kg');
  await sleep(200);
  const near = await text(page, '.training-plates__line');
  check(/nearest your plates can make/.test(near[0] ?? ''), 'without the plates for it, the nearest weight is said', near.join(' | '));
  await clickText(page, '.crm-dialog .training-link', 'Back to the usual');
  await clickText(page, '.crm-dialog button[type="submit"]', 'Done');
  await page.waitForFunction(() => !document.querySelector('.crm-dialog'), { timeout: 5000 }).catch(() => null);

  // ---- Progress: the week's muscles, bests over time, bodyweight ----
  await section(page, 'Progress');
  await page.waitForSelector('.muscle-map__figure', { timeout: 15_000 });
  const map = await page.evaluate(() => ({
    figures: document.querySelectorAll('.muscle-map__figure').length,
    marked: [...document.querySelectorAll('.muscle-map__muscle')].filter((p) => p.getAttribute('data-mark') !== 'none').length,
    face: Boolean(document.querySelector('.muscle-map__figure image')?.getAttribute('href')?.startsWith('data:image')),
    list: [...document.querySelectorAll('.training-muscles__list li')].map((l) => l.textContent),
  }));
  check(map.figures === 2 && map.marked > 0, 'the week’s muscles are coloured on the body, front and back', JSON.stringify(map).slice(0, 200));
  check(map.face, 'the person’s own photo is the face');
  check(map.list.some((l) => /^Chest/.test(l)), 'and listed with their sets', map.list.join(' | '));
  const bests = await page.evaluate(() => document.querySelector('.temple-panel[aria-label="Best lifts over time"]')?.innerText ?? '');
  check(/Best: ≈/.test(bests), 'bests over time say the best set', bests.slice(0, 200).replace(/\n/g, ' | '));
  await page.screenshot({ path: path.join(shots, 'progress-dark.png'), fullPage: true });
  // Tooltips on hover, the table view.
  const muscle = await page.$('.muscle-map__muscle[data-mark="under"], .muscle-map__muscle[data-mark="within"]');
  await muscle.hover();
  await sleep(150);
  const tip = await page.evaluate(() => document.querySelector('.temple-tip')?.textContent ?? '');
  check(/this week/.test(tip), 'a muscle says its sets on hover', tip);
  await page.evaluate(() => [...document.querySelectorAll('.training-muscles button[title="Table"], .training-muscles [role="radio"]')].find((b) => b.getAttribute('title') === 'Table' || b.textContent === '')?.click());
  await page.click('.training-muscles [title="Table"]').catch(() => null);
  await sleep(200);
  const table = await text(page, '.training-muscles .temple-table tbody tr');
  check(table.length >= 20 && table.some((r) => /Chest.*Under the guide|Chest.*Within/.test(r)), 'the table view lists every muscle against the guide', table.slice(0, 3).join(' | '));

  // ---- Changing a past workout ----
  await section(page, 'Plan');
  await page.waitForSelector('.training-recent__row', { timeout: 10_000 });
  await page.click('.training-recent__row [title="Change"]');
  await page.waitForSelector('.training-edit-set', { timeout: 5000 });
  await page.screenshot({ path: path.join(shots, 'workout-edit-dark.png') });
  // Bench's last set falls short of the top: the next target is no longer more weight.
  const lastReps = `.training-edit-exercise:first-of-type .training-edit-set:nth-child(${bench.sets}) input[aria-label="Set ${bench.sets} reps"]`;
  await fill(page, lastReps, String(bench.reps - 2));
  await clickText(page, '.crm-dialog button[type="submit"]', 'Save');
  await page.waitForFunction(() => !document.querySelector('.crm-dialog'), { timeout: 10_000 });
  await sleep(400);
  const after = await text(page, '.training-next-time');
  check(after.some((t) => /fell short/.test(t) && /62\.5 kg/.test(t)), 'after the change, missed reps keep the weight', after.join(' | '));

  // ---- Adding one by hand ----
  await clickText(page, '.training-recent__head button', 'Add a past workout');
  await page.waitForSelector('.training-edit-find input', { timeout: 5000 });
  await page.type('.training-edit-find input', 'barbell back squat');
  await page.waitForSelector('.training-edit-found button', { timeout: 10_000 });
  await clickText(page, '.training-edit-found button', 'Barbell Back Squat');
  await fill(page, '.training-edit-exercise input[aria-label="Set 1 weight (kg)"]', '100');
  await fill(page, '.training-edit-exercise input[aria-label="Set 1 reps"]', '5');
  await page.click('.training-edit-exercise .training-link');
  await fill(page, '.crm-dialog input[type="date"]', '');
  await page.evaluate((d) => {
    const input = document.querySelector('.crm-dialog input[type="date"]');
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(input, d);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, dayBack(0));
  await page.evaluate(() => {
    const input = document.querySelector('.crm-dialog input[type="time"]');
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(input, '00:05');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await fill(page, '.crm-dialog input[aria-label="How many minutes it took"]', '5');
  await clickText(page, '.crm-dialog button[type="submit"]', 'Save');
  await page.waitForFunction(() => !document.querySelector('.crm-dialog'), { timeout: 10_000 }).catch(() => null);
  const problem = await page.evaluate(() => document.querySelector('.crm-dialog .training-note--problem')?.textContent ?? '');
  check(!problem, 'a past workout can be added by hand', problem);
  const recent = await text(page, '.training-recent__title');
  check(recent[0] === 'Workout', 'and it’s the newest', recent.join(' | '));

  // ---- A goal reached by itself ----
  const goal = await page.evaluate(async () => {
    const temple = await import('/src/lib/temple/store.ts');
    const goals = await import('/src/lib/temple/goals.ts');
    const sync = await import('/src/lib/training/sync.ts');
    const store = await import('/src/lib/training/workoutStore.ts');
    const created = new Date(Date.now() - 60_000).toISOString();
    goals.saveGoal({ kind: 'goal', id: 'goal-e2e-squat', title: 'Squat 100 for 5', why: 'Strong legs', sub: 'vitality.strength', steps: [], status: 'active', createdAt: created, target: { exercise: 'repdb:barbell-back-squat', name: 'Squat', kg: 100, reps: 5 } });
    // The by-hand squat was saved before the goal: a new workout now reaches it.
    const day = new Date();
    const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    await store.saveWorkout({ id: 'workout-phone-e2egoal', day: key, title: 'Legs', startedAt: new Date(Date.now() - 50_000).toISOString(), endedAt: new Date(Date.now() - 1000).toISOString(), exercises: [{ exercise: 'repdb:barbell-back-squat', name: 'Squat', category: 'strength', sets: [{ kind: 'work', reps: 5, weightKg: 100 }] }], updatedAt: new Date().toISOString() });
    sync.syncTrainingXp(temple.templeState().personId);
    await new Promise((r) => setTimeout(r, 300));
    const g = temple.templeState().items.find((i) => i.id === 'goal-e2e-squat');
    return { status: g?.status, xp: Object.values(temple.templeState().days).some((d) => d.entries['goal-done:goal-e2e-squat']) };
  });
  check(goal.status === 'done' && goal.xp, 'a goal with a target is reached by the workout that meets it, with its XP', JSON.stringify(goal));

  // ---- The evening review shows the day's training ----
  await page.evaluate(() => localStorage.setItem('liferos.temple.tab', 'overview'));
  await openTemple(page, 'overview');
  await clickText(page, '.temple button', 'Evening');
  await page.waitForSelector('.crm-dialog', { timeout: 10_000 });
  const review = await page.evaluate(() => document.querySelector('.crm-dialog')?.innerText ?? '');
  check(/Training today/.test(review) && /Legs/.test(review), 'the evening review shows the day’s training', review.slice(0, 240).replace(/\n/g, ' | '));
  await page.screenshot({ path: path.join(shots, 'evening-review-dark.png') });
  await clickText(page, '.crm-dialog button', 'Cancel');

  // ---- The light look ----
  await page.evaluate(() => {
    localStorage.setItem('liferos.theme', 'light');
    localStorage.setItem('liferos.temple.training.section', 'progress');
  });
  await openTemple(page, 'training');
  await page.waitForSelector('.muscle-map__figure', { timeout: 15_000 });
  await sleep(500);
  await page.screenshot({ path: path.join(shots, 'progress-light.png'), fullPage: true });

  check(errors.length === 0, 'nothing threw on the pages', errors.slice(0, 5).join(' | '));
} catch (error) {
  check(false, `the test stopped: ${error instanceof Error ? error.stack : String(error)}`);
} finally {
  await browser.close();
  await server.close();
}
finish();
