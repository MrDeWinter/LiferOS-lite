import type { CvDesign, CvLetter, CvResume, CvTemplateId } from '../../types/crm';
import { FONT_PAIRINGS } from '../../data/fontshareFonts';
import { fontCssUrl, fontStack } from '../fonts';
import { dateRange, formatCvDate, headingOf, languageOf, shownSections } from './resume';

/**
 * LiferOS's own CV templates (written for LiferOS; no other product's designs), drawn as one HTML page: the
 * preview, printing and the PDF all use it. Three are one column with real text in reading order, which the
 * programs employers read CVs with handle well; the sidebar one is for people (sent by hand, shown at a
 * meeting), and says so. Letters take their CV's look. Pure: everything the CV says is escaped, no scripts.
 */

export interface CvTemplate {
  id: CvTemplateId;
  name: string;
  /** One column, real text in order: safe for the programs that read CVs. */
  machineSafe: boolean;
  description: string;
  /** Its own fonts and colour, until the person picks others. */
  fonts: string;
  accent: string;
}

export const CV_TEMPLATES: CvTemplate[] = [
  { id: 'classic', name: 'Classic', machineSafe: true, description: 'One column, quiet headings, dates on the right. Safe for every program that reads CVs.', fonts: 'classic', accent: '#1e3a8a' },
  { id: 'executive', name: 'Executive', machineSafe: true, description: 'A strong header, thin rules, and the numbers in your points stand out. One column.', fonts: 'editorial', accent: '#7f1d1d' },
  { id: 'tech', name: 'Plain tech', machineSafe: true, description: 'Skills grouped near the top, links to your work, dates in a steady column. One column.', fonts: 'tech', accent: '#0f766e' },
  { id: 'sidebar', name: 'Sidebar', machineSafe: false, description: 'Contact, skills and languages in a side column. For people, not programs: many programs mix the two columns up.', fonts: 'swiss', accent: '#334155' },
];

/** Colours dark enough to read in print and on screen. */
export const CV_ACCENTS: { value: string; name: string }[] = [
  { value: '#1f2937', name: 'Ink' },
  { value: '#1e3a8a', name: 'Navy' },
  { value: '#0f766e', name: 'Teal' },
  { value: '#166534', name: 'Forest' },
  { value: '#7f1d1d', name: 'Wine' },
  { value: '#6b21a8', name: 'Plum' },
  { value: '#9a3412', name: 'Rust' },
  { value: '#334155', name: 'Slate' },
];

export const templateOf = (id: CvTemplateId | undefined) => CV_TEMPLATES.find((t) => t.id === id) ?? CV_TEMPLATES[0];

/** Letter paper where the person lives uses it (the Americas' letter countries), A4 elsewhere. */
const LETTER_COUNTRIES = new Set(['us', 'ca', 'mx', 'ph', 'co', 'cl', 've', 'gt', 'do', 'cr', 'pa', 'sv', 'pr']);
export const paperFor = (country: string | undefined): 'a4' | 'letter' => (country && LETTER_COUNTRIES.has(country.toLowerCase()) ? 'letter' : 'a4');

export function designOf(design: Partial<CvDesign> | undefined, country?: string): CvDesign {
  const template = templateOf(design?.template);
  return {
    template: template.id,
    accent: /^#[0-9a-f]{6}$/i.test(design?.accent ?? '') ? design!.accent! : template.accent,
    fonts: design?.fonts ?? template.fonts,
    photo: design?.photo ?? false,
    paper: design?.paper ?? paperFor(country),
    size: design?.size ?? 'normal',
  };
}

