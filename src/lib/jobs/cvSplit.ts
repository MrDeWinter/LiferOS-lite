import type { CvEducation, CvResume, CvSectionId, CvWork } from '../../types/crm';
import { DEFAULT_TITLES, headingKindOf, type CvHeadingKind } from './cvSections';
import { RANGE, readDate, readRange } from './cvDates';
import { emptyResume, partId } from './resume';

/**
 * Splits a CV written as text (pasted, or read from a PDF or Word file) into parts, by rules only: its headings
 * say where each section starts, date ranges where each job starts, "•" or "-" its points. Rules can't always
 * tell a job title from an employer, so the person checks the result before it's saved (the Career coach can
 * split it instead, when it's switched on). Nothing is dropped: a line the rules couldn't place goes into a
 * section of its own, "Not placed", for the person to move or delete.
 */

export interface SplitCv {
  resume: CvResume;
  /** Lines that went into "Not placed". */
  unplaced: number;
}

const BULLET = /^\s*(?:[•●▪■◦○‣∙·\-–—*►▶✓✔➢❖]|\d{1,2}[.)])\s+/;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const PHONE = /(?:\+\s?\d|\b0\d|\(\d)[\d\s().-]{6,}\d/;
const URL = /\b(?:https?:\/\/)?(?:www\.)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s·|,]*)?/i;

const STOP: Record<string, string[]> = {
  en: ['the', 'and', 'of', 'to', 'in', 'for', 'with', 'on', 'at', 'by', 'from', 'as', 'my', 'our'],
  sv: ['och', 'att', 'med', 'för', 'som', 'jag', 'på', 'av', 'till', 'en', 'ett', 'har', 'inom'],
  da: ['og', 'at', 'med', 'for', 'som', 'jeg', 'på', 'af', 'til', 'en', 'et', 'har', 'inden'],
  nb: ['og', 'å', 'med', 'for', 'som', 'jeg', 'på', 'av', 'til', 'en', 'et', 'har', 'innen'],
  de: ['und', 'die', 'der', 'das', 'mit', 'für', 'ich', 'von', 'zu', 'im', 'ein', 'eine', 'bei'],
  nl: ['en', 'het', 'van', 'een', 'voor', 'met', 'ik', 'op', 'bij', 'de', 'in', 'naar'],
  fr: ['et', 'les', 'des', 'pour', 'avec', 'une', 'dans', 'sur', 'par', 'du', 'le', 'la'],
  es: ['y', 'los', 'las', 'del', 'para', 'con', 'una', 'en', 'por', 'el', 'la', 'de'],
};

/** The language a CV is written in, by its common small words (English when unsure). */
export function cvLanguage(text: string): string {
  const all = text.toLowerCase().match(/[a-zà-ÿæøå]+/g) ?? [];
  let best = 'en';
  let bestCount = 0;
  for (const [lang, list] of Object.entries(STOP)) {
    const set = new Set(list);
    const n = all.filter((w) => set.has(w)).length;
    if (n > bestCount) {
      best = lang;
      bestCount = n;
    }
  }
  return bestCount >= 3 ? best : 'en';
}

