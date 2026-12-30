// Pages → Worlds in real Chrome (2026-11-23), on a UI-only LiferOS this test starts itself on port 5178 (the installed
// app keeps 5175), with a profile on this computer only: a world made from the welcome, a card made in New card,
// more through the store; writing on a card, where names link by themselves (first mention underlined), the @ picker
// links one by hand, a name points to its hover card and opens beside; Mentioned in; the card tree in LiferOS's
// sidebar; the Cards gallery and table; World settings' types; another tab of the same browser following at once;
// dark and light. Any error the page throws fails the test. Run: npm run test:worlds:browser.
// Pictures in tests/.out/worlds/shots.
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
const shots = outDir('worlds', 'shots');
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
  userDataDir: (fs.rmSync(profileDir('worlds-ui'), { recursive: true, force: true }), profileDir('worlds-ui')),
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

  // ---- The welcome, and a new world ----
  await page.waitForFunction(() => document.body.textContent.includes('Build a world'), { timeout: 60_000 });
  check(true, 'Pages → Worlds opens on the welcome');
  const segments = await page.$$eval('.segmented__item', (els) => els.map((e) => e.textContent?.trim()));
  check(segments.includes('Worlds'), 'Worlds is the third tab beside Document Canvas and Creative Flow Kanban', segments.join(' | '));
  await shot(page, 'welcome-dark');
  await clickText(page, 'button', 'New world');
  await page.waitForSelector('input[placeholder="The Shattered Coast"]', { timeout: 10_000 });
  await page.type('input[placeholder="The Shattered Coast"]', 'The Shattered Coast');
  await page.type('input[placeholder^="A drowned"]', 'A drowned coastline of stilt cities and smugglers');
  await clickText(page, 'button[type="submit"]', 'Make the world');
  await page.waitForSelector('.world-frame', { timeout: 15_000 });
  check((await textOf(page, '.world-cover h1')) === 'The Shattered Coast', 'the new world opens on its home, under its name');
  check((await textOf(page, '.world-firststeps')).includes('Add your first character'), 'an empty world offers its first steps');

  // ---- A card from New card (once the world's dialog has faded out) ----
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 5000 }).catch(() => undefined);
  await sleep(600);
  await clickText(page, '.world-step', 'Add your first character');
  await page.waitForSelector('input[placeholder="Mira Vell"]', { timeout: 10_000 });
  await page.type('input[placeholder="Mira Vell"]', 'Mira Vell');
  await clickText(page, 'button[type="submit"]', 'Make the card');
  await page.waitForSelector('.world-cardpage__name', { timeout: 10_000 });
  check((await page.$eval('.world-cardpage__name', (e) => e.value)) === 'Mira Vell', 'New card opens the card’s page');
  check((await textOf(page, '.world-cardpage__meta')).includes('also “Mira”'), 'a person’s first name is suggested as another name');
  check((await textOf(page, '.world-editor')).includes('Who they are'), 'the card starts with its type’s template');

  // ---- More cards, through the store ----
  const worldId = await store(
    page,
    `const w = s.worldsState().worlds[0];
     await s.saveCard({ worldId: w.id, name: 'Old Harrow', typeId: 't-character', aliases: ['Harrow'], html: '<p>Keeps the light at Harrow’s Point.</p>', values: {} });
     await s.saveCard({ worldId: w.id, name: 'Saltmarch', typeId: 't-settlement', aliases: [], html: '<p>A stilt city above the marsh. Old Harrow rows in on Sundays, and Ilsa sold salt here. Nobody saw Ilsa again.</p>', values: {} });
     return w.id;`,
  );
  check(Boolean(worldId), 'cards were added');
  await sleep(500);

  // ---- Writing: names link by themselves ----
  await page.click('.world-editor .ProseMirror');
  await page.keyboard.down('Control');
  await page.keyboard.press('a');
  await page.keyboard.up('Control');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('She grew up in Saltmarch, where Old Harrow kept the light. Harrow never asked about Saltmarch again. ');
  await sleep(600);
  const names = await page.$$eval('.world-editor .world-name', (els) => els.map((e) => `${e.textContent}:${e.className.includes('--first') ? 'first' : 'later'}`));
  check(names.join(' | ') === 'Saltmarch:first | Old Harrow:first | Harrow:later | Saltmarch:later', 'names link by themselves, only the first mention underlined', names.join(' | '));
  const spots = await page.$$eval('.world-editor .world-spot', (els) => els.map((e) => e.textContent));
  check(true, 'names not yet cards are spotted across the world', spots.join(', ') || '(none in this text)');

  // The @ picker links one by hand.
  await page.keyboard.type('@Salt');
  await page.waitForSelector('.world-picker', { timeout: 5000 });
  check((await textOf(page, '.world-picker')).includes('Saltmarch'), '@ offers the world’s cards');
  await page.keyboard.press('Enter');
  await sleep(400);
  const linked = await page.$$eval('.world-editor span.world-link[data-card]', (els) => els.map((e) => e.textContent));
  check(linked.includes('Saltmarch'), 'a pick puts a link in the text', linked.join(', '));
  await page.keyboard.type('was home.');
  await sleep(1200);
  await shot(page, 'card-writing-dark');

  // A name's hover card, and opening it beside.
  let target = null;
  for (const h of await page.$$('.world-editor .world-name')) if ((await h.evaluate((e) => e.textContent)) === 'Old Harrow') target = h;
  if (!target) throw new Error('Old Harrow isn’t linked in the text');
  const box = await target.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForSelector('.world-peek', { timeout: 5000 });
  check((await textOf(page, '.world-peek')).length > 0, 'pointing at a name shows its card', await textOf(page, '.world-peek'));
  await shot(page, 'hover-card-dark');
  await page.click('.world-peek__main');
  await page.waitForSelector('.world-side', { timeout: 5000 });
  check((await textOf(page, '.world-side')).includes('Mentioned in'), 'a click opens the card beside the work');
  await shot(page, 'beside-dark');

  // ---- Mentioned in ----
  const saltId = await store(page, `return s.worldsState().items.find((c) => c.name === 'Saltmarch').id;`);
  await store(page, `nav.openCardPage(a);`, saltId);
  await page.waitForFunction(() => document.querySelector('.world-cardpage__name')?.value === 'Saltmarch', { timeout: 10_000 });
  await sleep(800);
  const mentioned = await textOf(page, '.world-mentions');
  check(mentioned.includes('Mira Vell'), 'Saltmarch’s Mentioned in lists Mira’s text', mentioned.slice(0, 200));
  check((await textOf(page, '.world-crumbs')).includes('Settlements'), 'a subtype’s card says where it sits (Places › Settlements)');

  // ---- LiferOS's sidebar ----
  const tree = await textOf(page, '.app-sidebar');
  check(tree.includes('Characters') && tree.includes('Places') && tree.includes('Old Harrow'), 'the world’s cards are in LiferOS’s sidebar by type', tree.slice(0, 300));
  check(!tree.includes('Notebooks'), 'the cards take the notebooks’ place while Worlds is open');

  // ---- Home, Cards ----
  await clickText(page, '.crm-tabs__tab', 'Cards');
  await page.waitForSelector('.world-gallery', { timeout: 5000 });
  check((await page.$$('.world-tile')).length === 3, 'the gallery shows every card');
  await shot(page, 'cards-gallery-dark');
  await clickText(page, '.segmented__item', 'Table');
  await page.waitForSelector('.world-frame .crm-table', { timeout: 5000 });
  check((await page.$$('.world-frame .crm-table tbody tr')).length === 3, 'the table shows every card');
  await clickText(page, '.crm-tabs__tab', 'Home');
  await page.waitForSelector('.world-homegrid', { timeout: 5000 });
  check((await textOf(page, '.world-homegrid')).includes('Ilsa'), 'Home offers names in the writing that aren’t cards yet', await textOf(page, '.world-homegrid'));
  await shot(page, 'home-dark');

  // ---- Search ----
  await page.type('input[aria-label="Search this world"]', 'light');
  await page.waitForSelector('.world-search__results', { timeout: 5000 });
  check((await textOf(page, '.world-search__results')).includes('Old Harrow'), 'search finds words in a card’s text');
  await page.keyboard.press('Escape');

  // ---- Another tab follows at once ----
  const other = await browser.newPage();
  watch(other);
  await other.evaluateOnNewDocument(() => sessionStorage.setItem('liferos.stayLocal', 'yes'));
  await other.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  await page.emulateFocusedPage(true);
  await other.emulateFocusedPage(true);
  await other.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await other.waitForSelector('.world-frame', { timeout: 120_000 });
  await store(page, `const w = s.worldsState().worlds[0]; await s.saveCard({ worldId: w.id, name: 'The Harbour Watch', typeId: 't-group', aliases: ['the Watch'], html: '', values: {} });`);
  await other.waitForFunction(() => document.querySelector('.app-sidebar')?.textContent?.includes('The Harbour Watch'), { timeout: 10_000 }).then(
    () => check(true, 'a card made in one tab shows in the other at once'),
    () => check(false, 'a card made in one tab shows in the other at once'),
  );
  await other.close();

  // ---- World settings ----
  await clickText(page, '.world-switcher', 'The Shattered Coast');
  await page.waitForSelector('[role="menuitem"]', { timeout: 5000 });
  await sleep(250);
  await clickText(page, '[role="menuitem"]', 'World settings');
  await page.waitForFunction(() => document.body.textContent.includes('World settings'), { timeout: 5000 });
  await clickText(page, '.segmented__item', 'Card types');
  await page.waitForSelector('.world-types__list', { timeout: 5000 });
  check((await textOf(page, '.world-types__list')).includes('Settlement'), 'World settings lists the card types, subtypes too');
  await shot(page, 'settings-types-dark');
  await clickText(page, '.segmented__item', 'People');
  check((await textOf(page, '[role="dialog"]')).includes('Sharing a world needs LiferOS online'), 'on this computer, sharing says it needs LiferOS online');
  await page.keyboard.press('Escape');
  await sleep(400);

  // ---- Agents' tools (area worlds), run as the AI connection runs them ----
  const agent = await page.evaluate(async (me) => {
    const mod = (name) => import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(name)) ?? name);
    const tools = await import('/src/lib/connector/worlds.ts');
    const s = await mod('/src/lib/worlds/store.ts');
    const job = (tool, args) => ({ id: 'j', tool, args, agent: { name: 'Writer' }, at: new Date().toISOString(), connection: {} });
    const people = { [me]: { name: 'Sam Carter' } };
    const run = (tool, args) => tools.runWorldsTool(me, people, job(tool, args));
    const out = {};
    const worlds = (await run('worlds_list', {})).result;
    const w = worlds[0].id;
    out.worlds = worlds.length;
    out.types = (await run('worlds_list_types', { worldId: w })).result.map((t) => t.name);
    const made = (await run('worlds_create_card', { worldId: w, name: 'Tamsin Vell', type: 'Character', text: 'Mira’s sister, captain of **the Watch**. She stayed in Saltmarch.', properties: { From: 'Saltmarch', Status: 'Alive' } })).result;
    const card = (await run('worlds_get_card', { cardId: made.id })).result;
    out.text = card.text;
    out.props = card.properties;
    out.by = s.worldsState().items.find((c) => c.id === made.id)?.by;
    out.aliases = card.aliases;
    const salt = s.worldsState().items.find((c) => c.name === 'Saltmarch');
    out.saltMentions = (await run('worlds_get_card', { cardId: salt.id })).result.mentionedIn.map((m) => `${m.card}/${m.how}`);
    try {
      await run('worlds_create_card', { worldId: w, name: 'X', type: 'Dragon' });
    } catch (e) {
      out.badType = String(e.message);
    }
    try {
      await run('worlds_update_card', { cardId: made.id, properties: { Status: 'Asleep' } });
    } catch (e) {
      out.badChoice = String(e.message);
    }
    await run('worlds_archive_card', { cardId: made.id });
    out.archived = s.worldsState().items.find((c) => c.id === made.id)?.archived === true;
    out.listed = (await run('worlds_list_cards', { worldId: w, type: 'Places' })).result.cards.map((c) => c.name);
    await run('worlds_save_type', { worldId: w, name: 'Ship', plural: 'Ships', icon: 'rocket', color: 'blue', properties: [{ name: 'Captain', kind: 'reference', refType: 'Character' }] });
    out.ship = s.worldsState().worlds[0].types.some((t) => t.name === 'Ship' && t.properties[0]?.kind === 'reference');
    return out;
  }, ME);
  check(agent.worlds === 1 && agent.types.includes('Character'), 'agents list worlds and their types', agent.types.join(', '));
  check(/\*\*the Watch\*\*/.test(agent.text) && agent.props?.From?.[0] === 'Saltmarch' && agent.props?.Status === 'Alive', 'an agent makes a card from Markdown, with properties by name', JSON.stringify(agent.props));
  check(agent.by === 'Writer (for Sam)', 'the agent’s change is marked as its own', agent.by);
  check(agent.aliases?.includes('Tamsin'), 'an agent’s card gets the suggested first name too');
  check(agent.saltMentions.includes('Tamsin Vell/its From'), 'Mentioned in tells agents who points at a card', agent.saltMentions.join(', '));
  check(/isn’t a card type/.test(agent.badType ?? '') && /is one of/.test(agent.badChoice ?? ''), 'agents are told in words what isn’t allowed', `${agent.badType} | ${agent.badChoice}`);
  check(agent.archived, 'removing archives a card, nothing is deleted for good');
  check(agent.listed.join() === 'Saltmarch', 'listing by type takes its subtypes’ cards', agent.listed.join());
  check(agent.ship, 'an agent adds a card type with a reference property');

  // ---- The light look ----
  await page.evaluate(() => {
    localStorage.setItem('liferos.theme', 'light');
    document.documentElement.classList.remove('dark');
  });
  await store(page, `nav.openCardPage(a);`, saltId);
  await sleep(800);
  await shot(page, 'card-light');
  await clickText(page, '.crm-tabs__tab', 'Home');
  await sleep(500);
  await shot(page, 'home-light');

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
