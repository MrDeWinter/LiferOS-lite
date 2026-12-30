// Maps of every size (Stage 16, 2026-11-26) in real Chrome, on a UI-only LiferOS this test starts itself on port 5178
// (the installed app keeps 5175): New map → Paint it yourself → a whole planet, Earth-sized, with generated land; the
// painting screen's Generate the land (another kind, less sea, Again, undo); a brush over the planet's edge carrying on
// at the other; saving (it wraps, its scale true at the equator, drawn on round past its edges on the map); a latitude
// and longitude grid from the map maker; a country started empty and its land generated; a picture's scale set from
// what it shows ("a country about 800 km across"); every kind and climate of land drawn; and the agents' tools. Any
// error the page throws fails the test. Run: npm run test:worlds:land. Pictures in tests/.out/worlds/land.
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
const shots = outDir('worlds', 'land');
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
  userDataDir: (fs.rmSync(profileDir('worlds-land'), { recursive: true, force: true }), profileDir('worlds-land')),
  args: ['--no-first-run', '--no-default-browser-check'],
});

const errors = [];
const shot = (page, name) => page.screenshot({ path: path.join(shots, `${name}.png`) });
async function clickText(page, selector, text) {
  for (const h of await page.$$(selector)) if (((await h.evaluate((e) => e.textContent)) ?? '').includes(text)) return void (await h.click());
  throw new Error(`Nothing like “${text}” to click (${selector})`);
}
async function store(page, run, arg) {
  return page.evaluate(
    async (source, a) => {
      const mod = (name) => import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(name)) ?? name);
      const s = await mod('/src/lib/worlds/store.ts');
      const nav = await mod('/src/lib/worlds/nav.ts');
      // eslint-disable-next-line no-new-func
      return new Function('s', 'nav', 'mod', 'a', `return (async () => { ${source} })()`)(s, nav, mod, a);
    },
    run,
    arg,
  );
}
async function setRange(page, label, value) {
  await page.evaluate(
    (l, v) => {
      const r = document.querySelector(`input[aria-label="${l}"]`);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(r, String(v));
      r.dispatchEvent(new Event('input', { bubbles: true }));
    },
    label,
    value,
  );
  await sleep(120);
}
const foot = (page) => page.$eval('.world-paint__foot', (e) => e.textContent);
const landPercent = async (page) => Number(/(\d+)% land/.exec(await foot(page))?.[1] ?? -1);

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 960, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => {
    errors.push(String(e));
    console.log(`page error: ${String(e).slice(0, 400)}`);
  });
  await page.goto(`${ORIGIN}/src/lib/temple/days.ts`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await page.evaluate((me) => {
    sessionStorage.setItem('liferos.stayLocal', 'yes');
    localStorage.setItem('liferos.people.v1', JSON.stringify({ people: [{ id: me, name: 'Sam Carter', role: '', title: '', avatar: '🦊', color: 'violet', setUp: true }], activeId: me }));
    localStorage.setItem('liferos.theme', 'dark');
    localStorage.setItem('liferos.workspace.page', 'pages');
    localStorage.setItem(`liferos.worlds.nav.v1.${me}`, JSON.stringify({ tab: 'worlds' }));
    localStorage.setItem('liferos.desktop.welcomed', '1');
  }, ME);
  await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await page.waitForSelector('.app-toolbar', { timeout: 240_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-wing', { detail: 'workspace' })));
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-workspace-page', { detail: 'pages' })));
  await page.waitForFunction(() => document.body.textContent.includes('Build a world'), { timeout: 60_000 });
  const worldId = await store(page, `const w = await s.createWorld({ name: 'Terra Nova', genre: 'fantasy' }); nav.openWorld(w.id); nav.openView('maps'); return w.id;`);
  await page.waitForFunction(() => document.body.textContent.includes('Bring in a map'), { timeout: 10_000 });

  // ---- A whole planet, with land generated ----
  await clickText(page, 'button', 'New map');
  await page.waitForSelector('input[placeholder="The Known Coast"]', { timeout: 4000 });
  await page.type('input[placeholder="The Known Coast"]', 'Terra');
  await clickText(page, '.crm-dialog button', 'Paint it yourself');
  await page.select('.crm-dialog select[aria-label="How big the map is"]', 'planet');
  await sleep(100);
  check(!!(await page.$('.crm-dialog select[aria-label="How big round the planet is"]')), 'a planet asks how big round it is');
  await page.select('.crm-dialog select[aria-label="How big round the planet is"]', '40075');
  await clickText(page, '.crm-dialog [aria-label="Start with"] button', 'Generated land');
  await clickText(page, '.crm-dialog button[type="submit"]', 'Make the map');
  await page.waitForSelector('.world-paint__canvas', { timeout: 60_000 });
  await sleep(2000);
  const first = await landPercent(page);
  check(first > 20 && first < 60, 'a planet opens with generated land', await foot(page));
  await shot(page, 'planet-generated');

  // ---- Generate the land ----
  await page.click('.world-city__generate summary');
  await sleep(150);
  await page.select('select[aria-label="Kind of land"]', 'archipelago');
  await setRange(page, 'How much is sea', 80);
  await clickText(page, '.world-city__generate button', 'Generate');
  await sleep(1500);
  const arch = await landPercent(page);
  check(Math.abs(arch - 20) <= 6, 'an archipelago with 80% sea', String(arch));
  const seedBefore = await page.$eval('.world-city__generate', (e) => /Seed (\d+)/.exec(e.textContent)?.[1]);
  await page.select('select[aria-label="Kind of land"]', 'continents');
  await setRange(page, 'How much is sea', 60);
  await setRange(page, 'How warm', 60);
  await clickText(page, '.world-city__generate button', 'Again');
  await sleep(1500);
  const seedAfter = await page.$eval('.world-city__generate', (e) => /Seed (\d+)/.exec(e.textContent)?.[1]);
  check(seedBefore !== seedAfter && Math.abs((await landPercent(page)) - 40) <= 7, 'Again gives other land from a new seed', `${seedBefore} → ${seedAfter}, ${await landPercent(page)}%`);
  await page.keyboard.down('Control');
  await page.keyboard.press('z');
  await page.keyboard.up('Control');
  await sleep(800);
  check((await landPercent(page)) === arch, 'undo brings the land before it back');
  await page.keyboard.down('Control');
  await page.keyboard.press('y');
  await page.keyboard.up('Control');
  await sleep(1500);
  await shot(page, 'planet-again');

  // ---- A brush over the edge carries on at the other ----
  await clickText(page, '.world-paint__tool', 'Brush');
  await setRange(page, 'Brush size', 30);
  const edgeAt = await page.evaluate(() => {
    const r = document.querySelector('.world-paint__canvas').getBoundingClientRect();
    const k = Math.min((r.width - 32) / 4096, (r.height - 32) / 2048);
    const left = r.left + (r.width - 4096 * k) / 2;
    return { x: left + 2 * k, y: r.top + r.height / 2 };
  });
  // Land first (the edge may be sea, and a terrain paints land only), then Crystal over it.
  for (const swatch of ['Land', 'Crystal']) {
    await page.click(`.world-paint__swatch[title^="${swatch}"]`);
    await page.mouse.move(edgeAt.x, edgeAt.y);
    await page.mouse.down();
    await page.mouse.move(edgeAt.x, edgeAt.y + 30, { steps: 6 });
    await page.mouse.up();
    await sleep(400);
  }

  // ---- Saving ----
  await clickText(page, '.world-paint__foot button', 'Save the map');
  await page.waitForSelector('.world-map', { timeout: 90_000 });
  await sleep(1000);
  const saved = await store(page, `
    const m = s.mapsOf(a).find((x) => x.name === 'Terra');
    const save = await mod('/src/lib/worlds/paintSave.ts');
    const P = await mod('/src/lib/worlds/paint.ts');
    const scene = await save.sceneOf(m);
    const crystal = P.terrainIndex('crystal');
    let left = 0, right = 0;
    for (let y = 0; y < scene.rows; y += 1) { if (scene.grid[y * scene.cols] === crystal) left += 1; if (scene.grid[y * scene.cols + scene.cols - 1] === crystal) right += 1; }
    return { wrap: m.painted.wrap, across: Math.round(m.scale.kmPerPx * m.picture.width), left, right, rivers: scene.lines.filter((l) => l.kind === 'river').length, w: m.picture.width, h: m.picture.height };
  `, worldId);
  check(saved.wrap === true && saved.w === 4096 && saved.h === 2048, 'a planet is kept as a 2:1 map that wraps', JSON.stringify(saved));
  check(Math.abs(saved.across - 40075) < 50, 'its scale true at the equator, 40,075 km round', String(saved.across));
  check(saved.rivers > 0, 'with generated rivers', String(saved.rivers));
  check(saved.left > 0 && saved.right > 0, 'a brush over the west edge painted the east edge too', `${saved.left} / ${saved.right}`);
  check((await page.$$('.world-map__wrap')).length === 2, 'on the map, the planet is drawn on round past its edges');

  // ---- A latitude and longitude grid ----
  await clickText(page, '.world-map__topright button', 'Map maker');
  await page.waitForSelector('.world-decor, .hud-panel', { timeout: 5000 });
  await clickText(page, 'label', 'Grid');
  await sleep(300);
  await clickText(page, '[aria-label="The grid’s shape"] button', 'Latitude and longitude');
  await sleep(500);
  const grid = await store(page, `return s.mapsOf(a).find((x) => x.name === 'Terra').carto?.grid;`, worldId);
  check(grid?.kind === 'latlong' && grid.size === 30, 'the map maker draws latitude and longitude every 30°', JSON.stringify(grid));
  await sleep(800);
  await shot(page, 'planet-latlong');

  // ---- A country started empty ----
  await store(page, `nav.openView('maps');`);
  await sleep(400);
  await clickText(page, 'button', 'New map');
  await page.waitForSelector('input[placeholder="The Known Coast"]', { timeout: 4000 });
  await page.type('input[placeholder="The Known Coast"]', 'Valdria');
  await clickText(page, '.crm-dialog button', 'Paint it yourself');
  await page.select('.crm-dialog select[aria-label="How big the map is"]', 'country');
  await clickText(page, '.crm-dialog [aria-label="Start with"] button', 'Just the surroundings');
  await clickText(page, '.crm-dialog button[type="submit"]', 'Make the map');
  await page.waitForSelector('.world-paint__canvas', { timeout: 60_000 });
  await sleep(1200);
  check((await landPercent(page)) === 0, 'a country started with just the surroundings');
  check(await page.$eval('.world-city__generate', (e) => e.open), 'with Generate the land open');
  await page.select('select[aria-label="Kind of land"]', 'island');
  await clickText(page, '.world-city__generate button', 'Generate');
  await sleep(1500);
  check((await landPercent(page)) > 25, 'an island is generated', await foot(page));
  await clickText(page, '.world-paint__foot button', 'Save the map');
  await page.waitForSelector('.world-map', { timeout: 60_000 });
  await sleep(500);
  const country = await store(page, `const m = s.mapsOf(a).find((x) => x.name === 'Valdria'); return Math.round(m.scale.kmPerPx * m.picture.width);`, worldId);
  check(Math.abs(country - 1000) < 5, 'a country is about 1,000 km across', String(country));

  // ---- A picture's scale from what it shows ----
  const pictureMap = await store(page, `
    const M = await mod('/src/lib/worlds/maps.ts');
    const images = await mod('/src/lib/images.ts');
    const pic = await images.mapPicture(await images.blankSheet(3000, 2000), 4096, 60000);
    const fileId = await s.putWorldFile(a, pic.blob);
    const m = M.newMap({ id: M.mapId('map'), worldId: a, name: 'Old Chart', picture: { fileId, width: pic.width, height: pic.height, type: pic.blob.type }, by: 'x', at: new Date().toISOString() });
    await s.saveMap(m);
    nav.openMap(m.id);
    return m.id;
  `, worldId);
  await page.waitForSelector('.world-map', { timeout: 15_000 });
  await sleep(500);
  await page.click('.world-map__topright button[aria-label="More for this map"]');
  await sleep(200);
  await clickText(page, '[role="menuitem"]', 'Scale and travel speeds');
  await page.waitForSelector('select[aria-label="What the map shows"]', { timeout: 5000 });
  await page.select('select[aria-label="What the map shows"]', 'country');
  await setRange(page, 'How big it is', 800);
  await clickText(page, '.crm-dialog button', 'Set the scale');
  await sleep(400);
  const chart = await store(page, `const m = s.mapById(a); return m.scale ? Math.round(m.scale.kmPerPx * m.picture.width) : null;`, pictureMap);
  check(chart === 800, 'a picture’s scale set from what it shows: a country about 800 km across', String(chart));
  await page.keyboard.press('Escape');

  // ---- Every kind and climate of land, drawn ----
  const looks = await store(page, `
    const G = await mod('/src/lib/worlds/paintGen.ts');
    const R = await mod('/src/lib/worlds/paintRender.ts');
    const out = {};
    const sets = [['continents', 0, 0.5], ['island', 0.6, 0.6], ['archipelago', 0.3, 0.8], ['pangaea', 0.8, 0.15], ['continents-cold', -0.8, 0.5]];
    for (const [kind, warmth, wet] of sets) {
      const g = G.generateLand(400, 300, false, { kind: kind.replace('-cold', ''), seed: 21, warmth, wet });
      out[kind] = R.renderPainted({ grid: g.grid, heights: g.heights, cols: 400, rows: 300, lines: g.rivers, seed: 21, around: 'sea', roughness: 'natural', relief: true, contours: false, peaks: true }, 0.5).toDataURL('image/jpeg', 0.8);
    }
    const p = G.generateLand(512, 256, true, { kind: 'continents', seed: 5, iceCaps: true });
    out.planet = R.renderPainted({ grid: p.grid, heights: p.heights, cols: 512, rows: 256, lines: p.rivers, seed: 5, around: 'sea', roughness: 'natural', relief: true, contours: false, peaks: true, wrap: true }, 0.5).toDataURL('image/jpeg', 0.8);
    return out;
  `);
  for (const [id, url] of Object.entries(looks)) fs.writeFileSync(path.join(shots, `land-${id}.jpg`), Buffer.from(url.split(',')[1], 'base64'));
  check(Object.keys(looks).length === 6 && new Set(Object.values(looks)).size === 6, 'every kind and climate of land draws its own picture');

  // ---- Agents ----
  const agent = await store(page, `
    const tools = await mod('/src/lib/connector/worlds.ts');
    const run = (tool, args) => tools.runWorldsTool(a.me, { [a.me]: { name: 'Sam Carter' } }, { id: 'j', tool, args, at: new Date().toISOString(), connection: {}, agent: { name: 'Cartographer' } });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    let made = (await run('worlds_make_painted_map', { worldId: a.world, name: 'Ember World', size: 'planet', kmRound: 20000, land: 'pangaea', climate: 'hot', wetness: 'dry', seed: 9 })).result;
    for (let i = 0; i < 80 && !s.mapsOf(a.world).some((m) => m.name === 'Ember World'); i += 1) await wait(250);
    const ember = s.mapsOf(a.world).find((m) => m.name === 'Ember World');
    const P = await mod('/src/lib/worlds/paint.ts');
    const save = await mod('/src/lib/worlds/paintSave.ts');
    const scene = await save.sceneOf(ember);
    const terrains = P.terrainsUsed(scene.grid).map((t) => t.id);
    const regen = (await run('worlds_generate_land', { mapId: a.valdria, land: 'archipelago', seaShare: 0.75, seed: 3 })).result;
    let refused = '';
    try { await run('worlds_make_painted_map', { worldId: a.world, name: 'X', size: 'galaxy' }); } catch (e) { refused = e.message; }
    return { wrap: ember.painted.wrap, across: Math.round(ember.scale.kmPerPx * ember.picture.width), terrains, regen, refused };
  `, { me: ME, world: worldId, valdria: (await store(page, `return s.mapsOf(a).find((x) => x.name === 'Valdria').id;`, worldId)) });
  check(agent.wrap && Math.abs(agent.across - 20000) < 20, 'an agent makes a planet 20,000 km round', JSON.stringify({ w: agent.wrap, a: agent.across }));
  check(agent.terrains.includes('desert') || agent.terrains.includes('dunes'), 'hot and dry, with deserts', agent.terrains.join(', '));
  check(/\d+%/.test(agent.regen?.land ?? '') && Math.abs(Number(agent.regen.land.replace('%', '')) - 25) <= 7, 'an agent generates a map’s land again: an archipelago', JSON.stringify(agent.regen));
  check(/isn’t a size/.test(agent.refused), 'an unknown size is refused in words', agent.refused);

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