const COMPANY = /\b(ab|ltd|limited|inc|gmbh|ag|aps|as|asa|bv|nv|sa|sas|oy|oyj|llc|plc|group|software|solutions|technologies|systems|bank|consulting|labs|agency|kommun|region)\b/i;
const ROLE = /\b(manager|head|director|engineer|developer|lead|chief|officer|consultant|specialist|analyst|designer|founder|co-founder|owner|ceo|cto|coo|cfo|cmo|vp|president|advisor|adviser|architect|coordinator|assistant|associate|executive|representative|partner|intern|teacher|nurse|chef|ansvarig|ledare|utvecklare|säljare|konsult|projektledare|ingenjör|leder|udvikler|sælger|leiter|entwickler|berater|medewerker|adviseur|responsable|directeur|ingénieur|gerente|jefe|desarrollador)\b/i;
const SCHOOL = /\b(university|universitet|universität|universiteit|université|universidad|högskola|høgskole|højskole|hochschule|hogeschool|school|skola|skole|schule|college|institute|institut|instituto|academy|akademi|akademie|polytechnic|kth|gymnasium|gymnasiet|école|escuela)\b/i;
const DEGREE = /^(bsc|b\.sc\.?|ba|b\.a\.?|msc|m\.sc\.?|ma|m\.a\.?|mba|phd|ph\.d\.?|bachelor(?:'s)?(?: of)?|master(?:'s)?(?: of)?|diploma|associate(?:'s)?|doctor(?:ate)?|kandidat(?:examen)?|magister(?:examen)?|masterexamen|civilingenjör|civilekonom|högskoleingenjör|gymnasieexamen|cand\.\w+|bachelor|master|licentiate|abitur|diplom)\b\.?\s*(?:(?:of|in|i|inom|en)\s+)?/i;

/** A place: capitalised words, perhaps a comma and more ("Oslo", "Stockholm, Sweden", "New York, USA"). */
const PLACE = /^\p{Lu}[\p{L}'’.]*(?:[ -]\p{Lu}[\p{L}'’.]*){0,3}(?:,\s*\p{Lu}[\p{L}'’.]*(?:[ -]\p{Lu}[\p{L}'’.]*){0,3})?$/u;

const SPLIT_PARTS = /\s+(?:at|@|hos|bei|chez|bij|en)\s+|\s*[|,–—·]\s*|\s+-\s+/i;

const sentenceCase = (s: string) => (s === s.toUpperCase() && /[A-ZÅÄÖ]{3}/.test(s) ? s.charAt(0) + s.slice(1).toLowerCase() : s);
const strip = (line: string) => line.replace(BULLET, '').trim();
const withoutDates = (line: string) => line.replace(RANGE, ' ').replace(/\(\s*\d+\s*(?:years?|yrs?|months?|mos?|år|mån|jahre?|monate?|jaar|maanden|ans?|mois|años?|meses)[^)]*\)/gi, ' ').replace(/^[\s|,·•–—-]+|[\s|,·•–—-]+$/g, '').replace(/\s{2,}/g, ' ').trim();

/** A line that looks like a heading LiferOS doesn't know ("BOARD ROLES", "Speaking:"). */
function unknownHeading(line: string, next: string | undefined): boolean {
  if (BULLET.test(line) || /\d/.test(line) || line.length > 40 || line.length < 3) return false;
  if (EMAIL.test(line) || URL.test(line)) return false;
  const letters = line.replace(/[^\p{L}]/gu, '');
  if (letters.length < 3 || !next) return false;
  return (line === line.toUpperCase() && letters.length >= 4) || /:\s*$/.test(line);
}

interface Block {
  kind: CvHeadingKind | 'head' | 'own';
  title: string;
  lines: string[];
}

/** Lines into blocks by heading; blank lines are kept as '' (they separate entries). */
function blocksOf(text: string): Block[] {
  const raw = text.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim());
  const blocks: Block[] = [{ kind: 'head', title: '', lines: [] }];
  raw.forEach((line, i) => {
    if (!line) {
      blocks[blocks.length - 1].lines.push('');
      return;
    }
    const kind = headingKindOf(line);
    const next = raw.slice(i + 1).find((l) => l);
    if (kind) blocks.push({ kind, title: sentenceCase(line.replace(/[\s:]+$/, '')), lines: [] });
    else if (unknownHeading(line, next) && blocks.length > 0 && (blocks.length > 1 || blocks[0].lines.filter(Boolean).length >= 1)) blocks.push({ kind: 'own', title: sentenceCase(line.replace(/[\s:]+$/, '')), lines: [] });
    else blocks[blocks.length - 1].lines.push(line);
  });
  return blocks;
}

