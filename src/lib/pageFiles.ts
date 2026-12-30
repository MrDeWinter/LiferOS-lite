import DOMPurify from 'dompurify';
import type * as Docx from 'docx';
import type { CellStyle, DocComment, DocCommentReply, DocumentNote, PageSetup, SheetData } from '../types';
import { htmlToMarkdown, markdownToHtml, picturesIn, plainText } from './connector/markdown';
import { cellId, evaluateSheet, parseCellId } from './spreadsheet';
import { formatCell } from './sheetOps';
import { activeRegion } from './region';
import { parseCsv } from './csv';

/**
 * Pages to and from files: Word (.docx, which Google Docs also opens and saves), web pages, Markdown and plain text
 * for documents; Excel (.xlsx) and CSV for sheets. Everything happens in this browser: a page never leaves it to be
 * converted. The Word writer is docx (MIT) and the reader mammoth (BSD-2), both loaded only when used. Comments go to
 * Word as Word comments (with their replies written under them), and Word's and Google's comments come back as
 * LiferOS comments on the same words, replies and all.
 */

export const safeFileName = (title: string) => title.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Untitled';

// ---- Page setup ----------------------------------------------------------------------------------------------------

export const PAPER: Record<PageSetup['paper'], { label: string; w: number; h: number }> = {
  a4: { label: 'A4 (21 × 29.7 cm)', w: 21, h: 29.7 },
  letter: { label: 'Letter (8.5 × 11 in)', w: 21.59, h: 27.94 },
  legal: { label: 'Legal (8.5 × 14 in)', w: 21.59, h: 35.56 },
  a5: { label: 'A5 (14.8 × 21 cm)', w: 14.8, h: 21 },
};

/** A page's setup, or the usual one where the person lives (Letter in the US and Canada, A4 elsewhere). */
export function pageSetupOf(doc: Pick<DocumentNote, 'pageSetup'>): PageSetup {
  if (doc.pageSetup) return doc.pageSetup;
  const country = activeRegion().country?.toUpperCase();
  return { paper: country === 'US' || country === 'CA' ? 'letter' : 'a4', orientation: 'portrait', margin: 2.54 };
}

/** The @page rule printing and Save as PDF follow. */
export function printPageCss(setup: PageSetup): string {
  const p = PAPER[setup.paper];
  const [w, h] = setup.orientation === 'landscape' ? [p.h, p.w] : [p.w, p.h];
  return `@page { size: ${w}cm ${h}cm; margin: ${setup.margin}cm; }`;
}

// ---- Colours -------------------------------------------------------------------------------------------------------

let colourCanvas: CanvasRenderingContext2D | null = null;
/** Any CSS colour as RRGGBB (Word's and Excel's way), or null for none or see-through. */
export function hexOf(css: string | undefined | null): string | null {
  if (!css) return null;
  let value = css.trim();
  // LiferOS's own colour names (var(--accent-amber)…) read from the page as they are drawn now.
  const variable = value.match(/^var\((--[\w-]+)\)$/);
  if (variable && typeof document !== 'undefined') value = getComputedStyle(document.documentElement).getPropertyValue(variable[1]).trim() || value;
  if (/^#[0-9a-f]{6}$/i.test(value)) return value.slice(1).toUpperCase();
  if (/^#[0-9a-f]{3}$/i.test(value)) return value.slice(1).split('').map((c) => c + c).join('').toUpperCase();
  if (typeof document === 'undefined') return null;
  colourCanvas ??= document.createElement('canvas').getContext('2d');
  if (!colourCanvas) return null;
  colourCanvas.fillStyle = '#000000';
  colourCanvas.fillStyle = value;
  const got = String(colourCanvas.fillStyle);
  if (/^#[0-9a-f]{6}$/i.test(got)) return got.slice(1).toUpperCase();
  const rgba = got.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
  if (!rgba || (rgba[4] !== undefined && Number(rgba[4]) < 0.05)) return null;
  return [rgba[1], rgba[2], rgba[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('').toUpperCase();
}

// ---- Word out ------------------------------------------------------------------------------------------------------

interface RunStyle {
  bold?: boolean;
  italics?: boolean;
  underline?: boolean;
  strike?: boolean;
  superScript?: boolean;
  subScript?: boolean;
  color?: string;
  fill?: string;
  size?: number;
  font?: string;
  link?: string;
}

const CM = 567; // twips in a centimetre
const MAX_IMAGE_PX = 600;

async function imageFor(d: typeof Docx, src: string, alt: string): Promise<Docx.ImageRun | null> {
  try {
    const res = await fetch(src);
    if (!res.ok) return null;
    let blob = await res.blob();
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, MAX_IMAGE_PX / bitmap.width);
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    let type: 'png' | 'jpg' | 'gif' = blob.type === 'image/jpeg' ? 'jpg' : blob.type === 'image/gif' ? 'gif' : 'png';
    if (blob.type !== 'image/png' && blob.type !== 'image/jpeg' && blob.type !== 'image/gif') {
      // Word reads PNG, JPEG and GIF: anything else (WebP, the pictures LiferOS keeps) is drawn again as a PNG.
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
      blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('no png'))), 'image/png'));
      type = 'png';
    }
    bitmap.close();
    return new d.ImageRun({ type, data: await blob.arrayBuffer(), transformation: { width, height }, altText: { name: alt || 'Picture', description: alt || 'Picture', title: alt || 'Picture' } });
  } catch {
    return null;
  }
}

