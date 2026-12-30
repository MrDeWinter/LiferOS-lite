// Decorations and the map maker's furniture (Stage 10, 2026-11-26) in real Chrome, on a UI-only LiferOS this test starts
// itself on port 5178 (the installed app keeps 5175): the asset panel found by search, one castle stamped, pines
// scattered; a decoration chosen, sized, flipped; several chosen with a Shift-drag box, lined up, duplicated, copied and
// pasted, deleted, undone; a pin shown as an asset; a label bent and then set along a path drawn on the map; the map
// maker's style, frame, title, compass, scale bar, legend and hex grid; saving the picture at twice the size; a painted
// map's ripple lines; and every agent tool for decorations. Any error the page throws fails the test.
// Run: npm run test:worlds:decor. Pictures in tests/.out/worlds/decor.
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
const shots = outDir('worlds', 'decor');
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
  userDataDir: (fs.rmSync(profileDir('worlds-decor'), { recursive: true, force: true }), profileDir('worlds-decor')),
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
/** A point of the map's picture on the screen, from the stage's own view. */
async function screen(page, x, y) {
  return page.evaluate(
    (px, py) => {
      const g = document.querySelector('.world-map__art > g');
      const m = /translate\(([-\d.e]+) ([-\d.e]+)\) scale\(([-\d.e]+)\)/.exec(g.getAttribute('transform'));
      const r = document.querySelector('.world-map__surface').getBoundingClientRect();
      return { x: r.left + Number(m[1]) + px * Number(m[3]), y: r.top + Number(m[2]) + py * Number(m[3]) };
    },
    x,
    y,
  );
}
const theMap = (page, id) => store(page, `return s.mapById(a);`, id);
const setRange = (page, selector, value) =>
  page.evaluate(
    (sel, v) => {
      const r = document.querySelector(sel);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(r, String(v));
      r.dispatchEvent(new Event('input', { bubbles: true }));
      r.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    },
    selector,
    value,
  );
