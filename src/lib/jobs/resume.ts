import type { CvBasics, CvDate, CvOwnSection, CvResume, CvSectionId, JobCv } from '../../types/crm';
import { DEFAULT_TITLES, PRESENT } from './cvSections';
import { readDate } from './cvDates';

/**
 * A CV in parts, in JSON Resume's shape (jsonresume.org, MIT): basics, work, education, skills and the other
 * sections, plus the person's own sections, their headings, order and what's hidden. Pure: cleaning anything
 * that claims to be one (a file, the Career coach, an agent), the plain text a CV in parts is written as
 * (which matching, the CV check and the coach read), and JSON Resume in and out.
 */

export const SECTION_IDS: CvSectionId[] = ['summary', 'work', 'education', 'skills', 'languages', 'certificates', 'projects', 'volunteer', 'awards', 'publications', 'interests', 'references'];
type ListId = Exclude<CvSectionId, 'summary'>;
export const LIST_IDS = SECTION_IDS.filter((s): s is ListId => s !== 'summary');

export const emptyResume = (): CvResume => ({
  basics: { name: '' },
  work: [],
  education: [],
  skills: [],
  languages: [],
  certificates: [],
  projects: [],
  volunteer: [],
  awards: [],
  publications: [],
  interests: [],
  references: [],
  own: [],
});

let counter = 0;
/** An id for a part of a CV (only inside LiferOS; JSON Resume files don't carry them). */
export const partId = (prefix = 'part') => `${prefix}-${Date.now().toString(36)}-${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// ---- Cleaning ---------------------------------------------------------------------------------------

const str = (v: unknown, max = 300): string | undefined => {
  if (typeof v !== 'string' && typeof v !== 'number') return undefined;
  const t = String(v).replace(/\u0000/g, '').trim();
  return t ? t.slice(0, max) : undefined;
};
const longText = (v: unknown) => str(v, 4000);
const strings = (v: unknown, count = 30, max = 400): string[] =>
  Array.isArray(v) ? v.map((x) => str(x, max)).filter((x): x is string => Boolean(x)).slice(0, count) : typeof v === 'string' ? v.split(/\n+/).map((x) => x.replace(/^\s*[•●▪\-–*]\s*/, '').trim()).filter(Boolean).slice(0, count) : [];
const words = (v: unknown): string[] | undefined => {
  const list = Array.isArray(v) ? strings(v, 40, 80) : typeof v === 'string' ? v.split(/[,;]+/).map((x) => x.trim()).filter(Boolean).slice(0, 40) : [];
  return list.length ? list : undefined;
};
const date = (v: unknown): CvDate | undefined => (typeof v === 'string' || typeof v === 'number' ? readDate(String(v)) : undefined);
const url = (v: unknown): string | undefined => {
  const t = str(v, 500);
  if (!t) return undefined;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`;
  return /^https?:\/\//i.test(withScheme) ? withScheme : undefined;
};
const objects = (v: unknown, max = 40): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object').slice(0, max) : []);
const idOf = (o: Record<string, unknown>, prefix: string) => str(o.id, 80) ?? partId(prefix);
/** The object without its undefined fields (so saved CVs carry no empty keys). */
const pruned = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

function cleanBasics(v: unknown): CvBasics {
  const b = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const loc = (b.location && typeof b.location === 'object' ? b.location : {}) as Record<string, unknown>;
  const location = pruned({ city: str(loc.city, 120), region: str(loc.region, 120), countryCode: str(loc.countryCode, 2)?.toUpperCase() });
  const profiles = objects(b.profiles, 10)
    .map((p) => pruned({ network: str(p.network, 60) ?? '', username: str(p.username, 120), url: url(p.url) }))
    .filter((p) => p.network || p.url);
  return pruned({
    name: str(b.name, 160) ?? '',
    label: str(b.label, 200),
    email: str(b.email, 200),
    phone: str(b.phone, 60),
    url: url(b.url ?? b.website),
    location: Object.keys(location).length ? location : undefined,
    summary: longText(b.summary),
    profiles: profiles.length ? profiles : undefined,
  });
}

/**
 * A CV in parts from anything that claims to be one: LiferOS's own, a JSON Resume file, or what the Career coach
 * or an agent sent. Unknown fields are dropped, text is trimmed and capped, dates read as CVs write them, links
 * kept only as web addresses, and every entry gets an id.
 */
