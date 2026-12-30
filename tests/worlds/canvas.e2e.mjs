// Worlds' canvas (Stage 6, 2026-11-24) in real Chrome, on a UI-only LiferOS this test starts itself on port 5178 (the
// installed app keeps 5175), with a profile on this computer only: a canvas started with three acts; notes by the
// tool and by double-clicking; a text; the world's card, timeline and story dropped from the sidebar; an arrow drawn
// from a note to a card that follows when the frame carrying them moves; snapping to another note's edge; the pen;
// a picture dropped in; selecting by dragging, deleting, undo, duplicating, copy and paste; the inspector (colour, an
// arrow's words, its route); wheel and Ctrl+wheel; a card's On canvases; search; every agent tool for canvases;
// another tab following; deleting the canvas; dark and light. Any error the page throws fails the test.
// Run: npm run test:worlds:canvas. Pictures in tests/.out/worlds/canvas.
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
const shots = outDir('worlds', 'canvas');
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
  userDataDir: (fs.rmSync(profileDir('worlds-canvas'), { recursive: true, force: true }), profileDir('worlds-canvas')),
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
const canvasNow = (page) => store(page, `return s.worldsState().items.find((m) => m.kind === 'canvas' && m.name === 'Book two');`);
const obj = async (page, test) => (await canvasNow(page)).objects.find(test);
/** Where a point of the board is on the screen. */
async function toScreen(page, x, y) {
  return page.evaluate(
    (ux, uy) => {
      const surface = document.querySelector('.world-canvas__surface').getBoundingClientRect();
      const m = /translate\(([-\d.e]+)px, ([-\d.e]+)px\) scale\(([-\d.e]+)\)/.exec(document.querySelector('.world-canvas__layer').style.transform);
      const [tx, ty, k] = [Number(m[1]), Number(m[2]), Number(m[3])];
      return { x: surface.left + tx + ux * k, y: surface.top + ty + uy * k };
    },
    x,
    y,
  );
}
const scale = (page) => page.evaluate(() => Number(/scale\(([-\d.e]+)\)/.exec(document.querySelector('.world-canvas__layer').style.transform)[1]));
async function drag(page, from, to, steps = 12) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i += 1) await page.mouse.move(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
  await page.mouse.up();
  await sleep(300);
}
async function dblclick(page, x, y) {
  await page.mouse.click(x, y);
  await sleep(60);
  await page.mouse.click(x, y);
  await sleep(250);
}
async function dropOn(page, type, id, at) {
  await page.evaluate(
    (t, i, x, y) => {
      const dt = new DataTransfer();
      dt.setData(t, i);
      const el = document.querySelector('.world-canvas__surface');
      el.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, clientX: x, clientY: y, bubbles: true, cancelable: true }));
      el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, clientX: x, clientY: y, bubbles: true, cancelable: true }));
    },
    type,
    id,
    at.x,
    at.y,
  );
  await sleep(400);
}
const key = async (page, k, mods = []) => {
  for (const m of mods) await page.keyboard.down(m);
  await page.keyboard.press(k);
  for (const m of [...mods].reverse()) await page.keyboard.up(m);
  await sleep(250);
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

  // ---- A world with people, a timeline and a story ----
  const ids = await page.evaluate(async (me) => {
    const mod = (name) => import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(name)) ?? name);
    const s = await mod('/src/lib/worlds/store.ts');
    const nav = await mod('/src/lib/worlds/nav.ts');
    const tools = await mod('/src/lib/connector/worlds.ts');
    const w = await s.createWorld({ name: 'The Shattered Coast', genre: 'fantasy' });
    nav.openWorld(w.id);
    const mk = (name, typeId, html) => s.saveCard({ worldId: w.id, name, typeId, aliases: [], html, values: {} });
    const mira = await mk('Mira Vell', 't-character', '<p>A smuggler from Saltmarch.</p>');
    const tam = await mk('Tamsin Vell', 't-character', '<p>Mira Vell’s daughter.</p>');
    const run = (tool, args) => tools.runWorldsTool(me, { [me]: { name: 'Sam Carter' } }, { id: 'j', tool, args, at: new Date().toISOString(), connection: {} });
    const tl = (await run('worlds_create_timeline', { worldId: w.id, name: 'The Long Count' })).result;
    await run('worlds_add_event', { timelineId: tl.id, when: '411', name: 'The Drowning', cards: ['Mira Vell'] });
    const story = (await run('worlds_create_story', { worldId: w.id, name: 'Salt and Ash', blurb: 'Mira runs.' })).result;
    return { world: w.id, mira: mira.id, tam: tam.id, timeline: tl.id, story: story.id };
  }, ME);
  await page.waitForSelector('.world-frame', { timeout: 15_000 });
  check((await page.$$eval('.crm-tabs__tab', (els) => els.map((e) => e.textContent))).some((t) => t.startsWith('Canvas')), 'the world has a Canvas tab');

  // ---- A canvas started with three acts ----
  await clickText(page, '.crm-tabs__tab', 'Canvas');
  await page.waitForFunction(() => document.body.textContent.includes('Start a canvas'), { timeout: 5000 });
  await shot(page, 'canvas-empty-dark');
  await clickText(page, 'button', 'New canvas');
  await page.waitForSelector('input[placeholder="Plotting book two"]', { timeout: 5000 });
  await page.type('input[placeholder="Plotting book two"]', 'Book two');
  await clickText(page, '.world-tree__preset', 'Three acts');
  await clickText(page, 'button[type="submit"]', 'Make the canvas');
  await page.waitForSelector('.world-canvas__surface', { timeout: 10_000 });
  await sleep(500);
  check((await page.$$('.world-canvas__frame')).length === 3, 'three acts start as three frames', String((await page.$$('.world-canvas__frame')).length));
  check((await textOf(page, '.world-canvas__layer')).includes('Act II · The confrontation'), 'each frame has its act’s title');
  const act1 = await obj(page, (o) => o.kind === 'frame' && o.title.startsWith('Act I '));

  // ---- Notes: by the tool, and by double-clicking ----
  await key(page, 'n');
  let p = await toScreen(page, act1.x + 130, act1.y + 130);
  await page.mouse.click(p.x, p.y);
  await page.waitForSelector('.world-canvas__textbox', { timeout: 3000 });
  await page.keyboard.type('Mira leaves home');
  p = await toScreen(page, act1.x + 300, act1.y + 560);
  await page.mouse.click(p.x, p.y);
  await sleep(400);
  const note1 = await obj(page, (o) => o.kind === 'note');
  check(note1?.text === 'Mira leaves home', 'N and a click make a note, written in at once', JSON.stringify(note1));
  check(note1 && note1.x % 8 === 0 && note1.y % 8 === 0, 'it lands on the grid');
  check((await textOf(page, '.world-canvas__note')).includes('Mira leaves home'), 'the note shows its words');

  const act2 = await obj(page, (o) => o.kind === 'frame' && o.title.startsWith('Act II '));
  p = await toScreen(page, act2.x + 260, act2.y + 200);
  await dblclick(page, p.x, p.y);
  await page.waitForSelector('.world-canvas__quick', { timeout: 3000 });
  check(true, 'double-clicking the board offers what to add there');
  await clickText(page, '.world-canvas__quick .menu-item', 'Note');
  await page.waitForSelector('.world-canvas__textbox', { timeout: 3000 });
  await page.keyboard.type('The storm takes the harbour');
  await key(page, 'Escape');
  await sleep(300);
  const note2 = await obj(page, (o) => o.kind === 'note' && o.text.includes('storm'));
  check(!!note2 && note2.x >= act2.x && note2.x + note2.w <= act2.x + act2.w, 'the double-click’s note is where it was asked for', JSON.stringify(note2));

  // ---- A text ----
  await key(page, 't');
  p = await toScreen(page, act1.x + 30, act1.y + 440);
  await page.mouse.click(p.x, p.y);
  await page.waitForSelector('.world-canvas__richtext[contenteditable]', { timeout: 3000 });
  await page.keyboard.type('Where it begins: ');
  await key(page, 'b', ['Control']);
  await page.keyboard.type('Saltmarch');
  p = await toScreen(page, act1.x + 300, act1.y + 600);
  await page.mouse.click(p.x, p.y);
  await sleep(400);
  const text = await obj(page, (o) => o.kind === 'text');
  check(/Where it begins: .*<b>Saltmarch<\/b>/.test(text?.html ?? ''), 'T makes a text with bold kept', text?.html);

  // ---- The world's things dropped from the sidebar ----
  const sidebar = await page.$$eval('.branched-menu', (els) => els.map((e) => e.textContent).join(' '));
  check(sidebar.includes('Canvas') && sidebar.includes('Book two'), 'the sidebar lists the world’s canvases');
  const draggable = await page.$$eval('.branched-menu__item[draggable="true"]', (els) => els.map((e) => e.textContent));
  check(draggable.some((t) => t.includes('The Long Count')) && draggable.some((t) => t.includes('Salt and Ash')), 'timelines and stories in the sidebar can be dragged', draggable.join(' | '));
  await dropOn(page, 'application/x-liferos-world-card', ids.mira, await toScreen(page, act1.x + 380, act1.y + 300));
  const cardOn = await obj(page, (o) => o.kind === 'embed' && o.of === 'card');
  check(cardOn?.refId === ids.mira, 'a card dropped on the board is placed there');
  check((await textOf(page, '.world-canvas__embed--card')).includes('Mira Vell') && (await textOf(page, '.world-canvas__embed--card')).includes('A smuggler'), 'it shows the card as it is: name, type and its words');
  const act3 = await obj(page, (o) => o.kind === 'frame' && o.title.startsWith('Act III'));
  await dropOn(page, 'application/x-liferos-world-timeline', ids.timeline, await toScreen(page, act3.x + 260, act3.y + 150));
  await dropOn(page, 'application/x-liferos-world-story', ids.story, await toScreen(page, act3.x + 260, act3.y + 460));
  check((await textOf(page, '.world-canvas__embed--timeline')).includes('The Drowning'), 'a timeline on the board lists its events');
  check((await textOf(page, '.world-canvas__embed--story')).includes('Salt and Ash'), 'a story on the board shows its cover and title');
  await store(page, `const t = s.timelineById(a); await s.changeTimeline(a, (x) => ({ ...x, events: [...x.events, { ...x.events[0], id: 'ev-live', name: 'The Toll Riots', at: { y: 420 } }] }));`, ids.timeline);
  await page.waitForFunction(() => document.querySelector('.world-canvas__embed--timeline')?.textContent.includes('The Toll Riots'), { timeout: 4000 }).then(
    () => check(true, 'a timeline on the board shows a change to it at once'),
    () => check(false, 'a timeline on the board shows a change to it at once'),
  );

  // ---- An arrow from the note to the card ----
  await key(page, 'a');
  const n1 = await obj(page, (o) => o.id === note1.id);
  await drag(page, await toScreen(page, n1.x + n1.w / 2, n1.y + n1.h / 2), await toScreen(page, cardOn.x + cardOn.w / 2, cardOn.y + cardOn.h / 2));
  const arrow = await obj(page, (o) => o.kind === 'arrow');
  check(arrow?.from.id === note1.id && arrow?.to.id === cardOn.id, 'A and a drag from one thing to another joins them with an arrow', JSON.stringify(arrow));
  check((await page.$$('.world-canvas__arrowline')).length === 1, 'the arrow is drawn');
  await shot(page, 'canvas-board-dark');

  // ---- The inspector: an arrow's words and route; a note's colour ----
  await key(page, 'v');
  await page.evaluate(() => {
    const hit = document.querySelector('.world-canvas__hitline');
    const r = hit.getBoundingClientRect();
    window.__arrowAt = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  const arrowAt = await page.evaluate(() => window.__arrowAt);
  await page.mouse.click(arrowAt.x, arrowAt.y);
  await page.waitForSelector('.world-canvas .world-map__inspector', { timeout: 3000 });
  check((await textOf(page, '.world-map__inspector')).includes('Arrow'), 'clicking an arrow shows what can be changed about it');
  await page.type('.world-map__inspector input[aria-label="What the arrow says"]', 'needs');
  await key(page, 'Enter');
  await clickText(page, '.world-map__inspector .segmented__item', 'Curved');
  await sleep(300);
  let a1 = await obj(page, (o) => o.kind === 'arrow');
  check(a1.label === 'needs' && a1.route === 'curved', 'an arrow gets words and a curve', JSON.stringify(a1));
  check((await textOf(page, '.world-canvas__arrowlabel')).includes('needs'), 'its words show on it');
  p = await toScreen(page, n1.x + 20, n1.y + 20);
  await page.mouse.click(p.x, p.y);
  await page.waitForFunction(() => document.querySelector('.world-map__inspector')?.textContent.includes('Note'), { timeout: 3000 });
  await page.click('.world-map__inspector .world-canvas__swatch[aria-label="Colour #91D5FF"]');
  await sleep(300);
  check((await obj(page, (o) => o.id === note1.id)).color === '#91D5FF', 'a note’s colour is changed in the inspector');

  // ---- Moving a frame carries what's in it; the arrow follows ----
  const titleAt = await page.evaluate((id) => {
    const t = [...document.querySelectorAll('.world-canvas__frametitle')].find((e) => e.textContent.startsWith('Act I '));
    const r = t.getBoundingClientRect();
    return { x: r.left + 20, y: r.top + r.height / 2 };
  });
  const k = await scale(page);
  await drag(page, titleAt, { x: titleAt.x, y: titleAt.y + 160 * k });
  const act1After = await obj(page, (o) => o.id === act1.id);
  const n1After = await obj(page, (o) => o.id === note1.id);
  const cardAfter = await obj(page, (o) => o.id === cardOn.id);
  check(Math.abs(act1After.y - act1.y - 160) <= 8, 'a frame moves by its title', `${act1.y} → ${act1After.y}`);
  check(n1After.y - n1.y === act1After.y - act1.y && cardAfter.y - cardOn.y === act1After.y - act1.y, 'what the frame holds moves with it');
  check((await obj(page, (o) => o.kind === 'arrow')).from.id === note1.id, 'the arrow stays joined');
  check((await obj(page, (o) => o.kind === 'note' && o.id === note2.id)).y === note2.y, 'what’s in another frame stays put');

  // ---- Snapping to another note's edge ----
  await key(page, 'n');
  p = await toScreen(page, act2.x + 260, act2.y + 470);
  await page.mouse.click(p.x, p.y);
  await page.waitForSelector('.world-canvas__textbox', { timeout: 3000 });
  await page.keyboard.type('Tam finds the letter');
  await key(page, 'Escape');
  const note3 = await obj(page, (o) => o.kind === 'note' && o.text.startsWith('Tam'));
  const n2 = await obj(page, (o) => o.id === note2.id);
  const k2 = await scale(page);
  const from = await toScreen(page, note3.x + 40, note3.y + 40);
  await drag(page, from, { x: from.x + (n2.x + 3 - note3.x) * k2, y: from.y + 30 * k2 });
  const note3After = await obj(page, (o) => o.id === note3.id);
  check(note3After.x === n2.x, 'a note dragged near another’s edge lines up with it', `${note3After.x} vs ${n2.x}`);

  // ---- The pen ----
  await key(page, 'd');
  check(!!(await page.$('.world-canvas__options')), 'the pen shows its colours, sizes and lines');
  await page.click('.world-canvas__options .world-canvas__swatch[aria-label="Colour #C0392B"]');
  const penFrom = await toScreen(page, act3.x + 60, act3.y + 600);
  await page.mouse.move(penFrom.x, penFrom.y);
  await page.mouse.down();
  for (let i = 1; i <= 40; i += 1) await page.mouse.move(penFrom.x + i * 6, penFrom.y + Math.sin(i / 4) * 30);
  await page.mouse.up();
  await sleep(300);
  const stroke = await obj(page, (o) => o.kind === 'stroke');
  check(stroke && stroke.color === '#C0392B' && stroke.points.length >= 4 && stroke.points.length < 40, 'D draws a stroke, thinned to fewer points', String(stroke?.points.length));
  check((await page.$$('.world-canvas__stroke')).length >= 1, 'the stroke is drawn');

  // ---- A picture dropped in ----
  await key(page, 'v');
  const dropAt = await toScreen(page, act3.x + act3.w + 300, act3.y + 200);
  await page.evaluate(async (x, y) => {
    const c = document.createElement('canvas');
    c.width = 400;
    c.height = 200;
    const g = c.getContext('2d');
    g.fillStyle = '#2a6';
    g.fillRect(0, 0, 400, 200);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    const dt = new DataTransfer();
    dt.items.add(new File([blob], 'harbour.png', { type: 'image/png' }));
    const el = document.querySelector('.world-canvas__surface');
    el.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, clientX: x, clientY: y, bubbles: true, cancelable: true }));
    el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, clientX: x, clientY: y, bubbles: true, cancelable: true }));
  }, dropAt.x, dropAt.y);
  await page.waitForFunction(() => document.querySelector('.world-canvas__image img'), { timeout: 8000 }).then(
    () => check(true, 'a picture dropped on the board is kept as the world’s file and shown'),
    () => check(false, 'a picture dropped on the board is kept as the world’s file and shown'),
  );
  const image = await obj(page, (o) => o.kind === 'image');
  check(image && Math.abs(image.w / image.h - 2) < 0.05, 'it keeps its shape', JSON.stringify(image));

  // ---- Selecting by dragging, deleting, undo, duplicating, copy and paste ----
  const before = (await canvasNow(page)).objects.length;
  const n2Now = await obj(page, (o) => o.id === note2.id);
  const n3Now = await obj(page, (o) => o.id === note3.id);
  const boxFrom = await toScreen(page, Math.min(n2Now.x, n3Now.x) - 20, Math.min(n2Now.y, n3Now.y) - 20);
  const boxTo = await toScreen(page, Math.max(n2Now.x + n2Now.w, n3Now.x + n3Now.w) + 20, Math.max(n2Now.y + n2Now.h, n3Now.y + n3Now.h) + 20);
  await drag(page, boxFrom, boxTo);
  check((await page.$$('.world-canvas__note[data-selected]')).length === 2, 'dragging across the board selects what it covers', String((await page.$$('.world-canvas__note[data-selected]')).length));
  check((await textOf(page, '.world-map__inspector')).includes('2 things'), 'the inspector says how many');
  await key(page, 'Delete');
  check((await canvasNow(page)).objects.length === before - 2, 'Delete takes them off');
  await key(page, 'z', ['Control']);
  check((await canvasNow(page)).objects.length === before, 'Ctrl+Z brings them back');
  p = await toScreen(page, n1After.x + 20, n1After.y + 20);
  await page.mouse.click(p.x, p.y);
  await key(page, 'd', ['Control']);
  check((await canvasNow(page)).objects.filter((o) => o.kind === 'note' && o.text === 'Mira leaves home').length === 2, 'Ctrl+D duplicates');
  await key(page, 'c', ['Control']);
  await key(page, 'v', ['Control']);
  check((await canvasNow(page)).objects.filter((o) => o.kind === 'note' && o.text === 'Mira leaves home').length === 3, 'Ctrl+C and Ctrl+V copy');
  await key(page, 'z', ['Control']);
  await key(page, 'z', ['Control']);
  check((await canvasNow(page)).objects.filter((o) => o.kind === 'note' && o.text === 'Mira leaves home').length === 1, 'and undo takes the copies away');

  // ---- Wheel moves the board; Ctrl+wheel zooms ----
  const t0 = await page.$eval('.world-canvas__layer', (e) => e.style.transform);
  const mid = await page.$eval('.world-canvas__surface', (e) => {
    const r = e.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.move(mid.x, mid.y);
  await page.mouse.wheel({ deltaY: 200 });
  await sleep(200);
  const t1 = await page.$eval('.world-canvas__layer', (e) => e.style.transform);
  check(t1 !== t0 && /scale\(([\d.]+)\)/.exec(t1)[1] === /scale\(([\d.]+)\)/.exec(t0)[1], 'the wheel moves the board', `${t0} → ${t1}`);
  const zoom0 = await textOf(page, '.world-map__zoom');
  await page.keyboard.down('Control');
  await page.mouse.wheel({ deltaY: -300 });
  await page.keyboard.up('Control');
  await sleep(200);
  check((await textOf(page, '.world-map__zoom')) !== zoom0, 'Ctrl+wheel zooms', `${zoom0} → ${await textOf(page, '.world-map__zoom')}`);
  await key(page, '0');
  await shot(page, 'canvas-whole-dark');

  // ---- A card's On canvases, and search ----
  await store(page, `nav.openCardPage(a);`, ids.mira);
  await page.waitForFunction(() => document.body.textContent.includes('On canvases'), { timeout: 5000 });
  await clickText(page, '.crm-chip', 'Book two');
  await page.waitForSelector('.world-canvas__embed--card[data-selected]', { timeout: 5000 }).then(
    () => check(true, 'a card’s On canvases opens the canvas at the card, chosen'),
    () => check(false, 'a card’s On canvases opens the canvas at the card, chosen'),
  );
  await page.type('input[aria-label="Search this world"]', 'confrontation');
  await page.waitForFunction(() => document.querySelector('.world-search__results')?.textContent.includes('Book two'), { timeout: 3000 }).then(
    () => check(true, 'search finds a canvas by what its frames say'),
    () => check(false, 'search finds a canvas by what its frames say'),
  );
  await page.click('.world-search__clear');
  await page.$eval('input[aria-label="Search this world"]', (e) => e.blur());
  await sleep(200);

  // ---- Agents' tools ----
  const agent = await page.evaluate(async (me) => {
    const mod = (name) => import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(name)) ?? name);
    const tools = await mod('/src/lib/connector/worlds.ts');
    const s = await mod('/src/lib/worlds/store.ts');
    const run = (tool, args) => tools.runWorldsTool(me, { [me]: { name: 'Sam Carter' } }, { id: 'j', tool, args, agent: { name: 'Writer' }, at: new Date().toISOString(), connection: {} });
    const out = {};
    const w = s.worldsState().worlds[0].id;
    const list = (await run('worlds_list_canvases', { worldId: w })).result;
    out.list = list;
    const c = list[0].id;
    out.read = (await run('worlds_get_canvas', { canvasId: c })).result;
    out.added = (await run('worlds_add_to_canvas', { canvasId: c, items: [{ kind: 'note', text: 'Tam learns the truth', inFrame: 'Act II · The confrontation', color: 'pink' }, { kind: 'card', name: 'Tamsin Vell', inFrame: 'Act II · The confrontation' }, { kind: 'frame', text: 'Epilogue', color: 'emerald' }] })).result.added;
    out.joined = (await run('worlds_connect_on_canvas', { canvasId: c, from: 'Tam learns the truth', to: 'Tamsin Vell', label: 'changes' })).result;
    const noteId = out.added[0].id;
    out.changed = (await run('worlds_change_canvas_item', { canvasId: c, itemId: noteId, text: 'Tam learns everything', inFrame: 'Epilogue' })).result;
    const after = s.canvasById(c);
    const note = after.objects.find((o) => o.id === noteId);
    const epi = after.objects.find((o) => o.kind === 'frame' && o.title === 'Epilogue');
    const act2 = after.objects.find((o) => o.kind === 'frame' && o.title.startsWith('Act II '));
    const cardTam = after.objects.find((o) => o.id === out.added[1].id);
    out.inEpilogue = note.x >= epi.x && note.y >= epi.y && note.x + note.w <= epi.x + epi.w && note.y + note.h <= epi.y + epi.h;
    out.tamInAct2 = cardTam.x >= act2.x && cardTam.x + cardTam.w <= act2.x + act2.w && cardTam.y >= act2.y && cardTam.y + cardTam.h <= act2.y + act2.h;
    out.overlapFree = !after.objects.filter((o) => o.id !== cardTam.id && o.kind !== 'frame' && 'w' in o).some((o) => o.x < cardTam.x + cardTam.w && o.x + o.w > cardTam.x && o.y < cardTam.y + cardTam.h && o.y + o.h > cardTam.y);
    out.by = after.by;
    out.reread = (await run('worlds_get_canvas', { canvasId: c })).result;
    out.removed = (await run('worlds_remove_canvas_item', { canvasId: c, itemId: noteId })).result.removed.length;
    out.arrowsGone = !s.canvasById(c).objects.some((o) => o.kind === 'arrow' && (o.from.id === noteId || o.to.id === noteId));
    try {
      await run('worlds_add_to_canvas', { canvasId: c, items: [{ kind: 'card', name: 'Nobody' }] });
    } catch (e) {
      out.refused = String(e.message);
    }
    try {
      await run('worlds_connect_on_canvas', { canvasId: c, from: 'Nothing here', to: 'Tamsin Vell' });
    } catch (e) {
      out.refusedArrow = String(e.message);
    }
    out.made = (await run('worlds_create_canvas', { worldId: w, name: 'Who knows whom', start: 'web' })).result;
    return out;
  }, ME);
  check(agent.list.length === 1 && agent.list[0].frames.length === 3 && /notes/.test(agent.list[0].holds), 'agents list canvases with their frames and what’s on them', JSON.stringify(agent.list));
  const act1Read = agent.read.frames.find((f) => f.title.startsWith('Act I '));
  check(act1Read && act1Read.holds.some((h) => h.says === 'Mira leaves home') && act1Read.holds.some((h) => h.kind === 'card' && h.says === 'Mira Vell'), 'agents read a frame with what it holds, cards by name', JSON.stringify(act1Read?.holds.map((h) => h.says)));
  check(agent.read.arrows.some((x) => x.reads === 'Mira leaves home → needs → Mira Vell'), 'agents read arrows as from → words → to', JSON.stringify(agent.read.arrows));
  check(agent.read.outsideFrames.some((h) => h.kind === 'image' && h.says === 'a picture') && agent.read.outsideFrames.some((h) => h.says === 'a drawing'), 'pictures and drawings are only named', JSON.stringify(agent.read.outsideFrames.map((h) => h.says)));
  check(agent.added.length === 3 && agent.tamInAct2 && agent.overlapFree, 'an agent puts a card in a frame where it covers nothing');
  check(agent.joined.reads === 'Tam learns the truth → changes → Tamsin Vell', 'an agent joins two things by what they say', agent.joined?.reads);
  check(agent.changed.says === 'Tam learns everything' && agent.inEpilogue, 'an agent changes a note’s words and moves it into a frame');
  check(/^Writer/.test(agent.by ?? ''), 'the canvas says the agent changed it', agent.by);
  check(agent.reread.frames.find((f) => f.title === 'Epilogue')?.holds.some((h) => h.says === 'Tam learns everything'), 'and reading again shows it there');
  check(agent.removed === 1 && agent.arrowsGone, 'an agent takes a note off, its arrows with it');
  check(/no card called “Nobody”/.test(agent.refused ?? ''), 'a card the world hasn’t got is refused in words', agent.refused);
  check(/Nothing on Book two is “Nothing here”/.test(agent.refusedArrow ?? ''), 'something not on the canvas is refused in words', agent.refusedArrow);
  check(agent.made.outsideFrames.filter((h) => h.kind === 'note').length === 7 && agent.made.arrows.length === 6, 'an agent starts a canvas as a web of people');
  await sleep(400);
  await key(page, '0');
  check((await textOf(page, '.world-canvas__layer')).includes('Epilogue'), 'the open canvas shows the agent’s changes at once');
  await shot(page, 'canvas-agent-dark');

  // ---- Another tab follows ----
  const other = await browser.newPage();
  watch(other);
  await other.evaluateOnNewDocument(() => sessionStorage.setItem('liferos.stayLocal', 'yes'));
  await other.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  await page.emulateFocusedPage(true);
  await other.emulateFocusedPage(true);
  await other.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await other.waitForSelector('.world-canvas__surface', { timeout: 120_000 });
  const cId = (await canvasNow(page)).id;
  await sleep(800);
  const near = await other.evaluate(() => {
    const surface = document.querySelector('.world-canvas__surface').getBoundingClientRect();
    const m = /translate\(([-\d.e]+)px, ([-\d.e]+)px\) scale\(([-\d.e]+)\)/.exec(document.querySelector('.world-canvas__layer').style.transform);
    return { x: Math.round((surface.width / 2 - Number(m[1])) / Number(m[3])), y: Math.round((surface.height / 2 - Number(m[2])) / Number(m[3])) };
  });
  await store(page, `await s.changeCanvas(a[0], (c) => ({ ...c, objects: [...c.objects, { id: 'note-tab', kind: 'note', x: a[1].x - 100, y: a[1].y - 80, w: 200, h: 160, text: 'From the other tab', color: '#FFADD2' }] }));`, [cId, near]);
  await other.waitForFunction(() => document.querySelector('.world-canvas__layer')?.textContent.includes('From the other tab'), { timeout: 10_000 }).then(
    () => check(true, 'a note put on the canvas in one tab shows in the other at once'),
    async () => {
      await shot(other, 'other-tab-failed');
      check(false, 'a note put on the canvas in one tab shows in the other at once');
    },
  );
  await other.close();

  // ---- The light look ----
  await page.evaluate(() => {
    localStorage.setItem('liferos.theme', 'light');
    document.documentElement.classList.remove('dark');
  });
  await sleep(400);
  await key(page, '0');
  await shot(page, 'canvas-light');
  await store(page, `nav.openView('canvases');`);
  await page.waitForSelector('.world-canvascard__sketch', { timeout: 5000 });
  check((await page.$$('.world-canvascard')).length === 2, 'the Canvas tab lists both canvases with a sketch of each');
  await shot(page, 'canvases-light');

  // ---- Deleting a canvas ----
  await store(page, `nav.openCanvas(a);`, cId);
  await page.waitForSelector('.world-canvas__surface', { timeout: 5000 });
  await page.click('button[aria-label="More for this canvas"]');
  await page.waitForFunction(() => [...document.querySelectorAll('[role="menuitem"]')].some((e) => e.textContent.includes('Delete canvas')), { timeout: 3000 });
  await sleep(200);
  await clickText(page, '[role="menuitem"]', 'Delete canvas');
  await page.waitForSelector('.confirm-dialog', { timeout: 3000 });
  await clickText(page, '.confirm-dialog button', 'Delete canvas');
  await sleep(600);
  check(!(await store(page, `return !!s.canvasById(a);`, cId)), 'a canvas is deleted after asking');
  check(!!(await store(page, `return !!s.cardById(a);`, ids.mira)), 'its cards stay in the world');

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