const key = async (page, k, mods = []) => {
  for (const m of mods) await page.keyboard.down(m);
  await page.keyboard.press(k);
  for (const m of [...mods].reverse()) await page.keyboard.up(m);
  await sleep(300);
};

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
    localStorage.setItem('liferos.theme', 'light');
    localStorage.setItem('liferos.workspace.page', 'pages');
    localStorage.setItem(`liferos.worlds.nav.v1.${me}`, JSON.stringify({ tab: 'worlds' }));
    localStorage.setItem('liferos.desktop.welcomed', '1');
  }, ME);
  await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await page.waitForSelector('.app-toolbar', { timeout: 240_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-wing', { detail: 'workspace' })));
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-workspace-page', { detail: 'pages' })));
  await page.waitForFunction(() => document.body.textContent.includes('Build a world'), { timeout: 60_000 });
  const worldId = await store(page, `const w = await s.createWorld({ name: 'The Known Coast', genre: 'fantasy' }); nav.openWorld(w.id); nav.openView('maps'); return w.id;`);
  await page.waitForFunction(() => document.body.textContent.includes('Bring in a map'), { timeout: 10_000 });

  // ---- A map on a blank sheet ----
  await clickText(page, 'button', 'New map');
  await page.waitForSelector('input[placeholder="The Known Coast"]', { timeout: 6000 });
  await page.type('input[placeholder="The Known Coast"]', 'Westreach');
  await clickText(page, '.segmented__item', 'A blank sheet');
  await clickText(page, 'button[type="submit"]', 'Make the map');
  await page.waitForSelector('.world-map__surface', { timeout: 20_000 });
  await page.waitForFunction(() => document.querySelector('.world-map__art image')?.getAttribute('href')?.startsWith('blob:'), { timeout: 15_000 });
  const mapId = await store(page, `return s.mapsOf(a)[0].id;`, worldId);
  await page.keyboard.press('0');
  await sleep(400);

  // ---- The assets: search, stamp one, scatter many ----
  await clickText(page, '.world-map__topright button', 'Assets');
  await page.waitForSelector('.world-decor', { timeout: 4000 });
  check((await page.$$('.world-decor__tile')).length >= 120, 'the asset panel shows every asset', String((await page.$$('.world-decor__tile')).length));
  await page.type('.world-decor__search input', 'castle');
  await sleep(250);
  check((await page.$$('.world-decor__tile')).length <= 3, 'search narrows them');
  await page.click('.world-decor__tile');
  let p = await screen(page, 1500, 900);
  await page.mouse.click(p.x, p.y);
  await sleep(500);
  let m = await theMap(page, mapId);
  check(m.decorations?.length === 1 && m.decorations[0].asset === 'castle' && Math.abs(m.decorations[0].x - 1500) < 4, 'a click stamps one castle where it was clicked', JSON.stringify(m.decorations));
  await page.evaluate(() => {
    const i = document.querySelector('.world-decor__search input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'pine');
    i.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await sleep(250);
  await clickText(page, '.world-decor__tile', 'Pine tree');
  await clickText(page, '.world-decor .segmented__item', 'Scatter');
  await sleep(200);
  const a1 = await screen(page, 1000, 1350);
  const a2 = await screen(page, 2300, 1500);
  await page.mouse.move(a1.x, a1.y);
  await page.mouse.down();
  for (let i = 1; i <= 30; i += 1) await page.mouse.move(a1.x + ((a2.x - a1.x) * i) / 30, a1.y + ((a2.y - a1.y) * i) / 30);
  await page.mouse.up();
  await sleep(500);
  m = await theMap(page, mapId);
  const pines = m.decorations.filter((d) => d.asset === 'pine');
  check(pines.length >= 5, 'dragging scatters pines', String(pines.length));
  check(new Set(pines.map((d) => Math.round(d.size))).size > 1, 'scattered ones vary in size');
  await shot(page, 'stamped');

  // ---- Choosing decorations ----
  await key(page, 'v');
  p = await screen(page, 1500, 900);
  await page.mouse.click(p.x, p.y);
  await sleep(400);
  check((await page.$eval('.world-map__inspector', (e) => e.textContent)).includes('Castle'), 'a click on a decoration chooses it');
  await setRange(page, '.world-map__inspector input[aria-label="Size"]', 300);
  await sleep(400);
  await clickText(page, '.world-map__inspector button', 'Flip');
  await sleep(400);
  m = await theMap(page, mapId);
  const castle = m.decorations.find((d) => d.asset === 'castle');
  check(castle.size === 300 && castle.flip === true, 'its size and flip are changed', JSON.stringify(castle));
  // A box with Shift.
  const b1 = await screen(page, 850, 1200);
  const b2 = await screen(page, 2450, 1700);
  await page.keyboard.down('Shift');
  await page.mouse.move(b1.x, b1.y);
  await page.mouse.down();
  await page.mouse.move(b2.x, b2.y, { steps: 10 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await sleep(400);
  const many = await page.$eval('.world-map__inspector strong', (e) => e.textContent);
  check(/\d+ decorations/.test(many) && Number.parseInt(many) === pines.length, 'Shift-drag chooses everything in the box', many);
  check((await page.$$('.world-map__deco-sel')).length === pines.length, 'each chosen one is outlined');
  await page.click('.world-map__inspector button[aria-label="Top edges"]');
  await sleep(400);
  m = await theMap(page, mapId);
  const tops = m.decorations.filter((d) => d.asset === 'pine').map((d) => Math.round(d.y - d.size / 2));
  check(new Set(tops).size === 1, 'Line up lines their top edges up', tops.join(','));
  await key(page, 'd', ['Control']);
  m = await theMap(page, mapId);
  check(m.decorations.filter((d) => d.asset === 'pine').length === pines.length * 2, 'Ctrl+D duplicates the chosen ones');
  await key(page, 'Delete');
  m = await theMap(page, mapId);
  check(m.decorations.filter((d) => d.asset === 'pine').length === pines.length, 'Delete takes the chosen ones off');
  await key(page, 'z', ['Control']);
  m = await theMap(page, mapId);
  check(m.decorations.filter((d) => d.asset === 'pine').length === pines.length * 2, 'undo brings them back');
  await key(page, 'z', ['Control']);
  p = await screen(page, 1500, 900);
  await page.mouse.click(p.x, p.y);
  await sleep(300);
  await key(page, 'c', ['Control']);
  await key(page, 'v', ['Control']);
  m = await theMap(page, mapId);
  check(m.decorations.filter((d) => d.asset === 'castle').length === 2, 'Ctrl+C and Ctrl+V copy a decoration');
  await key(page, 'Escape');

  // ---- A pin shown as an asset ----
  await store(page, `await s.changeMap(a, (x) => ({ ...x, pins: [...x.pins, { id: 'pin-port', layerId: x.layers[0].id, x: 2400, y: 1500, name: 'Saltmarch', size: 'l' }] }));`, mapId);
  await sleep(400);
  await page.click('.world-map__pin[data-id="pin-port"]');
  await sleep(300);
  await page.select('.world-map__inspector select[aria-label="What the pin shows"]', 'port');
  await sleep(500);
  check(!!(await page.$('.world-map__pin[data-id="pin-port"] .world-map__pin-face[data-asset] img')), 'a pin can be shown as an asset');
  await key(page, 'Escape');

  // ---- A label bent, then along a path ----
  await key(page, 't');
  p = await screen(page, 1500, 300);
  await page.mouse.click(p.x, p.y);
  await sleep(400);
  const labelId = await store(page, `return s.mapById(a).labels[0]?.id;`, mapId);
  await page.evaluate(() => {
    const i = document.querySelector('.world-map__inspector input[aria-label="Words"]') ?? document.querySelector('.world-map__inspector input');
    i.focus();
  });
  await page.keyboard.down('Control');
  await page.keyboard.press('a');
  await page.keyboard.up('Control');
  await page.keyboard.type('The Grey Mountains');
  await page.keyboard.press('Enter');
  await sleep(300);
  await setRange(page, '.world-map__inspector input[aria-label="Bend"]', 60);
  await sleep(500);
  m = await theMap(page, mapId);
  check(m.labels[0].curve === 60 && !!(await page.$('.world-map__art textPath')), 'a label bends into an arc, its words on a curve');
  await clickText(page, '.world-map__inspector button', 'Draw the path it follows');
  for (const [x, y] of [[900, 500], [1400, 380], [2000, 480]]) {
    const q = await screen(page, x, y);
    await page.mouse.click(q.x, q.y);
    await sleep(250);
  }
  await page.keyboard.press('Enter');
  await sleep(500);
  m = await theMap(page, mapId);
  check(m.labels[0].path?.length === 3 && m.labels[0].curve === undefined, 'a label follows a path drawn on the map', JSON.stringify(m.labels[0]));
  await key(page, 'Escape');

  // ---- The map maker's furniture ----
  await store(page, `await s.changeMap(a, (x) => ({ ...x, scale: { kmPerPx: 0.2, unit: 'km' } }));`, mapId);
  await clickText(page, '.world-map__topright button', 'Map maker');
  await page.waitForSelector('.world-carto', { timeout: 4000 });
  await page.select('.world-carto select[aria-label="The map’s style"]', 'parchment');
  await sleep(300);
  await page.select('.world-carto select[aria-label="The map’s frame"]', 'ornate');
  await sleep(300);
  for (const name of ['Title', 'Compass', 'Scale bar', 'Legend', 'Grid']) {
    await clickText(page, '.world-carto label', name);
    await sleep(350);
  }
  await clickText(page, '.world-carto .segmented__item', 'Hexes');
  await sleep(500);
  m = await theMap(page, mapId);
  check(m.carto?.style === 'parchment' && m.carto.frame === 'ornate' && m.carto.title && m.carto.compass && m.carto.scaleBar && m.carto.legend && m.carto.grid?.kind === 'hex', 'the map maker’s panel sets the style, frame, title, compass, scale bar, legend and a hex grid', JSON.stringify(m.carto));
  const art = await page.$eval('.world-map__art', (e) => e.innerHTML);
  check(art.includes('>Westreach<') && art.includes('>Legend<') && art.includes(' km<'), 'the stage draws the title, the legend and the scale bar');
  check(await page.$eval('.world-map__art image', (e) => e.style.filter.includes('sepia')), 'the picture wears the style');
  await page.mouse.click(5, 300);
  await sleep(300);
  await shot(page, 'map-maker');

  // ---- Saving at twice the size ----
  const saved = await store(page, `
    const x = await mod('/src/lib/worlds/mapExport.ts');
    const useWorld = await mod('/src/lib/worlds/useWorld.ts');
    const m = s.mapById(a);
    const ow = { world: s.worldById(m.worldId), byId: new Map(s.cardsOf(m.worldId).map((c) => [c.id, c])), mapsById: new Map(s.mapsOf(m.worldId).map((mm) => [mm.id, mm])) };
    const blob = await x.renderMapPicture(m, ow, 2);
    const bmp = await createImageBitmap(blob);
    const c = document.createElement('canvas'); c.width = 400; c.height = 267; c.getContext('2d').drawImage(bmp, 0, 0, 400, 267);
    return { w: bmp.width, h: bmp.height, kb: Math.round(blob.size / 1024), preview: c.toDataURL('image/png') };
  `, mapId);
  check(saved.w === 6000 && saved.h === 4000, 'a picture saved at twice the size is twice the size', JSON.stringify({ w: saved.w, h: saved.h }));
  fs.writeFileSync(path.join(shots, 'saved-2x-preview.png'), Buffer.from(saved.preview.split(',')[1], 'base64'));

  // ---- Agents ----
  const agent = await store(page, `
    const tools = await mod('/src/lib/connector/worlds.ts');
    const run = (tool, args) => tools.runWorldsTool(a.me, { [a.me]: { name: 'Sam Carter' } }, { id: 'j', tool, args, at: new Date().toISOString(), connection: {}, agent: { name: 'Cartographer' } });
    const list = (await run('worlds_list_assets', { search: 'ship' })).result;
    const scattered = (await run('worlds_add_decorations', { mapId: a.map, asset: 'Rocks', area: [[2000, 200], [2800, 200], [2800, 700], [2000, 700]], count: 8, size: 60 })).result;
    const one = (await run('worlds_add_decorations', { mapId: a.map, asset: 'galleon', x: 2600, y: 1800, size: 160, color: '#884422' })).result;
    await run('worlds_change_decorations', { mapId: a.map, decorationId: one.ids[0], rotation: 20, dx: -100 });
    const gone = (await run('worlds_remove_decorations', { mapId: a.map, asset: 'rocks' })).result;
    await run('worlds_shape_label', { mapId: a.map, labelId: a.label, straight: true, spacing: 0.5 });
    const carto = (await run('worlds_set_cartography', { mapId: a.map, style: 'night', frame: 'scifi', compass: { style: 'scifi', spot: 'top-left' }, legend: false })).result;
    const got = (await run('worlds_get_map', { mapId: a.map })).result;
    const ship = s.mapById(a.map).decorations.find((d) => d.id === one.ids[0]);
    const label = s.mapById(a.map).labels[0];
    let refused = ''; try { await run('worlds_add_decorations', { mapId: a.map, asset: 'spaceport-of-doom-xyz', x: 1, y: 1 }); } catch (e) { refused = e.message; }
    return { ships: list.assets.map((x) => x.id), scattered: scattered.added, gone: gone.removed, ship, label: { path: label.path, spacing: label.style.spacing }, carto: carto.carto, byAsset: got.decorationsByAsset, refused, by: s.mapById(a.map).by };
  `, { me: ME, map: mapId, label: labelId });
  check(agent.ships.includes('galleon') && agent.ships.includes('starship'), 'an agent finds assets by what they are', agent.ships.join(','));
  check(agent.scattered === 8 && agent.gone === 8, 'an agent scatters decorations over an area and takes them off by asset', JSON.stringify(agent));
  check(agent.ship?.rotation === 20 && agent.ship.x === 2500 && agent.ship.fill === '#884422', 'an agent changes a decoration');
  check(!agent.label.path && agent.label.spacing === 0.5, 'an agent straightens a label and spaces it out');
  check(agent.carto?.style === 'night' && agent.carto.frame === 'scifi' && agent.carto.compass?.asset === 'compass-scifi' && !agent.carto.legend, 'an agent sets the map maker’s furniture');
  check(agent.byAsset?.Galleon === 1 && /Cartographer/.test(agent.by ?? ''), 'worlds_get_map counts the decorations, and the change is marked as the agent’s');
  check(/isn’t one of LiferOS’s assets/.test(agent.refused) || /assets/.test(agent.refused), 'an asset that isn’t there is said in words', agent.refused);
  await sleep(600);
  await shot(page, 'after-agent');

  // ---- A painted map's ripple lines ----
  const ripples = await store(page, `
    const R = await mod('/src/lib/worlds/paintRender.ts');
    const P = await mod('/src/lib/worlds/paint.ts');
    const grid = P.blankGrid(200, 150);
    P.brush(grid, 200, 150, 100, 75, 40, 'land', { edge: 'ragged', seed: 2 });
    const scene = { grid, heights: P.blankHeights(200, 150), cols: 200, rows: 150, lines: [], seed: 2, around: 'sea', roughness: 'natural', relief: false, contours: false, peaks: false };
    const a = R.renderPainted(scene, 0.5).toDataURL('image/png');
    const b = R.renderPainted({ ...scene, ripples: true }, 0.5).toDataURL('image/png');
    return { a, b, differ: a !== b };
  `);
  fs.writeFileSync(path.join(shots, 'ripples.png'), Buffer.from(ripples.b.split(',')[1], 'base64'));
  check(ripples.differ, 'a painted map can have ripple lines along its coast');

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
