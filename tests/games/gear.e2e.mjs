// Gear in real Chrome on a UI-only LiferOS this test starts itself on port 5178 (the
// installed app keeps 5175): the gear screen from the lobby, putting a piece on and its sheet, salvaging and selling,
// the pictures loading, a raid whose beaten boss drops pieces that rise in the replay and can be put on from the raid,
// and agents reading the gear. Any error the page throws fails the
// test. Run: npm run test:games:gear. Pictures in tests/.out/games-gear.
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
const shots = outDir('games-gear');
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
  protocolTimeout: 240_000,
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  userDataDir: (fs.rmSync(profileDir('games-gear'), { recursive: true, force: true }), profileDir('games-gear')),
  args: ['--no-first-run', '--no-default-browser-check'],
});

const errors = [];
const fetched = [];
const shot = (page, name) => page.screenshot({ path: path.join(shots, `${name}.png`) });
const textOf = (sel) => page.$eval(sel, (e) => e.textContent ?? '').catch(() => '');
async function clickText(selector, text) {
  for (const h of await page.$$(selector)) if (((await h.evaluate((e) => e.textContent)) ?? '').includes(text)) return void (await h.click());
  throw new Error(`Nothing like “${text}” to click (${selector})`);
}
async function inPage(source, arg) {
  return page.evaluate(
    async (src, a) => {
      const mod = (name) => import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(name)) ?? name);
      // eslint-disable-next-line no-new-func
      return new Function('mod', 'a', `return (async () => { ${src} })()`)(mod, a);
    },
    source,
    arg,
  );
}
const games = () => inPage(`return (await mod('/src/lib/games/store.ts')).gamesData();`);
async function until(read, ok, tries = 40) {
  let v;
  for (let i = 0; i < tries; i += 1) {
    v = await read();
    if (ok(v)) return v;
    await sleep(250);
  }
  return v;
}
const earn = (key, xp, ago = 0) =>
  inPage(
    `const s = await mod('/src/lib/temple/store.ts'); const d = await mod('/src/lib/temple/days.ts');
     const at = new Date(Date.now() - a.ago);
     s.record({ day: d.dayKey(at), add: { [a.key]: { kind: 'puzzle-solved', label: 'Solved a test puzzle', at: at.toISOString(), xp: { 'knowledge.academy': a.xp } } } }); return true;`,
    { key, xp, ago },
  );

