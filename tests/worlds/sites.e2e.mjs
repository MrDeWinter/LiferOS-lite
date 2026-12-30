// Worlds' published sites (Stage 7, 2026-11-25) in real Chrome, on a UI-only LiferOS this test starts itself on port
// 5178 (the installed app keeps 5175), with a profile on this computer only: words marked as spoilers in a card's
// editor, a card kept out of every site, a site set up from Publish with its live preview (layouts, a phone and a
// tablet, the reader's front page, a card with its facts, a blurred spoiler revealed and a hidden one gone, the map's
// pins, search forgiving a slip, a story played a passage at a time and turned as pages on a phone), a preview in its
// own tab, the publish dialog offline, the publishing steps themselves run against a recording stand-in for the
// online project (claim, password, files under the site's key, the snapshot, tidying), the agents' tool, and the real
// reader page opening a published site through a stand-in world_site_open (password asked, wrong, right). Any error
// the page throws fails the test. Run: npm run test:worlds:sites. Pictures in tests/.out/worlds/sites.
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
const shots = outDir('worlds', 'sites');
const config = (port) => ({
  configFile: false,
  root: ROOT,
  plugins: [react(), tailwindcss(), gevShellPlugin(), gevContainerUnitsPlugin()],
  resolve: { alias: { '@': path.join(ROOT, 'src') } },
  optimizeDeps: { entries: ['index.html', 'world.html'], exclude: ['@huggingface/transformers', 'kokoro-js'] },
  worker: { format: 'es' },
  server: { port, strictPort: true, watch: { ignored: ['**/core/**', '**/apps/**', '**/skills/**', '**/tests/.out/**', '**/*.md', '**/dist*/**', '**/release/**'] } },
  logLevel: 'error',
});
// The main app stays on this computer only: no online project from any .env.
for (const k of ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY']) process.env[k] = '';
const server = await createServer({ ...config(PORT), envDir: path.join(ROOT, 'netlify', 'env') });
await server.listen();

const puppeteer = loadPuppeteer();
const browser = await puppeteer.launch({
  headless: true,
  protocolTimeout: 120_000,
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  userDataDir: (fs.rmSync(profileDir('worlds-sites'), { recursive: true, force: true }), profileDir('worlds-sites')),
  args: ['--no-first-run', '--no-default-browser-check'],
});

const errors = [];
const watch = (page) => {
  page.on('pageerror', (e) => {
    errors.push(String(e));
    console.log(`page error: ${String(e).slice(0, 400)}`);
  });
};
const shot = (page, name) => page.screenshot({ path: path.join(shots, `${name}.png`) });
const textOf = (page, selector) => page.$eval(selector, (e) => e.textContent ?? '').catch(() => '');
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
      return new Function('s', 'nav', 'a', `return (async () => { ${source} })()`)(s, nav, a);
    },
    run,
    arg,
  );
}
const previewFrame = async (page) => {
  for (let i = 0; i < 60; i += 1) {
    const f = page.frames().find((x) => x.url().includes('/world.html?preview='));
    if (f && (await f.$('.site-title').catch(() => null))) return f;
    await sleep(250);
  }
  throw new Error('The preview never showed the site');
};

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  watch(page);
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

  // ---- A world with people, a city, a map, a timeline, a family and a story ----
  const ids = await page.evaluate(async (me) => {
    const mod = (name) => import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(name)) ?? name);
    const s = await mod('/src/lib/worlds/store.ts');
    const nav = await mod('/src/lib/worlds/nav.ts');
    const M = await mod('/src/lib/worlds/maps.ts');
    const tools = await mod('/src/lib/connector/worlds.ts');
    const w = await s.createWorld({ name: 'The Shattered Coast', genre: 'fantasy', description: 'Salt, storms and smugglers.' });
    nav.openWorld(w.id);
    const c = document.createElement('canvas');
    c.width = 120;
    c.height = 160;
    const g = c.getContext('2d');
    g.fillStyle = '#c0392b';
    g.fillRect(0, 0, 120, 160);
    const picture = c.toDataURL('image/webp');
    const mk = (name, typeId, html, extra = {}) => s.saveCard({ worldId: w.id, name, typeId, aliases: [], html, values: {}, ...extra });
    const salt = await mk('Saltmarch', 't-settlement', '<p>A stilt city on the tidal flats.</p>', { picture });
    const mira = await mk('Mira Vell', 't-character', '<p>A smuggler from Saltmarch. She is the lost heir of the coast, and she dies at the end.</p>');
    const harrow = await mk('Old Harrow', 't-character', '<p>Keeps the light at Saltmarch.</p>');
    const ghost = await mk('The Grey Ghost', 't-character', '<p>Nobody knows who the Ghost is.</p>');
    const m = document.createElement('canvas');
    m.width = 1200;
    m.height = 800;
    const mg = m.getContext('2d');
    mg.fillStyle = '#c9b98f';
    mg.fillRect(0, 0, 1200, 800);
    mg.fillStyle = '#6b8fa3';
    mg.fillRect(0, 500, 1200, 300);
    const blob = await new Promise((r) => m.toBlob(r, 'image/png'));
    const fileId = await s.putWorldFile(w.id, blob);
    const map = M.newMap({ id: M.mapId('map'), worldId: w.id, name: 'The Known Coast', picture: { fileId, width: 1200, height: 800, type: 'image/png' }, by: me, at: new Date().toISOString() });
    await s.saveMap({ ...map, pins: [{ id: 'pin-salt', layerId: map.layers[0].id, x: 400, y: 450, cardId: salt.id, size: 'm' }, { id: 'pin-ghost', layerId: map.layers[0].id, x: 900, y: 300, cardId: ghost.id, size: 'm' }] });
    const run = (tool, args) => tools.runWorldsTool(me, { [me]: { name: 'Sam Carter' } }, { id: 'j', tool, args, at: new Date().toISOString(), connection: {} });
    const tl = (await run('worlds_create_timeline', { worldId: w.id, name: 'The Long Count' })).result;
    await run('worlds_add_event', { timelineId: tl.id, when: '411', name: 'The Drowning', cards: ['Mira Vell'] });
    const tree = (await run('worlds_create_tree', { worldId: w.id, name: 'The Vells', kind: 'family' })).result;
    await run('worlds_add_relation', { treeId: tree.id, from: 'Old Harrow', tie: 'Parent of', to: 'Mira Vell' });
    const story = (await run('worlds_create_story', { worldId: w.id, name: 'Salt and Ash', blurb: 'Mira runs.' })).result;
    const long = Array.from({ length: 30 }, (_, i) => `Paragraph ${i + 1}: the tide came in over Saltmarch and Mira Vell watched the lights of the harbour go out one by one, counting them as her father had taught her.`).join('\n\n');
    await run('worlds_add_chapter', { storyId: story.id, title: 'Low Tide', text: long });
    await run('worlds_add_chapter', { storyId: story.id, title: 'Smoke', text: 'Saltmarch burned.' });
    return { world: w.id, mira: mira.id, salt: salt.id, harrow: harrow.id, ghost: ghost.id, map: map.id, story: story.id, timeline: tl.id, tree: tree.id };
  }, ME);
  await page.waitForSelector('.world-frame', { timeout: 15_000 });

  // ---- Spoilers in the editor ----
  await store(page, `nav.openCardPage(a);`, ids.mira);
  await page.waitForSelector('.world-cardpage .ProseMirror', { timeout: 10_000 });
  await page.click('.world-cardpage .ProseMirror');
  const markWords = async (words) => {
    await page.evaluate((w) => {
      const root = document.querySelector('.world-cardpage .ProseMirror');
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const at = node.textContent.indexOf(w);
        if (at < 0) continue;
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + w.length);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        document.dispatchEvent(new Event('selectionchange'));
        return;
      }
    }, words);
    await page.keyboard.down('Shift');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.up('Shift');
    await page.waitForFunction(() => [...document.querySelectorAll('.world-bubble-btn')].some((b) => b.textContent.includes('Spoiler')), { timeout: 5000 });
    await clickText(page, '.world-bubble-btn', 'Spoiler');
    await page.waitForSelector('[role="menuitem"]', { timeout: 3000 });
  };
  await markWords('the lost heir of the coast');
  await clickText(page, '[role="menuitem"]', 'Hide it from them');
  await sleep(300);
  await markWords('she dies at the end');
  await clickText(page, '[role="menuitem"]', 'Blur it until they tap it');
  await sleep(1200);
  const miraHtml = await store(page, `return s.cardById(a).html;`, ids.mira);
  check(/<span[^>]*data-spoiler="hide"[^>]*>the lost heir of the coast<\/span>/.test(miraHtml) && /<span[^>]*data-spoiler="blur"[^>]*>she dies at the end<\/span>/.test(miraHtml), 'words are marked as spoilers, hidden or blurred, from the selection', miraHtml);
  check((await page.$$('.world-editor .world-spoiler')).length === 2, 'the editor shows them marked');
  await shot(page, 'spoilers-dark');

  // ---- A card kept out of every site ----
  await store(page, `nav.openCardPage(a);`, ids.ghost);
  await page.waitForSelector('.world-secret', { timeout: 5000 });
  await page.click('.world-secret');
  await sleep(500);
  check((await store(page, `return s.cardById(a).secret;`, ids.ghost)) === true && (await textOf(page, '.world-secret')).includes('Kept out of published sites'), 'a card is kept out of published sites from its page');

  // ---- Publish: set up a site ----
  check(!!(await page.$('button[title="Publish the world for readers outside LiferOS"]')), 'the world’s owner has Publish in its header');
  await page.click('button[title="Publish the world for readers outside LiferOS"]');
  await page.waitForFunction(() => document.body.textContent.includes('Set up a site'), { timeout: 5000 });
  check((await textOf(page, '.world-banner')).includes('Publishing needs LiferOS online'), 'without LiferOS online it says publishing needs it, and that preview works');
  await clickText(page, 'button', 'Set up a site');
  await page.waitForSelector('[role="dialog"]', { timeout: 3000 });
  await clickText(page, 'button[type="submit"]', 'Set it up');
  await page.waitForSelector('.world-site__settings', { timeout: 8000 });
  const site0 = await store(page, `return s.worldsState().items.find((i) => i.kind === 'site');`);
  check(site0?.address === 'the-shattered-coast' && site0.maps.length === 1 && site0.timelines.length === 1 && site0.trees.length === 1 && !site0.stories.length, 'a new site has every map, timeline and family, and no stories yet', JSON.stringify(site0).slice(0, 300));

  // The live preview.
  let frame = await previewFrame(page);
  check((await textOf(frame, '.site-title')) === 'The Shattered Coast', 'the preview shows the site as readers will see it');
  const tiles = await frame.$$eval('.site-tile strong', (els) => els.map((e) => e.textContent));
  check(tiles.includes('Mira Vell') && tiles.includes('Saltmarch') && !tiles.includes('The Grey Ghost'), 'its front page has the cards, without the one kept out', tiles.join(', '));
  check((await textOf(frame, '.site-hero__tagline')).includes('Salt, storms'), 'its line under the title is the world’s description');
  await shot(page, 'editor-dark');

  // A card page in the preview: facts, the blurred spoiler, the hidden one gone.
  await frame.evaluate((id) => (window.location.hash = `/card/${id}`), ids.mira);
  await frame.waitForSelector('.site-card h1', { timeout: 5000 });
  const body = await textOf(frame, '.site-card');
  check(!body.includes('lost heir'), 'a hidden spoiler isn’t on the reader’s page', body.slice(0, 300));
  check(!!(await frame.$('.spoiler')) && !(await frame.$('.spoiler.is-shown')), 'a blurred one is there, blurred');
  await frame.click('.spoiler');
  check(!!(await frame.$('.spoiler.is-shown')), 'tapping it shows it');
  check(!!(await frame.$('.site-rich a[data-card]')), 'names of other cards link to their pages');
  check((await textOf(frame, '.site-infobox')).includes('Character'), 'the card has its box of facts');
  check((await textOf(frame, '.site-card')).includes('In history') && (await textOf(frame, '.site-card')).includes('The Drowning'), 'and where it is in history');
  await frame.click('.site-rich a[data-card]');
  await frame.waitForFunction(() => document.querySelector('.site-card h1')?.textContent === 'Saltmarch', { timeout: 5000 });
  check(!!(await frame.$('.site-infobox__pic')), 'a card’s picture shows on its page');
  check((await textOf(frame, '.site-card')).includes('Mentioned in') && (await textOf(frame, '.site-card')).includes('Mira Vell'), 'a card says where it’s mentioned');

  // The map.
  await frame.evaluate((id) => (window.location.hash = `/map/${id}`), ids.map);
  await frame.waitForSelector('.site-map__layer img', { timeout: 5000 });
  const pins = await frame.$$eval('.site-pin__name', (els) => els.map((e) => e.textContent));
  check(pins.includes('Saltmarch') && !pins.includes('The Grey Ghost'), 'the map has its places, without the one kept out', pins.join(', '));
  await frame.click('.site-pin');
  await frame.waitForFunction(() => document.querySelector('.site-card h1')?.textContent === 'Saltmarch', { timeout: 5000 }).then(
    () => check(true, 'tapping a pin opens its place'),
    () => check(false, 'tapping a pin opens its place'),
  );

  // Search.
  await frame.type('.site-search input', 'saltmrach');
  await frame.waitForSelector('.site-results a', { timeout: 5000 });
  check((await textOf(frame, '.site-results a strong')) === 'Saltmarch', 'search forgives a slip of the keys');
  await frame.evaluate(() => (window.location.hash = '/search/grey ghost'));
  await sleep(400);
  check(!(await textOf(frame, '.site-results')).includes('The Grey Ghost'), 'and never finds a card kept out');

  // Layout and look.
  await clickText(page, '.world-tree__preset', 'Encyclopedia');
  await frame.evaluate(() => (window.location.hash = '/'));
  await frame.waitForSelector('.site--encyclopedia .site-aside', { timeout: 5000 }).then(
    () => check(true, 'changing the layout changes the preview at once'),
    () => check(false, 'changing the layout changes the preview at once'),
  );
  await sleep(600);
  check((await store(page, `return s.worldsState().items.find((i) => i.kind === 'site').layout;`)) === 'encyclopedia', 'the site keeps its layout');
  await shot(page, 'encyclopedia-dark');
  await clickText(page, '.world-tree__preset', 'Terminal');
  await sleep(500);
  await shot(page, 'terminal-dark');
  await clickText(page, '.world-tree__preset', 'Atlas');
  await sleep(600);
  frame = await previewFrame(page);
  check(!!(await frame.$('.site-atlas .site-map__layer img')), 'an Atlas opens on its map');
  await shot(page, 'atlas-dark');
  await clickText(page, '.world-tree__preset', 'Clean');

  // A story, played and paged.
  await page.evaluate(() => {
    const story = [...document.querySelectorAll('.world-site__story')][0];
    story.querySelector('input[type="checkbox"]').click();
  });
  await sleep(300);
  await clickText(page, '.segmented__item', 'Play, a passage at a time');
  await sleep(900);
  const s1 = await store(page, `return s.worldsState().items.find((i) => i.kind === 'site');`);
  check(s1.stories.length === 1 && s1.stories[0].chapters === 'all' && s1.reading === 'play', 'a story goes in with every chapter, opening in Play', JSON.stringify(s1.stories));
  frame = await previewFrame(page);
  const chapterId = await store(page, `return s.storyById(a).chapterIds[0];`, ids.story);
  await frame.evaluate((sid, cid) => (window.location.hash = `/story/${sid}/${cid}`), ids.story, chapterId);
  await frame.waitForSelector('.site-play__next .site-button', { timeout: 5000 });
  check((await frame.$$('.site-play__block')).length === 0, 'Play starts with nothing shown');
  await frame.click('.site-play__next .site-button');
  await frame.click('.site-play__next .site-button');
  check((await frame.$$('.site-play__block')).length === 2, 'each tap brings the next passage');
  await clickText(page, '.segmented__item', 'Phone');
  await sleep(600);
  check((await page.$eval('.world-site__screen iframe', (f) => f.getBoundingClientRect().width)) <= 400, 'the preview shows a phone’s width');
  frame = await previewFrame(page);
  await frame.evaluate(() => [...document.querySelectorAll('.site-tabs button')].find((b) => b.textContent === 'Read')?.click());
  await frame.waitForSelector('.site-pages__bar', { timeout: 5000 });
  const pagesSaid = await textOf(frame, '.site-pages__bar');
  check(/1 of \d+/.test(pagesSaid) && !/1 of 1$/.test(pagesSaid.trim()), 'on a phone a long chapter turns as pages', pagesSaid);
  await frame.click('.site-pages__bar button[aria-label="The next page"]');
  check((await textOf(frame, '.site-pages__bar')).includes('2 of'), 'and the next page turns');
  await sleep(600);
  await shot(page, 'phone-pages-dark');
  await frame.evaluate(() => (window.location.hash = '/'));
  await sleep(400);
  await shot(page, 'phone-front-dark');
  await clickText(page, '.segmented__item', 'Tablet');
  await sleep(500);
  await shot(page, 'tablet-dark');
  await clickText(page, '.segmented__item', 'Computer');

  // A preview in its own tab.
  const opened = new Promise((r) => browser.once('targetcreated', r));
  await clickText(page, 'button', 'Preview in a tab');
  const tabTarget = await opened;
  const tab = await tabTarget.page();
  watch(tab);
  await tab.setViewport({ width: 1280, height: 860 });
  await tab.waitForSelector('.site-title', { timeout: 15_000 });
  check((await textOf(tab, '.site-preview-bar')).includes('A preview from LiferOS'), 'Preview in a tab opens the site, marked as a preview');
  await tab.screenshot({ path: path.join(shots, 'tab-front.png'), fullPage: false });
  await tab.close();

  // The publish dialog, offline.
  await clickText(page, '.world-site__bar button', 'Publish');
  await page.waitForSelector('.world-site__report', { timeout: 5000 });
  const report = await textOf(page, '.world-site__report');
  check(/3 cards/.test(report) && /1 kept out of every site/.test(report) && /1 spoiler hidden, 1 blurred/.test(report) && /2 chapters/.test(report), 'before publishing it says what goes out and what doesn’t', report);
  check((await textOf(page, '[role="dialog"]')).includes('Publishing needs LiferOS online') && (await page.$eval('[role="dialog"] button[type="submit"]', (b) => b.disabled)), 'offline, publishing is said and can’t be pressed');
  await shot(page, 'publish-offline-dark');
  await page.keyboard.press('Escape');
  await sleep(300);

  // ---- The publishing steps, against a recording stand-in for the online project ----
  const steps = await page.evaluate(async (siteId) => {
    const mod = (name) => import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(name)) ?? name);
    const s = await mod('/src/lib/worlds/store.ts');
    const P = await mod('/src/lib/worlds/sitePublish.ts');
    const site = s.siteById(siteId);
    const calls = [];
    const bucket = new Map();
    let fileKey = 'a'.repeat(32);
    let snapshot = null;
    const fake = {
      rpc: async (name, args) => {
        calls.push(name);
        if (name === 'world_site_claim') return { data: { fileKey }, error: null };
        if (name === 'world_site_set_password') {
          fileKey = 'b'.repeat(32);
          return { data: fileKey, error: null };
        }
        if (name === 'world_site_publish') {
          snapshot = args.snap;
          return { data: '2026-11-25T12:00:00.000Z', error: null };
        }
        return { data: null, error: null };
      },
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: snapshot ? { files: snapshot.files } : null, error: null }) }) }) }),
      storage: {
        from: () => ({
          list: async (folder) => ({ data: [...bucket.keys()].filter((k) => k.startsWith(`${folder}/`)).map((k) => ({ name: k.split('/').pop() })), error: null }),
          upload: async (p, blob) => {
            calls.push(`upload ${blob.type}`);
            bucket.set(p, blob.size);
            return { data: {}, error: null };
          },
          remove: async (paths) => {
            calls.push(`remove ${paths.length}`);
            for (const p of paths) bucket.delete(p);
            return { data: [], error: null };
          },
        }),
      },
    };
    const first = await P.publishSite(fake, site);
    const firstFiles = { ...snapshot.files };
    const firstCalls = [...calls];
    calls.length = 0;
    await P.publishSite(fake, site);
    const againCalls = [...calls];
    calls.length = 0;
    await P.publishSite(fake, site, { password: 'storm-lantern' });
    return { firstCalls, againCalls, passwordCalls: [...calls], firstFiles, files: snapshot.files, bucket: [...bucket.keys()], report: first.result.report, snapText: JSON.stringify(snapshot) };
  }, site0.id);
  check(steps.firstCalls[0] === 'world_site_claim' && steps.firstCalls.at(-1) === 'world_site_publish' && steps.firstCalls.filter((c) => c.startsWith('upload')).length === Object.keys(steps.firstFiles).length, 'publishing claims the address, copies each file, then puts the snapshot up', steps.firstCalls.join(' → '));
  check(Object.values(steps.firstFiles).every((p) => p.startsWith(`${site0.id}/`) && /\/[0-9a-f]{40}\.(webp|png|jpg|mp3)$/.test(p)), 'files are kept under the site, named from its key', JSON.stringify(steps.firstFiles));
  check(!steps.againCalls.some((c) => c.startsWith('upload')) && !steps.againCalls.some((c) => c.startsWith('remove')), 'publishing again copies nothing that’s already there', steps.againCalls.join(' → '));
  check(steps.passwordCalls[1] === 'world_site_set_password' && steps.passwordCalls.filter((c) => c.startsWith('upload')).length === Object.keys(steps.files).length, 'a new password gives every file a new name', steps.passwordCalls.join(' → '));
  check(Object.values(steps.files).every((p) => !Object.values(steps.firstFiles).includes(p)), '…so the old addresses go with the next tidy');
  check(!steps.snapText.includes('lost heir') && !steps.snapText.includes('Grey Ghost') && !steps.snapText.includes('storm-lantern'), 'what goes up has no hidden spoiler, no kept-out card and no password');
  check(steps.report.cards === 3 && steps.report.chapters === 2, 'and says what went in');

  // ---- Agents read what each site carries ----
  const agent = await page.evaluate(async (me, w) => {
    const mod = (name) => import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(name)) ?? name);
    const tools = await mod('/src/lib/connector/worlds.ts');
    return (await tools.runWorldsTool(me, { [me]: { name: 'Sam Carter' } }, { id: 'j', tool: 'worlds_list_sites', args: { worldId: w }, at: new Date().toISOString(), connection: {} })).result;
  }, ME, ids.world);
  check(agent.sites.length === 1 && agent.sites[0].cards === 3 && agent.keptOutOfEverySite.includes('The Grey Ghost') && agent.youMayPublish === true, 'agents read a world’s sites and what each carries', JSON.stringify(agent).slice(0, 300));

  // ---- The light look ----
  await page.evaluate(() => {
    localStorage.setItem('liferos.theme', 'light');
    document.documentElement.classList.remove('dark');
  });
  await sleep(400);
  await shot(page, 'editor-light');
  await store(page, `nav.openView('sites');`);
  await page.waitForSelector('.world-siterow', { timeout: 5000 });
  check((await textOf(page, '.world-siterow')).includes('/w/the-shattered-coast'), 'the sites list says each site’s address');
  await shot(page, 'sites-light');

  // ---- The real reader page, through a stand-in for the online project ----
  // A second UI-only server, built as the website is (its online project set), on another port.
  const snap = JSON.parse(steps.snapText);
  const asked = [];
  const standin = {
    name: 'standin-online-project',
    configureServer(srv) {
      srv.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith('/standin/')) return next();
        if (req.url.startsWith('/standin/rest/v1/rpc/world_site_open') && req.method === 'POST') {
          let raw = '';
          req.on('data', (d) => (raw += d));
          req.on('end', () => {
            const body = JSON.parse(raw || '{}');
            asked.push({ ...body, key: req.headers.apikey });
            const answer = body.addr !== 'the-shattered-coast' ? { status: 'missing' } : !body.pass ? { status: 'password', name: 'The Shattered Coast' } : body.pass !== 'storm-lantern' ? { status: 'wrong', name: 'The Shattered Coast' } : { status: 'ok', snapshot: snap, publishedAt: snap.publishedAt };
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(answer));
          });
          return;
        }
        res.statusCode = 404;
        res.end('');
      });
    },
  };
  for (const [k, v] of Object.entries({ VITE_SUPABASE_URL: 'http://localhost:5179/standin', VITE_SUPABASE_ANON_KEY: 'anon-standin' })) process.env[k] = v;
  const base = config(5179);
  const web = await createServer({ ...base, plugins: [standin, ...base.plugins], envDir: path.join(ROOT, 'netlify', 'env') });
  await web.listen();
  try {
    const reader = await browser.newPage();
    watch(reader);
    await reader.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await reader.goto('http://localhost:5179/world.html?w=nobody-here', { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await reader.waitForFunction(() => document.body.textContent.includes('There’s no site here'), { timeout: 60_000 }).then(
      () => check(true, 'an address with no site says so'),
      () => check(false, 'an address with no site says so'),
    );
    await reader.goto('http://localhost:5179/world.html?w=the-shattered-coast', { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await reader.waitForSelector('.site-door__form input[type="password"]', { timeout: 30_000 });
    check((await textOf(reader, '.site-door__form h1')) === 'The Shattered Coast', 'a site with a password asks for it, under its name');
    await shot(reader, 'reader-password');
    await reader.type('.site-door__form input', 'wrong one');
    await reader.click('.site-door__form button[type="submit"]');
    await reader.waitForSelector('.site-problem', { timeout: 5000 });
    check((await textOf(reader, '.site-problem')).includes('isn’t the password'), 'a wrong password is said');
    await reader.$eval('.site-door__form input', (e) => (e.value = ''));
    await reader.type('.site-door__form input', 'storm-lantern');
    await reader.click('.site-door__form button[type="submit"]');
    await reader.waitForSelector('.site-title', { timeout: 10_000 });
    check((await textOf(reader, '.site-title')) === 'The Shattered Coast' && !(await reader.$('.site-preview-bar')), 'the right one opens the published site');
    check(asked.every((a) => a.key === 'anon-standin' && ['nobody-here', 'the-shattered-coast'].includes(a.addr)) && asked.some((a) => a.pass === 'wrong one') && asked.at(-1).pass === 'storm-lantern', 'the page asks only world_site_open, with the address and password and the public key', JSON.stringify(asked));
    const imgs = await reader.$$eval('.site-tile__pic img', (els) => els.map((e) => e.getAttribute('src')));
    check(imgs.some((src) => src.startsWith('http://localhost:5179/standin/storage/v1/object/public/world-sites/')), 'its pictures come from the published files', imgs.join(', '));
    await shot(reader, 'reader-phone-front');
    await reader.reload({ waitUntil: 'domcontentloaded' });
    await reader.waitForSelector('.site-title', { timeout: 10_000 });
    check(asked.at(-1).pass === 'storm-lantern', 'the password is remembered for the visit');
    await reader.close();
  } finally {
    await web.close();
  }

  check(errors.length === 0, 'the pages threw nothing', errors.join('\n'));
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
