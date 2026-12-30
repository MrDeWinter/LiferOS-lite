// The Temple's Training tab in real Chrome (2026-11-18), on a UI-only LiferOS this test starts itself on port 5178 (the
// installed app keeps 5175), as the test person on this computer: starting from a starter plan, editing a routine with
// the exercise picker, RepDB's library (downloaded for real from RepDB's pinned commit and checked against its
// fingerprint, so this needs a connection), search, an exercise's pictures, steps and swaps, adding it to a routine,
// an own exercise, the equipment, a second window showing a change at once, and both looks. Any error the page
// throws fails the test. Run: npm run test:training:browser. Pictures in tests/.out/training/shots.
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
const shots = outDir('training', 'shots');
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
  userDataDir: (fs.rmSync(profileDir('training-ui'), { recursive: true, force: true }), profileDir('training-ui')),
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
/** Empties a box and types into it, as a person does. */
const fill = async (page, selector, value) => {
  await page.click(selector);
  await page.keyboard.down('Control');
  await page.keyboard.press('a');
  await page.keyboard.up('Control');
  await page.keyboard.press('Backspace');
  await page.type(selector, value);
};
const text = (page, selector) => page.evaluate((sel) => [...document.querySelectorAll(sel)].map((e) => e.textContent?.trim() ?? ''), selector);
const openTraining = async (page) => {
  await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await page.waitForSelector('.app-toolbar', { timeout: 240_000 });
  await clickText(page, '.app-sidebar button, .app-sidebar a', 'The Temple');
  await page.waitForSelector('.training', { timeout: 60_000 });
};

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 960, deviceScaleFactor: 1 });
  watch(page, 'first');
  await page.goto(`${ORIGIN}/src/lib/temple/days.ts`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await page.evaluate((me) => {
    sessionStorage.setItem('liferos.stayLocal', 'yes');
    localStorage.setItem('liferos.people.v1', JSON.stringify({ people: [{ id: me, name: 'Sam Carter', role: '', title: '', avatar: '🦊', color: 'violet', setUp: true }], activeId: me }));
    localStorage.setItem('liferos.theme', 'dark');
    localStorage.setItem('liferos.temple.tab', 'training');
    localStorage.setItem('liferos.desktop.welcomed', '1');
  }, ME);
  await openTraining(page);
  await page.emulateFocusedPage(true);
  errors.length = 0; // what came before was this server having no server parts

  // ---- The plan: nothing yet, so the starter plans ----
  const starters = await text(page, '.training-starter__title');
  check(starters.length === 4, 'with no routines, four starter plans are offered', starters.join(' | '));
  await page.screenshot({ path: path.join(shots, 'plan-empty-dark.png') });
  await clickText(page, '.training-starter', 'Upper and lower');
  await page.waitForSelector('.training-routine', { timeout: 10_000 });
  const titles = await text(page, '.training-routine__title');
  check(titles.join() === 'Upper,Lower', 'a starter plan becomes the person’s routines', titles.join(', '));

  // ---- RepDB's library, downloaded and checked ----
  await page.waitForFunction(() => !document.querySelector('.training-note'), { timeout: 60_000 }).catch(() => null);
  const problem = await page.evaluate(() => document.querySelector('.training-note--problem')?.textContent ?? '');
  check(!problem, 'RepDB’s library downloads and passes its fingerprint check', problem);
  const exercises = await text(page, '.training-routine__exercise');
  check(exercises.includes('Barbell Bench Press') && exercises.includes('Barbell Back Squat'), 'the routines name RepDB’s exercises', exercises.slice(0, 6).join(', '));
  check(await page.evaluate(() => document.querySelector('.training-routine__sets')?.textContent === '4 × 6–8 reps'), 'each exercise says its sets in words');
  const credit = await page.evaluate(() => document.querySelector('.training-credit')?.textContent ?? '');
  check(/Exercise data by RepDB \(repdb\.co\)/.test(credit), 'RepDB’s credit is shown', credit);
  await page.screenshot({ path: path.join(shots, 'plan-dark.png') });

  // ---- Editing a routine: the picker, sets, a superset ----
  await page.click('.training-routine [aria-label="Edit Upper"]');
  await page.waitForSelector('.training-edit', { timeout: 10_000 });
  const before = (await text(page, '.training-edit__name')).length;
  await clickText(page, '.training-add', 'Add an exercise');
  await page.type('.training-picker input[type="search"]', 'face pull');
  await page.waitForFunction(() => [...document.querySelectorAll('.training-picker__name')].some((e) => e.textContent === 'Cable Face Pull'), { timeout: 10_000 });
  await clickText(page, '.training-picker__item', 'Cable Face Pull');
  check((await text(page, '.training-edit__name')).length === before + 1, 'the picker adds an exercise to the routine');
  // The box is emptied and typed in, as a person does it (it once snapped back to 1 on emptying, making "14").
  await fill(page, '.training-edit:last-child input[aria-label="Sets"]', '4');
  await page.keyboard.press('Tab');
  await page.click('.training-edit:nth-last-child(2) [title="Superset with the next one"]');
  await page.screenshot({ path: path.join(shots, 'routine-dialog-dark.png') });
  await clickText(page, '.crm-dialog button[type="submit"]', 'Save');
  await page.waitForFunction(() => !document.querySelector('.training-edit'), { timeout: 10_000 });
  const upper = await page.evaluate(() => [...document.querySelectorAll('.training-routine')][0].innerText);
  const lines = upper.split('\n').map((l) => l.trim()).filter(Boolean);
  const facePull = lines.indexOf('Cable Face Pull');
  check(facePull >= 0 && lines[facePull + 1] === '4 × 8–12 reps', 'the change is saved and shown', lines.slice(-6).join(' | '));
  check(await page.evaluate(() => document.querySelectorAll('.training-routine')[0].querySelectorAll('li[data-superset]').length === 2), 'the superset is shown joining the two exercises');

  // ---- A second window shows it at once ----
  const second = await browser.newPage();
  watch(second, 'second');
  await second.setViewport({ width: 1280, height: 900 });
  // "Stay on this computer" is kept per tab.
  await second.goto(`${ORIGIN}/src/lib/temple/days.ts`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await second.evaluate(() => sessionStorage.setItem('liferos.stayLocal', 'yes'));
  await openTraining(second);
  await second.emulateFocusedPage(true);
  await second.waitForSelector('.training-routine', { timeout: 20_000 });
  await page.bringToFront();
  await page.click('.training-routine [aria-label="Move Lower up"]');
  await second.waitForFunction(() => document.querySelector('.training-routine__title')?.textContent === 'Lower', { timeout: 15_000 }).catch(() => null);
  check((await text(second, '.training-routine__title'))[0] === 'Lower', 'a routine moved in one window moves in the other at once', (await text(second, '.training-routine__title')).join(', '));
  await second.close();

  // ---- The library: search, an exercise, swaps, adding it to a routine ----
  await clickText(page, '.training .segmented-control button, .training [role="radio"], .training button', 'Library');
  await page.waitForSelector('.training-tile', { timeout: 20_000 });
  const count = await page.evaluate(() => document.querySelector('.training-count')?.textContent ?? '');
  check(/708 exercises/.test(count), 'the library has every RepDB exercise', count);
  await page.type('.training-filters input[type="search"]', 'hip thrust');
  await page.waitForFunction(() => /exercises?$/.test(document.querySelector('.training-count')?.textContent ?? '') && !/708/.test(document.querySelector('.training-count')?.textContent ?? ''), { timeout: 10_000 });
  const found = await text(page, '.training-tile__name');
  check(found[0]?.toLowerCase().includes('hip thrust'), 'search finds by name, best first', found.slice(0, 4).join(', '));
  await page.waitForFunction(() => { const img = document.querySelector('.training-tile img'); return img && img.complete && img.naturalWidth > 0; }, { timeout: 30_000 }).catch(() => null);
  check(await page.evaluate(() => { const img = document.querySelector('.training-tile img'); return Boolean(img && img.naturalWidth > 0); }), 'RepDB’s pictures load from its pinned commit');
  await page.screenshot({ path: path.join(shots, 'library-dark.png') });

  // A tile turns to its end pose while the pointer rests on it (and only then fetches it).
  check(await page.evaluate(() => document.querySelectorAll('.training-tile .training-poses__end').length <= 1), 'tiles don’t fetch their second pose until someone points at them');
  await page.hover('.training-tile');
  await page.waitForSelector('.training-tile .training-poses__end', { timeout: 5000 }).catch(() => null);
  const tileMoves = await page.evaluate(() => getComputedStyle(document.querySelector('.training-tile .training-poses__end')).animationName);
  check(tileMoves === 'training-poses', 'pointing at a tile shows its two poses in turn', tileMoves);
  await page.mouse.move(5, 5);
  check(await page.evaluate(() => getComputedStyle(document.querySelector('.training-tile .training-poses__end')).animationName === 'none'), 'and it stops when the pointer leaves');

  await page.click('.training-tile');
  await page.waitForSelector('.training-sheet', { timeout: 10_000 });
  await page.waitForSelector('.training-sheet__moving .training-poses__end', { timeout: 5000 }).catch(() => null);
  const sheetMoves = await page.evaluate(() => {
    const end = document.querySelector('.training-sheet__moving .training-poses__end');
    return end ? `${getComputedStyle(end).animationName} ${getComputedStyle(end).animationPlayState}` : 'none';
  });
  check(sheetMoves === 'training-poses running', 'an exercise’s sheet shows its two poses in turn', sheetMoves);
  await clickText(page, '.training-sheet__pause', 'Pause');
  check(await page.evaluate(() => getComputedStyle(document.querySelector('.training-sheet__moving .training-poses__end')).animationPlayState === 'paused'), 'and Pause stops it');
  await clickText(page, '.training-sheet__pause', 'Play');
  await page.screenshot({ path: path.join(shots, 'exercise-moving-dark.png') });
  const sheet = await page.evaluate(() => document.querySelector('.training-sheet')?.innerText ?? '');
  check(/How to do it/.test(sheet) && /Works/.test(sheet), 'an exercise shows how to do it and what it works', sheet.slice(0, 200).replace(/\n/g, ' | '));
  check((await page.$$('.training-swap')).length > 0, 'an exercise offers what to do instead');
  check(/not medical advice/.test(sheet), 'and says it’s information, not medical advice');
  await page.screenshot({ path: path.join(shots, 'exercise-dark.png') });
  const swapTo = (await text(page, '.training-swap'))[0];
  await page.click('.training-swap');
  await page.waitForFunction((t) => t && document.querySelector('.crm-dialog h2, .crm-dialog [id$="title"]')?.textContent && t.startsWith(document.querySelector('.crm-dialog h2, .crm-dialog [id$="title"]').textContent), { timeout: 5000 }, swapTo).catch(() => null);
  const routineId = await page.evaluate(() => document.querySelector('.training-add-to select option:not([value=""])')?.getAttribute('value'));
  await page.select('.training-add-to select', routineId);
  await sleep(300);
  const addedTitle = await page.evaluate(() => document.querySelector('.crm-dialog [role="heading"], .crm-dialog h2')?.textContent ?? '');
  await clickText(page, '.crm-dialog button', 'Done');

  // ---- Training at home: only what needs no equipment ----
  await page.waitForFunction(() => !document.querySelector('.crm-dialog'), { timeout: 5000 }).catch(() => null);
  await fill(page, '.training-filters input[type="search"]', '');
  await page.select('.training-filters select[aria-label="Which exercises"]', 'none');
  await sleep(300);
  const home = await page.evaluate(() => ({ count: document.querySelector('.training-count')?.textContent ?? '', metas: [...document.querySelectorAll('.training-tile__meta')].map((m) => m.textContent ?? '') }));
  check(home.metas.length > 0 && home.metas.every((m) => m.endsWith('No equipment')) && !/708/.test(home.count), 'No equipment shows only what needs nothing at all', `${home.count}; ${home.metas.slice(0, 3).join(' | ')}`);
  await page.select('.training-filters select[aria-label="Which exercises"]', 'all');

  // ---- Your own exercise, and your equipment ----
  await clickText(page, '.training-filters button', 'Add your own');
  await page.waitForSelector('.crm-dialog input[maxlength="120"]', { timeout: 5000 });
  await page.type('.crm-dialog input[maxlength="120"]', 'Sled push');
  await clickText(page, '.crm-dialog button[type="submit"]', 'Add Exercise');
  await page.waitForFunction(() => !document.querySelector('.crm-dialog'), { timeout: 5000 }).catch(() => null);
  await fill(page, '.training-filters input[type="search"]', 'sled push');
  await sleep(300);
  check((await text(page, '.training-tile__name')).includes('Sled push'), 'an own exercise is in the library, marked as yours', (await text(page, '.training-tile__name')).join(', '));

  await clickText(page, '.training .segmented-control button, .training [role="radio"], .training button', 'Plan');
  await page.waitForSelector('.training-routine', { timeout: 5000 });
  const plan = await page.evaluate(() => document.querySelector('.training-routine-grid')?.innerText ?? '');
  check(addedTitle && plan.includes(addedTitle.trim()), 'an exercise added from the library is in the routine', `${addedTitle} → ${plan.slice(0, 160).replace(/\n/g, ' | ')}`);
  await clickText(page, '.training-setting__button', 'A full gym');
  await page.waitForSelector('.training-check input', { timeout: 5000 });
  await page.click('.training-check input');
  await page.waitForSelector('.training-equipment__item input', { timeout: 5000 });
  await page.evaluate(() => {
    for (const label of document.querySelectorAll('.training-equipment__item')) if (['Dumbbells', 'Bench'].includes(label.textContent?.trim() ?? '')) label.querySelector('input')?.click();
  });
  await clickText(page, '.crm-dialog button[type="submit"]', 'Save');
  await sleep(300);
  check((await page.evaluate(() => document.querySelector('.training-setting__button')?.textContent ?? '')).includes('2 things'), 'the equipment is kept');

  // ---- The light look ----
  await page.evaluate(() => localStorage.setItem('liferos.theme', 'light'));
  await openTraining(page);
  await page.screenshot({ path: path.join(shots, 'plan-light.png') });
  await clickText(page, '.training .segmented-control button, .training [role="radio"], .training button', 'Library');
  await page.waitForSelector('.training-tile img', { timeout: 20_000 });
  await sleep(1500);
  await page.screenshot({ path: path.join(shots, 'library-light.png') });

  // ---- With Reduce Motion: nothing moves, both poses side by side ----
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await fill(page, '.training-filters input[type="search"]', 'archer push');
  await page.waitForFunction(() => document.querySelector('.training-tile__name')?.textContent === 'Archer Push Ups', { timeout: 10_000 }).catch(() => null);
  await page.hover('.training-tile');
  await sleep(200);
  check(await page.evaluate(() => { const end = document.querySelector('.training-tile .training-poses__end'); return !end || getComputedStyle(end).animationName === 'none'; }), 'with Reduce Motion, a tile stays still');
  await page.click('.training-tile');
  await page.waitForSelector('.training-sheet', { timeout: 10_000 });
  check(await page.evaluate(() => !document.querySelector('.training-sheet__moving') && document.querySelectorAll('.training-sheet__pictures img').length === 2), 'and an exercise shows its two poses still, side by side');
  await page.screenshot({ path: path.join(shots, 'exercise-still-light.png') });
  await clickText(page, '.crm-dialog button', 'Done');

  check(errors.length === 0, 'nothing threw on the pages', errors.slice(0, 5).join(' | '));
} catch (error) {
  check(false, `the test stopped: ${error instanceof Error ? error.stack : String(error)}`);
} finally {
  await browser.close();
  await server.close();
}
finish();