/** Position and employer from a job's title lines ("Head of sales, Northwind" / "Northwind" + "Head of sales"). */
function positionAndEmployer(texts: string[]): { position: string; name: string; location?: string } {
  const parts = texts.flatMap((t) => (texts.length === 1 ? t.split(SPLIT_PARTS) : [t])).map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return { position: '', name: '' };
  let [position, name = '', ...rest] = parts;
  // The employer first ("Northwind AB | Head of sales", LinkedIn's PDFs): swap when the words say so.
  const looksRole = (s: string) => ROLE.test(s);
  const looksCompany = (s: string) => COMPANY.test(s);
  if ((looksRole(name) && !looksRole(position)) || (looksCompany(position) && !looksCompany(name))) [position, name] = [name, position];
  return { position, name, location: rest.join(', ') || undefined };
}

/** Entries of a section by its date lines: each date line (or a line with a year) and the lines around it. */
function datedEntries(lines: string[]) {
  type Entry = { titles: string[]; range: ReturnType<typeof readRange>; after: string[]; points: string[]; place?: string };
  const entries: Entry[] = [];
  let pending: string[] = [];
  let current: Entry | null = null;
  const anyBullets = lines.some((l) => BULLET.test(l));
  for (const line of lines) {
    if (!line) {
      // A blank line after a job's points: what follows belongs to the next one.
      if (current && (current.points.length || current.after.length)) current = null;
      continue;
    }
    const range = readRange(line);
    if (range) {
      const rest = withoutDates(line);
      // Lines read since the last job that aren't its points: this job's title and employer.
      // With the title on the line before, what else the dates' line says is where ("Jan 2017 – Feb 2021 · Oslo").
      const titles = pending.length ? pending.slice(-2) : rest ? [rest] : [];
      current = { titles, range, after: [], points: [], ...(pending.length && rest ? { place: rest } : {}) };
      entries.push(current);
      pending = [];
      continue;
    }
    if (BULLET.test(line)) {
      if (!current) {
        current = { titles: pending.slice(-2), range: null, after: [], points: [] };
        entries.push(current);
        pending = [];
      }
      current.points.push(strip(line));
    } else if (current && current.points.length && /^[a-zåäöæøüéèà(]/.test(line)) {
      current.points[current.points.length - 1] += ` ${line}`;
    } else if (current && !current.points.length && (current.after.length === 0 || !anyBullets)) {
      current.after.push(line);
    } else {
      pending.push(line);
      if (current && current.points.length) current = null;
    }
  }
  return { entries, leftover: pending };
}

const lineItems = (lines: string[]) => lines.filter(Boolean).map(strip).filter(Boolean);
const listItems = (lines: string[]) =>
  lineItems(lines)
    .flatMap((l) => l.split(/\s*[,;•|·]\s*/))
    .map((s) => s.trim())
    .filter((s) => s && s.length <= 120);

export function splitCv(text: string): SplitCv {
  const resume = emptyResume();
  const language = cvLanguage(text);
  if (language !== 'en') resume.language = language;
  const blocks = blocksOf(text);
  // No Experience heading (or one LiferOS doesn't know): jobs are found by their dates, from the line before them.
  if (!blocks.some((b) => b.kind === 'work')) {
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (b.kind !== 'head' && b.kind !== 'summary' && b.kind !== 'own') continue;
      const at = b.lines.findIndex((l) => l && readRange(l));
      if (at < 0) continue;
      const before = at > 0 && b.lines[at - 1] && b.lines[at - 1].length <= 80 && !readRange(b.lines[at - 1]) ? at - 1 : at;
      blocks.splice(i + 1, 0, { kind: 'work', title: '', lines: b.lines.splice(before) });
      break;
    }
  }
  const unplaced: string[] = [];
  const order: string[] = [];
  const titles: Partial<Record<CvSectionId, string>> = {};
  const defaults = DEFAULT_TITLES[language] ?? DEFAULT_TITLES.en;
  const keepTitle = (kind: CvSectionId, title: string) => {
    if (title && title.toLowerCase() !== defaults[kind].toLowerCase()) titles[kind] = title;
    if (!order.includes(kind)) order.push(kind);
  };

  // ---- The top: name, headline, contact details ----
  const contactFrom = (lines: string[]): string[] => {
    const rest: string[] = [];
    for (const line of lines) {
      const parts = line.split(/\s*[·|•]\s*|\s{3,}/).map((p) => p.trim()).filter(Boolean);
      let used = false;
      const leftover: string[] = [];
      for (const part of parts) {
        const email = EMAIL.exec(part)?.[0];
        if (email && !resume.basics.email) {
          resume.basics.email = email;
          used = true;
          continue;
        }
        if (/linkedin\.com|github\.com|gitlab\.com|behance\.net|dribbble\.com/i.test(part)) {
          const link = URL.exec(part)?.[0] ?? part;
          const network = /linkedin/i.test(link) ? 'LinkedIn' : /github/i.test(link) ? 'GitHub' : /gitlab/i.test(link) ? 'GitLab' : /behance/i.test(link) ? 'Behance' : 'Dribbble';
          resume.basics.profiles = [...(resume.basics.profiles ?? []), { network, url: /^https?:/i.test(link) ? link : `https://${link}` }];
          used = true;
          continue;
        }
        const phone = PHONE.exec(part)?.[0];
        if (phone && !readRange(part) && !resume.basics.phone) {
          resume.basics.phone = phone.trim();
          used = true;
          continue;
        }
        const link = URL.exec(part)?.[0];
        if (link && link.includes('.') && !resume.basics.url && !EMAIL.test(part)) {
          resume.basics.url = /^https?:/i.test(link) ? link : `https://${link}`;
          used = true;
          continue;
        }
        leftover.push(part);
      }
      // "Stockholm, Sweden" beside contact details is where they live.
      if (used && leftover.length === 1 && PLACE.test(leftover[0]) && leftover[0].length <= 40 && !resume.basics.location) {
        const [city, region] = leftover[0].split(/\s*,\s*/);
        resume.basics.location = region ? { city, region } : { city };
        leftover.length = 0;
      }
      if (!used || leftover.length) rest.push(leftover.length && used ? leftover.join(' · ') : line);
    }
    return rest;
  };

  const head = blocks[0].lines.filter(Boolean);
  const first = head[0];
  if (first && first.split(/\s+/).length <= 6 && !EMAIL.test(first) && !/\d/.test(first) && first.length <= 60) {
    resume.basics.name = first;
    head.shift();
  }
  const headRest = contactFrom(head);
  const label = headRest[0];
  if (label && label.length <= 90 && !/[.!?]$/.test(label)) {
    resume.basics.label = label;
    headRest.shift();
  }
  const headSummary = headRest.filter((l) => l.length > 50);
  unplaced.push(...headRest.filter((l) => l.length <= 50));

  for (const block of blocks.slice(1)) {
    const lines = block.lines;
    switch (block.kind) {
      case 'contact':
        unplaced.push(...contactFrom(lines.filter(Boolean)));
        break;
      case 'summary': {
        keepTitle('summary', block.title);
        const text = lines.join('\n').replace(/\n{2,}/g, '\n\n').trim();
        resume.basics.summary = [resume.basics.summary, text].filter(Boolean).join('\n\n');
        break;
      }
      case 'work': {
        keepTitle('work', block.title);
        const { entries, leftover } = datedEntries(lines);
        for (const e of entries) {
          const after = [...e.after];
          let { position, name, location } = positionAndEmployer(e.titles);
          if (!location && e.place) location = e.place;
          // "Head of sales" on the dates' line, "Northwind" on the next: the employer is the short line after.
          if (!name && after[0] && after[0].length <= 70 && !/[.!?]$/.test(after[0])) name = after.shift()!;
          // A place on its own line after the dates ("Stockholm, Sweden").
          if (!location && after[0] && after[0].length <= 40 && PLACE.test(after[0]) && !ROLE.test(after[0])) location = after.shift();
          const work: CvWork = { id: partId('work'), name, position, highlights: e.points, ...(location ? { location } : {}) };
          if (e.range) {
            work.startDate = e.range.start;
            if (e.range.end) work.endDate = e.range.end;
          }
          const summary = after.join(' ').trim();
          // Written in sentences without points: each line is a point.
          if (!work.highlights.length && after.length > 1) work.highlights = after;
          else if (summary) work.summary = summary;
          resume.work.push(work);
        }
        unplaced.push(...leftover);
        break;
      }
      case 'education': {
        keepTitle('education', block.title);
        let pending: string[] = [];
        const flush = (dated: string | null, range: ReturnType<typeof readRange>, year: string | undefined) => {
          const texts = [...pending, ...(dated ? [dated] : [])].map(strip).filter(Boolean);
          pending = [];
          if (!texts.length) return;
          const parts = texts.length === 1 ? texts[0].split(/\s*[|,–—·]\s*|\s+-\s+/).filter(Boolean) : texts;
          // The last part naming a school is the school ("Upper secondary school, Nacka Gymnasium").
          const school = parts.map((p) => SCHOOL.test(p)).lastIndexOf(true);
          const institution = school >= 0 ? parts[school] : parts.length > 1 ? parts[1] : parts[0];
          const degreeText = parts.filter((_, i) => i !== (school >= 0 ? school : parts.length > 1 ? 1 : 0)).join(', ');
          const m = DEGREE.exec(degreeText);
          const entry: CvEducation = { id: partId('edu'), institution: institution ?? '' };
          if (m) {
            entry.studyType = m[0].replace(/\s+(of|in|i|inom|en)\s*$/i, '').trim();
            const area = degreeText.slice(m[0].length).trim();
            if (area) entry.area = area;
          } else if (degreeText) entry.area = degreeText;
          if (range) {
            entry.startDate = range.start;
            if (range.end) entry.endDate = range.end;
          } else if (year) entry.endDate = year;
          resume.education.push(entry);
        };
        for (const line of lines) {
          if (!line) {
            if (pending.length) flush(null, null, undefined);
            continue;
          }
          const range = readRange(line);
          const year = range ? undefined : /\b(19[5-9]\d|20[0-3]\d)\b/.exec(line)?.[1];
          if (range || year) flush(withoutDates(line.replace(year ?? '§', ' ')) || null, range, year);
          else pending.push(line);
        }
        if (pending.length) flush(null, null, undefined);
        break;
      }
      case 'skills': {
        keepTitle('skills', block.title);
        for (const line of lineItems(lines)) {
          const grouped = /^([^:]{2,40}):\s*(.+)$/.exec(line);
          if (grouped) resume.skills.push({ id: partId('skill'), name: grouped[1].trim(), keywords: grouped[2].split(/\s*[,;•|·]\s*/).map((s) => s.trim()).filter(Boolean) });
          else for (const name of listItems([line])) resume.skills.push({ id: partId('skill'), name });
        }
        break;
      }
      case 'languages': {
        keepTitle('languages', block.title);
        for (const item of listItems(lines)) {
          const m = /^(.+?)\s*(?:\((.+)\)|[:–—-]\s*(.+))$/.exec(item);
          resume.languages.push(m ? { id: partId('lang'), language: m[1].trim(), fluency: (m[2] ?? m[3]).trim() } : { id: partId('lang'), language: item });
        }
        break;
      }
      case 'certificates': {
        keepTitle('certificates', block.title);
        for (const line of lineItems(lines)) {
          const date = readDate(/\b(?:\d{1,2}[./-])?(19[5-9]\d|20[0-3]\d)\b/.exec(line)?.[0]);
          const [name, issuer] = withoutDates(line.replace(/\b(?:\d{1,2}[./-])?(19[5-9]\d|20[0-3]\d)\b/, ' ')).split(/\s*[|,–—·]\s*|\s+-\s+/);
          resume.certificates.push({ id: partId('cert'), name: name || line, ...(issuer ? { issuer } : {}), ...(date ? { date } : {}) });
        }
        break;
      }
      case 'projects':
      case 'volunteer': {
        keepTitle(block.kind, block.title);
        const { entries, leftover } = datedEntries(lines);
        const groups = entries.length ? entries : leftover.length ? [{ titles: [leftover[0]], range: null, after: leftover.slice(1), points: [] }] : [];
        for (const e of groups) {
          const title = e.titles.join(', ');
          if (block.kind === 'projects') {
            resume.projects.push({ id: partId('proj'), name: title, highlights: e.points, ...(e.after.length ? { description: e.after.join(' ') } : {}), ...(e.range ? { startDate: e.range.start, ...(e.range.end ? { endDate: e.range.end } : {}) } : {}) });
          } else {
            const { position, name } = positionAndEmployer(e.titles);
            resume.volunteer.push({ id: partId('vol'), organization: name || position, ...(name ? { position } : {}), highlights: e.points, ...(e.after.length ? { summary: e.after.join(' ') } : {}), ...(e.range ? { startDate: e.range.start, ...(e.range.end ? { endDate: e.range.end } : {}) } : {}) });
          }
        }
        if (entries.length) unplaced.push(...leftover);
        break;
      }
      case 'awards':
      case 'publications': {
        keepTitle(block.kind, block.title);
        for (const line of lineItems(lines)) {
          const date = readDate(/\b(19[5-9]\d|20[0-3]\d)\b/.exec(line)?.[0]);
          const [title, by] = line.replace(/\b(19[5-9]\d|20[0-3]\d)\b/, ' ').split(/\s*[|,–—·]\s*|\s+-\s+/).map((s) => s.trim()).filter(Boolean);
          if (block.kind === 'awards') resume.awards.push({ id: partId('award'), title: title ?? line, ...(by ? { awarder: by } : {}), ...(date ? { date } : {}) });
          else resume.publications.push({ id: partId('pub'), name: title ?? line, ...(by ? { publisher: by } : {}), ...(date ? { releaseDate: date } : {}) });
        }
        break;
      }
      case 'interests':
        keepTitle('interests', block.title);
        for (const name of listItems(lines)) resume.interests.push({ id: partId('int'), name });
        break;
      case 'references': {
        keepTitle('references', block.title);
        const groups = lines.join('\n').split(/\n{2,}/).map((g) => g.split('\n').map(strip).filter(Boolean)).filter((g) => g.length);
        for (const g of groups) resume.references.push(g.length === 1 ? { id: partId('ref'), name: '', reference: g[0] } : { id: partId('ref'), name: g[0], reference: g.slice(1).join(' · ') });
        break;
      }
      case 'own': {
        const items = lineItems(lines);
        if (items.length) {
          const own = { id: partId('own'), title: block.title, items };
          resume.own.push(own);
          order.push(own.id);
        }
        break;
      }
    }
  }

  if (headSummary.length && !resume.basics.summary) {
    resume.basics.summary = headSummary.join('\n');
    if (!order.includes('summary')) order.unshift('summary');
  } else unplaced.push(...headSummary);

  const left = unplaced.map((l) => l.trim()).filter(Boolean);
  if (left.length) {
    const own = { id: partId('own'), title: 'Not placed', items: left };
    resume.own.push(own);
    order.push(own.id);
  }
  if (Object.keys(titles).length) resume.titles = titles;
  if (order.length) resume.order = order;
  return { resume, unplaced: left.length };
}
