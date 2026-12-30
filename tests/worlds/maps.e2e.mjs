// Worlds' maps (Stage 2, 2026-11-24) in real Chrome, on a UI-only LiferOS this test starts itself on port 5178 (the
// installed app keeps 5175), with a profile on this computer only: a map made on a blank sheet from the Maps tab; a pin
// from the pin tool's "What's here?", another dropped from LiferOS's sidebar; two regions drawn with the region tool,
// the second from the first's corners so they share a border, a shared corner dragged moving both; a label lettered
// and restyled; layers hidden and shown; the measure tool with the scale set from it and travel times; undo; a map
// inside a map with the way back; pins gathering when zoomed out; the map in a card's text through "/"; a card's "On
// maps"; the map saved as a picture; agents' map tools; another tab following at once; dark and light. Any error the
// page throws fails the test. Run: npm run test:worlds:maps. Pictures in tests/.out/worlds/maps.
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
const shots = outDir('worlds', 'maps');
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
  userDataDir: (fs.rmSync(profileDir('worlds-maps'), { recursive: true, force: true }), profileDir('worlds-maps')),
  args: ['--no-first-run', '--no-default-browser-check'],
});

const errors = [];
const watch = (page) => {
  page.on('pageerror', (e) => {
    errors.push(String(e));
    console.log(`page error: ${String(e).slice(0, 400)}`);
  });
};
const shot = (page, name) => page.screenshot({ path: path.join(shots, `${name}.png`) });
const textOf = (page, selector) => page.$eval(selector, (e) => e.textContent ?? '').catch(() => '');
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
      const M = await mod('/src/lib/worlds/maps.ts');
      // eslint-disable-next-line no-new-func
      return new Function('s', 'nav', 'M', 'a', `return (async () => { ${source} })()`)(s, nav, M, a);
    },
    run,
    arg,
  );
}
/** Where a spot of the map's picture is on the page now (from the drawing's own transform). */
async function onPage(page, x, y) {
  return page.evaluate(
    (px, py) => {
      const g = document.querySelector('.world-frame .world-map:not(.world-map--block) .world-map__art > g');
      const m = /translate\(([-\d.e]+) ([-\d.e]+)\) scale\(([-\d.e]+)\)/.exec(g?.getAttribute('transform') ?? '');
      const r = document.querySelector('.world-frame .world-map:not(.world-map--block) .world-map__surface').getBoundingClientRect();
      if (!m) throw new Error('no map drawn');
      return { x: r.left + Number(m[1]) + px * Number(m[3]), y: r.top + Number(m[2]) + py * Number(m[3]) };
    },
    x,
    y,
  );
}
const clickAt = async (page, x, y) => {
  const p = await onPage(page, x, y);
  await page.mouse.click(p.x, p.y);
  await sleep(120);
};
const theMap = (page, name) => store(page, `return s.worldsState().items.find((m) => m.kind === 'map' && m.name === a);`, name);

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  watch(page);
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

  // ---- A world with a few cards ----
  await store(page, `const w = await s.createWorld({ name: 'The Shattered Coast', genre: 'fantasy' }); nav.openWorld(w.id);`);
  await page.waitForSelector('.world-firststeps', { timeout: 15_000 });
  check((await textOf(page, '.world-firststeps')).includes('Bring in a map'), 'a new world’s first steps offer bringing in a map');
  await store(
    page,
    `const w = s.worldsState().worlds[0];
     await s.saveCard({ worldId: w.id, name: 'Mira Vell', typeId: 't-character', aliases: ['Mira'], html: '<p>A smuggler.</p>', values: {} });
     await s.saveCard({ worldId: w.id, name: 'Saltmarch', typeId: 't-settlement', aliases: [], html: '<p>A stilt city.</p>', values: {} });
     await s.saveCard({ worldId: w.id, name: 'Harrow’s Light', typeId: 't-place', aliases: [], html: '<p>A lighthouse.</p>', values: {} });`,
  );
  await page.waitForSelector('.world-frame', { timeout: 15_000 });

  // ---- A map on a blank sheet, from the Maps tab ----
  await clickText(page, '.crm-tabs__tab', 'Maps');
  await page.waitForFunction(() => document.body.textContent.includes('Bring in a map'), { timeout: 5000 });
  await shot(page, 'maps-empty-dark');
  await clickText(page, 'button', 'New map');
  await page.waitForSelector('input[placeholder="The Known Coast"]', { timeout: 10_000 });
  await page.type('input[placeholder="The Known Coast"]', 'The Known Coast');
  await clickText(page, '.segmented__item', 'A blank sheet');
  await clickText(page, 'button[type="submit"]', 'Make the map');
  await page.waitForSelector('.world-map__surface', { timeout: 20_000 });
  await page.waitForFunction(() => document.querySelector('.world-map__art image')?.getAttribute('href')?.startsWith('blob:'), { timeout: 15_000 });
  check(true, 'New map makes the map and opens it, its picture drawn');
  const coast = await theMap(page, 'The Known Coast');
  check(coast?.picture?.width === 3000 && coast?.picture?.height === 2000 && coast.thumb?.startsWith('data:image/'), 'a blank sheet is a 3000 × 2000 picture kept with the world, with a small copy for lists', JSON.stringify(coast?.picture));
  check((await page.$$('.world-map__tool')).length >= 6, 'the tools float in a bar at the bottom');
  await sleep(300);
  await shot(page, 'map-new-dark');

  // ---- A pin from "What's here?" ----
  await page.click('.world-map__surface');
  await page.keyboard.press('p');
  await clickAt(page, 900, 700);
  await page.waitForSelector('.world-map__ask', { timeout: 5000 });
  await page.type('.world-map__ask input', 'Saltm');
  await clickText(page, '.world-map__ask .menu-item', 'Saltmarch');
  await page.waitForFunction(() => [...document.querySelectorAll('.world-map__pin')].some((p) => p.textContent.includes('Saltmarch')), { timeout: 5000 });
  check(true, 'the pin tool asks what’s here and pins the card');
  check((await textOf(page, '.world-map__inspector')).includes('Saltmarch'), 'the new pin is chosen, its card in the panel');
  await sleep(300);
  await page.waitForSelector('.world-side', { timeout: 3000 }).catch(() => undefined);

  // ---- A card dropped from LiferOS's sidebar ----
  const miraId = await store(page, `return s.worldsState().items.find((c) => c.name === 'Mira Vell').id;`);
  const drop = await onPage(page, 1400, 900);
  await page.evaluate(
    (id, x, y) => {
      const dt = new DataTransfer();
      dt.setData('application/x-liferos-world-card', id);
      const el = document.querySelector('.world-frame .world-map__surface');
      el.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, clientX: x, clientY: y, bubbles: true, cancelable: true }));
      el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, clientX: x, clientY: y, bubbles: true, cancelable: true }));
    },
    miraId,
    drop.x,
    drop.y,
  );
  await page.waitForFunction(() => [...document.querySelectorAll('.world-map__pin')].some((p) => p.textContent.includes('Mira Vell')), { timeout: 5000 });
  check(true, 'a card dragged from the sidebar onto the map becomes its pin');
  check((await textOf(page, '.app-sidebar')).includes('The Known Coast'), 'the world’s maps are in LiferOS’s sidebar too');

  // ---- Two regions sharing a border ----
  await page.keyboard.press('Escape');
  await page.keyboard.press('r');
  for (const [x, y] of [[300, 300], [1200, 300], [1200, 1300], [300, 1300]]) await clickAt(page, x, y);
  await clickAt(page, 300, 300);
  await page.waitForFunction(() => document.querySelectorAll('.world-map__region').length === 1, { timeout: 5000 });
  check(true, 'the region tool draws a region; clicking the first corner closes it');
  await page.keyboard.press('Escape');
  // From the first's right-hand corners: they're shared.
  await clickAt(page, 1200, 300);
  await clickAt(page, 2100, 300);
  await clickAt(page, 2100, 1300);
  await clickAt(page, 1200, 1300);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('.world-map__region').length === 2, { timeout: 5000 });
  let m = await theMap(page, 'The Known Coast');
  const [west, east] = m.regions;
  const sharedIds = west.points.filter((id) => east.points.includes(id));
  check(sharedIds.length === 2 && m.points.length === 6, 'a region drawn from another’s corners shares that border', `${sharedIds.length} shared, ${m.points.length} corners`);
  await shot(page, 'map-regions-dark');

  // Choosing a region shows its corners; dragging a shared one moves both borders.
  await page.keyboard.press('v');
  await clickAt(page, 700, 800);
  await page.waitForSelector('.world-map__corner', { timeout: 5000 });
  check((await page.$$('.world-map__corner--shared')).length === 2, 'the chosen region’s shared corners look different', String((await page.$$('.world-map__corner--shared')).length));
  const ne = m.points.find((p) => p.id === sharedIds[0]);
  const from = await onPage(page, ne.x, ne.y);
  const to = await onPage(page, ne.x + 150, ne.y - 100);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
  await sleep(300);
  m = await theMap(page, 'The Known Coast');
  const moved = m.points.find((p) => p.id === sharedIds[0]);
  check(Math.abs(moved.x - (ne.x + 150)) < 4 && m.regions[0].points.includes(moved.id) && m.regions[1].points.includes(moved.id), 'dragging a shared corner moves both regions’ border', `${Math.round(moved.x)},${Math.round(moved.y)}`);

  // Undo puts it back.
  await page.keyboard.down('Control');
  await page.keyboard.press('z');
  await page.keyboard.up('Control');
  await sleep(300);
  m = await theMap(page, 'The Known Coast');
  check(Math.abs(m.points.find((p) => p.id === sharedIds[0]).x - ne.x) < 1, 'Ctrl+Z undoes it');

  // A name on the region, from its panel.
  await page.keyboard.press('Escape');
  await clickAt(page, 700, 800);
  await page.waitForSelector('.world-map__inspector input[aria-label="Its name on the map"]', { timeout: 5000 });
  await page.click('.world-map__inspector input[aria-label="Its name on the map"]');
  await page.type('.world-map__inspector input[aria-label="Its name on the map"]', 'The Drowned Reach');
  await page.keyboard.press('Enter');
  await sleep(300);
  m = await theMap(page, 'The Known Coast');
  check(m.regions[0].label?.text === 'The Drowned Reach', 'a region gets its name on the map');
  await clickText(page, '.world-map__inspector .segmented__item', 'Lines');
  await sleep(300);
  m = await theMap(page, 'The Known Coast');
  check(m.regions[0].pattern === 'lines', 'its fill can be a pattern');

  // ---- A label ----
  await page.keyboard.press('Escape');
  await page.keyboard.press('t');
  await clickAt(page, 1600, 1700);
  await page.waitForSelector('.world-map__inspector input[aria-label="Words"]', { timeout: 5000 });
  await page.$eval('.world-map__inspector input[aria-label="Words"]', (e) => e.select());
  await page.keyboard.type('The Grey Sea');
  await page.keyboard.press('Enter');
  await sleep(300);
  // Letters spaced out (the Spacing slider, saved when it's let go).
  await page.evaluate(() => {
    const r = document.querySelector('.world-map__inspector input[aria-label="Spacing"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(r, '30');
    r.dispatchEvent(new Event('input', { bubbles: true }));
    r.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
  });
  await sleep(400);
  m = await theMap(page, 'The Known Coast');
  check(m.labels[0]?.text === 'The Grey Sea' && m.labels[0]?.style.spacing === 0.3, 'the label tool letters the map, restyled from its panel', JSON.stringify(m.labels[0]?.style));
  check(await page.$$eval('.world-map__label', (els) => els.some((e) => e.textContent === 'The Grey Sea')), 'the label is drawn on the map');
  await shot(page, 'map-label-dark');

  // ---- Layers ----
  await page.keyboard.press('Escape');
  await clickText(page, '.world-map__topright button', 'Layers');
  await page.waitForSelector('.world-map__layers', { timeout: 5000 });
  await clickText(page, '.world-map__layers .menu-item', 'New layer');
  await sleep(300);
  await page.keyboard.type(' Roads');
  await page.keyboard.press('Enter');
  await sleep(300);
  m = await theMap(page, 'The Known Coast');
  check(m.layers.length === 2, 'a new layer', m.layers.map((l) => l.name).join(', '));
  await page.click('.world-map__layers button[aria-label="Hide Map"]');
  await sleep(300);
  check((await page.$$('.world-map__pin')).length === 0 && (await page.$$('.world-map__region')).length === 0, 'hiding a layer hides what’s on it');
  await page.click('.world-map__layers button[aria-label="Show Map"]');
  await sleep(300);
  check((await page.$$('.world-map__pin')).length === 2, 'showing it brings it back');
  await shot(page, 'map-layers-dark');
  await page.mouse.click(700, 120);
  await sleep(200);

  // ---- Measuring, the scale, travel times ----
  await page.click('.world-map__surface');
  await page.keyboard.press('Escape');
  await page.keyboard.press('m');
  await clickAt(page, 300, 1500);
  await clickAt(page, 1300, 1500);
  await page.keyboard.press('Enter');
  await page.waitForSelector('.world-map__measure', { timeout: 5000 });
  check((await textOf(page, '.world-map__measure')).includes('px on the picture'), 'without a scale, lengths are the picture’s pixels', await textOf(page, '.world-map__measure'));
  await page.type('.world-map__measure input[aria-label="How long it really is"]', '100');
  await clickText(page, '.world-map__measure button', 'Set');
  await page.waitForFunction(() => document.querySelector('.world-map__measure')?.textContent?.includes('On foot'), { timeout: 5000 });
  const measured = await textOf(page, '.world-map__measure');
  check(/100 km/.test(measured) && /about 3\.5 days/.test(measured), 'setting the scale from the line gives real lengths and travel times', measured);
  await shot(page, 'map-measure-dark');
  await page.keyboard.press('Escape');

  // ---- A map inside a map ----
  const cityId = await store(
    page,
    `const w = s.worldsState().worlds[0];
     const c = document.createElement('canvas'); c.width = 1200; c.height = 900;
     const g = c.getContext('2d'); g.fillStyle = '#c9b98f'; g.fillRect(0, 0, 1200, 900); g.fillStyle = '#6b8fa3'; g.fillRect(0, 600, 1200, 300);
     const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
     const fileId = await s.putWorldFile(w.id, blob);
     const map = M.newMap({ id: M.mapId('map'), worldId: w.id, name: 'Saltmarch Harbour', picture: { fileId, width: 1200, height: 900, type: 'image/png' }, by: a, at: new Date().toISOString() });
     await s.saveMap(map);
     return map.id;`,
    ME,
  );
  m = await theMap(page, 'The Known Coast');
  const saltPin = m.pins.find((p) => p.cardId);
  await page.keyboard.press('v');
  await page.mouse.click(...Object.values(await onPage(page, saltPin.x, saltPin.y - 8)));
  await page.waitForSelector('.world-map__inspector select[aria-label="The map it leads into"]', { timeout: 5000 });
  await page.select('.world-map__inspector select[aria-label="The map it leads into"]', cityId);
  await sleep(400);
  const pinAt = await onPage(page, saltPin.x, saltPin.y - 8);
  // A double-click as a person makes one: two presses close together (the map counts them itself), well after the click before.
  await sleep(500);
  await page.mouse.click(pinAt.x, pinAt.y);
  await page.mouse.click(pinAt.x, pinAt.y);
  await page.waitForFunction(() => document.querySelector('.world-map__crumbs-here')?.textContent === 'Saltmarch Harbour', { timeout: 5000 });
  check((await textOf(page, '.world-map__crumbs')).includes('The Known Coast'), 'double-clicking a pin that leads into a map goes in, with the way back at the top', await textOf(page, '.world-map__crumbs'));
  await shot(page, 'map-inside-dark');
  await clickText(page, '.world-map__crumbs button', 'The Known Coast');
  await page.waitForFunction(() => document.querySelector('.world-map__crumbs-here')?.textContent === 'The Known Coast', { timeout: 5000 });
  check(true, 'the way back goes up again');

  // ---- Pins gather when zoomed out ----
  await store(
    page,
    `const w = s.worldsState().worlds[0];
     const map = s.worldsState().items.find((x) => x.kind === 'map' && x.name === 'The Known Coast');
     await s.changeMap(map.id, (m) => ({ ...m, pins: [...m.pins, ...['Gull Rock', 'Tern Rock', 'Skua Rock'].map((name, i) => ({ id: 'pin-rock-' + i, layerId: m.layers[0].id, x: 2600 + i * 30, y: 1700 + i * 20, name, size: 'm' }))] }));`,
  );
  await sleep(300);
  await page.click('.world-map__surface');
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('-');
  await sleep(300);
  check((await page.$$('.world-map__cluster')).length >= 1, 'pins close together gather into one marker when zoomed out', String((await page.$$('.world-map__cluster')).length));
  await shot(page, 'map-cluster-dark');
  await page.keyboard.press('0');

  // ---- The map in a card's text, and a card's "On maps" ----
  await store(page, `nav.openCardPage(a);`, miraId);
  await page.waitForFunction(() => document.querySelector('.world-cardpage__name')?.value === 'Mira Vell', { timeout: 10_000 });
  check((await textOf(page, '.world-cardpage')).includes('On maps'), 'a card on a map says so on its page');
  await page.click('.world-editor .ProseMirror');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/map');
  await sleep(500);
  await page.keyboard.press('Enter');
  await page.waitForSelector('.world-picker', { timeout: 5000 });
  await clickText(page, '.world-picker .menu-item', 'The Known Coast');
  await page.waitForSelector('.world-editor .world-map--block', { timeout: 5000 });
  check(true, '“/” → Map puts one of the world’s maps in the text');
  await sleep(1200);
  const html = await store(page, `return s.worldsState().items.find((c) => c.id === a).html;`, miraId);
  check(/data-world-map="map-/.test(html), 'the card’s text keeps the map as a block', html.slice(0, 200));
  check((await page.$$('.world-editor .world-map--block .world-map__pin')).length >= 1, 'the map in the text shows its pins');
  await page.hover('.world-editor .world-map--block');
  await shot(page, 'card-mapblock-dark');
  await clickText(page, '.world-cardpage .crm-chip', 'The Known Coast');
  await page.waitForSelector('.world-frame .world-map:not(.world-map--block) .world-map__inspector', { timeout: 5000 });
  check((await textOf(page, '.world-map__inspector')).includes('Mira Vell'), 'a card’s “On maps” opens the map with its pin chosen');

  // ---- Saved as a picture ----
  const png = await page.evaluate(async () => {
    const mod = (name) => import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(name)) ?? name);
    const s = await mod('/src/lib/worlds/store.ts');
    const ex = await mod('/src/lib/worlds/mapExport.ts');
    const useWorld = await mod('/src/lib/worlds/useWorld.ts');
    void useWorld;
    const st = s.worldsState();
    const map = st.items.find((x) => x.kind === 'map' && x.name === 'The Known Coast');
    const cards = st.items.filter((x) => x.kind === 'card');
    const ow = { world: st.worlds[0], byId: new Map(cards.map((c) => [c.id, c])), mapsById: new Map(st.items.filter((x) => x.kind === 'map').map((x) => [x.id, x])) };
    const blob = await ex.renderMapPicture(map, ow);
    const bmp = await createImageBitmap(blob);
    return { type: blob.type, size: blob.size, w: bmp.width, h: bmp.height };
  });
  check(png.type === 'image/png' && png.w === 3000 && png.h === 2000 && png.size > 20_000, 'Save as a picture makes a PNG the size of the map’s picture', JSON.stringify(png));

  // ---- Agents' map tools, run as the AI connection runs them ----
  const agent = await page.evaluate(async (me) => {
    const mod = (name) => import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(name)) ?? name);
    const tools = await mod('/src/lib/connector/worlds.ts');
    const s = await mod('/src/lib/worlds/store.ts');
    const job = (tool, args) => ({ id: 'j', tool, args, agent: { name: 'Writer' }, at: new Date().toISOString(), connection: {} });
    const run = (tool, args) => tools.runWorldsTool(me, { [me]: { name: 'Sam Carter' } }, job(tool, args));
    const out = {};
    const w = s.worldsState().worlds[0].id;
    const maps = (await run('worlds_list_maps', { worldId: w })).result;
    out.maps = maps.map((x) => `${x.name}:${x.pins}`);
    const coast = maps.find((x) => x.name === 'The Known Coast');
    const got = (await run('worlds_get_map', { mapId: coast.id })).result;
    out.hasPicture = JSON.stringify(got).includes('blob:') || JSON.stringify(got).includes('data:image');
    out.pins = got.pins.map((p) => p.name);
    out.shares = got.regions[0]?.sharesBordersWith;
    out.scale = got.scale?.across;
    const pin = (await run('worlds_add_pin', { mapId: coast.id, card: 'Harrow’s Light', near: 'Saltmarch' })).result;
    out.pin = pin.name;
    out.pinBy = s.worldsState().items.find((x) => x.id === coast.id).by;
    const east = got.regions[1];
    const corners = [east.corners[1], [east.corners[1][0] + 400, east.corners[1][1]], [east.corners[2][0] + 400, east.corners[2][1]], east.corners[2]];
    out.region = (await run('worlds_add_region', { mapId: coast.id, corners, name: 'The Salt Flats' })).result;
    out.label = (await run('worlds_add_label', { mapId: coast.id, text: 'Here be eels', x: 500, y: 1800 })).result.text;
    out.measure = (await run('worlds_measure', { mapId: coast.id, from: 'Saltmarch', to: 'Mira Vell' })).result;
    await run('worlds_update_map', { mapId: coast.id, kmAcross: 600 });
    out.across = (await run('worlds_get_map', { mapId: coast.id })).result.scale.across;
    await run('worlds_change_map_item', { mapId: coast.id, itemId: pin.id, name: 'ignored for a card pin', layer: 'Roads' });
    const afterChange = s.worldsState().items.find((x) => x.id === coast.id);
    out.movedLayer = afterChange.pins.find((p) => p.id === pin.id).layerId !== afterChange.layers[0].id;
    await run('worlds_remove_map_item', { mapId: coast.id, itemId: pin.id });
    out.removed = !s.worldsState().items.find((x) => x.id === coast.id).pins.some((p) => p.id === pin.id);
    const mira = s.worldsState().items.find((x) => x.name === 'Mira Vell');
    const miraText = (await run('worlds_get_card', { cardId: mira.id })).result.text;
    out.blockText = miraText;
    await run('worlds_update_card', { cardId: mira.id, text: miraText.replace('A smuggler.', 'A smuggler, and a good one.') });
    out.blockKept = /data-world-map="map-/.test(s.worldsState().items.find((x) => x.id === mira.id).html);
    try {
      await run('worlds_add_pin', { mapId: coast.id, card: 'Nobody', x: 10, y: 10 });
    } catch (e) {
      out.refused = String(e.message);
    }
    try {
      await run('worlds_add_pin', { mapId: coast.id, name: 'Far away', x: 99999, y: 10 });
    } catch (e) {
      out.offMap = String(e.message);
    }
    return out;
  }, ME);
  check(agent.maps.includes('The Known Coast:5') && agent.maps.some((x) => x.startsWith('Saltmarch Harbour')), 'agents list a world’s maps', agent.maps.join(', '));
  check(!agent.hasPicture, 'agents never get the map’s picture');
  check(agent.pins.includes('Saltmarch') && agent.pins.includes('Mira Vell'), 'agents read the pins by their cards’ names', agent.pins.join(', '));
  check(agent.shares?.length === 1, 'agents see which regions share a border', JSON.stringify(agent.shares));
  check(/100|km/.test(agent.scale ?? ''), 'agents read the scale in words', agent.scale);
  check(agent.pin === 'Harrow’s Light' && agent.pinBy === 'Writer (for Sam)', 'an agent pins a card near another, marked as its change', `${agent.pin} / ${agent.pinBy}`);
  check(agent.region?.sharedCorners === 2, 'an agent’s region snaps to its neighbour’s corners and shares the border', JSON.stringify(agent.region));
  check(agent.label === 'Here be eels', 'an agent letters the map');
  check(agent.measure?.km > 0 && agent.measure?.travel?.some((t) => t.way === 'On horseback'), 'agents measure journeys with the world’s travel speeds', JSON.stringify(agent.measure));
  check(/600 km/.test(agent.across ?? ''), 'an agent sets the scale from how far it is across', agent.across);
  check(agent.movedLayer && agent.removed, 'agents change and remove what’s on a map');
  check(/!\[map\]\(worldmap:map-/.test(agent.blockText ?? '') && agent.blockKept, 'a map in a card’s text reaches agents as a block they keep when they rewrite the text', agent.blockText);
  check(/no card called/.test(agent.refused ?? '') && /off the map/.test(agent.offMap ?? ''), 'agents are told in words what isn’t possible', `${agent.refused} | ${agent.offMap}`);

  // ---- Another tab follows at once ----
  const other = await browser.newPage();
  watch(other);
  await other.evaluateOnNewDocument(() => sessionStorage.setItem('liferos.stayLocal', 'yes'));
  await other.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  await page.emulateFocusedPage(true);
  await other.emulateFocusedPage(true);
  await other.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await other.waitForSelector('.world-frame .world-map__surface', { timeout: 120_000 });
  await store(page, `const map = s.worldsState().items.find((x) => x.kind === 'map' && x.name === 'The Known Coast'); await s.changeMap(map.id, (m) => ({ ...m, pins: [...m.pins, { id: 'pin-tab', layerId: m.layers[0].id, x: 1500, y: 600, name: 'The Toll House', size: 'l' }] }));`);
  await other.waitForFunction(() => [...document.querySelectorAll('.world-map__pin')].some((p) => p.textContent.includes('The Toll House')), { timeout: 10_000 }).then(
    () => check(true, 'a pin put on the map in one tab shows in the other at once'),
    () => check(false, 'a pin put on the map in one tab shows in the other at once'),
  );
  await other.close();

  // ---- Focus, and the light look ----
  await page.click('.world-map__surface');
  await page.keyboard.press('f');
  await sleep(300);
  check(await page.$eval('.world-frame', (e) => e.hasAttribute('data-map-focus')), 'F gives the map the whole window');
  await shot(page, 'map-focus-dark');
  await page.keyboard.press('f');
  await page.evaluate(() => {
    localStorage.setItem('liferos.theme', 'light');
    document.documentElement.classList.remove('dark');
  });
  await sleep(500);
  await shot(page, 'map-light');
  await store(page, `nav.openView('maps');`);
  await sleep(600);
  await shot(page, 'maps-gallery-light');
  check((await page.$$('.world-mapcard')).length >= 2, 'the Maps tab shows every map with its picture');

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
