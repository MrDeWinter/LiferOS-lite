// Worlds' extras (Stage 8, 2026-11-25) in real Chrome, on a UI-only LiferOS this test starts itself on port 5178 (the
// installed app keeps 5175): eras (a card's own version in one, gone in another, the banner and the way back); the
// world's look from a starter; a language with a word that shows its meaning on hover in a card's text; a
// conversation and a voice memo put in by "/"; the world downloaded as a zip and brought back as a new world (new ids,
// its memo's recording with it); an Obsidian vault brought in as cards; a guided card filled in with no helper and
// put back; writing goals in the Writing tab; a map painted and saved, with its pins kept; and the phone's questions
// about worlds (a capture sent twice made once, a memo). Any error the page throws fails the test.
// Run: npm run test:worlds:extras. Pictures in tests/.out/worlds/extras.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT, TEST_PERSON as ME, check, finish, outDir, profileDir, puppeteer as loadPuppeteer, sleep } from '../helpers.mjs';

const { createServer } = await import('vite');
const react = (await import('@vitejs/plugin-react')).default;
const tailwindcss = (await import('@tailwindcss/vite')).default;
const { gevShellPlugin } = await import('../../vite-plugins/gevShell.mjs');
const { gevContainerUnitsPlugin } = await import('../../vite-plugins/gevContainerUnits.mjs');
const JSZip = createRequire(path.join(ROOT, 'package.json'))('jszip');

const PORT = 5178;
const ORIGIN = `http://localhost:${PORT}`;
const shots = outDir('worlds', 'extras');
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

// An Obsidian vault, as a zip.
const vault = new JSZip();
vault.file('Coast/.obsidian/app.json', '{}');
vault.file('Coast/People/Captain Rook.md', '---\naliases: [Rook]\nborn: 380 AS\n---\n# Captain Rook\nWatches the harbour of [[Saltmarch]].');
vault.file('Coast/Places/Saltmarch.md', 'A town on stilts.');
const vaultFile = path.join(shots, 'vault.zip');
fs.writeFileSync(vaultFile, await vault.generateAsync({ type: 'nodebuffer' }));

