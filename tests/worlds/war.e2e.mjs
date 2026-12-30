// The world wars, your own assets, and placed assets with names and maps behind them (Stage 18, 2026-11-27) in real
// Chrome, on a UI-only LiferOS this test starts itself on port 5178 (the installed app keeps 5175): a world of the
// world wars, whose Assets panel starts on its era (trenches, bunkers, the grand hotel); a trench stamped; your own
// assets brought in (an SVG with a script, which is taken out, and a PNG), renamed, stamped and drawn from their own
// picture, on the map and in the saved picture; a planet asset named and made to lead into a new map of its world
// (a whole planet, its land generated), its name drawn under it and a double-click going in; a card given to a placed
// asset showing on the card's maps; the agents' tools with the world's own assets; and an own asset taken away.
// Any error the page throws fails the test. Run: npm run test:worlds:war. Pictures in tests/.out/worlds/war.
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
const shots = outDir('worlds', 'war');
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
  userDataDir: (fs.rmSync(profileDir('worlds-war'), { recursive: true, force: true }), profileDir('worlds-war')),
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
const tiles = (page) => page.$$eval('.world-decor .world-decor__tile span', (els) => els.map((e) => e.textContent));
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
async function stampAt(page, name, x, y) {
  await page.$eval('.world-decor input[aria-label="Find an asset"]', (e) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '');
    e.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.type('.world-decor input[aria-label="Find an asset"]', name);
  await sleep(250);
  await clickText(page, '.world-decor__tile', name);
  const at = await onPage(page, x, y);
  await page.mouse.click(at.x, at.y);
  await sleep(500);
}
const decosOf = (page, mapId) => store(page, `return (s.mapById(a).decorations ?? []).map((d) => ({ id: d.id, asset: d.asset, name: d.name ?? null, mapId: d.mapId ?? null, cardId: d.cardId ?? null, x: d.x, y: d.y }));`, mapId);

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

  // ---- A world of the world wars ----
  const setup = await store(page, `
    const M = await mod('/src/lib/worlds/maps.ts');
    const images = await mod('/src/lib/images.ts');
    const w = await s.createWorld({ name: 'Albion 1940', genre: 'world-wars' });
    const pic = await images.mapPicture(await images.blankSheet(3000, 2000), 4096, 60000);
    const fileId = await s.putWorldFile(w.id, pic.blob);
    const m = M.newMap({ id: M.mapId('map'), worldId: w.id, name: 'The Channel', picture: { fileId, width: pic.width, height: pic.height, type: pic.blob.type }, by: 'x', at: new Date().toISOString() });
    await s.saveMap(m);
    await s.saveCard({ id: 'card-crest', worldId: w.id, name: 'House of Ashford', typeId: 't-group', html: '', aliases: [], values: {} });
    nav.openWorld(w.id);
    nav.openMap(m.id);
    return { world: w.id, map: m.id, types: s.worldById(w.id).types.map((t) => t.name) };
  `);
  check(setup.types.includes('Nation') && setup.types.includes('Unit'), 'a world of the world wars starts with nations and units', setup.types.join(', '));
  await page.waitForSelector('.world-map__art image', { timeout: 20_000 });
  await sleep(800);
  await page.keyboard.press('a');
  await page.waitForSelector('.world-decor', { timeout: 5000 });
  check((await page.$eval('select[aria-label="Assets for"]', (e) => e.value)) === 'wartime', 'the Assets panel starts on the world wars');
  const names = await tiles(page);
  check(['Trench', 'Barbed wire', 'Concrete bunker', 'Tank (1916)', 'Bombed-out building', 'Grand hotel', 'Picture palace', 'Railway station'].every((n) => names.includes(n)) && !names.includes('Skyscraper') && !names.includes('Arcology'), 'its assets: the front, the war-torn, the elegant side and the stations of the time', `${names.length}`);
  await shot(page, 'panel');
  await stampAt(page, 'Trench', 900, 700);
  let decos = await decosOf(page, setup.map);
  check(decos.some((d) => d.asset === 'trench'), 'a trench stamped');

  // ---- Your own assets ----
  const files = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 900;
    c.height = 600;
    const x = c.getContext('2d');
    x.fillStyle = '#1f6fd0';
    x.beginPath();
    x.arc(450, 300, 280, 0, Math.PI * 2);
    x.fill();
    return c.toDataURL('image/png').split(',')[1];
  });
  const svgPath = path.join(shots, 'My_crest.svg');
  const pngPath = path.join(shots, 'blue-moon.png');
  fs.writeFileSync(svgPath, '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"><script>window.__pwned = 1</script><rect x="0" y="0" width="200" height="100" fill="#d8231f" onclick="window.__pwned = 2"/><image href="https://example.com/x.png" width="10" height="10"/></svg>');
  fs.writeFileSync(pngPath, Buffer.from(files, 'base64'));
  await clickText(page, '.world-decor__groups button', 'Your own');
  await sleep(200);
  check((await page.$eval('.world-decor', (e) => e.textContent)).includes('None of your own yet'), 'Your own starts empty, offering to bring some in');
  const input = await page.$('input[aria-label="Asset files to bring in"]');
  await input.uploadFile(svgPath, pngPath);
  await page.waitForFunction(() => document.querySelector('.world-decor')?.textContent.includes('Brought in 2 assets'), { timeout: 20_000 });
  const own = await store(page, `
    const w = s.worldById(a);
    const blob = await s.worldFileBlob(a, w.assets[0].fileId);
    return { assets: w.assets.map((x) => ({ id: x.id, name: x.name, type: x.type, width: x.width, height: x.height })), svg: await blob.text() };
  `, setup.world);
  check(own.assets.length === 2 && own.assets[0].name === 'My crest' && own.assets[1].name === 'Blue moon', 'two of your own brought in, named from their files', JSON.stringify(own.assets));
  check(!/script|onclick|example\.com/.test(own.svg), 'an SVG is kept without its script, its handlers or outside addresses', own.svg.slice(0, 200));
  check(own.assets[1].type === 'image/webp' && own.assets[1].width === 512 && own.assets[1].height === 341, 'a picture is made small enough to keep (512 px), its see-through parts kept', JSON.stringify(own.assets[1]));
  await page.waitForFunction(() => [...document.querySelectorAll('.world-decor .world-decor__tile span')].some((e) => e.textContent === 'My crest'), { timeout: 5000 }).catch(() => undefined);
  check((await tiles(page)).includes('My crest'), 'they show in Your own');
  await page.$eval('input[aria-label="Your asset’s name"]', (e) => e.focus());
  await page.keyboard.down('Control');
  await page.keyboard.press('a');
  await page.keyboard.up('Control');
  await page.keyboard.type('Ashford crest');
  await page.keyboard.press('Enter');
  await sleep(600);
  check((await store(page, `return s.worldById(a).assets.find((x) => x.name === 'Ashford crest') ? 1 : 0;`, setup.world)) === 1, 'renamed');
  await stampAt(page, 'Ashford crest', 1500, 700);
  decos = await decosOf(page, setup.map);
  const crestDeco = decos.find((d) => d.asset === own.assets[0].id);
  check(!!crestDeco, 'your own asset stamped on the map');
  check(await page.$$eval('.world-map__deco image', (els) => els.some((e) => (e.getAttribute('href') ?? '').startsWith('blob:'))), 'drawn from its own picture');
  check((await page.evaluate(() => window.__pwned)) === undefined, 'nothing in the SVG ran');
  await shot(page, 'own-assets');

  // ---- A planet that leads into its own world ----
  await page.select('select[aria-label="Assets for"]', 'all');
  await clickText(page, '.world-decor__groups button', 'All');
  await stampAt(page, 'Living world', 1900, 1300);
  await page.keyboard.press('v');
  await sleep(200);
  decos = await decosOf(page, setup.map);
  const planet = decos.find((d) => d.asset === 'earthlike');
  check(!!planet, 'a planet asset stamped', decos.map((d) => d.asset).join(', '));
  const pp = await onPage(page, planet.x, planet.y);
  await page.mouse.click(pp.x, pp.y);
  await page.waitForSelector('input[aria-label="Its name on the map"]', { timeout: 5000 });
  await page.click('input[aria-label="Its name on the map"]');
  await page.keyboard.type('Gaia');
  await page.keyboard.press('Enter');
  await sleep(400);
  const newPlanet = await page.$eval('select[aria-label="The map it leads into"]', (s) => [...s.options].find((o) => o.textContent.includes('A new painted map of this world'))?.value ?? null);
  check(!!newPlanet, 'a planet can lead into a new map of its world');
  await page.select('select[aria-label="The map it leads into"]', newPlanet);
  let planetMap = null;
  for (let i = 0; i < 80 && !planetMap; i += 1) {
    await sleep(250);
    planetMap = await store(page, `const d = (s.mapById(a).decorations ?? []).find((x) => x.asset === 'earthlike'); const m = d?.mapId ? s.mapById(d.mapId) : null; return m ? { id: m.id, name: m.name, wraps: m.painted?.wrap === true, across: Math.round(m.scale.kmPerPx * m.picture.width) } : null;`, setup.map);
  }
  check(planetMap?.name === 'Gaia' && planetMap.wraps && Math.abs(planetMap.across - 40075) < 50, 'it leads into a whole planet named after it', JSON.stringify(planetMap));
  const land = await store(page, `const save = await mod('/src/lib/worlds/paintSave.ts'); const P = await mod('/src/lib/worlds/paint.ts'); return Math.round(P.landShare((await save.sceneOf(s.mapById(a))).grid) * 100);`, planetMap.id);
  check(land > 15, 'with its land generated', `${land}%`);
  check((await page.$eval('.world-map__deco-names', (e) => e.textContent)).includes('Gaia'), 'its name is drawn under it');
  await page.keyboard.press('Escape');
  await sleep(200);
  // Double-click it: into Gaia.
  await page.mouse.click(pp.x, pp.y);
  await sleep(120);
  await page.mouse.click(pp.x, pp.y);
  let now = null;
  for (let i = 0; i < 30 && now !== planetMap.id; i += 1) {
    await sleep(250);
    now = await store(page, `return nav.worldsNav().mapId;`);
  }
  check(now === planetMap.id, 'a double-click goes into it', String(now));
  await sleep(1200);
  await shot(page, 'into-the-planet');
  await store(page, `nav.openMap(a);`, setup.map);
  await page.waitForSelector('.world-map__art image', { timeout: 20_000 });
  await sleep(900);
  check((await store(page, `const M = await mod('/src/lib/worlds/maps.ts'); return M.mapsLeadingTo(s.mapsOf(a.w), a.p).map((m) => m.id);`, { w: setup.world, p: planetMap.id })).includes(setup.map), 'and Gaia’s way up leads back');

  // ---- A card for a placed asset ----
  const cp = await onPage(page, crestDeco.x, crestDeco.y);
  await page.mouse.click(cp.x, cp.y);
  await page.waitForSelector('select[aria-label="Its card"]', { timeout: 5000 });
  await page.select('select[aria-label="Its card"]', 'card-crest');
  await sleep(500);
  const places = await store(page, `const M = await mod('/src/lib/worlds/maps.ts'); return M.placesOf(s.mapsOf(a), 'card-crest').map((p) => p.kind);`, setup.world);
  check(places.includes('decoration'), 'the card’s maps show it', places.join(', '));
  check((await page.$eval('.world-map__deco-names', (e) => e.textContent)).includes('House of Ashford'), 'its card’s name under it');
  await page.keyboard.press('Escape');
  await sleep(300);
  await shot(page, 'named');

  // ---- The saved picture carries your own asset ----
  const blue = await store(page, `
    const E = await mod('/src/lib/worlds/mapExport.ts');
    const m = s.mapById(a.map);
    const world = s.worldById(a.world);
    const blob = await E.renderMapPicture(m, { world, byId: new Map(s.cardsOf(a.world).map((c) => [c.id, c])), mapsById: new Map(s.mapsOf(a.world).map((x) => [x.id, x])) }, 1, {});
    const img = await createImageBitmap(blob);
    const c = new OffscreenCanvas(img.width, img.height);
    const x = c.getContext('2d');
    x.drawImage(img, 0, 0);
    const d = m.decorations.find((q) => q.asset === a.crest);
    const px = x.getImageData(Math.round(d.x), Math.round(d.y), 1, 1).data;
    const r = new FileReader();
    const url = await new Promise((ok) => { r.onload = () => ok(r.result); r.readAsDataURL(blob); });
    return { px: [...px], url };
  `, { map: setup.map, world: setup.world, crest: own.assets[0].id });
  fs.writeFileSync(path.join(shots, 'picture.jpg'), Buffer.from(String(blue.url).split(',')[1], 'base64'));
  check(blue.px[0] > 150 && blue.px[1] < 90 && blue.px[2] < 90, 'the saved picture draws your own asset from its picture (its red)', blue.px.join(','));

  // ---- Agents ----
  const agent = await store(page, `
    const tools = await mod('/src/lib/connector/worlds.ts');
    const run = (tool, args) => tools.runWorldsTool(a.me, { [a.me]: { name: 'Sam Carter' } }, { id: 'j', tool, args, at: new Date().toISOString(), connection: {}, agent: { name: 'Cartographer' } });
    const listed = (await run('worlds_list_assets', { worldId: a.world, genre: 'world wars', search: 'hotel' })).result;
    const added = (await run('worlds_add_decorations', { mapId: a.map, asset: 'Blue moon', x: 2200, y: 400, size: 160, name: 'Selene', leadsInto: 'Gaia' })).result;
    const got = (await run('worlds_get_map', { mapId: a.map })).result;
    let refused = '';
    try { await run('worlds_add_decorations', { mapId: a.map, asset: 'trench', x: 10, y: 10, leadsInto: 'Nowhere' }); } catch (e) { refused = e.message; }
    return { listed, added, decos: got.decorations ?? got.decor?.decorations ?? [], refused };
  `, { me: ME, map: setup.map, world: setup.world });
  check(agent.listed.theWorldsOwn?.length === 0 && agent.listed.assets.some((x) => x.name === 'Grand hotel'), 'an agent finds the grand hotel (and, with the world, its own)', JSON.stringify(agent.listed).slice(0, 200));
  const selene = agent.decos.find((d) => d.name === 'Selene');
  check(selene && selene.asset === 'Blue moon' && selene.leadsInto === 'Gaia', 'an agent places your own asset, named, leading into a map', JSON.stringify(selene));
  check(/no other map/.test(agent.refused), 'a map that isn’t there is refused in words', agent.refused);
  const ownList = await store(page, `const tools = await mod('/src/lib/connector/worlds.ts'); return (await tools.runWorldsTool(a.me, { [a.me]: { name: 'Sam Carter' } }, { id: 'j', tool: 'worlds_list_assets', args: { worldId: a.world }, at: new Date().toISOString(), connection: {}, agent: { name: 'X' } })).result.theWorldsOwn.map((x) => x.name);`, { me: ME, world: setup.world });
  check(ownList.includes('Ashford crest') && ownList.includes('Blue moon'), 'and lists the world’s own', ownList.join(', '));

  // ---- Taking one of your own away ----
  await page.keyboard.press('a');
  await page.waitForSelector('.world-decor', { timeout: 5000 });
  await clickText(page, '.world-decor__groups button', 'Your own');
  await sleep(200);
  await clickText(page, '.world-decor__tile', 'Blue moon');
  await page.click('button[aria-label="Take Blue moon away"]');
  await page.waitForSelector('.confirm-dialog', { timeout: 5000 });
  check((await page.$eval('.confirm-dialog', (e) => e.textContent)).includes('once'), 'taking it away says it’s on a map');
  await clickText(page, '.confirm-dialog button', 'Take it away');
  await sleep(1200);
  const after = await store(page, `return { assets: s.worldById(a.world).assets.map((x) => x.name), decos: (s.mapById(a.map).decorations ?? []).filter((d) => d.name === 'Selene').length };`, { world: setup.world, map: setup.map });
  check(after.assets.length === 1 && after.decos === 0, 'it goes from the world and off the map', JSON.stringify(after));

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
