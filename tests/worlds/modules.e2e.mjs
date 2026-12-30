// Worlds as modules in pages, and floors kept together (Stage 24, 2026-11-28), in real Chrome on a UI-only LiferOS
// this test starts itself on port 5178 (the installed app keeps 5175): a building's floors grouped in the world's
// sidebar and the Maps tab; on a site's preview, a placed thing clicked to read what's inside, stairs taken to the
// next floor, the floors beside the map, and a pin leading into the building; then a world put in an ordinary page
// with "/" → World, shown as a map that goes between its floors in place, changed to its cards, a card opened beside
// it, a change in the world showing at once, and agents reading it as a line of Markdown. Any error the page throws
// fails the test. Run: npm run test:worlds:modules. Pictures in tests/.out/worlds/modules.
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
const shots = outDir('worlds', 'modules');
const server = await createServer({
  configFile: false,
  root: ROOT,
  plugins: [react(), tailwindcss(), gevShellPlugin(), gevContainerUnitsPlugin()],
  resolve: { alias: { '@': path.join(ROOT, 'src') } },
  optimizeDeps: { entries: ['index.html', 'world.html'], exclude: ['@huggingface/transformers', 'kokoro-js'] },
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
  userDataDir: (fs.rmSync(profileDir('worlds-modules'), { recursive: true, force: true }), profileDir('worlds-modules')),
  args: ['--no-first-run', '--no-default-browser-check'],
});