/** The page as a Word document: what Word, Google Docs, Pages and LibreOffice all open. */
export async function docxFromPage(doc: DocumentNote): Promise<Blob> {
  const d = await import('docx');
  const body = new DOMParser().parseFromString(`<body>${doc.content || ''}</body>`, 'text/html').body;

  // Comments: each open one is a Word comment over the same words, its replies written under it.
  const open = (doc.comments ?? []).filter((c) => !c.resolved);
  const number = new Map(open.map((c, i) => [c.id, i] as const));
  const lastSpan = new Map<string, Element>();
  body.querySelectorAll('[data-comment-id]').forEach((el) => {
    const id = el.getAttribute('data-comment-id') ?? '';
    if (number.has(id)) lastSpan.set(id, el);
  });
  const started = new Set<string>();
  let listInstance = 0;

  const runOf = (text: string, s: RunStyle): Docx.ParagraphChild => {
    const run = new d.TextRun({
      text,
      bold: s.bold,
      italics: s.italics,
      underline: s.underline || s.link ? {} : undefined,
      strike: s.strike,
      superScript: s.superScript,
      subScript: s.subScript,
      color: s.link ? '1155CC' : s.color,
      shading: s.fill ? { type: d.ShadingType.CLEAR, fill: s.fill, color: 'auto' } : undefined,
      size: s.size,
      font: s.font,
    });
    return s.link ? new d.ExternalHyperlink({ link: s.link, children: [run] }) : run;
  };

  const styleFrom = (el: HTMLElement, s: RunStyle): RunStyle => {
    const next = { ...s };
    switch (el.tagName) {
      case 'STRONG':
      case 'B':
        next.bold = true;
        break;
      case 'EM':
      case 'I':
        next.italics = true;
        break;
      case 'U':
        next.underline = true;
        break;
      case 'S':
      case 'STRIKE':
      case 'DEL':
        next.strike = true;
        break;
      case 'SUP':
        next.superScript = true;
        break;
      case 'SUB':
        next.subScript = true;
        break;
      case 'CODE':
        next.font = 'Consolas';
        break;
      case 'MARK':
        next.fill = hexOf(el.getAttribute('data-color') || el.style.backgroundColor) ?? 'FFF2A8';
        break;
      case 'A': {
        const href = el.getAttribute('href') ?? '';
        if (/^(https?:|mailto:)/i.test(href)) next.link = href;
        break;
      }
    }
    const st = el.style;
    if (st.fontWeight && (st.fontWeight === 'bold' || Number(st.fontWeight) >= 600)) next.bold = true;
    if (st.fontStyle === 'italic') next.italics = true;
    if (st.textDecoration.includes('underline')) next.underline = true;
    if (st.textDecoration.includes('line-through')) next.strike = true;
    const color = hexOf(st.color);
    if (color) next.color = color;
    const fill = hexOf(st.backgroundColor);
    if (fill) next.fill = fill;
    const size = st.fontSize.match(/^([\d.]+)(px|pt)$/);
    if (size) next.size = Math.round(Number(size[1]) * (size[2] === 'px' ? 0.75 : 1) * 2);
    const family = st.fontFamily.split(',')[0]?.replace(/["']/g, '').trim();
    if (family) next.font = family;
    return next;
  };

  const inline = async (node: Node, s: RunStyle, out: Docx.ParagraphChild[]) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = (node.textContent ?? '').replace(/[\r\n\t]+/g, ' ');
      if (text) out.push(runOf(text, s));
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    if (el.tagName === 'BR') {
      out.push(new d.TextRun({ break: 1 }));
      return;
    }
    if (el.tagName === 'IMG') {
      const img = await imageFor(d, el.getAttribute('src') ?? '', el.getAttribute('alt') ?? '');
      if (img) out.push(img);
      return;
    }
    const commentId = el.getAttribute('data-comment-id');
    const n = commentId ? number.get(commentId) : undefined;
    if (n !== undefined && commentId && !started.has(commentId)) {
      started.add(commentId);
      out.push(new d.CommentRangeStart(n));
    }
    const next = styleFrom(el, s);
    for (const child of Array.from(el.childNodes)) await inline(child, next, out);
    if (n !== undefined && commentId && lastSpan.get(commentId) === el) {
      out.push(new d.CommentRangeEnd(n));
      out.push(new d.TextRun({ children: [new d.CommentReference(n)] }));
    }
  };

  const ALIGN: Record<string, (typeof d.AlignmentType)[keyof typeof d.AlignmentType]> = {
    center: d.AlignmentType.CENTER,
    right: d.AlignmentType.RIGHT,
    justify: d.AlignmentType.JUSTIFIED,
  };

  const paragraphProps = (el: HTMLElement | null, extraIndent = 0): Partial<Docx.IParagraphOptions> => {
    const props: { alignment?: (typeof d.AlignmentType)[keyof typeof d.AlignmentType]; indent?: { left: number }; spacing?: { line: number } } = {};
    if (!el) return extraIndent ? { indent: { left: extraIndent } } : {};
    const align = ALIGN[el.style.textAlign];
    if (align) props.alignment = align;
    const steps = Number(el.getAttribute('data-indent')) || 0;
    if (steps || extraIndent) props.indent = { left: steps * 720 + extraIndent };
    const lh = Number(el.style.lineHeight);
    if (Number.isFinite(lh) && lh > 0) props.spacing = { line: Math.round(240 * lh) };
    return props;
  };

  const paragraph = async (el: HTMLElement, opts: Partial<Docx.IParagraphOptions> = {}, s: RunStyle = {}, prefix?: string) => {
    const children: Docx.ParagraphChild[] = [];
    if (prefix) children.push(runOf(prefix, s));
    for (const child of Array.from(el.childNodes)) await inline(child, s, children);
    return new d.Paragraph({ ...paragraphProps(el), ...opts, children });
  };

  const HEADINGS: Record<string, (typeof d.HeadingLevel)[keyof typeof d.HeadingLevel]> = {
    H1: d.HeadingLevel.HEADING_1,
    H2: d.HeadingLevel.HEADING_2,
    H3: d.HeadingLevel.HEADING_3,
    H4: d.HeadingLevel.HEADING_4,
    H5: d.HeadingLevel.HEADING_5,
    H6: d.HeadingLevel.HEADING_6,
  };

  const list = async (el: HTMLElement, level: number, out: Docx.FileChild[]) => {
    const ordered = el.tagName === 'OL';
    const tasks = el.getAttribute('data-type') === 'taskList';
    const instance = ++listInstance;
    for (const li of Array.from(el.children) as HTMLElement[]) {
      if (li.tagName !== 'LI') continue;
      let first = true;
      const prefix = tasks ? (li.getAttribute('data-checked') === 'true' ? '☑ ' : '☐ ') : undefined;
      // A to-do's text sits in a <div> beside its checkbox.
      const parts = tasks ? Array.from(li.querySelectorAll(':scope > div > *, :scope > p')) : Array.from(li.children);
      const loose = parts.length === 0 ? [li] : parts;
      for (const part of loose as HTMLElement[]) {
        if (part.tagName === 'UL' || part.tagName === 'OL') {
          await list(part, Math.min(8, level + 1), out);
          continue;
        }
        if (part.tagName === 'LABEL' || part.tagName === 'INPUT') continue;
        const numbering = first && !tasks ? { reference: ordered ? 'numbers' : 'bullets', level, ...(ordered ? { instance } : {}) } : undefined;
        out.push(await paragraph(part, numbering ? { numbering } : { indent: { left: 720 * (level + 1) } }, {}, first ? prefix : undefined));
        first = false;
      }
    }
  };

  const blocks = async (container: Element, out: Docx.FileChild[], ctx: { quote?: boolean; callout?: string } = {}) => {
    for (const node of Array.from(container.childNodes)) {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent?.trim();
        if (text) out.push(new d.Paragraph({ children: [runOf(text, {})] }));
        continue;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      const el = node as HTMLElement;
      const shade = ctx.callout ? { shading: { type: d.ShadingType.CLEAR, fill: 'FFF7E0', color: 'auto' }, border: { left: { style: d.BorderStyle.SINGLE, size: 18, color: 'F59E0B', space: 8 } } } : {};
      const quote = ctx.quote ? { indent: { left: 567 }, border: { left: { style: d.BorderStyle.SINGLE, size: 12, color: 'BBBBBB', space: 8 } } } : {};
      if (HEADINGS[el.tagName]) out.push(await paragraph(el, { heading: HEADINGS[el.tagName], ...shade, ...quote }));
      else if (el.tagName === 'P') out.push(await paragraph(el, { ...shade, ...quote }));
      else if (el.tagName === 'UL' || el.tagName === 'OL') await list(el, 0, out);
      else if (el.tagName === 'BLOCKQUOTE') await blocks(el, out, { ...ctx, quote: true });
      else if (el.getAttribute('data-type') === 'callout') {
        const icon = el.getAttribute('data-icon') ?? '';
        const content = el.querySelector('.doc-callout-content') ?? el;
        const inner: Docx.FileChild[] = [];
        await blocks(content, inner, { ...ctx, callout: icon || '💡' });
        if (icon) inner.unshift(new d.Paragraph({ children: [runOf(icon, {})], ...shade }));
        out.push(...inner);
      } else if (el.getAttribute('data-type') === 'page-break') out.push(new d.Paragraph({ children: [new d.PageBreak()] }));
      else if (el.tagName === 'HR') out.push(new d.Paragraph({ children: [], border: { bottom: { style: d.BorderStyle.SINGLE, size: 6, color: 'BBBBBB', space: 1 } } }));
      else if (el.tagName === 'PRE') {
        for (const line of (el.textContent ?? '').replace(/\n$/, '').split('\n')) {
          out.push(new d.Paragraph({ children: [runOf(line || ' ', { font: 'Consolas', size: 19 })], shading: { type: d.ShadingType.CLEAR, fill: 'F3F4F6', color: 'auto' }, spacing: { before: 0, after: 0 } }));
        }
      } else if (el.tagName === 'IMG') {
        const img = await imageFor(d, el.getAttribute('src') ?? '', el.getAttribute('alt') ?? '');
        if (img) out.push(new d.Paragraph({ children: [img], ...paragraphProps(el) }));
      } else if (el.tagName === 'TABLE') {
        const rows: Docx.TableRow[] = [];
        for (const tr of Array.from(el.querySelectorAll('tr'))) {
          const cells: Docx.TableCell[] = [];
          for (const cell of Array.from(tr.children) as HTMLElement[]) {
            const inner: Docx.FileChild[] = [];
            const hasBlocks = Array.from(cell.children).some((c) => /^(P|H\d|UL|OL|PRE|BLOCKQUOTE|DIV)$/.test(c.tagName));
            if (hasBlocks) await blocks(cell, inner);
            else inner.push(await paragraph(cell));
            const paragraphs = inner.filter((c): c is Docx.Paragraph => c instanceof d.Paragraph);
            cells.push(
              new d.TableCell({
                children: paragraphs.length ? paragraphs : [new d.Paragraph({ children: [] })],
                columnSpan: Number(cell.getAttribute('colspan')) || undefined,
                rowSpan: Number(cell.getAttribute('rowspan')) || undefined,
                shading: cell.tagName === 'TH' ? { type: d.ShadingType.CLEAR, fill: 'EEF0F4', color: 'auto' } : undefined,
              }),
            );
          }
          if (cells.length) rows.push(new d.TableRow({ children: cells, tableHeader: tr.parentElement?.tagName === 'THEAD' || Array.from(tr.children).every((c) => c.tagName === 'TH') }));
        }
        if (rows.length) out.push(new d.Table({ rows, width: { size: 100, type: d.WidthType.PERCENTAGE } }));
      } else if (el.children.length && Array.from(el.children).some((c) => /^(P|H\d|UL|OL|PRE|BLOCKQUOTE|TABLE|DIV|IMG|HR)$/.test(c.tagName))) await blocks(el, out, ctx);
      else if (el.textContent?.trim() || el.querySelector('img')) out.push(await paragraph(el, { ...shade, ...quote }));
    }
  };

  const children: Docx.FileChild[] = [];
  await blocks(body, children);
  if (!children.length) children.push(new d.Paragraph({ children: [] }));

  const setup = pageSetupOf(doc);
  const paper = PAPER[setup.paper];
  const margin = Math.round(setup.margin * CM);
  const bulletLevels = Array.from({ length: 9 }, (_, level) => ({
    level,
    format: d.LevelFormat.BULLET,
    text: ['•', '◦', '▪'][level % 3],
    alignment: d.AlignmentType.LEFT,
    style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
  }));
  const numberLevels = Array.from({ length: 9 }, (_, level) => ({
    level,
    format: [d.LevelFormat.DECIMAL, d.LevelFormat.LOWER_LETTER, d.LevelFormat.LOWER_ROMAN][level % 3],
    text: `%${level + 1}.`,
    alignment: d.AlignmentType.LEFT,
    style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
  }));

  const commentParagraphs = (c: DocComment) => [
    new d.Paragraph({ children: [new d.TextRun(c.text)] }),
    // Word's threaded replies can't be written by docx, so each reply is a line under the comment, marked so it comes back as a reply.
    ...(c.replies ?? []).map((r) => new d.Paragraph({ children: [new d.TextRun({ text: `${REPLY_MARK}${r.author}: `, bold: true }), new d.TextRun(r.text)] })),
  ];

  const file = new d.Document({
    title: doc.title || 'Untitled',
    creator: 'LiferOS',
    numbering: { config: [{ reference: 'bullets', levels: bulletLevels }, { reference: 'numbers', levels: numberLevels }] },
    comments: { children: open.filter((c) => lastSpan.has(c.id)).map((c) => ({ id: number.get(c.id)!, author: c.author, initials: initials(c.author), date: new Date(c.createdAt), children: commentParagraphs(c) })) },
    sections: [
      {
        properties: {
          page: {
            size: { width: Math.round(paper.w * CM), height: Math.round(paper.h * CM), orientation: setup.orientation === 'landscape' ? d.PageOrientation.LANDSCAPE : d.PageOrientation.PORTRAIT },
            margin: { top: margin, bottom: margin, left: margin, right: margin },
          },
        },
        children,
      },
    ],
  });
  return d.Packer.toBlob(file);
}

/** How a reply is written under its comment in a Word file LiferOS makes (and read back as a reply). */
const REPLY_MARK = '↳ ';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?';

// ---- Word and Google Docs in ---------------------------------------------------------------------------------------

export interface ImportedPage {
  title: string;
  html: string;
  comments: DocComment[];
  /** What didn't come across, in words. */
  notes: string[];
}

const PURIFY = {
  USE_PROFILES: { html: true },
  FORBID_TAGS: ['style', 'script', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'textarea', 'select', 'meta', 'link'],
  ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto):|data:image\/(?:png|jpe?g|gif|webp);base64,|#)/i,
};

