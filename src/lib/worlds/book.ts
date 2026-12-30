/**
 * A story made into a book: one HTML page typeset for print (the PDF, made by
 * the desktop app or the browser's print window, the way CVs are), an EPUB (zipped in this browser) and a Word file
 * (docx) with named paragraph styles a typesetting app maps. All three follow the story's book settings
 * (writing.ts: BookSettings) and its typeface, and set apart what the author set apart (letters, messages, emails).
 *
 * Print uses CSS paged media as Chromium draws it: the page size and mirrored margins, page numbers and running heads
 * in the page's margin boxes (a named page per chapter carries its title), chapters starting on a new (or right-hand)
 * page. Chromium can't tell a chapter's first page from its others (":first" is the document's first page), so the
 * running head shows on a chapter's opening page too. Chromium has no target-counter(), so on the desktop the PDF is made twice: the first time to find which page
 * each chapter starts on (marks read back with pdf.js), the second with those numbers in the contents.
 */

import { fontCssUrl, fontStack } from '../fonts';
import { downloadBlob } from '../csv';
import { worldFileUrl } from './store';
import * as W from './writing';

export interface BookInput {
  story: W.Story;
  chapters: W.Chapter[];
  book: W.BookSettings;
  /** The front of the jacket, or the story's cover, as a data URL (EPUB's cover; the title page's picture). */
  coverUrl?: string;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const cssString = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ')}"`;

export const draftFor = (c: W.Chapter, book: W.BookSettings) => (book.draft === 'readers' ? W.draftOf(c, c.readerDraftId) : W.draftOf(c));

/** The story's typeface as CSS, and the stylesheet to load it from (a Fontshare font). */
export function bookFont(story: W.Story): { stack: string; css?: string } {
  const f = story.font ?? 'book';
  if (W.BUILTIN_FONTS[f]) return { stack: W.BUILTIN_FONTS[f].stack };
  return { stack: fontStack(f) ?? W.BUILTIN_FONTS.book!.stack, css: fontCssUrl(f) };
}

// ---- A chapter's text, made ready for a book -----------------------------------------------------------------------

/**
 * A chapter's HTML for the book: links to the world's cards become plain words, maps, timelines and trees placed in
 * the text are left out (they're live pages, not printable pictures), a scene break (a line, or a paragraph of only
 * "* * *", "#", "~") becomes the book's ornament, and the paragraph after a heading or a break starts flush (the
 * chapter's first also gets its drop cap and small capitals).
 */
export function chapterForBook(html: string, book: W.BookSettings): string {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const body = doc.body;
  body.querySelectorAll('[data-world-map], [data-world-timeline], [data-world-tree], [data-world-memo], script, style, iframe').forEach((n) => n.remove());
  body.querySelectorAll('span[data-card], a').forEach((n) => n.replaceWith(...[...n.childNodes]));
  body.querySelectorAll('[style]').forEach((n) => {
    const s = (n as HTMLElement).style;
    const keep = [s.fontStyle && `font-style:${s.fontStyle}`, s.fontWeight && `font-weight:${s.fontWeight}`, s.textAlign && `text-align:${s.textAlign}`].filter(Boolean).join(';');
    if (keep) n.setAttribute('style', keep);
    else n.removeAttribute('style');
  });
  body.querySelectorAll('[class]').forEach((n) => n.removeAttribute('class'));
  body.querySelectorAll('div[data-world-conversation]').forEach((div) => {
    const wrap = doc.createElement('div');
    wrap.className = 'dialogue';
    for (const p of [...div.querySelectorAll('p')]) {
      const line = doc.createElement('p');
      line.className = 'dialogue-line';
      const name = p.getAttribute('data-name');
      if (name) {
        const who = doc.createElement('span');
        who.className = 'speaker';
        who.textContent = name;
        line.append(who, ' ');
      }
      line.append(...[...p.childNodes]);
      wrap.append(line);
    }
    div.replaceWith(wrap);
  });
  const ornament = W.SCENE_BREAKS[book.sceneBreak];
  const breakEl = () => {
    if (book.sceneBreak === 'line') {
      const hr = doc.createElement('hr');
      hr.className = 'scene-line';
      return hr;
    }
    const p = doc.createElement('p');
    p.className = book.sceneBreak === 'space' ? 'scene scene--space' : 'scene';
    p.textContent = book.sceneBreak === 'space' ? ' ' : ornament;
    return p;
  };
  for (const el of [...body.querySelectorAll('hr, p')]) {
    if (el.tagName === 'HR' || (el.tagName === 'P' && !el.querySelector('img') && W.isSceneBreakText(el.textContent ?? ''))) el.replaceWith(breakEl());
  }
  // Headings inside a chapter are its parts (the chapter's own title is set above it).
  body.querySelectorAll('h1, h2').forEach((h) => {
    const h3 = doc.createElement('h3');
    h3.innerHTML = h.innerHTML;
    h.replaceWith(h3);
  });
  body.querySelectorAll('p').forEach((p) => {
    if (!p.textContent?.trim() && !p.querySelector('img, br')) p.remove();
  });
  let first = true;
  let afterBreak = true;
  for (const el of [...body.children]) {
    if (el.tagName === 'P' && !el.classList.contains('scene') && !el.hasAttribute('data-book')) {
      if (afterBreak) el.classList.add('first');
      if (first) el.classList.add('opening');
      first = false;
      afterBreak = false;
    } else if (el.classList.contains('scene') || el.tagName === 'HR' || /^H[3-6]$/.test(el.tagName)) {
      afterBreak = true;
    } else if (el.tagName !== 'P') afterBreak = false;
  }
  return body.innerHTML;
}

// ---- The print page --------------------------------------------------------------------------------------------------

const MARGINS = { narrow: 0.8, normal: 1, wide: 1.25 };

function bookCss(input: BookInput, forPrint: boolean): string {
  const { book, story, chapters } = input;
  const t = W.TRIMS[book.trim];
  const k = MARGINS[book.margins];
  const m = { top: 0.7 * k, bottom: 0.8 * k, inner: 0.8 * k, outer: 0.6 * k };
  const font = bookFont(story).stack;
  const heads = W.chapterHeads(chapters);
  const pageBox = (where: string, content: string) => `@${where} { content: ${content}; font-family: ${font}; font-size: ${Math.max(7, book.fontSize - 3)}pt; letter-spacing: 0.08em; color: #555; }`;
  const named = chapters
    .map((c, i) => {
      const title = heads.get(c.id)?.startsWith('Chapter') ? c.title : `${heads.get(c.id)}${c.title && c.title !== heads.get(c.id) ? `: ${c.title}` : ''}`;
      return book.runningHeads
        ? `@page ch-${i}:left { ${pageBox('top-center', cssString(story.name.toUpperCase()))} }
@page ch-${i}:right { ${pageBox('top-center', cssString(title.toUpperCase()))} }`
        : '';
    })
    .join('\n');
  const numbers = book.pageNumbers ? `@page :left { ${pageBox('bottom-left', 'counter(page)')} } @page :right { ${pageBox('bottom-right', 'counter(page)')} }` : '';
  return `
@page { size: ${t.w}in ${t.h}in; margin: ${m.top}in ${m.outer}in ${m.bottom}in ${m.inner}in; }
@page :left { margin-left: ${m.outer}in; margin-right: ${m.inner}in; }
@page :right { margin-left: ${m.inner}in; margin-right: ${m.outer}in; }
${numbers}
@page front { @bottom-left { content: none; } @bottom-right { content: none; } @top-center { content: none; } }
@page front:left { @bottom-left { content: none; } }
@page front:right { @bottom-right { content: none; } }
${named}
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; font-family: ${font}; font-size: ${book.fontSize}pt; line-height: ${book.lineHeight}; color: #111; hyphens: auto; -webkit-hyphens: auto; font-kerning: normal; font-variant-ligatures: common-ligatures; }
.front { page: front; break-after: page; text-align: center; }
.title-page { display: flex; flex-direction: column; justify-content: center; min-height: ${(t.h - m.top - m.bottom) * 0.9}in; }
.title-page h1 { font-size: ${book.fontSize * 2.6}pt; font-weight: 500; line-height: 1.1; margin: 0 0 0.3in; }
.title-page .subtitle { font-style: italic; font-size: ${book.fontSize * 1.25}pt; margin: 0 0 0.6in; }
.title-page .author { font-size: ${book.fontSize * 1.3}pt; letter-spacing: 0.12em; text-transform: uppercase; }
.rights { text-align: left; font-size: ${Math.max(7, book.fontSize - 2.5)}pt; color: #444; display: flex; flex-direction: column; justify-content: flex-end; min-height: ${(t.h - m.top - m.bottom) * 0.9}in; white-space: pre-wrap; }
.dedication { font-style: italic; padding-top: 1.4in; white-space: pre-wrap; }
.contents { text-align: left; }
.contents h2 { text-align: center; font-weight: 500; font-size: ${book.fontSize * 1.4}pt; letter-spacing: 0.15em; text-transform: uppercase; margin: 0.6in 0 0.4in; }
.contents ol { list-style: none; margin: 0; padding: 0; }
.contents li { display: flex; gap: 0.5em; margin: 0 0 0.35em; }
.contents a { color: inherit; text-decoration: none; display: flex; width: 100%; gap: 0.5em; }
.contents .label { min-width: 5.5em; font-variant: small-caps; color: #555; }
.contents .dots { flex: 1; border-bottom: 1px dotted #999; transform: translateY(-0.3em); }
.contents .pn { min-width: 2em; text-align: right; font-variant-numeric: oldstyle-nums; }
.contents .pn--wait { visibility: hidden; }
.chapter { break-before: ${book.chaptersOnRight ? 'right' : 'page'}; }
.chapter-head { text-align: center; padding-top: ${(t.h - m.top - m.bottom) * 0.18}in; margin-bottom: 0.45in; }
.chapter-head .label { font-size: ${book.fontSize * 0.9}pt; letter-spacing: 0.22em; text-transform: uppercase; color: #555; margin: 0 0 0.12in; }
.chapter-head h2 { font-size: ${book.fontSize * 1.75}pt; font-weight: 500; line-height: 1.15; margin: 0; }
.chapter p { margin: 0; text-align: justify; orphans: 2; widows: 2; ${book.paragraphs === 'indented' ? 'text-indent: 1.5em;' : 'margin-bottom: 0.7em;'} }
.chapter p.first, .chapter p[data-book] { text-indent: 0; }
.chapter .dialogue { margin: 0.6em 0; }
.chapter .dialogue-line { text-indent: 0; margin: 0 0 0.25em; }
.chapter .speaker { font-variant: small-caps; letter-spacing: 0.04em; font-weight: 600; }
${book.dropCaps ? `.chapter p.opening::first-letter { float: left; font-size: ${book.lineHeight * 2.9}em; line-height: 0.82; padding: 0.06em 0.08em 0 0; font-weight: 500; }` : ''}
${book.smallCaps ? `.chapter p.opening::first-line { font-variant: small-caps; letter-spacing: 0.04em; }` : ''}
.chapter p.scene { text-align: center; text-indent: 0; margin: 0.8em 0; letter-spacing: 0.3em; break-after: avoid; }
.chapter p.scene--space { margin: 0.6em 0; }
.chapter hr.scene-line { width: 28%; border: 0; border-top: 0.6pt solid #888; margin: 1.1em auto; }
.chapter h3 { font-size: ${book.fontSize * 1.1}pt; font-weight: 600; text-align: center; margin: 1.2em 0 0.6em; break-after: avoid; }
.chapter img { display: block; max-width: 100%; max-height: ${(t.h - m.top - m.bottom) * 0.8}in; margin: 0.8em auto; break-inside: avoid; }
.chapter blockquote { margin: 0.8em 1.5em; font-style: italic; }
.chapter ul, .chapter ol { margin: 0.6em 0 0.6em 1.5em; }
.chapter p[data-book="letter"] { font-style: italic; margin: 0 1.4em 0.5em; text-align: left; }
.chapter p[data-book="message"] { font-family: 'Segoe UI', Helvetica, Arial, sans-serif; font-size: 0.88em; margin: 0.5em 2.2em; padding: 0.35em 0.7em; border: 0.5pt solid #999; border-radius: 0.7em; text-align: left; break-inside: avoid; }
.chapter p[data-book="email"] { font-family: 'Courier New', Courier, monospace; font-size: 0.85em; margin: 0 1.2em; text-align: left; white-space: pre-wrap; }
.chapter p[data-book="centred"] { text-align: center; }
.chapter p[data-book="verse"] { text-align: left; margin: 0 0 0 2.5em; white-space: pre-wrap; }
.mk { font-size: 2px; line-height: 0; color: #fff; }
${
  forPrint
    ? ''
    : `@media screen {
  body { background: #d9d4ca; padding: 24px 0; }
  .sheet { box-sizing: border-box; width: ${t.w}in; min-height: ${t.h}in; margin: 0 auto 28px; padding: ${m.top}in ${m.outer}in ${m.bottom}in ${m.inner}in; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.18), 0 8px 24px rgba(0,0,0,.08); }
  .title-page, .rights { min-height: ${t.h - m.top - m.bottom}in; }
}`
}`;
}

/**
 * The whole book as one HTML page. `pages` are the page each chapter starts on (the contents shows them); `marks`
 * puts a tiny white mark at each chapter's start so the first PDF can be read for them.
 */
export function bookHtml(input: BookInput, options: { forPrint: boolean; pages?: Map<string, number>; marks?: boolean }): string {
  const { story, chapters, book } = input;
  const heads = W.chapterHeads(chapters);
  const font = bookFont(story);
  const sheet = (cls: string, inner: string, id?: string) => `<section class="${cls} sheet"${id ? ` id="${id}"` : ''}>${inner}</section>`;
  const front: string[] = [];
  if (book.titlePage) {
    front.push(sheet('front title-page', `<h1>${esc(story.name)}</h1>${book.subtitle ? `<p class="subtitle">${esc(book.subtitle)}</p>` : ''}${book.author ? `<p class="author">${esc(book.author)}</p>` : ''}`));
    if (book.rights) front.push(sheet('front rights', `<p>${esc(book.rights)}</p>`));
  }
  if (book.dedication) front.push(sheet('front dedication', `<p>${esc(book.dedication)}</p>`));
  if (book.contents && chapters.length > 1) {
    const rows = chapters
      .map((c, i) => {
        const head = heads.get(c.id) ?? '';
        const pn = options.pages?.get(c.id);
        const label = head.startsWith('Chapter') ? head.replace('Chapter ', '') : '';
        return `<li><a href="#ch-${i}"><span class="label">${esc(label || head)}</span><span>${esc(c.title)}</span><span class="dots"></span>${book.pageNumbers ? `<span class="pn${pn ? '' : ' pn--wait'}">${pn ?? '000'}</span>` : ''}</a></li>`;
      })
      .join('');
    front.push(sheet('front contents', `<h2>Contents</h2><ol>${rows}</ol>`));
  }
  const body = chapters
    .map((c, i) => {
      const head = heads.get(c.id) ?? '';
      const showTitle = c.title && c.title !== head;
      return `<section class="chapter sheet" id="ch-${i}" style="page: ch-${i}">${options.marks ? `<span class="mk">LIFEROSMARK${i}X</span>` : ''}<header class="chapter-head"><p class="label">${esc(head)}</p>${showTitle ? `<h2>${esc(c.title)}</h2>` : ''}</header>${chapterForBook(draftFor(c, book).html, book)}</section>`;
    })
    .join('');
  return `<!DOCTYPE html><html lang="${esc(document.documentElement.lang || 'en')}"><head><meta charset="utf-8"><title>${esc(story.name)}</title>${font.css ? `<link rel="stylesheet" href="${esc(font.css)}">` : ''}<style>${bookCss(input, options.forPrint)}</style></head><body>${front.join('')}${body}</body></html>`;
}

// ---- The PDF ---------------------------------------------------------------------------------------------------------

interface DesktopBridge {
  printPdf?: (html: string, options: { paper: 'a4' | 'letter' }) => Promise<Uint8Array>;
}
const desktop = (): DesktopBridge | undefined => (typeof window !== 'undefined' ? (window as unknown as { liferosDesktop?: DesktopBridge }).liferosDesktop : undefined);
export const bookPdfDirect = () => Boolean(desktop()?.printPdf);
const fileName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Book';

/** Which page each chapter starts on, read from a first PDF's marks. */
async function chapterPages(pdf: Uint8Array, chapters: W.Chapter[]): Promise<Map<string, number>> {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const doc = await pdfjs.getDocument({ data: pdf.slice() }).promise;
  const out = new Map<string, number>();
  for (let n = 1; n <= doc.numPages; n += 1) {
    const text = (await (await doc.getPage(n)).getTextContent()).items.map((i) => ('str' in i ? i.str : '')).join('');
    for (const m of text.matchAll(/LIFEROSMARK(\d+)X/g)) {
      const c = chapters[Number(m[1])];
      if (c && !out.has(c.id)) out.set(c.id, n);
    }
  }
  return out;
}

/**
 * Saves the book as a PDF. In the desktop app it's made directly, twice (the second time with the contents' page
 * numbers); elsewhere through the browser's print window (Save as PDF), whose contents link to the chapters without
 * page numbers. Answers which it did.
 */
export async function downloadBookPdf(input: BookInput): Promise<'saved' | 'print'> {
  const bridge = desktop();
  if (bridge?.printPdf) {
    const paper = input.book.trim === 'manuscript-letter' ? 'letter' : 'a4';
    const first = await bridge.printPdf(bookHtml(input, { forPrint: true, marks: true }), { paper });
    let bytes = first;
    if (input.book.contents && input.book.pageNumbers && input.chapters.length > 1) {
      const pages = await chapterPages(first, input.chapters).catch(() => new Map<string, number>());
      if (pages.size) bytes = await bridge.printPdf(bookHtml(input, { forPrint: true, marks: true, pages }), { paper });
    }
    downloadBlob(new Blob([bytes as BlobPart], { type: 'application/pdf' }), `${fileName(input.story.name)}.pdf`);
    return 'saved';
  }
  const html = bookHtml({ ...input, book: { ...input.book, pageNumbers: input.book.pageNumbers } }, { forPrint: true });
  await new Promise<void>((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0', opacity: '0' });
    frame.onload = async () => {
      try {
        await (frame.contentDocument?.fonts?.ready ?? Promise.resolve());
        frame.contentWindow!.focus();
        frame.contentWindow!.print();
        window.setTimeout(() => {
          frame.remove();
          resolve();
        }, 1000);
      } catch (e) {
        frame.remove();
        reject(e);
      }
    };
    frame.srcdoc = html.replace('</style>', '.contents .pn{display:none}</style>');
    document.body.appendChild(frame);
  });
  return 'print';
}

// ---- The jacket ------------------------------------------------------------------------------------------------------

/** Where the jacket's picture is drawn over the whole jacket (cover-fitted, zoomed, moved), in the jacket's own units. */
export function pictureRect(jw: number, jh: number, iw: number, ih: number, jacket: W.BookJacket): { x: number; y: number; w: number; h: number } {
  const s = Math.max(jw / iw, jh / ih) * jacket.zoom;
  const w = iw * s;
  const h = ih * s;
  return { x: (jw - w) / 2 + (jacket.x * (w - jw)) / 2, y: (jh - h) / 2 + (jacket.y * (h - jh)) / 2, w, h };
}

/** A texture as CSS over the jacket's colour. */
export function textureCss(t: W.JacketTexture): string {
  switch (t) {
    case 'linen':
      return 'repeating-linear-gradient(0deg, rgba(255,255,255,.05) 0 1px, transparent 1px 3px), repeating-linear-gradient(90deg, rgba(0,0,0,.06) 0 1px, transparent 1px 3px)';
    case 'cloth':
      return 'repeating-linear-gradient(45deg, rgba(255,255,255,.05) 0 2px, transparent 2px 5px), repeating-linear-gradient(-45deg, rgba(0,0,0,.07) 0 2px, transparent 2px 5px)';
    case 'leather':
      return 'radial-gradient(circle at 30% 20%, rgba(255,255,255,.12), transparent 60%), radial-gradient(circle at 70% 80%, rgba(0,0,0,.25), transparent 55%)';
    case 'paper':
      return 'linear-gradient(160deg, rgba(255,255,255,.14), rgba(0,0,0,.08))';
    default:
      return 'none';
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('The picture couldn’t be opened.'));
    img.src = src;
  });
}

