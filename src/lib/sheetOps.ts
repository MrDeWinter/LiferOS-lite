import type { CellStyle, SheetData } from '../types';
import { cellId, colToLetter, evaluateSheet, parseCellId, remapFormulaRefs, type EvaluatedCell } from './spreadsheet';
import { activeRegion, dateLocale } from './region';

/**
 * What the Sheets page's menus do, as plain changes of its data: rows and columns put in and taken out (with every
 * formula still pointing at the cell it meant, as Excel and Google Sheets keep them), ranges formatted, sorted,
 * cleared, copied and pasted (as tab-separated text, which Excel, Google Sheets and Numbers all read), and numbers
 * shown the way the person's region writes them. Nothing here touches the screen; SheetGrid and the menus call it.
 */

export interface CellRange {
  r0: number;
  c0: number;
  r1: number;
  c1: number;
}

export const STANDARD_COL_WIDTH = 108;
export const MIN_COL_WIDTH = 36;
export const MAX_COL_WIDTH = 640;

export function rangeOf(a: string, b: string = a): CellRange {
  const p = parseCellId(a) ?? { row: 0, col: 0 };
  const q = parseCellId(b) ?? p;
  return { r0: Math.min(p.row, q.row), c0: Math.min(p.col, q.col), r1: Math.max(p.row, q.row), c1: Math.max(p.col, q.col) };
}

export const rangeLabel = (r: CellRange) => (r.r0 === r.r1 && r.c0 === r.c1 ? cellId(r.r0, r.c0) : `${cellId(r.r0, r.c0)}:${cellId(r.r1, r.c1)}`);
export const inRange = (r: CellRange, row: number, col: number) => row >= r.r0 && row <= r.r1 && col >= r.c0 && col <= r.c1;
export const rangeSize = (r: CellRange) => ({ rows: r.r1 - r.r0 + 1, cols: r.c1 - r.c0 + 1 });

export function idsIn(r: CellRange): string[] {
  const ids: string[] = [];
  for (let row = r.r0; row <= r.r1; row++) for (let col = r.c0; col <= r.c1; col++) ids.push(cellId(row, col));
  return ids;
}

/** Every cell, style and width moved through `move` (null = the cell goes), with formulas rewritten to match. */
function remap(data: SheetData, move: (row: number, col: number) => { row: number; col: number } | null, size: { rows: number; cols: number }): SheetData {
  const cells: Record<string, string> = {};
  for (const [id, raw] of Object.entries(data.cells)) {
    const at = parseCellId(id);
    if (!at) continue;
    const to = move(at.row, at.col);
    if (!to) continue;
    cells[cellId(to.row, to.col)] = remapFormulaRefs(raw, move);
  }
  const styles: Record<string, CellStyle> = {};
  for (const [id, style] of Object.entries(data.styles ?? {})) {
    const at = parseCellId(id);
    const to = at && move(at.row, at.col);
    if (to) styles[cellId(to.row, to.col)] = style;
  }
  let colWidths: Record<number, number> | undefined;
  if (data.colWidths) {
    colWidths = {};
    for (const [col, width] of Object.entries(data.colWidths)) {
      const to = move(0, Number(col));
      if (to) colWidths[to.col] = width;
    }
  }
  return { ...data, ...size, cells, styles, ...(colWidths ? { colWidths } : {}) };
}

export function insertRows(data: SheetData, at: number, count = 1): SheetData {
  return remap(data, (row, col) => ({ row: row >= at ? row + count : row, col }), { rows: data.rows + count, cols: data.cols });
}

export function insertCols(data: SheetData, at: number, count = 1): SheetData {
  return remap(data, (row, col) => ({ row, col: col >= at ? col + count : col }), { rows: data.rows, cols: data.cols + count });
}

export function deleteRows(data: SheetData, from: number, count = 1): SheetData {
  const n = Math.min(count, data.rows - 1);
  if (n <= 0) return data;
  return remap(data, (row, col) => (row >= from && row < from + n ? null : { row: row >= from + n ? row - n : row, col }), { rows: data.rows - n, cols: data.cols });
}

export function deleteCols(data: SheetData, from: number, count = 1): SheetData {
  const n = Math.min(count, data.cols - 1);
  if (n <= 0) return data;
  return remap(data, (row, col) => (col >= from && col < from + n ? null : { row, col: col >= from + n ? col - n : col }), { rows: data.rows, cols: data.cols - n });
}

const isEmptyStyle = (s: CellStyle) => Object.values(s).every((v) => v === undefined || v === false || v === '');

