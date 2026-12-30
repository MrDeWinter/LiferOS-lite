// Indoors (Stages 19–21, 2026-11-27) in real Chrome, on a UI-only LiferOS this test starts itself on port 5178 (the
// installed app keeps 5175): New map → A building (a wealthy medieval manor with a cellar and a floor above,
// furnished, people in it), its storeys and the stairs between them; the floor-plan editor (a room dragged out with
// its walls, a door, a floor, the building generated again and furnished again); an indoor asset stamped at its real
// size from the Indoors panel by room and class; a chest filled (a letter, blurred for readers), locked, given a link
// (a script refused); reading what's inside with a double-click; a castle pin leading into a new building; and the
// agents' tools. Any error the page throws fails the test. Run: npm run test:worlds:indoors. Pictures in
// tests/.out/worlds/indoors.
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
const shots = outDir('worlds', 'indoors');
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
  userDataDir: (fs.rmSync(profileDir('worlds-indoors'), { recursive: true, force: true }), profileDir('worlds-indoors')),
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
async function onPage(page, x, y) {
  return page.evaluate(
    (px, py) => {
      const img = document.querySelector('.world-map__art image');
      const r = img.getBoundingClientRect();
      return { x: r.left + (px / Number(img.getAttribute('width'))) * r.width, y: r.top + (py / Number(img.getAttribute('height'))) * r.height };
    },
    x,
    y,
  );
}
async function onCanvas(page, px, py) {
  // A point of the floor plan on the editor's canvas, from the editor's own fit (the plan's middle at the canvas's middle).
  return page.evaluate(
    (x, y) => {
      const c = document.querySelector('.world-floor__canvas');
      const r = c.getBoundingClientRect();
      const w = Number(c.dataset.planWidth);
      const h = Number(c.dataset.planHeight);
      const k = Math.min((r.width - 32) / w, (r.height - 32) / h);
      return { x: r.left + (r.width - w * k) / 2 + x * k, y: r.top + (r.height - h * k) / 2 + y * k };
    },
    px,
    py,
  );
}
async function setValue(page, selector, value) {
  await page.$eval(
    selector,
    (e, v) => {
      const proto = e instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(e, v);
      e.dispatchEvent(new Event('input', { bubbles: true }));
    },
    value,
  );
  await page.$eval(selector, (e) => e.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
  await page.$eval(selector, (e) => e.blur());
  await sleep(300);
}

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
  const world = await store(page, `const w = await s.createWorld({ name: 'Ashmoor', genre: 'historical' }); nav.openWorld(w.id); nav.openView('maps'); await s.saveCard({ id: 'card-key', worldId: w.id, name: 'The brass key', typeId: 't-thing', html: '', aliases: [], values: {} }); return w.id;`);
  await page.waitForFunction(() => document.body.textContent.includes('Bring in a map'), { timeout: 10_000 });

  // ---- New map → A building ----
  await clickText(page, 'button', 'New map');
  await page.waitForSelector('input[placeholder="The Known Coast"]', { timeout: 4000 });
  await page.type('input[placeholder="The Known Coast"]', 'Ashford Hall');
  await clickText(page, '.crm-dialog button', 'A building');
  await page.select('.crm-dialog select[aria-label="Kind of building"]', 'manor');
  await clickText(page, '.crm-dialog [aria-label="Who lives there"] button', 'The well-off');
  await page.select('.crm-dialog select[aria-label="Storeys above the ground"]', '1');
  await clickText(page, '.crm-dialog label.world-site__check', 'A cellar');
  await clickText(page, '.crm-dialog label.world-site__check', 'People');
  await clickText(page, '.crm-dialog button[type="submit"]', 'Make the map');
  await page.waitForSelector('.world-map__storeys', { timeout: 90_000 });
  await sleep(1500);
  const built = await store(page, `
    const maps = s.mapsOf(a).filter((m) => m.floor).sort((x, y) => x.floor.storey - y.floor.storey);
    return maps.map((m) => ({ id: m.id, name: m.name, storey: m.floor.storey, rooms: m.floor.rooms, furniture: (m.decorations ?? []).length, stairs: (m.decorations ?? []).filter((d) => d.asset === 'stairs' && d.mapId).map((d) => d.mapId), labels: m.labels.filter((l) => l.room).length, people: (m.decorations ?? []).filter((d) => ['peasant','servant','noble','monarch','knight','guard','priest','merchant'].includes(d.asset)).length, km: m.scale ? m.scale.kmPerPx : 0 }));
  `, world);
  check(built.length === 3 && built.map((b) => b.storey).join() === '-1,0,1', 'a building with a cellar, a ground floor and a floor above, a map each', JSON.stringify(built.map((b) => [b.name, b.rooms, b.furniture])));
  check(built.every((b) => b.rooms > 1 && b.furniture > 5), 'each laid out and furnished');
  check(built[1].stairs.includes(built[2].id) && built[1].stairs.includes(built[0].id) && built[2].stairs.includes(built[1].id), 'stairs lead between the storeys');
  check(built[1].labels === built[1].rooms, 'its rooms named by labels over the furniture');
  check(built.some((b) => b.people > 0), 'with people in it');
  check(Math.abs(built[1].km * 1000 * 40 - 1) < 0.01, 'its scale is in metres: 40 px a metre');
  const ground = built[1];
  check((await page.$$eval('.world-map__storey', (els) => els.map((e) => e.textContent))).join('|') === 'First floor|Ground floor|Cellar', 'the storeys are listed, top first');
  await shot(page, 'ground-floor');
  await clickText(page, '.world-map__storey', 'First floor');
  await page.waitForFunction((id) => document.querySelector('.world-map__storey[aria-pressed="true"]')?.textContent === 'First floor', { timeout: 8000 }, built[2].id);
  check((await store(page, `return nav.worldsNav().mapId;`)) === built[2].id, 'a storey opens from the list');
  // A double-click on the stairs goes down again.
  const stairs = await store(page, `return (s.mapById(a).decorations ?? []).find((d) => d.asset === 'stairs' && d.mapId);`, built[2].id);
  await sleep(800);
  const sp = await onPage(page, stairs.x, stairs.y);
  await shot(page, 'first-floor');
  await page.mouse.click(sp.x, sp.y);
  await sleep(120);
  await page.mouse.click(sp.x, sp.y);
  let now = null;
  for (let i = 0; i < 30 && now !== ground.id; i += 1) {
    await sleep(250);
    now = await store(page, `return nav.worldsNav().mapId;`);
  }
  check(now === ground.id, 'a double-click on the stairs goes down to the ground floor');
  await sleep(1200);

  // ---- The floor-plan editor ----
  await clickText(page, '.world-map__topright button', 'Floor plan');
  await page.waitForSelector('.world-floor__canvas', { timeout: 20_000 });
  await sleep(1200);
  const plan0 = await store(page, `const save = await mod('/src/lib/worlds/floorSave.ts'); const p = await save.floorPlanOf(s.mapById(a)); return { w: p.width, h: p.height, rooms: p.rooms.length, openings: p.openings.length };`, ground.id);
  await page.$eval('.world-floor__canvas', (c, p) => { c.dataset.planWidth = p.w; c.dataset.planHeight = p.h; }, plan0);
  check((await page.$eval('.world-paint__foot', (e) => e.textContent)).includes(`${plan0.rooms} rooms`), 'the editor opens on the storey', plan0.rooms);
  // A room dragged out in the open ground (a garden room), with its walls.
  await page.keyboard.press('r');
  await page.select('select[aria-label="Kind of room"]', 'study');
  const a = await onCanvas(page, 20, 20);
  const b = await onCanvas(page, 20 + 4 * 40, 20 + 3 * 40);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await page.mouse.up();
  await sleep(400);
  check((await page.$eval('.world-paint__foot', (e) => e.textContent)).includes(`${plan0.rooms + 1} rooms`), 'a room dragged out');
  // A door on its right wall.
  await page.keyboard.press('d');
  const dp = await onCanvas(page, 20 + 4 * 40, 20 + 1.5 * 40);
  await page.mouse.click(dp.x, dp.y);
  await sleep(300);
  // A floor for it.
  await page.keyboard.press('f');
  await page.select('select[aria-label="The floor to give"]', 'marble');
  const fp = await onCanvas(page, 20 + 2 * 40, 20 + 1.5 * 40);
  await page.mouse.click(fp.x, fp.y);
  await sleep(300);
  await shot(page, 'editor');
  await clickText(page, '.world-paint__foot button', 'Save the plan');
  await page.waitForSelector('.world-map__art image', { timeout: 60_000 });
  await sleep(800);
  const plan1 = await store(page, `const save = await mod('/src/lib/worlds/floorSave.ts'); const p = await save.floorPlanOf(s.mapById(a)); const r = p.rooms.find((x) => x.kind === 'study' && x.points[0].x < 100); return { rooms: p.rooms.length, openings: p.openings.length, floor: r?.floor, labels: s.mapById(a).labels.filter((l) => l.room).length };`, ground.id);
  check(plan1.rooms === plan0.rooms + 1 && plan1.openings === plan0.openings + 1 && plan1.floor === 'marble', 'saved: the room, its door and its marble floor', JSON.stringify(plan1));
  check(plan1.labels === plan1.rooms, 'and a label for the new room');
  // Generated again: a grand fantasy keep, furnished again.
  await clickText(page, '.world-map__topright button', 'Floor plan');
  await page.waitForSelector('.world-floor__canvas', { timeout: 20_000 });
  await sleep(800);
  await page.evaluate(() => { const d = document.querySelector('.world-city__generate'); if (d) d.open = true; });
  await page.select('select[aria-label="Its theme"]', 'fantasy');
  await page.select('select[aria-label="Kind of building"]', 'keep');
  await page.select('select[aria-label="Who lives there"]', 'grand');
  await clickText(page, '.world-city__generate button', 'Generate');
  await sleep(600);
  await clickText(page, '.world-paint__foot button', 'Save the plan');
  await page.waitForSelector('.confirm-dialog', { timeout: 5000 });
  await clickText(page, '.confirm-dialog button', 'Save and furnish');
  await page.waitForSelector('.world-map__art image', { timeout: 60_000 });
  await sleep(1200);
  const keep = await store(page, `const save = await mod('/src/lib/worlds/floorSave.ts'); const m = s.mapById(a); const p = await save.floorPlanOf(m); return { kinds: p.rooms.map((r) => r.kind), throne: (m.decorations ?? []).some((d) => d.asset === 'throne'), stairsKept: (m.decorations ?? []).some((d) => d.asset === 'stairs' && d.mapId) };`, ground.id);
  check(keep.kinds.includes('throne') && keep.throne, 'generated again as a grand keep: a throne room with its throne', keep.kinds.join(', '));
  check(keep.stairsKept, 'the stairs placed before stay');
  const labelsInRooms = await store(page, `const save = await mod('/src/lib/worlds/floorSave.ts'); const F = await mod('/src/lib/worlds/floor.ts'); const m = s.mapById(a); const p = await save.floorPlanOf(m); const k = m.picture.width / p.width; return m.labels.filter((l) => l.room).every((l) => { const r = p.rooms.find((x) => x.id === l.room); return r && F.insideRoom({ x: l.x / k, y: l.y / k }, r.points) && l.text === F.roomName(r); });`, ground.id);
  check(labelsInRooms, 'each room’s label is in its room, with its name');
  await shot(page, 'keep');

  // ---- An indoor asset at its real size, from the panel by room and class ----
  await page.keyboard.press('a');
  await page.waitForSelector('.world-decor', { timeout: 5000 });
  await clickText(page, '.world-decor__groups button', 'Indoors');
  await page.select('select[aria-label="For the room"]', 'bedroom');
  await page.select('select[aria-label="Who lives there"]', 'poor');
  await sleep(200);
  const tiles = await page.$$eval('.world-decor__tile span', (els) => els.map((e) => e.textContent));
  check(tiles.includes('Straw pallet') && !tiles.includes('Royal bed'), 'the Indoors panel by room and class: a poor bedroom’s things', tiles.slice(0, 8).join(', '));
  await clickText(page, '.world-decor__tile', 'Straw pallet');
  const open = await store(page, `const m = s.mapById(a); return { x: m.picture.width * 0.62, y: m.picture.height * 0.5 };`, ground.id);
  const op = await onPage(page, open.x, open.y);
  await page.mouse.click(op.x, op.y);
  await sleep(500);
  const pallet = await store(page, `return (s.mapById(a).decorations ?? []).filter((d) => d.asset === 'straw-pallet' && !d.fromPlan).map((d) => d.size);`, ground.id);
  check(pallet.length === 1 && Math.abs(pallet[0] - 2.2 * 40) < 2, 'stamped at its real size: 2.2 m', String(pallet));
  await page.keyboard.press('Escape');
  await page.keyboard.press('v');

  // ---- A chest: what's inside, a lock, a link ----
  const chest = await store(page, `
    const M = await mod('/src/lib/worlds/maps.ts');
    const m0 = s.mapById(a);
    const at = { x: Math.round(m0.picture.width * 0.45), y: Math.round(m0.picture.height * 0.42) };
    await s.changeMap(a, (m) => ({ ...m, decorations: [...(m.decorations ?? []), { id: 'deco-chest', layerId: m.layers[0].id, asset: 'storage-chest', x: at.x, y: at.y, size: 44, rotation: 0, opacity: 1 }] }));
    return at;
  `, ground.id);
  await sleep(500);
  const cp = await onPage(page, chest.x, chest.y);
  await page.mouse.click(cp.x, cp.y);
  await page.waitForSelector('.world-inside', { timeout: 5000 });
  check((await page.$eval('.world-inside', (e) => e.textContent)).includes('Nothing yet'), 'a chest says it can hold things');
  await clickText(page, '.world-inside__add button', 'letter');
  await sleep(300);
  await setValue(page, '.world-inside__edit input[aria-label="Its title"]', 'To my brother');
  await setValue(page, '.world-inside__edit textarea[aria-label="Its words"]', 'The key is under the third stair.\nBurn this.');
  await page.select('.world-inside__edit select[aria-label="Its card"]', 'card-key');
  await clickText(page, '.world-inside__edit [aria-label="Shown to readers"] button', 'Blurred');
  await sleep(300);
  await clickText(page, '.world-inside label.world-site__check', 'Locked');
  await sleep(200);
  await setValue(page, 'input[aria-label="The word that opens it"]', 'Corvid');
  await setValue(page, 'input[aria-label="A hint for readers"]', 'What the crows are called');
  // A link: a script is refused in words, a website is kept.
  await setValue(page, '.world-map__inspector input[aria-label="A link to a website"]', 'javascript:alert(1)');
  check((await page.$eval('.world-map__inspector', (e) => e.textContent)).includes('Only links to websites'), 'a script as a link is refused in words');
  await setValue(page, '.world-map__inspector input[aria-label="A link to a website"]', 'example.com/ashford');
  const kept = await store(page, `const d = s.mapById(a).decorations.find((x) => x.id === 'deco-chest'); return { inside: d.inside, lock: d.lock, url: d.url ?? null };`, ground.id);
  check(kept.inside?.length === 1 && kept.inside[0].title === 'To my brother' && kept.inside[0].show === 'blurred' && kept.inside[0].cardId === 'card-key' && kept.inside[0].text.includes('third stair'), 'the chest holds the letter, blurred for readers', JSON.stringify(kept.inside));
  check(kept.lock?.word === 'Corvid' && kept.lock.hint === 'What the crows are called', 'locked with a word and a hint');
  check(kept.url === 'https://example.com/ashford', 'and it links to a website', String(kept.url));
  await page.keyboard.press('Escape');
  await sleep(300);
  // Reading it: a double-click.
  await page.mouse.click(cp.x, cp.y);
  await sleep(120);
  await page.mouse.click(cp.x, cp.y);
  await page.waitForSelector('.world-inside__read', { timeout: 5000 });
  check(await page.$eval('.world-inside__body', (e) => e.hasAttribute('data-blurred')), 'a double-click reads what’s inside: the letter blurred');
  await clickText(page, '.world-inside__page button', 'Read it');
  await sleep(200);
  check(!(await page.$eval('.world-inside__body', (e) => e.hasAttribute('data-blurred'))) && (await page.$eval('.world-inside__read', (e) => e.textContent)).includes('The brass key'), 'opened, with its card');
  await shot(page, 'inside');
  await clickText(page, '.crm-dialog button', 'Close');
  await sleep(300);

  // ---- A castle pin leading into a new building ----
  const outside = await store(page, `
    const M = await mod('/src/lib/worlds/maps.ts');
    const images = await mod('/src/lib/images.ts');
    const pic = await images.mapPicture(await images.blankSheet(2000, 1400), 4096, 60000);
    const fileId = await s.putWorldFile(a, pic.blob);
    const m = M.newMap({ id: M.mapId('map'), worldId: a, name: 'The Valley', picture: { fileId, width: pic.width, height: pic.height, type: pic.blob.type }, by: 'x', at: new Date().toISOString() });
    m.pins.push({ id: 'pin-castle', layerId: m.layers[0].id, x: 1000, y: 700, name: 'Greystone', size: 'l', asset: 'castle' });
    await s.saveMap(m);
    nav.openMap(m.id);
    return m.id;
  `, world);
  await page.waitForSelector('.world-map__pin', { timeout: 15_000 });
  await sleep(800);
  await page.click('.world-map__pin[data-id="pin-castle"] .world-map__pin-face');
  await page.waitForSelector('select[aria-label="The map it leads into"]', { timeout: 5000 });
  await page.select('select[aria-label="The map it leads into"]', '__new-building');
  let castle = null;
  for (let i = 0; i < 80 && !castle; i += 1) {
    await sleep(250);
    castle = await store(page, `const p = s.mapById(a).pins.find((x) => x.id === 'pin-castle'); const m = p.mapId ? s.mapById(p.mapId) : null; return m ? { kind: m.floor?.kind, name: m.name, storeys: s.mapsOf(m.worldId).filter((x) => x.floor?.building === m.floor?.building).length } : null;`, outside);
  }
  check(castle?.kind === 'keep' && /Greystone/.test(castle.name) && castle.storeys >= 2, 'a castle pin leads into a new building: a keep, named after it', JSON.stringify(castle));

  // ---- Agents ----
  const agent = await store(page, `
    const tools = await mod('/src/lib/connector/worlds.ts');
    const run = (tool, args) => tools.runWorldsTool(a.me, { [a.me]: { name: 'Sam Carter' } }, { id: 'j', tool, args, at: new Date().toISOString(), connection: {}, agent: { name: 'Architect' } });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const made = (await run('worlds_make_building', { worldId: a.world, name: 'The Crooked Crow', theme: 'fantasy', kind: 'inn', class: 'common', storeysAbove: 1 })).result;
    let inn = null;
    for (let i = 0; i < 80 && !inn; i += 1) { await wait(250); inn = s.mapsOf(a.world).find((m) => m.name === 'The Crooked Crow: Ground floor'); }
    const plan = (await run('worlds_get_floor_plan', { mapId: inn.id })).result;
    const renamed = (await run('worlds_change_room', { mapId: inn.id, room: 'Taproom', name: 'The Crow’s Nest' })).result;
    const store_ = plan.rooms.flatMap((r) => r.furniture).find((f) => f.storage);
    const put = (await run('worlds_put_inside', { mapId: inn.id, decorationId: store_.id, kind: 'letter', title: 'An unpaid bill', text: 'Three silver owed.', readers: 'hidden' })).result;
    const inside = (await run('worlds_get_inside', { mapId: inn.id, decorationId: store_.id })).result;
    const lockedChest = (await run('worlds_get_inside', { mapId: a.ground, decorationId: 'deco-chest' })).result;
    let refused = '';
    try { await run('worlds_change_map_item', { mapId: a.valley, itemId: 'pin-castle', url: 'javascript:alert(1)' }); } catch (e) { refused = e.message; }
    const linked = (await run('worlds_change_map_item', { mapId: a.valley, itemId: 'pin-castle', url: 'https://example.com/greystone' })).result;
    const storey = (await run('worlds_add_storey', { mapId: inn.id, where: 'down' })).result;
    return { made, plan, renamed, put, inside, lockedChest, refused, linked, pinUrl: s.mapById(a.valley).pins.find((p) => p.id === 'pin-castle').url, storey };
  `, { me: ME, world, ground: ground.id, valley: outside });
  check(agent.plan.rooms.some((r) => r.kind === 'Taproom' && r.furniture.length > 2), 'an agent makes an inn and reads its furnished taproom', JSON.stringify(agent.plan.rooms.map((r) => [r.name, r.furniture.length])));
  check(agent.renamed.room === 'The Crow’s Nest', 'and renames a room');
  check(agent.inside.inside.some((t) => t.title === 'An unpaid bill' && t.readers === 'Hidden from readers'), 'puts a hidden letter into storage, and reads it back', JSON.stringify(agent.inside.inside));
  check(agent.lockedChest.locked === true && !JSON.stringify(agent.lockedChest).includes('Corvid') && agent.lockedChest.hint === 'What the crows are called', 'reads that a chest is locked, never its word', JSON.stringify(agent.lockedChest));
  check(/websites/.test(agent.refused) && agent.pinUrl === 'https://example.com/greystone', 'a script as a link is refused, a website kept', agent.refused);
  check(agent.storey.storey === 'Cellar', 'and adds a cellar', JSON.stringify(agent.storey));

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