export function cleanResume(raw: unknown): CvResume {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const meta = ((r.meta as Record<string, unknown> | undefined)?.liferos ?? {}) as Record<string, unknown>;
  const own = (Array.isArray(r.own) ? r.own : meta.own) as unknown;
  const basics = cleanBasics(r.basics);
  const resume: CvResume = {
    basics,
    work: objects(r.work)
      .map((w) => pruned({ id: idOf(w, 'work'), name: str(w.name ?? w.company, 200) ?? '', position: str(w.position, 200) ?? '', location: str(w.location, 160), url: url(w.url), startDate: date(w.startDate), endDate: date(w.endDate), summary: longText(w.summary), highlights: strings(w.highlights) }))
      .filter((w) => w.name || w.position || w.highlights.length),
    education: objects(r.education)
      .map((e) => pruned({ id: idOf(e, 'edu'), institution: str(e.institution, 200) ?? '', studyType: str(e.studyType, 120), area: str(e.area, 200), startDate: date(e.startDate), endDate: date(e.endDate), score: str(e.score, 60), courses: words(e.courses) }))
      .filter((e) => e.institution || e.area || e.studyType),
    skills: objects(r.skills, 60)
      .map((s) => pruned({ id: idOf(s, 'skill'), name: str(s.name, 120) ?? '', level: str(s.level, 60), keywords: words(s.keywords) }))
      .filter((s) => s.name || s.keywords?.length),
    languages: objects(r.languages, 20).map((l) => pruned({ id: idOf(l, 'lang'), language: str(l.language, 60) ?? '', fluency: str(l.fluency, 60) })).filter((l) => l.language),
    certificates: objects(r.certificates).map((c) => pruned({ id: idOf(c, 'cert'), name: str(c.name, 200) ?? '', issuer: str(c.issuer, 160), date: date(c.date), url: url(c.url) })).filter((c) => c.name),
    projects: objects(r.projects)
      .map((p) => pruned({ id: idOf(p, 'proj'), name: str(p.name, 200) ?? '', description: longText(p.description), highlights: strings(p.highlights), keywords: words(p.keywords), startDate: date(p.startDate), endDate: date(p.endDate), url: url(p.url) }))
      .filter((p) => p.name || p.description),
    volunteer: objects(r.volunteer)
      .map((v) => pruned({ id: idOf(v, 'vol'), organization: str(v.organization, 200) ?? '', position: str(v.position, 200), startDate: date(v.startDate), endDate: date(v.endDate), summary: longText(v.summary), highlights: strings(v.highlights) }))
      .filter((v) => v.organization || v.position),
    awards: objects(r.awards).map((a) => pruned({ id: idOf(a, 'award'), title: str(a.title, 200) ?? '', awarder: str(a.awarder, 160), date: date(a.date), summary: longText(a.summary) })).filter((a) => a.title),
    publications: objects(r.publications).map((p) => pruned({ id: idOf(p, 'pub'), name: str(p.name, 300) ?? '', publisher: str(p.publisher, 160), releaseDate: date(p.releaseDate), url: url(p.url), summary: longText(p.summary) })).filter((p) => p.name),
    interests: objects(r.interests, 30).map((i) => pruned({ id: idOf(i, 'int'), name: str(i.name, 120) ?? '', keywords: words(i.keywords) })).filter((i) => i.name),
    references: objects(r.references, 10).map((x) => pruned({ id: idOf(x, 'ref'), name: str(x.name, 160) ?? '', reference: longText(x.reference) })).filter((x) => x.name || x.reference),
    own: objects(own, 12).map((o) => ({ id: idOf(o, 'own'), title: str(o.title, 120) ?? 'More', items: strings(o.items, 40, 600) })).filter((o) => o.items.length || o.title),
  };
  const language = str(r.language ?? meta.language, 5)?.toLowerCase();
  if (language) resume.language = language;
  const titleSource = (r.titles ?? meta.titles) as Record<string, unknown> | undefined;
  if (titleSource && typeof titleSource === 'object') {
    const titles: Partial<Record<CvSectionId, string>> = {};
    for (const id of SECTION_IDS) {
      const t = str(titleSource[id], 80);
      if (t) titles[id] = t;
    }
    if (Object.keys(titles).length) resume.titles = titles;
  }
  const known = new Set<string>([...SECTION_IDS, ...resume.own.map((o) => o.id)]);
  const order = strings(r.order ?? meta.order, 40, 80).filter((id) => known.has(id));
  if (order.length) resume.order = [...new Set(order)];
  const hidden = strings(r.hidden ?? meta.hidden, 40, 80).filter((id) => known.has(id));
  if (hidden.length) resume.hidden = [...new Set(hidden)];
  return resume;
}

// ---- Reading a CV in parts ---------------------------------------------------------------------------

export const languageOf = (resume: CvResume) => (resume.language && DEFAULT_TITLES[resume.language] ? resume.language : 'en');
export const titleOf = (resume: CvResume, id: CvSectionId) => resume.titles?.[id]?.trim() || DEFAULT_TITLES[languageOf(resume)][id];