const puppeteer = loadPuppeteer();
const browser = await puppeteer.launch({
  headless: true,
  protocolTimeout: 180_000,
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  userDataDir: (fs.rmSync(profileDir('worlds-extras'), { recursive: true, force: true }), profileDir('worlds-extras')),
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
async function clickText(page, selector, text) {
  for (const h of await page.$$(selector)) if (((await h.evaluate((e) => e.textContent)) ?? '').includes(text)) return void (await h.click());
  throw new Error(`Nothing like “${text}” to click (${selector})`);
}
const waitText = (page, text, timeout = 8000) => page.waitForFunction((t) => document.body.textContent.includes(t), { timeout }, text);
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
async function menu(page, trigger, item) {
  await page.click(trigger);
  await page.waitForFunction((t) => [...document.querySelectorAll('[role="menuitem"]')].some((e) => e.textContent.includes(t)), { timeout: 4000 }, item);
  await sleep(150);
  await clickText(page, '[role="menuitem"]', item);
  await sleep(300);
}
async function slash(page, item) {
  await page.keyboard.type('/');
  await page.waitForFunction((t) => [...document.querySelectorAll('[role="option"], .slash-item, button')].some((e) => e.textContent.includes(t)), { timeout: 4000 }, item);
  await page.keyboard.type(item.split(' ')[0].toLowerCase());
  await sleep(250);
  await page.keyboard.press('Enter');
  await sleep(400);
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

  const ids = await store(page, `
    const w = await s.createWorld({ name: 'The Salt Coast', genre: 'fantasy' });
    nav.openWorld(w.id);
    const mk = (name, html) => s.saveCard({ worldId: w.id, name, typeId: 't-character', aliases: [], html, values: {} });
    const mira = await mk('Mira Vell', '<p>A smuggler who swears by the thalor.</p>');
    const blank = await mk('Olek Harrow', '');
    await s.saveWorld({ ...s.worldById(w.id), eras: [{ id: 'era-young', name: 'Before the Flood', hue: 30 }, { id: 'era-late', name: 'After the Flood' }] });
    return { world: w.id, mira: mira.id, blank: blank.id };
  `);
  await page.waitForSelector('.world-frame', { timeout: 15_000 });

  // ---- Eras ----
  await store(page, `nav.openCardPage(a);`, ids.mira);
  await waitText(page, 'A smuggler');
  await menu(page, '.world-era-btn', 'Before the Flood');
  await page.waitForSelector('.world-era-card', { timeout: 5000 });
  check(true, 'choosing an era shows it on the card');
  await clickText(page, '.world-era-card button', 'Make a version for');
  await sleep(500);
  check(!!(await store(page, `return s.cardById(a).eras?.['era-young'];`, ids.mira)), 'a card gets its own version in an era');
  await page.click('.world-editor .ProseMirror');
  await page.keyboard.down('Control');
  await page.keyboard.press('End');
  await page.keyboard.up('Control');
  await page.keyboard.type(' Young then, and reckless.');
  await sleep(2500);
  const era = await store(page, `const c = s.cardById(a); return { own: c.html, then: c.eras['era-young'].html ?? '' };`, ids.mira);
  check(era.then.includes('reckless') && !era.own.includes('reckless'), 'writing in an era writes into its version, not the card as it always is', JSON.stringify(era));
  await shot(page, 'era-card');
  await menu(page, '.world-era-btn', 'After the Flood');
  await page.waitForSelector('.world-era-card', { timeout: 5000 });
  await clickText(page, '.world-era-card button', 'Not there then');
  await sleep(500);
  check((await store(page, `return s.cardById(a).eras?.['era-late']?.gone;`, ids.mira)) === true, 'a card can be gone in an era');
  await store(page, `nav.openView('cards');`);
  await sleep(500);
  check(!(await page.evaluate(() => document.querySelector('.world-frame')?.textContent.includes('Mira Vell'))), 'gone in that era, the card isn’t listed there');
  await menu(page, '.world-era-btn', 'As it always is');
  await sleep(400);
  check(await page.evaluate(() => document.querySelector('.world-frame')?.textContent.includes('Mira Vell')), 'as it always is, it’s back');

  // ---- The world's look ----
  await menu(page, '.world-switcher', 'The world’s look');
  await page.waitForSelector('.world-look__starter', { timeout: 4000 });
  await clickText(page, '.world-look__starter', 'Parchment and ink');
  await clickText(page, '.crm-dialog button[type="submit"]', 'Use this look');
  await sleep(600);
  const look = await store(page, `return s.worldById(a);`, ids.world);
  check(look.hue === 32 && look.theme?.headingFont === 'gambetta' && look.theme?.grain === true, 'a starter look sets the world’s colour, fonts and grain', JSON.stringify(look.theme));
  check(await page.$eval('.world-frame', (e) => e.className.includes('world-frame--grain') && e.className.includes('world-frame--themed')), 'the frame wears it');
  await shot(page, 'look');

  // ---- A language, and its word in a card's text ----
  await store(page, `nav.openView('languages');`);
  await waitText(page, 'Start a language');
  await clickText(page, 'button', 'New language');
  await page.waitForSelector('input[placeholder="Old Coastal"]', { timeout: 4000 });
  await page.type('input[placeholder="Old Coastal"]', 'Old Coastal');
  await clickText(page, '.crm-dialog button[type="submit"]', 'Make it');
  await waitText(page, 'No words yet');
  await clickText(page, 'button', 'A word');
  await page.waitForSelector('.crm-dialog input', { timeout: 4000 });
  const inputs = await page.$$('.crm-dialog input');
  await inputs[0].type('thalor');
  await inputs[1].type('the sea that takes');
  await clickText(page, '.crm-dialog button[type="submit"]', 'Save');
  await sleep(500);
  check((await store(page, `return s.languagesOf(a)[0]?.words.map((w) => w.word);`, ids.world))?.includes('thalor'), 'a word goes into the dictionary');
  await store(page, `nav.openCardPage(a);`, ids.mira);
  await page.waitForSelector('[data-world-word]', { timeout: 6000 });
  const mark = await page.$('[data-world-word]');
  const box = await mark.boundingBox();
  await page.mouse.move(box.x + 4, box.y + 4);
  await waitText(page, 'the sea that takes', 4000);
  check(true, 'a word of the world’s language shows its meaning on hover');
  await shot(page, 'word-peek');

  // ---- A conversation and a voice memo by "/" ----
  await page.mouse.move(10, 10);
  await sleep(400);
  // The end of the text, through the editor itself (a click can land before the word's hover card has gone).
  await page.evaluate(() => document.querySelector('.world-editor .ProseMirror').editor.commands.focus('end'));
  await sleep(200);
  await page.keyboard.press('Enter');
  await slash(page, 'Conversation');
  await page.waitForSelector('[data-world-conversation]', { timeout: 4000 });
  await page.keyboard.type('Where is the ledger?');
  // Who says it: a card from the speaker's picker.
  const speak = async (index, who) => {
    const chips = await page.$$('.world-line__speaker');
    await chips[index].click();
    await page.waitForSelector('.world-line__menu input', { timeout: 3000 });
    await page.type('.world-line__menu input', who);
    await sleep(250);
    await clickText(page, '.world-line__menu .menu-item', who);
    await sleep(300);
  };
  await speak(0, 'Mira Vell');
  await page.click('.world-line__text');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Under the tide.');
  await speak(1, 'Olek Harrow');
  await sleep(2500);
  const convo = await store(page, `return s.cardById(a).html;`, ids.mira);
  const inside = /<div data-world-conversation[^>]*>([\s\S]*?)<\/div>/.exec(convo)?.[1] ?? '';
  check(inside.includes('Where is the ledger?') && inside.includes('Under the tide.'), 'a conversation’s lines are typed into it', convo.slice(0, 500));
  check(inside.includes(`data-speaker="card:${ids.mira}"`) && inside.includes(`data-speaker="card:${ids.blank}"`), 'each line keeps who says it', inside);
  const lines = await page.$$('.world-line__text');
  await lines[lines.length - 1].click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await slash(page, 'Voice memo');
  await page.waitForSelector('.world-memo', { timeout: 4000 });
  check((await page.$eval('.world-memo', (e) => e.textContent)).includes('Press the microphone'), 'a voice memo goes in, ready to record');
  await sleep(2500);
  const order = await store(page, `return s.cardById(a).html;`, ids.mira);
  check(order.startsWith('<p>A smuggler') && order.indexOf('data-world-conversation') < order.indexOf('data-world-memo'), 'the text stays in its order: the card’s words, the conversation, the memo', order);
  check(await page.evaluate(() => { const ed = document.querySelector('.world-editor .ProseMirror'); return ed.firstElementChild?.textContent.startsWith('A smuggler'); }), 'and it shows in that order');
  await shot(page, 'conversation-memo');
  await page.click('.world-memo button[aria-label="Delete the memo"]');
  await sleep(300);
  check(!(await page.$('.world-memo')), 'an empty memo can be taken out');

  // ---- A memo from the phone, and the world as a zip and back ----
  const phone = await store(page, `
    const w = await mod('/src/lib/companion/worlds.ts');
    const job = (op, args) => ({ id: 'j', area: 'workspace', op, args, device: { id: 'ph', name: 'Pixel', access: { temple: true, workspace: true, crm: true, mail: true, chat: true } }, at: new Date().toISOString() });
    const home = await w.answerWorlds(job('worlds', {}), a.me);
    const one = await w.answerWorlds(job('world-capture', { opId: 'cap1', worldId: a.world, name: 'Captain Rook', typeId: 't-character', markdown: 'Runs the harbour watch.' }), a.me);
    const two = await w.answerWorlds(job('world-capture', { opId: 'cap1', worldId: a.world, name: 'Captain Rook', typeId: 't-character', markdown: 'Runs the harbour watch.' }), a.me);
    await w.answerWorlds(job('world-capture', { opId: 'cap2', cardId: a.mira, markdown: 'She owes the Ledger.' }), a.me);
    await w.answerWorlds(job('world-capture', { opId: 'cap2', cardId: a.mira, markdown: 'She owes the Ledger.' }), a.me);
    // Not a real recording: Whisper isn't asked to write anything down in the test.
    const memo = await w.answerWorlds(job('world-memo', { opId: 'memo1', cardId: a.mira, seconds: 4, files: [{ name: 'memo.m4a', type: 'audio/mp4', data: btoa('not really sound') }] }), a.me);
    const world = await w.answerWorlds(job('world', { id: a.world }), a.me);
    const card = await w.answerWorlds(job('world-card', { id: a.mira }), a.me);
    const rooks = s.cardsOf(a.world).filter((c) => c.name === 'Captain Rook').length;
    const owes = (s.cardById(a.mira).html.match(/owes the Ledger/g) ?? []).length;
    return { worlds: home.worlds.length, one: one.card.id, two: two.card.id, rooks, owes, memo: /data-world-memo="file-/.test(s.cardById(a.mira).html), types: world.types.length, facts: card.card.markdown.length > 0 };
  `, { ...ids, me: ME });
  check(phone.worlds >= 1 && phone.types > 0, 'the phone is told the person’s worlds and a world’s types');
  check(phone.one === phone.two && phone.rooks === 1, 'a new card from the phone, sent twice, is made once', JSON.stringify(phone));
  check(phone.owes === 1, 'words added to a card from the phone, sent twice, go in once');
  check(phone.memo, 'a voice memo from the phone goes on its card with its recording kept');
  const agent = await store(page, `
    const tools = await mod('/src/lib/connector/worlds.ts');
    const run = (tool, args) => tools.runWorldsTool(a.me, { [a.me]: { name: 'Sam Carter' } }, { id: 'j', tool, args, at: new Date().toISOString(), connection: {}, agent: { name: 'Scribe' } });
    const langs = (await run('worlds_list_languages', { worldId: a.world })).result.languages;
    const saved = (await run('worlds_save_words', { languageId: langs[0].id, words: [{ word: 'velash', meaning: 'safe harbour', kind: 'noun' }, { word: 'THALOR', said: 'THAH-lor' }] })).result;
    const read = (await run('worlds_get_language', { languageId: langs[0].id, search: 'harbour' })).result;
    const thalor = s.languageById(langs[0].id).words.find((w) => w.word === 'thalor');
    const made = (await run('worlds_create_language', { worldId: a.world, name: 'Deep Speech' })).result;
    const card = (await run('worlds_get_card', { cardId: a.mira })).result;
    return { saved, found: read.words.map((w) => w.word), thalor, made: !!s.languageById(made.id), by: s.languageById(langs[0].id).by, eras: card.inEras };
  `, { ...ids, me: ME });
  check(agent.saved.added === 1 && agent.saved.changed === 1 && agent.found.includes('velash'), 'an agent adds words and finds them by meaning', JSON.stringify(agent));
  check(agent.thalor?.pronunciation === 'THAH-lor' && agent.thalor?.meaning === 'the sea that takes', 'a word matched in any case changes only what’s given');
  check(agent.made && /Scribe/.test(agent.by ?? ''), 'an agent starts a language, and its change is marked as its own');
  check(agent.eras?.['Before the Flood']?.text?.includes('reckless') && agent.eras?.['After the Flood']?.notThere === true, 'an agent reads a card’s versions in the world’s eras', JSON.stringify(agent.eras));
  const zip = await store(page, `
    const z = await mod('/src/lib/worlds/worldZip.ts');
    const made = await z.worldZip(a.world, { media: true });
    const back = await z.importWorldArchive(await z.readWorldZip(made.blob));
    const cards = s.cardsOf(back.id);
    const mira = cards.find((c) => c.name === 'Mira Vell');
    const fileId = /data-world-memo="([^"]+)"/.exec(mira?.html ?? '')?.[1];
    const blob = fileId ? await s.worldFileBlob(back.id, fileId) : null;
    return { name: made.name, newId: back.id !== a.world, cards: cards.length, newCardIds: cards.every((c) => c.id !== a.mira), era: !!mira?.eras?.['era-young'], memo: !!blob && blob.size > 0, languages: s.languagesOf(back.id).length, look: s.worldById(back.id)?.theme?.headingFont };
  `, ids);
  check(zip.newId && zip.newCardIds && zip.cards === 3, 'a world’s zip comes back as a new world, with new ids for everything', JSON.stringify(zip));
  check(zip.era && zip.languages === 2 && zip.look === 'gambetta', 'its eras, languages and look come with it', JSON.stringify(zip));
  check(zip.memo, 'its voice memo’s recording comes with it');
  await store(page, `nav.openWorld(a);`, ids.world);

  // ---- An Obsidian vault brought in ----
  await menu(page, '.world-switcher', 'Bring in notes');
  await page.waitForSelector('.crm-dialog input[accept*="zip"]', { timeout: 4000 });
  await (await page.$('.crm-dialog input[accept*="zip"]')).uploadFile(vaultFile);
  await page.waitForSelector('.world-import__table', { timeout: 8000 });
  await shot(page, 'notes-plan');
  check((await page.$eval('.world-import', (e) => e.textContent)).includes('an Obsidian vault'), 'a vault is known as Obsidian’s');
  await page.click('.crm-dialog input[type="checkbox"]:last-of-type').catch(() => undefined);
  await clickText(page, '.crm-dialog button[type="submit"]', 'Make');
  await sleep(1500);
  const brought = await store(page, `return s.cardsOf(a).filter((c) => c.name === 'Saltmarch' || c.name === 'Captain Rook').map((c) => ({ name: c.name, aliases: c.aliases, text: c.html }));`, ids.world);
  check(brought.some((c) => c.name === 'Saltmarch'), 'notes become cards', JSON.stringify(brought));
  check(brought.filter((c) => c.name === 'Captain Rook').length === 1, 'a note whose card is already there isn’t made twice', JSON.stringify(brought));
  const said = await page.$eval('.crm-dialog', (e) => e.textContent);
  check(said.includes('Made 1 card from Obsidian. 1 left out'), 'it says what it made', said);
  await clickText(page, '.crm-dialog button[type="submit"]', 'Close');
  await sleep(400);

  // ---- A guided card, with nobody to sort it ----
  await store(page, `nav.openCardPage(a);`, ids.blank);
  await waitText(page, 'Fill it in with questions');
  await clickText(page, 'button', 'Fill it in with questions');
  await page.waitForSelector('.world-guided__q textarea', { timeout: 4000 });
  await (await page.$('.world-guided__q textarea')).type('Broad as a door, with a cook’s burns on his arms.');
  await shot(page, 'guided');
  await clickText(page, '.crm-dialog button[type="submit"]', 'Put my answers in');
  await sleep(1200);
  const guided = await store(page, `return s.cardById(a).html;`, ids.blank);
  check(/<h2>/.test(guided) && guided.includes('Broad as a door'), 'answers go into the card under their section, as written', guided.slice(0, 200));
  await waitText(page, 'Back to the questions');
  await clickText(page, 'button', 'Back to the questions');
  await page.waitForSelector('.world-guided__q textarea', { timeout: 4000 });
  check((await page.$eval('.world-guided__q textarea', (e) => e.value)).includes('Broad as a door'), 'back to the questions puts the card back, answers still there');
  await page.keyboard.press('Escape');
  await sleep(300);

  // ---- Writing goals ----
  await store(page, `nav.openView('stories');`);
  await page.waitForSelector('.world-goals', { timeout: 8000 });
  await clickText(page, '.world-goals button', 'A writing goal');
  await page.waitForSelector('.world-goals__ideas', { timeout: 4000 });
  await clickText(page, '.world-goals__ideas button', 'Write a chapter a week');
  await sleep(600);
  await clickText(page, '.crm-dialog button[type="submit"]', 'Done');
  await page.waitForSelector('.world-goal', { timeout: 4000 });
  check((await page.$eval('.world-goals', (e) => e.textContent)).includes('Write a chapter a week'), 'a writing goal is a Temple quest shown with its progress');
  await shot(page, 'goals');

  // ---- A painted map ----
  await store(page, `nav.openView('maps');`);
  await clickText(page, 'button', 'New map');
  await page.waitForSelector('input[placeholder="The Known Coast"]', { timeout: 4000 });
  await page.type('input[placeholder="The Known Coast"]', 'Painted Coast');
  await clickText(page, '.crm-dialog button', 'Paint it yourself');
  await page.select('.crm-dialog select[aria-label="How big the map is"]', 'island');
  await clickText(page, '.crm-dialog .segmented button', 'Just the surroundings');
  await clickText(page, '.crm-dialog button[type="submit"]', 'Make the map');
  await page.waitForSelector('.world-paint__canvas', { timeout: 20_000 });
  await sleep(800);
  const cbox = await (await page.$('.world-paint__canvas')).boundingBox();
  // The map is fitted inside the stage (1600 by 1200, 16 px of margin).
  const fk = Math.min((cbox.width - 32) / 1600, (cbox.height - 32) / 1200);
  const at = (fx, fy) => ({ x: cbox.x + (cbox.width - 1600 * fk) / 2 + 1600 * fk * fx, y: cbox.y + (cbox.height - 1200 * fk) / 2 + 1200 * fk * fy });
  const setSize = (n) =>
    page.evaluate((v) => {
      const r = document.querySelector('input[aria-label="Brush size"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(r, String(v));
      r.dispatchEvent(new Event('input', { bubbles: true }));
    }, n);
  await clickText(page, '.world-paint__swatch', 'Land');
  await setSize(24);
  for (const row of [0.35, 0.45, 0.55, 0.65]) {
    const a = at(0.25, row);
    const b = at(0.75, row);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    for (let i = 1; i <= 16; i += 1) await page.mouse.move(a.x + ((b.x - a.x) * i) / 16, a.y);
    await page.mouse.up();
  }
  await clickText(page, '.world-paint__swatch', 'Mountains');
  await setSize(8);
  const m1 = at(0.45, 0.5);
  await page.mouse.move(m1.x, m1.y);
  await page.mouse.down();
  await page.mouse.move(m1.x + 60, m1.y + 10, { steps: 8 });
  await page.mouse.up();
  await clickText(page, '.world-paint__tool', 'Line');
  await page.select('select[aria-label="Kind of line"]', 'river');
  const r1 = at(0.45, 0.48);
  await page.mouse.move(r1.x, r1.y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i += 1) await page.mouse.move(r1.x - i * 12, r1.y + i * 9);
  await page.mouse.up();
  await sleep(900);
  const land = await page.$eval('.world-paint__foot', (e) => e.textContent);
  check(/\d+% land · 1 line/.test(land) && !land.startsWith('0%'), 'painting raises land, and a river is drawn', land);
  await shot(page, 'paint');
  const before = await store(page, `return s.mapsOf(a).find((m) => m.name === 'Painted Coast');`, ids.world);
  await store(page, `const m = s.mapsOf(a.w).find((x) => x.name === 'Painted Coast'); await s.changeMap(m.id, (x) => ({ ...x, pins: [{ id: 'pin-1', layerId: x.layers[0].id, x: 800, y: 600, name: 'The Spire', size: 'm' }] }));`, { w: ids.world });
  await clickText(page, '.world-paint__foot button', 'Save the map');
  await page.waitForSelector('.world-map', { timeout: 30_000 });
  await sleep(600);
  const after = await store(page, `return s.mapsOf(a).find((m) => m.name === 'Painted Coast');`, ids.world);
  check(after.picture.fileId !== before.picture.fileId && after.painted.gridFile !== before.painted.gridFile, 'saving renders a new picture and keeps the painting');
  check(after.painted.lines.length === 1 && after.painted.lines[0].kind === 'river' && after.scale?.kmPerPx > 0, 'its river and its scale are kept');
  check(after.pins.length === 1 && after.pins[0].x === 800, 'pins stay where they were');
  check(!(await store(page, `return !!(await s.worldFileBlob(a.w, a.f));`, { w: ids.world, f: before.picture.fileId })), 'the old picture is taken away');
  check(!!(await page.$('.world-map__topright button[title*="Paint"]')), 'a painted map has Paint on its stage');
  await shot(page, 'painted-map');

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