/**
 * The front of the book as a picture (1,200 px wide): the jacket's front panel (its picture as placed, or its colour
 * with the title and author set on it), else the story's own cover, else the title on the world's colour.
 */
export async function frontCover(input: BookInput, worldId: string, hue: number): Promise<string> {
  const { story, book } = input;
  const jacket = story.jacket;
  const t = W.TRIMS[book.trim];
  const width = 1200;
  const height = Math.round((width * t.h) / t.w);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  if (jacket?.picture) {
    const url = await worldFileUrl(worldId, jacket.picture.fileId);
    if (url) {
      const img = await loadImage(url);
      const words = input.chapters.reduce((s, c) => s + draftFor(c, book).words, 0);
      const l = W.jacketLayout(book, jacket, W.pagesFor(words, book));
      const r = pictureRect(l.total, l.height, img.naturalWidth, img.naturalHeight, jacket);
      const k = width / l.front;
      ctx.drawImage(img, (r.x - (l.wrap + l.front + l.spine)) * k, (r.y - l.wrap) * k, r.w * k, r.h * k);
      return canvas.toDataURL('image/jpeg', 0.9);
    }
  }
  if (!jacket && story.cover) {
    const img = await loadImage(story.cover);
    const s = Math.max(width / img.naturalWidth, height / img.naturalHeight);
    ctx.drawImage(img, (width - img.naturalWidth * s) / 2, (height - img.naturalHeight * s) / 2, img.naturalWidth * s, img.naturalHeight * s);
    return canvas.toDataURL('image/jpeg', 0.9);
  }
  ctx.fillStyle = jacket?.color ?? `hsl(${hue} 35% 24%)`;
  ctx.fillRect(0, 0, width, height);
  const font = bookFont(story).stack;
  ctx.fillStyle = '#F5EFE2';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lines = wrapWords(ctx, story.name, width * 0.78, `500 ${Math.round(width / 9)}px ${font}`);
  ctx.font = `500 ${Math.round(width / 9)}px ${font}`;
  lines.forEach((line, i) => ctx.fillText(line, width / 2, height * 0.38 + (i - (lines.length - 1) / 2) * (width / 8)));
  if (book.author) {
    ctx.font = `${Math.round(width / 22)}px ${font}`;
    ctx.fillText(book.author.toUpperCase(), width / 2, height * 0.82);
  }
  return canvas.toDataURL('image/jpeg', 0.9);
}