export const esc = (s: string | undefined | null) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const safeUrl = (u: string | undefined) => (u && /^https?:\/\//i.test(u) ? u : undefined);
const linkText = (u: string) => u.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
/** A photo only as a picture made in this browser (a data URL), never an address to fetch. */
const safePhoto = (p: string | undefined) => (p && /^data:image\/(png|jpe?g|webp);base64,[a-z0-9+/=]+$/i.test(p) ? p : undefined);

/** Numbers in a point, made bold (the Executive look: results stand out). */
const withNumbersBold = (html: string) => html.replace(/((?:[€$£]\s?)?\d+(?:[.,]\d+)*(?:\s?(?:%|k\b|m\b|bn\b|x\b|×))?(?:\s?(?:€|kr\b|SEK\b|DKK\b|NOK\b|EUR\b|USD\b))?)/g, '<b>$1</b>');

interface Fonts {
  heading: string;
  body: string;
  links: string[];
}

function fontsOf(design: CvDesign): Fonts {
  const system = { heading: "Georgia, 'Times New Roman', serif", body: "'Segoe UI', Helvetica, Arial, sans-serif" };
  if (design.fonts === 'system') return { ...system, links: [] };
  const pairing = FONT_PAIRINGS.find((p) => p.id === design.fonts) ?? FONT_PAIRINGS.find((p) => p.id === templateOf(design.template).fonts)!;
  const slugs = [...new Set([pairing.heading, pairing.body])];
  return {
    heading: fontStack(pairing.heading) ?? system.heading,
    body: fontStack(pairing.body) ?? system.body,
    links: slugs.map((s) => fontCssUrl(s)).filter((u): u is string => Boolean(u)),
  };
}

// ---- The parts, as HTML -------------------------------------------------------------------------------

function contactLine(resume: CvResume): string[] {
  const b = resume.basics;
  const place = [b.location?.city, b.location?.region].filter(Boolean).join(', ');
  return [
    b.email && `<a href="mailto:${esc(b.email)}">${esc(b.email)}</a>`,
    b.phone && esc(b.phone),
    place && esc(place),
    safeUrl(b.url) && `<a href="${esc(b.url)}">${esc(linkText(b.url!))}</a>`,
    ...(b.profiles ?? []).map((p) => (safeUrl(p.url) ? `<a href="${esc(p.url)}">${esc(linkText(p.url!))}</a>` : p.username ? esc(`${p.network}: ${p.username}`) : '')),
  ].filter(Boolean) as string[];
}

const points = (items: string[], bold: boolean) => (items.length ? `<ul>${items.map((i) => `<li>${bold ? withNumbersBold(esc(i)) : esc(i)}</li>`).join('')}</ul>` : '');
const entry = (title: string, when: string, sub: string, body: string) =>
  `<div class="entry"><div class="entry-head"><span class="entry-title">${title}</span>${when ? `<span class="when">${esc(when)}</span>` : ''}</div>${sub ? `<div class="sub">${sub}</div>` : ''}${body}</div>`;
const para = (s: string | undefined) => (s?.trim() ? s.trim().split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('') : '');

function sectionBody(resume: CvResume, id: string, bold: boolean): string {
  const lang = languageOf(resume);
  switch (id) {
    case 'summary':
      return para(resume.basics.summary);
    case 'work':
      return resume.work.map((w) => entry(esc(w.position || w.name), dateRange(w.startDate, w.endDate, lang), esc([w.position ? w.name : '', w.location].filter(Boolean).join(' · ')), para(w.summary) + points(w.highlights, bold))).join('');
    case 'education':
      return resume.education
        .map((e) => entry(esc([e.studyType, e.area].filter(Boolean).join(' ') || e.institution), dateRange(e.startDate, e.endDate, lang, false), esc([e.studyType || e.area ? e.institution : '', e.score].filter(Boolean).join(' · ')), e.courses?.length ? `<p class="small">${esc(e.courses.join(', '))}</p>` : ''))
        .join('');
    case 'skills': {
      const grouped = resume.skills.filter((s) => s.keywords?.length);
      const plain = resume.skills.filter((s) => !s.keywords?.length);
      return `<div class="skills">${grouped.map((s) => `<p>${s.name ? `<span class="label">${esc(s.name)}</span> ` : ''}${esc(s.keywords!.join(' · '))}</p>`).join('')}${plain.length ? `<p>${plain.map((s) => esc(s.level ? `${s.name} (${s.level})` : s.name)).join(' · ')}</p>` : ''}</div>`;
    }
    case 'languages':
      return `<p>${resume.languages.map((l) => esc(l.fluency ? `${l.language} (${l.fluency})` : l.language)).join(' · ')}</p>`;
    case 'certificates':
      return `<ul class="plain">${resume.certificates.map((c) => `<li>${esc(c.name)}${c.issuer ? `, ${esc(c.issuer)}` : ''}${c.date ? ` <span class="when">${esc(formatCvDate(c.date, lang))}</span>` : ''}</li>`).join('')}</ul>`;
    case 'projects':
      return resume.projects.map((p) => entry(esc(p.name), dateRange(p.startDate, p.endDate, lang), safeUrl(p.url) ? `<a href="${esc(p.url)}">${esc(linkText(p.url!))}</a>` : '', para(p.description) + points(p.highlights, bold) + (p.keywords?.length ? `<p class="small">${esc(p.keywords.join(' · '))}</p>` : ''))).join('');
    case 'volunteer':
      return resume.volunteer.map((v) => entry(esc(v.position || v.organization), dateRange(v.startDate, v.endDate, lang), esc(v.position ? v.organization : ''), para(v.summary) + points(v.highlights, bold))).join('');
    case 'awards':
      return `<ul class="plain">${resume.awards.map((a) => `<li>${esc(a.title)}${a.awarder ? `, ${esc(a.awarder)}` : ''}${a.date ? ` <span class="when">${esc(formatCvDate(a.date, lang))}</span>` : ''}${a.summary ? `<br><span class="small">${esc(a.summary)}</span>` : ''}</li>`).join('')}</ul>`;
    case 'publications':
      return `<ul class="plain">${resume.publications.map((p) => `<li>${safeUrl(p.url) ? `<a href="${esc(p.url)}">${esc(p.name)}</a>` : esc(p.name)}${p.publisher ? `, ${esc(p.publisher)}` : ''}${p.releaseDate ? ` <span class="when">${esc(formatCvDate(p.releaseDate, lang))}</span>` : ''}</li>`).join('')}</ul>`;
    case 'interests':
      return `<p>${resume.interests.map((i) => esc(i.keywords?.length ? `${i.name} (${i.keywords.join(', ')})` : i.name)).join(' · ')}</p>`;
    case 'references':
      return resume.references.map((r) => `<p>${r.name ? `<span class="label">${esc(r.name)}</span> ` : ''}${esc(r.reference ?? '')}</p>`).join('');
    default: {
      const own = resume.own.find((o) => o.id === id);
      return own ? points(own.items, bold) : '';
    }
  }
}

const section = (resume: CvResume, id: string, bold: boolean) => `<section class="section" data-section="${esc(id)}"><h2>${esc(headingOf(resume, id))}</h2>${sectionBody(resume, id, bold)}</section>`;

/** What goes in the sidebar of the Sidebar look. */
const SIDE = new Set(['skills', 'languages', 'certificates', 'interests', 'references']);

// ---- The page --------------------------------------------------------------------------------------------

function styles(design: CvDesign, fonts: Fonts): string {
  const compact = design.size === 'compact';
  const size = design.paper === 'letter' ? 'letter' : 'A4';
  return `
@page { size: ${size}; margin: ${compact ? '13mm 14mm' : '16mm 17mm'}; }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; color: #1a1a1a; background: #fff; font-family: ${fonts.body}; font-size: ${compact ? '9.4pt' : '10pt'}; line-height: ${compact ? 1.35 : 1.45}; }
a { color: inherit; text-decoration: none; }
h1, h2, .entry-title { font-family: ${fonts.heading}; }
h1 { margin: 0; font-size: ${compact ? '21pt' : '24pt'}; line-height: 1.1; font-weight: 700; letter-spacing: -0.01em; }
.headline { margin: 2pt 0 0; font-size: 11.5pt; color: #444; }
.contact { margin: 5pt 0 0; font-size: 8.8pt; color: #555; }
.contact span + span::before { content: '·'; margin: 0 5pt; color: #aaa; }
.photo { width: 25mm; height: 25mm; border-radius: 50%; object-fit: cover; flex: none; }
.header { display: flex; justify-content: space-between; align-items: flex-start; gap: 12pt; margin-bottom: ${compact ? '9pt' : '12pt'}; }
.section { margin-top: ${compact ? '8pt' : '11pt'}; }
h2 { margin: 0 0 4pt; font-size: 10.5pt; font-weight: 700; color: var(--accent); break-after: avoid; }
p { margin: 0 0 3pt; }
ul { margin: 2pt 0 0; padding-left: 12pt; }
li { margin: 0 0 1.5pt; }
ul.plain { list-style: none; padding-left: 0; }
.entry { margin: 0 0 ${compact ? '5pt' : '7pt'}; break-inside: avoid; }
.entry-head { display: flex; justify-content: space-between; gap: 10pt; }
.entry-title { font-weight: 700; }
.when { color: #666; font-size: 8.8pt; white-space: nowrap; font-variant-numeric: tabular-nums; }
.sub { color: #444; font-style: italic; }
.small { font-size: 8.8pt; color: #555; }
.label { font-weight: 700; }
.letter { max-width: 165mm; }
.letter .meta { margin: 14pt 0 12pt; }
.letter .to { white-space: pre-line; margin-bottom: 10pt; }
.letter .subject { font-weight: 700; margin: 0 0 10pt; }
.letter > p, .letter .body p { margin: 0 0 8pt; }
.letter .sign { margin-top: 14pt; }
/* Classic */
.t-classic h2 { text-transform: uppercase; letter-spacing: 0.08em; font-size: 9pt; padding-bottom: 2pt; border-bottom: 0.6pt solid var(--accent); }
.t-classic h1 { color: #111; }
/* Executive */
.t-executive .header { padding-bottom: 9pt; border-bottom: 1.6pt solid var(--accent); }
.t-executive h1 { color: var(--accent); font-size: ${compact ? '23pt' : '27pt'}; }
.t-executive h2 { font-size: 12pt; padding-bottom: 2pt; border-bottom: 0.5pt solid #ccc; }
.t-executive [data-section="summary"] p { font-size: 10.6pt; }
.t-executive li b { color: var(--accent); }
/* Plain tech */
.t-tech h1 { font-size: ${compact ? '20pt' : '22pt'}; }
.t-tech .headline { color: var(--accent); }
.t-tech h2 { font-size: 9.5pt; text-transform: lowercase; letter-spacing: 0.02em; }
.t-tech h2::before { content: '— '; color: var(--accent); }
.t-tech .when { font-family: 'SF Mono', Consolas, ui-monospace, monospace; font-size: 8.2pt; }
.t-tech .skills .label { color: var(--accent); }
.t-tech .contact a { color: var(--accent); }
/* Sidebar */
.t-sidebar .cols { display: grid; grid-template-columns: 31% 1fr; gap: 14pt; }
.t-sidebar .side { padding: 10pt; background: color-mix(in srgb, var(--accent) 8%, #fff); border-radius: 4pt; }
.t-sidebar .side .section:first-child { margin-top: 0; }
.t-sidebar .side h2 { font-size: 9pt; text-transform: uppercase; letter-spacing: 0.08em; }
.t-sidebar .side .photo { display: block; margin: 0 auto 10pt; }
.t-sidebar .side .contact { margin: 0 0 4pt; }
.t-sidebar .side .contact span { display: block; }
.t-sidebar .side .contact span + span::before { content: none; }
.t-sidebar h1 { color: var(--accent); }
@media screen { body { padding: ${compact ? '13mm 14mm' : '16mm 17mm'}; } }
`;
}

function page(design: CvDesign, title: string, inner: string, lang: string): string {
  const fonts = fontsOf(design);
  return `<!DOCTYPE html><html lang="${esc(lang)}"><head><meta charset="utf-8"><title>${esc(title)}</title>${fonts.links.map((l) => `<link rel="stylesheet" href="${esc(l)}">`).join('')}<style>:root{--accent:${design.accent};}${styles(design, fonts)}</style></head><body class="t-${design.template}">${inner}</body></html>`;
}

export interface DrawOptions {
  /** The person's profile photo (a data URL), shown when the design asks for it. */
  photo?: string;
  title?: string;
}

/** A CV in parts as one HTML page in a design. */
export function cvHtml(resume: CvResume, design: CvDesign, options: DrawOptions = {}): string {
  const lang = languageOf(resume);
  const photo = design.photo ? safePhoto(options.photo) : undefined;
  const bold = design.template === 'executive';
  const contact = contactLine(resume).map((c) => `<span>${c}</span>`).join('');
  const name = `<h1>${esc(resume.basics.name)}</h1>${resume.basics.label ? `<p class="headline">${esc(resume.basics.label)}</p>` : ''}`;
  const sections = shownSections(resume);
  let inner: string;
  if (design.template === 'sidebar') {
    const side = sections.filter((id) => SIDE.has(id));
    const main = sections.filter((id) => !SIDE.has(id));
    inner = `<div class="cols"><aside class="side">${photo ? `<img class="photo" src="${photo}" alt="">` : ''}<p class="contact">${contact}</p>${side.map((id) => section(resume, id, bold)).join('')}</aside><main><div class="header"><div>${name}</div></div>${main.map((id) => section(resume, id, bold)).join('')}</main></div>`;
  } else {
    // Plain tech puts skills right after the summary.
    const ordered = design.template === 'tech' && sections.includes('skills') ? [...sections.filter((id) => id === 'summary'), 'skills', ...sections.filter((id) => id !== 'summary' && id !== 'skills')] : sections;
    inner = `<header class="header"><div>${name}<p class="contact">${contact}</p></div>${photo ? `<img class="photo" src="${photo}" alt="">` : ''}</header>${ordered.map((id) => section(resume, id, bold)).join('')}`;
  }
  return page(design, options.title ?? (resume.basics.name ? `${resume.basics.name} CV` : 'CV'), inner, lang);
}

const GREETING: Record<string, string> = { en: 'Dear hiring manager,', sv: 'Hej,', da: 'Kære rekrutteringsansvarlige,', nb: 'Hei,', de: 'Sehr geehrte Damen und Herren,', nl: 'Geachte heer/mevrouw,', fr: 'Madame, Monsieur,', es: 'Estimado equipo de selección:' };
const CLOSING: Record<string, string> = { en: 'Kind regards,', sv: 'Vänliga hälsningar,', da: 'Med venlig hilsen,', nb: 'Med vennlig hilsen,', de: 'Mit freundlichen Grüßen', nl: 'Met vriendelijke groet,', fr: 'Cordialement,', es: 'Atentamente,' };
export const letterGreeting = (lang: string) => GREETING[lang] ?? GREETING.en;
export const letterClosing = (lang: string) => CLOSING[lang] ?? CLOSING.en;

/** A starting text for a resignation letter, to be made the person's own (English and Swedish; others start in English). */
export function resignationStart(lang: string, position?: string, employer?: string): string {
  if (lang === 'sv') {
    return `Jag skriver för att meddela att jag säger upp mig från min tjänst${position ? ` som ${position}` : ''}${employer ? ` på ${employer}` : ''}. Min sista arbetsdag blir [datum], enligt min uppsägningstid.\n\nTack för den tid jag har haft här och för det jag har fått lära mig. Jag gör gärna vad jag kan för att lämna över mitt arbete på ett bra sätt innan jag slutar.`;
  }
  return `I'm writing to let you know that I'm resigning from my position${position ? ` as ${position}` : ''}${employer ? ` at ${employer}` : ''}. My last day will be [date], in line with my notice period.\n\nThank you for the time I've had here and for what I've learnt. I'll gladly do what I can to hand over my work well before I leave.`;
}

/** A letter's date in its language; English as the US writes it on Letter paper, else as the UK does. */
const longDate = (iso: string | undefined, lang: string, paper?: 'a4' | 'letter') => {
  const d = iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00`) : new Date();
  try {
    return new Intl.DateTimeFormat(lang === 'en' ? (paper === 'letter' ? 'en-US' : 'en-GB') : lang, { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
};

/** A letter in its CV's look: the same header, then the date, who it's to, and the letter. */
export function letterHtml(letter: CvLetter, resume: CvResume, design: CvDesign, options: DrawOptions = {}): string {
  const lang = languageOf(resume);
  // Letters are one column whatever the CV's look; the sidebar look keeps its colours.
  const look: CvDesign = { ...design, template: design.template === 'sidebar' ? 'classic' : design.template };
  const photo = design.photo ? safePhoto(options.photo) : undefined;
  const contact = contactLine(resume).map((c) => `<span>${c}</span>`).join('');
  const header = `<header class="header"><div><h1>${esc(resume.basics.name)}</h1>${resume.basics.label ? `<p class="headline">${esc(resume.basics.label)}</p>` : ''}<p class="contact">${contact}</p></div>${photo ? `<img class="photo" src="${photo}" alt="">` : ''}</header>`;
  const inner = `<div class="letter">${header}<p class="meta">${esc(longDate(letter.date, lang, design.paper))}</p>${letter.to?.trim() ? `<div class="to">${esc(letter.to.trim())}</div>` : ''}${letter.subject?.trim() ? `<p class="subject">${esc(letter.subject.trim())}</p>` : ''}${letter.greeting?.trim() ? `<p>${esc(letter.greeting.trim())}</p>` : ''}<div class="body">${para(letter.body)}</div>${letter.closing?.trim() ? `<p class="sign">${esc(letter.closing.trim())}<br>${esc(resume.basics.name)}</p>` : ''}</div>`;
  return page(look, options.title ?? (letter.kind === 'cover' ? 'Cover letter' : 'Resignation letter'), inner, lang);
}

/** The letter as plain text (for a text file, or pasting into a form). */
export function letterText(letter: CvLetter, resume: CvResume, paper?: 'a4' | 'letter'): string {
  const lang = languageOf(resume);
  return [longDate(letter.date, lang, paper), letter.to?.trim(), letter.subject?.trim(), letter.greeting?.trim(), letter.body.trim(), letter.closing?.trim() ? `${letter.closing.trim()}\n${resume.basics.name}` : resume.basics.name].filter(Boolean).join('\n\n');
}