const errors = [];
const shot = (page, name) => page.screenshot({ path: path.join(shots, `${name}.png`) });
const textOf = (where, sel) => where.$eval(sel, (e) => e.textContent ?? '').catch(() => '');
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
async function waitFor(page, run, arg, ok, tries = 40) {
  let v;
  for (let i = 0; i < tries; i += 1) {
    v = await store(page, run, arg);
    if (ok(v)) return v;
    await sleep(250);
  }
  return v;
}
const previewFrame = async (page) => {
  for (let i = 0; i < 60; i += 1) {
    const f = page.frames().find((x) => x.url().includes('/world.html?preview='));
    if (f && (await f.$('.site-title').catch(() => null))) return f;
    await sleep(250);
  }
  throw new Error('The preview never showed the site');
};
/** Clicks the middle of the first element matching `sel` in a frame (the preview), by the mouse. */
async function clickIn(page, frame, sel) {
  const el = await frame.waitForSelector(sel, { timeout: 8000 });
  const box = await el.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 960, deviceScaleFactor: 1 });
  const cdp = await page.createCDPSession();
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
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

  // ---- A world with a building of two floors, a chest with a letter in it, and a town whose pin leads in ----
  const setup = await store(page, `
    const M = await mod('/src/lib/worlds/maps.ts');
    const FS = await mod('/src/lib/worlds/floorSave.ts');
    const images = await mod('/src/lib/images.ts');
    const w = await s.createWorld({ name: 'Andyverse', genre: 'modern' });
    const type = s.worldById(w.id).types[0].id;
    const alex = await s.saveCard({ id: 'card-alex', worldId: w.id, name: 'Captain Alex', typeId: type, html: '<p>Runs the HQ with Mira.</p>', aliases: [], values: {} });
    await s.saveCard({ id: 'card-mira', worldId: w.id, name: 'Mira Vell', typeId: type, html: '<p>A smuggler.</p>', aliases: ['Mira'], values: {} });
    const ground = await FS.newBuilding({ worldId: w.id, name: 'Andyverse HQ', choices: { upper: 1, cellar: false, furnish: false }, by: 'x' });
    const floors = FS.storeysOfBuilding(w.id, ground.floor.building);
    const first = floors.find((m) => m.floor.storey === 1);
    const layer = ground.layers[0].id;
    const W = ground.picture.width, H = ground.picture.height;
    await s.changeMap(ground.id, (m) => ({ ...m, decorations: [...(m.decorations ?? []),
      { id: 'deco-chest', layerId: layer, asset: 'chest', x: Math.round(W * 0.3), y: Math.round(H * 0.5), size: Math.round(W * 0.06), rotation: 0, opacity: 1, name: 'The chest', inside: [{ id: 'n1', kind: 'letter', title: 'Invitation', text: 'Come at dawn.', show: 'shown' }] },
    ] }));
    const at = new Date().toISOString();
    const pic = await images.mapPicture(await images.blankSheet(2000, 1400), 4096, 60000);
    const fileId = await s.putWorldFile(w.id, pic.blob);
    const town = M.newMap({ id: M.mapId('map'), worldId: w.id, name: 'Malmö', picture: { fileId, width: pic.width, height: pic.height, type: pic.blob.type }, by: 'x', at });
    await s.saveMap({ ...town, pins: [{ id: 'pin-hq', layerId: town.layers[0].id, x: 1000, y: 700, name: 'The HQ', mapId: ground.id }] });
    nav.openWorld(w.id);
    const stairs = (s.mapById(ground.id).decorations ?? []).find((d) => d.mapId === first.id);
    return { world: w.id, alex: alex.id, ground: ground.id, first: first.id, town: town.id, stairs: !!stairs };
  `);
  check(setup.stairs, 'the building’s ground floor has stairs up to the first floor');

  // ---- The floors together in the sidebar and the Maps tab ----
  await page.waitForFunction(() => [...document.querySelectorAll('.branched-menu__item')].some((e) => e.textContent.includes('Andyverse HQ')), { timeout: 15_000 });
  const rows = await page.$$eval('.branched-menu__item', (els) => els.map((e) => e.textContent.trim()));
  check(rows.includes('Andyverse HQ') && !rows.some((r) => r.includes('Ground floor')), 'the sidebar shows the building as one row, its floors folded', rows.join(' | '));
  await page.click('[aria-label="Show Andyverse HQ’s floors"]');
  await sleep(400);
  const unfolded = await page.$$eval('.branched-menu__item', (els) => els.map((e) => e.textContent.trim()));
  const top = unfolded.indexOf('First floor');
  check(top > 0 && unfolded[top + 1] === 'Ground floor' && unfolded[top - 1] === 'Andyverse HQ', 'unfolded, its floors are under it, the top one first', unfolded.join(' | '));
  await store(page, `nav.openView('maps');`);
  await page.waitForSelector('.world-mapcard--building', { timeout: 10_000 });
  check((await page.$$('.world-mapcard--building')).length === 1 && (await page.$$('.world-mapcard--building .world-mapcard__floor')).length === 2, 'the Maps tab has one tile for the building with its two floors');
  check((await page.$$eval('.world-mapcard', (els) => els.map((e) => e.textContent))).every((t) => !t.includes('Andyverse HQ: Ground floor')), 'and no tile of its own for each floor');
  await shot(page, 'maps-tab');
  await clickText(page, '.world-mapcard__floor', 'First floor');
  check((await waitFor(page, `return nav.worldsNav().mapId;`, null, (id) => id === setup.first)) === setup.first, 'a floor’s chip opens that floor');

  // ---- On the site's preview: things placed on the map can be used ----
  await page.click('button[title="Publish the world for readers outside LiferOS"]');
  await page.waitForFunction(() => document.body.textContent.includes('Set up a site'), { timeout: 8000 });
  await clickText(page, 'button', 'Set up a site');
  await page.waitForSelector('[role="dialog"]', { timeout: 3000 });
  await clickText(page, 'button[type="submit"]', 'Set it up');
  await page.waitForSelector('.world-site__settings', { timeout: 8000 });
  const frame = await previewFrame(page);
  await frame.click('.site-menu-btn');
  await frame.waitForSelector('.site-drawer .site-nav__building', { timeout: 5000 }).catch(() => null);
  const navs = await frame.$$eval('.site-nav__building, .site-nav__floor', (els) => els.map((e) => e.textContent.trim()));
  check(navs.join(',') === 'Andyverse HQ,First floor,Ground floor', 'the site’s contents list the building and its floors', navs.join(','));
  await frame.click('.site-menu-btn');
  await sleep(300);
  await frame.evaluate((id) => (window.location.hash = `/map/${id}`), setup.ground);
  await frame.waitForSelector('.site-floors a', { timeout: 10_000 });
  check((await frame.$$('.site-floors a')).length === 2 && (await textOf(frame, '.site-floors a[aria-current="page"]')) === 'Ground floor', 'the floors are beside the map, this one marked');
  check((await textOf(frame, '.site-crumbs')).includes('Andyverse HQ'), 'the way back names the building');
  check((await frame.$$('.site-spot-badge')).length >= 2, 'what can be used is marked on the map');
  await sleep(600);
  await clickIn(page, frame, '.site-map__spot[aria-label*="inside"]');
  await frame.waitForSelector('.site-inside', { timeout: 5000 });
  check((await textOf(frame, '.site-inside')).includes('Invitation') && (await textOf(frame, '.site-inside')).includes('Come at dawn.'), 'a click on the chest opens what’s inside it');
  await shot(page, 'preview-inside');
  await frame.click('.site-inside [aria-label="Close"]');
  await sleep(300);
  await clickIn(page, frame, '.site-map__spot[aria-label*="into"]');
  await frame.waitForFunction((id) => window.location.hash === `#/map/${id}`, { timeout: 5000 }, setup.first);
  check(true, 'a click on the stairs goes up to the first floor');
  await frame.waitForSelector('.site-floors a[aria-current="page"]', { timeout: 5000 });
  check((await textOf(frame, '.site-floors a[aria-current="page"]')) === 'First floor', 'and the floors say where you are');
  await clickText(frame, '.site-floors a', 'Ground floor');
  await frame.waitForFunction((id) => window.location.hash === `#/map/${id}`, { timeout: 5000 }, setup.ground);
  check(true, 'the floors beside the map go between them');
  // A drag still moves the map without opening anything.
  const spotBox = await (await frame.$('.site-map__spot[aria-label*="inside"]')).boundingBox();
  await page.mouse.move(spotBox.x + spotBox.width / 2, spotBox.y + spotBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(spotBox.x + 80, spotBox.y + 60, { steps: 6 });
  await page.mouse.up();
  await sleep(300);
  check(!(await frame.$('.site-inside')), 'dragging from a thing moves the map and opens nothing');
  await frame.evaluate((id) => (window.location.hash = `/map/${id}`), setup.town);
  await frame.waitForSelector('.site-pin', { timeout: 8000 });
  await sleep(400);
  await clickIn(page, frame, '.site-pin');
  await frame.waitForFunction((id) => window.location.hash === `#/map/${id}`, { timeout: 5000 }, setup.ground);
  check(true, 'a pin leading into the building goes into it');
  await shot(page, 'preview-floor');

  // ---- A world in an ordinary page ----
  const doc = await page.evaluate(async () => {
    const mod = (name) => import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(name)) ?? name);
    const b = (await mod('/src/lib/workspaceBridge.ts')).workspaceBridge();
    const id = `doc-${Date.now()}`;
    b.addDoc({ id, title: 'Campaign notes', category: 'Notes', updatedAt: new Date().toISOString(), content: '<p>Tonight’s session.</p>', tags: [] });
    await new Promise((r) => setTimeout(r, 300));
    (await mod('/src/lib/worlds/nav.ts')).openWorldsTab('doc');
    b.openPage(id);
    return id;
  });
  await page.waitForSelector('.doc-print-area .ProseMirror', { timeout: 20_000 });
  await sleep(600);
  await page.click('.doc-print-area .ProseMirror');
  await page.keyboard.down('Control');
  await page.keyboard.press('End');
  await page.keyboard.up('Control');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/World');
  await sleep(700);
  await page.keyboard.press('Enter');
  await page.waitForSelector('select[aria-label="Shown as"]', { timeout: 8000 });
  await page.select('select[aria-label="Shown as"]', 'map');
  await page.waitForSelector('select[aria-label="Which map"]', { timeout: 3000 });
  await page.select('select[aria-label="Which map"]', setup.ground);
  await shot(page, 'module-dialog');
  await clickText(page, 'button[type="submit"]', 'Put it in');
  await page.waitForSelector('.doc-print-area .world-module', { timeout: 15_000 });
  await page.waitForSelector('.doc-print-area .world-module .world-map__art image', { timeout: 20_000 });
  check((await textOf(page, '.world-module__head')).includes('Andyverse') && (await textOf(page, '.world-module__head')).includes('A map'), 'the world is in the page, saying which and how');
  check((await page.$$('.world-module__floors button')).length === 2, 'a building’s floors are beside its map in the page too');
  await shot(page, 'module-map');
  await clickText(page, '.world-module__floors button', 'First floor');
  await page.waitForFunction(() => document.querySelector('.world-module__floors button[aria-pressed="true"]')?.textContent === 'First floor', { timeout: 5000 });
  check(!!(await page.$('.world-module__mapbar button')), 'the first floor shows in place, with the way back');
  check((await store(page, `return nav.worldsNav().tab;`)) === 'doc', 'and the page stays open');
  const saved = await page.evaluate(async (id) => {
    const mod = (name) => import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(name)) ?? name);
    const b = (await mod('/src/lib/workspaceBridge.ts')).workspaceBridge();
    for (let i = 0; i < 40; i += 1) {
      const content = b.documents().find((d) => d.id === id)?.content ?? '';
      if (content.includes('data-world-module')) return content;
      await new Promise((r) => setTimeout(r, 250));
    }
    return b.documents().find((d) => d.id === id)?.content ?? '';
  }, doc);
  check(saved.includes(`data-world-module="${setup.world}"`) && saved.includes('data-show="map"') && saved.includes('🌍 Andyverse: the map'), 'the page keeps the world as a block, with its words for exports', saved.slice(0, 400));

  // Shown as its cards instead; a card opened beside it.
  await clickText(page, '.world-module__head button', 'Change');
  await page.waitForSelector('select[aria-label="Shown as"]', { timeout: 5000 });
  await page.select('select[aria-label="Shown as"]', 'cards');
  await clickText(page, 'button[type="submit"]', 'Save');
  await page.waitForSelector('.world-module__tile', { timeout: 8000 });
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 5000 });
  await sleep(300);
  check((await page.$$('.world-module__tile')).length === 2, 'shown as its cards: a tile each');
  await clickText(page, '.world-module__tile', 'Captain Alex');
  await page.waitForSelector('.world-module__peek', { timeout: 5000 });
  check((await textOf(page, '.world-module__peek')).includes('Runs the HQ'), 'a card opens beside it, with its text');
  await clickText(page, '.world-module__peek .world-module__text a', 'Mira');
  await page.waitForFunction(() => document.querySelector('.world-module__peek h3')?.textContent === 'Mira Vell', { timeout: 5000 });
  check(true, 'a card named in the text opens in its place');
  await shot(page, 'module-cards');
  await page.keyboard.press('Escape');
  await sleep(200);

  // Live: a change in the world shows in the page at once.
  await store(page, `const c = s.cardById('card-alex'); await s.saveCard({ ...c, name: 'Admiral Alex' });`);
  await page.waitForFunction(() => [...document.querySelectorAll('.world-module__tile strong')].some((e) => e.textContent === 'Admiral Alex'), { timeout: 8000 });
  check(true, 'renaming a card in the world shows in the page at once');

  // Agents read it as a line of Markdown.
  const md = await page.evaluate(async (id) => {
    const mod = (name) => import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(name)) ?? name);
    const { htmlToMarkdown } = await mod('/src/lib/connector/markdown.ts');
    const b = (await mod('/src/lib/workspaceBridge.ts')).workspaceBridge();
    for (let i = 0; i < 40; i += 1) {
      const content = b.documents().find((d) => d.id === id)?.content ?? '';
      if (content.includes('data-show="cards"')) return htmlToMarkdown(content);
      await new Promise((r) => setTimeout(r, 250));
    }
    return htmlToMarkdown(b.documents().find((d) => d.id === id)?.content ?? '');
  }, doc);
  check(md.includes(`](worldmodule:${setup.world}/cards)`), 'agents read the world as a line of Markdown', md.slice(0, 300));

  // ---- A world among the page's live modules ----
  await clickText(page, 'button', 'Add Module');
  await page.waitForSelector('[role="menuitem"]', { timeout: 5000 });
  await sleep(250);
  await clickText(page, '[role="menuitem"]', 'World');
  await page.waitForSelector('select[aria-label="Shown as"]', { timeout: 8000 });
  await page.select('select[aria-label="Shown as"]', 'overview');
  await clickText(page, 'button[type="submit"]', 'Put it in');
  await page.waitForSelector('.workspace-module-card .world-module__overview', { timeout: 10_000 });
  check((await textOf(page, '.workspace-module-card .world-module__overview')).includes('Admiral Alex'), 'a world among the page’s live modules, at a glance');
  check(!(await page.$('.workspace-module-card .world-module__grip')), 'there it isn’t dragged about the text');
  const kept = await page.evaluate(async (id) => {
    const mod = (name) => import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(name)) ?? name);
    const d = (await mod('/src/lib/workspaceBridge.ts')).workspaceBridge().documents().find((x) => x.id === id);
    return { modules: d?.modules ?? [], world: d?.worldModule ?? null };
  }, doc);
  check(kept.modules.includes('world') && kept.world?.world === setup.world && kept.world?.show === 'overview', 'the page keeps which world and how', JSON.stringify(kept));
  await shot(page, 'module-area');

  check(errors.length === 0, 'the page threw nothing', errors.join('\n'));
} catch (e) {
  check(false, 'the walk-through finished', String(e?.stack ?? e).slice(0, 600));
} finally {
  await browser.close();
  await server.close();
}
finish();
