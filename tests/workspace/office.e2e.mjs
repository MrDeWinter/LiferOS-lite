// The Workspace as an office suite, in Chrome: the sidebar's full page names, the menu bar (File … Help, Search the
// menus, keys), the formatting bar, comments beside their words (writing, replying, editing, resolving), a page
// downloaded as Word and imported back with its comments and replies, Word and Excel files made and read, sheets
// (ranges, formats, sort, undo, copy as tab-separated text) and slides (duplicate, undo). No Operations Database tab.
// Needs a LiferOS dev server (LIFEROS_TEST_ORIGIN, e.g. a UI-only one on 5178). Screenshots: tests/.out/workspace-office.
// Run: npm run test:workspace:office
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { TEST_PERSON as ME, ORIGIN, ROOT, check, finish, needs, outDir as makeOut, profileDir, puppeteer as loadPuppeteer, sleep } from '../helpers.mjs';

const require = createRequire(path.join(ROOT, 'package.json'));
const JSZip = require('jszip');
const mammoth = require('mammoth');
const puppeteer = loadPuppeteer();
const outDir = makeOut('workspace-office');
const downloads = path.join(outDir, 'downloads');
fs.rmSync(downloads, { recursive: true, force: true });
fs.mkdirSync(downloads, { recursive: true });
await needs({ liferos: true });

const LONG = 'Audit #2: Fleet Rationalization & Temple Capability Provisioning for the whole year';
const doc = (id, title, extra = {}) => ({ id, title, category: 'Notes', updatedAt: '2026-11-20', content: `<p>${title}</p>`, tags: [], icon: '📄', kind: 'doc', modules: [], ...extra });
const seed = {
  'liferos.workspace.v1': {
    documents: [
      doc('d-audit', LONG, {
        notebookId: 'nb-fleet',
        content: '<h1>Audit</h1><p>The fleet was checked in October and the verdict is clear.</p><p>Second paragraph with more words to read.</p>',
      }),
      doc('d-other', 'Short page'),
      { ...doc('d-sheet', 'Budget'), kind: 'sheet', content: '', sheetData: { rows: 12, cols: 6, cells: { A1: 'Item', B1: 'Cost', A2: 'Rent', B2: '900', A3: 'Food', B3: '300', A4: 'Bike', B4: '120' } } },
      { ...doc('d-slides', 'Pitch'), kind: 'slides', content: '', slideData: { theme: 'obsidian', slides: [{ id: 's1', elements: [{ id: 't1', type: 'text', x: 10, y: 10, w: 80, h: 20, text: 'Hello' }] }] } },
    ],
    notebooks: [{ id: 'nb-fleet', name: 'Fleet & Quality Audits with a long name', icon: '🔍' }],
  },
  'liferos.workspace.page': 'pages',
};

const browser = await puppeteer.launch({
  headless: true,
  protocolTimeout: 90_000,
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  userDataDir: (fs.rmSync(profileDir('workspace-office'), { recursive: true, force: true }), profileDir('workspace-office')),
  args: ['--no-first-run', '--no-default-browser-check'],
});

const page = (await browser.pages())[0] ?? (await browser.newPage());
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
const cdp = await page.createCDPSession();
await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads, eventsEnabled: true });
await browser.defaultBrowserContext().overridePermissions(ORIGIN, ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']);
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => {
  if (m.type() === 'error' && !/Failed to load resource|404|net::ERR/.test(m.text())) errors.push(m.text());
});

await page.goto(`${ORIGIN}/src/lib/temple/days.ts`, { waitUntil: 'domcontentloaded' });
await page.evaluate(
  ({ me, seed }) => {
    sessionStorage.setItem('liferos.stayLocal', 'yes');
    localStorage.setItem('liferos.people.v1', JSON.stringify({ people: [{ id: me, name: 'Sam Carter', role: '', title: '', avatar: '🦊', color: 'violet', setUp: true }], activeId: me }));
    localStorage.setItem('liferos.theme', 'dark');
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  },
  { me: ME, seed },
);
await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
await page.waitForSelector('.app-toolbar', { timeout: 120_000 });
await page.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-wing', { detail: 'workspace' })));
await page.waitForSelector('.notebook-head', { timeout: 30_000 });
await sleep(1000);

