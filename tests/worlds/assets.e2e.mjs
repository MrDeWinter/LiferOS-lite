// Assets for every genre (Stage 15, 2026-11-26) in real Chrome, on a UI-only LiferOS this test starts itself on port
// 5178 (the installed app keeps 5175): every new asset drawn on a sheet; a contemporary world's Assets panel showing its
// own genre (skyscrapers, no castles), Every genre showing the rest, and another genre chosen; a skyscraper stamped;
// a pin's "Shown as" with the world's genre first; a new city in a contemporary world, unwalled and with towers, a
// station and a hospital; the city editor's age changed to science fiction and generated again; its landmarks picker by
// genre; and the agents' asset list by genre and a city generated for an age. Any error the page throws fails the test.
// Run: npm run test:worlds:assets. Pictures in tests/.out/worlds/assets.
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
const shots = outDir('worlds', 'assets');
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
  userDataDir: (fs.rmSync(profileDir('worlds-assets'), { recursive: true, force: true }), profileDir('worlds-assets')),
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
const tiles = (page, selector) => page.$$eval(`${selector} .world-decor__tile span`, (els) => els.map((e) => e.textContent));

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

  // ---- Every new asset, drawn ----
  const sheet = await store(page, `
    const A = await mod('/src/lib/worlds/mapAssets.ts');
    const G = await mod('/src/lib/worlds/mapAssetsGenre.ts');
    return G.GENRE_ASSETS.map((a) => ({ name: a.name, svg: A.assetSvg(a.id, {}, 96) }));
  `);
  const html = `<html><body style="margin:0;width:1250px;background:#fff">${sheet.map((a) => `<div style="display:inline-block;width:120px;text-align:center;font:11px sans-serif;margin:2px;background:#f3ecdc">${a.svg}<div>${a.name}</div></div>`).join('')}</body></html>`;
  const sheetPage = await browser.newPage();
  await sheetPage.setViewport({ width: 1250, height: 900 });
  await sheetPage.setContent(html);
  await sheetPage.screenshot({ path: path.join(shots, 'every-new-asset.png'), fullPage: true });
  await sheetPage.close();
  check(sheet.length === 160, 'all 160 new assets draw', String(sheet.length));

  // ---- A contemporary world ----
  const setup = await store(page, `
    const M = await mod('/src/lib/worlds/maps.ts');
    const images = await mod('/src/lib/images.ts');
    const w = await s.createWorld({ name: 'Northline', genre: 'contemporary' });
    const pic = await images.mapPicture(await images.blankSheet(3000, 2000), 4096, 60000);
    const fileId = await s.putWorldFile(w.id, pic.blob);
    const m = M.newMap({ id: M.mapId('map'), worldId: w.id, name: 'Harbour City', picture: { fileId, width: pic.width, height: pic.height, type: pic.blob.type }, by: 'x', at: new Date().toISOString() });
    m.pins.push({ id: 'pin-1', layerId: m.layers[0].id, x: 1500, y: 1000, name: 'Old Town', size: 'm' });
    await s.saveMap(m);
    nav.openWorld(w.id);
    nav.openMap(m.id);
    return { world: w.id, map: m.id };
  `);
  await page.waitForSelector('.world-map__pin', { timeout: 20_000 });
  await sleep(700);
  await page.keyboard.press('a');
  await page.waitForSelector('.world-decor', { timeout: 5000 });
  check((await page.$eval('select[aria-label="Assets for"]', (e) => e.value)) === 'modern', 'the Assets panel starts on the world’s genre');
  let names = await tiles(page, '.world-decor');
  check(names.includes('Skyscraper') && names.includes('Railway station') && !names.includes('Castle') && names.includes('Oak tree'), 'a contemporary world’s assets, and those that suit every world, without castles', `${names.length}: ${names.slice(0, 12).join(', ')}`);
  check(names.indexOf('Skyscraper') < names.indexOf('Oak tree'), 'its own genre first');
  await shot(page, 'panel-contemporary');
  await page.select('select[aria-label="Assets for"]', 'all');
  await sleep(200);
  names = await tiles(page, '.world-decor');
  check(names.includes('Castle') && names.includes('Arcology') && names.includes('Dwarf hold'.replace('Dwarf hold', 'Mountain hold')), 'Every genre shows the rest', String(names.length));
  await page.select('select[aria-label="Assets for"]', 'fantasy');
  await sleep(200);
  names = await tiles(page, '.world-decor');
  check(names.includes('Tree halls') && !names.includes('Skyscraper'), 'and another genre can be chosen');
  await page.select('select[aria-label="Assets for"]', 'modern');
  await page.type('.world-decor input[aria-label="Find an asset"]', 'skyscraper');
  await sleep(200);
  await clickText(page, '.world-decor__tile', 'Skyscraper');
  const box = await page.$eval('.world-map__art', (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width * 0.3, y: r.top + r.height * 0.5 }; });
  await page.mouse.click(box.x, box.y);
  await sleep(500);
  const decos = await store(page, `return (s.mapById(a).decorations ?? []).map((d) => d.asset);`, setup.map);
  check(decos.includes('skyscraper'), 'a skyscraper is stamped on the map');
  await page.keyboard.press('Escape');
  await page.keyboard.press('v');
  await sleep(200);

  // ---- A pin shown as an asset: the world's genre first ----
  const pinBox = await page.$eval('.world-map__pin .world-map__pin-face', (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.click(pinBox.x, pinBox.y);
  await page.waitForSelector('select[aria-label="What the pin shows"]', { timeout: 5000 });
  const firstSettlement = await page.$eval('select[aria-label="What the pin shows"] optgroup[label="Settlements"] option', (o) => o.textContent);
  check(firstSettlement === 'Skyscraper', 'a pin’s “Shown as” lists the world’s genre first', firstSettlement);
  await page.keyboard.press('Escape');

  // ---- A contemporary city ----
  await store(page, `nav.openView('maps');`);
  await sleep(400);
  await clickText(page, 'button', 'New map');
  await page.waitForSelector('input[placeholder="The Known Coast"]', { timeout: 4000 });
  await page.type('input[placeholder="The Known Coast"]', 'Port Halden');
  await clickText(page, '.crm-dialog button', 'Build a city');
  await page.select('.crm-dialog select[aria-label="How big the city is"]', 'city');
  await clickText(page, '.crm-dialog button[type="submit"]', 'Make the map');
  await page.waitForSelector('.world-city__canvas', { timeout: 40_000 });
  await sleep(1500);
  const modernCity = await store(page, `
    const m = s.mapsOf(a).find((x) => x.name === 'Port Halden');
    const p = await (await mod('/src/lib/worlds/citySave.ts')).planOf(m);
    return { era: p.choices.era, walls: p.choices.walls, wallCount: p.walls.length, landmarks: p.landmarks.map((l) => l.asset) };
  `, setup.world);
  check(modernCity.era === 'modern' && modernCity.walls === false, 'a new city in a contemporary world is contemporary and unwalled', JSON.stringify({ era: modernCity.era, walls: modernCity.walls }));
  check(['skyscraper', 'rail-station', 'hospital', 'stadium'].every((x) => modernCity.landmarks.includes(x)), 'with towers, a station, a hospital and a stadium', modernCity.landmarks.join(', '));
  await shot(page, 'city-contemporary');
  await page.click('.world-city__generate summary');
  await sleep(150);
  check((await page.$eval('select[aria-label="Its age"]', (e) => e.value)) === 'modern', 'the city editor shows its age');
  await page.select('select[aria-label="Its age"]', 'scifi');
  await clickText(page, '.world-city__generate button', 'Generate');
  await sleep(1200);
  await clickText(page, '.world-paint__tool', 'Landmark');
  await sleep(200);
  check((await page.$eval('.world-paint__side select[aria-label="Assets for"]', (e) => e.value)) === 'modern', 'the landmarks picker starts on the world’s genre');
  await page.select('.world-paint__side select[aria-label="Assets for"]', 'scifi');
  await sleep(200);
  names = await tiles(page, '.world-paint__side');
  check(names.includes('Arcology') && !names.includes('Castle'), 'and shows another genre’s', names.slice(0, 10).join(', '));
  await clickText(page, '.world-paint__foot button', 'Save the city');
  await page.waitForSelector('.world-map', { timeout: 60_000 });
  await sleep(800);
  const sfCity = await store(page, `
    const m = s.mapsOf(a).find((x) => x.name === 'Port Halden');
    const p = await (await mod('/src/lib/worlds/citySave.ts')).planOf(m);
    return { era: p.choices.era, landmarks: p.landmarks.map((l) => l.asset) };
  `, setup.world);
  check(sfCity.era === 'scifi' && sfCity.landmarks.includes('spaceport') && sfCity.landmarks.includes('arcology'), 'generated again as science fiction: a spaceport and an arcology', sfCity.landmarks.join(', '));
  await shot(page, 'city-scifi');

  // ---- Agents ----
  const agent = await store(page, `
    const tools = await mod('/src/lib/connector/worlds.ts');
    const run = (tool, args) => tools.runWorldsTool(a.me, { [a.me]: { name: 'Sam Carter' } }, { id: 'j', tool, args, at: new Date().toISOString(), connection: {}, agent: { name: 'Cartographer' } });
    const fantasy = (await run('worlds_list_assets', { genre: 'fantasy', group: 'Settlements' })).result;
    const one = (await run('worlds_list_assets', { search: 'arcology' })).result.assets[0];
    let made = (await run('worlds_generate_city', { worldId: a.world, name: 'Brassgate', size: 'town', era: 'fantasy', seed: 5 })).result;
    for (let i = 0; i < 40 && !s.mapsOf(a.world).some((m) => m.name === 'Brassgate'); i += 1) await new Promise((r) => setTimeout(r, 250));
    const m = s.mapsOf(a.world).find((x) => x.name === 'Brassgate');
    const p = await (await mod('/src/lib/worlds/citySave.ts')).planOf(m);
    return { fantasy: fantasy.assets.map((x) => x.name), genres: fantasy.genres, one, era: p.choices.era, walls: p.choices.walls, landmarks: p.landmarks.map((l) => l.asset) };
  `, { me: ME, world: setup.world });
  check(agent.fantasy.includes('Tree halls') && agent.fantasy.includes('Castle') && !agent.fantasy.includes('Skyscraper'), 'an agent lists the assets that suit a genre', agent.fantasy.slice(0, 10).join(', '));
  check(agent.one?.name === 'Arcology' && agent.one?.genres?.includes('Science fiction'), 'and sees each asset’s genres', JSON.stringify(agent.one));
  check(agent.era === 'fantasy' && agent.walls === false && agent.landmarks.includes('wizard-spire'), 'an agent generates a city for an age (in a contemporary world, unwalled unless asked)', JSON.stringify({ era: agent.era, walls: agent.walls, l: agent.landmarks }));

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
