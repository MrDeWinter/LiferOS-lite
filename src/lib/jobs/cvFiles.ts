import type { CvDesign, CvLetter, CvResume } from '../../types/crm';
import type * as Docx from 'docx';
import { downloadBlob } from '../csv';
import { dateRange, formatCvDate, headingOf, languageOf, shownSections } from './resume';
import { letterText } from './cvDesign';

/**
 * A CV or a letter as files to send: a PDF (made directly by the desktop app; elsewhere through the browser's
 * print window, whose "Save as PDF" keeps the text as text), a Word document (docx, MIT, loaded only when it's
 * used), and plain text. Word files use fonts every computer has, so they look the same wherever they open.
 */

/** A name a file can have on any computer. */
export const fileName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'CV';

interface DesktopBridge {
  printPdf?: (html: string, options: { paper: 'a4' | 'letter' }) => Promise<Uint8Array>;
}
const desktop = (): DesktopBridge | undefined => (typeof window !== 'undefined' ? (window as unknown as { liferosDesktop?: DesktopBridge }).liferosDesktop : undefined);

/** Whether a PDF is made directly (the desktop app) rather than through the print window. */
export const pdfDirect = () => Boolean(desktop()?.printPdf);

/** Prints a page from a hidden frame: the browser's print window, where "Save as PDF" makes the file. */
function printHtml(html: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0', opacity: '0' });
    const done = () => {
      window.setTimeout(() => frame.remove(), 1000);
      resolve();
    };
    frame.onload = async () => {
      try {
        const win = frame.contentWindow;
        if (!win) throw new Error('The print window couldn’t open.');
        await (frame.contentDocument?.fonts?.ready ?? Promise.resolve());
        win.addEventListener('afterprint', done, { once: true });
        win.focus();
        win.print();
        // Some browsers don't say when printing ends.
        window.setTimeout(done, 60_000);
      } catch (e) {
        frame.remove();
        reject(e);
      }
    };
    frame.srcdoc = html;
    document.body.appendChild(frame);
  });
}

/** Saves a page as a PDF: directly in the desktop app, else through the print window. Says which it did. */
export async function downloadPdf(html: string, name: string, paper: 'a4' | 'letter'): Promise<'saved' | 'print'> {
  const bridge = desktop();
  if (bridge?.printPdf) {
    const bytes = await bridge.printPdf(html, { paper });
    downloadBlob(new Blob([bytes as BlobPart], { type: 'application/pdf' }), `${fileName(name)}.pdf`);
    return 'saved';
  }
  await printHtml(html);
  return 'print';
}

export function downloadText(text: string, name: string): void {
  downloadBlob(new Blob([text], { type: 'text/plain;charset=utf-8' }), `${fileName(name)}.txt`);
}

// ---- Word ---------------------------------------------------------------------------------------------

const TWIP = { a4: { w: 11906, h: 16838 }, letter: { w: 12240, h: 15840 } };
const MARGIN = 1000;
const hex = (accent: string) => accent.replace('#', '').toUpperCase();

function wordFonts(design: CvDesign) {
  return design.template === 'classic' || design.template === 'executive' ? { heading: 'Georgia', body: 'Arial' } : { heading: 'Arial', body: 'Arial' };
}

async function wordDocument(design: CvDesign, children: (d: typeof Docx, width: number) => Docx.Paragraph[]): Promise<Blob> {
  const d = await import('docx');
  const paper = TWIP[design.paper === 'letter' ? 'letter' : 'a4'];
  const fonts = wordFonts(design);
  const doc = new d.Document({
    creator: 'LiferOS',
    styles: { default: { document: { run: { font: fonts.body, size: design.size === 'compact' ? 19 : 20 }, paragraph: { spacing: { after: 40, line: 264 } } } } },
    numbering: { config: [{ reference: 'points', levels: [{ level: 0, format: d.LevelFormat.BULLET, text: '•', alignment: d.AlignmentType.LEFT, style: { paragraph: { indent: { left: 280, hanging: 200 } } } }] }] },
    sections: [{ properties: { page: { size: { width: paper.w, height: paper.h }, margin: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN } } }, children: children(d, paper.w - 2 * MARGIN) }],
  });
  return d.Packer.toBlob(doc);
}