const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('liferos.workspace.v1') || '{}'));
const docOf = async (id) => (await stored()).documents.find((d) => d.id === id);
const shot = (name) => page.screenshot({ path: path.join(outDir, `${name}.png`) });
/** The page as saved, once it passes (saves wait a moment), or as it is after 4 s. */
const waitDoc = async (id, ok) => {
  let d;
  for (let i = 0; i < 40; i++) {
    d = await docOf(id);
    if (d && ok(d)) return d;
    await sleep(100);
  }
  return d;
};
const words = (html) => (html ?? '').replace(/<[^>]+>/g, '');
const clickText = async (selector, text) => {
  for (const el of await page.$$(selector)) {
    const t = await el.evaluate((e) => e.textContent?.replace(/\s+/g, ' ').trim() ?? '');
    if (t.includes(text) && (await el.boundingBox())) {
      await el.click();
      return true;
    }
  }
  return false;
};
const menu = async (...path) => {
  if (!(await clickText('.office-menubar-title', path[0]))) return false;
  await sleep(250);
  for (const [i, step] of path.slice(1).entries()) {
    const last = i === path.length - 2;
    const sel = last ? '[data-slot="dropdown-menu-item"], [data-slot="dropdown-menu-sub-trigger"]' : '[data-slot="dropdown-menu-sub-trigger"]';
    let found = false;
    for (const el of await page.$$(sel)) {
      const t = await el.evaluate((e) => e.textContent?.replace(/\s+/g, ' ').trim() ?? '');
      if (t.startsWith(step) && (await el.boundingBox())) {
        if (last) await el.click();
        else {
          await el.hover();
          await el.click();
        }
        found = true;
        break;
      }
    }
    if (!found) {
      const seen = await page.$$eval('[data-slot="dropdown-menu-item"], [data-slot="dropdown-menu-sub-trigger"]', (els) => els.filter((e) => e.getBoundingClientRect().width).map((e) => e.textContent?.replace(/\s+/g, ' ').trim()));
      console.log(`   (menu ${path.join(' → ')}: no “${step}” among ${JSON.stringify(seen)})`);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      return false;
    }
    await sleep(250);
  }
  await sleep(300);
  return true;
};
const keys = async (...combo) => {
  for (const k of combo.slice(0, -1)) await page.keyboard.down(k);
  await page.keyboard.press(combo[combo.length - 1]);
  for (const k of combo.slice(0, -1).reverse()) await page.keyboard.up(k);
  await sleep(250);
};
/** Selects the first place these words are in the open document. */
const selectWords = (words) =>
  page.evaluate((words) => {
    const editor = document.querySelector('.ProseMirror')?.editor;
    if (!editor) return false;
    let at = -1;
    editor.state.doc.descendants((node, pos) => {
      if (at < 0 && node.isText && node.text.includes(words)) at = pos + node.text.indexOf(words);
    });
    if (at < 0) return false;
    editor.chain().focus().setTextSelection({ from: at, to: at + words.length }).run();
    return true;
  }, words);
const openPage = async (title) => {
  for (const el of await page.$$('.app-sidebar .branched-menu__item')) if ((await el.evaluate((e) => e.textContent)).includes(title)) return (await el.click(), sleep(900));
  throw new Error(`no page ${title}`);
};

