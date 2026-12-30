// Worlds' history (Stage 3, 2026-11-24) in real Chrome, on a UI-only LiferOS this test starts itself on port 5178 (the
// installed app keeps 5175), with a profile on this computer only: the first timeline asking for the world's calendar,
// events added by double-clicking a lane and by dropping a card, an age, dragging an event along, zooming the years,
// lanes; a family tree grown from a person's + handles (a partner, a child hanging from the pair, a parent), a second
// version; a card's Relations and On timelines; the world graph on Home (pointing, hiding, full screen); a timeline and
// a tree in a card's text through "/"; every agent tool for calendars, timelines and trees; another tab following;
// dark and light. Any error the page throws fails the test. Run: npm run test:worlds:history. Pictures in
// tests/.out/worlds/history.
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
const shots = outDir('worlds', 'history');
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
  protocolTimeout: 120_000,
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  userDataDir: (fs.rmSync(profileDir('worlds-history'), { recursive: true, force: true }), profileDir('worlds-history')),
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
const item = (page, kind, name) => store(page, `return s.worldsState().items.find((m) => m.kind === a[0] && m.name === a[1]);`, [kind, name]);
const centre = async (page, selector) => {
  const box = await (await page.$(selector)).boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
async function dblclick(page, x, y) {
  await page.mouse.click(x, y);
  await sleep(60);
  await page.mouse.click(x, y);
  await sleep(250);
}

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

  // ---- A world with people who name each other ----
  const ids = await store(
    page,
    `const w = await s.createWorld({ name: 'The Shattered Coast', genre: 'fantasy' });
     nav.openWorld(w.id);
     const mk = (name, typeId, html, aliases = []) => s.saveCard({ worldId: w.id, name, typeId, aliases, html, values: {} });
     const mira = await mk('Mira Vell', 't-character', '<p>A smuggler from Saltmarch. Her father is Old Harrow.</p>', ['Mira']);
     const tam = await mk('Tamsin Vell', 't-character', '<p>Mira’s daughter.</p>', ['Tamsin']);
     const harrow = await mk('Old Harrow', 't-character', '<p>Keeps the light.</p>');
     const salt = await mk('Saltmarch', 't-settlement', '<p>A stilt city.</p>');
     return { world: w.id, mira: mira.id, tam: tam.id, harrow: harrow.id, salt: salt.id };`,
  );
  await page.waitForSelector('.world-frame', { timeout: 15_000 });
  check((await page.$$eval('.crm-tabs__tab', (els) => els.map((e) => e.textContent))).some((t) => t.startsWith('Timelines')) && (await textOf(page, '.crm-tabs')).includes('Relations'), 'the world has Timelines and Relations tabs');

  // ---- The first timeline asks for the calendar ----
  await clickText(page, '.crm-tabs__tab', 'Timelines');
  await page.waitForFunction(() => document.body.textContent.includes('Start a timeline'), { timeout: 5000 });
  await clickText(page, 'button', 'New timeline');
  await page.waitForFunction(() => document.body.textContent.includes('How does time pass in this world?'), { timeout: 5000 });
  check(true, 'the first timeline asks how time passes in the world');
  await clickText(page, '.segmented__item', 'Like Earth');
  await sleep(200);
  check((await textOf(page, '[role="dialog"]')).includes('AD'), 'Like Earth writes years with AD', await textOf(page, '[role="dialog"]'));
  await shot(page, 'calendar-first-dark');
  await clickText(page, 'button[type="submit"]', 'Use this calendar');
  await page.waitForFunction(() => document.body.textContent.includes('New timeline') && document.querySelector('input[placeholder="The Salt Wars"]'), { timeout: 8000 });
  await page.$eval('input[placeholder="The Salt Wars"]', (e) => e.select());
  await page.type('input[placeholder="The Salt Wars"]', 'The Long Count');
  await clickText(page, 'button[type="submit"]', 'Make the timeline');
  await page.waitForSelector('.world-timeline__surface', { timeout: 10_000 });
  check((await store(page, `return s.worldsState().worlds[0].calendar?.preset;`)) === 'earth', 'the world keeps its calendar');

  // ---- Events: by double-clicking a lane, and by dropping a card ----
  await sleep(400);
  const lane = await centre(page, '.world-timeline__lane');
  await dblclick(page, lane.x - 200, lane.y);
  await page.waitForSelector('.world-map__ask', { timeout: 5000 });
  await page.type('.world-map__ask input', 'Mira');
  await clickText(page, '.world-map__ask .menu-item', 'Mira Vell');
  await page.waitForSelector('.world-timeline__event', { timeout: 5000 });
  let tl = await item(page, 'timeline', 'The Long Count');
  check(tl.events.length === 1 && tl.events[0].cardIds[0] === ids.mira, 'double-clicking a lane makes an event for the card picked', JSON.stringify(tl.events));
  check((await textOf(page, '.world-timeline__event')).includes('Mira Vell') && /AD/.test(await textOf(page, '.world-timeline__event')), 'the event shows its card and its date in the world’s calendar', await textOf(page, '.world-timeline__event'));
  await page.evaluate(
    (id, x, y) => {
      const dt = new DataTransfer();
      dt.setData('application/x-liferos-world-card', id);
      const el = document.querySelector('.world-timeline__surface');
      el.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, clientX: x, clientY: y, bubbles: true, cancelable: true }));
      el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, clientX: x, clientY: y, bubbles: true, cancelable: true }));
    },
    ids.salt,
    lane.x + 250,
    lane.y,
  );
  await sleep(400);
  tl = await item(page, 'timeline', 'The Long Count');
  check(tl.events.length === 2 && tl.events.some((e) => e.cardIds[0] === ids.salt), 'a card dropped on a lane becomes an event there');

  // ---- An age, named and dated in the panel ----
  await clickText(page, '.world-map__tools button', 'Age');
  await page.waitForSelector('.world-map__inspector input[aria-label="From"]', { timeout: 5000 });
  await page.$eval('.world-map__inspector input[aria-label="The age’s name"]', (e) => e.select());
  await page.type('.world-map__inspector input[aria-label="The age’s name"]', 'The Salt Years');
  await page.keyboard.press('Enter');
  const fromBox = '.world-map__inspector input[aria-label="From"]';
  await page.$eval(fromBox, (e) => e.select());
  await page.type(fromBox, '1200 AD');
  await page.keyboard.press('Enter');
  const toBox = '.world-map__inspector input[aria-label="To"]';
  await page.$eval(toBox, (e) => e.select());
  await page.type(toBox, '1500 AD');
  await page.keyboard.press('Enter');
  await sleep(400);
  tl = await item(page, 'timeline', 'The Long Count');
  check(tl.ages[0]?.name === 'The Salt Years' && tl.ages[0]?.start.y === 1199 && tl.ages[0]?.end.y === 1499, 'an age is named and dated in its panel, as the world writes dates', JSON.stringify(tl.ages[0]));
  await page.$eval(fromBox, (e) => e.select());
  await page.type(fromBox, 'the day after tomorrow');
  await page.keyboard.press('Tab');
  check((await textOf(page, '.world-map__inspector')).includes('Not a date in this world’s calendar'), 'a date the calendar can’t read is said in words, not saved');
  await page.keyboard.press('Escape');
  await clickText(page, '.world-map__tools button', 'Show it all').catch(async () => page.click('.world-map__tools button[aria-label="Show it all"]'));
  await sleep(400);
  await shot(page, 'timeline-dark');

  // ---- Dragging an event along changes its date ----
  tl = await item(page, 'timeline', 'The Long Count');
  const before = tl.events.find((e) => e.cardIds[0] === ids.mira).at.y;
  const ev = await centre(page, `.world-timeline__event[data-id="${tl.events.find((e) => e.cardIds[0] === ids.mira).id}"]`);
  await page.mouse.move(ev.x - 40, ev.y);
  await page.mouse.down();
  await page.mouse.move(ev.x + 20, ev.y, { steps: 3 });
  await page.mouse.move(ev.x + 120, ev.y, { steps: 3 });
  await page.mouse.up();
  await sleep(400);
  tl = await item(page, 'timeline', 'The Long Count');
  check(tl.events.find((e) => e.cardIds[0] === ids.mira).at.y > before, 'dragging an event along moves it later', `${before} → ${tl.events.find((e) => e.cardIds[0] === ids.mira).at.y}`);

  // ---- Zooming changes the marks ----
  const labelsBefore = await page.$$eval('.world-timeline__tick', (els) => els.map((e) => e.textContent).join('|'));
  const surf = await centre(page, '.world-timeline__surface');
  await page.mouse.move(surf.x, surf.y);
  await page.keyboard.down('Control');
  for (let i = 0; i < 8; i += 1) await page.mouse.wheel({ deltaY: -400 });
  await page.keyboard.up('Control');
  await sleep(300);
  const labelsAfter = await page.$$eval('.world-timeline__tick', (els) => els.map((e) => e.textContent).join('|'));
  check(labelsBefore !== labelsAfter && /January|February|March|April|May|June|July|August|September|October|November|December/.test(labelsAfter), 'Ctrl+scroll zooms in until the marks are months', labelsAfter.slice(0, 120));
  await page.keyboard.press('0');

  // ---- Lanes ----
  await clickText(page, '.world-map__topright button', 'Lanes');
  await clickText(page, '.world-map__layers .menu-item', 'New lane');
  await sleep(200);
  await page.keyboard.type(' (the Vells)');
  await page.keyboard.press('Enter');
  await sleep(300);
  tl = await item(page, 'timeline', 'The Long Count');
  check(tl.lanes.length === 2, 'a new lane', tl.lanes.map((l) => l.name).join(', '));
  check((await page.$$('.world-timeline__lane')).length === 2, 'lanes run side by side');
  await page.mouse.click(700, 120);

  // ---- A family tree grown from + handles ----
  await clickText(page, '.crm-tabs__tab', 'Relations');
  await clickText(page, 'button', 'New tree');
  await page.waitForSelector('input[placeholder="The Vells"]', { timeout: 5000 });
  await page.type('input[placeholder="The Vells"]', 'The Vells');
  check((await textOf(page, '[role="dialog"]')).includes('children hang from the pair'), 'a new tree asks what it is (family, organisation, military, court, blank)');
  await clickText(page, 'button[type="submit"]', 'Make the tree');
  await page.waitForSelector('.world-tree__surface', { timeout: 10_000 });
  await clickText(page, 'button', 'Add the first person');
  await page.waitForSelector('.world-map__ask', { timeout: 5000 });
  await page.type('.world-map__ask input', 'Mira');
  await clickText(page, '.world-map__ask .menu-item', 'Mira Vell');
  await page.waitForSelector('.world-tree__node', { timeout: 5000 });
  const grow = async (side, who, pickCard) => {
    const n = await centre(page, `.world-tree__node[data-id="${(await item(page, 'tree', 'The Vells')).versions[0].nodes.find((x) => x.cardId === ids.mira).id}"]`);
    await page.mouse.move(n.x, n.y);
    await page.waitForSelector(`.world-tree__handle--${side}`, { timeout: 3000 });
    await page.click(`.world-tree__handle--${side}`);
    await page.waitForSelector('.world-map__ask', { timeout: 5000 });
    await page.type('.world-map__ask input', who);
    if (pickCard) await clickText(page, '.world-map__ask .menu-item', pickCard);
    else await clickText(page, '.world-map__ask .menu-item', 'Just a name');
    await sleep(400);
    await page.mouse.move(5, 5);
    await sleep(100);
  };
  await grow('right', 'Oren', null);
  await grow('down', 'Tamsin', 'Tamsin Vell');
  await grow('up', 'Old Harrow', 'Old Harrow');
  let tree = await item(page, 'tree', 'The Vells');
  let v = tree.versions[0];
  const partner = v.ties.find((t) => t.kindId === 'partner');
  const child = v.ties.find((t) => v.nodes.find((n) => n.id === t.to)?.cardId === ids.tam);
  const parent = v.ties.find((t) => v.nodes.find((n) => n.id === t.from)?.cardId === ids.harrow);
  check(v.nodes.length === 4 && !!partner, 'beside Mira: a partner, with just a name', v.nodes.map((n) => n.name ?? n.cardId).join(', '));
  check(child?.from === partner?.id, 'below Mira: a child hanging from the pair', JSON.stringify(child));
  check(parent?.to === v.nodes.find((n) => n.cardId === ids.mira).id && parent?.kindId === 'parent', 'above Mira: her parent');
  check((await page.$$('.world-tree__dot')).length === 1, 'the partnership has its dot in the line');
  await shot(page, 'tree-dark');

  // A second version.
  await page.click('.world-tree__version--more');
  await page.waitForSelector('[role="menuitem"]', { timeout: 5000 });
  await sleep(250);
  await clickText(page, '[role="menuitem"]', 'New version from');
  await page.waitForSelector('[role="dialog"] input', { timeout: 5000 });
  await page.type('[role="dialog"] input', 'After the war');
  await clickText(page, 'button[type="submit"]', 'Make it');
  await sleep(500);
  tree = await item(page, 'tree', 'The Vells');
  check(tree.versions.length === 2 && tree.versions[1].nodes.length === 4 && (await textOf(page, '.world-tree__versions')).includes('After the war'), 'a new version starts as a copy, shown as a tab');
  // Someone dies in it.
  const oren = await centre(page, `.world-tree__node[data-id="${tree.versions[1].nodes.find((n) => n.name === 'Oren').id}"]`);
  await page.mouse.click(oren.x, oren.y);
  await page.waitForSelector('.world-map__inspector', { timeout: 5000 });
  await clickText(page, '.world-map__inspector .segmented__item', 'Died');
  await sleep(400);
  tree = await item(page, 'tree', 'The Vells');
  check(tree.versions[1].nodes.find((n) => n.name === 'Oren').deceased === true && !tree.versions[0].nodes.find((n) => n.name === 'Oren').deceased, 'someone can die in one version only');
  await clickText(page, '.world-tree__version', 'Now');

  // ---- A card's Relations and On timelines ----
  await store(page, `nav.openCardPage(a);`, ids.mira);
  await page.waitForFunction(() => document.querySelector('.world-cardpage__name')?.value === 'Mira Vell', { timeout: 10_000 });
  const page1 = await textOf(page, '.world-cardpage');
  const rows = await page.$$eval('.world-relation:not(.world-relation--button)', (els) => els.map((e) => `${e.querySelector('.t-subheadline')?.textContent}=${[...(e.querySelector('.crm-chip')?.childNodes ?? [])].filter((n) => !n.classList?.contains('world-face')).map((n) => n.textContent).join('').trim()}`));
  check(rows.includes('Partner of=Oren') && rows.includes('Parent of=Tamsin Vell') && rows.includes('Child of=Old Harrow') && rows.filter((r) => r === 'Partner of=Oren').length === 1, 'a card’s Relations say what it is to whom, each once across versions', rows.join(' | '));
  check(page1.includes('On timelines') && page1.includes('The Long Count'), 'a card says where it is on the timelines');
  await shot(page, 'card-relations-dark');

  // ---- The world graph on Home ----
  await clickText(page, '.crm-tabs__tab', 'Home');
  await page.waitForSelector('.world-graph__node', { timeout: 8000 });
  await page.$eval('.world-graph', (e) => e.scrollIntoView({ block: 'center' }));
  await sleep(300);
  check((await page.$$('.world-graph__node')).length === 4, 'the graph shows every card', String((await page.$$('.world-graph__node')).length));
  check((await page.$$('.world-graph__link')).length >= 3, 'linked by what names what and by the tree’s ties', String((await page.$$('.world-graph__link')).length));
  const g = await centre(page, `.world-graph__node[data-card="${ids.salt}"]`);
  await page.mouse.move(g.x, g.y);
  await sleep(200);
  check((await page.$$('.world-graph__node[data-dim]')).length >= 1, 'pointing at a card fades what isn’t linked to it');
  await page.mouse.click(g.x, g.y);
  await page.waitForSelector('.world-graph__chosen', { timeout: 3000 });
  await shot(page, 'graph-dark');
  await clickText(page, '.world-graph__chosen button', 'Hide');
  await sleep(300);
  check((await page.$$('.world-graph__node')).length === 3, 'a card can be hidden from the graph');
  await page.click('.world-graph__bar button[aria-label="Full screen"]');
  await sleep(200);
  check(!!(await page.$('.world-graph--full')), 'the graph goes full screen');
  await page.click('.world-graph__bar button[aria-label="Back to Home"]');

  // ---- A timeline and a tree in a card's text ----
  await store(page, `nav.openCardPage(a);`, ids.tam);
  await page.waitForFunction(() => document.querySelector('.world-cardpage__name')?.value === 'Tamsin Vell', { timeout: 10_000 });
  for (const [word, pick] of [['/timeline', 'The Long Count'], ['/tree', 'The Vells']]) {
    await page.click('.world-editor .ProseMirror');
    await page.keyboard.down('Control');
    await page.keyboard.press('End');
    await page.keyboard.up('Control');
    await page.keyboard.press('Enter');
    await page.keyboard.type(word);
    await sleep(500);
    await page.keyboard.press('Enter');
    await page.waitForSelector('.world-picker', { timeout: 5000 });
    await clickText(page, '.world-picker .menu-item', pick);
    await sleep(500);
  }
  await page.waitForSelector('.world-editor .world-timeline--block', { timeout: 5000 });
  await page.waitForSelector('.world-editor .world-tree--block', { timeout: 5000 });
  await sleep(1200);
  const html = await store(page, `return s.worldsState().items.find((c) => c.id === a).html;`, ids.tam);
  check(/data-world-timeline="timeline-/.test(html) && /data-world-tree="tree-/.test(html), '“/” puts a timeline and a tree in a card’s text, kept as blocks');
  check((await page.$$('.world-editor .world-tree--block .world-tree__node')).length === 4, 'the tree in the text shows its people');
  await shot(page, 'card-blocks-dark');

  // ---- Agents' tools ----
  const agent = await page.evaluate(async (me) => {
    const mod = (name) => import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(name)) ?? name);
    const tools = await mod('/src/lib/connector/worlds.ts');
    const s = await mod('/src/lib/worlds/store.ts');
    const job = (tool, args) => ({ id: 'j', tool, args, agent: { name: 'Writer' }, at: new Date().toISOString(), connection: {} });
    const run = (tool, args) => tools.runWorldsTool(me, { [me]: { name: 'Sam Carter' } }, job(tool, args));
    const out = {};
    const w = s.worldsState().worlds[0].id;
    out.cal = (await run('worlds_get_calendar', { worldId: w })).result.examples;
    await run('worlds_set_calendar', { worldId: w, preset: 'own', months: [{ name: 'Frostmoon', days: 40 }, { name: 'Thaw', days: 30 }, { name: 'Highsun', days: 50 }], hoursPerDay: 20, before: 'BS', eras: [{ name: 'First Age', suffix: 'FA', startsInYear: 1 }, { name: 'Second Age', suffix: 'SA', startsInYear: 1001 }] });
    out.calAfter = (await run('worlds_get_calendar', { worldId: w })).result;
    const tls = (await run('worlds_list_timelines', { worldId: w })).result;
    const t = tls[0].id;
    out.added = (await run('worlds_add_event', { timelineId: t, when: '3 Thaw 412 SA', name: 'The Drowning', cards: ['Saltmarch'], lane: 'Storms' })).result;
    out.age = (await run('worlds_add_age', { timelineId: t, name: 'The Long Dark', from: '20 BS', to: '5 FA' })).result;
    const got = (await run('worlds_get_timeline', { timelineId: t })).result;
    out.events = got.events.map((e) => `${e.name}@${e.when}`);
    out.lanes = got.lanes;
    out.ages = got.ages.map((a) => `${a.name}:${a.from}→${a.to}`);
    await run('worlds_change_timeline_item', { timelineId: t, itemId: out.added.id, when: '4 Thaw 412 SA', description: 'The sea came in.' });
    out.changed = (await run('worlds_get_timeline', { timelineId: t })).result.events.find((e) => e.id === out.added.id);
    try {
      await run('worlds_add_event', { timelineId: t, when: 'next Tuesday', name: 'x' });
    } catch (e) {
      out.badDate = String(e.message);
    }
    await run('worlds_remove_timeline_item', { timelineId: t, itemId: out.age.id });
    out.agesLeft = (await run('worlds_get_timeline', { timelineId: t })).result.ages.length;
    const trees = (await run('worlds_list_trees', { worldId: w })).result;
    const tr = trees[0].id;
    await run('worlds_add_relation', { treeId: tr, from: 'Mira Vell', tie: 'Parent of', to: 'Ash' });
    await run('worlds_add_relation', { treeId: tr, from: 'Tamsin Vell', tie: 'Sibling of', to: 'Ash' });
    const vells = (await run('worlds_get_tree', { treeId: tr })).result;
    out.relations = vells.relations.map((r) => `${r.from} — ${r.tie} — ${r.to}`);
    const ash = vells.people.find((p) => p.name === 'Ash');
    await run('worlds_change_tree_item', { treeId: tr, itemId: ash.id, died: true });
    out.ashDied = (await run('worlds_get_tree', { treeId: tr })).result.people.find((p) => p.id === ash.id).died === true;
    const guild = (await run('worlds_create_tree', { worldId: w, name: 'The Harbour Watch', kind: 'organisation' })).result;
    await run('worlds_add_relation', { treeId: guild.id, from: 'Old Harrow', tie: 'Leads', to: 'Mira Vell' });
    out.guild = (await run('worlds_get_tree', { treeId: guild.id })).result.relations.map((r) => `${r.from} — ${r.tie} — ${r.to}`);
    try {
      await run('worlds_add_relation', { treeId: guild.id, from: 'A', tie: 'Married to', to: 'B' });
    } catch (e) {
      out.badTie = String(e.message);
    }
    await run('worlds_remove_tree_item', { treeId: tr, itemId: ash.id });
    out.ashGone = !(await run('worlds_get_tree', { treeId: tr })).result.people.some((p) => p.id === ash.id);
    out.by = s.worldsState().items.find((x) => x.id === tr).by;
    const madeTl = (await run('worlds_create_timeline', { worldId: w, name: 'One Long Night', precision: 'hour' })).result;
    out.night = madeTl.name;
    return out;
  }, ME);
  check(agent.cal.some((x) => /AD/.test(x)), 'agents read the calendar with dates written the world’s way', agent.cal.join(', '));
  check(agent.calAfter.eras.length === 2 && agent.calAfter.examples[0] === '412 FA' && agent.calAfter.hoursPerDay === 20, 'an agent sets the world’s own calendar with eras', JSON.stringify(agent.calAfter.examples));
  check(agent.events.includes('The Drowning@3 Thaw 412 SA') && agent.lanes.includes('Storms'), 'an agent puts an event on a timeline, dated the world’s way, in a lane it names', agent.events.join(' | '));
  check(agent.ages.includes('The Long Dark:20 BS→5 FA'), 'an agent puts an age on a timeline', agent.ages.join(' | '));
  check(agent.changed?.when === '4 Thaw 412 SA' && agent.changed?.about === 'The sea came in.', 'an agent changes an event');
  check(/isn’t a date in/.test(agent.badDate ?? ''), 'a date the world can’t read is refused in words', agent.badDate);
  check(agent.agesLeft === 1, 'an agent takes an age off');
  check(agent.relations.includes('Mira Vell and Oren — Parent of — Ash') && agent.relations.includes('Tamsin Vell — Sibling of — Ash'), 'an agent adds relations, a child hanging from the pair', agent.relations.join(' | '));
  check(agent.ashDied && agent.ashGone, 'an agent marks a death and takes someone out');
  check(agent.guild.includes('Old Harrow — Leads — Mira Vell'), 'an agent makes an organisation and its chain', agent.guild.join(' | '));
  check(/no tie called/.test(agent.badTie ?? ''), 'a tie the tree hasn’t got is refused in words', agent.badTie);
  check(agent.by === 'Writer (for Sam)' && agent.night === 'One Long Night', 'agents’ changes are marked as theirs; they make timelines');

  // ---- The timeline shows the new calendar; another tab follows at once ----
  const tlId = (await item(page, 'timeline', 'The Long Count')).id;
  await store(page, `nav.openTimeline(a);`, tlId);
  await page.waitForSelector('.world-timeline__surface', { timeout: 8000 });
  await page.keyboard.press('0');
  await sleep(500);
  check(/SA|FA|BS/.test(await page.$$eval('.world-timeline__tick, .world-timeline__event', (els) => els.map((e) => e.textContent).join(' '))), 'the timeline is written in the world’s new calendar');
  await shot(page, 'timeline-own-calendar-dark');
  const other = await browser.newPage();
  watch(other);
  await other.evaluateOnNewDocument(() => sessionStorage.setItem('liferos.stayLocal', 'yes'));
  await other.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  await page.emulateFocusedPage(true);
  await other.emulateFocusedPage(true);
  await other.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await other.waitForSelector('.world-timeline__surface', { timeout: 120_000 });
  await store(page, `await s.changeTimeline(a, (t) => ({ ...t, events: [...t.events, { id: 'event-tab', laneId: t.lanes[0].id, at: { y: 1411 }, name: 'The Toll Riots', cardIds: [] }] }));`, tlId);
  await other.waitForFunction(() => [...document.querySelectorAll('.world-timeline__event')].some((e) => e.textContent.includes('The Toll Riots')), { timeout: 10_000 }).then(
    () => check(true, 'an event put on the timeline in one tab shows in the other at once'),
    () => check(false, 'an event put on the timeline in one tab shows in the other at once'),
  );
  await other.close();

  // ---- The light look ----
  await page.evaluate(() => {
    localStorage.setItem('liferos.theme', 'light');
    document.documentElement.classList.remove('dark');
  });
  await sleep(400);
  await shot(page, 'timeline-light');
  await store(page, `nav.openTree(a);`, (await item(page, 'tree', 'The Vells')).id);
  await sleep(700);
  await shot(page, 'tree-light');
  await store(page, `nav.openView('home');`);
  await sleep(700);
  await shot(page, 'home-graph-light');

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
