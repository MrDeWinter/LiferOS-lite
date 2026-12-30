/**
 * Reads the text out of a CV file in the browser, so the file itself never
 * has to be uploaded or stored: PDF (pdf.js), Word .docx (mammoth), or plain
 * text and Markdown. Only the text is kept, which is what matching,
 * evaluation and tailoring read. The readers load only when a CV is imported.
 */

import type { CvFileFacts, CvResume } from '../../types/crm';
import { cleanResume, looksLikeJsonResume } from './resume';
import { fromLinkedIn, isLinkedInArchive, type NamedText } from './linkedin';

/** What files chosen for a CV give: its text (a PDF, Word or text file), or its parts (a JSON Resume, LinkedIn's data). */
export type CvImport = { kind: 'text'; text: string; facts: CvFileFacts; name: string } | { kind: 'parts'; resume: CvResume; from: 'json' | 'linkedin'; name: string };

const stem = (name: string) => name.replace(/\.[a-z0-9]+$/i, '');

/**
 * Reads the files someone chose for a CV: one PDF, Word or text file becomes text; a .json file in JSON Resume's
 * shape, or LinkedIn's data download (its .zip, or the CSV files from it), becomes a CV in parts.
 */
export async function readCvImport(files: File[]): Promise<CvImport> {
  if (!files.length) throw new Error('Choose a file.');
  const lower = files.map((f) => f.name.toLowerCase());
  if (files.length === 1 && lower[0].endsWith('.json')) {
    if (files[0].size > MAX_BYTES) throw new Error('That file is over 10 MB.');
    let data: unknown;
    try {
      data = JSON.parse(await files[0].text());
    } catch {
      throw new Error('That .json file couldn’t be read: it isn’t valid JSON.');
    }
    if (!looksLikeJsonResume(data)) throw new Error('That .json file isn’t a JSON Resume (it has no basics, work, education or skills).');
    return { kind: 'parts', resume: cleanResume(data), from: 'json', name: stem(files[0].name) };
  }
  if (lower.some((n) => n.endsWith('.zip') || n.endsWith('.csv'))) {
    const texts: NamedText[] = [];
    for (const file of files) {
      if (file.size > 50 * 1024 * 1024) throw new Error(`${file.name} is over 50 MB.`);
      if (file.name.toLowerCase().endsWith('.zip')) {
        const JSZip = (await import('jszip')).default;
        const zip = await JSZip.loadAsync(await file.arrayBuffer());
        for (const entry of Object.values(zip.files)) {
          // Only the files a CV is made from; the archive's messages and connections are never opened.
          const name = entry.name.split('/').pop() ?? '';
          if (!entry.dir && /^(profile|positions|education|skills|languages|certifications|projects|honors|publications|volunteering|email addresses|phonenumbers)\.csv$/i.test(name)) texts.push({ name, text: await entry.async('string') });
        }
      } else if (file.name.toLowerCase().endsWith('.csv')) texts.push({ name: file.name, text: await file.text() });
    }
    if (!isLinkedInArchive(texts)) throw new Error('These aren’t LinkedIn’s data files. LinkedIn’s download has Profile.csv, Positions.csv, Education.csv and Skills.csv.');
    const resume = fromLinkedIn(texts);
    return { kind: 'parts', resume, from: 'linkedin', name: resume.basics.label ? `${resume.basics.label} (from LinkedIn)` : 'CV from LinkedIn' };
  }
  if (files.length > 1) throw new Error('Choose one CV file (or several of LinkedIn’s CSV files).');
  const { text, facts } = await readCvFileDetails(files[0]);
  return { kind: 'text', text, facts, name: stem(files[0].name) };
}

const MAX_BYTES = 10 * 1024 * 1024;

export async function readCvFile(file: File): Promise<string> {
  return (await readCvFileDetails(file)).text;
}