function wrapWords(ctx: CanvasRenderingContext2D, text: string, max: number, font: string): string[] {
  ctx.font = font;
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > max && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines.slice(0, 4);
}

// ---- EPUB ------------------------------------------------------------------------------------------------------------

/** XHTML for an EPUB from HTML: well-formed, the XHTML namespace once on the page. */
function xhtml(html: string): string {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const s = new XMLSerializer();
  return [...doc.body.childNodes].map((n) => s.serializeToString(n)).join('').replace(/ xmlns="http:\/\/www\.w3\.org\/1999\/xhtml"/g, '');
}

const page = (title: string, body: string, lang: string, bodyClass = '') =>
  `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${lang}" xml:lang="${lang}"><head><meta charset="utf-8"/><title>${esc(title)}</title><link rel="stylesheet" type="text/css" href="styles.css"/></head><body${bodyClass ? ` class="${bodyClass}"` : ''}>${body}</body></html>`;

function epubCss(input: BookInput): string {
  const { book } = input;
  return `body { font-family: ${bookFont(input.story).stack}; line-height: ${book.lineHeight}; margin: 0 5%; }
h1, h2, .label, .title, .author, .scene { text-align: center; }
.title-page { padding-top: 25%; }
.title-page h1 { font-size: 2.2em; font-weight: normal; margin: 0 0 0.5em; }
.subtitle { font-style: italic; }
.author { letter-spacing: 0.1em; text-transform: uppercase; margin-top: 2em; }
.dedication { font-style: italic; text-align: center; padding-top: 20%; }
.rights { font-size: 0.8em; padding-top: 50%; }
.chapter-head { margin: 15% 0 2em; }
.label { font-size: 0.85em; letter-spacing: 0.2em; text-transform: uppercase; margin: 0 0 0.4em; }
h2 { font-size: 1.6em; font-weight: normal; margin: 0; }
h3 { font-size: 1.1em; text-align: center; margin: 1.2em 0 0.6em; }
p { margin: 0; ${book.paragraphs === 'indented' ? 'text-indent: 1.5em;' : 'margin-bottom: 0.7em;'} }
p.first, p[data-book] { text-indent: 0; }
${book.dropCaps ? 'p.opening::first-letter { float: left; font-size: 3.4em; line-height: 0.85; padding: 0.05em 0.08em 0 0; }' : ''}
${book.smallCaps ? 'p.opening::first-line { font-variant: small-caps; }' : ''}
p.scene { text-indent: 0; margin: 0.8em 0; letter-spacing: 0.3em; }
hr.scene-line { width: 30%; border: 0; border-top: 1px solid #888; margin: 1.1em auto; }
img { max-width: 100%; display: block; margin: 0.8em auto; }
p[data-book="letter"] { font-style: italic; margin: 0 1.2em 0.5em; }
p[data-book="message"] { font-family: sans-serif; font-size: 0.9em; margin: 0.5em 2em; padding: 0.3em 0.6em; border: 1px solid #999; border-radius: 0.6em; }
p[data-book="email"] { font-family: monospace; font-size: 0.85em; margin: 0 1em; white-space: pre-wrap; }
p[data-book="centred"] { text-align: center; }
p[data-book="verse"] { margin-left: 2em; white-space: pre-wrap; }
nav ol { list-style: none; padding: 0; }
nav li { margin: 0.4em 0; }
.cover { margin: 0; padding: 0; text-align: center; }
.cover img { max-height: 100%; margin: 0 auto; }`;
}