let page;
try {
  page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 960, deviceScaleFactor: 1 });
  const cdp = await page.createCDPSession();
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  page.on('pageerror', (e) => {
    errors.push(String(e));
    console.log(`page error: ${String(e).slice(0, 400)}`);
  });
  page.on('console', (m) => {
    if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) console.log(`console error: ${m.text().slice(0, 600)}`);
  });
  page.on('response', (r) => {
    if (new URL(r.url()).pathname.startsWith('/games/gear/')) fetched.push(`${r.status()} ${new URL(r.url()).pathname}`);
  });
  await page.goto(`${ORIGIN}/src/lib/temple/days.ts`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await page.evaluate((me) => {
    sessionStorage.setItem('liferos.stayLocal', 'yes');
    localStorage.setItem('liferos.people.v1', JSON.stringify({ people: [{ id: me, name: 'Sam Carter', role: '', title: '', avatar: '🦊', color: 'violet', setUp: true }], activeId: me }));
    localStorage.setItem('liferos.theme', 'dark');
    localStorage.setItem('liferos.academy.view', 'games');
    localStorage.setItem('liferos.desktop.welcomed', '1');
  }, ME);
  await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await page.waitForSelector('.app-toolbar', { timeout: 240_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-wing', { detail: 'academy' })));
  await page.waitForSelector('.games-mode', { timeout: 60_000 });

  // ---- Some gear to start with: a staff, a ring, a legendary and a worn breastplate ----
  await inPage(
    `const st = await mod('/src/lib/games/store.ts');
     const mk = (id, k, r, d) => ({ id, k, r, il: 4, s: 'seed-' + id, d, at: Date.now() - 60000, src: 'A test' });
     st.changeGames((g) => ({ ...g, gold: 800, gear: { ...g.gear, shards: 12, stash: [mk('staff', 'oak-staff', 'magic', 30), mk('band', 'iron-band', 'common', 20), mk('heart', 'heartstone', 'legendary', 60), mk('plate', 'breastplate', 'rare', 6)] } }));
     return true;`,
  );
  await page.waitForSelector('.games-wallet__gear', { timeout: 8000 });
  check((await textOf('.games-wallet__gear')).includes('4 in the stash'), 'the lobby says what’s in the stash', await textOf('.games-wallet__gear'));
  await page.click('.games-wallet__gear');
  // Right after the games data changed, the lobby may still be settling; a click then can go unheard, so it's tried again.
  for (let i = 0; i < 4 && !(await page.$('.gear-doll')); i += 1) {
    await sleep(800);
    if (!(await page.$('.gear-doll'))) await page.click('.games-wallet__gear');
  }
  await page.waitForSelector('.gear-doll', { timeout: 8000 });
  check((await page.$$('.gear-doll__slot')).length === 9, 'nine places to wear gear, around the figure');
  await page.waitForFunction(() => document.querySelectorAll('.gear-doll__muscle').length > 20, { timeout: 8000 }).catch(() => {});
  const drawn = { muscles: (await page.$$('.gear-doll__muscle')).length, outlines: (await page.$$('.gear-doll__empty img')).length };
  check(drawn.muscles > 20 && drawn.outlines === 9, 'the body is drawn, with an outline in each empty place', `${drawn.muscles} muscles, ${drawn.outlines} outlines`);
  check((await page.$$('.gear-stash .gear-tile')).length === 4, 'the stash shows its four pieces');
  check((await page.$$('.gear-stash .gear-tile[data-glow="legendary"]')).length === 1, 'the legendary’s frame is marked as one');
  await until(async () => fetched, (f) => f.some((x) => x.includes('heartstone-256.webp')));
  check(fetched.some((f) => f.startsWith('200') && f.includes('/games/gear/oak-staff-256.webp')), 'the pictures load', fetched.join(', '));
  // The staff's sheet, and putting it on.
  await page.click('.gear-stash .gear-tile[aria-label^="Oak Staff"]');
  await page.waitForSelector('.gear-sheet', { timeout: 4000 });
  check((await textOf('.gear-sheet')).includes('more from Knowledge hits') && (await textOf('.gear-sheet')).includes('Magic'), 'its sheet says what it does, and its rarity', await textOf('.gear-sheet'));
  await shot(page, 'gear-sheet');
  await clickText('.gear-sheet button', 'Put on');
  await until(games, (d) => d.gear.worn.weapon?.id === 'staff');
  check((await games()).gear.worn.weapon?.id === 'staff', 'the staff is worn');
  await page.waitForFunction(() => document.querySelector('.gear-doll__slot[data-place="weapon"] .gear-tile'), { timeout: 4000 });
  check((await page.$$('.gear-doll__link[data-worn]')).length === 1, 'the weapon’s line to the hand lights up');
  // Mending the breastplate between raids.
  await page.click('.gear-stash .gear-tile[aria-label*="Rare"]');
  await page.waitForSelector('.gear-sheet', { timeout: 4000 });
  await clickText('.gear-sheet button', 'Mend');
  await until(games, (d) => d.gear.stash.find((p) => p.id === 'plate')?.d === 40);
  check((await games()).gear.stash.find((p) => p.id === 'plate')?.d === 40, 'mended whole, for gold');
  // Salvaging the ring (a Common piece goes at once).
  await page.click('.gear-stash .gear-tile[aria-label^="Iron Band"]');
  await clickText('.gear-sheet button', 'Salvage');
  const salvaged = await until(games, (d) => !d.gear.stash.some((p) => p.id === 'band'));
  check(salvaged.gear.shards === 13, 'a Common piece salvages for a shard', String(salvaged.gear.shards));
  await shot(page, 'gear');
  await page.keyboard.press('Escape');
  await sleep(300);

  // ---- A raid: the boss beaten while away, its drops in the replay, Put on from the raid ----
  await clickText('.games-mode button', 'Start the raid');
  await page.waitForSelector('.games-raid', { timeout: 10_000 });
  check(((await games()).raid.gear ?? []).length === 1, 'the raid notes what was worn');
  await inPage(`(await mod('/src/lib/academyView.ts')).openAcademyView('cards'); return true;`);
  await page.waitForFunction(() => !document.querySelector('.games-raid'), { timeout: 8000 });
  await earn('gear:win', 60_000, 60_000);
  await inPage(`const st = await mod('/src/lib/games/store.ts'); st.changeGames((d) => ({ ...d, raid: { ...d.raid, processedAt: Date.now() - 5 * 60_000 } })); return true;`);
  await inPage(`(await mod('/src/lib/academyView.ts')).openAcademyView('games'); return true;`);
  await page.waitForSelector('.games-replay', { timeout: 10_000 });
  await page.waitForSelector('.games-drop', { timeout: 15_000 });
  check(true, 'the dropped piece rises in the replay');
  await sleep(600);
  await shot(page, 'drop');
  await page.waitForFunction(() => !document.querySelector('.games-replay'), { timeout: 30_000 });
  const after = await games();
  check(after.gear.raids === 1 && after.gear.stash.length >= 5, 'the boss’s pieces dropped into the stash, and the raid counts toward the gate', `${after.gear.stash.length} pieces, ${after.gear.raids} raids`);
  check(after.gear.worn.weapon?.d === 29, 'the staff wore for the day with a hit', String(after.gear.worn.weapon?.d));
  await page.waitForSelector('[aria-label="Found in this raid"] .gear-tile', { timeout: 8000 });
  // The first piece found: its name (its tile's label starts with it), then Put on under it.
  const firstName = (await page.$eval('[aria-label="Found in this raid"] .gear-tile', (e) => e.getAttribute('aria-label') ?? '')).split(',')[0];
  await clickText('[aria-label="Found in this raid"] button', 'Put on');
  const wornNames = () => inPage(`const p = await mod('/src/lib/games/gear/piece.ts'); const st = await mod('/src/lib/games/store.ts'); return Object.values(st.gamesData().gear.worn).filter(Boolean).map((x) => p.pieceName(x));`);
  const names = await until(wornNames, (n) => n.includes(firstName));
  check(names.includes(firstName), 'put on straight from the raid', `${firstName} → ${names.join(', ')}`);
  await shot(page, 'raid-found');

  // ---- Agents read the gear ----
  const told = await inPage(`const g = await mod('/src/lib/connector/games.ts'); return (await g.runGamesTool(a.me, { id: 't', tool: 'temple_games', args: {}, connection: {}, agent: { name: 'Gamemaster' }, at: '' }, 'Gamemaster')).result;`, { me: ME });
  const toldWorn = Object.values(told.gear.worn);
  check(toldWorn.length >= 1 && toldWorn.every((w) => w.name && w.properties.length >= 1 && / of \d+/.test(w.durability)) && toldWorn.some((w) => w.name === firstName), 'agents read what’s worn, what it does and how worn', JSON.stringify(told.gear.worn).slice(0, 300));
  check(told.gear.shards === 13, 'and the shards');

  // ---- Dressed: every worn piece on the figure, its line lit and the muscles it covers tinted ----
  await inPage(`const p = await mod('/src/lib/games/play.ts'); return p.putOnGear('plate');`);
  await until(games, (d) => d.gear.worn.body?.id === 'plate');
  await page.click('button[title="What you wear, and your stash"]');
  await page.waitForSelector('.gear-doll', { timeout: 8000 });
  check((await page.$$('.gear-doll__muscle[data-glow="rare"]')).length >= 6, 'the Rare breastplate tints the chest, shoulders and arms it covers');
  const wornCount = Object.values((await games()).gear.worn).filter(Boolean).length;
  check(wornCount >= 1 && (await page.$$('.gear-doll__link[data-worn]')).length === wornCount, 'every worn piece is joined to the body', String(wornCount));
  await sleep(400);
  await shot(page, 'gear-dressed');
  await page.keyboard.press('Escape');

  check(errors.length === 0, 'the page threw nothing', errors.join('\n'));
} catch (e) {
  check(false, 'the walk-through finished', String(e?.stack ?? e).slice(0, 800));
  if (page) await shot(page, 'failed').catch(() => undefined);
} finally {
  await browser.close();
  await server.close();
}
finish();