// ---- The sidebar ---------------------------------------------------------------------------------------------------
{
  // The notebook of the page that's open opens by itself; open it if it hasn't.
  const head = await page.$('.app-sidebar .notebook-head');
  if ((await head.evaluate((e) => e.getAttribute('aria-expanded'))) !== 'true') await head.click();
  await sleep(600);
  let row = null;
  for (const el of await page.$$('.app-sidebar .branched-menu__item')) if ((await el.evaluate((e) => e.textContent)).includes('Audit #2')) row = el;
  const label = await row.$('.branched-menu__label');
  const cut = await label.evaluate((e) => e.scrollWidth > e.clientWidth);
  check(cut, 'a long page name is cut short in the sidebar');
  await row.hover();
  await sleep(700);
  const reveal = await page.$eval('.full-name-reveal', (e) => ({ text: e.textContent, width: e.getBoundingClientRect().width })).catch(() => null);
  check(reveal?.text === LONG, 'resting on the row shows the whole name', JSON.stringify(reveal) + ' ' + (await row.evaluate((e) => e.outerHTML.slice(0, 300))));
  await shot('sidebar-full-name');
  await page.mouse.move(800, 500);
  await sleep(300);
  check(!(await page.$('.full-name-reveal')), 'the full name goes when the pointer leaves');
  const nbReveal = await (async () => {
    await (await page.$('.app-sidebar .notebook-head')).hover();
    await sleep(700);
    return page.$eval('.full-name-reveal', (e) => e.textContent).catch(() => null);
  })();
  check(nbReveal === 'Fleet & Quality Audits with a long name', 'a notebook’s long name shows whole too', String(nbReveal));
}

// ---- The tabs and the menu bar -------------------------------------------------------------------------------------
await openPage('Audit #2:');
await page.waitForSelector('.ProseMirror');
const tabs = await page.$$eval('[aria-label="Workspace view"] *', (els) => els.map((e) => e.textContent).join('|'));
check(!tabs.includes('Operations Database'), 'there is no Operations Database tab');
check(tabs.includes('Document Canvas') && tabs.includes('Creative Flow Kanban'), 'the other two tabs stay');
const titles = await page.$$eval('.office-menubar-title', (els) => els.map((e) => e.textContent));
check(JSON.stringify(titles) === JSON.stringify(['File', 'Edit', 'View', 'Insert', 'Format', 'Tools', 'Help']), 'a document has File, Edit, View, Insert, Format, Tools and Help', JSON.stringify(titles));
check(!!(await page.$('.doc-toolbar')), 'a document has a formatting bar');
const titleLines = await page.$eval('[aria-label="Page title"]', (e) => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)));
check(titleLines >= 2, 'a long title wraps onto more lines instead of being cut off', `${titleLines} lines`);
const toolbarRows = await page.$eval('.doc-toolbar', (e) => Math.round(e.getBoundingClientRect().height));
check(toolbarRows < 50, 'the formatting bar fits on one row', `${toolbarRows}px`);