function header(d: typeof Docx, resume: CvResume, design: CvDesign): Docx.Paragraph[] {
  const fonts = wordFonts(design);
  const b = resume.basics;
  const accent = hex(design.accent);
  const contact = [b.email, b.phone, [b.location?.city, b.location?.region].filter(Boolean).join(', '), b.url, ...(b.profiles ?? []).map((p) => p.url ?? (p.username ? `${p.network}: ${p.username}` : ''))].filter(Boolean).join('  ·  ');
  return [
    new d.Paragraph({ children: [new d.TextRun({ text: b.name, bold: true, size: 44, font: fonts.heading, color: design.template === 'executive' || design.template === 'sidebar' ? accent : '111111' })], spacing: { after: 40 } }),
    ...(b.label ? [new d.Paragraph({ children: [new d.TextRun({ text: b.label, size: 23, color: design.template === 'tech' ? accent : '444444' })], spacing: { after: 40 } })] : []),
    new d.Paragraph({
      children: [new d.TextRun({ text: contact, size: 17, color: '555555' })],
      spacing: { after: 200 },
      ...(design.template === 'executive' ? { border: { bottom: { style: d.BorderStyle.SINGLE, size: 12, color: accent, space: 6 } } } : {}),
    }),
  ];
}

/** A CV in parts as a Word document: real headings, the dates on a tab at the right, points as Word's own list. */
export async function cvDocx(resume: CvResume, design: CvDesign): Promise<Blob> {
  const lang = languageOf(resume);
  return wordDocument(design, (d, width) => {
    const fonts = wordFonts(design);
    const accent = hex(design.accent);
    const out: Docx.Paragraph[] = header(d, resume, design);
    const heading = (text: string) =>
      new d.Paragraph({
        heading: d.HeadingLevel.HEADING_2,
        children: [new d.TextRun({ text: design.template === 'tech' ? text.toLowerCase() : text, bold: true, size: design.template === 'executive' ? 24 : 20, font: fonts.heading, color: accent, allCaps: design.template === 'classic' || design.template === 'sidebar' })],
        spacing: { before: 200, after: 80 },
        ...(design.template === 'classic' || design.template === 'executive' ? { border: { bottom: { style: d.BorderStyle.SINGLE, size: design.template === 'classic' ? 4 : 2, color: design.template === 'classic' ? accent : 'CCCCCC', space: 2 } } } : {}),
      });
    const line = (text: string, opts: { bold?: boolean; italics?: boolean; size?: number; color?: string } = {}) => new d.Paragraph({ children: [new d.TextRun({ text, ...opts })] });
    const titleLine = (title: string, when: string) =>
      new d.Paragraph({ tabStops: [{ type: d.TabStopType.RIGHT, position: width }], children: [new d.TextRun({ text: title, bold: true, font: fonts.heading }), ...(when ? [new d.TextRun({ text: `\t${when}`, size: 17, color: '666666' })] : [])], spacing: { before: 80 } });
    const bullet = (text: string) => new d.Paragraph({ numbering: { reference: 'points', level: 0 }, children: [new d.TextRun(text)] });
    const paras = (s: string | undefined) => (s?.trim() ? s.trim().split(/\n{2,}/).map((p) => line(p.replace(/\n/g, ' '))) : []);

    for (const id of shownSections(resume)) {
      out.push(heading(headingOf(resume, id)));
      switch (id) {
        case 'summary':
          out.push(...paras(resume.basics.summary));
          break;
        case 'work':
          for (const w of resume.work) {
            out.push(titleLine(w.position || w.name, dateRange(w.startDate, w.endDate, lang)));
            const sub = [w.position ? w.name : '', w.location].filter(Boolean).join(' · ');
            if (sub) out.push(line(sub, { italics: true, color: '444444' }));
            out.push(...paras(w.summary), ...w.highlights.map(bullet));
          }
          break;
        case 'education':
          for (const e of resume.education) {
            out.push(titleLine([e.studyType, e.area].filter(Boolean).join(' ') || e.institution, dateRange(e.startDate, e.endDate, lang, false)));
            const sub = [e.studyType || e.area ? e.institution : '', e.score].filter(Boolean).join(' · ');
            if (sub) out.push(line(sub, { italics: true, color: '444444' }));
            if (e.courses?.length) out.push(line(e.courses.join(', '), { size: 17, color: '555555' }));
          }
          break;
        case 'skills':
          for (const s of resume.skills.filter((x) => x.keywords?.length)) out.push(new d.Paragraph({ children: [new d.TextRun({ text: s.name ? `${s.name}  ` : '', bold: true }), new d.TextRun(s.keywords!.join(' · '))] }));
          if (resume.skills.some((x) => !x.keywords?.length)) out.push(line(resume.skills.filter((x) => !x.keywords?.length).map((s) => (s.level ? `${s.name} (${s.level})` : s.name)).join(' · ')));
          break;
        case 'languages':
          out.push(line(resume.languages.map((l) => (l.fluency ? `${l.language} (${l.fluency})` : l.language)).join(' · ')));
          break;
        case 'certificates':
          for (const c of resume.certificates) out.push(line([c.name, c.issuer, formatCvDate(c.date, lang)].filter(Boolean).join(', ')));
          break;
        case 'projects':
          for (const p of resume.projects) {
            out.push(titleLine(p.name, dateRange(p.startDate, p.endDate, lang)));
            if (p.url) out.push(line(p.url, { italics: true, color: '444444' }));
            out.push(...paras(p.description), ...p.highlights.map(bullet));
            if (p.keywords?.length) out.push(line(p.keywords.join(' · '), { size: 17, color: '555555' }));
          }
          break;
        case 'volunteer':
          for (const v of resume.volunteer) {
            out.push(titleLine(v.position || v.organization, dateRange(v.startDate, v.endDate, lang)));
            if (v.position) out.push(line(v.organization, { italics: true, color: '444444' }));
            out.push(...paras(v.summary), ...v.highlights.map(bullet));
          }
          break;
        case 'awards':
          for (const a of resume.awards) out.push(line([a.title, a.awarder, formatCvDate(a.date, lang)].filter(Boolean).join(', ')), ...(a.summary ? [line(a.summary, { size: 17, color: '555555' })] : []));
          break;
        case 'publications':
          for (const p of resume.publications) out.push(line([p.name, p.publisher, formatCvDate(p.releaseDate, lang)].filter(Boolean).join(', ')));
          break;
        case 'interests':
          out.push(line(resume.interests.map((i) => (i.keywords?.length ? `${i.name} (${i.keywords.join(', ')})` : i.name)).join(' · ')));
          break;
        case 'references':
          for (const r of resume.references) out.push(new d.Paragraph({ children: [new d.TextRun({ text: r.name ? `${r.name}  ` : '', bold: true }), new d.TextRun(r.reference ?? '')] }));
          break;
        default:
          out.push(...(resume.own.find((o) => o.id === id)?.items ?? []).map(bullet));
      }
    }
    return out;
  });
}

/** A letter as a Word document, under its CV's header. */
export async function letterDocx(letter: CvLetter, resume: CvResume, design: CvDesign): Promise<Blob> {
  return wordDocument(design, (d) => {
    // The date as the letter's text writes it (its first block), in the CV's language.
    const date = letterText(letter, resume, design.paper).split('\n\n')[0];
    const out: Docx.Paragraph[] = header(d, resume, design);
    out.push(new d.Paragraph({ children: [new d.TextRun(date)], spacing: { before: 200, after: 240 } }));
    const blocks = [letter.to?.trim(), letter.subject?.trim(), letter.greeting?.trim(), ...letter.body.trim().split(/\n{2,}/), letter.closing?.trim() ? `${letter.closing.trim()}\n${resume.basics.name}` : resume.basics.name].filter((x): x is string => Boolean(x));
    for (const block of blocks) {
      const lines = block.split('\n');
      out.push(new d.Paragraph({ children: lines.map((l, i) => new d.TextRun({ text: l, break: i ? 1 : 0, bold: block === letter.subject?.trim() })), spacing: { after: 200 } }));
    }
    return out;
  });
}