/** Imported HTML made safe for a page: no scripts, frames or event handlers; pictures and links only from safe places. */
export function cleanImportedHtml(html: string): string {
  return String(DOMPurify.sanitize(html, PURIFY));
}

/** The words of an element tree as one string, with each text node's place in it. */
function textMap(root: Element) {
  const nodes: { node: Text; start: number }[] = [];
  let all = '';
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    nodes.push({ node: n, start: all.length });
    all += n.data;
  }
  return { nodes, all };
}

/**
 * Marks a comment's words (as the editor's comments are marked) wherever they are, across bold, links and other
 * formatting: each piece of text inside them gets the comment's highlight. Answers false when the words aren't there.
 */
export function anchorAcross(root: Element, words: string, commentId: string): boolean {
  const target = words.replace(/\s+/g, ' ').trim();
  if (!target) return false;
  const { nodes, all } = textMap(root);
  // Compare with spaces made single, keeping where each character came from.
  let flat = '';
  const from: number[] = [];
  for (let i = 0; i < all.length; i++) {
    const ch = /\s/.test(all[i]) ? ' ' : all[i];
    if (ch === ' ' && flat.endsWith(' ')) continue;
    flat += ch;
    from.push(i);
  }
  const at = flat.indexOf(target);
  if (at < 0) return false;
  const start = from[at];
  const end = from[at + target.length - 1] + 1;
  for (const { node, start: ns } of nodes) {
    const ne = ns + node.data.length;
    if (ne <= start || ns >= end) continue;
    const a = Math.max(0, start - ns);
    const b = Math.min(node.data.length, end - ns);
    let piece = node;
    if (a > 0) piece = piece.splitText(a);
    if (b - a < piece.data.length) piece.splitText(b - a);
    const span = root.ownerDocument.createElement('span');
    span.setAttribute('data-comment-id', commentId);
    span.className = 'doc-comment-anchor';
    piece.parentNode!.replaceChild(span, piece);
    span.appendChild(piece);
  }
  return true;
}

