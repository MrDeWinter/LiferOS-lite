// Space maps (Stage 13, 2026-11-26) in real Chrome, on a UI-only LiferOS this test starts itself on port 5178 (the
// installed app keeps 5175): New map → Space → a galaxy with star systems scattered and joined by hyperlanes; the sky
// editor (the galaxy's shape, arms and Again, a nebula painted and rubbed out, a star system put down, more scattered and
// joined); saving (the picture, star pins, lanes, a scale in light-years, the world's speeds for space); the map stage's
// Lanes tool and a lane's inspector; a star system's Leads into → A new star system map; the system editor (to scale,
// a moon added round a world, a body moved round its orbit, Generate again); bodies as pins that keep their cards; a
// world's Leads into → A new painted map; and every agent tool for space. Any error the page throws fails the test.
// Run: npm run test:worlds:space. Pictures in tests/.out/worlds/space.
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
const shots = outDir('worlds', 'space');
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
  userDataDir: (fs.rmSync(profileDir('worlds-space'), { recursive: true, force: true }), profileDir('worlds-space')),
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
/** A point of the sky on the screen, with it fitted. */
async function screen(page, px, py) {
  return page.evaluate(
    (x, y, w, h) => {
      const r = document.querySelector('.world-sky__canvas').getBoundingClientRect();
      const k = Math.min((r.width - 32) / w, (r.height - 32) / h);
      return { x: r.left + (r.width - w * k) / 2 + x * k, y: r.top + (r.height - h * k) / 2 + y * k };
    },
    px,
    py,
    W,
    H,
  );
}
async function drag(page, points) {
  const a = await screen(page, ...points[0]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let i = 1; i < points.length; i += 1) {
    const p = await screen(page, ...points[i - 1]);
    const q = await screen(page, ...points[i]);
    for (let s = 1; s <= 8; s += 1) await page.mouse.move(p.x + ((q.x - p.x) * s) / 8, p.y + ((q.y - p.y) * s) / 8);
  }
  await page.mouse.up();
  await sleep(300);
}
const foot = (page) => page.$eval('.world-sky__counts', (e) => e.textContent);
const num = async (page, what) => Number(new RegExp(`(\\d+) ${what}`).exec(await foot(page))?.[1] ?? -1);
const tool = async (page, label) => {
  await clickText(page, '.world-paint__tool', label);
  await sleep(100);
};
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
/** Clicks a pin of the map stage by its id. */
async function clickPin(page, id) {
  const box = await page.evaluate((pid) => {
    const el = document.querySelector(`.world-map__pin[data-id="${pid}"] .world-map__pin-face`) ?? document.querySelector(`[data-hit="pin"][data-id="${pid}"]`);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, id);
  if (!box) throw new Error(`No pin ${id} on screen`);
  await page.mouse.click(box.x, box.y);
  await sleep(250);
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
  const worldId = await store(page, `const w = await s.createWorld({ name: 'Starfall', genre: 'scifi' }); nav.openWorld(w.id); nav.openView('maps'); return w.id;`);
  await page.waitForFunction(() => document.body.textContent.includes('Bring in a map'), { timeout: 10_000 });

  // ---- New map → Space → a galaxy ----
  await clickText(page, 'button', 'New map');
  await page.waitForSelector('input[placeholder="The Known Coast"]', { timeout: 4000 });
  await page.type('input[placeholder="The Known Coast"]', 'The Drift');
  await clickText(page, '.crm-dialog button', 'Space');
  await sleep(150);
  await clickText(page, '.crm-dialog [aria-label="How many star systems"] button', '40');
  await clickText(page, '.crm-dialog button[type="submit"]', 'Make the map');
  await page.waitForSelector('.world-sky__canvas', { timeout: 40_000 });
  await sleep(1500);
  check((await num(page, 'star systems')) === 40 && (await num(page, 'lanes')) >= 39, 'a new galaxy opens in the sky editor with its star systems joined by hyperlanes', await foot(page));
  check(/about 120,000 ly across/.test(await foot(page)), 'and its span in light-years', await foot(page));
  await shot(page, 'galaxy-new');

  // ---- The galaxy ----
  await page.select('select[aria-label="The galaxy’s shape"]', 'barred');
  await setRange(page, 'How many arms', 2);
  const seed1 = await page.$eval('.world-sky .t-footnote', () => [...document.querySelectorAll('.world-sky .t-footnote')].map((e) => e.textContent).find((t) => /^Seed /.test(t)));
  await clickText(page, '.world-paint__side button', 'Again');
  await sleep(900);
  const seed2 = [...(await page.$$eval('.world-sky .t-footnote', (els) => els.map((e) => e.textContent)))].find((t) => /^Seed /.test(t));
  check(seed1 !== seed2, 'Again gives the galaxy a new seed', `${seed1} → ${seed2}`);
  await shot(page, 'galaxy-barred');

  // ---- A nebula, painted and rubbed out ----
  await tool(page, 'Nebula');
  await drag(page, [[600, 600], [1000, 700], [1400, 600]]);
  check((await num(page, 'nebulae')) === 1, 'a nebula is painted', await foot(page));
  await tool(page, 'Rub out nebulae');
  await setRange(page, 'Brush size', 800);
  await drag(page, [[500, 600], [1500, 650]]);
  await sleep(300);
  check((await num(page, 'nebulae')) === 0, 'and rubbed out', await foot(page));
  await page.keyboard.down('Control');
  await page.keyboard.press('z');
  await page.keyboard.up('Control');
  await sleep(300);
  check((await num(page, 'nebulae')) === 1, 'undo brings it back');
  await tool(page, 'Nebula');
  await clickText(page, '[aria-label="The nebula’s colour"] button', '').catch(() => undefined);
  await drag(page, [[2400, 1800], [2900, 2000]]);

  // ---- Star systems ----
  await tool(page, 'Star system');
  const sp = await screen(page, 300, 2400);
  await page.mouse.click(sp.x, sp.y);
  await sleep(200);
  check((await num(page, 'star systems')) === 41, 'a star system is put down where you click');
  await setRange(page, 'How many to scatter', 10);
  await clickText(page, '.world-paint__side button', 'Scatter 10 systems');
  await sleep(200);
  check((await num(page, 'star systems')) === 51, 'ten more are scattered');
  const lanes0 = await num(page, 'lanes');
  await clickText(page, '.world-paint__side button', 'Join them with hyperlanes');
  await sleep(200);
  check((await num(page, 'lanes')) > lanes0, 'and joined to the others', await foot(page));
  await sleep(700);
  await shot(page, 'galaxy-edited');

  // ---- Saving ----
  await clickText(page, '.world-paint__foot button', 'Save the sky');
  await page.waitForSelector('.world-map', { timeout: 60_000 });
  await sleep(1000);
  const saved = await store(page, `
    const m = s.mapsOf(a).find((x) => x.name === 'The Drift');
    const M = await mod('/src/lib/worlds/maps.ts');
    const w = s.worldById(a);
    return { kind: m.sky?.kind, shape: m.sky?.galaxy?.shape, arms: m.sky?.galaxy?.arms, nebulae: m.sky?.nebulae.length, stars: m.pins.filter((p) => p.star).length, lanes: (m.lanes ?? []).length, unit: m.scale?.unit, across: M.lengthInWords(m.picture.width, m.scale), speeds: (w.travel ?? []).map((x) => x.id), id: m.id };
  `, worldId);
  check(saved.kind === 'galaxy' && saved.shape === 'barred' && saved.arms === 2 && saved.nebulae === 2, 'the sky is kept', JSON.stringify(saved));
  check(saved.stars === 51 && saved.lanes > 40, 'with its star systems as pins and its lanes');
  check(saved.unit === 'ly' && /120,000 ly/.test(saved.across), 'and a scale in light-years', saved.across);
  check(saved.speeds.includes('jump') && saved.speeds.includes('sublight') && saved.speeds.includes('foot'), 'the world gets speeds for space beside its others', saved.speeds.join());
  check((await page.$$('.world-map__pin-face[data-star]')).length > 5, 'star systems show as their stars on the map');
  check((await page.$$('.world-map__lane')).length > 40, 'and lanes between them');
  await shot(page, 'galaxy-on-map');

  // ---- Lanes by hand, on a small sector ----
  const sector = await store(page, `
    const sp = await mod('/src/lib/worlds/spaceSave.ts');
    const m = await sp.newSpaceMap({ worldId: a, name: 'Kessel Reach', kind: 'galaxy', span: 'sector', systems: 0, by: 'x' });
    const pins = [['p-one', 'Aldra', 800, 800, 'yellow'], ['p-two', 'Brannoch', 2600, 900, 'red'], ['p-three', 'Cyrene', 1700, 1500, 'blue']].map(([id, name, x, y, star]) => ({ id, name, x, y, star, size: 'm', layerId: m.layers[0].id }));
    await s.saveMap({ ...s.mapById(m.id), pins });
    nav.openMap(m.id);
    return m.id;
  `, worldId);
  await page.waitForSelector('.world-map__pin', { timeout: 15_000 });
  await sleep(800);
  await page.keyboard.press('l');
  await sleep(200);
  check(!!(await page.$('.world-map__lanehint')), 'Routes (L) says how to draw one');
  // A route ends where its last pin is clicked again, so each lane is pin, pin, the same pin again.
  for (const [a, b] of [['p-one', 'p-two'], ['p-two', 'p-three']]) {
    await clickPin(page, a);
    await clickPin(page, b);
    await sleep(500);
    await clickPin(page, b);
    await sleep(500);
    // The finished route is chosen and its inspector opens; Escape closes it so the next pins are clear.
    await page.keyboard.press('Escape');
    await sleep(200);
  }
  await sleep(300);
  const handLanes = await store(page, `return (s.mapById(a).lanes ?? []).map((l) => l.from + '>' + l.to + ':' + l.kind);`, sector);
  check(handLanes.length === 2 && handLanes.includes('p-one>p-two:hyperlane') && handLanes.includes('p-two>p-three:hyperlane'), 'a lane from pin to pin, and another from there', handLanes.join());
  await page.keyboard.press('Escape');
  await page.keyboard.press('v');
  await sleep(150);
  const mid = await page.evaluate(() => {
    const a = document.querySelector('.world-map__pin[data-id="p-two"] .world-map__pin-face').getBoundingClientRect();
    const b = document.querySelector('.world-map__pin[data-id="p-three"] .world-map__pin-face').getBoundingClientRect();
    return { x: (a.left + a.right + b.left + b.right) / 4, y: (a.top + a.bottom + b.top + b.bottom) / 4 };
  });
  await page.mouse.click(mid.x, mid.y);
  await sleep(300);
  check(!!(await page.$('select[aria-label="Kind of route"]')), 'a click on a lane chooses it');
  check(/ \d[\d,.]* ly/.test(await page.$eval('.world-map__inspector', (e) => e.textContent)), 'and says how long it is in light-years');
  await page.select('select[aria-label="Kind of route"]', 'trade');
  await sleep(300);
  check((await store(page, `return s.mapById(a).lanes.find((l) => l.to === 'p-three').kind;`, sector)) === 'trade', 'its kind is changed');
  await shot(page, 'sector-lanes');
  await clickText(page, '.world-map__inspector button', 'Take it away');
  await sleep(300);
  check((await store(page, `return s.mapById(a).lanes.length;`, sector)) === 1, 'and it’s taken away');

  // ---- A star system's own map ----
  await clickPin(page, 'p-one');
  await page.waitForSelector('select[aria-label="The map it leads into"]', { timeout: 5000 });
  check(await page.$eval('select[aria-label="Its star"]', (e) => e.value) === 'yellow', 'a star system’s pin says its star');
  await page.select('select[aria-label="The map it leads into"]', '__new-system');
  await page.waitForFunction((id) => true, { timeout: 2000 }, sector);
  let systemId = null;
  for (let i = 0; i < 40 && !systemId; i += 1) {
    await sleep(250);
    systemId = await store(page, `return s.mapById(a).pins.find((p) => p.id === 'p-one').mapId ?? null;`, sector);
  }
  const sys1 = await store(page, `const m = s.mapById(a); return { name: m.name, kind: m.sky?.kind, star: m.sky?.system?.bodies.find((b) => b.kind === 'star'), bodies: m.sky?.system?.bodies.length, pins: m.pins.filter((p) => p.body).length };`, systemId);
  check(sys1.name === 'Aldra' && sys1.kind === 'system' && sys1.star?.star === 'yellow' && sys1.star?.name === 'Aldra', 'Leads into → A new star system map makes the star’s own system, named after it', JSON.stringify(sys1));
  check(sys1.bodies > 2 && sys1.pins === sys1.bodies, 'with a pin for each body');
  await store(page, `nav.openMap(a);`, systemId);
  await page.waitForSelector('.world-map', { timeout: 10_000 });
  await sleep(800);
  await shot(page, 'system-on-map');
  await clickText(page, '.world-map__topright button', 'System');
  await page.waitForSelector('.world-sky__canvas', { timeout: 15_000 });
  await sleep(800);
  const bodies0 = await num(page, 'bodies');
  await clickText(page, '[aria-label="How it’s spaced"] button', 'To scale');
  await sleep(300);
  check(/to scale/.test(await foot(page)) && /AU across/.test(await foot(page)), 'to scale, the system has a scale in AU', await foot(page));
  // Choose the first world, then add a moon round it.
  const firstWorld = await page.$$eval('.world-sky__bodies li', (els) => els.findIndex((e) => e.querySelector('select[aria-label$="how it looks"]')));
  await (await page.$$('.world-sky__bodies li'))[firstWorld].click();
  await clickText(page, '.world-sky__add button', 'Moon');
  await sleep(300);
  check((await num(page, 'bodies')) === bodies0 + 1, 'a moon is added');
  const moonAround = await page.$$eval('.world-sky__bodies li', (els) => els[els.length - 1].querySelector('select[aria-label$="goes round"]').value);
  check(moonAround !== '', 'round the chosen world', moonAround);
  await setRange(page, `${await page.$$eval('.world-sky__bodies li input[aria-label$=": its name"]', (els) => els[els.length - 1].value)}: where on its orbit`, 45);
  await sleep(600);
  await shot(page, 'system-editor');
  await clickText(page, '.world-paint__foot button', 'Save the sky');
  await page.waitForSelector('.world-map', { timeout: 60_000 });
  await sleep(800);
  const sys2 = await store(page, `const m = s.mapById(a); const moon = m.sky.system.bodies[m.sky.system.bodies.length - 1]; return { spacing: m.sky.system.spacing, unit: m.scale?.unit, bodies: m.sky.system.bodies.length, pins: m.pins.filter((p) => p.body).length, moon };`, systemId);
  check(sys2.spacing === 'scale' && sys2.unit === 'au' && sys2.bodies === bodies0 + 1 && sys2.pins === sys2.bodies, 'saved: to scale in AU, a pin for every body', JSON.stringify(sys2));
  check(sys2.moon.kind === 'moon' && sys2.moon.angle === 45 && sys2.moon.around, 'the moon goes round its world where it was put');

  // ---- A world's own painted map; body pins keep their cards ----
  const planetPin = await store(page, `const m = s.mapById(a); const b = m.sky.system.bodies.filter((x) => x.kind === 'planet' && !x.around).sort((x, y) => y.au - x.au)[0]; return m.pins.find((p) => p.body === b.id).id;`, systemId);
  // The outermost planet can be off screen (systems are generated from a random seed): the map goes to it, choosing it.
  await store(page, `nav.openMap(a.map, { focus: a.pin });`, { map: systemId, pin: planetPin });
  await page.waitForSelector('select[aria-label="The map it leads into"]', { timeout: 5000 });
  check(/goes round on its orbit/.test(await page.$eval('.world-map__inspector', (e) => e.textContent)), 'a body’s pin says it goes round on its orbit');
  await page.select('select[aria-label="The map it leads into"]', '__new-planet');
  let planetMap = null;
  for (let i = 0; i < 40 && !planetMap; i += 1) {
    await sleep(250);
    planetMap = await store(page, `return s.mapById(a).pins.find((p) => p.id === b).mapId ?? null;`.replace('b)', `'${planetPin}')`), systemId);
  }
  const pm = await store(page, `const m = s.mapById(a); return { painted: !!m.painted, around: m.painted?.around };`, planetMap);
  check(pm.painted, 'Leads into → A new painted map makes the world its own painted map', JSON.stringify(pm));
  await store(page, `nav.openMap(a);`, systemId);
  await page.waitForSelector('.world-map', { timeout: 10_000 });
  await sleep(500);
  await clickText(page, '.world-map__topright button', 'System');
  await page.waitForSelector('.world-sky__canvas', { timeout: 15_000 });
  await sleep(500);
  await setRange(page, `${await page.$$eval('.world-sky__bodies li input[aria-label$=": its name"]', (els) => els[els.length - 1].value)}: where on its orbit`, 200);
  await clickText(page, '.world-paint__foot button', 'Save the sky');
  await page.waitForSelector('.world-map', { timeout: 60_000 });
  await sleep(500);
  check((await store(page, `return s.mapById(a).pins.find((p) => p.id === '${planetPin}')?.mapId ?? null;`, systemId)) === planetMap, 'a body’s pin keeps the map it leads into when the system is saved again');

  // ---- Every shape, drawn ----
  const looks = await store(page, `
    const R = await mod('/src/lib/worlds/spaceRender.ts');
    const S = await mod('/src/lib/worlds/space.ts');
    const out = {};
    for (const shape of S.GALAXY_SHAPES) out[shape.id] = R.renderSky({ ...S.newSky('galaxy', 11), galaxy: S.cleanGalaxy({ shape: shape.id }), nebulae: [{ id: 'n', color: '#ff5ca8', opacity: 0.6, puffs: [[1800, 1300, 400], [2100, 1400, 300]] }] }, 3600, 2700, 0.3).toDataURL('image/jpeg', 0.8);
    out.system = R.renderSky({ ...S.newSky('system', 4), system: S.generateSystem({ star: 'red-giant', seed: 4, planets: 9 }) }, 3600, 2700, 0.3).toDataURL('image/jpeg', 0.8);
    return out;
  `, worldId);
  for (const [id, url] of Object.entries(looks)) fs.writeFileSync(path.join(shots, `sky-${id}.jpg`), Buffer.from(url.split(',')[1], 'base64'));
  check(Object.keys(looks).length === 7 && new Set(Object.values(looks)).size === 7, 'every galaxy shape and a system draw their own sky');

  // ---- Agents ----
  const agent = await store(page, `
    const tools = await mod('/src/lib/connector/worlds.ts');
    const run = (tool, args) => tools.runWorldsTool(a.me, { [a.me]: { name: 'Sam Carter' } }, { id: 'j', tool, args, at: new Date().toISOString(), connection: {}, agent: { name: 'Astrographer' } });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (ok) => { for (let i = 0; i < 60; i += 1) { if (await ok()) return true; await wait(250); } return false; };
    let made = (await run('worlds_make_space_map', { worldId: a.world, name: 'The Verge', kind: 'galaxy', spans: 'galaxy', shape: 'spiral', systems: 20, seed: 8 })).result;
    await until(() => s.mapsOf(a.world).some((m) => m.name === 'The Verge'));
    const verge = s.mapsOf(a.world).find((m) => m.name === 'The Verge');
    const got = (await run('worlds_get_space', { mapId: verge.id })).result;
    const first = got.systems[0].name;
    const addedSys = (await run('worlds_add_star_systems', { mapId: verge.id, systems: [{ name: 'Helion', star: 'blue giant', near: first }, { name: 'Morrow', star: 'red dwarf', x: 300, y: 300 }], scatter: 3 })).result;
    const addedLanes = (await run('worlds_add_lanes', { mapId: verge.id, lanes: [{ from: 'Helion', to: 'Morrow', kind: 'wormhole' }] })).result;
    let refusedStar = '';
    try { await run('worlds_add_star_systems', { mapId: verge.id, systems: [{ name: 'X', star: 'purple sun' }] }); } catch (e) { refusedStar = e.message; }
    const sysMade = (await run('worlds_make_space_map', { worldId: a.world, name: 'Helion System', kind: 'system', planets: 4, seed: 3, fromMap: 'The Verge', pin: 'Helion' })).result;
    await until(() => s.mapsOf(a.world).some((m) => m.name === 'Helion System'));
    const helion = s.mapsOf(a.world).find((m) => m.name === 'Helion System');
    const linked = s.mapById(verge.id).pins.find((p) => p.name === 'Helion').mapId === helion.id;
    const sysGot = (await run('worlds_get_space', { mapId: helion.id })).result;
    const planet = sysGot.bodies.find((b) => b.kind === 'Planet').name;
    await run('worlds_add_bodies', { mapId: helion.id, bodies: [{ name: 'Vashti', kind: 'planet', looks: 'ocean', au: 1.1, angle: 30 }, { name: 'Little Vash', kind: 'moon', around: 'Vashti' }] });
    await until(() => s.mapById(helion.id).sky.system.bodies.some((b) => b.name === 'Little Vash'));
    await run('worlds_change_space', { mapId: helion.id, spacing: 'scale', changeBodies: [{ body: 'Vashti', looks: 'earth-like' }], removeBodies: [planet] });
    await until(() => s.mapById(helion.id).sky.system.spacing === 'scale');
    const after = (await run('worlds_get_space', { mapId: helion.id })).result;
    const vashtiPin = s.mapById(helion.id).pins.find((p) => p.name === 'Vashti');
    const lane = s.mapById(verge.id).lanes.find((l) => l.kind === 'wormhole');
    await run('worlds_change_space', { mapId: verge.id, removeLanes: [{ from: 'Helion', to: 'Morrow' }], across: 50000 });
    await until(() => !s.mapById(verge.id).lanes.some((l) => l.kind === 'wormhole'));
    const vergeAfter = (await run('worlds_get_space', { mapId: verge.id })).result;
    let wrongMap = '';
    try { await run('worlds_add_bodies', { mapId: verge.id, bodies: [{ name: 'Nope', kind: 'planet' }] }); } catch (e) { wrongMap = e.message; }
    const hint = (await run('worlds_get_map', { mapId: helion.id })).result.space;
    return { systems: got.systems.length, lanes: got.lanes.length, addedSys: addedSys.added.length, wormhole: addedLanes.added[0]?.kind, laneLength: addedLanes.added[0]?.length, refusedStar, linked, sysStar: sysGot.bodies.find((b) => b.kind === 'Star')?.star, sysName: sysGot.bodies.find((b) => b.kind === 'Star')?.name, after, vashti: vashtiPin?.asset, gone: !after.bodies.some((b) => b.name === planet), moonRound: after.bodies.find((b) => b.name === 'Little Vash')?.goesRound, laneGone: !!lane && vergeAfter.lanes.every((l) => l.kind !== 'Wormhole'), spans: vergeAfter.spans, wrongMap, hint };
  `, { me: ME, world: worldId });
  check(agent.systems === 20 && agent.lanes >= 19, 'an agent makes a galaxy with its systems and lanes, and reads it', JSON.stringify({ s: agent.systems, l: agent.lanes }));
  check(agent.addedSys === 5 && agent.wormhole === 'Wormhole' && / ly$/.test(agent.laneLength ?? ''), 'an agent adds star systems (named, near another, at a place, scattered) and a lane between two by name', JSON.stringify({ a: agent.addedSys, w: agent.wormhole, l: agent.laneLength }));
  check(/isn’t a kind of star/.test(agent.refusedStar), 'an unknown star is refused in words', agent.refusedStar);
  check(agent.linked && agent.sysStar === 'Blue giant' && agent.sysName === 'Helion', 'an agent makes a system from a star system’s pin, with its star and name, and the pin leads into it', JSON.stringify({ l: agent.linked, s: agent.sysStar, n: agent.sysName }));
  check(agent.moonRound === 'Vashti' && agent.vashti === 'earthlike' && agent.gone && /to scale/.test(agent.after.spacing), 'an agent adds a world and its moon by name, changes and takes away bodies, and spaces it to scale', JSON.stringify({ m: agent.moonRound, v: agent.vashti, g: agent.gone, s: agent.after.spacing }));
  check(agent.laneGone && /50,000 light-years/.test(agent.spans ?? ''), 'an agent takes a lane away and sets the span', `${agent.laneGone} ${agent.spans}`);
  check(/galaxy/.test(agent.wrongMap) && /worlds_get_space/.test(agent.hint ?? ''), 'bodies only go in a system, and worlds_get_map points to the space tools', `${agent.wrongMap} / ${agent.hint}`);
  await store(page, `nav.openMap(s.mapsOf(a).find((x) => x.name === 'The Verge').id);`, worldId);
  await page.waitForSelector('.world-map', { timeout: 10_000 });
  await sleep(1500);
  await shot(page, 'agent-galaxy');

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