/**
 * The book as an EPUB 3 (with an EPUB 2 table of contents too, for older readers): the cover, a title page, the
 * dedication and rights, a contents page, then the chapters; pictures in the chapters become the book's own files.
 */
export async function bookEpub(input: BookInput, coverDataUrl: string): Promise<Blob> {
  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  const { story, chapters, book } = input;
  const lang = (document.documentElement.lang || navigator.language || 'en').split('-')[0] || 'en';
  const heads = W.chapterHeads(chapters);
  const id = `urn:uuid:${story.id.replace(/[^a-z0-9]/gi, '').padEnd(32, '0').slice(0, 32).replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5')}`;
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file('META-INF/container.xml', '<?xml version="1.0" encoding="utf-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  const manifest: string[] = [];
  const spine: string[] = [];
  const add = (href: string, mime: string, idref: string, props = '', inSpine = true) => {
    manifest.push(`<item id="${idref}" href="${href}" media-type="${mime}"${props ? ` properties="${props}"` : ''}/>`);
    if (inSpine) spine.push(`<itemref idref="${idref}"/>`);
  };
  zip.file('OEBPS/styles.css', epubCss(input));
  manifest.push('<item id="css" href="styles.css" media-type="text/css"/>');
  // The cover.
  const coverBytes = Uint8Array.from(atob(coverDataUrl.split(',')[1] ?? ''), (c) => c.charCodeAt(0));
  zip.file('OEBPS/images/cover.jpg', coverBytes);
  manifest.push('<item id="cover-image" href="images/cover.jpg" media-type="image/jpeg" properties="cover-image"/>');
  zip.file('OEBPS/cover.xhtml', page(story.name, '<div class="cover"><img src="images/cover.jpg" alt="The cover"/></div>', lang, 'cover'));
  add('cover.xhtml', 'application/xhtml+xml', 'cover');
  if (book.titlePage) {
    zip.file('OEBPS/title.xhtml', page(story.name, `<section class="title-page"><h1>${esc(story.name)}</h1>${book.subtitle ? `<p class="subtitle">${esc(book.subtitle)}</p>` : ''}${book.author ? `<p class="author">${esc(book.author)}</p>` : ''}</section>`, lang));
    add('title.xhtml', 'application/xhtml+xml', 'title');
  }
  if (book.dedication) {
    zip.file('OEBPS/dedication.xhtml', page('Dedication', `<p class="dedication">${esc(book.dedication)}</p>`, lang));
    add('dedication.xhtml', 'application/xhtml+xml', 'dedication');
  }
  if (book.rights) {
    zip.file('OEBPS/rights.xhtml', page('Copyright', `<p class="rights">${esc(book.rights)}</p>`, lang));
    add('rights.xhtml', 'application/xhtml+xml', 'rights');
  }
  const navItems = chapters.map((c, i) => `<li><a href="chapter-${String(i + 1).padStart(3, '0')}.xhtml">${esc(c.title && c.title !== heads.get(c.id) ? `${heads.get(c.id)}: ${c.title}` : (heads.get(c.id) ?? ''))}</a></li>`).join('');
  zip.file('OEBPS/nav.xhtml', page('Contents', `<nav epub:type="toc" id="toc"><h2>Contents</h2><ol>${navItems}</ol></nav>`, lang));
  add('nav.xhtml', 'application/xhtml+xml', 'nav', 'nav', book.contents);
  let picture = 0;
  chapters.forEach((c, i) => {
    let html = chapterForBook(draftFor(c, book).html, book);
    // Pictures kept in the chapter become files of the book.
    html = html.replace(/src="data:image\/(png|jpeg|jpg|webp|gif);base64,([^"]+)"/g, (_all, kind: string, data: string) => {
      picture += 1;
      const ext = kind === 'jpeg' ? 'jpg' : kind;
      const name = `images/picture-${picture}.${ext}`;
      zip.file(`OEBPS/${name}`, Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0)));
      manifest.push(`<item id="picture-${picture}" href="${name}" media-type="image/${kind === 'jpg' ? 'jpeg' : kind}"/>`);
      return `src="${name}"`;
    });
    const head = heads.get(c.id) ?? '';
    const name = `chapter-${String(i + 1).padStart(3, '0')}.xhtml`;
    zip.file(`OEBPS/${name}`, page(c.title, `<section epub:type="chapter"><header class="chapter-head"><p class="label">${esc(head)}</p>${c.title && c.title !== head ? `<h2>${esc(c.title)}</h2>` : ''}</header>${xhtml(html)}</section>`, lang));
    add(name, 'application/xhtml+xml', `chapter-${i + 1}`);
  });
  const ncx = `<?xml version="1.0" encoding="utf-8"?>\n<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${id}"/></head><docTitle><text>${esc(story.name)}</text></docTitle><navMap>${chapters.map((c, i) => `<navPoint id="np-${i + 1}" playOrder="${i + 1}"><navLabel><text>${esc(c.title || heads.get(c.id) || '')}</text></navLabel><content src="chapter-${String(i + 1).padStart(3, '0')}.xhtml"/></navPoint>`).join('')}</navMap></ncx>`;
  zip.file('OEBPS/toc.ncx', ncx);
  manifest.push('<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>');
  const modified = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const opf = `<?xml version="1.0" encoding="utf-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="${lang}"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="bookid">${id}</dc:identifier><dc:title>${esc(story.name)}</dc:title>${book.author ? `<dc:creator>${esc(book.author)}</dc:creator>` : ''}<dc:language>${lang}</dc:language>${story.blurb ? `<dc:description>${esc(story.blurb)}</dc:description>` : ''}<meta property="dcterms:modified">${modified}</meta><meta name="cover" content="cover-image"/></metadata><manifest>${manifest.join('')}</manifest><spine toc="ncx">${spine.join('')}</spine></package>`;
  zip.file('OEBPS/content.opf', opf);
  return zip.generateAsync({ type: 'blob', mimeType: 'application/epub+zip', compression: 'DEFLATE' });
}

