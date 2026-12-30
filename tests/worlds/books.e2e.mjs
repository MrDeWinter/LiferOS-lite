// Worlds' books (Stage 5, 2026-11-25) in real Chrome, on a UI-only LiferOS this test starts itself on port 5178 (the
// installed app keeps 5175), with a profile on this computer only: a story whose chapters have a scene break, a
// letter set apart, a picture and a labelled prologue made into a book from "Make it a book"; its settings changing
// the pages as they'll look; the PDF made the desktop app's way (two passes, the contents' page numbers read back from
// the first) by Chrome's own printing, read back with pdf.js (page size, running heads, page numbers, every chapter);
// the EPUB's structure (mimetype first and stored, the package, nav, every chapter well-formed XHTML, the cover);
// the Word file's named styles and text; the jacket's picture across the 3D book on the shelf; "Set apart" in the
// editor; deleting a chapter; dark and light. Any error the page throws fails the test.
// Run: npm run test:worlds:books. Files and pictures in tests/.out/worlds/books.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { ROOT, TEST_PERSON as ME, check, finish, outDir, profileDir, puppeteer as loadPuppeteer, sleep } from '../helpers.mjs';

const { createServer } = await import('vite');
const react = (await import('@vitejs/plugin-react')).default;
const tailwindcss = (await import('@tailwindcss/vite')).default;
const { gevShellPlugin } = await import('../../vite-plugins/gevShell.mjs');
const { gevContainerUnitsPlugin } = await import('../../vite-plugins/gevContainerUnits.mjs');

const PORT = 5178;
const ORIGIN = `http://localhost:${PORT}`;
const shots = outDir('worlds', 'books');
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

