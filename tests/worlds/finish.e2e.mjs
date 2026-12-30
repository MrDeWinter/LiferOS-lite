// The finishing round on maps (Stage 22, 2026-11-28) in real Chrome, on a UI-only LiferOS this test starts itself on
// port 5178 (the installed app keeps 5175): the map maker's title dragged anywhere and a legend line of its own; a
// route that ends in open country; a nation painted on a picture map; an own asset (an SVG brought in by the agents'
// code) tinted; a journey's stop undone with the map's Undo; a planet drawn on past its edges with a road across its
// seam; a star system's planet dragged round its orbit on the map; a district painted with the city editor's brush; a
// room drawn by its corners in the floor-plan editor with the furniture showing; and what's inside on the phone.
// Any error the page throws fails the test. Run: npm run test:worlds:finish. Pictures in tests/.out/worlds/finish.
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
const shots = outDir('worlds', 'finish');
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
  userDataDir: (fs.rmSync(profileDir('worlds-finish'), { recursive: true, force: true }), profileDir('worlds-finish')),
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
/** A point of the map's picture on the page. */
async function onPage(page, x, y) {
  return page.evaluate(
    (px, py) => {
      const img = [...document.querySelectorAll('.world-map__art image')].find((i) => !i.classList.contains('world-map__wrap') && Number(i.getAttribute('x')) === 0);
      const r = img.getBoundingClientRect();
      return { x: r.left + (px / Number(img.getAttribute('width'))) * r.width, y: r.top + (py / Number(img.getAttribute('height'))) * r.height };
    },
    x,
    y,
  );
}
async function waitFor(page, run, arg, ok, tries = 40) {
  let v;
  for (let i = 0; i < tries; i += 1) {
    v = await store(page, run, arg);
    if (ok(v)) return v;
    await sleep(250);
  }
  return v;
}
const openMap = async (page, id) => {
  await store(page, `nav.openMap(a);`, id);
  await page.waitForFunction((mid) => document.querySelector('.world-map__art image') && (window.__lastMap = mid), { timeout: 20_000 }, id);
  await sleep(1200);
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

  // ---- A picture map with a title and a legend ----
  const setup = await store(page, `
    const M = await mod('/src/lib/worlds/maps.ts');
    const images = await mod('/src/lib/images.ts');
    const w = await s.createWorld({ name: 'Varnholt', genre: 'fantasy' });
    const pic = await images.mapPicture(await images.blankSheet(3000, 2000), 4096, 60000);
    const fileId = await s.putWorldFile(w.id, pic.blob);
    const m = { ...M.newMap({ id: M.mapId('map'), worldId: w.id, name: 'The Varn Coast', picture: { fileId, width: pic.width, height: pic.height, type: pic.blob.type }, by: 'x', at: new Date().toISOString() }),
      pins: [{ id: 'pin-a', layerId: 'layer-1', x: 600, y: 600, name: 'Varnmouth', size: 'm' }],
      decorations: [{ id: 'deco-castle', layerId: 'layer-1', asset: 'castle', x: 1500, y: 1400, size: 140, rotation: 0, opacity: 1, inside: [{ id: 'n1', kind: 'letter', title: 'To the keeper', text: 'The tide comes at midnight.', show: 'blurred' }], lock: { word: 'Tide', hint: 'When it comes' } }],
      carto: { style: 'plain', frame: 'line', title: { spot: 'top', look: 'banner', size: 1 }, legend: { spot: 'bottom-right' } } };
    await s.saveMap(m);
    nav.openWorld(w.id);
    return { world: w.id, map: m.id };
  `);
  await openMap(page, setup.map);

  // ---- The map maker: the title dragged anywhere, a legend line of its own ----
  const title = await page.$eval('[data-hit="carto"][data-id="title"]', (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  const to = await onPage(page, 900, 1000);
  await page.mouse.move(title.x, title.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 10 });
  await page.mouse.up();
  const at = await waitFor(page, `return s.mapById(a).carto?.title?.at ?? null;`, setup.map, (v) => !!v);
  check(at && Math.abs(at.x - 0.3) < 0.04 && Math.abs(at.y - 0.5) < 0.04, 'the title is dragged to where it was let go', JSON.stringify(at));
  // A click on it opens the map maker's panel, which says it was dragged.
  const moved = await page.$eval('[data-hit="carto"][data-id="title"]', (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.click(moved.x, moved.y);
  await page.waitForSelector('.world-carto', { timeout: 5000 });
  check((await page.$eval('select[aria-label="Where the title is"]', (e) => e.options[e.selectedIndex].textContent)) === 'Where it was dragged', 'the panel says the title was dragged');
  await clickText(page, '.world-carto button', '+ Add a line');
  const own = await waitFor(page, `return s.mapById(a).carto?.legend?.own ?? [];`, setup.map, (v) => v.length === 1);
  check(own.length === 1, 'a legend line of its own is added');
  check((await page.$eval('.world-map__furniture', (e) => e.innerHTML)).includes('A line of my own'), 'and drawn in the legend');
  await shot(page, 'map-maker');
  await page.keyboard.press('Escape');
  await page.mouse.click(10, 300);
  await sleep(300);

  // ---- A route that ends in open country ----
  await page.keyboard.press('l');
  const pa = await onPage(page, 600, 600);
  const open = await onPage(page, 2200, 500);
  await page.mouse.click(pa.x, pa.y);
  await sleep(250);
  await page.mouse.click(open.x, open.y);
  await sleep(120);
  await page.mouse.click(open.x, open.y);
  const lanes = await waitFor(page, `return s.mapById(a).lanes ?? [];`, setup.map, (v) => v.length === 1);
  check(lanes.length === 1 && lanes[0].to === '' && Math.abs(lanes[0].end.x - 2200) < 40, 'a route ends where it was last clicked in open country', JSON.stringify(lanes[0] ?? null));
  check((await page.$$('.world-map__lane')).length === 1, 'and is drawn');
  await shot(page, 'open-country');
  await page.keyboard.press('Escape');
  await page.keyboard.press('v');

  // ---- A nation painted on a picture map ----
  await page.keyboard.press('b');
  await page.waitForSelector('.world-territory__panel', { timeout: 5000 });
  const said = await page.waitForFunction(() => document.querySelector('.world-territory__panel')?.textContent.includes('This map is a picture'), { timeout: 5000 }).then(() => true, () => false);
  check(said, 'painting a nation on a picture map says it doesn’t know the land', await page.$eval('.world-territory__panel', (e) => e.textContent));
  const s1 = await onPage(page, 1700, 300);
  const s2 = await onPage(page, 2400, 700);
  await page.mouse.move(s1.x, s1.y);
  await page.mouse.down();
  await page.mouse.move(s2.x, s2.y, { steps: 14 });
  await page.mouse.up();
  await sleep(300);
  await clickText(page, '.world-territory__panel button', 'Make it');
  const nation = await waitFor(page, `return s.mapById(a).regions.filter((g) => g.realm?.level === 'nation').length;`, setup.map, (v) => v === 1);
  check(nation === 1, 'a nation is painted on a picture map');
  await page.keyboard.press('v');

  // ---- An own asset brought in (as an agent would), tinted ----
  const ownAsset = await store(page, `
    const O = await mod('/src/lib/worlds/ownAssets.ts');
    const asset = await O.addOwnSvg(a.world, { name: 'Beacon', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><script>window.__pwned=1</script><circle cx="50" cy="50" r="40" fill="#ffffff" onclick="window.__pwned=2"/></svg>' });
    await s.changeMap(a.map, (m) => ({ ...m, decorations: [...(m.decorations ?? []), { id: 'deco-beacon', layerId: 'layer-1', asset: asset.id, x: 2400, y: 1500, size: 160, rotation: 0, opacity: 1, fill: '#d0453a' }] }));
    return { id: asset.id, kept: s.worldById(a.world).assets.length, svg: await (await s.worldFileBlob(a.world, asset.fileId)).text() };
  `, setup);
  check(ownAsset.kept === 1 && !/script|onclick/.test(ownAsset.svg), 'an SVG brought in by an agent is cleaned as the person’s are');
  await page.waitForFunction(() => document.querySelector('.world-map__art')?.innerHTML.includes('own-tint-d0453a'), { timeout: 8000 });
  check(true, 'a tint is laid over the own asset’s picture');
  check(!(await page.evaluate(() => window.__pwned)), 'nothing in it ran');

  // ---- A journey's stop undone with the map's Undo ----
  const jid = await store(page, `
    const J = await mod('/src/lib/worlds/journeys.ts');
    const j = { ...J.newJourney({ id: 'journey-test', worldId: a.world, name: 'The ride', color: 'rose', by: 'x', at: new Date().toISOString() }), stops: [{ id: 'st1', mapId: a.map, x: 600, y: 600, pinId: 'pin-a' }], legs: [] };
    await s.saveJourney(j);
    const MJ = await mod('/src/components/worlds/MapJourneys.tsx');
    await MJ.changeJourney(j.id, (x) => J.addStop(x, { id: 'st2', mapId: a.map, x: 1200, y: 900 }));
    return j.id;
  `, setup);
  check((await store(page, `return s.journeyById(a).stops.length;`, jid)) === 2, 'a stop is put down');
  await page.click('[aria-label="Undo"]');
  const stops = await waitFor(page, `return s.journeyById(a)?.stops.length ?? 0;`, jid, (v) => v === 1);
  check(stops === 1, 'the map’s Undo takes the journey’s stop back');
  await page.click('[aria-label="Redo"]');
  check((await waitFor(page, `return s.journeyById(a)?.stops.length ?? 0;`, jid, (v) => v === 2)) === 2, 'and Redo puts it down again');

  // ---- What's inside, on the phone ----
  const phone = await store(page, `const C = await mod('/src/lib/companion/worlds.ts'); const r = await C.answerWorlds({ op: 'world-map', args: { id: a } }, '${ME}'); return r.map.spots;`, setup.map);
  const castle = phone.find((x) => x.name === 'Castle');
  check(castle && castle.locked && castle.hint === 'When it comes' && castle.things[0].title === 'To the keeper' && castle.things[0].readers === 'blurred', 'the phone gets what’s inside, its lock’s hint and who readers see it', JSON.stringify(castle ?? null).slice(0, 300));
  check(!JSON.stringify(phone).includes('Tide'), 'never the lock’s word');

  // ---- A planet drawn on past its edges, a road across its seam ----
  const planet = await store(page, `
    const save = await mod('/src/lib/worlds/paintSave.ts');
    const m = await save.newPaintedMap({ worldId: a, name: 'Thule', size: 'planet', around: 'sea', by: 'x', land: { kind: 'continents', sea: 0.5, seed: 4 } });
    const W = m.picture.width;
    await s.changeMap(m.id, (x) => ({ ...x, pins: [{ id: 'east', layerId: 'layer-1', x: W - 60, y: 1000, name: 'Eastmost', size: 'm' }, { id: 'west', layerId: 'layer-1', x: 60, y: 1000, name: 'Westmost', size: 'm' }, { id: 'over', layerId: 'layer-1', x: W + 300, y: 800, name: 'Past the edge', size: 'm' }], lanes: [{ id: 'seam-road', from: 'east', to: 'west', kind: 'road' }] }));
    const saved = s.mapById(m.id);
    return { id: m.id, W, over: saved.pins.find((p) => p.id === 'over').x };
  `, setup.world);
  check(planet.over === 300, 'a pin put past a planet’s edge comes back in on the other side');
  await openMap(page, planet.id);
  check((await page.$$('.world-map__art use')).length === 2, 'what’s drawn on a planet is shown again east and west');
  const d = await page.$eval('.world-map__lane path', (e) => e.getAttribute('d'));
  check(new RegExp(`M${planet.W - 60} 1000 L${planet.W + 60} 1000`).test(d), 'the road between the edges goes across the seam, the short way', d);
  // Zoomed out, the pins show again on the copies.
  await page.click('[aria-label="Zoom out"]').catch(() => {});
  await sleep(500);
  check((await page.$$('.world-map__pin[data-copy]')).length > 0, 'and its pins on the copies');
  await shot(page, 'planet');

  // ---- A star system's planet dragged round its orbit ----
  const sys = await store(page, `
    const save = await mod('/src/lib/worlds/spaceSave.ts');
    const m = await save.newSpaceMap({ worldId: a, name: 'The Varn System', kind: 'system', star: 'yellow', planets: 3, seed: 8, by: 'x' });
    const b = m.sky.system.bodies.find((x) => x.kind === 'planet');
    return { id: m.id, body: b.id, angle: b.angle, pin: m.pins.find((p) => p.body === b.id).id };
  `, setup.world);
  await openMap(page, sys.id);
  const pinBox = await page.$eval(`.world-map__pin[data-id="${sys.pin}"]`, (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  const middle = await onPage(page, 1800, 1350);
  const r0 = Math.hypot(pinBox.x - middle.x, pinBox.y - middle.y);
  const a0 = Math.atan2(pinBox.y - middle.y, pinBox.x - middle.x) + Math.PI / 2;
  await page.mouse.move(pinBox.x, pinBox.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i += 1) {
    const ang = a0 - Math.PI / 2 + (Math.PI / 2) * (i / 10);
    await page.mouse.move(middle.x + Math.cos(ang) * r0, middle.y + Math.sin(ang) * r0);
  }
  await page.mouse.up();
  const angle = await waitFor(page, `return s.mapById(a.id).sky.system.bodies.find((x) => x.id === a.body).angle;`, sys, (v) => v !== sys.angle, 60);
  const turned = (((angle - sys.angle) % 360) + 360) % 360;
  check(turned > 70 && turned < 110, 'a planet dragged a quarter round its orbit on the map', `${sys.angle} → ${angle}`);

  // ---- A district painted with the city editor's brush ----
  const city = await store(page, `
    const save = await mod('/src/lib/worlds/citySave.ts');
    const m = await save.newCityMap({ worldId: a, name: 'Grid Town', choices: { size: 'village', layout: 'grid', era: 'modern', water: 'none', walls: false }, seed: 5, by: 'x' });
    return m.id;
  `, setup.world);
  await openMap(page, city);
  await clickText(page, '.world-map__topright button', 'City');
  await page.waitForSelector('.world-city__canvas', { timeout: 20_000 });
  await sleep(1200);
  const before = await page.$eval('.world-city__counts', (e) => e.textContent);
  await page.keyboard.press('d');
  await clickText(page, '.world-paint__side button', 'Paint it');
  const cv = await page.$eval('.world-city__canvas', (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.move(cv.x - 60, cv.y);
  await page.mouse.down();
  await page.mouse.move(cv.x + 60, cv.y + 30, { steps: 12 });
  await page.mouse.up();
  await sleep(500);
  const after = await page.$eval('.world-city__counts', (e) => e.textContent);
  const n = (t) => Number(/(\d+) districts/.exec(t)?.[1] ?? -1);
  check(n(after) === n(before) + 1, 'a district painted with the brush', `${before} → ${after}`);
  await shot(page, 'district-brush');
  await clickText(page, '.world-paint__foot button', 'Leave');
  await sleep(400);
  const leave = await page.$('.confirm-dialog button');
  if (leave) await clickText(page, '.confirm-dialog button', 'Leave');
  await sleep(600);

  // ---- A room drawn by its corners, the furniture showing ----
  const building = await store(page, `
    const save = await mod('/src/lib/worlds/floorSave.ts');
    const m = await save.newBuilding({ worldId: a, name: 'Varn House', choices: { theme: 'medieval', kind: 'cottage', class: 'common', upper: 0, cellar: false, furnish: true }, seed: 3, by: 'x' });
    return m.id;
  `, setup.world);
  await openMap(page, building);
  await clickText(page, '.world-map__topright button', 'Floor plan');
  await page.waitForSelector('.world-floor__canvas', { timeout: 20_000 });
  await sleep(1200);
  const rooms0 = Number(/(\d+) rooms/.exec(await page.$eval('.world-paint__foot', (e) => e.textContent))?.[1] ?? 0);
  await page.keyboard.press('r');
  await clickText(page, '.world-paint__side button', 'By its corners');
  check(!!(await page.$('input[type="checkbox"]:checked + *')) || (await page.$eval('.world-paint__side', (e) => e.textContent)).includes('Show the furniture'), 'the furniture can be shown while the walls are edited');
  const fc = await page.$eval('.world-floor__canvas', (e) => { const r = e.getBoundingClientRect(); return { x: r.left + 40, y: r.top + 40 }; });
  for (const [dx, dy] of [[0, 0], [120, 0], [120, 60], [60, 60], [60, 120], [0, 120]]) {
    await page.mouse.click(fc.x + dx, fc.y + dy);
    await sleep(120);
  }
  await page.keyboard.press('Enter');
  await sleep(400);
  const rooms1 = Number(/(\d+) rooms/.exec(await page.$eval('.world-paint__foot', (e) => e.textContent))?.[1] ?? 0);
  check(rooms1 === rooms0 + 1, 'an L-shaped room drawn by its corners', `${rooms0} → ${rooms1}`);
  await shot(page, 'room-by-corners');

  check(errors.length === 0, 'the page threw nothing', errors.join('\n'));
} catch (e) {
  check(false, 'the walk-through finished', String(e?.stack ?? e).slice(0, 600));
} finally {
  await browser.close();
  await server.close();
}
finish();