/** Word's comments (and Google Docs', which saves them as Word's), with replies under their first comment and the words each is about. */
async function commentsOfDocx(buf: ArrayBuffer): Promise<{ id: string; author: string; date?: string; text: string; words: string; parent?: string }[]> {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(buf);
  const commentsXml = await zip.file('word/comments.xml')?.async('string');
  if (!commentsXml) return [];
  const documentXml = (await zip.file('word/document.xml')?.async('string')) ?? '';
  const extendedXml = await zip.file('word/commentsExtended.xml')?.async('string');
  const parse = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml');
  const local = (el: Element, name: string) => Array.from(el.getElementsByTagName('*')).filter((e) => e.localName === name);
  const attr = (el: Element, name: string) => Array.from(el.attributes).find((a) => a.localName === name)?.value;

  const found = new Map<string, { id: string; author: string; date?: string; text: string; words: string; paraId?: string; parent?: string }>();
  for (const c of local(parse(commentsXml).documentElement, 'comment')) {
    const id = attr(c, 'id') ?? '';
    const paragraphs = local(c, 'p');
    const text = paragraphs.map((p) => local(p, 't').map((t) => t.textContent ?? '').join('')).filter(Boolean).join('\n');
    const lastPara = paragraphs[paragraphs.length - 1];
    found.set(id, { id, author: attr(c, 'author') || 'Someone', date: attr(c, 'date'), text, words: '', paraId: lastPara ? attr(lastPara, 'paraId') : undefined });
  }
  // The words between each comment's start and end, in the order the document has them.
  const openIds = new Set<string>();
  const add = (text: string) => {
    for (const id of openIds) {
      const c = found.get(id);
      if (c) c.words += text;
    }
  };
  const walk = (el: Element) => {
    for (const child of Array.from(el.children)) {
      const name = child.localName;
      if (name === 'commentRangeStart') openIds.add(attr(child, 'id') ?? '');
      else if (name === 'commentRangeEnd') openIds.delete(attr(child, 'id') ?? '');
      else if (name === 't') add(child.textContent ?? '');
      else {
        walk(child);
        // A comment over more than one paragraph: its words are read with a space between them.
        if (name === 'p') add(' ');
      }
    }
  };
  if (documentXml) walk(parse(documentXml).documentElement);
  // Replies: Word names each reply's parent by the parent's paragraph id.
  if (extendedXml) {
    const byPara = new Map([...found.values()].filter((c) => c.paraId).map((c) => [c.paraId!, c.id] as const));
    for (const ex of local(parse(extendedXml).documentElement, 'commentEx')) {
      const parentPara = attr(ex, 'paraIdParent');
      const mine = byPara.get(attr(ex, 'paraId') ?? '');
      const parent = parentPara ? byPara.get(parentPara) : undefined;
      if (mine && parent && mine !== parent) found.get(mine)!.parent = parent;
    }
  }
  return [...found.values()];
}

