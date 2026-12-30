// Worlds' writing (Stage 4, 2026-11-25) in real Chrome, on a UI-only LiferOS this test starts itself on port 5178 (the
// installed app keeps 5175), with a profile on this computer only: a story started from the Writing tab; writing a
// chapter where the world's names link and gather in "In this chapter"; a label taking a chapter out of the count;
// chapters dragged into order; a note on a selected passage and a general one; a new draft and the readers' draft;
// a chapter dated as a beat on the story's timeline; a sound to write to; focus; a manuscript brought in and cut into
// chapters; two windows writing one chapter together live; the agents' writing tools; dark and light. Any error the
// page throws fails the test. Run: npm run test:worlds:writing. Pictures in tests/.out/worlds/writing.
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
const shots = outDir('worlds', 'writing');
const files = outDir('worlds', 'writing-files');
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

// A manuscript (Markdown) and a second of silence as a sound to write to.
const manuscript = path.join(files, 'The Drowned Year.md');
fs.writeFileSync(manuscript, ['# Prologue', '', 'The sea came in the year the bells stopped.', '', '# Chapter 1: Low Tide', '', 'Mira Vell rowed out of Saltmarch before dawn.', '', 'Nobody watched her go.', '', '# Chapter 2: The Ledger', '', 'Old Harrow kept the ledger in a tin box.'].join('\n'));
const wav = path.join(files, 'rain.wav');
{
  const rate = 8000;
  const data = Buffer.alloc(rate);
  for (let i = 0; i < rate; i += 1) data[i] = 128 + Math.round(Math.sin(i / 3) * 4);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate, 28);
  head.writeUInt16LE(1, 32);
  head.writeUInt16LE(8, 34);
  head.write('data', 36);
  head.writeUInt32LE(data.length, 40);
  fs.writeFileSync(wav, Buffer.concat([head, data]));
}