/** The same formatting for every cell in the range (undefined in the patch takes that part off). */
export function styleRange(data: SheetData, r: CellRange, patch: Partial<CellStyle> | ((now: CellStyle) => Partial<CellStyle>)): SheetData {
  const styles = { ...(data.styles ?? {}) };
  for (const id of idsIn(r)) {
    const now = styles[id] ?? {};
    const next: CellStyle = { ...now, ...(typeof patch === 'function' ? patch(now) : patch) };
    for (const key of Object.keys(next) as (keyof CellStyle)[]) if (next[key] === undefined) delete next[key];
    if (isEmptyStyle(next)) delete styles[id];
    else styles[id] = next;
  }
  return { ...data, styles };
}

/** Whether every cell in the range has the style on (for the menus' tick marks and the toolbar). */
export function allHave(data: SheetData, r: CellRange, key: 'bold' | 'italic' | 'underline' | 'strike' | 'wrap'): boolean {
  return idsIn(r).every((id) => data.styles?.[id]?.[key]);
}

export function clearRange(data: SheetData, r: CellRange, what: 'values' | 'formats' | 'all'): SheetData {
  const cells = { ...data.cells };
  const styles = { ...(data.styles ?? {}) };
  for (const id of idsIn(r)) {
    if (what !== 'formats') delete cells[id];
    if (what !== 'values') delete styles[id];
  }
  return { ...data, cells, styles };
}

/** What a cell holds, to compare when sorting: numbers as numbers, words without case, empty cells last. */
function sortKey(display: string | undefined): { empty: boolean; num?: number; text: string } {
  const text = (display ?? '').trim();
  if (!text) return { empty: true, text };
  const num = Number(text.replace(/,/g, ''));
  return Number.isFinite(num) ? { empty: false, num, text } : { empty: false, text: text.toLocaleLowerCase(dateLocale()) };
}

/**
 * Sorts the range's rows by one of its columns (the rows move whole within the range, with their formatting).
 * `header` keeps the range's first row where it is.
 */
export function sortRange(data: SheetData, r: CellRange, byCol: number, dir: 'asc' | 'desc', header = false): SheetData {
  const computed = evaluateSheet(data.cells);
  const first = header ? r.r0 + 1 : r.r0;
  if (first >= r.r1) return data;
  const rows: { cells: (string | undefined)[]; styles: (CellStyle | undefined)[]; key: ReturnType<typeof sortKey>; at: number }[] = [];
  for (let row = first; row <= r.r1; row++) {
    const cells: (string | undefined)[] = [];
    const styles: (CellStyle | undefined)[] = [];
    for (let col = r.c0; col <= r.c1; col++) {
      cells.push(data.cells[cellId(row, col)]);
      styles.push(data.styles?.[cellId(row, col)]);
    }
    rows.push({ cells, styles, key: sortKey(computed[cellId(row, byCol)]?.display), at: row });
  }
  const sign = dir === 'asc' ? 1 : -1;
  rows.sort((a, b) => {
    if (a.key.empty !== b.key.empty) return a.key.empty ? 1 : -1;
    if (a.key.num !== undefined && b.key.num !== undefined) return (a.key.num - b.key.num) * sign || a.at - b.at;
    if (a.key.num !== undefined) return -1 * sign;
    if (b.key.num !== undefined) return 1 * sign;
    return a.key.text.localeCompare(b.key.text, dateLocale()) * sign || a.at - b.at;
  });
  const cells = { ...data.cells };
  const styles = { ...(data.styles ?? {}) };
  rows.forEach((source, i) => {
    const row = first + i;
    source.cells.forEach((raw, j) => {
      const id = cellId(row, r.c0 + j);
      if (raw === undefined) delete cells[id];
      else cells[id] = raw;
      const style = source.styles[j];
      if (style) styles[id] = style;
      else delete styles[id];
    });
  });
  return { ...data, cells, styles };
}

/** Data → Trim whitespace: spaces at the ends of words in the range (formulas are left alone). */
export function trimRange(data: SheetData, r: CellRange): { data: SheetData; changed: number } {
  const cells = { ...data.cells };
  let changed = 0;
  for (const id of idsIn(r)) {
    const raw = cells[id];
    if (raw === undefined || raw.startsWith('=')) continue;
    const trimmed = raw.replace(/\s+/g, ' ').trim();
    if (trimmed === raw) continue;
    changed++;
    if (trimmed) cells[id] = trimmed;
    else delete cells[id];
  }
  return { data: { ...data, cells }, changed };
}