/** A Word document (or a Google Doc saved as one) as a page: its text, formatting, tables, pictures and comments. */
export async function pageFromDocx(buf: ArrayBuffer, title: string, shrink: (file: File) => Promise<string>): Promise<ImportedPage> {
  const mammoth = await import('mammoth');
  const notes: string[] = [];
  const result = await mammoth.convertToHtml(
    { arrayBuffer: buf },
    {
      styleMap: ['u => u', 'strike => s', "p[style-name='Title'] => h1:fresh", "p[style-name='Subtitle'] => h2:fresh"],
      convertImage: mammoth.images.imgElement(async (image: { contentType: string; read: (encoding: 'base64') => Promise<string> }) => {
        const base64 = await image.read('base64');
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        try {
          return { src: await shrink(new File([bytes], 'picture', { type: image.contentType })) };
        } catch {
          return { src: `data:${image.contentType};base64,${base64}` };
        }
      }),
    },
  );
  const page = new DOMParser().parseFromString(`<body>${cleanImportedHtml(result.value)}</body>`, 'text/html').body;
  // Mammoth keeps empty paragraphs Word uses for spacing; a page doesn't need them.
  page.querySelectorAll('p').forEach((p) => {
    if (!p.textContent?.trim() && !p.querySelector('img')) p.remove();
  });
  const comments: DocComment[] = [];
  try {
    const word = await commentsOfDocx(buf);
    const now = Date.now();
    const ids = new Map(word.map((c, i) => [c.id, `cm-${now}-${i}`] as const));
    for (const c of word.filter((w) => !w.parent)) {
      const id = ids.get(c.id)!;
      const words = c.words.replace(/\s+/g, ' ').trim();
      const placed = anchorAcross(page, words, id);
      if (!placed && words) notes.push(`A comment by ${c.author} is about words that couldn’t be found as written; it’s in the list of all comments.`);
      const when = (date?: string) => (date && !Number.isNaN(Date.parse(date)) ? new Date(date).toISOString() : new Date().toISOString());
      // Word's own replies (Google Docs saves them the same way), and the lines LiferOS writes for its replies.
      const lines = (c.text || '').split('\n');
      const own = lines.filter((l) => l.startsWith(REPLY_MARK));
      const body = lines.filter((l) => !l.startsWith(REPLY_MARK)).join('\n').trim();
      const replies: DocCommentReply[] = [
        ...own.map((l, j) => {
          const m = l.slice(REPLY_MARK.length).match(/^(.{1,120}?):\s(.*)$/s);
          return { id: `cr-${now}-${c.id}-${j}`, text: (m ? m[2] : l.slice(REPLY_MARK.length)).trim(), author: m ? m[1] : c.author, createdAt: when(c.date) };
        }),
        ...word.filter((r) => r.parent === c.id).map((r) => ({ id: `cr-${now}-${r.id}`, text: r.text, author: r.author, createdAt: when(r.date) })),
      ];
      comments.push({
        id,
        text: body || '(no words)',
        author: c.author,
        createdAt: when(c.date),
        anchorText: words.slice(0, 500),
        ...(replies.length ? { replies } : {}),
      });
    }
  } catch {
    notes.push('The comments in the file couldn’t be read; the text came across.');
  }
  const warnings = result.messages.filter((m: { type: string }) => m.type === 'warning');
  if (warnings.length) notes.push('Some of Word’s own formatting (like text colours, page headers and footers) doesn’t come across.');
  return { title, html: page.innerHTML, comments, notes };
}

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Google Docs' “Web page” download writes formatting as class rules; they're made the page's own styles before cleaning. */
function inlineClassStyles(doc: Document) {
  const rules = new Map<string, string>();
  doc.querySelectorAll('style').forEach((style) => {
    for (const m of (style.textContent ?? '').matchAll(/\.([\w-]+)\s*\{([^}]*)\}/g)) rules.set(m[1], (rules.get(m[1]) ?? '') + m[2] + ';');
  });
  if (!rules.size) return;
  const KEEP = /^(font-weight|font-style|text-decoration|color|background-color|text-align|font-size|vertical-align)$/;
  doc.body.querySelectorAll('[class]').forEach((el) => {
    const styles: string[] = [];
    el.classList.forEach((c) => {
      for (const part of (rules.get(c) ?? '').split(';')) {
        const [k, v] = part.split(':').map((s) => s?.trim());
        if (k && v && KEEP.test(k)) styles.push(`${k}: ${v}`);
      }
    });
    if (styles.length) (el as HTMLElement).setAttribute('style', `${styles.join('; ')}; ${(el as HTMLElement).getAttribute('style') ?? ''}`);
    // Google writes superscript as vertical-align.
    if (styles.some((s) => s.startsWith('vertical-align: super'))) el.outerHTML = `<sup>${el.innerHTML}</sup>`;
    else if (styles.some((s) => s.startsWith('vertical-align: sub'))) el.outerHTML = `<sub>${el.innerHTML}</sub>`;
  });
  // Google wraps every link in its own redirect.
  doc.body.querySelectorAll('a[href^="https://www.google.com/url"]').forEach((a) => {
    try {
      const real = new URL(a.getAttribute('href')!).searchParams.get('q');
      if (real) a.setAttribute('href', real);
    } catch {
      // left as it is
    }
  });
}