// Format → Align & indent → Centre, on the first paragraph.
await selectWords('The fleet was checked');
check(await menu('Format', 'Align & indent', 'Centre'), 'Format → Align & indent → Centre is there');
check((await waitDoc('d-audit', (d) => d.content.includes('text-align: center'))).content.includes('text-align: center'), 'centring is saved in the page');
// The key for justified, in the editor.
await selectWords('Second paragraph');
await keys('Control', 'Shift', 'J');
check((await waitDoc('d-audit', (d) => d.content.includes('text-align: justify'))).content.includes('text-align: justify'), 'Ctrl+Shift+J justifies the paragraph');
// Indent with Ctrl+].
await keys('Control', ']');
check((await waitDoc('d-audit', (d) => d.content.includes('data-indent="1"'))).content.includes('data-indent="1"'), 'Ctrl+] indents the paragraph');
// Highlight from the menu.
await selectWords('verdict');
check(await menu('Format', 'Highlight', 'Yellow'), 'Format → Highlight → Yellow is there');
check(/background-color:\s*(#FFF3A3|rgb\(255, 243, 163\))/i.test((await waitDoc('d-audit', (d) => /background-color/.test(d.content))).content), 'the highlight is saved');
// Capitalisation.
await selectWords('clear');
await menu('Format', 'Text', 'Capitalisation', 'UPPERCASE');
check((await waitDoc('d-audit', (d) => d.content.includes('CLEAR'))).content.includes('CLEAR'), 'Format → Text → Capitalisation → UPPERCASE changes the words');

// Search the menus: Alt+/ then "page break".
await page.evaluate(() => {
  const e = document.querySelector('.ProseMirror').editor;
  e.chain().focus('end').run();
});
await keys('Alt', '/');
await page.waitForSelector('.office-search-box input', { timeout: 5000 });
await page.type('.office-search-box input', 'page break');
await sleep(200);
const firstHit = await page.$eval('.office-search-row', (e) => e.textContent).catch(() => '');
check(firstHit.includes('Page break'), 'Search the menus finds “page break”', firstHit);
await page.keyboard.press('Enter');
await sleep(500);
check((await waitDoc('d-audit', (d) => d.content.includes('page-break'))).content.includes('data-type="page-break"'), 'Enter runs it: a page break is in the page');

// Keyboard shortcuts lists the menus' keys.
await keys('Control', '/');
await page.waitForSelector('.office-shortcut-row', { timeout: 5000 });
const shortcutRows = await page.$$eval('.office-shortcut-row', (els) => els.map((e) => e.textContent));
check(shortcutRows.some((r) => r.includes('Page break')) && shortcutRows.some((r) => r.includes('Centre')), 'Help → Keyboard shortcuts lists the menus’ keys', String(shortcutRows.length));
await page.keyboard.press('Escape');
await sleep(300);

// Find (Ctrl+F) finds words.
await page.click('.ProseMirror');
await keys('Control', 'F');
await page.waitForSelector('.workspace-find input', { timeout: 5000 });
await page.evaluate(() => {
  const input = document.querySelector('.workspace-find input');
  input.value = '';
});
await page.type('.workspace-find input', 'paragraph');
await page.keyboard.press('Enter');
await sleep(300);
const findCount = await page.$eval('.workspace-find-count', (e) => e.textContent);
check(findCount === '1 of 1', 'Ctrl+F finds the word', findCount);
await page.keyboard.press('Escape');
await sleep(200);
await shot('doc-menus-toolbar');

// ---- Comments beside their words -----------------------------------------------------------------------------------
await selectWords('checked in October');
await keys('Control', 'Alt', 'M');
await page.waitForSelector('.cm-margin .cm-input', { timeout: 5000 });
await page.type('.cm-margin .cm-input', 'Which day in October?');
await clickText('.cm-margin .btn-modern-primary', 'Comment');
await sleep(600);
let audit = await docOf('d-audit');
const first = audit.comments?.[0];
check(first?.text === 'Which day in October?' && first?.authorId === ME, 'the comment is saved, with who wrote it', JSON.stringify(first));
check(audit.content.includes(`data-comment-id="${first?.id}"`), 'its words are marked in the page');
const level = await page.evaluate((id) => {
  const anchor = document.querySelector(`.ProseMirror [data-comment-id="${id}"]`).getBoundingClientRect().top;
  const card = document.querySelector('.cm-thread').getBoundingClientRect().top;
  return Math.round(card - anchor);
}, first.id);
check(Math.abs(level) <= 12, 'the thread sits in the margin level with its words', `${level}px`);

// A second comment lower down doesn't cover the first.
await selectWords('more words to read');
await keys('Control', 'Alt', 'M');
await page.waitForSelector('.cm-margin .cm-input', { timeout: 5000 });
await page.type('.cm-margin .cm-input', 'Say what these are.');
await keys('Control', 'Enter');
await sleep(600);
audit = await docOf('d-audit');
check(audit.comments?.length === 2, 'Ctrl+Enter sends a second comment');
const overlap = await page.$$eval('.cm-thread', (els) => {
  const r = els.map((e) => e.getBoundingClientRect()).sort((a, b) => a.top - b.top);
  return r.length === 2 && r[0].bottom <= r[1].top + 1;
});
check(overlap, 'two threads never overlap');

// Reply in the bubble, then change the comment.
await clickText('.cm-thread', 'Which day in October?');
await sleep(300);
await clickText('.cm-thread[data-active] .cm-reply-start', 'Reply');
await page.waitForSelector('.cm-thread[data-active] .cm-input');
await page.type('.cm-thread[data-active] .cm-input', 'The 22nd.');
await clickText('.cm-thread[data-active] .btn-modern-primary', 'Reply');
await sleep(500);
audit = await docOf('d-audit');
check(audit.comments.find((c) => c.id === first.id)?.replies?.[0]?.text === 'The 22nd.', 'a reply is saved under the comment');
await (await page.$('.cm-thread[data-active] .cm-head [aria-label="More for this comment"]')).click();
await sleep(300);
await clickText('[data-slot="dropdown-menu-item"]', 'Edit');
await page.waitForSelector('.cm-thread[data-active] .cm-input');
await page.evaluate(() => {
  const box = document.querySelector('.cm-thread[data-active] .cm-input');
  box.select();
});
await page.type('.cm-thread[data-active] .cm-input', 'Which day exactly?');
await clickText('.cm-thread[data-active] .btn-modern-primary', 'Save');
await sleep(500);
audit = await docOf('d-audit');
const edited = audit.comments.find((c) => c.id === first.id);
check(edited?.text === 'Which day exactly?' && !!edited.editedAt, 'the comment can be changed in its bubble (marked edited)', JSON.stringify(edited));
await shot('comments-margin');

// ---- Word out and back in ------------------------------------------------------------------------------------------
const before = new Set(fs.readdirSync(downloads));
check(await menu('File', 'Download', 'Microsoft Word'), 'File → Download → Microsoft Word is there');
let docx = null;
for (let i = 0; i < 40 && !docx; i++) {
  await sleep(250);
  docx = fs.readdirSync(downloads).find((f) => !before.has(f) && f.endsWith('.docx'));
}
check(!!docx, 'a Word file downloads', String(docx));
if (docx) {
  const buf = fs.readFileSync(path.join(downloads, docx));
  const zip = await JSZip.loadAsync(buf);
  const comments = await zip.file('word/comments.xml')?.async('string');
  check(!!comments && comments.includes('Which day exactly?') && comments.includes('The 22nd.'), 'the Word file carries the comment and its reply');
  const text = (await mammoth.extractRawText({ buffer: buf })).value;
  check(text.includes('The fleet was checked in October') && text.includes('CLEAR'), 'the Word file has the page’s words');
  const xml = await zip.file('word/document.xml').async('string');
  check(xml.includes('w:jc w:val="center"') && xml.includes('w:jc w:val="both"'), 'centring and justifying come across to Word');
  check(xml.includes('w:br w:type="page"'), 'the page break comes across to Word');

  // Import it back as a new page.
  const [chooser] = await Promise.all([page.waitForFileChooser({ timeout: 10_000 }), menu('File', 'Import', 'From a file')]);
  await chooser.accept([path.join(downloads, docx)]);
  let imported = null;
  for (let i = 0; i < 40 && !imported; i++) {
    await sleep(250);
    imported = (await stored()).documents.find((d) => d.tags?.includes('Imported'));
  }
  check(!!imported, 'importing the Word file makes a new page', imported?.title);
  if (imported) {
    check(words(imported.content).includes('The fleet was checked in October'), 'its text came back');
    const c = imported.comments?.find((x) => x.text === 'Which day exactly?');
    check(!!c && imported.content.includes(`data-comment-id="${c.id}"`), 'its comment came back on its words', JSON.stringify(imported.comments));
    check(c?.replies?.[0]?.text === 'The 22nd.' && c.replies[0].author === 'Sam Carter', 'and its reply as a reply', JSON.stringify(c?.replies));
    check(imported.notebookId === 'nb-fleet', 'the imported page is next to the one it came from');
    // Its name changed, so the rest of the test opens the first page by its name.
    // Ctrl+A in the title box selects its words (the menus leave keys in text boxes alone).
    await page.click('[aria-label="Page title"]');
    await keys('Control', 'A');
    await page.keyboard.type('Imported copy');
    const renamed = await waitDoc(imported.id, (d) => d.title === 'Imported copy');
    check(renamed?.title === 'Imported copy', 'the imported page can be renamed', renamed?.title);
  }
}

// Markdown and web page downloads.
for (const [item, ext] of [
  ['Markdown', '.md'],
  ['Web page', '.html'],
]) {
  const had = new Set(fs.readdirSync(downloads));
  await openPage('Audit #2:');
  await menu('File', 'Download', item);
  let got = null;
  for (let i = 0; i < 20 && !got; i++) {
    await sleep(200);
    got = fs.readdirSync(downloads).find((f) => !had.has(f) && f.endsWith(ext));
  }
  check(!!got && words(fs.readFileSync(path.join(downloads, got), 'utf8')).includes('fleet was checked'), `File → Download → ${item} works`);
}

// Page setup.
await menu('File', 'Page setup');
await page.waitForSelector('[role="dialog"] select');
await page.select('[role="dialog"] select', 'letter');
await clickText('[role="dialog"] label', 'Landscape');
await clickText('[role="dialog"] .btn-modern-primary', 'Save');
await sleep(400);
const setup = (await waitDoc('d-audit', (d) => !!d.pageSetup)).pageSetup;
check(setup?.paper === 'letter' && setup?.orientation === 'landscape', 'page setup is saved', JSON.stringify((await stored()).documents.map((d) => [d.title.slice(0, 12), d.pageSetup])));

// Google Docs without Google set up says where to set it up.
await menu('File', 'Export to Google Docs');
await sleep(400);
const googleText = await page.$eval('[role="dialog"]', (e) => e.textContent).catch(() => '');
check(googleText.includes('Settings → Calendar → Google') && googleText.includes('Google Drive API'), 'Export to Google Docs explains how to connect Google first');
await page.keyboard.press('Escape');
await sleep(300);

// ---- Sheets --------------------------------------------------------------------------------------------------------
await openPage('Budget');
await page.waitForSelector('.sheet-grid');
const sheetMenus = await page.$$eval('.office-menubar-title', (els) => els.map((e) => e.textContent));
check(sheetMenus.includes('Data') && sheetMenus.includes('Format'), 'a sheet has a Data menu', JSON.stringify(sheetMenus));
// Pick B2:B4 by dragging.
const box = async (id) => (await page.$(`[data-cell="${id}"]`)).boundingBox();
/** Clicks a cell where it is now (with Shift to stretch the range). */
const clickCell = async (id, shift = false) => {
  const b = await box(id);
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.click(b.x + 10, b.y + 10);
  if (shift) await page.keyboard.up('Shift');
  await sleep(150);
};
const b2 = await box('B2');
const b4 = await box('B4');
await page.mouse.move(b2.x + 10, b2.y + 10);
await page.mouse.down();
await page.mouse.move(b4.x + 10, b4.y + 10, { steps: 5 });
await page.mouse.up();
await sleep(300);
const status = await page.$eval('.sheet-status', (e) => e.textContent);
check(status.includes('Sum: 1,320') || status.includes('Sum: 1.320') || status.includes('Sum: 1 320'), 'dragging picks a range and the status bar sums it', status);
await menu('Format', 'Number', 'Currency');
let sheet = (await waitDoc('d-sheet', (d) => !!d.sheetData.styles?.B2)).sheetData;
check(sheet.styles?.B2?.format === 'currency' && sheet.styles?.B4?.format === 'currency', 'Format → Number → Currency formats the whole range');
const shown = await page.$eval('[data-cell="B2"] .sheet-cell-value', (e) => e.textContent);
check(/900[.,]00/.test(shown), 'the cell shows the amount as money', shown);
// Sort A2:B4 by its first column (the names), A to Z: whole rows move.
await clickCell('A2');
await clickCell('B4', true);
check(await menu('Data', 'Sort range A2:B4, A → Z'), 'Data → Sort range A2:B4, A → Z is there');
sheet = (await waitDoc('d-sheet', (d) => d.sheetData.cells.A2 === 'Bike')).sheetData;
const order = [sheet.cells.A2, sheet.cells.A3, sheet.cells.A4].join(',');
check(order === 'Bike,Food,Rent', 'the rows are sorted by name', order);
check(sheet.cells.B2 === '120' && sheet.cells.B4 === '900', 'each cost moved with its row', JSON.stringify([sheet.cells.B2, sheet.cells.B4]));
check(sheet.styles?.B4?.format === 'currency', 'formatting moved with its row');
// Undo with Ctrl+Z in the grid.
await page.focus('.sheet-scroll');
await keys('Control', 'Z');
sheet = (await waitDoc('d-sheet', (d) => d.sheetData.cells.A2 === 'Rent')).sheetData;
check([sheet.cells.A2, sheet.cells.A3, sheet.cells.A4].join(',') === 'Rent,Food,Bike', 'Ctrl+Z undoes the sort');
// Insert a row above row 2 from the menu: the formulas and values move down.
await clickCell('A2');
await menu('Insert', '1 row above');
sheet = (await waitDoc('d-sheet', (d) => d.sheetData.cells.A3 === 'Rent')).sheetData;
check(sheet.cells.A3 === 'Rent' && !sheet.cells.A2, 'Insert → 1 row above moves the rows down');
// Insert → Function → SUM under a picked range.
await clickCell('B3');
await clickCell('B5', true);
await menu('Insert', 'Function', 'SUM');
sheet = (await waitDoc('d-sheet', (d) => !!d.sheetData.cells.B6)).sheetData;
check(sheet.cells.B6 === '=SUM(B3:B5)', 'Insert → Function → SUM puts the total under the range', JSON.stringify(sheet.cells.B6));
// Excel download.
{
  const had = new Set(fs.readdirSync(downloads));
  await menu('File', 'Download', 'Microsoft Excel');
  let got = null;
  for (let i = 0; i < 30 && !got; i++) {
    await sleep(250);
    got = fs.readdirSync(downloads).find((f) => !had.has(f) && f.endsWith('.xlsx'));
  }
  check(!!got, 'File → Download → Microsoft Excel makes a file', await page.$eval('.workspace-notice', (e) => e.textContent).catch(() => 'no notice'));
  if (got) {
    const zip = await JSZip.loadAsync(fs.readFileSync(path.join(downloads, got)));
    const xml = await zip.file('xl/worksheets/sheet1.xml').async('string');
    check(xml.includes('SUM(B3:B5)'), 'the Excel file keeps the formula');
  }
}
await shot('sheet');

// ---- Slides --------------------------------------------------------------------------------------------------------
await openPage('Pitch');
await page.waitForSelector('.slide-canvas');
check(await menu('Slide', 'Duplicate slide'), 'Slide → Duplicate slide is there');
let deck = (await waitDoc('d-slides', (d) => d.slideData.slides.length === 2)).slideData;
check(deck.slides.length === 2, 'duplicating makes a second slide');
await menu('Edit', 'Undo');
deck = (await waitDoc('d-slides', (d) => d.slideData.slides.length === 1)).slideData;
check(deck.slides.length === 1, 'Edit → Undo takes it back');
await shot('slides');

// ---- Light look ----------------------------------------------------------------------------------------------------
await page.evaluate(() => localStorage.setItem('liferos.theme', 'light'));
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('.app-toolbar', { timeout: 120_000 });
await page.evaluate(() => window.dispatchEvent(new CustomEvent('liferos:open-wing', { detail: 'workspace' })));
await page.waitForSelector('.notebook-head', { timeout: 30_000 });
await sleep(800);
{
  const head = await page.$('.app-sidebar .notebook-head');
  if ((await head.evaluate((e) => e.getAttribute('aria-expanded'))) !== 'true') await head.click();
}
await sleep(500);
await openPage('Audit #2:');
await page.waitForSelector('.cm-thread', { timeout: 10_000 }).catch(() => null);
await sleep(600);
await shot('comments-margin-light');

check(errors.length === 0, 'no errors on the page', errors.slice(0, 5).join(' | '));
await browser.close();
finish();