/** Whether a built-in section or an own section has anything in it. */
export function hasContent(resume: CvResume, id: string): boolean {
  if (id === 'summary') return Boolean(resume.basics.summary?.trim());
  if ((LIST_IDS as string[]).includes(id)) return (resume[id as ListId] as unknown[]).length > 0;
  return Boolean(resume.own.find((o) => o.id === id)?.items.length);
}

/** Every section in the order it's shown: the person's order first, the rest after in the usual order. */
export function sectionOrder(resume: CvResume): string[] {
  const all = [...SECTION_IDS, ...resume.own.map((o) => o.id)];
  const chosen = (resume.order ?? []).filter((id) => all.includes(id));
  return [...chosen, ...all.filter((id) => !chosen.includes(id))];
}

export const isHidden = (resume: CvResume, id: string) => (resume.hidden ?? []).includes(id);

/** The sections a CV shows: in order, not hidden, with something in them. */
export const shownSections = (resume: CvResume) => sectionOrder(resume).filter((id) => !isHidden(resume, id) && hasContent(resume, id));

/** "Mar 2021" (the month in the CV's own language), or "2021". */
export function formatCvDate(value: CvDate | undefined, language = 'en'): string {
  if (!value) return '';
  const [y, m] = value.split('-').map(Number);
  if (!m) return String(y);
  try {
    return new Intl.DateTimeFormat(language, { month: 'short', year: 'numeric' }).format(new Date(y, m - 1, 15));
  } catch {
    return `${String(m).padStart(2, '0')}/${y}`;
  }
}

/** "Mar 2021 – present", "2013 – 2016", "2016" (only an end), or ''. Ongoing only where an end can be ongoing. */
export function dateRange(start: CvDate | undefined, end: CvDate | undefined, language = 'en', ongoing = true): string {
  const s = formatCvDate(start, language);
  const e = formatCvDate(end, language);
  if (s && e) return s === e ? s : `${s} – ${e}`;
  if (s) return ongoing ? `${s} – ${PRESENT[language] ?? PRESENT.en}` : s;
  return e;
}

const join = (parts: (string | undefined)[], sep = ', ') => parts.map((p) => p?.trim()).filter(Boolean).join(sep);
const bullets = (items: string[]) => items.filter((i) => i.trim()).map((i) => `• ${i.trim()}`);

/** One section's lines, without its heading. */
export function sectionLines(resume: CvResume, id: string): string[] {
  const lang = languageOf(resume);
  switch (id) {
    case 'summary':
      return resume.basics.summary?.trim() ? [resume.basics.summary.trim()] : [];
    case 'work':
      return resume.work.flatMap((w, i) => [
        ...(i ? [''] : []),
        join([w.position, w.name]),
        ...(w.location || w.startDate || w.endDate ? [join([dateRange(w.startDate, w.endDate, lang), w.location], ' · ')] : []),
        ...(w.summary?.trim() ? [w.summary.trim()] : []),
        ...bullets(w.highlights),
      ]);
    case 'education':
      return resume.education.flatMap((e, i) => [
        ...(i ? [''] : []),
        join([join([e.studyType, e.area], ' '), e.institution]),
        ...(e.startDate || e.endDate ? [dateRange(e.startDate, e.endDate, lang, false)] : []),
        ...(e.score ? [e.score] : []),
        ...(e.courses?.length ? [e.courses.join(', ')] : []),
      ]);
    case 'skills': {
      const grouped = resume.skills.filter((s) => s.keywords?.length);
      const plain = resume.skills.filter((s) => !s.keywords?.length);
      return [...grouped.map((s) => `${s.name ? `${s.name}: ` : ''}${s.keywords!.join(', ')}${s.level ? ` (${s.level})` : ''}`), ...(plain.length ? [plain.map((s) => (s.level ? `${s.name} (${s.level})` : s.name)).join(', ')] : [])];
    }
    case 'languages':
      return resume.languages.length ? [resume.languages.map((l) => (l.fluency ? `${l.language} (${l.fluency})` : l.language)).join(', ')] : [];
    case 'certificates':
      return resume.certificates.map((c) => join([c.name, c.issuer, formatCvDate(c.date, lang)]));
    case 'projects':
      return resume.projects.flatMap((p, i) => [
        ...(i ? [''] : []),
        join([p.name, dateRange(p.startDate, p.endDate, lang)], ' · '),
        ...(p.description?.trim() ? [p.description.trim()] : []),
        ...bullets(p.highlights),
        ...(p.keywords?.length ? [p.keywords.join(', ')] : []),
      ]);
    case 'volunteer':
      return resume.volunteer.flatMap((v, i) => [
        ...(i ? [''] : []),
        join([v.position, v.organization]),
        ...(v.startDate || v.endDate ? [dateRange(v.startDate, v.endDate, lang)] : []),
        ...(v.summary?.trim() ? [v.summary.trim()] : []),
        ...bullets(v.highlights),
      ]);
    case 'awards':
      return resume.awards.flatMap((a) => [join([a.title, a.awarder, formatCvDate(a.date, lang)]), ...(a.summary?.trim() ? [a.summary.trim()] : [])]);
    case 'publications':
      return resume.publications.flatMap((p) => [join([p.name, p.publisher, formatCvDate(p.releaseDate, lang)]), ...(p.summary?.trim() ? [p.summary.trim()] : [])]);
    case 'interests':
      return resume.interests.length ? [resume.interests.map((i) => (i.keywords?.length ? `${i.name} (${i.keywords.join(', ')})` : i.name)).join(', ')] : [];
    case 'references':
      return resume.references.map((r) => join([r.name, r.reference], ': '));
    default: {
      const own = resume.own.find((o) => o.id === id);
      return own ? bullets(own.items) : [];
    }
  }
}