/** Any file a document page can be made from: Word, a web page, Markdown or plain text. */
export async function importDocumentFile(file: File, shrink: (file: File) => Promise<string>): Promise<ImportedPage> {
  const title = file.name.replace(/\.[^.]+$/, '') || 'Untitled';
  const name = file.name.toLowerCase();
  if (name.endsWith('.docx') || file.type.includes('wordprocessingml')) return pageFromDocx(await file.arrayBuffer(), title, shrink);
  if (name.endsWith('.doc')) throw new Error('Older Word files (.doc) can’t be read here. Open it in Word or Google Docs and save it as .docx, then import that.');
  if (name.endsWith('.odt')) throw new Error('OpenDocument files (.odt) can’t be read here. Save it as .docx, then import that.');
  if (name.endsWith('.pdf')) throw new Error('A PDF can’t become an editable page here. Open it in Word or Google Docs first and save it as .docx.');
  const text = await file.text();
  if (name.endsWith('.html') || name.endsWith('.htm') || file.type === 'text/html') {
    const parsed = new DOMParser().parseFromString(text, 'text/html');
    inlineClassStyles(parsed);
    return { title: parsed.title?.trim() || title, html: cleanImportedHtml(parsed.body.innerHTML), comments: [], notes: [] };
  }
  if (name.endsWith('.md') || name.endsWith('.markdown')) return { title, html: markdownToHtml(text), comments: [], notes: [] };
  const paragraphs = text.replace(/\r\n?/g, '\n').split(/\n{2,}/).map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`);
  return { title, html: paragraphs.join(''), comments: [], notes: [] };
}

// ---- Documents out as other files ----------------------------------------------------------------------------------

/** The page as a web page of its own, readable anywhere (and in Word and Google Docs). */
export function pageAsHtmlFile(doc: DocumentNote): string {
  const setup = pageSetupOf(doc);
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>${escapeHtml(doc.title || 'Untitled')}</title>
<style>${printPageCss(setup)}
body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;line-height:1.55;max-width:46rem;margin:2rem auto;padding:0 1rem;color:#1d1d1f}
table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:4px 8px;vertical-align:top}th{background:#f2f3f5}
blockquote{border-left:3px solid #ccc;margin-left:0;padding-left:1rem;color:#555}
pre{background:#f3f4f6;padding:.75rem;border-radius:6px;overflow:auto}code{font-family:Consolas,monospace}
.doc-callout{display:flex;gap:.6rem;background:#fff7e0;border-left:4px solid #f59e0b;padding:.6rem .8rem;border-radius:4px}
.doc-comment-anchor{background:#fff2a8}img{max-width:100%}
.doc-page-break{page-break-after:always;break-after:page;border-top:1px dashed #bbb;margin:1.5rem 0}
</style></head><body>
${doc.content || ''}
</body></html>`;
}

