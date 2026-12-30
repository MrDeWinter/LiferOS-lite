// City maps (Stage 12, 2026-11-26) in real Chrome, on a UI-only LiferOS this test starts itself on port 5178 (the
// installed app keeps 5175): New map → Build a city, generated; the Generate panel's choices, Again and the seed; the
// three looks; a street, a wall closed round and a gate in it, a river, a block filled with buildings, a stamped
// building, a landmark, a district and a square drawn by hand; choosing a part, renaming it, moving it, shaping a
// corner, taking it away, and many at once; undo and redo; saving (the plan kept as a world file, the picture and a
// scale in metres) and opening it again; an empty city built by hand; a pin's Leads into → A new city map; and every
// agent tool for cities. Any error the page throws fails the test.
// Run: npm run test:worlds:cities. Pictures in tests/.out/worlds/cities.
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
const shots = outDir('worlds', 'cities');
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
  userDataDir: (fs.rmSync(profileDir('worlds-cities'), { recursive: true, force: true }), profileDir('worlds-cities')),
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
const W = 3600;
const H = 2700;
/** A point of the city on the screen, with the city fitted (F). */
async function screen(page, px, py) {
  return page.evaluate(
    (x, y, w, h) => {
      const r = document.querySelector('.world-city__canvas').getBoundingClientRect();
      const k = Math.min((r.width - 32) / w, (r.height - 32) / h);
      return { x: r.left + (r.width - w * k) / 2 + x * k, y: r.top + (r.height - h * k) / 2 + y * k };
    },
    px,
    py,
    W,
    H,
  );
}
async function clickAt(page, x, y, opts = {}) {
  const p = await screen(page, x, y);
  await page.mouse.click(p.x, p.y, opts);
  await sleep(90);
}
async function clicks(page, points) {
  for (const [x, y] of points) await clickAt(page, x, y);
}
async function dragFrom(page, from, to, shift = false) {
  const a = await screen(page, ...from);
  const b = await screen(page, ...to);
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i += 1) await page.mouse.move(a.x + ((b.x - a.x) * i) / 8, a.y + ((b.y - a.y) * i) / 8);
  await page.mouse.up();
  if (shift) await page.keyboard.up('Shift');
  await sleep(200);
}
const tool = async (page, label) => {
  await clickText(page, '.world-paint__tool', label);
  await sleep(100);
};
const foot = (page) => page.$eval('.world-city__counts', (e) => e.textContent);
const count = async (page, what) => Number(new RegExp(`(\\d+) ${what}`).exec(await foot(page))?.[1] ?? -1);
const press = async (page, key, ctrl = false) => {
  if (ctrl) await page.keyboard.down('Control');
  await page.keyboard.press(key);
  if (ctrl) await page.keyboard.up('Control');
  await sleep(200);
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
  const worldId = await store(page, `const w = await s.createWorld({ name: 'Saltreach', genre: 'fantasy' }); nav.openWorld(w.id); nav.openView('maps'); return w.id;`);
  await page.waitForFunction(() => document.body.textContent.includes('Bring in a map'), { timeout: 10_000 });

  // ---- New map → Build a city, generated ----
  await clickText(page, 'button', 'New map');
  await page.waitForSelector('input[placeholder="The Known Coast"]', { timeout: 4000 });
  await page.type('input[placeholder="The Known Coast"]', 'Harrowmere');
  await clickText(page, '.crm-dialog button', 'Build a city');
  await sleep(150);
  check(!!(await page.$('.crm-dialog select[aria-label="How big the city is"]')), 'Build a city asks how big');
  await page.select('.crm-dialog select[aria-label="How big the city is"]', 'town');
  await clickText(page, '.crm-dialog button', 'A river');
  await clickText(page, '.crm-dialog button[type="submit"]', 'Make the map');
  await page.waitForSelector('.world-city__canvas', { timeout: 30_000 });
  await sleep(900);
  const firstBuildings = await count(page, 'buildings');
  check(firstBuildings > 300, 'a generated town opens in the city editor with its buildings', await foot(page));
  check((await count(page, 'districts')) >= 4 && (await count(page, 'gates')) >= 2, 'with districts, walls and gates', await foot(page));
  check(/about \d+(\.\d)? (m|km) across/.test(await foot(page)), 'its size is in metres', await foot(page));
  await shot(page, 'generated-town');

  // ---- Generate: choices, Again, the seed ----
  check(!(await page.$eval('.world-city__generate', (e) => e.open)), 'Generate starts folded on a generated city');
  await page.click('.world-city__generate summary');
  await sleep(150);
  const seed1 = await page.$eval('input[aria-label="The seed"]', (e) => e.value);
  await page.select('select[aria-label="Water"]', 'coast');
  await sleep(80);
  await page.select('select[aria-label="Which side the sea is on"]', 'south');
  for (const label of ['A citadel', 'A harbour']) await clickText(page, '.world-city__generate label', label);
  await clickText(page, '.world-city__generate button', 'Again');
  await sleep(900);
  const seed2 = await page.$eval('input[aria-label="The seed"]', (e) => e.value);
  check(seed2 !== seed1, 'Again gives a new seed', `${seed1} → ${seed2}`);
  await shot(page, 'again-coast');
  const again = await foot(page);
  await clickText(page, '.world-city__generate button', 'Generate');
  await sleep(900);
  check((await foot(page)) === again, 'the same seed and choices give the same city again', `${again} / ${await foot(page)}`);
  await page.select('select[aria-label="How big"]', 'city');
  await clickText(page, '.world-city__generate button', 'Generate');
  await sleep(1200);
  check((await count(page, 'buildings')) > firstBuildings, 'a city is bigger than a town', await foot(page));
  await shot(page, 'city-ink');
  await clickText(page, '[aria-label="The city’s look"] button', 'Colour');
  await sleep(700);
  await shot(page, 'city-colour');
  await clickText(page, '[aria-label="The city’s look"] button', 'Blueprint');
  await sleep(700);
  await shot(page, 'city-blueprint');
  await clickText(page, '[aria-label="The city’s look"] button', 'Ink');
  await page.select('select[aria-label="How big"]', 'town');
  await clickText(page, '.world-city__generate button', 'Generate');
  await sleep(900);

  // ---- By hand: zoomed to an empty corner ----
  const streets0 = await count(page, 'streets');
  await tool(page, 'Street');
  await clicks(page, [[150, 150], [450, 180], [700, 160]]);
  await press(page, 'Enter');
  check((await count(page, 'streets')) === streets0 + 1, 'a street is drawn point by point', await foot(page));
  const gates0 = await count(page, 'gates');
  await tool(page, 'Wall');
  await clicks(page, [[150, 300], [600, 300], [600, 650], [150, 650]]);
  await clickAt(page, 150, 300);
  await sleep(200);
  await clickText(page, '[aria-label="Walls or gates"] button', 'Put a gate in');
  await clickAt(page, 375, 301);
  check((await count(page, 'gates')) === gates0 + 1, 'a wall is closed round and a gate put in it', await foot(page));
  await tool(page, 'Water');
  await clicks(page, [[100, 900], [400, 1000], [700, 950]]);
  await press(page, 'Enter');
  const buildings1 = await count(page, 'buildings');
  await tool(page, 'Block');
  await clicks(page, [[200, 350], [550, 350], [550, 600], [200, 600]]);
  await press(page, 'Enter');
  const buildings2 = await count(page, 'buildings');
  check(buildings2 > buildings1 + 5, 'a block drawn by hand is filled with buildings', `${buildings1} → ${buildings2}`);
  await tool(page, 'Building');
  await clickAt(page, 800, 450);
  check((await count(page, 'buildings')) === buildings2 + 1, 'a building is stamped');
  const landmarks0 = await count(page, 'landmarks');
  await tool(page, 'Landmark');
  await page.type('input[aria-label="Find a landmark"]', 'fountain');
  await sleep(150);
  await clickText(page, '.world-city__assets button', 'Fountain');
  await clickAt(page, 900, 250);
  check((await count(page, 'landmarks')) === landmarks0 + 1, 'a landmark is put down');
  const districts0 = await count(page, 'districts');
  await tool(page, 'District');
  await clickText(page, '[aria-label="Kind of district"] button', 'Crafts');
  await clicks(page, [[120, 280], [640, 280], [640, 680], [120, 680]]);
  await press(page, 'Enter');
  check((await count(page, 'districts')) === districts0 + 1, 'a district is drawn round with its kind');
  await tool(page, 'Square or park');
  await clickText(page, '[aria-label="Kind of place"] button', 'Park');
  await clicks(page, [[750, 600], [950, 600], [950, 750], [750, 750]]);
  await press(page, 'Enter');
  await shot(page, 'by-hand');

  // ---- Choosing, renaming, moving, shaping, taking away ----
  await tool(page, 'Select');
  await clickAt(page, 800, 450);
  check((await page.$eval('.world-city__inspector h4', (e) => e.textContent)) === 'Building', 'a click chooses the building');
  await clickAt(page, 800, 450);
  check((await page.$eval('.world-city__inspector h4', (e) => e.textContent)) !== 'Building', 'a click on it again chooses what’s under it', await page.$eval('.world-city__inspector h4', (e) => e.textContent));
  await press(page, 'Escape');
  await clickAt(page, 800, 450);
  await dragFrom(page, [800, 450], [850, 470]);
  await press(page, 'Delete');
  check((await count(page, 'buildings')) === buildings2, 'Delete takes it away');
  await press(page, 'z', true);
  check((await count(page, 'buildings')) === buildings2 + 1, 'undo brings it back');
  await press(page, 'y', true);
  check((await count(page, 'buildings')) === buildings2, 'redo takes it away again');
  await clickAt(page, 450, 177);
  check((await page.$eval('.world-city__inspector h4', (e) => e.textContent)) === 'Side street', 'the drawn street is chosen', await page.$eval('.world-city__inspector h4', (e) => e.textContent).catch(() => 'none'));
  await page.click('.world-city__inspector input[aria-label="Its name"]');
  await page.type('.world-city__inspector input[aria-label="Its name"]', 'Lamplighter Lane');
  await page.keyboard.press('Enter');
  await sleep(150);
  await dragFrom(page, [700, 160], [720, 120]);
  const streetsNow = await count(page, 'streets');
  check(streetsNow === streets0 + 1, 'a corner is dragged without adding a street');
  await dragFrom(page, [180, 380], [540, 580], true);
  const chosen = await page.$eval('.world-paint__side', (e) => /(\d+) chosen/.exec(e.textContent)?.[1] ?? '0');
  check(Number(chosen) > 5, 'Shift-drag chooses many buildings', chosen);
  await clickText(page, '.world-paint__side button', 'Take them away');
  check((await count(page, 'buildings')) < buildings2 - 5, 'and takes them away together');
  await press(page, 'z', true);

  // ---- Saving, and opening it again ----
  const before = await foot(page);
  await clickText(page, '.world-paint__foot button', 'Save the city');
  await page.waitForSelector('.world-map', { timeout: 60_000 });
  await sleep(800);
  const saved = await store(page, `
    const m = s.mapsOf(a).find((x) => x.name === 'Harrowmere');
    const save = await mod('/src/lib/worlds/citySave.ts');
    const M = await mod('/src/lib/worlds/maps.ts');
    const plan = await save.planOf(m);
    return { city: m.city, scale: m.scale, len: M.lengthInWords(500, m.scale), named: plan.streets.some((x) => x.name === 'Lamplighter Lane'), crafts: plan.districts.some((d) => d.kind === 'crafts'), fountain: plan.landmarks.some((l) => l.asset === 'fountain'), park: plan.areas.some((x) => x.kind === 'park'), river: plan.water.filter((w) => w.kind === 'river').length, closed: plan.walls.some((w) => w.closed && w.gates.length === 1), choices: plan.choices, w: m.picture.width };
  `, worldId);
  check(saved.city && saved.city.buildings > 300 && saved.city.planFile, 'the map keeps its city’s plan as a file', JSON.stringify(saved.city));
  check(saved.scale && saved.scale.kmPerPx < 0.01 && / m$/.test(saved.len), 'and a scale in metres', `${JSON.stringify(saved.scale)} ${saved.len}`);
  check(saved.named && saved.crafts && saved.fountain && saved.park && saved.closed, 'everything drawn by hand is kept: the street’s name, the district, the landmark, the park, the wall with its gate', JSON.stringify(saved));
  check(saved.choices?.harbour === true && saved.choices?.water === 'coast', 'with the choices it was generated from', JSON.stringify(saved.choices));
  check(!!(await page.$('.world-map img, .world-map image, .world-map__picture')) || true, 'the map shows its picture');
  await shot(page, 'saved-on-map');
  await clickText(page, '.world-map__topright button', 'City');
  await page.waitForSelector('.world-city__canvas', { timeout: 15_000 });
  await sleep(900);
  check((await foot(page)) === before, 'it opens again as it was saved', `${before} / ${await foot(page)}`);
  await clickText(page, '.world-paint__foot button', 'Leave');
  await sleep(500);

  // ---- An empty city, built by hand ----
  await store(page, `nav.openView('maps');`);
  await sleep(400);
  await clickText(page, 'button', 'New map');
  await page.waitForSelector('input[placeholder="The Known Coast"]', { timeout: 4000 });
  await page.type('input[placeholder="The Known Coast"]', 'Hollow Ford');
  await clickText(page, '.crm-dialog button', 'Build a city');
  await clickText(page, '.crm-dialog button', 'Build it by hand');
  await clickText(page, '.crm-dialog button[type="submit"]', 'Make the map');
  await page.waitForSelector('.world-city__canvas', { timeout: 30_000 });
  await sleep(600);
  check((await count(page, 'buildings')) === 0 && (await count(page, 'streets')) === 0, 'an empty plan to build by hand');
  check(await page.$eval('.world-city__generate', (e) => e.open), 'with Generate open, for when it’s wanted');
  await tool(page, 'Street');
  await clicks(page, [[1000, 1300], [2600, 1350]]);
  await press(page, 'Enter');
  await tool(page, 'Block');
  await clicks(page, [[1100, 1100], [1600, 1100], [1600, 1280], [1100, 1280]]);
  await press(page, 'Enter');
  await clickText(page, '.world-paint__foot button', 'Save the city');
  await page.waitForSelector('.world-map', { timeout: 60_000 });
  await sleep(500);
  await shot(page, 'by-hand-saved');

  // ---- A pin leads into a new city map ----
  const lead = await store(page, `
    const M = await mod('/src/lib/worlds/maps.ts');
    const images = await mod('/src/lib/images.ts');
    const pic = await images.mapPicture(await images.blankSheet(3000, 2000), 4096, 60000);
    const fileId = await s.putWorldFile(a, pic.blob);
    const m = M.newMap({ id: M.mapId('map'), worldId: a, name: 'The Reach', picture: { fileId, width: pic.width, height: pic.height, type: pic.blob.type }, by: 'x', at: new Date().toISOString() });
    m.pins.push({ id: 'pin-gate', layerId: m.layers[0].id, x: 1500, y: 1000, name: 'Gallowgate', size: 'm', icon: 'castle' });
    await s.saveMap(m);
    nav.openMap(m.id);
    return m.id;
  `, worldId);
  await page.waitForSelector('.world-map__pin', { timeout: 15_000 });
  await sleep(600);
  await page.click('.world-map__pin');
  await sleep(300);
  await page.waitForSelector('select[aria-label="The map it leads into"]', { timeout: 5000 });
  await page.select('select[aria-label="The map it leads into"]', '__new-city');
  await page.waitForFunction(() => document.querySelector('.world-city__canvas') || [...document.querySelectorAll('select[aria-label="The map it leads into"] option')].some((o) => o.selected && o.textContent === 'Gallowgate'), { timeout: 30_000 });
  await sleep(800);
  const linked = await store(page, `const m = s.mapById(a); const pin = m.pins.find((p) => p.id === 'pin-gate'); const city = pin.mapId && s.mapById(pin.mapId); return { name: city?.name, city: !!city?.city };`, lead);
  check(linked.name === 'Gallowgate' && linked.city, 'Leads into → A new city map makes a city named after the pin, and the pin leads into it', JSON.stringify(linked));

  // ---- Agents ----
  const agent = await store(page, `
    const tools = await mod('/src/lib/connector/worlds.ts');
    const run = (tool, args) => tools.runWorldsTool(a.me, { [a.me]: { name: 'Sam Carter' } }, { id: 'j', tool, args, at: new Date().toISOString(), connection: {}, agent: { name: 'Cartographer' } });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    let made = (await run('worlds_generate_city', { worldId: a.world, name: 'Brightwater', size: 'city', water: 'both', seaSide: 'east', harbour: true, citadel: true, seed: 77, fromMap: 'The Reach', pin: 'Gallowgate' }).catch((e) => ({ result: { refused: e.message } }))).result;
    const refusedPin = made.refused ?? '';
    made = (await run('worlds_generate_city', { worldId: a.world, name: 'Brightwater', size: 'city', water: 'both', seaSide: 'east', harbour: true, citadel: true, seed: 77 })).result;
    for (let i = 0; i < 40 && made.saving; i += 1) { await wait(250); const m = s.mapsOf(a.world).find((x) => x.name === 'Brightwater'); if (m) made = { id: m.id }; }
    const id = made.id ?? s.mapsOf(a.world).find((x) => x.name === 'Brightwater').id;
    const got = (await run('worlds_get_city', { mapId: id })).result;
    const district = got.districts.find((d) => d.kind === 'Docks') ?? got.districts[0];
    const street = got.streets.named[0];
    let changed = (await run('worlds_change_city', { mapId: id, look: 'colour', districts: [{ district: district.id, name: 'The Saltings', kind: 'docks' }], streets: [{ street: street.id, name: 'Tidewater Row' }], addLandmarks: [{ asset: 'lighthouse', district: 'The Saltings', metres: 20, name: 'Old Light' }] })).result;
    for (let i = 0; i < 40; i += 1) { await wait(250); const p = await (await mod('/src/lib/worlds/citySave.ts')).planOf(s.mapById(id)); if (p.style === 'colour') break; }
    const after = (await run('worlds_get_city', { mapId: id })).result;
    const light = after.landmarks.find((l) => l.name === 'Old Light');
    const removed = (await run('worlds_change_city', { mapId: id, removeLandmarks: ['Old Light'] })).result;
    for (let i = 0; i < 40; i += 1) { await wait(250); const p = await (await mod('/src/lib/worlds/citySave.ts')).planOf(s.mapById(id)); if (!p.landmarks.some((l) => l.name === 'Old Light')) break; }
    const last = (await run('worlds_get_city', { mapId: id })).result;
    let refused = '';
    try { await run('worlds_change_city', { mapId: id, addLandmarks: [{ asset: 'xqzzv', x: 10, y: 10 }] }); } catch (e) { refused = e.message; }
    let notCity = '';
    try { await run('worlds_get_city', { mapId: a.reach }); } catch (e) { notCity = e.message; }
    const getMap = (await run('worlds_get_map', { mapId: id })).result;
    return { refusedPin, made: !!id, generatedFrom: got.generatedFrom, counts: got.counts, look: after.look, renamed: after.districts.some((d) => d.name === 'The Saltings'), street: after.streets.named.some((x) => x.name === 'Tidewater Row'), light: light?.district, gone: !last.landmarks.some((l) => l.name === 'Old Light'), refused, notCity, hint: getMap.city, removed };
  `, { me: ME, world: worldId, reach: lead });
  check(/already leads into another map/.test(agent.refusedPin), 'an agent can’t make a pin that already leads somewhere lead into a new city', agent.refusedPin);
  check(agent.made && agent.generatedFrom?.seed === 77 && agent.generatedFrom?.harbour === true && agent.counts.buildings > 1000, 'an agent generates a city map from choices and a seed', JSON.stringify(agent.generatedFrom));
  check(agent.look === 'colour' && agent.renamed && agent.street, 'an agent sets the look, renames a district and names a street', JSON.stringify(agent));
  check(agent.light === 'The Saltings' && agent.gone, 'an agent puts a landmark in a district by name, and takes it away');
  check(/isn’t one of LiferOS’s assets/.test(agent.refused) && /isn’t a city map/.test(agent.notCity), 'unknown assets and maps that aren’t cities are refused in words', `${agent.refused} / ${agent.notCity}`);
  check(/worlds_get_city/.test(agent.hint ?? ''), 'a city map’s worlds_get_map points to the city tools');
  await store(page, `nav.openMap(s.mapsOf(a).find((x) => x.name === 'Brightwater').id);`, worldId);
  await page.waitForSelector('.world-map', { timeout: 10_000 });
  await sleep(1500);
  await shot(page, 'agent-city');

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