export const headingOf = (resume: CvResume, id: string) => ((SECTION_IDS as string[]).includes(id) ? titleOf(resume, id as CvSectionId) : resume.own.find((o) => o.id === id)?.title || 'More');

/**
 * The CV as plain text: the name, the headline and contact details, then each shown section under its heading,
 * dates on a line of their own and points as "• …". Written so the CV check and the programs it stands for
 * read it well; the Career coach and matching read it too.
 */
export function resumeText(resume: CvResume): string {
  const b = resume.basics;
  const place = join([b.location?.city, b.location?.region]);
  const contact = join([b.email, b.phone, place, b.url, ...(b.profiles ?? []).map((p) => p.url ?? (p.username ? `${p.network}: ${p.username}` : undefined))], ' · ');
  const head = [b.name, b.label, contact].filter((x) => x?.trim()) as string[];
  const sections = shownSections(resume).map((id) => [headingOf(resume, id), ...sectionLines(resume, id)].join('\n'));
  return [head.join('\n'), ...sections].filter((x) => x.trim()).join('\n\n').trim();
}

// ---- JSON Resume files --------------------------------------------------------------------------------

const withoutIds = <T extends { id: string }>(items: T[]) => items.map(({ id: _id, ...rest }) => rest);

/** A JSON Resume document (v1.0.0), with LiferOS's own sections, headings and order kept in `meta.liferos`. */
export function toJsonResume(resume: CvResume, lastModified = new Date().toISOString()): Record<string, unknown> {
  return {
    $schema: 'https://raw.githubusercontent.com/jsonresume/resume-schema/v1.0.0/schema.json',
    basics: resume.basics,
    work: withoutIds(resume.work),
    volunteer: withoutIds(resume.volunteer),
    education: withoutIds(resume.education),
    awards: withoutIds(resume.awards),
    certificates: withoutIds(resume.certificates),
    publications: withoutIds(resume.publications),
    skills: withoutIds(resume.skills),
    languages: withoutIds(resume.languages),
    interests: withoutIds(resume.interests),
    references: withoutIds(resume.references),
    projects: withoutIds(resume.projects),
    meta: {
      version: 'v1.0.0',
      lastModified,
      liferos: {
        ...(resume.language ? { language: resume.language } : {}),
        ...(resume.titles ? { titles: resume.titles } : {}),
        ...(resume.order ? { order: resume.order } : {}),
        ...(resume.hidden ? { hidden: resume.hidden } : {}),
        ...(resume.own.length ? { own: resume.own.map(({ title, items, id }) => ({ id, title, items })) } : {}),
      },
    },
  };
}

/** Whether something read from a .json file looks like a JSON Resume (its own parts, not just any JSON). */
export const looksLikeJsonResume = (data: unknown): boolean =>
  Boolean(data) && typeof data === 'object' && !Array.isArray(data) && ['basics', 'work', 'education', 'skills'].some((k) => k in (data as Record<string, unknown>));

// ---- CVs on a profile ---------------------------------------------------------------------------------

/** The main CV: the one marked, else the first. */
export const mainCvOf = <T extends Pick<JobCv, 'main'>>(cvs: T[]): T | undefined => cvs.find((c) => c.main) ?? cvs[0];

/** Marks one CV the main one (and no other). */
export const withMain = (cvs: JobCv[], id: string): JobCv[] => cvs.map((c) => ({ ...c, main: c.id === id ? true : undefined }));

/** A CV with its text made from its parts (when it has parts). */
export const withTextFromParts = <T extends Pick<JobCv, 'text' | 'resume'>>(cv: T): T => (cv.resume ? { ...cv, text: resumeText(cv.resume) } : cv);

/** A new section of the person's own. */
export const newOwnSection = (title: string): CvOwnSection => ({ id: partId('own'), title, items: [] });
