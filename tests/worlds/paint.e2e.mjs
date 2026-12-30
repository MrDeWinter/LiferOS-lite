// Painting maps, round two (Stage 9, 2026-11-25) in real Chrome, on a UI-only LiferOS this test starts itself on port
// 5178 (the installed app keeps 5175): a new painted map with lava around it; the brush with a ragged edge and its
// size; a bucket fill, a lasso and a polygon; Pick; heights raised with relief and contours; a river drawn, then
// shaped (a point dragged, one added, its colour), split and partly erased; the wheel and Fit; undo and redo; saving
// and opening it again (heights and settings kept); every surrounding drawn; a Stage 8 painting opened and saved in
// the new form; and every agent tool for painting. Any error the page throws fails the test.
// Run: npm run test:worlds:paint. Pictures in tests/.out/worlds/paint.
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
const shots = outDir('worlds', 'paint');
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
  userDataDir: (fs.rmSync(profileDir('worlds-paint'), { recursive: true, force: true }), profileDir('worlds-paint')),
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
const W = 1600;
const H = 1200;
/** A point of the painting on the screen, with the map fitted (F). */
async function screen(page, px, py) {
  return page.evaluate(
    (x, y, w, h) => {
      const r = document.querySelector('.world-paint__canvas').getBoundingClientRect();
      const k = Math.min((r.width - 32) / w, (r.height - 32) / h);
      return { x: r.left + (r.width - w * k) / 2 + x * k, y: r.top + (r.height - h * k) / 2 + y * k };
    },
    px,
    py,
    W,
    H,
  );
}
async function drag(page, points, steps = 6) {
  const first = await screen(page, ...points[0]);
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  for (let i = 1; i < points.length; i += 1) {
    const a = await screen(page, ...points[i - 1]);
    const b = await screen(page, ...points[i]);
    for (let s = 1; s <= steps; s += 1) await page.mouse.move(a.x + ((b.x - a.x) * s) / steps, a.y + ((b.y - a.y) * s) / steps);
  }
  await page.mouse.up();
  await sleep(200);
}
const tool = async (page, label) => {
  await clickText(page, '.world-paint__tool', label);
  await sleep(100);
};
const swatch = async (page, label) => {
  await clickText(page, '.world-paint__swatch', label);
  await sleep(100);
};
/** The stage's own state, read from the cells the page holds. */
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
  const worldId = await store(page, `const w = await s.createWorld({ name: 'Embers', genre: 'fantasy' }); nav.openWorld(w.id); nav.openView('maps'); return w.id;`);
  await page.waitForFunction(() => document.body.textContent.includes('Bring in a map'), { timeout: 10_000 });

  // ---- A new painted map, lava around it ----
  await clickText(page, 'button', 'New map');
  await page.waitForSelector('input[placeholder="The Known Coast"]', { timeout: 4000 });
  await page.type('input[placeholder="The Known Coast"]', 'The Cinder Isles');
  await clickText(page, '.crm-dialog button', 'Paint it yourself');
  await page.select('.crm-dialog select[aria-label="How big the map is"]', 'island');
  await clickText(page, '.crm-dialog [aria-label="Start with"] button', 'Just the surroundings');
  await page.select('.crm-dialog select[aria-label="What surrounds the land"]', 'lava');
  await clickText(page, '.crm-dialog button[type="submit"]', 'Make the map');
  await page.waitForSelector('.world-paint__canvas', { timeout: 20_000 });
  await sleep(800);
  check((await foot(page)).includes('around it: lava'), 'a new painted map starts with what was chosen around it', await foot(page));
  check((await page.$$('.world-paint__swatch')).length >= 27, 'the palette has every terrain, in groups');

  // ---- The brush: size and a ragged edge ----
  await page.evaluate(() => {
    const r = document.querySelector('input[aria-label="Brush size"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(r, '30');
    r.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await sleep(100);
  check((await page.$eval('.world-paint__row output', (e) => e.textContent)) === '30', 'the size slider sets the brush');
  await page.keyboard.press(']');
  await sleep(80);
  check((await page.$eval('.world-paint__row output', (e) => e.textContent)) === '32', '] makes it bigger');
  const c1 = await screen(page, 800, 600);
  await page.mouse.move(c1.x, c1.y);
  await sleep(150);
  check(!!(await page.$('.world-paint__cursor[data-ragged]')), 'the cursor shows the brush, dashed for a ragged edge');
  for (const y of [420, 560, 700, 780]) await drag(page, [[420, y], [1180, y]]);
  await sleep(300);
  const after1 = await landPercent(page);
  check(after1 > 15, 'the brush raises land', String(after1));

  // ---- Bucket, lasso, polygon, pick ----
  await swatch(page, 'Desert');
  await tool(page, 'Fill');
  const f = await screen(page, 800, 600);
  await page.mouse.click(f.x, f.y);
  await sleep(300);
  const terrainAt = (x, y) => page.evaluate(async (px, py) => {
    // Read the cell through the stage's canvas colour is fragile; ask the painting after a save instead.
    return [px, py];
  }, x, y);
  void terrainAt;
  await tool(page, 'Pick');
  await page.mouse.click(f.x, f.y);
  await sleep(150);
  check(await page.$eval('.world-paint__tool[data-on]', (e) => e.textContent.includes('Brush')), 'Pick goes back to the brush');
  check(await page.$eval('.world-paint__swatch[data-on]', (e) => e.textContent.includes('Desert')), 'with the terrain under the pointer: the bucket filled the island with desert');
  await swatch(page, 'Pine forest');
  await tool(page, 'Lasso');
  await drag(page, [[500, 450], [700, 430], [720, 560], [520, 600], [500, 450]], 4);
  await swatch(page, 'Lake');
  await tool(page, 'Polygon');
  for (const [x, y] of [[900, 500], [1050, 520], [1000, 640], [880, 620]]) {
    const p = await screen(page, x, y);
    await page.mouse.click(p.x, p.y);
    await sleep(80);
  }
  await page.keyboard.press('Enter');
  await sleep(300);

  // ---- Heights ----
  await tool(page, 'Heights');
  await clickText(page, '[aria-label="What the brush does to the heights"] button', 'Raise');
  for (let i = 0; i < 6; i += 1) await drag(page, [[700, 700], [1000, 720]], 6);
  await clickText(page, '.world-paint__side label', 'Contour lines');
  await clickText(page, '.world-paint__side label', 'Mountains where the land is high');
  await sleep(1200);
  await shot(page, 'painting-lava');

  // ---- A river, shaped ----
  await tool(page, 'Line');
  await page.select('select[aria-label="Kind of line"]', 'river');
  await drag(page, [[600, 520], [700, 600], [820, 640], [1000, 760]], 5);
  check((await foot(page)).includes('1 line'), 'a river is drawn', await foot(page));
  check(!!(await page.$('input[aria-label="The line’s colour"]')), 'and selected, with its style to change');
  await tool(page, 'Shape');
  const sel = await store(page, `return null;`);
  void sel;
  const p0 = await screen(page, 700, 600);
  // Select the line by clicking it, then drag its second point.
  await page.mouse.click(p0.x, p0.y);
  await sleep(200);
  await page.mouse.move(p0.x, p0.y);
  await page.mouse.down();
  await page.mouse.move(p0.x + 30, p0.y - 30, { steps: 6 });
  await page.mouse.up();
  await sleep(200);
  const mid = await screen(page, 910, 700);
  await page.mouse.click(mid.x, mid.y, { clickCount: 2 });
  await sleep(300);
  await page.evaluate(() => {
    const c = document.querySelector('input[aria-label="The line’s colour"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(c, '#ff00aa');
    c.dispatchEvent(new Event('input', { bubbles: true }));
    c.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await sleep(200);
  await clickText(page, '.world-paint__side button', 'Split here');
  await sleep(200);
  check((await foot(page)).includes('2 lines'), 'a line splits in two at its selected point', await foot(page));
  await tool(page, 'Erase lines');
  await drag(page, [[1000, 760], [990, 750]], 2);
  check((await foot(page)).includes('1 line ·'), 'the eraser takes away what’s under it (here the whole short piece)', await foot(page));

  // ---- Zoom, Fit, undo, redo ----
  const z = await screen(page, 800, 600);
  await page.mouse.move(z.x, z.y);
  await page.mouse.wheel({ deltaY: -600 });
  await sleep(200);
  const zoomed = await page.$eval('.world-paint__zoom output', (e) => e.textContent);
  check(Number.parseInt(zoomed) > 150, 'the wheel zooms in', zoomed);
  await shot(page, 'zoomed');
  await page.keyboard.press('f');
  await sleep(150);
  check((await page.$eval('.world-paint__zoom output', (e) => e.textContent)) === '100%', 'F fits the map again');
  const before = await foot(page);
  await page.keyboard.down('Control');
  await page.keyboard.press('z');
  await page.keyboard.up('Control');
  await sleep(300);
  const undone = await foot(page);
  await page.keyboard.down('Control');
  await page.keyboard.press('y');
  await page.keyboard.up('Control');
  await sleep(300);
  check(undone !== before && (await foot(page)) === before, 'undo and redo', `${before} / ${undone}`);

  // ---- Saving, and opening it again ----
  await clickText(page, '.world-paint__foot button', 'Save the map');
  await page.waitForSelector('.world-map', { timeout: 40_000 });
  await sleep(600);
  const saved = await store(page, `
    const m = s.mapsOf(a).find((x) => x.name === 'The Cinder Isles');
    const save = await mod('/src/lib/worlds/paintSave.ts');
    const P = await mod('/src/lib/worlds/paint.ts');
    const scene = await save.sceneOf(m);
    const used = P.terrainsUsed(scene.grid).map((t) => t.id);
    let high = 0; for (const h of scene.heights) high = Math.max(high, h);
    return { painted: m.painted, used, high, lines: scene.lines.length, id: m.id };
  `, worldId);
  check(saved.painted.around === 'lava' && saved.painted.relief === true && saved.painted.contours === true && saved.painted.peaks === true, 'the map keeps its surroundings and shading', JSON.stringify(saved.painted));
  check(['desert', 'pine', 'lake'].every((t) => saved.used.includes(t)), 'the bucket’s desert, the lasso’s pines and the polygon’s lake are kept', saved.used.join(', '));
  check(saved.high > 120, 'the raised heights are kept with the cells', String(saved.high));
  check(saved.lines === 1 && saved.painted.lines.some((l) => l.color === '#ff00aa' && l.points.length > 5), 'its lines are kept, styled', JSON.stringify(saved.painted.lines.map((l) => [l.kind, l.color, l.points.length])));
  await shot(page, 'saved');
  await clickText(page, '.world-map__topright button', 'Paint');
  await page.waitForSelector('.world-paint__canvas', { timeout: 10_000 });
  await sleep(800);
  check((await foot(page)).includes('around it: lava') && (await landPercent(page)) > 10, 'it opens again as it was saved');
  await clickText(page, '.world-paint__foot button', 'Leave');
  await sleep(500);

  // ---- Every surrounding, drawn ----
  const looks = await store(page, `
    const save = await mod('/src/lib/worlds/paintSave.ts');
    const R = await mod('/src/lib/worlds/paintRender.ts');
    const P = await mod('/src/lib/worlds/paint.ts');
    const m = s.mapsOf(a).find((x) => x.name === 'The Cinder Isles');
    const scene = await save.sceneOf(m);
    const out = {};
    for (const around of P.AROUNDS) {
      const c = R.renderPainted({ ...scene, around: around.id, roughness: 'jagged' }, 0.5);
      out[around.id] = c.toDataURL('image/jpeg', 0.8);
    }
    return out;
  `, worldId);
  for (const [id, url] of Object.entries(looks)) fs.writeFileSync(path.join(shots, `around-${id}.jpg`), Buffer.from(url.split(',')[1], 'base64'));
  check(Object.keys(looks).length === 11 && new Set(Object.values(looks)).size === 11, 'every surrounding draws its own picture');

  // ---- A Stage 8 painting ----
  const old = await store(page, `
    const save = await mod('/src/lib/worlds/paintSave.ts');
    const R = await mod('/src/lib/worlds/paintRender.ts');
    const P = await mod('/src/lib/worlds/paint.ts');
    const M = await mod('/src/lib/worlds/maps.ts');
    // Its grid has no heights (the green channel empty), and rivers and roads apart.
    const grid = P.blankGrid(400, 300);
    P.brush(grid, 400, 300, 200, 150, 60, 'land', { edge: 'hard' });
    const c = document.createElement('canvas'); c.width = 400; c.height = 300;
    const x = c.getContext('2d'); const img = x.createImageData(400, 300);
    for (let i = 0; i < grid.length; i += 1) { img.data[i * 4] = grid[i]; img.data[i * 4 + 3] = 255; }
    x.putImageData(img, 0, 0);
    const png = await new Promise((r) => c.toBlob(r, 'image/png'));
    const gridFile = await s.putWorldFile(a, png);
    const pic = await R.canvasBlob(R.renderPainted({ grid, heights: P.blankHeights(400, 300), cols: 400, rows: 300, lines: [], seed: 4, around: 'sea', roughness: 'smooth', relief: true, contours: false, peaks: false }, 1));
    const fileId = await s.putWorldFile(a, pic);
    const map = await s.saveMap({ ...M.newMap({ id: M.mapId('map'), worldId: a, name: 'Old Coast', picture: { fileId, width: 1600, height: 1200, type: pic.type }, by: 'x', at: new Date().toISOString() }), painted: { gridFile, cols: 400, rows: 300, rivers: [{ points: [[100, 100], [300, 300]], width: 6 }], roads: [{ points: [[500, 500], [700, 700]], width: 3 }], seed: 4 } });
    const kept = s.mapById(map.id).painted;
    const scene = await save.sceneOf(s.mapById(map.id));
    await save.savePainting(s.mapById(map.id), scene);
    const after = s.mapById(map.id).painted;
    return { kinds: kept.lines.map((l) => l.kind), heights: scene.heights[0], around: after.around, lines: after.lines.length, id: map.id };
  `, worldId);
  check(old.kinds.join() === 'river,road' && old.heights === 40 && old.around === 'sea' && old.lines === 2, 'a Stage 8 painting opens with its rivers and roads as lines and flat heights, and saves in the new form', JSON.stringify(old));

  // ---- Agents ----
  const agent = await store(page, `
    const tools = await mod('/src/lib/connector/worlds.ts');
    const run = (tool, args) => tools.runWorldsTool(a.me, { [a.me]: { name: 'Sam Carter' } }, { id: 'j', tool, args, at: new Date().toISOString(), connection: {}, agent: { name: 'Cartographer' } });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const read1 = (await run('worlds_get_painting', { mapId: a.map })).result;
    const painted = (await run('worlds_paint_area', { mapId: a.map, terrain: 'Crystal', area: [[700, 500], [900, 500], [900, 700], [700, 700]] })).result;
    const set = (await run('worlds_set_surroundings', { mapId: a.map, around: 'Space', coastline: 'smooth' })).result;
    const added = (await run('worlds_add_line', { mapId: a.map, kind: 'Border', points: [[100, 100], [500, 400], [900, 300]], color: '#00ff00' })).result;
    const changed = (await run('worlds_change_line', { mapId: a.map, lineId: added.id ?? '', width: 9 })).result;
    let read2 = (await run('worlds_get_painting', { mapId: a.map })).result;
    const removed = (await run('worlds_remove_line', { mapId: a.map, lineId: added.id ?? '' })).result;
    const read3 = (await run('worlds_get_painting', { mapId: a.map })).result;
    let refused = '';
    try { await run('worlds_paint_area', { mapId: a.map, terrain: 'Plutonium', area: [[0, 0], [10, 0], [10, 10]] }); } catch (e) { refused = e.message; }
    const getMap = (await run('worlds_get_map', { mapId: a.map })).result;
    return { first: read1.around, crystal: read2.terrains.some((t) => t.terrain === 'Crystal'), painted, set, added: !!added.id, width: read2.lines.find((l) => l.id === added.id)?.width, borderGone: !read3.lines.some((l) => l.id === added.id), around: read3.around, refused, hint: getMap.painted };
  `, { me: ME, map: saved.id });
  check(agent.first === 'Lava' && agent.crystal, 'an agent reads a painting and paints an area with a terrain', JSON.stringify(agent));
  check(agent.around === 'Space' && agent.added && agent.width === 9 && agent.borderGone, 'an agent sets the surroundings, draws a line, changes it and takes it off');
  check(/isn’t a terrain/.test(agent.refused), 'an unknown terrain is refused in words', agent.refused);
  check(/worlds_get_painting/.test(agent.hint ?? ''), 'a painted map’s worlds_get_map points to the painting tools');
  await page.waitForFunction(() => !!document.querySelector('.world-map'), { timeout: 10_000 });
  await sleep(1500);
  await shot(page, 'after-agent');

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
