/**
 * Reading and writing CSV files in the browser, shared by the CRM's import and export (crm/importExport.ts) and
 * Training's (training/importExport.ts). Pure, but for the download.
 */

/** A cell as a spreadsheet gives it. */
export type CsvCell = string | number | boolean | Date | null;

/** CSV text as rows: separated by commas, semicolons or tabs (whichever the first line uses), quoted as spreadsheets write them. */
export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^﻿/, '');
  const end = clean.search(/\r?\n/);
  const first = end === -1 ? clean : clean.slice(0, end);
  const count = (ch: string) => first.split(ch).length - 1;
  const sep = [',', ';', '\t'].sort((a, b) => count(b) - count(a))[0]!;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]!;
    if (quoted) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** A number as people write it: 1,234.5 or 1.234,5 or 1 234,5 (with or without a currency). */
export function parseNumber(cell: CsvCell): number | undefined {
  if (typeof cell === 'number') return Number.isFinite(cell) ? cell : undefined;
  if (typeof cell !== 'string') return undefined;
  let text = cell.replace(/[^\d.,\-−]/g, '').replace('−', '-');
  if (!/\d/.test(text)) return undefined;
  const lastDot = text.lastIndexOf('.');
  const lastComma = text.lastIndexOf(',');
  if (lastDot !== -1 && lastComma !== -1) {
    // Both: the last one is the decimal mark.
    text = lastDot > lastComma ? text.replace(/,/g, '') : text.replace(/\./g, '').replace(',', '.');
  } else if (lastComma !== -1) {
    // Only commas: thousands when every group after the first has three digits, else a decimal comma.
    text = /^-?\d{1,3}(,\d{3})+$/.test(text) ? text.replace(/,/g, '') : text.replace(',', '.');
  } else if (lastDot !== -1 && /^-?\d{1,3}(\.\d{3}){2,}$/.test(text)) {
    text = text.replace(/\./g, '');
  }
  const n = Number(text);
  return Number.isFinite(n) ? n : undefined;
}

export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A CSV file (UTF-8 with a byte-order mark, so Excel reads its letters right). */
export function csvBlob(rows: string[][]): Blob {
  const csv = rows.map((row) => row.map((cell) => (/[",\n;]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell)).join(',')).join('\n');
  return new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' });
}