/** The text of a CV file, and what its layout shows that the text can't (pages, columns, tables) for the CV check. */
export async function readCvFileDetails(file: File): Promise<{ text: string; facts: CvFileFacts }> {
  if (file.size > MAX_BYTES) throw new Error('That file is over 10 MB. A CV is usually well under 1 MB.');
  const name = file.name.toLowerCase();

  if (name.endsWith('.pdf') || file.type === 'application/pdf') {
    const pdfjs = await import('pdfjs-dist');
    const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
    const doc = await task.promise;
    const pages: string[] = [];
    let columnPages = 0;
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      let line = '';
      const lines: string[] = [];
      const placed: Placed[] = [];
      for (const item of content.items) {
        if (!('str' in item)) continue;
        if (item.str.trim()) placed.push({ x: item.transform[4], y: item.transform[5], width: item.width, text: item.str });
        line += item.str;
        if (item.hasEOL) {
          lines.push(line);
          line = '';
        } else if (item.str && !item.str.endsWith(' ')) {
          line += ' ';
        }
      }
      if (line.trim()) lines.push(line);
      pages.push(lines.map((l) => l.trim()).join('\n'));
      if (looksLikeColumns(placed, page.getViewport({ scale: 1 }).width)) columnPages += 1;
    }
    // Frees the reader's worker; nothing of the file is kept but its text.
    await task.destroy();
    const text = tidy(pages.join('\n\n'));
    return { text, facts: { kind: 'pdf', pages: doc.numPages, columnPages, textLength: text.length } };
  }

  if (name.endsWith('.docx')) {
    const mammoth = await import('mammoth');
    const buffer = await file.arrayBuffer();
    const result = await mammoth.extractRawText({ arrayBuffer: buffer });
    const html = await mammoth.convertToHtml({ arrayBuffer: buffer }).catch(() => ({ value: '' }));
    const text = tidy(result.value);
    return { text, facts: { kind: 'docx', tables: (html.value.match(/<table/g) ?? []).length, textLength: text.length } };
  }

  if (name.endsWith('.doc')) throw new Error('Old Word files (.doc) can’t be read. Save it as .docx or PDF first.');

  if (name.endsWith('.txt') || name.endsWith('.md') || file.type.startsWith('text/')) {
    const text = tidy(await file.text());
    return { text, facts: { kind: 'text', textLength: text.length } };
  }

  throw new Error('Choose a PDF, a Word file (.docx) or a text file.');
}

interface Placed {
  x: number;
  y: number;
  width: number;
  text: string;
}

/**
 * Whether a page's text sits side by side in columns (or a table): many lines with a wide space
 * in them, after which the text starts at the same place. A date set at the right edge of a line
 * isn't a column: it ends at the same place, it doesn't start at one.
 */
export function looksLikeColumns(items: Placed[], pageWidth: number): boolean {
  if (!pageWidth || items.length < 10) return false;
  const rows = new Map<number, Placed[]>();
  for (const item of items) {
    const key = Math.round(item.y / 2);
    rows.set(key, [...(rows.get(key) ?? []), item]);
  }
  const starts = new Map<number, number>();
  for (const row of rows.values()) {
    const sorted = [...row].sort((a, b) => a.x - b.x);
    const seen = new Set<number>();
    for (let i = 1; i < sorted.length; i++) {
      const a = sorted[i - 1];
      const b = sorted[i];
      const gap = b.x - (a.x + a.width);
      if (gap < pageWidth * 0.06 || b.text.trim().length < 3) continue;
      if (/\d{4}/.test(b.text) && b.text.length < 25) continue;
      const bucket = Math.round(b.x / (pageWidth * 0.02));
      if (seen.has(bucket)) continue;
      seen.add(bucket);
      starts.set(bucket, (starts.get(bucket) ?? 0) + 1);
    }
  }
  const most = Math.max(0, ...starts.values());
  return most >= 6 && most >= rows.size * 0.25;
}

function tidy(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
