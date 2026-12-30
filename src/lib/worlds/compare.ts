import { htmlToText } from './names';

/**
 * Two versions of a text side by side: a chapter's drafts, or a draft and one of its earlier versions.
 * Paragraphs are matched first (the longest run they share), then the words of each paragraph that changed, so a long
 * chapter is compared quickly. Each row is a paragraph on the left, the right, or both, with its words marked as
 * the same, taken out (left) or put in (right). Pure.
 */

export interface ComparePart {
  text: string;
  /** Taken out (on the left) or put in (on the right); unmarked is the same in both. */
  mark?: 'gone' | 'new';
}
export interface CompareRow {
  left: ComparePart[] | null;
  right: ComparePart[] | null;
  kind: 'same' | 'changed' | 'gone' | 'new';
}
export interface Comparison {
  rows: CompareRow[];
  /** Words taken out and put in, and paragraphs that stayed the same. */
  gone: number;
  added: number;
  same: number;
}

/** A text's paragraphs, as plain words. */
export const paragraphsOf = (html: string) =>
  htmlToText(html)
    .split(/\n+/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

/** The longest run two lists share, as pairs of indices (in order). Null when it would take too long. */
function lcs<T>(a: readonly T[], b: readonly T[], same: (x: T, y: T) => boolean, most = 4_000_000): [number, number][] | null {
  const n = a.length;
  const m = b.length;
  if (n * m > most) return null;
  const t = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) for (let j = m - 1; j >= 0; j -= 1) t[i]![j] = same(a[i]!, b[j]!) ? t[i + 1]![j + 1]! + 1 : Math.max(t[i + 1]![j]!, t[i]![j + 1]!);
  const out: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (same(a[i]!, b[j]!)) {
      out.push([i, j]);
      i += 1;
      j += 1;
    } else if (t[i + 1]![j]! >= t[i]![j + 1]!) i += 1;
    else j += 1;
  }
  return out;
}

const words = (p: string) => p.split(' ').filter(Boolean);
/** Runs of words in a row joined back into text, each run marked the same way. */
function joined(list: { word: string; mark?: 'gone' | 'new' }[]): ComparePart[] {
  const out: ComparePart[] = [];
  for (const w of list) {
    const last = out[out.length - 1];
    if (last && last.mark === w.mark) last.text += ` ${w.word}`;
    else out.push({ text: w.word, ...(w.mark ? { mark: w.mark } : {}) });
  }
  return out;
}

/** One paragraph against another, word by word. */
function compareParagraph(a: string, b: string): { left: ComparePart[]; right: ComparePart[]; gone: number; added: number } {
  const wa = words(a);
  const wb = words(b);
  const pairs = lcs(wa, wb, (x, y) => x === y, 600_000);
  if (!pairs) return { left: [{ text: a, mark: 'gone' }], right: [{ text: b, mark: 'new' }], gone: wa.length, added: wb.length };
  const keptA = new Set(pairs.map((p) => p[0]));
  const keptB = new Set(pairs.map((p) => p[1]));
  return {
    left: joined(wa.map((word, i) => ({ word, ...(keptA.has(i) ? {} : { mark: 'gone' as const }) }))),
    right: joined(wb.map((word, i) => ({ word, ...(keptB.has(i) ? {} : { mark: 'new' as const }) }))),
    gone: wa.length - keptA.size,
    added: wb.length - keptB.size,
  };
}

/** How alike two paragraphs are (shared words over the longer), to pair a changed one with what it became. */
function likeness(a: string, b: string): number {
  const wa = new Set(words(a.toLowerCase()));
  const wb = words(b.toLowerCase());
  if (!wa.size || !wb.length) return 0;
  let shared = 0;
  for (const w of wb) if (wa.has(w)) shared += 1;
  return shared / Math.max(wa.size, wb.length);
}

/** The left text against the right one. */
export function compareTexts(leftHtml: string, rightHtml: string): Comparison {
  const a = paragraphsOf(leftHtml);
  const b = paragraphsOf(rightHtml);
  const pairs = lcs(a, b, (x, y) => x === y) ?? [];
  const rows: CompareRow[] = [];
  let gone = 0;
  let added = 0;
  let same = 0;
  let i = 0;
  let j = 0;
  /** The paragraphs between two that stayed: those alike are shown as changed, the rest as taken out or put in. */
  const between = (ia: number, ja: number) => {
    const left = a.slice(i, ia);
    const right = b.slice(j, ja);
    let r = 0;
    for (const p of left) {
      const k = right.findIndex((q, x) => x >= r && likeness(p, q) >= 0.35);
      if (k >= 0) {
        for (const q of right.slice(r, k)) {
          rows.push({ left: null, right: [{ text: q, mark: 'new' }], kind: 'new' });
          added += words(q).length;
        }
        const c = compareParagraph(p, right[k]!);
        rows.push({ left: c.left, right: c.right, kind: 'changed' });
        gone += c.gone;
        added += c.added;
        r = k + 1;
      } else {
        rows.push({ left: [{ text: p, mark: 'gone' }], right: null, kind: 'gone' });
        gone += words(p).length;
      }
    }
    for (const q of right.slice(r)) {
      rows.push({ left: null, right: [{ text: q, mark: 'new' }], kind: 'new' });
      added += words(q).length;
    }
  };
  for (const [ia, ja] of [...pairs, [a.length, b.length] as [number, number]]) {
    between(ia, ja);
    if (ia < a.length && ja < b.length) {
      rows.push({ left: [{ text: a[ia]! }], right: [{ text: b[ja]! }], kind: 'same' });
      same += 1;
    }
    i = ia + 1;
    j = ja + 1;
  }
  return { rows, gone, added, same };
}
