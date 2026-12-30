// Borders and nations (Stage 17, 2026-11-27) in real Chrome, on a UI-only LiferOS this test starts itself on port 5178
// (the installed app keeps 5175): on a painted map, Paint a nation (B) paints two nations side by side, the second
// kept off the first and sharing its border; each named, the first its capital and its ruler from its card; the
// political colours (neighbours never alike), a disputed border, two provinces painted inside a nation with a
// provincial border between them; the legend's nations and borders; the picture saved with them; a region drawn by
// hand made a nation from What it is; and the agents' tools. Any error the page throws fails the test.
// Run: npm run test:worlds:nations. Pictures in tests/.out/worlds/nations.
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
const shots = outDir('worlds', 'nations');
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
  userDataDir: (fs.rmSync(profileDir('worlds-nations'), { recursive: true, force: true }), profileDir('worlds-nations')),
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
/** A point of the map's picture on the screen. */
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
/** Brush strokes back and forth over a box of the picture. */
async function paintBox(page, x0, y0, x1, y1) {
  // Strokes closer together than the brush is wide, so they make one piece.
  const rows = Math.max(2, Math.ceil((y1 - y0) / 70) + 1);
  for (let i = 0; i < rows; i += 1) {
    const y = y0 + ((y1 - y0) * i) / Math.max(1, rows - 1);
    const a = await onPage(page, x0, y);
    const b = await onPage(page, x1, y);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 14 });
    await page.mouse.up();
    await sleep(80);
  }
  await sleep(500);
}
async function setText(page, label, value) {
  const el = await page.$(`input[aria-label="${label}"]`);
  await el.click({ clickCount: 3 });
  await page.keyboard.press('Control+A').catch(() => undefined);
  await page.keyboard.type(value);
  await page.keyboard.press('Enter');
  await sleep(400);
}
const nationsOf = (page, mapId) =>
  store(page, `
    const N = await mod('/src/lib/worlds/nations.ts');
    const m = s.mapById(a);
    const drawn = N.regionsAsDrawn(m);
    return m.regions.map((g) => ({ id: g.id, name: g.label?.text ?? '', level: g.realm?.level ?? null, within: g.realm?.within ?? null, capital: g.realm?.capital ?? null, fill: drawn.find((x) => x.id === g.id).fill, neighbours: N.neighboursOf(m, g.id), corners: g.points.length }));
  `, mapId);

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

  // ---- A painted map with one great landmass, a queen and her realm's card ----
  const setup = await store(page, `
    const w = await s.createWorld({ name: 'Valdris', genre: 'fantasy' });
    nav.openWorld(w.id);
    const save = await mod('/src/lib/worlds/paintSave.ts');
    const P = await mod('/src/lib/worlds/paint.ts');
    const m = await save.newPaintedMap({ worldId: w.id, name: 'The Old Kingdoms', size: 'region', around: 'sea', by: a, land: { kind: 'pangaea', sea: 0.3, seed: 12, rivers: 0.3 } });
    // The land's middle third, where both nations go.
    const sc = await save.sceneOf(m);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let y = 0; y < sc.rows; y += 1) for (let x = 0; x < sc.cols; x += 1) if (sc.grid[y * sc.cols + x]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const k = m.picture.width / sc.cols;
    const queen = await s.saveCard({ id: 'card-mira', worldId: w.id, name: 'Queen Mira', typeId: 't-character', html: '', aliases: [], values: {} });
    await s.saveCard({ id: 'card-aldria', worldId: w.id, name: 'Aldria', typeId: 't-realm', html: '', aliases: [], values: { 'p-ruled': [] } });
    nav.openMap(m.id);
    return { world: w.id, map: m.id, box: { x0: x0 * k, x1: x1 * k, y0: y0 * k, y1: y1 * k }, w: m.picture.width, h: m.picture.height };
  `, ME);
  await page.waitForSelector('.world-map__art image', { timeout: 30_000 });
  await sleep(1200);
  const { box } = setup;
  const midX = (box.x0 + box.x1) / 2;
  const midY = (box.y0 + box.y1) / 2;
  const spanX = box.x1 - box.x0;
  const spanY = box.y1 - box.y0;

  // ---- Paint a nation (B) ----
  check(!!(await page.$('.world-map__tool[aria-label="Paint a nation"]')), 'a painted map has Paint a nation');
  await page.click('.world-map__tool[aria-label="Paint a nation"]');
  await page.waitForSelector('.world-territory__panel', { timeout: 5000 });
  await page.waitForFunction(() => !document.querySelector('.world-territory__panel')?.textContent.includes('Reading the painting'), { timeout: 20_000 });
  await paintBox(page, midX - spanX * 0.32, midY - spanY * 0.22, midX + spanX * 0.02, midY + spanY * 0.22, 6);
  check(!!(await page.$('.world-territory image')), 'what will be made shows over the map');
  await shot(page, 'paint-first');
  await clickText(page, '.world-territory__panel button', 'Make it');
  await page.waitForSelector('.world-map__inspector', { timeout: 5000 });
  await sleep(400);
  check((await page.$eval('[aria-label="What this region is"] [aria-selected="true"]', (e) => e.textContent).catch(() => '')) === 'Nation', 'Make it makes a nation, selected');
  await setText(page, 'Its name on the map', 'Aldria');
  // The second, painted over the first's side too: it stays off the first and shares its border.
  await page.click('.world-map__tool[aria-label="Paint a nation"]');
  await page.waitForSelector('.world-territory__panel', { timeout: 5000 });
  await paintBox(page, midX - spanX * 0.08, midY - spanY * 0.2, midX + spanX * 0.3, midY + spanY * 0.2, 6);
  await shot(page, 'paint-second');
  await clickText(page, '.world-territory__panel button', 'Make it');
  await page.waitForSelector('.world-map__inspector', { timeout: 5000 });
  await sleep(400);
  await setText(page, 'Its name on the map', 'Brennmark');
  let list = await nationsOf(page, setup.map);
  const aldria = list.find((g) => g.name === 'Aldria');
  const brenn = list.find((g) => g.name === 'Brennmark');
  check(aldria?.level === 'nation' && brenn?.level === 'nation', 'two nations painted', JSON.stringify(list.map((g) => [g.name, g.level, g.corners])));
  check(brenn?.neighbours.includes(aldria?.id), 'the second shares the first’s border: they’re neighbours');
  const shared = await store(page, `const M = await mod('/src/lib/worlds/maps.ts'); const N = await mod('/src/lib/worlds/nations.ts'); const m = s.mapById(a.map); return { corners: M.sharedCorners(m, a.id).size, lines: N.borderLines(m).filter((l) => l.between.includes(a.id)).map((l) => ({ style: l.style, n: l.points.length })) };`, { map: setup.map, id: brenn.id });
  check(shared.corners >= 3 && shared.lines.some((l) => l.style === 'national' && l.n >= 2), 'a national border is drawn along the edge they share', JSON.stringify(shared));
  const overlap = await store(page, `
    const M = await mod('/src/lib/worlds/maps.ts');
    const m = s.mapById(a.map);
    const A = M.ringOf(m, m.regions.find((g) => g.id === a.a));
    const B = M.ringOf(m, m.regions.find((g) => g.id === a.b));
    const c = M.ringCentre(B);
    let inside = 0;
    for (const p of B) { const q = { x: p.x + (c.x - p.x) * 0.05, y: p.y + (c.y - p.y) * 0.05 }; if (M.insideRing(q, A)) inside += 1; }
    return { inside, of: B.length };
  `, { map: setup.map, a: aldria.id, b: brenn.id });
  check(overlap.inside <= 1, 'painting over the first nation didn’t take its land', JSON.stringify(overlap));

  // ---- Its card, capital and ruler ----
  await store(page, `
    const M = await mod('/src/lib/worlds/maps.ts');
    await s.saveCard({ ...s.cardById('card-aldria'), values: { 'p-ruled': [] } });
    await s.changeMap(a.map, (m) => {
      const A = m.regions.find((g) => g.id === a.a);
      const c = M.ringCentre(M.ringOf(m, A));
      return { ...m, pins: [...m.pins, { id: 'pin-ald', layerId: m.layers[0].id, x: Math.round(c.x), y: Math.round(c.y), name: 'Aldmoor', size: 'm' }], regions: m.regions.map((g) => (g.id === a.a ? { ...g, cardId: 'card-aldria' } : g)) };
    });
  `, { map: setup.map, a: aldria.id });
  // A Realm is a Place, whose Ruled by is a group: the Crown of Aldria, led by the queen.
  await store(page, `
    await s.saveCard({ id: 'card-crown', worldId: a.world, name: 'The Crown of Aldria', typeId: 't-group', html: '', aliases: [], values: { 'p-led': ['card-mira'] } });
    await s.saveCard({ ...s.cardById('card-aldria'), values: { 'p-ruled': ['card-crown'] } });
  `, { world: setup.world });
  await sleep(500);
  // Select Aldria: click inside it, away from its pin.
  await page.keyboard.press('v');
  const inA = await store(page, `const M = await mod('/src/lib/worlds/maps.ts'); const m = s.mapById(a.map); const ring = M.ringOf(m, m.regions.find((g) => g.id === a.a)); const c = M.ringCentre(ring); for (const d of [[0.3, 0.3], [-0.3, 0.3], [0.3, -0.3], [-0.3, -0.3], [0.15, 0]]) { const p = { x: c.x + d[0] * 400, y: c.y + d[1] * 400 }; if (M.insideRing(p, ring)) return p; } return c;`, { map: setup.map, a: aldria.id });
  const at = await onPage(page, inA.x, inA.y);
  await page.mouse.click(at.x, at.y);
  await page.waitForSelector('select[aria-label="Its capital"]', { timeout: 5000 });
  check(await page.$eval('.world-map__inspector', (e) => e.textContent.includes('Ruled by: The Crown of Aldria')), 'its ruler comes from its card (a Realm is a Place, Ruled by)');
  await page.select('select[aria-label="Its capital"]', 'pin-ald');
  await sleep(500);
  list = await nationsOf(page, setup.map);
  check(list.find((g) => g.id === aldria.id).capital === 'pin-ald', 'a capital picked from the pins inside it');
  check((await page.$$('.world-map__borders .world-capital')).length === 1, 'the capital is marked on the map');

  // ---- Political colours and a disputed border ----
  await clickText(page, '.world-map__inspector label', 'Political colours');
  await sleep(600);
  list = await nationsOf(page, setup.map);
  check(list.find((g) => g.id === aldria.id).fill !== list.find((g) => g.id === brenn.id).fill, 'political colours: neighbours never alike');
  await page.select(`select[aria-label="The border with Brennmark"]`, 'disputed');
  await sleep(500);
  const borders = await store(page, `return s.mapById(a).borders ?? [];`, setup.map);
  check(borders.length === 1 && borders[0].style === 'disputed', 'the border with a neighbour made disputed', JSON.stringify(borders));
  check(await page.$eval('.world-map__borders', (e) => e.innerHTML.includes('#9b2c2c')), 'drawn as a disputed border');
  await page.keyboard.press('Escape');
  await sleep(300);
  await shot(page, 'political');

  // ---- Two provinces inside Aldria ----
  await page.click('.world-map__tool[aria-label="Paint a nation"]');
  await page.waitForSelector('.world-territory__panel', { timeout: 5000 });
  await clickText(page, '[aria-label="Paint a"] button', 'A province');
  const ringA = await store(page, `const M = await mod('/src/lib/worlds/maps.ts'); const m = s.mapById(a.map); const r = M.ringOf(m, m.regions.find((g) => g.id === a.a)); const xs = r.map((p) => p.x), ys = r.map((p) => p.y); return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };`, { map: setup.map, a: aldria.id });
  const ax = (f) => ringA.x0 + (ringA.x1 - ringA.x0) * f;
  const ay = (f) => ringA.y0 + (ringA.y1 - ringA.y0) * f;
  await paintBox(page, ax(0.05), ay(0.1), ax(0.55), ay(0.9), 7);
  await clickText(page, '.world-territory__panel button', 'Make it');
  await page.waitForSelector('.world-map__inspector', { timeout: 5000 });
  await setText(page, 'Its name on the map', 'Westmarch');
  await page.click('.world-map__tool[aria-label="Paint a nation"]');
  await page.waitForSelector('.world-territory__panel', { timeout: 5000 });
  await clickText(page, '[aria-label="Paint a"] button', 'A province');
  await paintBox(page, ax(0.4), ay(0.1), ax(0.95), ay(0.9), 7);
  await clickText(page, '.world-territory__panel button', 'Make it');
  await page.waitForSelector('.world-map__inspector', { timeout: 5000 });
  await setText(page, 'Its name on the map', 'Eastmarch');
  list = await nationsOf(page, setup.map);
  const west = list.find((g) => g.name === 'Westmarch');
  const east = list.find((g) => g.name === 'Eastmarch');
  check(west?.level === 'province' && west.within === aldria.id && east?.within === aldria.id, 'two provinces painted inside Aldria', JSON.stringify([west, east]));
  check(east?.neighbours.includes(west?.id), 'neighbouring provinces');
  check(west.fill !== east.fill, 'in different shades of their nation’s colour');
  const provincial = await store(page, `const N = await mod('/src/lib/worlds/nations.ts'); return N.borderLines(s.mapById(a)).map((l) => l.style);`, setup.map);
  check(provincial.includes('provincial') && provincial.includes('disputed'), 'a provincial border between them, the disputed one still there', provincial.join(', '));
  await page.keyboard.press('Escape');

  // ---- The legend ----
  await clickText(page, '.world-map__topright button', 'Map maker');
  await sleep(300);
  await clickText(page, 'label', 'Legend');
  await sleep(600);
  const legend = await page.evaluate(() => [...document.querySelectorAll('.world-map svg text')].map((t) => t.textContent).join(' | '));
  check(legend.includes('Aldria') && legend.includes('Brennmark') && legend.includes('Disputed border') && legend.includes('Provincial border'), 'the legend lists the nations and the kinds of border', legend.slice(0, 300));
  const items = await store(page, `const O = await mod('/src/lib/worlds/mapOverlay.ts'); return O.legendItems(s.mapById(a), () => undefined).map((x) => x.label);`, setup.map);
  check(!items.includes('Westmarch') && !items.includes('Eastmarch') && items.includes('Aldria'), 'not the provinces', items.join(', '));
  await page.keyboard.press('Escape');
  await sleep(400);
  await shot(page, 'legend');

  // ---- A region drawn by hand, made a nation from What it is ----
  const hand = await store(page, `
    const M = await mod('/src/lib/worlds/maps.ts');
    const id = 'region-hand';
    await s.changeMap(a.map, (m) => M.addRegion(m, { id, layerId: m.layers[0].id, steps: [{ at: { x: a.b.x0 + 40, y: a.b.y0 + 40 } }, { at: { x: a.b.x0 + 400, y: a.b.y0 + 40 } }, { at: { x: a.b.x0 + 400, y: a.b.y0 + 300 } }, { at: { x: a.b.x0 + 40, y: a.b.y0 + 300 } }], label: { text: 'Northreach', dx: 0, dy: 0, style: M.DEFAULT_LABEL } }).map);
    return { x: a.b.x0 + 220, y: a.b.y0 + 170 };
  `, { map: setup.map, b: box });
  const hp = await onPage(page, hand.x, hand.y);
  await page.mouse.click(hp.x, hp.y);
  await page.waitForSelector('[aria-label="What this region is"]', { timeout: 5000 });
  await clickText(page, '[aria-label="What this region is"] button', 'Nation');
  await sleep(500);
  list = await nationsOf(page, setup.map);
  check(list.find((g) => g.id === 'region-hand')?.level === 'nation', 'a hand-drawn region made a nation');
  await clickText(page, '.world-map__inspector button', 'Name across it');
  await sleep(300);
  const across = await store(page, `return s.mapById(a).regions.find((g) => g.id === 'region-hand').label;`, setup.map);
  check(across?.text === 'Northreach' && across.style.spacing === 0.45, 'its name lettered across it', JSON.stringify(across?.style));
  await page.keyboard.press('Escape');

  // ---- The picture with the borders ----
  const pic = await store(page, `
    const E = await mod('/src/lib/worlds/mapExport.ts');
    const m = s.mapById(a.map);
    const world = s.worldById(a.world);
    const blob = await E.renderMapPicture(m, { world, byId: new Map(s.cardsOf(a.world).map((c) => [c.id, c])), mapsById: new Map(s.mapsOf(a.world).map((x) => [x.id, x])) }, 1, {});
    const r = new FileReader();
    return await new Promise((ok) => { r.onload = () => ok(r.result); r.readAsDataURL(blob); });
  `, { map: setup.map, world: setup.world });
  fs.writeFileSync(path.join(shots, 'picture.jpg'), Buffer.from(String(pic).split(',')[1], 'base64'));
  check(String(pic).length > 10_000, 'the picture is drawn with its nations and borders');

  // ---- Agents ----
  const agent = await store(page, `
    const tools = await mod('/src/lib/connector/worlds.ts');
    const run = (tool, args) => tools.runWorldsTool(a.me, { [a.me]: { name: 'Sam Carter' } }, { id: 'j', tool, args, at: new Date().toISOString(), connection: {}, agent: { name: 'Cartographer' } });
    const listed = (await run('worlds_list_nations', { mapId: a.map })).result;
    const made = (await run('worlds_make_nation', { mapId: a.map, region: 'Northreach', level: 'province', within: 'Brennmark', capital: '' })).result;
    const back = (await run('worlds_change_nation', { mapId: a.map, region: 'Northreach', level: 'nation' })).result;
    const set = (await run('worlds_set_border', { mapId: a.map, between: ['Aldria', 'Brennmark'], style: 'line of control' })).result;
    let refused = '';
    try { await run('worlds_set_border', { mapId: a.map, between: ['Aldria', 'Northreach'], style: 'disputed' }); } catch (e) { refused = e.message; }
    const off = (await run('worlds_set_political_colours', { mapId: a.map, on: true, palette: 'parchment' })).result;
    const m = s.mapById(a.map);
    return { listed, made, back, set, refused, off, palette: m.carto?.political?.palette };
  `, { me: ME, map: setup.map });
  const al = agent.listed.nations.find((n) => n.name === 'Aldria');
  check(al && al.capital === 'Aldmoor' && al['ruled by'] === 'The Crown of Aldria' && al.provinces.length === 2 && al.neighbours.includes('Brennmark'), 'an agent reads the nations: capital, ruler, provinces, neighbours', JSON.stringify(al));
  check(agent.made.level === 'province' && agent.made.nation === 'Brennmark', 'an agent makes a region a province of a nation', JSON.stringify(agent.made));
  check(agent.back.level === 'nation', 'and a nation again');
  check(agent.set.style === 'Line of control', 'an agent sets a border’s style', JSON.stringify(agent.set));
  check(/aren’t neighbours/.test(agent.refused), 'a border between regions that don’t meet is refused in words', agent.refused);
  check(agent.palette === 'parchment', 'an agent switches the political colours');
  await sleep(800);
  await shot(page, 'agents');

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