/** The page as Markdown, pictures included (as data addresses, so the file stands alone). */
export function pageAsMarkdown(doc: DocumentNote): string {
  const pictures = picturesIn(doc.content || '');
  let md = htmlToMarkdown(doc.content || '');
  for (const [name, src] of pictures) md = md.split(`(${name})`).join(`(${src})`);
  return md.endsWith('\n') ? md : `${md}\n`;
}

export const pageAsText = (doc: DocumentNote) => plainText(doc.content || '');

// ---- Sheets --------------------------------------------------------------------------------------------------------

const SHEET_ROW_LIMIT = 5000;
const SHEET_COL_LIMIT = 200;

/** Rows of values (from a CSV or an Excel file) as a sheet, with room to spare. */
export function sheetFromRows(rows: unknown[][]): SheetData {
  const cells: Record<string, string> = {};
  const kept = rows.slice(0, SHEET_ROW_LIMIT);
  let cols = 0;
  kept.forEach((row, r) =>
    row.slice(0, SHEET_COL_LIMIT).forEach((value, c) => {
      if (value === null || value === undefined || value === '') return;
      let text: string;
      if (value instanceof Date) text = value.toISOString().slice(0, 10);
      else if (typeof value === 'boolean') text = value ? 'TRUE' : 'FALSE';
      else text = String(value);
      cells[cellId(r, c)] = text;
      cols = Math.max(cols, c + 1);
    }),
  );
  return { rows: Math.max(12, kept.length + 1), cols: Math.max(8, cols + 1), cells, freezeRows: 0 };
}