// ---- Word ------------------------------------------------------------------------------------------------------------

/**
 * The book as a Word file for a typesetting app: the trim size and margins, a title page, then each chapter as its own
 * section (its title in the header, the page number in the footer), with named paragraph styles (Book Text, Book Text
 * First, Chapter Label, Chapter Title, Scene Break, Letter, Message, Email, Centred, Verse) so the styles map across.
 * A table of contents is a Word field filled in when the file is opened.
 */
export async function bookDocx(input: BookInput): Promise<Blob> {
  const docx = await import('docx');
  const { Document, Packer, Paragraph, TextRun, ImageRun, Header, Footer, AlignmentType, PageNumber, HeadingLevel, TableOfContents } = docx;
  const { story, chapters, book } = input;
  const t = W.TRIMS[book.trim];
  const k = MARGINS[book.margins];
  const twip = (inches: number) => Math.round(inches * 1440);
  const font = (W.BUILTIN_FONTS[story.font ?? 'book'] ? { book: 'Georgia', clean: 'Calibri', typewriter: 'Courier New' }[story.font ?? 'book'] : undefined) ?? 'Georgia';
  const size = book.fontSize * 2;
  const heads = W.chapterHeads(chapters);
  const pageProps = {
    page: {
      size: { width: twip(t.w), height: twip(t.h) },
      margin: { top: twip(0.7 * k), bottom: twip(0.8 * k), inside: twip(0.8 * k), outside: twip(0.6 * k), left: twip(0.8 * k), right: twip(0.6 * k), header: twip(0.35), footer: twip(0.35) },
    },
  };
  const line = Math.round(240 * book.lineHeight);
  const styles = {
    default: { document: { run: { font, size }, paragraph: { spacing: { line } } } },
    paragraphStyles: [
      { id: 'BookText', name: 'Book Text', basedOn: 'Normal', next: 'BookText', quickFormat: true, paragraph: { indent: book.paragraphs === 'indented' ? { firstLine: twip(0.25) } : undefined, spacing: { after: book.paragraphs === 'spaced' ? 160 : 0, line }, alignment: AlignmentType.JUSTIFIED } },
      { id: 'BookTextFirst', name: 'Book Text First', basedOn: 'BookText', next: 'BookText', quickFormat: true, paragraph: { indent: { firstLine: 0 } } },
      { id: 'ChapterLabel', name: 'Chapter Label', basedOn: 'Normal', next: 'ChapterTitle', run: { size: Math.round(size * 0.9), allCaps: true, characterSpacing: 40, color: '555555' }, paragraph: { alignment: AlignmentType.CENTER, spacing: { before: twip(1.2), after: 120 } } },
      { id: 'ChapterTitle', name: 'Chapter Title', basedOn: 'Heading1', next: 'BookTextFirst', run: { font, size: Math.round(size * 1.75), color: '111111', bold: false }, paragraph: { alignment: AlignmentType.CENTER, spacing: { after: twip(0.45) } } },
      { id: 'SubHeading', name: 'Part Heading', basedOn: 'Normal', next: 'BookTextFirst', run: { bold: true }, paragraph: { alignment: AlignmentType.CENTER, spacing: { before: 240, after: 120 }, keepNext: true } },
      { id: 'SceneBreak', name: 'Scene Break', basedOn: 'Normal', next: 'BookTextFirst', run: { characterSpacing: 60 }, paragraph: { alignment: AlignmentType.CENTER, spacing: { before: 200, after: 200 } } },
      { id: 'Letter', name: 'Letter', basedOn: 'Normal', run: { italics: true }, paragraph: { indent: { left: twip(0.3), right: twip(0.3) }, spacing: { after: 100 } } },
      { id: 'Message', name: 'Message', basedOn: 'Normal', run: { font: 'Calibri', size: Math.round(size * 0.88) }, paragraph: { indent: { left: twip(0.45), right: twip(0.45) }, spacing: { before: 80, after: 80 } } },
      { id: 'Email', name: 'Email', basedOn: 'Normal', run: { font: 'Courier New', size: Math.round(size * 0.85) }, paragraph: { indent: { left: twip(0.25) } } },
      { id: 'Centred', name: 'Centred', basedOn: 'Normal', paragraph: { alignment: AlignmentType.CENTER } },
      { id: 'Verse', name: 'Verse', basedOn: 'Normal', paragraph: { indent: { left: twip(0.5) } } },
      { id: 'TitleBook', name: 'Book Title', basedOn: 'Title', run: { font, size: Math.round(size * 2.6), color: '111111' }, paragraph: { alignment: AlignmentType.CENTER, spacing: { before: twip(2), after: 360 } } },
      { id: 'TitleAuthor', name: 'Book Author', basedOn: 'Normal', run: { allCaps: true, characterSpacing: 40, size: Math.round(size * 1.3) }, paragraph: { alignment: AlignmentType.CENTER, spacing: { before: 600 } } },
    ],
  };

  type Run = InstanceType<typeof TextRun> | InstanceType<typeof ImageRun>;
  const runsOf = (node: Node, marks: { bold?: boolean; italics?: boolean; underline?: boolean; strike?: boolean } = {}): Run[] => {
    const out: Run[] = [];
    for (const child of [...node.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE) {
        const text = (child.textContent ?? '').replace(/\s+/g, ' ');
        if (text) out.push(new TextRun({ text, ...(marks.bold ? { bold: true } : {}), ...(marks.italics ? { italics: true } : {}), ...(marks.underline ? { underline: {} } : {}), ...(marks.strike ? { strike: true } : {}) }));
        continue;
      }
      if (!(child instanceof Element)) continue;
      const tag = child.tagName;
      if (tag === 'BR') out.push(new TextRun({ text: '', break: 1 }));
      else if (tag === 'IMG') {
        const src = child.getAttribute('src') ?? '';
        const m = /^data:image\/(png|jpe?g|gif|bmp);base64,(.+)$/.exec(src);
        if (m) {
          const data = Uint8Array.from(atob(m[2]!), (c) => c.charCodeAt(0));
          const w = Math.min(400, Number(child.getAttribute('width')) || 400);
          out.push(new ImageRun({ type: m[1] === 'jpeg' || m[1] === 'jpg' ? 'jpg' : (m[1] as 'png' | 'gif' | 'bmp'), data, transformation: { width: w, height: Math.round(w * 0.66) } }));
        }
      } else {
        out.push(...runsOf(child, { bold: marks.bold || tag === 'STRONG' || tag === 'B', italics: marks.italics || tag === 'EM' || tag === 'I', underline: marks.underline || tag === 'U', strike: marks.strike || tag === 'S' || tag === 'DEL' }));
      }
    }
    return out;
  };
  const STYLE_OF: Record<string, string> = { letter: 'Letter', message: 'Message', email: 'Email', centred: 'Centred', verse: 'Verse' };

  const chapterParagraphs = (c: W.Chapter, i: number) => {
    const doc = new DOMParser().parseFromString(`<body>${chapterForBook(draftFor(c, book).html, book)}</body>`, 'text/html');
    const head = heads.get(c.id) ?? '';
    const out: InstanceType<typeof Paragraph>[] = [new Paragraph({ style: 'ChapterLabel', text: head, ...(i === 0 ? {} : {}) })];
    if (c.title && c.title !== head) out.push(new Paragraph({ style: 'ChapterTitle', heading: HeadingLevel.HEADING_1, children: [new TextRun(c.title)] }));
    for (const el of [...doc.body.children]) {
      if (el.tagName === 'P') {
        const style = el.classList.contains('scene') ? 'SceneBreak' : el.getAttribute('data-book') ? STYLE_OF[el.getAttribute('data-book')!] ?? 'BookText' : el.classList.contains('first') ? 'BookTextFirst' : 'BookText';
        out.push(new Paragraph({ style, children: runsOf(el) }));
      } else if (el.tagName === 'HR') out.push(new Paragraph({ style: 'SceneBreak', text: '—' }));
      else if (/^H[3-6]$/.test(el.tagName)) out.push(new Paragraph({ style: 'SubHeading', children: runsOf(el) }));
      else if (el.tagName === 'BLOCKQUOTE') for (const p of [...el.querySelectorAll('p')]) out.push(new Paragraph({ style: 'Letter', children: runsOf(p) }));
      else if (el.tagName === 'UL' || el.tagName === 'OL') for (const li of [...el.querySelectorAll('li')]) out.push(new Paragraph({ style: 'BookTextFirst', children: [new TextRun('• '), ...runsOf(li)] }));
      else out.push(new Paragraph({ style: 'BookText', children: runsOf(el) }));
    }
    return out;
  };

  const front: InstanceType<typeof Paragraph>[] = [];
  if (book.titlePage) {
    front.push(new Paragraph({ style: 'TitleBook', children: [new TextRun(story.name)] }));
    if (book.subtitle) front.push(new Paragraph({ style: 'Centred', children: [new TextRun({ text: book.subtitle, italics: true })] }));
    if (book.author) front.push(new Paragraph({ style: 'TitleAuthor', text: book.author }));
  }
  if (book.rights) front.push(new Paragraph({ pageBreakBefore: true, children: [new TextRun({ text: book.rights, size: Math.round(size * 0.8) })] }));
  if (book.dedication) front.push(new Paragraph({ pageBreakBefore: true, style: 'Centred', spacing: { before: twip(1.4) }, children: [new TextRun({ text: book.dedication, italics: true })] }));
  const sections = [
    ...(front.length || book.contents
      ? [
          {
            properties: pageProps,
            children: [
              ...front,
              ...(book.contents && chapters.length > 1 ? [new Paragraph({ pageBreakBefore: front.length > 0, style: 'Centred', children: [new TextRun({ text: 'CONTENTS', characterSpacing: 40 })] }), new TableOfContents('Contents', { hyperlink: true, headingStyleRange: '1-1' })] : []),
            ],
          },
        ]
      : []),
    ...chapters.map((c, i) => ({
      properties: { ...pageProps, titlePage: true },
      headers: book.runningHeads ? { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: (c.title || heads.get(c.id) || '').toUpperCase(), size: Math.round(size * 0.7), characterSpacing: 30, color: '555555' })] })] }), first: new Header({ children: [] }) } : undefined,
      footers: book.pageNumbers ? { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], size: Math.round(size * 0.8) })] })] }), first: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], size: Math.round(size * 0.8) })] })] }) } : undefined,
      children: chapterParagraphs(c, i),
    })),
  ];
  const document = new Document({ creator: book.author || 'LiferOS', title: story.name, ...(story.blurb ? { description: story.blurb } : {}), features: { updateFields: book.contents }, styles, sections });
  return Packer.toBlob(document);
}

export const saveBlob = (blob: Blob, name: string, ext: string) => downloadBlob(blob, `${fileName(name)}.${ext}`);