// A jacket picture: a PNG made here (a dusk gradient), 2400 × 1500.
const jacketPng = path.join(shots, 'jacket.png');
{
  const w = 2400;
  const h = 1500;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y += 1) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x += 1) {
      const o = y * (w * 3 + 1) + 1 + x * 3;
      raw[o] = 40 + Math.round((x / w) * 150);
      raw[o + 1] = 30 + Math.round((y / h) * 60);
      raw[o + 2] = 90 + Math.round(((w - x) / w) * 120);
    }
  }
  const crcTable = Array.from({ length: 256 }, (_v, n) => {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  fs.writeFileSync(jacketPng, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}

const puppeteer = loadPuppeteer();
const browser = await puppeteer.launch({
  headless: true,
  protocolTimeout: 180_000,
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  userDataDir: (fs.rmSync(profileDir('worlds-books'), { recursive: true, force: true }), profileDir('worlds-books')),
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
      const W = await mod('/src/lib/worlds/writing.ts');
      const maps = await mod('/src/lib/worlds/maps.ts');
      // eslint-disable-next-line no-new-func
      return new Function('s', 'nav', 'W', 'maps', 'a', `return (async () => { ${source} })()`)(s, nav, W, maps, a);
    },
    run,
    arg,
  );
}
/** The last file the page saved (its downloads are caught as they're made). */
const lastSaved = (page) => page.evaluate(async () => {
  const b = window.__saved?.at(-1);
  if (!b) return null;
  const buf = new Uint8Array(await b.blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { name: b.name, type: b.blob.type, base64: btoa(s) };
});

// The desktop app's PDF bridge, played by Chrome's own printing (the app does the same with Electron's printToPDF).
const prints = [];
let lastPdf = null;

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  watch(page);
  await page.exposeFunction('liferosPrintForTest', async (html) => {
    prints.push(html);
    const p = await browser.newPage();
    await p.setContent(html, { waitUntil: 'load' });
    await sleep(300);
    const pdf = await p.pdf({ preferCSSPageSize: true, printBackground: true });
    await p.close();
    lastPdf = Buffer.from(pdf);
    return lastPdf.toString('base64');
  });
  await page.evaluateOnNewDocument(() => {
    window.__saved = [];
    const make = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      const url = make(blob);
      if (blob instanceof Blob) window.__saved.push({ url, blob, name: '' });
      return url;
    };
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      const s = window.__saved.find((x) => x.url === this.href);
      if (s && this.download) {
        s.name = this.download;
        return;
      }
      return click.call(this);
    };
    window.liferosDesktop = { printPdf: async (html) => Uint8Array.from(atob(await window.liferosPrintForTest(html)), (c) => c.charCodeAt(0)) };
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

  // ---- A story with a prologue, a scene break, a letter and a picture ----
  const ids = await store(
    page,
    `const w = await s.createWorld({ name: 'The Shattered Coast', genre: 'fantasy' });
     nav.openWorld(w.id);
     await s.saveCard({ worldId: w.id, name: 'Mira Vell', typeId: 't-character', aliases: ['Mira'], html: '', values: {} });
     const c = document.createElement('canvas'); c.width = 200; c.height = 120; const g = c.getContext('2d'); g.fillStyle = '#6b8fa3'; g.fillRect(0, 0, 200, 120);
     const pic = c.toDataURL('image/png');
     const at = new Date().toISOString();
     const long = Array.from({ length: 60 }, (_, i) => '<p>The tide came in and went out again, and the salt dried white on the stilts of the city for the ' + (i + 1) + 'th time that year, while Mira counted the boats.</p>').join('');
     const story = W.newStory({ id: maps.mapId('story'), worldId: w.id, name: 'The Salt Road', by: a, at });
     const pro = W.newChapter({ id: maps.mapId('chapter'), worldId: w.id, storyId: story.id, title: 'Before', label: 'Prologue', html: '<p>Rain on the marsh, and nobody watching.</p>', by: a, at });
     const one = W.newChapter({ id: maps.mapId('chapter'), worldId: w.id, storyId: story.id, title: 'Low Tide', html: '<p>Mira had not meant to come back to Saltmarch.</p>' + long + '<p>* * *</p><p>Morning came grey.</p><p data-book="letter">Dear Mira, the ledger is gone. — H.</p><p><img src="' + pic + '"></p>', by: a, at });
     const two = W.newChapter({ id: maps.mapId('chapter'), worldId: w.id, storyId: story.id, title: 'The Ledger', html: '<p>Old Harrow kept the ledger in a tin box.</p>' + long, by: a, at });
     for (const ch of [pro, one, two]) await s.saveChapter(ch);
     await s.saveStory({ ...story, chapterIds: [pro.id, one.id, two.id] });
     nav.openStory(story.id, one.id);
     return { story: story.id, one: one.id };`,
    ME,
  );
  await page.waitForSelector('.world-story', { timeout: 15_000 });

  // ---- "Set apart" in the editor ----
  await page.evaluate(() => {
    const p = [...document.querySelectorAll('.world-story .ProseMirror p')].find((x) => x.textContent.startsWith('Morning came grey'));
    const r = document.createRange();
    r.selectNodeContents(p);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
    p.scrollIntoView({ block: 'center' });
  });
  await page.click('.world-story .ProseMirror');
  await page.evaluate(() => {
    const p = [...document.querySelectorAll('.world-story .ProseMirror p')].find((x) => x.textContent.startsWith('Morning came grey'));
    const r = document.createRange();
    r.setStart(p.firstChild, 0);
    r.setEnd(p.firstChild, 7);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
  });
  await page.keyboard.down('Shift');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.up('Shift');
  await page.waitForFunction(() => [...document.querySelectorAll('.world-bubble-btn')].some((b) => b.textContent.includes('Set apart')), { timeout: 5000 });
  await clickText(page, '.world-bubble-btn', 'Set apart');
  await page.waitForSelector('[role="menuitem"]', { timeout: 5000 });
  await sleep(250);
  await clickText(page, '[role="menuitem"]', 'Centred');
  await sleep(1300);
  const centred = await store(page, `return s.worldsState().items.find((x) => x.id === a).drafts[0].html;`, ids.one);
  check(/<img[^>]+src="data:image\/png/.test(centred), 'a picture in a chapter stays when the chapter is edited');
  check(/<p data-book="centred">Morning came grey/.test(centred), '“Set apart” keeps a passage as centred (or a letter, a message, an email, verse)', centred.slice(centred.indexOf('Morning') - 40, centred.indexOf('Morning') + 30));

  // ---- The book designer ----
  await clickText(page, '.world-story button', 'Make it a book');
  await page.waitForSelector('.world-bookstage__preview', { timeout: 8000 });
  await page.waitForFunction(() => (document.querySelector('.world-bookstage__preview')?.getAttribute('srcdoc') ?? '').includes('chapter-head'), { timeout: 8000 });
  let src = await page.$eval('.world-bookstage__preview', (e) => e.getAttribute('srcdoc'));
  check(src.includes('class="front title-page') && src.includes('<h2>Contents</h2>') && src.includes('class="first opening"'), 'the pages have a title page, a contents page and a drop cap opening each chapter');
  check(src.includes('<p class="scene">* * *</p>') && src.includes('data-book="letter"') && src.includes('data-book="centred"'), 'a scene break gets its ornament; set-apart passages keep their look');
  check(/@page ch-1:right \{ @top-center \{ content: "LOW TIDE"/.test(src) && /@page ch-1:left \{ @top-center \{ content: "THE SALT ROAD"/.test(src), 'running heads: the title on the left, the chapter on the right');
  await sleep(500);
  await shot(page, 'book-dark');
  for (const sel of await page.$$('.world-bookstage__settings select')) {
    const opts = await sel.$$eval('option', (os) => os.map((o) => o.value));
    if (opts.includes('pocket')) await sel.select('pocket');
    if (opts.includes('fleuron')) await sel.select('fleuron');
  }
  await page.type('.world-bookstage__text input', 'Sam Carter');
  await page.keyboard.press('Enter');
  await sleep(1200);
  src = await page.$eval('.world-bookstage__preview', (e) => e.getAttribute('srcdoc'));
  check(src.includes('size: 4.25in 6.87in') && src.includes('<p class="scene">❧</p>') && src.includes('class="author">Sam Carter'), 'changing the settings changes the pages (a pocket book, a fleuron, the author)');
  const savedBook = await store(page, `return s.worldsState().items.find((x) => x.id === a).book;`, ids.story);
  check(savedBook?.trim === 'pocket' && savedBook?.author === 'Sam Carter', 'the book’s settings are kept with the story');

  // ---- The PDF, the desktop app's way ----
  await clickText(page, '.world-bookstage__bar button', 'PDF');
  await page.waitForFunction(() => document.querySelector('.world-bookstage__bar button')?.textContent?.includes('PDF') && !document.body.textContent.includes('Typesetting…'), { timeout: 120_000 });
  check(prints.length === 2, 'the PDF is made twice: the second time with the contents’ page numbers', String(prints.length));
  const numbered = (prints[1] ?? '').match(/<span class="pn">(\d+)<\/span>/g) ?? [];
  check(numbered.length === 3, 'every chapter’s page number is in the contents', numbered.join(' '));
  fs.writeFileSync(path.join(shots, 'The Salt Road.pdf'), lastPdf);
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(lastPdf), useSystemFonts: true }).promise;
  const pageTexts = [];
  for (let n = 1; n <= doc.numPages; n += 1) pageTexts.push((await (await doc.getPage(n)).getTextContent()).items.map((i) => i.str ?? '').join(' '));
  const first = await doc.getPage(1);
  const [, , pw, ph] = first.view;
  check(Math.abs(pw - 4.25 * 72) < 2 && Math.abs(ph - 6.87 * 72) < 2, 'the PDF’s pages are the book’s size', `${pw} × ${ph} pt`);
  check(doc.numPages >= 8, 'it runs to pages', String(doc.numPages));
  const all = pageTexts.join(' ');
  check(/LOW TIDE/.test(all) && /THE SALT ROAD/.test(all), 'running heads are printed', all.slice(0, 120));
  const contentsPage = pageTexts.findIndex((t) => /CONTENTS/i.test(t.replace(/\s/g, '')));
  const lowTidePn = Number(/<span class="pn">(\d+)<\/span>/.exec(prints[1].split('Low Tide')[1] ?? '')?.[1]);
  check(contentsPage >= 0 && lowTidePn > contentsPage + 1 && /meant to come back/i.test(pageTexts[lowTidePn - 1] ?? ''), 'the contents’ page number is the page the chapter starts on', `Low Tide on p. ${lowTidePn}`);
  check(pageTexts.some((t, i) => i > 3 && new RegExp(`(^|\\s)${i + 1}(\\s|$)`).test(t)), 'pages carry their numbers');

  // ---- The EPUB ----
  await page.evaluate(() => (window.__saved = []));
  await clickText(page, '.world-bookstage__bar button', 'EPUB');
  await page.waitForFunction(() => window.__saved.length > 0 && window.__saved.at(-1).name.endsWith('.epub'), { timeout: 60_000 });
  const epub = await lastSaved(page);
  fs.writeFileSync(path.join(shots, 'The Salt Road.epub'), Buffer.from(epub.base64, 'base64'));
  const epubCheck = await page.evaluate(async (b64) => {
    const JSZip = (await import('/node_modules/.vite/deps/jszip.js')).default;
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const zip = await JSZip.loadAsync(bytes);
    const names = Object.keys(zip.files);
    const firstName = new TextDecoder().decode(bytes.slice(30, 38));
    const stored = bytes[8] === 0 && bytes[9] === 0;
    const opf = await zip.file('OEBPS/content.opf').async('string');
    const parse = (s, type) => !new DOMParser().parseFromString(s, type).querySelector('parsererror');
    const xhtmlOk = [];
    for (const n of names.filter((x) => x.endsWith('.xhtml'))) xhtmlOk.push([n, parse(await zip.file(n).async('string'), 'application/xhtml+xml')]);
    const manifest = [...new DOMParser().parseFromString(opf, 'application/xml').querySelectorAll('manifest item')].map((i) => `OEBPS/${i.getAttribute('href')}`);
    const chapter = await zip.file('OEBPS/chapter-002.xhtml').async('string');
    return { firstName, stored, names, opfOk: parse(opf, 'application/xml'), xhtmlOk, manifestAll: manifest.every((m) => names.includes(m)), cover: names.includes('OEBPS/images/cover.jpg') && /properties="cover-image"/.test(opf), picture: names.some((n) => /images\/picture-1\.png$/.test(n)), chapterHasLetter: chapter.includes('data-book="letter"'), spine: (opf.match(/<itemref /g) ?? []).length };
  }, epub.base64);
  check(epubCheck.firstName === 'mimetype' && epubCheck.stored, 'the EPUB starts with its mimetype, stored, as readers need', epubCheck.firstName);
  check(epubCheck.names.includes('META-INF/container.xml') && epubCheck.opfOk && epubCheck.manifestAll, 'its package lists every file it has');
  check(epubCheck.xhtmlOk.length >= 5 && epubCheck.xhtmlOk.every(([, ok]) => ok), 'every page in it is well-formed XHTML', epubCheck.xhtmlOk.map(([n, ok]) => `${n}:${ok}`).join(' '));
  check(epubCheck.cover && epubCheck.picture && epubCheck.chapterHasLetter, 'with the cover, the chapters’ pictures as its own files, and passages set apart', `cover ${epubCheck.cover} · picture ${epubCheck.picture} · letter ${epubCheck.chapterHasLetter} · ${epubCheck.names.join(', ')}`);

  // ---- The Word file ----
  await page.evaluate(() => (window.__saved = []));
  await clickText(page, '.world-bookstage__bar button', 'Word');
  await page.waitForFunction(() => window.__saved.length > 0 && window.__saved.at(-1).name.endsWith('.docx'), { timeout: 60_000 });
  const word = await lastSaved(page);
  fs.writeFileSync(path.join(shots, 'The Salt Road.docx'), Buffer.from(word.base64, 'base64'));
  const wordCheck = await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const JSZip = (await import('/node_modules/.vite/deps/jszip.js')).default;
    const zip = await JSZip.loadAsync(bytes);
    const styles = await zip.file('word/styles.xml').async('string');
    const docXml = await zip.file('word/document.xml').async('string');
    const m = await import('/node_modules/.vite/deps/mammoth.js');
    const mammoth = m.convertToHtml ? m : m.default;
    const html = (await mammoth.convertToHtml({ arrayBuffer: bytes.buffer })).value;
    return { styleNames: ['Book Text', 'Book Text First', 'Chapter Title', 'Scene Break', 'Letter', 'Centred'].filter((n) => styles.includes(`w:val="${n}"`)), toc: /TOC [^<]*\\o/.test(docXml), html, pageW: /w:pgSz w:w="(\d+)"/.exec(docXml)?.[1] };
  }, word.base64);
  check(wordCheck.styleNames.length === 6, 'the Word file has named paragraph styles a typesetting app maps', wordCheck.styleNames.join(', '));
  check(wordCheck.html.includes('Low Tide') && wordCheck.html.includes('Mira had not meant') && wordCheck.html.includes('the ledger is gone'), 'and the story’s words', wordCheck.html.slice(0, 160));
  check(wordCheck.toc && Number(wordCheck.pageW) === Math.round(4.25 * 1440), 'with a contents field and the book’s page size', `${wordCheck.toc} ${wordCheck.pageW}`);

  // ---- The jacket, across the 3D book ----
  await clickText(page, '.world-bookstage__group .segmented__item', 'Hardcover');
  const jacketInput = await page.$('input[aria-label="The jacket’s picture"]');
  await jacketInput.uploadFile(jacketPng);
  await page.waitForFunction(() => (document.querySelector('.world-bookstage__turn .book3d__front')?.getAttribute('style') ?? '').includes('blob:'), { timeout: 15_000 });
  check(true, 'the jacket’s picture runs across the 3D book');
  check(/For print it wants [\d,]+ × [\d,]+ px/.test(await textOf(page, '.world-bookstage__settings')), 'the picture’s ideal size is said', (await textOf(page, '.world-bookstage__settings')).match(/For print it wants[^.]*/)?.[0]);
  await page.$eval('.world-bookstage__settings input[aria-label="Zoom"]', (e) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(e, '1.6');
    e.dispatchEvent(new Event('input', { bubbles: true }));
    e.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await sleep(900);
  const jacket = await store(page, `return s.worldsState().items.find((x) => x.id === a).jacket;`, ids.story);
  check(jacket?.kind === 'hardcover' && jacket?.picture?.width === 2400 && jacket?.zoom === 1.6, 'the jacket is kept: a hardcover, its picture, zoomed', JSON.stringify(jacket));
  await page.hover('.world-bookstage__turn');
  await sleep(500);
  await shot(page, 'jacket-dark');
  await store(page, `nav.openView('stories');`);
  await page.waitForSelector('.world-shelf .book3d', { timeout: 8000 });
  check(true, 'the shelf shows the story as its 3D book');
  await shot(page, 'shelf-dark');

  // ---- The light look ----
  await page.evaluate(() => {
    localStorage.setItem('liferos.theme', 'light');
    document.documentElement.classList.remove('dark');
  });
  await sleep(400);
  await shot(page, 'shelf-light');
  await store(page, `nav.openBook(a);`, ids.story);
  await sleep(1200);
  await shot(page, 'book-light');

  check(errors.length === 0, 'the page threw nothing', errors.join('\n'));
} catch (error) {
  const pages = await browser.pages();
  const last = pages[0];
  if (last) await last.screenshot({ path: path.join(shots, 'failed.png') }).catch(() => undefined);
  const seen = last ? await last.evaluate(() => document.body.innerText.slice(0, 600)).catch(() => '') : '';
  check(false, 'the walk-through finished', `${String(error?.message ?? error)}\nOn screen: ${seen.replace(/\s+/g, ' ')}`);
} finally {
  await browser.close();
  await server.close();
}
finish();