/** A CSV, tab-separated or Excel file as a sheet (Excel's first sheet; its values, not its formulas). */
export async function sheetFromFile(file: File): Promise<{ title: string; data: SheetData; notes: string[] }> {
  const title = file.name.replace(/\.[^.]+$/, '') || 'Untitled';
  const name = file.name.toLowerCase();
  const notes: string[] = [];
  let rows: unknown[][];
  if (/\.(xlsx|xlsm)$/.test(name) || file.type.includes('spreadsheetml')) {
    const { readSheet } = await import('read-excel-file/browser');
    rows = (await readSheet(file)) as unknown[][];
    notes.push('Excel’s first sheet came in with what its cells show; its formulas and formatting stay in the file.');
  } else if (name.endsWith('.xls')) {
    throw new Error('Older Excel files (.xls) can’t be read here. Save it as .xlsx or CSV, then import that.');
  } else if (name.endsWith('.ods')) {
    throw new Error('OpenDocument sheets (.ods) can’t be read here. Save it as .xlsx or CSV, then import that.');
  } else {
    const text = await file.text();
    rows = name.endsWith('.tsv') || (!text.includes(',') && text.includes('\t')) ? text.replace(/\r\n?/g, '\n').split('\n').map((l) => l.split('\t')) : parseCsv(text);
  }
  if (rows.length > SHEET_ROW_LIMIT) notes.push(`Only its first ${SHEET_ROW_LIMIT.toLocaleString()} rows came in.`);
  return { title, data: sheetFromRows(rows), notes };
}

/** The sheet as CSV (what its cells show, as other apps expect). */
export function sheetAsCsv(data: SheetData, separator = ','): string {
  const computed = evaluateSheet(data.cells);
  const { rows, cols } = usedSize(data);
  const lines: string[] = [];
  for (let r = 0; r < rows; r++) {
    const row: string[] = [];
    for (let c = 0; c < cols; c++) {
      const v = formatCell(computed[cellId(r, c)], data.styles?.[cellId(r, c)]);
      row.push(/[",\n\t;]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    }
    lines.push(row.join(separator));
  }
  return lines.join('\r\n');
}

/** How far the sheet's cells reach (empty rows and columns at the end aren't written out). */
export function usedSize(data: SheetData) {
  let rows = 0;
  let cols = 0;
  for (const id of Object.keys(data.cells)) {
    const at = parseCellId(id);
    if (!at) continue;
    rows = Math.max(rows, at.row + 1);
    cols = Math.max(cols, at.col + 1);
  }
  return { rows, cols };
}

const excelFormat = (style?: CellStyle): string | undefined => {
  if (!style?.format) return undefined;
  const dec = style.decimals ?? 2;
  const zeros = dec > 0 ? `.${'0'.repeat(dec)}` : '';
  if (style.format === 'number') return `#,##0${style.decimals === undefined ? '.##' : zeros}`;
  if (style.format === 'percent') return `0${style.decimals === undefined ? '' : zeros}%`;
  if (style.format === 'currency') return `#,##0${zeros} "${style.currency || activeRegion().currency || 'EUR'}"`;
  if (style.format === 'date') return 'yyyy-mm-dd';
  return undefined;
};

/** The sheet as an Excel file: values as numbers, formulas as formulas, and its formatting, widths and frozen rows. */
export async function sheetAsXlsx(data: SheetData, title: string): Promise<Blob> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const computed = evaluateSheet(data.cells);
  const { rows, cols } = usedSize(data);
  const grid: unknown[][] = [];
  for (let r = 0; r < Math.max(1, rows); r++) {
    const row: unknown[] = [];
    for (let c = 0; c < Math.max(1, cols); c++) {
      const id = cellId(r, c);
      const raw = data.cells[id];
      const style = data.styles?.[id];
      if (raw === undefined && !style) {
        row.push(null);
        continue;
      }
      const look = {
        fontWeight: style?.bold ? ('bold' as const) : undefined,
        fontStyle: style?.italic ? ('italic' as const) : undefined,
        textDecoration: style?.underline || style?.strike ? { ...(style.underline ? { underline: true as const } : {}), ...(style.strike ? { strikethrough: true } : {}) } : undefined,
        textColor: style?.color ? `#${hexOf(style.color) ?? '000000'}` : undefined,
        backgroundColor: style?.fill && hexOf(style.fill) ? `#${hexOf(style.fill)}` : undefined,
        align: style?.align,
        wrap: style?.wrap || undefined,
        format: excelFormat(style),
      };
      if (raw === undefined) row.push({ value: null, ...look });
      else if (raw.startsWith('=')) row.push({ value: raw, type: 'Formula', ...look });
      else if (raw.trim() !== '' && Number.isFinite(Number(raw)) && !/^0\d/.test(raw.trim())) row.push({ value: Number(raw), type: Number, ...look });
      else row.push({ value: computed[id]?.display ?? raw, type: String, ...look });
    }
    grid.push(row);
  }
  const columns = Array.from({ length: Math.max(1, cols) }, (_, c) => ({ width: Math.round((data.colWidths?.[c] ?? 108) / 7) }));
  return writeXlsxFile(grid as never, { columns, sheet: safeFileName(title).slice(0, 31), stickyRowsCount: data.freezeRows || undefined, stickyColumnsCount: data.freezeCols || undefined } as never).toBlob();
}