const puppeteer = loadPuppeteer();
const browser = await puppeteer.launch({
  headless: true,
  protocolTimeout: 120_000,
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  userDataDir: (fs.rmSync(profileDir('worlds-writing'), { recursive: true, force: true }), profileDir('worlds-writing')),
  args: ['--no-first-run', '--no-default-browser-check', '--autoplay-policy=no-user-gesture-required'],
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
const chaptersNow = (page, storyName) =>
  store(page, `const st = s.worldsState().items.find((x) => x.kind === 'story' && x.name === a); const order = new Map(st.chapterIds.map((id, i) => [id, i])); return s.worldsState().items.filter((x) => x.kind === 'chapter' && x.storyId === st.id).sort((p, q) => (order.get(p.id) ?? 1e9) - (order.get(q.id) ?? 1e9));`, storyName);
async function menuItem(page, text) {
  await page.waitForSelector('[role="menuitem"]', { timeout: 5000 });
  await sleep(250);
  await clickText(page, '[role="menuitem"]', text);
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

  const ids = await store(
    page,
    `const w = await s.createWorld({ name: 'The Shattered Coast', genre: 'fantasy' });
     nav.openWorld(w.id);
     const mk = (name, typeId, aliases = []) => s.saveCard({ worldId: w.id, name, typeId, aliases, html: '', values: {} });
     const mira = await mk('Mira Vell', 't-character', ['Mira']);
     const salt = await mk('Saltmarch', 't-settlement');
     const harrow = await mk('Old Harrow', 't-character', ['Harrow']);
     return { world: w.id, mira: mira.id, salt: salt.id, harrow: harrow.id };`,
  );
  await page.waitForSelector('.world-frame', { timeout: 15_000 });

  // ---- A story from the Writing tab ----
  await clickText(page, '.crm-tabs__tab', 'Writing');
  await page.waitForFunction(() => document.body.textContent.includes('Start writing'), { timeout: 5000 });
  await clickText(page, 'button', 'New story');
  await page.waitForSelector('input[placeholder="The Salt Road"]', { timeout: 5000 });
  await page.type('input[placeholder="The Salt Road"]', 'The Salt Road');
  await clickText(page, 'button[type="submit"]', 'Start writing');
  await page.waitForSelector('.world-story .world-editor .ProseMirror', { timeout: 10_000 });
  check((await textOf(page, '.world-story__list')).includes('Chapter 1') && (await page.$eval('.world-story__chaptertitle', (e) => e.value)) === 'The beginning', 'a new story opens on its first chapter');

  // ---- Writing: the world's names gather beside the chapter ----
  await page.click('.world-story .world-editor .ProseMirror');
  await page.keyboard.type('The tide was out when Mira rowed into Saltmarch. Old Harrow watched from the light, and Mira did not wave.');
  await sleep(1500);
  const named = await page.$$eval('.world-story__cards .world-carry .t-headline', (els) => els.map((e) => e.textContent));
  check(named.join(',') === 'Mira Vell,Saltmarch,Old Harrow', 'In this chapter: the cards it names, in the order they first appear', named.join(', '));
  check(/2\d words/.test(await textOf(page, '.world-story__words')), 'the chapter’s word count', await textOf(page, '.world-story__words'));
  let chs = await chaptersNow(page, 'The Salt Road');
  check(chs[0].drafts[0].html.includes('Saltmarch'), 'the chapter is saved as it’s written');
  await shot(page, 'writing-dark');

  // A name clicked opens its card beside, over the list.
  const nameEl = await page.$('.world-story .world-name');
  await nameEl.click();
  await page.waitForSelector('.world-side', { timeout: 5000 });
  check(!(await page.$('.world-story__aside')), 'a card opened beside takes the list’s place');
  await page.click('.world-side button[aria-label="Close"]');
  await page.waitForSelector('.world-story__aside', { timeout: 5000 });

  // ---- Chapters: a label, a new one, the order ----
  await page.$eval('.world-story__label', (e) => e.focus());
  await page.keyboard.type('Prologue');
  await page.keyboard.press('Enter');
  await clickText(page, '.world-story__listfoot button', 'Chapter');
  await sleep(600);
  await page.$eval('.world-story__chaptertitle', (e) => e.select());
  await page.keyboard.type('Low Tide');
  await page.keyboard.press('Enter');
  await clickText(page, '.world-story__listfoot button', 'Chapter');
  await sleep(600);
  await page.$eval('.world-story__chaptertitle', (e) => e.select());
  await page.keyboard.type('The Ledger');
  await page.keyboard.press('Enter');
  await sleep(500);
  const heads = await page.$$eval('.world-story__chapter', (els) => els.map((e) => `${e.querySelector('.world-story__head')?.textContent}:${e.querySelector('.world-story__title')?.textContent}`));
  check(heads.join(' | ') === 'Prologue:The beginning | Chapter 1:Low Tide | Chapter 2:The Ledger', 'a labelled chapter is outside the count', heads.join(' | '));
  // Drag The Ledger before Low Tide.
  await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.world-story__list li')];
    const from = rows.find((r) => r.textContent.includes('The Ledger'));
    const to = rows.find((r) => r.textContent.includes('Low Tide'));
    const dt = new DataTransfer();
    from.dispatchEvent(new DragEvent('dragstart', { dataTransfer: dt, bubbles: true }));
    to.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
    to.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    from.dispatchEvent(new DragEvent('dragend', { dataTransfer: dt, bubbles: true }));
  });
  await sleep(500);
  chs = await chaptersNow(page, 'The Salt Road');
  check(chs.map((c) => c.title).join(',') === 'The beginning,The Ledger,Low Tide', 'chapters are dragged into order', chs.map((c) => c.title).join(','));

  // ---- Notes: on a passage, and general ----
  await clickText(page, '.world-story__chapter', 'The beginning');
  await page.waitForFunction(() => document.querySelector('.world-story__chaptertitle')?.value === 'The beginning', { timeout: 5000 });
  await sleep(500);
  await page.evaluate(() => {
    const p = document.querySelector('.world-story .ProseMirror p');
    const range = document.createRange();
    const text = p.firstChild;
    range.setStart(text, 0);
    range.setEnd(text, 'The tide was out'.length);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  });
  await page.click('.world-story .ProseMirror');
  await page.evaluate(() => {
    const p = document.querySelector('.world-story .ProseMirror p');
    const range = document.createRange();
    range.setStart(p.firstChild, 0);
    range.setEnd(p.firstChild, 'The tide was out'.length);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await page.keyboard.down('Shift');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.up('Shift');
  await page.waitForFunction(() => [...document.querySelectorAll('.world-bubble-btn')].some((b) => b.textContent.includes('Note')), { timeout: 5000 });
  await clickText(page, '.world-bubble-btn', 'Note');
  await sleep(500);
  chs = await chaptersNow(page, 'The Salt Road');
  check(chs[0].notes[0]?.quote?.startsWith('The tide was out'), 'selected words become a note, quoted', JSON.stringify(chs[0].notes[0]));
  await page.type('.world-note__add textarea', 'Is Harrow too kind here?');
  await clickText(page, '.world-note__add button', 'Add');
  await sleep(400);
  check((await textOf(page, '.world-story__notelist')).includes('Is Harrow too kind here?'), 'a general note');
  await clickText(page, '.world-story__notes .segmented__item', 'The story');
  await page.type('.world-note__add textarea', 'Mira should lose something by the end.');
  await clickText(page, '.world-note__add button', 'Add');
  await sleep(400);
  check((await store(page, `return s.worldsState().items.find((x) => x.kind === 'story').notes.length;`)) === 1, 'a note on the whole story');

  // ---- Drafts ----
  await page.click('.world-story__draftbtn');
  await menuItem(page, 'A new draft');
  await page.waitForSelector('[role="dialog"] input', { timeout: 5000 });
  await page.$eval('[role="dialog"] input', (e) => e.select());
  await page.keyboard.type('Darker');
  await clickText(page, 'button[type="submit"]', 'Make it');
  await sleep(800);
  check((await textOf(page, '.world-story__draftbtn')).includes('Darker'), 'a new draft becomes the one being written');
  await page.click('.world-story .world-editor .ProseMirror');
  await page.keyboard.down('Control');
  await page.keyboard.press('End');
  await page.keyboard.up('Control');
  await page.keyboard.type(' The water was black.');
  await sleep(1400);
  chs = await chaptersNow(page, 'The Salt Road');
  const first = chs[0];
  check(first.drafts.length === 2 && first.drafts[1].html.includes('black') && !first.drafts[0].html.includes('black'), 'each draft keeps its own text');
  check(first.readerDraftId === first.drafts[0].id, 'readers still see the first draft');
  await page.click('.world-story__draftbtn');
  await menuItem(page, 'Readers see this draft');
  await sleep(500);
  chs = await chaptersNow(page, 'The Salt Road');
  check(chs[0].readerDraftId === chs[0].drafts[1].id, 'the draft readers see is chosen');
  await page.click('.world-story__draftbtn');
  await menuItem(page, 'Earlier versions');
  await page.waitForFunction(() => document.body.textContent.includes('Nothing earlier yet') || document.querySelector('.world-history__row'), { timeout: 5000 });
  check(true, 'a draft’s earlier versions can be looked at');
  await page.keyboard.press('Escape');
  await sleep(300);

  // ---- When it happens, as a beat on the story's timeline ----
  const tl = await store(page, `const w = s.worldsState().worlds[0]; const find = (n) => performance.getEntriesByType('resource').map((r) => r.name).find((x) => x.includes(n)) ?? n; const M = await import(find('/src/lib/worlds/timelines.ts')); const maps = await import(find('/src/lib/worlds/maps.ts')); const t = M.newTimeline({ id: maps.mapId('timeline'), worldId: w.id, name: 'The Long Count', by: a, at: new Date().toISOString() }); await s.saveTimeline(t); return t.id;`, ME);
  await clickText(page, '.world-story__bar button', 'When?');
  await page.waitForSelector('.world-story__whenbox input', { timeout: 5000 });
  await page.$eval('.world-story__whenbox input', (e) => e.select());
  await page.keyboard.type('412');
  await page.keyboard.press('Enter');
  await sleep(400);
  chs = await chaptersNow(page, 'The Salt Road');
  check(chs[0].when?.y === 411, 'a chapter is dated in the world’s calendar', JSON.stringify(chs[0].when));
  await page.click('.world-story__book');
  await page.waitForSelector('[role="dialog"] select', { timeout: 5000 });
  const selects = await page.$$('[role="dialog"] select');
  await selects[selects.length - 1].select(tl);
  await clickText(page, 'button[type="submit"]', 'Save');
  await sleep(500);
  await store(page, `nav.openTimeline(a);`, tl);
  await page.waitForSelector('.world-timeline__lane[data-story]', { timeout: 8000 });
  check((await textOf(page, '.world-timeline__lane[data-story]')).includes('Prologue: The beginning'), 'the dated chapter is a beat in the story’s own lane on its timeline', await textOf(page, '.world-timeline__lane[data-story]'));
  await shot(page, 'timeline-beats-dark');
  await page.click('.world-timeline__lane[data-story] .world-timeline__event');
  await page.waitForSelector('.world-story', { timeout: 5000 });
  check((await page.$eval('.world-story__chaptertitle', (e) => e.value)) === 'The beginning', 'a beat opens its chapter');

  // ---- A sound to write to ----
  const soundInput = await page.$('input[aria-label="A sound for this chapter"]');
  await soundInput.uploadFile(wav);
  await page.waitForSelector('.world-story__sound', { timeout: 8000 });
  chs = await chaptersNow(page, 'The Salt Road');
  check(chs[0].sound?.name === 'rain' && chs[0].sound.loop === true, 'a chapter keeps a sound to write to, kept with the world', JSON.stringify(chs[0].sound));
  await page.click('.world-story__sound button');
  await sleep(500);
  check(!!(await page.$('.world-story__sound button[aria-label^="Pause"]')), 'it plays round and round');
  await page.click('.world-story__sound button');

  // ---- Focus ----
  await page.click('.world-story__chaptertitle');
  await page.$eval('.world-story__chaptertitle', (e) => e.blur());
  await page.keyboard.down('Shift');
  await page.keyboard.press('F');
  await page.keyboard.up('Shift');
  await sleep(300);
  check(await page.$eval('.world-frame', (e) => e.hasAttribute('data-writing-focus')) && !(await page.$('.world-story__chapters:not([hidden])').then((h) => h?.boundingBox())), 'Shift+F leaves only the page');
  const covered = await page.evaluate(() => ({ attr: document.documentElement.hasAttribute('data-worlds-focus'), sidebar: getComputedStyle(document.querySelector('.app-sidebar')).display }));
  check(covered.attr && covered.sidebar === 'none', 'focus covers LiferOS’s own sidebar too', JSON.stringify(covered));
  await shot(page, 'writing-focus-dark');
  await page.keyboard.press('Escape');
  await sleep(300);

  // ---- A manuscript brought in ----
  await store(page, `nav.openView('stories');`);
  await page.waitForSelector('.world-shelf', { timeout: 5000 });
  await clickText(page, 'button', 'Bring in a manuscript');
  const input = await page.waitForSelector('input[aria-label="The manuscript"]', { timeout: 5000 });
  await input.uploadFile(manuscript);
  await page.waitForSelector('.world-import__row', { timeout: 8000 });
  const rows = await page.$$eval('.world-import__row', (els) => els.map((e) => e.textContent));
  check(rows.length === 3 && rows[0].includes('Prologue') && rows[1].includes('Low Tide') && rows[2].includes('The Ledger'), 'a manuscript is cut into chapters at its headings, a Prologue labelled', rows.join(' | '));
  await shot(page, 'import-dark');
  await clickText(page, 'button[type="submit"]', 'Bring in 3 chapters');
  await page.waitForSelector('.world-story', { timeout: 10_000 });
  const drowned = await chaptersNow(page, 'The Drowned Year');
  check(drowned.length === 3 && drowned[0].label === 'Prologue' && drowned[1].title === 'Low Tide' && drowned[1].drafts[0].html.includes('Nobody watched her go'), 'it comes in as a new story, chapter by chapter');

  // ---- Agents' writing tools ----
  const agent = await page.evaluate(async (me) => {
    const mod = (name) => import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(name)) ?? name);
    const tools = await mod('/src/lib/connector/worlds.ts');
    const s = await mod('/src/lib/worlds/store.ts');
    const job = (tool, args) => ({ id: 'j', tool, args, agent: { name: 'Writer' }, at: new Date().toISOString(), connection: {} });
    const run = (tool, args) => tools.runWorldsTool(me, { [me]: { name: 'Sam Carter' } }, job(tool, args));
    const out = {};
    const w = s.worldsState().worlds[0].id;
    out.stories = (await run('worlds_list_stories', { worldId: w })).result.map((x) => x.name).sort();
    const salt = (await run('worlds_list_stories', { worldId: w })).result.find((x) => x.name === 'The Salt Road');
    const story = (await run('worlds_get_story', { storyId: salt.id })).result;
    out.heads = story.chapters.map((c) => c.heading);
    const prologue = story.chapters[0];
    const ch = (await run('worlds_get_chapter', { chapterId: prologue.id })).result;
    out.text = ch.text;
    out.cardsNamed = ch.cardsNamed;
    const authorBefore = s.worldsState().items.find((x) => x.id === prologue.id).drafts.map((d) => d.html).join('|');
    await run('worlds_write_draft', { chapterId: prologue.id, text: 'The tide was out. **Mira** came home.' });
    const after = s.worldsState().items.find((x) => x.id === prologue.id);
    out.drafts = after.drafts.map((d) => d.name);
    out.authorKept = after.drafts.slice(0, 2).map((d) => d.html).join('|') === authorBefore && after.draftId === s.worldsState().items.find((x) => x.id === prologue.id).draftId;
    out.writing = after.drafts.find((d) => d.id === after.draftId).name;
    const added = (await run('worlds_add_chapter', { storyId: salt.id, title: 'Epilogue', label: 'Epilogue', text: 'Saltmarch was quiet.', after: 'Low Tide' })).result;
    await run('worlds_change_chapter', { chapterId: added.id, moveBefore: 'end', when: '420' });
    await run('worlds_change_chapter', { chapterId: story.chapters[2].id, label: 'Interlude' });
    out.headsAfter = (await run('worlds_get_story', { storyId: salt.id })).result.chapters.map((c) => `${c.heading}:${c.title}`);
    await run('worlds_add_note', { chapterId: prologue.id, text: 'The first line could be sharper.', about: 'The tide was out' });
    out.note = s.worldsState().items.find((x) => x.id === prologue.id).notes.at(-1);
    try {
      await run('worlds_change_chapter', { chapterId: prologue.id, when: 'last Tuesday' });
    } catch (e) {
      out.badDate = String(e.message);
    }
    return out;
  }, ME);
  check(agent.stories.join(',') === 'The Drowned Year,The Salt Road', 'agents list the stories');
  check(agent.heads.join(',') === 'Prologue,Chapter 1,Chapter 2', 'agents read the chapters with their headings', agent.heads.join(','));
  check(/Mira rowed into Saltmarch/.test(agent.text) && agent.cardsNamed.includes('Old Harrow'), 'agents read a chapter as Markdown, with the cards it names', agent.cardsNamed.join(','));
  check(agent.drafts.includes('Writer’s draft') && agent.authorKept && agent.writing === 'Darker', 'an agent’s prose arrives as a new draft; the author’s stay as they were and theirs stays the one being written', agent.drafts.join(', '));
  check(agent.headsAfter.join(' | ') === 'Prologue:The beginning | Chapter 1:The Ledger | Interlude:Low Tide | Epilogue:Epilogue', 'agents add chapters, label and move them', agent.headsAfter.join(' | '));
  check(agent.note?.quote === 'The tide was out' && agent.note?.byName === 'Writer (for Sam)', 'agents leave notes on a passage, marked as theirs');
  check(/isn’t a date/.test(agent.badDate ?? ''), 'a date the world can’t read is refused in words');

  // ---- Deleting a chapter (asked first) ----
  {
    const sid = await store(page, `return s.worldsState().items.find((x) => x.kind === 'story' && x.name === 'The Salt Road').id;`);
    const epi = (await chaptersNow(page, 'The Salt Road')).find((c) => c.title === 'Epilogue');
    await store(page, `nav.openStory(a[0], a[1]);`, [sid, epi.id]);
    await page.waitForFunction(() => document.querySelector('.world-story__chaptertitle')?.value === 'Epilogue', { timeout: 8000 });
    await page.click('.world-story__bar button[aria-label="More for this chapter"]');
    await menuItem(page, 'Delete this chapter');
    await page.waitForFunction(() => document.body.textContent.includes('Delete “Epilogue”?'), { timeout: 5000 });
    check((await textOf(page, '[role="alertdialog"], .confirm-dialog')).includes('its notes and its sound'), 'deleting a chapter asks first, saying what goes', await textOf(page, '[role="alertdialog"], .confirm-dialog'));
    await clickText(page, 'button', 'Delete chapter');
    await sleep(600);
    const left = await chaptersNow(page, 'The Salt Road');
    const story = await store(page, `return s.worldsState().items.find((x) => x.id === a);`, sid);
    check(!left.some((c) => c.title === 'Epilogue') && !story.chapterIds.includes(epi.id) && (await page.$$('.world-story__chapter')).length === left.length, 'the chapter is gone from the story and its list', left.map((c) => c.title).join(', '));
  }

  // ---- Writing together live: two windows, one chapter ----
  await page.evaluate(() => localStorage.setItem('liferos.collab.local', '1'));
  const ledger = (await chaptersNow(page, 'The Salt Road')).find((c) => c.title === 'The Ledger');
  const saltId = await store(page, `return s.worldsState().items.find((x) => x.kind === 'story' && x.name === 'The Salt Road').id;`);
  await store(page, `nav.openView('stories');`);
  await sleep(300);
  await store(page, `nav.openStory(a[0], a[1]);`, [saltId, ledger.id]);
  await page.waitForSelector('.world-story .live-pill', { timeout: 15_000 });
  const other = await browser.newPage();
  watch(other);
  await other.evaluateOnNewDocument(() => sessionStorage.setItem('liferos.stayLocal', 'yes'));
  await other.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  await page.emulateFocusedPage(true);
  await other.emulateFocusedPage(true);
  await other.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await other.waitForSelector('.world-story .live-pill', { timeout: 120_000 });
  await other.click('.world-story .world-editor .ProseMirror');
  await other.keyboard.type('Harrow counted the coins twice.');
  await page.waitForFunction(() => document.querySelector('.world-story .ProseMirror')?.textContent?.includes('counted the coins twice'), { timeout: 10_000 }).then(
    () => check(true, 'what one window types shows in the other at once'),
    () => check(false, 'what one window types shows in the other at once'),
  );
  await page.click('.world-story .world-editor .ProseMirror');
  await page.keyboard.press('End');
  await page.keyboard.type(' Then he locked the box.');
  await other.waitForFunction(() => document.querySelector('.world-story .ProseMirror')?.textContent?.includes('locked the box'), { timeout: 10_000 }).then(
    () => check(true, 'and back the other way: both write the same chapter'),
    () => check(false, 'and back the other way: both write the same chapter'),
  );
  check(/Live ·/.test(await textOf(page, '.world-story .live-pill')), 'the chapter says who else is writing it', await textOf(page, '.world-story .live-pill'));
  await sleep(1500);
  const merged = (await chaptersNow(page, 'The Salt Road')).find((c) => c.id === ledger.id);
  check(merged.drafts[0].html.includes('counted the coins twice') && merged.drafts[0].html.includes('locked the box'), 'the merged text is what’s saved');
  await shot(other, 'writing-together-dark');
  await other.close();
  await page.evaluate(() => localStorage.removeItem('liferos.collab.local'));

  // ---- The light look ----
  await page.evaluate(() => {
    localStorage.setItem('liferos.theme', 'light');
    document.documentElement.classList.remove('dark');
  });
  await store(page, `nav.openView('stories');`);
  await sleep(600);
  await shot(page, 'shelf-light');
  await store(page, `nav.openStory(a);`, saltId);
  await sleep(800);
  await shot(page, 'writing-light');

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
