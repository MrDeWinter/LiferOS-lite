// The finishing round beyond maps (Stage 23, 2026-11-28) in real Chrome, on a UI-only LiferOS this test starts itself
// on port 5178 (the installed app keeps 5175): two versions of a chapter compared side by side (from the draft's menu
// and from an earlier version); a world's card linked from an ordinary page with @ and opened from it; a comment on a
// spot of a map, replied to and resolved; a comment on a canvas; and two windows on one map seeing each other's
// pointers (windows of this browser meet as a shared world would online). Any error the page throws fails the test.
// Run: npm run test:worlds:beyond. Pictures in tests/.out/worlds/beyond.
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
const shots = outDir('worlds', 'beyond');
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
  userDataDir: (fs.rmSync(profileDir('worlds-beyond'), { recursive: true, force: true }), profileDir('worlds-beyond')),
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
async function waitFor(page, run, arg, ok, tries = 40) {
  let v;
  for (let i = 0; i < tries; i += 1) {
    v = await store(page, run, arg);
    if (ok(v)) return v;
    await sleep(250);
  }
  return v;
}
async function onPage(page, x, y) {
  return page.evaluate(
    (px, py) => {
      const img = [...document.querySelectorAll('.world-map__art image')].find((i) => !i.classList.contains('world-map__wrap'));
      const r = img.getBoundingClientRect();
      return { x: r.left + (px / Number(img.getAttribute('width'))) * r.width, y: r.top + (py / Number(img.getAttribute('height'))) * r.height };
    },
    x,
    y,
  );
}
async function open(page, first = true) {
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
    // Windows of this browser meet in a map's room, as a shared world's people do online.
    localStorage.setItem('liferos.collab.local', '1');
  }, ME);
  await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await page.waitForSelector('.app-toolbar', { timeout: 240_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-wing', { detail: 'workspace' })));
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-workspace-page', { detail: 'pages' })));
  if (first) await page.waitForFunction(() => document.body.textContent.includes('Build a world'), { timeout: 60_000 });
  else await sleep(2000);
}

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 960, deviceScaleFactor: 1 });
  const cdp = await page.createCDPSession();
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await open(page);

  // ---- A world with a card, a story with two versions of a chapter, a map and a canvas ----
  const setup = await store(page, `
    const M = await mod('/src/lib/worlds/maps.ts');
    const W = await mod('/src/lib/worlds/writing.ts');
    const K = await mod('/src/lib/worlds/canvas.ts');
    const images = await mod('/src/lib/images.ts');
    const w = await s.createWorld({ name: 'The Shattered Coast', genre: 'fantasy' });
    const type = s.worldById(w.id).types[0].id;
    const mira = await s.saveCard({ id: 'card-mira', worldId: w.id, name: 'Mira Vell', typeId: type, html: '<p>A smuggler.</p>', aliases: ['Mira'], values: {} });
    const at = new Date().toISOString();
    const story = W.newStory({ id: 'story-1', worldId: w.id, name: 'The Salt Road', by: 'x', at });
    let ch = W.newChapter({ id: 'chapter-1', worldId: w.id, storyId: story.id, title: 'Low Tide', html: '<p>The tide came in at dusk.</p><p>Mira waited by the old lighthouse.</p><p>Nobody came.</p>', by: 'x', at: new Date(Date.now() - 3600_000).toISOString() });
    ch = W.writeDraft(ch, ch.draftId, '<p>The tide came in at dusk.</p><p>Mira waited, cold, by the broken lighthouse.</p><p>A boat rounded the point.</p><p>Nobody came.</p>', at);
    await s.saveStory({ ...story, chapterIds: [ch.id] });
    await s.saveChapter(ch);
    const pic = await images.mapPicture(await images.blankSheet(3000, 2000), 4096, 60000);
    const fileId = await s.putWorldFile(w.id, pic.blob);
    const m = M.newMap({ id: M.mapId('map'), worldId: w.id, name: 'The Coast', picture: { fileId, width: pic.width, height: pic.height, type: pic.blob.type }, by: 'x', at });
    await s.saveMap(m);
    const c = K.newCanvas({ id: 'canvas-1', worldId: w.id, name: 'The plot', by: 'x', at });
    await s.saveCanvas({ ...c, objects: [{ id: 'note-1', kind: 'note', x: 0, y: 0, w: 200, h: 160, text: 'Act one', color: '#FFE58F' }] });
    nav.openWorld(w.id);
    return { world: w.id, card: mira.id, map: m.id, canvas: c.id, history: s.chapterById(ch.id).drafts[0].history.length };
  `);
  check(setup.history === 1, 'the chapter has an earlier version');

  // ---- Two versions side by side ----
  await store(page, `nav.openStory(a[0], a[1]);`, ['story-1', 'chapter-1']);
  await page.waitForSelector('.world-story__draftbtn', { timeout: 20_000 });
  await page.click('.world-story__draftbtn');
  await page.waitForSelector('[role="menuitem"]', { timeout: 5000 });
  await sleep(250);
  await clickText(page, '[role="menuitem"]', 'Compare versions');
  await page.waitForSelector('.world-compare__row', { timeout: 8000 });
  const kinds = await page.$$eval('.world-compare__row', (els) => els.map((e) => e.dataset.kind));
  check(kinds.join() === 'same,changed,new,same', 'the earlier version against now, paragraph by paragraph', kinds.join());
  const marks = await page.$$eval('.world-compare__side mark', (els) => els.map((e) => `${e.dataset.mark}:${e.textContent}`));
  check(marks.includes('gone:old') && marks.includes('new:broken'), 'words taken out and put in are marked', marks.join(' | '));
  check((await page.$eval('.world-compare__sum', (e) => e.textContent)).includes('taken out'), 'with how much changed');
  await shot(page, 'compare');
  await page.keyboard.press('Escape');
  await sleep(400);
  // From an earlier version: Compare with now.
  await page.click('.world-story__draftbtn');
  await page.waitForSelector('[role="menuitem"]', { timeout: 5000 });
  await sleep(250);
  await clickText(page, '[role="menuitem"]', 'Earlier versions');
  await page.waitForSelector('.world-history__row', { timeout: 5000 });
  await page.click('.world-history__row');
  await clickText(page, '.world-history__acts button', 'Compare with now');
  await page.waitForSelector('.world-compare__row', { timeout: 8000 });
  check((await page.$$('.world-compare__row[data-kind="changed"]')).length === 1, 'an earlier version is compared with now from its own dialog');
  await page.keyboard.press('Escape');
  await sleep(400);

  // ---- A world's card linked from an ordinary page ----
  const doc = await page.evaluate(async () => {
    const mod = (name) => import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(name)) ?? name);
    const b = (await mod('/src/lib/workspaceBridge.ts')).workspaceBridge();
    const id = `doc-${Date.now()}`;
    b.addDoc({ id, title: 'Research notes', category: 'Notes', updatedAt: new Date().toISOString(), content: '<p>About the coast.</p>', tags: [] });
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
  await page.keyboard.type(' She is @Mir');
  await page.waitForSelector('.page-world-picker .menu-item', { timeout: 5000 });
  const picked = await page.$eval('.page-world-picker', (e) => e.textContent);
  check(picked.includes('Mira Vell') && picked.includes('in The Shattered Coast'), 'the @ picker finds the world’s card, saying its world', picked);
  await shot(page, 'page-picker');
  await page.keyboard.press('Enter');
  await sleep(600);
  const html = await page.evaluate((id) => {
    const el = document.querySelector('.doc-print-area .ProseMirror');
    return el.innerHTML;
  }, doc);
  check(html.includes(`data-world-ref="${setup.world}/${setup.card}"`) && html.includes('Mira Vell'), 'the page keeps a link to the card', html.slice(0, 300));
  const ref = await page.$eval('.doc-print-area [data-world-ref]', (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.click(ref.x, ref.y);
  await sleep(400);
  check((await store(page, `return nav.worldsNav().tab;`)) !== 'worlds', 'a plain click while writing stays in the page');
  await page.keyboard.down('Control');
  await page.mouse.click(ref.x, ref.y);
  await page.keyboard.up('Control');
  const navNow = await waitFor(page, `const n = nav.worldsNav(); return { tab: n.tab, view: n.view, cardId: n.cardId };`, null, (n) => n.tab === 'worlds' && n.cardId === setup.card);
  check(navNow.tab === 'worlds' && navNow.view === 'card' && navNow.cardId === setup.card, 'Ctrl+click opens the card in Worlds', JSON.stringify(navNow));

  // ---- A comment on a spot of a map ----
  await store(page, `nav.openWorld(a.world); nav.openMap(a.map);`, setup);
  await page.waitForSelector('.world-map__art image', { timeout: 20_000 });
  await sleep(1000);
  await page.keyboard.press('c');
  const spot = await onPage(page, 1200, 800);
  await page.mouse.click(spot.x, spot.y);
  await page.waitForSelector('.spot-thread textarea', { timeout: 5000 });
  await page.type('.spot-thread textarea', 'Is this where the smugglers land?');
  await clickText(page, '.spot-thread button', 'Comment');
  const posted = await waitFor(page, `return s.mapById(a).comments ?? [];`, setup.map, (v) => v.length === 1);
  check(posted.length === 1 && Math.abs(posted[0].x - 1200) < 30 && posted[0].by === ME, 'a comment is pinned where it was clicked', JSON.stringify(posted[0] ?? null).slice(0, 200));
  await page.click('.spot-comment');
  await page.waitForSelector('.spot-thread textarea[aria-label="Reply"]', { timeout: 5000 });
  await page.type('.spot-thread textarea[aria-label="Reply"]', 'Yes, at low tide.');
  await clickText(page, '.spot-thread button', 'Reply');
  check((await waitFor(page, `return (s.mapById(a).comments ?? [])[0]?.replies.length ?? 0;`, setup.map, (n) => n === 1)) === 1, 'a reply goes under it');
  await shot(page, 'map-comment');
  await clickText(page, '.spot-thread button', 'Resolve');
  check(!!(await waitFor(page, `return (s.mapById(a).comments ?? [])[0]?.resolved ?? null;`, setup.map, (r) => !!r)), 'and it is resolved');
  await page.keyboard.press('Escape');
  await sleep(200);
  await page.keyboard.press('v');
  await sleep(400);
  check((await page.$$('.spot-comment')).length === 0, 'a resolved comment is out of the way once the Comment tool is put down');

  // ---- Two windows on one map see each other's pointers ----
  const other = await browser.newPage();
  await other.setViewport({ width: 1200, height: 860, deviceScaleFactor: 1 });
  const cdp2 = await other.createCDPSession();
  await cdp2.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await open(other, false);
  await store(other, `nav.openWorld(a.world); nav.openMap(a.map);`, setup);
  await other.waitForSelector('.world-map__art image', { timeout: 30_000 });
  await sleep(2500);
  for (let i = 0; i < 12; i += 1) {
    const p = await onPage(page, 800 + i * 40, 600 + i * 20);
    await page.mouse.move(p.x, p.y);
    await sleep(80);
  }
  const seen = await other.waitForSelector('.live-pointer', { timeout: 10_000 }).then(() => true, () => false);
  check(seen, 'the other window sees the pointer, with its name');
  check(seen && (await other.$eval('.live-pointer span', (e) => e.textContent)) === 'Sam', 'named');
  check((await other.$eval('.live-here', (e) => e.textContent).catch(() => '')).includes('is here'), 'and says who else is here');
  await shot(other, 'live-pointer');
  await other.close();

  // ---- A comment on a canvas ----
  await store(page, `nav.openCanvas ? nav.openCanvas(a.canvas) : nav.setWorldsNav({ view: 'canvases', canvasId: a.canvas });`, setup);
  await page.waitForSelector('.world-canvas__surface', { timeout: 20_000 });
  await sleep(800);
  await page.keyboard.press('c');
  const board = await page.$eval('.world-canvas__surface', (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width * 0.6, y: r.top + r.height * 0.4 }; });
  await page.mouse.click(board.x, board.y);
  await page.waitForSelector('.spot-thread textarea', { timeout: 5000 });
  await page.type('.spot-thread textarea', 'Act two starts here?');
  await clickText(page, '.spot-thread button', 'Comment');
  check((await waitFor(page, `return (s.canvasById(a).comments ?? []).length;`, setup.canvas, (n) => n === 1)) === 1, 'a comment is pinned to a spot on a canvas');
  await shot(page, 'canvas-comment');

  check(errors.length === 0, 'the page threw nothing', errors.join('\n'));
} catch (e) {
  check(false, 'the walk-through finished', String(e?.stack ?? e).slice(0, 600));
} finally {
  await browser.close();
  await server.close();
}
finish();