/** Data → Remove duplicate rows: a row of the range just like one above it goes, and the rows below move up. */
export function removeDuplicateRows(data: SheetData, r: CellRange): { data: SheetData; removed: number } {
  const seen = new Set<string>();
  const kept: { cells: (string | undefined)[]; styles: (CellStyle | undefined)[] }[] = [];
  let removed = 0;
  for (let row = r.r0; row <= r.r1; row++) {
    const cells: (string | undefined)[] = [];
    const styles: (CellStyle | undefined)[] = [];
    for (let col = r.c0; col <= r.c1; col++) {
      cells.push(data.cells[cellId(row, col)]);
      styles.push(data.styles?.[cellId(row, col)]);
    }
    const key = JSON.stringify(cells.map((c) => (c ?? '').trim().toLocaleLowerCase()));
    const blank = cells.every((c) => !c?.trim());
    if (!blank && seen.has(key)) {
      removed++;
      continue;
    }
    seen.add(key);
    kept.push({ cells, styles });
  }
  if (!removed) return { data, removed };
  const cleared = clearRange(data, r, 'all');
  const cells = { ...cleared.cells };
  const styles = { ...(cleared.styles ?? {}) };
  kept.forEach((source, i) =>
    source.cells.forEach((raw, j) => {
      const id = cellId(r.r0 + i, r.c0 + j);
      if (raw !== undefined) cells[id] = raw;
      const style = source.styles[j];
      if (style) styles[id] = style;
    }),
  );
  return { data: { ...data, cells, styles }, removed };
}

// ---- Copy and paste ----------------------------------------------------------------------------------------------

/** What this window copied last, so pasting it back keeps the formulas (other apps get what the cells show). */
let lastCopy: { text: string; raw: string[][] } | null = null;

const tsvCell = (v: string) => (/[\t\n"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** The range as tab-separated text, as Excel and Google Sheets copy it. */
export function copyRange(data: SheetData, r: CellRange): string {
  const computed = evaluateSheet(data.cells);
  const shown: string[][] = [];
  const raw: string[][] = [];
  for (let row = r.r0; row <= r.r1; row++) {
    const s: string[] = [];
    const w: string[] = [];
    for (let col = r.c0; col <= r.c1; col++) {
      const id = cellId(row, col);
      s.push(formatCell(computed[id], data.styles?.[id]));
      w.push(data.cells[id] ?? '');
    }
    shown.push(s);
    raw.push(w);
  }
  const text = shown.map((row) => row.map(tsvCell).join('\t')).join('\n');
  lastCopy = { text, raw };
  return text;
}

/** Tab-separated (or one-column) text read back into rows, quotes and all. */
export function parseTsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === '\t') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  row.push(cell);
  rows.push(row);
  return rows;
}

/**
 * Pasted text into the sheet from a cell on (the sheet grows to fit, up to 5,000 rows and 200 columns). Pasting
 * what was copied here brings back the formulas, moved as far as the paste is from where they were copied.
 */
export function pasteAt(data: SheetData, at: { row: number; col: number }, text: string, from?: CellRange, valuesOnly = false): { data: SheetData; range: CellRange } {
  let grid = parseTsv(text);
  if (!valuesOnly && lastCopy && lastCopy.text === text) {
    const dr = from ? at.row - from.r0 : 0;
    const dc = from ? at.col - from.c0 : 0;
    grid = lastCopy.raw.map((row) => row.map((raw) => remapFormulaRefs(raw, (r, c) => ({ row: Math.max(0, r + dr), col: Math.max(0, c + dc) }))));
  }
  const rowsNeeded = Math.min(5000, at.row + grid.length);
  const colsNeeded = Math.min(200, at.col + Math.max(...grid.map((r) => r.length)));
  const cells = { ...data.cells };
  grid.forEach((row, i) =>
    row.forEach((value, j) => {
      const r = at.row + i;
      const c = at.col + j;
      if (r >= rowsNeeded || c >= colsNeeded) return;
      const id = cellId(r, c);
      if (value === '') delete cells[id];
      else cells[id] = value;
    }),
  );
  return {
    data: { ...data, cells, rows: Math.max(data.rows, rowsNeeded), cols: Math.max(data.cols, colsNeeded) },
    range: { r0: at.row, c0: at.col, r1: Math.min(rowsNeeded, at.row + grid.length) - 1, c1: Math.min(colsNeeded - 1, at.col + Math.max(...grid.map((r) => r.length)) - 1) },
  };
}

// ---- How numbers show -------------------------------------------------------------------------------------------

const asNumber = (display: string) => {
  const t = display.trim();
  if (!t || !/^[-+]?[\d.,]+(e[-+]?\d+)?%?$/i.test(t)) return null;
  const n = Number(t.replace(/,/g, '').replace(/%$/, ''));
  if (!Number.isFinite(n)) return null;
  return t.endsWith('%') ? n / 100 : n;
};

