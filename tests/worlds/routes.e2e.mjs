// Routes on every map (Stage 14, 2026-11-26) in real Chrome, on a UI-only LiferOS this test starts itself on port 5178
// (the installed app keeps 5175): on a map made from a picture, in a historical world, Routes (L) draws a trade route
// from a pin, bending through a point, stopping at a pin and ending at another; the route's inspector (its name, kind,
// a smooth curve, its stops and length); a bend dragged, one added by double-clicking and one taken out; the world's
// own kind of route made and used; a contemporary world's kinds first; a saved picture with its routes; a journey along
// a railway at the railway's speed; Stage 13's hyperlanes still drawn; and every agent tool for routes. Any error the
// page throws fails the test. Run: npm run test:worlds:routes. Pictures in tests/.out/worlds/routes.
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
const shots = outDir('worlds', 'routes');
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
  userDataDir: (fs.rmSync(profileDir('worlds-routes'), { recursive: true, force: true }), profileDir('worlds-routes')),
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
/** A point of the map's picture on the screen, from the stage's own view (its picture's place in the SVG). */
async function onPage(page, x, y) {
  return page.evaluate(
    (px, py) => {
      const img = document.querySelector('.world-map__art image');
      const r = img.getBoundingClientRect();
      const w = Number(img.getAttribute('width'));
      const h = Number(img.getAttribute('height'));
      return { x: r.left + (px / w) * r.width, y: r.top + (py / h) * r.height };
    },
    x,
    y,
  );
}
async function clickPin(page, id, wait = 500) {
  const box = await page.evaluate((pid) => {
    const el = document.querySelector(`.world-map__pin[data-id="${pid}"] .world-map__pin-face`);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, id);
  if (!box) throw new Error(`No pin ${id} on screen`);
  await page.mouse.click(box.x, box.y);
  await sleep(wait);
}
async function clickAt(page, x, y, wait = 500) {
  const p = await onPage(page, x, y);
  await page.mouse.click(p.x, p.y);
  await sleep(wait);
}
const routesOf = (page, mapId) => store(page, `return s.mapById(a).lanes ?? [];`, mapId);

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

  // ---- A historical world's map from a picture, with four places ----
  const setup = await store(page, `
    const M = await mod('/src/lib/worlds/maps.ts');
    const images = await mod('/src/lib/images.ts');
    const w = await s.createWorld({ name: 'Ashfall', genre: 'historical' });
    const pic = await images.mapPicture(await images.blankSheet(3000, 2000), 4096, 60000);
    const fileId = await s.putWorldFile(w.id, pic.blob);
    const m = M.newMap({ id: M.mapId('map'), worldId: w.id, name: 'The Marches', picture: { fileId, width: pic.width, height: pic.height, type: pic.blob.type }, by: 'x', at: new Date().toISOString() });
    const L = m.layers[0].id;
    m.pins.push(
      { id: 'p-ald', layerId: L, x: 500, y: 500, name: 'Aldwick', size: 'm' },
      { id: 'p-bra', layerId: L, x: 1500, y: 700, name: 'Bramble', size: 'm' },
      { id: 'p-cor', layerId: L, x: 2400, y: 1300, name: 'Corran', size: 'm' },
      { id: 'p-dun', layerId: L, x: 900, y: 1500, name: 'Dunmere', size: 'm' },
    );
    m.scale = M.scaleFrom(1000, 100, 'km');
    await s.saveMap(m);
    nav.openWorld(w.id);
    nav.openMap(m.id);
    return { world: w.id, map: m.id };
  `);
  await page.waitForSelector('.world-map__pin', { timeout: 20_000 });
  await sleep(900);

  // ---- Routes (L): a trade route, bending, stopping, ending ----
  await page.keyboard.press('l');
  await sleep(200);
  check(!!(await page.$('.world-map__lanehint')), 'Routes (L) says how to draw one');
  const firstGroup = await page.$eval('select[aria-label="Kind of route to draw"] optgroup', (g) => g.label);
  check(firstGroup === 'Old roads and ways', 'a historical world’s kinds come first', firstGroup);
  await page.select('select[aria-label="Kind of route to draw"]', 'trade');
  await clickPin(page, 'p-ald');
  await clickAt(page, 1000, 350);
  await clickPin(page, 'p-bra');
  await clickPin(page, 'p-cor');
  await clickPin(page, 'p-cor');
  let routes = await routesOf(page, setup.map);
  const trade = routes[0];
  check(routes.length === 1 && trade.from === 'p-ald' && trade.to === 'p-cor' && trade.kind === 'trade', 'a route from a pin to a pin', JSON.stringify(routes));
  check(trade.via?.length === 2 && 'x' in trade.via[0] && trade.via[1].pin === 'p-bra', 'bending through a point and stopping at a pin on the way', JSON.stringify(trade.via));
  check(!!(await page.$('.world-map__inspector[aria-label="The route"]')), 'a finished route is chosen to name');
  await shot(page, 'drawn');

  // ---- The inspector ----
  await page.click('.world-map__inspector input[aria-label="Its name"]');
  await page.type('.world-map__inspector input[aria-label="Its name"]', 'The Amber Road');
  await page.keyboard.press('Enter');
  await sleep(300);
  const says = await page.$eval('.world-map__inspector', (e) => e.textContent);
  check(/Aldwick → Bramble → Corran/.test(says) && / km/.test(says), 'its stops in order and its length', says);
  await clickText(page, '.world-map__inspector label', 'A smooth curve');
  await sleep(300);
  routes = await routesOf(page, setup.map);
  check(routes[0].name === 'The Amber Road' && routes[0].smooth === false, 'its name, and a straight line instead of a curve', JSON.stringify(routes[0]));
  await page.select('.world-map__inspector select[aria-label="Kind of route"]', 'pilgrim');
  await sleep(300);
  check((await routesOf(page, setup.map))[0].kind === 'pilgrim', 'its kind is changed');

  // ---- Bends: dragged, added, taken out ----
  const bendAt = await page.evaluate(() => {
    const c = document.querySelector('.world-map__bend');
    const r = c?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  });
  check(!!bendAt, 'the chosen route shows its bend');
  await page.mouse.move(bendAt.x, bendAt.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i += 1) await page.mouse.move(bendAt.x, bendAt.y - i * 6);
  await page.mouse.up();
  await sleep(400);
  routes = await routesOf(page, setup.map);
  check(routes[0].via[0].y < 330, 'a bend is dragged', JSON.stringify(routes[0].via[0]));
  await page.keyboard.press('v');
  await sleep(200);
  // Choose it again with the select tool, then double-click its last stretch.
  // A third of the way from Bramble to Corran (clear of the route's inspector on the right).
  const mid = await onPage(page, 1500 + 900 * 0.3, 700 + 600 * 0.3);
  await page.mouse.click(mid.x, mid.y);
  await sleep(500);
  await page.mouse.click(mid.x, mid.y);
  await page.mouse.click(mid.x, mid.y);
  await sleep(500);
  routes = await routesOf(page, setup.map);
  check(routes[0].via.length === 3, 'a double-click on the chosen route bends it there', JSON.stringify(routes[0].via));
  await clickText(page, '.world-map__inspector button', 'Take the bend out');
  await sleep(300);
  check((await routesOf(page, setup.map))[0].via.length === 2, 'and the chosen bend is taken out');

  // ---- The world's own kind ----
  await clickText(page, '.world-map__inspector button', 'Your own kinds');
  await page.waitForSelector('.world-routekinds', { timeout: 4000 });
  await clickText(page, '.world-routekinds button', 'A kind of your own');
  await page.type('.world-routekinds input[aria-label="Its name"]', 'Canal');
  await page.select('.world-routekinds select[aria-label="Canal: its line"]', 'double');
  await page.type('.world-routekinds input[aria-label="Canal: km a day"]', '40');
  await clickText(page, '.crm-dialog button[type="submit"]', 'Save');
  await sleep(500);
  const ownKinds = await store(page, `return s.worldById(a).routeKinds;`, setup.world);
  check(ownKinds?.length === 1 && ownKinds[0].name === 'Canal' && ownKinds[0].style === 'double' && ownKinds[0].kmPerDay === 40, 'a kind of the world’s own: its name, line and speed', JSON.stringify(ownKinds));
  const canalOption = await page.$eval('.world-map__inspector select[aria-label="Kind of route"] optgroup', (g) => g.label);
  check(canalOption === 'Your own', 'the world’s own kinds come first');
  await page.select('.world-map__inspector select[aria-label="Kind of route"]', ownKinds[0].id);
  await sleep(300);
  check((await routesOf(page, setup.map))[0].kind === ownKinds[0].id, 'and a route takes it');

  // ---- A railway, timed at its own speed ----
  await page.keyboard.press('Escape');
  await page.keyboard.press('l');
  await sleep(200);
  await page.select('select[aria-label="Kind of route to draw"]', 'railway');
  await clickPin(page, 'p-ald');
  await clickPin(page, 'p-dun');
  await page.keyboard.press('Enter');
  await sleep(400);
  routes = await routesOf(page, setup.map);
  const rail = routes.find((r) => r.kind === 'railway');
  check(rail && rail.from === 'p-ald' && rail.to === 'p-dun', 'Enter finishes a route at its last pin');
  check(/by railway/.test(await page.$eval('.world-map__inspector', (e) => e.textContent)), 'a railway says how long it takes at its speed');
  await shot(page, 'routes');
  const timed = await store(page, `
    const J = await mod('/src/lib/worlds/journeys.ts');
    const MJ = await mod('/src/components/worlds/MapJourneys.tsx');
    const ow = { maps: s.mapsOf(a.world), mapsById: new Map(s.mapsOf(a.world).map((m) => [m.id, m])), cardName: () => undefined, calendar: (await mod('/src/lib/worlds/calendar.ts')).CALENDAR_PRESETS.simple, speeds: (await mod('/src/lib/worlds/model.ts')).DEFAULT_SPEEDS, routeKinds: s.worldById(a.world).routeKinds };
    const map = s.mapById(a.map);
    const rail = map.lanes.find((r) => r.kind === 'railway');
    const j = J.cleanJourney({ ...J.newJourney({ id: 'j1', worldId: a.world, name: 'By train', by: 'x', at: new Date().toISOString() }), stops: [{ id: 's1', mapId: map.id, x: 500, y: 500, pinId: 'p-ald' }, { id: 's2', mapId: map.id, x: 900, y: 1500, pinId: 'p-dun' }], legs: [{ way: 'foot', lineId: 'route:' + rail.id }] });
    const t = J.journeyTimes(j, ow);
    void MJ;
    return { days: t.legs[0].days, by: t.legs[0].by, km: t.legs[0].km };
  `, setup);
  check(timed.by === 'railway' && Math.abs(timed.days - timed.km / 1500) < 1e-9, 'a journey along the railway goes at the railway’s speed', JSON.stringify(timed));

  // ---- A saved picture has its routes ----
  const saved = await store(page, `
    const ex = await mod('/src/lib/worlds/mapExport.ts');
    const m = s.mapById(a.map);
    const ow = { world: s.worldById(a.world), byId: new Map(), mapsById: new Map(s.mapsOf(a.world).map((x) => [x.id, x])) };
    const blob = await ex.renderMapPicture(m, ow, 0.5);
    const url = await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); });
    return url;
  `, setup);
  fs.writeFileSync(path.join(shots, 'saved-picture.png'), Buffer.from(saved.split(',')[1], 'base64'));
  check(saved.length > 2000, 'the map saves as a picture with its routes');

  // ---- A contemporary world's kinds ----
  const modern = await store(page, `
    const M = await mod('/src/lib/worlds/maps.ts');
    const images = await mod('/src/lib/images.ts');
    const w = await s.createWorld({ name: 'Northline', genre: 'contemporary' });
    const pic = await images.mapPicture(await images.blankSheet(2400, 1600), 4096, 60000);
    const fileId = await s.putWorldFile(w.id, pic.blob);
    const m = M.newMap({ id: M.mapId('map'), worldId: w.id, name: 'Metro', picture: { fileId, width: pic.width, height: pic.height, type: pic.blob.type }, by: 'x', at: new Date().toISOString() });
    await s.saveMap(m);
    nav.openWorld(w.id);
    nav.openMap(m.id);
    return m.id;
  `);
  await page.waitForSelector('.world-map', { timeout: 15_000 });
  await sleep(800);
  await page.keyboard.press('l');
  await sleep(200);
  check((await page.$eval('select[aria-label="Kind of route to draw"] optgroup', (g) => g.label)) === 'Modern', 'a contemporary world’s modern kinds come first');
  void modern;

  // ---- Stage 13's hyperlanes are routes ----
  const galaxy = await store(page, `
    const sp = await mod('/src/lib/worlds/spaceSave.ts');
    const m = await sp.newSpaceMap({ worldId: a, name: 'Far Reach', kind: 'galaxy', span: 'sector', systems: 6, seed: 4, by: 'x' });
    nav.openMap(m.id);
    return { id: m.id, lanes: s.mapById(m.id).lanes.length };
  `, setup.world);
  await page.keyboard.press('Escape');
  await store(page, `nav.openWorld(a.world); nav.openMap(a.map);`, { world: setup.world, map: galaxy.id });
  await page.waitForSelector('.world-map__lane', { timeout: 15_000 });
  check(galaxy.lanes >= 5 && (await page.$$('.world-map__lane')).length === galaxy.lanes, 'a galaxy’s hyperlanes are drawn as routes', String(galaxy.lanes));
  await shot(page, 'galaxy-lanes');

  // ---- Agents ----
  const agent = await store(page, `
    const tools = await mod('/src/lib/connector/worlds.ts');
    const run = (tool, args) => tools.runWorldsTool(a.me, { [a.me]: { name: 'Sam Carter' } }, { id: 'j', tool, args, at: new Date().toISOString(), connection: {}, agent: { name: 'Surveyor' } });
    const listed = (await run('worlds_list_routes', { mapId: a.map })).result;
    const added = (await run('worlds_add_route', { mapId: a.map, from: 'Bramble', to: 'Dunmere', through: [[1200, 1200], 'Corran'], kind: 'drove road', name: 'The Old Drove' })).result;
    const changed = (await run('worlds_change_route', { mapId: a.map, route: 'The Old Drove', kind: 'Canal', smooth: true })).result;
    let refusedKind = '';
    try { await run('worlds_add_route', { mapId: a.map, from: 'Bramble', to: 'Corran', kind: 'teleporter' }); } catch (e) { refusedKind = e.message; }
    let refusedPin = '';
    try { await run('worlds_add_route', { mapId: a.map, from: 'Nowhere', to: 'Corran' }); } catch (e) { refusedPin = e.message; }
    const removed = (await run('worlds_remove_route', { mapId: a.map, route: 'The Old Drove' })).result;
    const after = (await run('worlds_list_routes', { mapId: a.map })).result;
    const hint = (await run('worlds_get_map', { mapId: a.map })).result.routes;
    return { listed, added, changed, refusedKind, refusedPin, removed, after, hint };
  `, { me: ME, map: setup.map });
  check(agent.listed.routes.length === 2 && agent.listed.routes.some((r) => r.name === 'The Amber Road' && r.stops.join() === 'Aldwick,Bramble,Corran') && agent.listed.kinds[0].group === 'Your own', 'an agent lists routes with their stops, and the kinds (the world’s own first)', JSON.stringify(agent.listed.kinds[0]));
  check(agent.added.name === 'The Old Drove' && agent.added.kind === 'Drove road' && agent.added.stops.join() === 'Bramble,Corran,Dunmere' && agent.added.bends === 1 && / km/.test(agent.added.length), 'an agent adds a route by pin names, through a point and a pin', JSON.stringify(agent.added));
  check(agent.changed.kind === 'Canal' && agent.changed.smooth === true && /by canal/.test(agent.changed.takes ?? ''), 'an agent changes its kind to the world’s own (with its speed)', JSON.stringify(agent.changed));
  check(/isn’t a kind of route/.test(agent.refusedKind) && /has no pin/.test(agent.refusedPin), 'unknown kinds and pins are refused in words', `${agent.refusedKind} / ${agent.refusedPin}`);
  check(agent.removed.removed && agent.after.routes.length === 2 && /worlds_list_routes/.test(agent.hint ?? ''), 'an agent takes a route away; worlds_get_map points to the route tools');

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