/** A serial day (as spreadsheets count them, from 1899-12-30) or a written day, as a Date. */
function asDate(display: string): Date | null {
  const n = asNumber(display);
  if (n !== null && n > 0 && n < 2958466) return new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86400000);
  if (/^\d{4}-\d{2}-\d{2}/.test(display.trim())) {
    const d = new Date(display.trim().slice(0, 10) + 'T00:00:00Z');
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/** What a cell shows, with its number format, in the person's region. */
export function formatCell(cell: EvaluatedCell | undefined, style?: CellStyle): string {
  const display = cell?.display ?? '';
  if (!style?.format || style.format === 'auto' || style.format === 'text' || cell?.error) return display;
  const locale = dateLocale();
  if (style.format === 'date') {
    const d = asDate(display);
    return d ? d.toLocaleDateString(locale, { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric' }) : display;
  }
  const n = asNumber(display);
  if (n === null) return display;
  const decimals = style.decimals;
  try {
    if (style.format === 'percent') return new Intl.NumberFormat(locale, { style: 'percent', minimumFractionDigits: decimals ?? 0, maximumFractionDigits: decimals ?? 2 }).format(n);
    if (style.format === 'currency') {
      const currency = style.currency || activeRegion().currency || 'EUR';
      return new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: decimals ?? 2, maximumFractionDigits: decimals ?? 2 }).format(n);
    }
    return new Intl.NumberFormat(locale, { minimumFractionDigits: decimals ?? 0, maximumFractionDigits: decimals ?? 6 }).format(n);
  } catch {
    return display;
  }
}

/** Whether a cell holds a number (numbers line up on the right unless the cell says otherwise). */
export const looksNumeric = (cell: EvaluatedCell | undefined) => !!cell && !cell.error && asNumber(cell.display) !== null;

/** Count, sum, average, smallest and largest of the numbers in the range (the status bar and Data → Column stats). */
export function statsOf(data: SheetData, r: CellRange, computed = evaluateSheet(data.cells)) {
  let filled = 0;
  const numbers: number[] = [];
  for (const id of idsIn(r)) {
    const cell = computed[id];
    if (!cell?.display?.trim()) continue;
    filled++;
    const n = asNumber(cell.display);
    if (n !== null && !cell.error) numbers.push(n);
  }
  const sum = numbers.reduce((a, b) => a + b, 0);
  return {
    filled,
    count: numbers.length,
    sum,
    average: numbers.length ? sum / numbers.length : null,
    min: numbers.length ? Math.min(...numbers) : null,
    max: numbers.length ? Math.max(...numbers) : null,
  };
}

// ---- Find and replace -------------------------------------------------------------------------------------------

/** The cells whose shown value (or formula, when asked) has the words, row by row. */
export function findCells(data: SheetData, query: string, opts: { matchCase?: boolean; inFormulas?: boolean } = {}): string[] {
  if (!query) return [];
  const computed = evaluateSheet(data.cells);
  const needle = opts.matchCase ? query : query.toLocaleLowerCase();
  const found: { id: string; row: number; col: number }[] = [];
  for (const id of Object.keys(data.cells)) {
    const at = parseCellId(id);
    if (!at) continue;
    const hay = opts.inFormulas ? data.cells[id] : formatCell(computed[id], data.styles?.[id]);
    if ((opts.matchCase ? hay : hay.toLocaleLowerCase()).includes(needle)) found.push({ id, ...at });
  }
  return found.sort((a, b) => a.row - b.row || a.col - b.col).map((f) => f.id);
}

/** Replaces the words in the cells' contents as written (not in what formulas come to). */
export function replaceInCells(data: SheetData, ids: string[], query: string, replacement: string, matchCase = false): { data: SheetData; replaced: number } {
  if (!query) return { data, replaced: 0 };
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), matchCase ? 'g' : 'gi');
  const cells = { ...data.cells };
  let replaced = 0;
  for (const id of ids) {
    const raw = cells[id];
    if (raw === undefined) continue;
    const next = raw.replace(pattern, () => {
      replaced++;
      return replacement;
    });
    if (next) cells[id] = next;
    else delete cells[id];
  }
  return { data: { ...data, cells }, replaced };
}

export const colWidthOf = (data: SheetData, col: number) => data.colWidths?.[col] ?? STANDARD_COL_WIDTH;
export const columnName = colToLetter;

/** From A1 to the furthest cell anything is written in. */
export function usedRange(data: SheetData): CellRange {
  let r1 = 0;
  let c1 = 0;
  for (const id of Object.keys(data.cells)) {
    const at = parseCellId(id);
    if (!at) continue;
    r1 = Math.max(r1, at.row);
    c1 = Math.max(c1, at.col);
  }
  return { r0: 0, c0: 0, r1, c1 };
}
