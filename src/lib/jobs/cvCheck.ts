import type { CvFileFacts } from '../../types/crm';
import { skillLabel, skillsInText } from './skills';
import { headingKindOf } from './cvSections';
import { RANGE, RANGES, monthsOf, readRange } from './cvDates';

/**
 * The CV check: a score out of 100 for how well a CV gets through the
 * programs employers read CVs with (applicant tracking systems) and through
 * the person who reads it next. Rules only, no AI, instant, and every point
 * comes with its reason, like the job match.
 *
 * Four parts, LiferOS's own weights (shown to the person):
 *   - Can a machine read it ........ 30
 *   - The job's skills and words ... 35 (only against a job)
 *   - Results and numbers .......... 20
 *   - Shape and length ............. 15
 * Each check has its share of its part. A check that can't be done (a pasted
 * CV has no layout to look at, some checks read English only, no job) is left
 * out, and the checks that were done share the 100, so unknown never counts
 * against a CV. 75 and up is ready; under 60 needs work. A PDF in columns on
 * every page is held below 75, since a program may scramble all of it.
 */

export type CvCheckPartId = 'read' | 'job' | 'results' | 'shape';

export interface CvCheckItem {
  id: string;
  part: CvCheckPartId;
  title: string;
  /** 0–1, or null when it couldn't be checked. Info-only checks have weight 0. */
  value: number | null;
  /** Its weight inside its part. */
  weight: number;
  /** What was found, in plain words. */
  reason: string;
  /** What to do about it, when there's something to do. */
  fix?: string;
  /** Lines or words it's about (quoted lines, missing words). */
  examples?: string[];
  /** Skills the job asks for that the CV doesn't name (freehire's names, for "Add to your skills"). */
  skills?: string[];
  /** How many points of the 100 it could still add. */
  worth: number;
}

export interface CvCheckPart {
  id: CvCheckPartId;
  label: string;
  /** Its share of the 100 in this check (0 when left out). */
  weight: number;
  /** Points it earned of its weight. */
  earned: number;
  checked: boolean;
}

export type CvCheckLevel = 'ready' | 'close' | 'work';

export interface CvCheck {
  /** 0–100. */
  score: number;
  level: CvCheckLevel;
  parts: CvCheckPart[];
  checks: CvCheckItem[];
  /** The checks worth fixing, most points first. */
  toFix: CvCheckItem[];
  /** Whether the CV reads as English (some checks need that). */
  english: boolean;
  words: number;
  roles: number;
  points: number;
  /** Whether there was text to check at all. */
  readable: boolean;
  /** Against a job. */
  forJob: boolean;
}

export interface CvCheckJob {
  title?: string;
  description?: string;
  /** Skills it asks for, as freehire's slugs ("stakeholder-management") or names ("Stakeholder management"). */
  skills?: string[];
}

export const CV_PARTS: { id: CvCheckPartId; label: string; weight: number; hint: string }[] = [
  { id: 'read', label: 'Can a machine read it', weight: 30, hint: 'Text a program can read, sections it knows, no columns or tables.' },
  { id: 'job', label: 'The job’s skills and words', weight: 35, hint: 'What the posting asks for, found in your CV.' },
  { id: 'results', label: 'Results and numbers', weight: 20, hint: 'Points that say what you did and what came of it.' },
  { id: 'shape', label: 'Shape and length', weight: 15, hint: 'Contact details, length, points per job.' },
];

export const READY_FROM = 75;
export const WORK_UNDER = 60;

export const levelOf = (score: number): CvCheckLevel => (score >= READY_FROM ? 'ready' : score >= WORK_UNDER ? 'close' : 'work');
export const LEVEL_LABEL: Record<CvCheckLevel, string> = { ready: 'Ready to send', close: 'Nearly there', work: 'Needs work' };

// ---- Reading the text --------------------------------------------------------------------------------

interface Span {
  /** Months since year 0, start and end. */
  from: number;
  to: number;
  line: string;
}

/** The date range a line names, as months; a missing month counts the whole year. */
function spanOf(line: string, nowMonths: number): Span | null {
  const r = readRange(line);
  if (!r) return null;
  const from = monthsOf(r.start);
  const to = r.end ? monthsOf(r.end, true) : nowMonths;
  return to >= from ? { from, to, line } : null;
}

const BULLET = /^\s*(?:[•●▪■◦○‣∙·\-–—*►▶✓✔➢❖]|\d{1,2}[.)])\s+/;

/** The check's own sections: Experience, Education, Skills, Summary, or another one it knows. */
function headingKind(line: string): string | null {
  const kind = headingKindOf(line);
  if (!kind) return null;
  return kind === 'work' ? 'experience' : kind === 'summary' || kind === 'education' || kind === 'skills' ? kind : 'other';
}

interface Role {
  line: string;
  span: Span | null;
  points: string[];
}

interface Reading {
  lines: string[];
  sections: Set<string>;
  roles: Role[];
  points: string[];
  spans: Span[];
}

function read(text: string, nowMonths: number): Reading {
  const lines = text.split(/\n/).map((l) => l.trim()).filter(Boolean);
  const sections = new Set<string>();
  const roles: Role[] = [];
  const spans: Span[] = [];
  const anyBullets = lines.some((l) => BULLET.test(l));
  // Without an Experience heading, jobs are found by their dates wherever they are (but not in Education).
  const experienceHeading = lines.some((l) => headingKind(l) === 'experience');
  let section: string | null = null;
  let role: Role | null = null;
  let lastWasPoint = false;
  /** The last plain line in Experience: a job's title or employer, written before its dates. */
  let lastPlain: string | null = null;

  for (const line of lines) {
    const kind = headingKind(line);
    if (kind) {
      sections.add(kind);
      section = kind;
      role = null;
      lastWasPoint = false;
      lastPlain = null;
      continue;
    }
    const span = spanOf(line, nowMonths);
    if (span) spans.push(span);
    const inExperience = section === 'experience' || (!experienceHeading && section !== 'education' && section !== 'skills' && (span !== null || role !== null));
    if (!inExperience) {
      lastWasPoint = false;
      lastPlain = line;
      continue;
    }
    if (span) {
      // "Mar 2021 – present" alone on its line: the job is the line before it.
      const onlyDates = line.replace(RANGE, '').replace(/[\s|,·•–—-]+/g, '').length < 4;
      role = { line: onlyDates && lastPlain ? `${lastPlain}, ${line}` : line, span, points: [] };
      roles.push(role);
      lastWasPoint = false;
      lastPlain = null;
      continue;
    }
    if (!role) {
      // Points in Experience with no dates anywhere before them still count as points.
      if (BULLET.test(line)) {
        role = { line: lastPlain ?? 'Experience', span: null, points: [] };
        roles.push(role);
      } else {
        lastPlain = line;
        continue;
      }
    }
    if (BULLET.test(line)) {
      role.points.push(line.replace(BULLET, '').trim());
      lastWasPoint = true;
    } else if (lastWasPoint && /^[a-zåäöæøüéèà(]/.test(line)) {
      // A point that wrapped onto the next line.
      role.points[role.points.length - 1] += ` ${line}`;
    } else if (!anyBullets && line.length > 15) {
      // CVs written in sentences: each long line under a role is a point.
      role.points.push(line);
      lastWasPoint = true;
    } else {
      lastWasPoint = false;
      lastPlain = line;
    }
  }
  return { lines, sections, roles, points: roles.flatMap((r) => r.points), spans };
}

// ---- English-only word lists -------------------------------------------------------------------------

const EN_STOP = new Set(['the', 'and', 'of', 'to', 'in', 'for', 'with', 'on', 'at', 'by', 'from', 'as', 'an', 'my', 'our', 'is', 'was', 'were', 'that', 'this']);
const OTHER_STOP = new Set(['och', 'att', 'med', 'för', 'som', 'jag', 'og', 'af', 'til', 'der', 'det', 'und', 'die', 'mit', 'für', 'ich', 'het', 'van', 'een', 'voor', 'les', 'des', 'et', 'pour', 'avec', 'los', 'del', 'con', 'para', 'por']);

const VERB_STEMS = [
  'achieve', 'acquire', 'adapt', 'administer', 'advise', 'analyse', 'analyze', 'architect', 'arrange', 'assess', 'audit', 'automate', 'boost', 'brief', 'budget', 'build', 'built', 'champion', 'chair', 'close', 'closed',
  'coach', 'collaborate', 'complete', 'conduct', 'consolidate', 'construct', 'consult', 'contribute', 'control', 'convert', 'coordinate', 'create', 'cut', 'decrease', 'define', 'deliver', 'deploy', 'design', 'develop',
  'devise', 'digitise', 'digitize', 'direct', 'double', 'draft', 'drive', 'drove', 'earn', 'educate', 'eliminate', 'enable', 'engineer', 'enhance', 'establish', 'evaluate', 'exceed', 'execute', 'expand', 'facilitate',
  'forecast', 'form', 'found', 'founded', 'generate', 'grew', 'grow', 'guide', 'halve', 'handle', 'head', 'help', 'hire', 'identify', 'implement', 'improve', 'increase', 'influence', 'initiate', 'innovate', 'install',
  'integrate', 'introduce', 'invent', 'investigate', 'launch', 'lead', 'led', 'lower', 'maintain', 'manage', 'map', 'market', 'maximise', 'maximize', 'mentor', 'merge', 'migrate', 'minimise', 'minimize', 'model',
  'modernise', 'modernize', 'monitor', 'motivate', 'negotiate', 'onboard', 'open', 'operate', 'optimise', 'optimize', 'orchestrate', 'organise', 'organize', 'outperform', 'oversee', 'oversaw', 'own', 'partner',
  'pilot', 'pioneer', 'plan', 'prepare', 'present', 'prioritise', 'prioritize', 'produce', 'program', 'programme', 'promote', 'propose', 'prospect', 'prototype', 'publish', 'raise', 'ran', 'rebuild', 'recruit',
  'redesign', 'reduce', 'refactor', 'regain', 'reorganise', 'reorganize', 'replace', 'report', 'research', 'resolve', 'restructure', 'retain', 'revamp', 'review', 'revitalise', 'revitalize', 'run', 'save', 'scale',
  'schedule', 'secure', 'sell', 'sold', 'set', 'shape', 'ship', 'simplify', 'solve', 'source', 'spearhead', 'standardise', 'standardize', 'start', 'steer', 'streamline', 'strengthen', 'supervise', 'support',
  'take', 'took', 'target', 'teach', 'taught', 'test', 'train', 'transform', 'translate', 'triple', 'turn', 'unify', 'update', 'upgrade', 'win', 'won', 'write', 'wrote', 'made', 'make', 'brought', 'bring', 'began',
  'begin', 'held', 'hold', 'kept', 'keep', 'met', 'meet', 'gave', 'give', 'won', 'deliver', 'served', 'serve', 'handled',
];
const VERBS = new Set(VERB_STEMS);
const isDoingWord = (word: string) => {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (w.length < 2) return false;
  if (VERBS.has(w)) return true;
  const stems = [w.replace(/ied$/, 'y'), w.replace(/ed$/, ''), w.replace(/d$/, ''), w.replace(/ing$/, ''), w.replace(/ing$/, 'e'), w.replace(/es$/, ''), w.replace(/s$/, ''), w.replace(/(.)\1ed$/, '$1')];
  return stems.some((s) => VERBS.has(s));
};
const stemOf = (word: string) => {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  for (const s of [w, w.replace(/ied$/, 'y'), w.replace(/(.)\1ed$/, '$1'), w.replace(/ed$/, ''), w.replace(/d$/, ''), w.replace(/ing$/, 'e'), w.replace(/ing$/, ''), w.replace(/es$/, ''), w.replace(/s$/, '')]) if (VERBS.has(s)) return s;
  return w;
};

const WEAK_OPENING = /^(?:i\s+(?:was\s+)?)?(responsible for|was responsible|in charge of|duties (?:included|include)|tasks (?:included|include)|worked on|worked with|helped(?: with| to)?|assisted (?:with|in)|involved in|participated in|tasked with|took part in)\b/i;
const EMPTY_PHRASES = [
  'team player', 'hard-working', 'hardworking', 'hard working', 'go-getter', 'self-starter', 'self starter', 'detail-oriented', 'detail oriented', 'results-driven', 'results driven', 'results-oriented',
  'think outside the box', 'proven track record', 'excellent communication skills', 'strong communication skills', 'passionate about', 'dynamic individual', 'synergy', 'go the extra mile', 'fast learner', 'quick learner',
];
const FIRST_PERSON = /\b(i|my|me|myself)\b/gi;

const GENERIC_WORDS = new Set([
  'experience', 'team', 'teams', 'work', 'working', 'company', 'role', 'roles', 'years', 'year', 'ability', 'strong', 'skills', 'skill', 'position', 'candidate', 'join', 'opportunity', 'business', 'within', 'across',
  'including', 'help', 'make', 'what', 'will', 'your', 'you', 'our', 'their', 'they', 'about', 'more', 'other', 'such', 'well', 'also', 'into', 'over', 'than', 'that', 'this', 'these', 'those', 'with', 'from', 'have',
  'has', 'are', 'and', 'the', 'for', 'who', 'all', 'can', 'new', 'best', 'great', 'good', 'very', 'like', 'every', 'each', 'both', 'based', 'level', 'high', 'must', 'should', 'would', 'could', 'apply', 'benefits',
  'salary', 'offer', 'office', 'remote', 'hybrid', 'location', 'please', 'required', 'requirements', 'preferred', 'plus', 'bonus', 'equal', 'employer', 'employment', 'diversity', 'people', 'world', 'mission',
  'culture', 'environment', 'responsibilities', 'qualifications', 'looking', 'need', 'want', 'day', 'days', 'time', 'full', 'part', 'help', 'support', 'ensure', 'drive', 'deliver', 'build', 'lead', 'manage',
  'knowledge', 'understanding', 'excellent', 'proven', 'track', 'record', 'related', 'relevant', 'field', 'fast', 'paced', 'growing', 'growth', 'make', 'impact', 'love', 'passion', 'passionate', 'hiring', 'process',
]);
const JOB_STOP = new Set([...EN_STOP, ...OTHER_STOP, 'are', 'be', 'or', 'we', 'us', 'it', 'its', 'if', 'not', 'no', 'so', 'do', 'any', 'how', 'why', 'when', 'where', 'which', 'one', 'two', 'per', 'via', 'etc']);

const tokens = (text: string) => text.toLowerCase().match(/[a-zà-ÿ][a-zà-ÿ0-9+#/-]*[a-zà-ÿ0-9+#]|[a-zà-ÿ]/g) ?? [];
const meaningful = (w: string) => w.length >= 4 && !JOB_STOP.has(w) && !GENERIC_WORDS.has(w) && !/^\d/.test(w);

/** The words a posting keeps coming back to (twice or more), pairs of words first. */
function postingWords(description: string, skip: Set<string>, max = 12): string[] {
  const all = tokens(description);
  const counts = new Map<string, number>();
  for (let i = 0; i < all.length; i++) {
    const w = all[i];
    if (meaningful(w)) counts.set(w, (counts.get(w) ?? 0) + 1);
    const next = all[i + 1];
    if (next && meaningful(w) && meaningful(next)) {
      const pair = `${w} ${next}`;
      counts.set(pair, (counts.get(pair) ?? 0) + 1);
    }
  }
  const ranked = [...counts.entries()]
    .filter(([w, n]) => n >= 2 && !skip.has(w))
    .sort((a, b) => b[1] - a[1] || (b[0].includes(' ') ? 1 : 0) - (a[0].includes(' ') ? 1 : 0));
  const picked: string[] = [];
  for (const [w] of ranked) {
    // A pair that's picked covers its words; a word that's picked makes a pair with it say little more.
    if (picked.some((p) => p.includes(' ') && p.split(' ').includes(w))) continue;
    if (w.includes(' ') && w.split(' ').every((part) => picked.includes(part))) continue;
    picked.push(w);
    if (picked.length >= max) break;
  }
  return picked;
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Whether a text has a word or phrase as whole words (a plural counts). */
const hasWords = (lowerText: string, phrase: string) => new RegExp(`(^|[^a-zà-ÿ0-9])${escapeRegExp(phrase)}(s|es)?([^a-zà-ÿ0-9]|$)`).test(lowerText);

const toSlug = (s: string) =>
  s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9+#./]+/g, '-')
    .replace(/\//g, '-')
    .replace(/^-+|-+$/g, '');

const YEARS_ONLY = /\b(19[5-9]\d|20[0-3]\d)\b/g;
const hasNumber = (point: string) => /\d/.test(point.replace(RANGES, '').replace(YEARS_ONLY, ''));
const quote = (s: string, max = 90) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;
const months = (n: number) => (n >= 24 ? `${Math.round(n / 12)} years` : plural(n, 'month'));
const monthName = (m: number) => `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m % 12]} ${Math.floor(m / 12)}`;

// ---- The check ---------------------------------------------------------------------------------------

export interface CvCheckInput {
  text: string;
  /** What LiferOS saw in the file it came from, if it was imported. */
  file?: CvFileFacts;
  job?: CvCheckJob;
  today?: Date;
}

/** Whether what was seen in the file still describes this text (it was edited a lot since: then it doesn't). */
export function factsStillApply(file: CvFileFacts | undefined, text: string): CvFileFacts | undefined {
  if (!file) return undefined;
  if (!file.textLength) return file;
  const ratio = text.length / file.textLength;
  return ratio > 0.6 && ratio < 1.6 ? file : undefined;
}

export function checkCv({ text, file, job, today = new Date() }: CvCheckInput): CvCheck {
  const nowMonths = today.getFullYear() * 12 + today.getMonth();
  const clean = text.replace(/\r\n?/g, '\n');
  const wordList = clean.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
  const words = wordList.length;
  const facts = factsStillApply(file, clean);
  const checks: Omit<CvCheckItem, 'worth'>[] = [];
  const add = (c: Omit<CvCheckItem, 'worth'>) => checks.push(c);

  if (clean.replace(/\s+/g, '').length < 200) {
    const reason = facts?.kind === 'pdf' ? 'Almost no text could be read from this PDF. It’s probably a scan or a picture of a CV, which these programs can’t read at all.' : 'There’s almost no text in this CV.';
    const item: CvCheckItem = { id: 'text', part: 'read', title: 'There’s text to read', value: 0, weight: 1, reason, fix: 'Export your CV from Word, Google Docs or Pages as a PDF with real text, or paste its text here.', worth: 100 };
    return { score: 0, level: 'work', parts: CV_PARTS.map((p) => ({ id: p.id, label: p.label, weight: p.id === 'read' ? 100 : 0, earned: 0, checked: p.id === 'read' })), checks: [item], toFix: [item], english: false, words, roles: 0, points: 0, readable: false, forJob: Boolean(job) };
  }

  const r = read(clean, nowMonths);
  const lower = clean.toLowerCase();
  const all = tokens(clean);
  const en = all.filter((w) => EN_STOP.has(w)).length;
  const other = all.filter((w) => OTHER_STOP.has(w)).length;
  const english = en >= Math.max(3, all.length * 0.02) && en >= other;
  const englishNote = 'This check reads English only, and this CV doesn’t read as English, so it was left out.';
  const noPoints = 'LiferOS found no points under your jobs to read, so it was left out (see “Points under each job”).';

  // ---- Can a machine read it (30) ----
  const odd = (clean.match(/[-�]|\(cid:\d+\)/g) ?? []).length;
  add({
    id: 'characters',
    part: 'read',
    title: 'Letters a program can read',
    value: odd === 0 ? 1 : odd <= 3 ? 0.6 : 0,
    weight: 8,
    reason: odd === 0 ? 'Every character came out as a normal letter or sign.' : `${plural(odd, 'character')} came out as unreadable symbols. Icons from icon fonts and some fancy fonts do this; a program reading your CV sees nonsense there.`,
    fix: odd ? 'Replace icons (phone, email, location symbols) with plain words, and use a common font.' : undefined,
  });

  const has = (kind: string) => r.sections.has(kind);
  const named = ['experience', 'education', 'skills'].filter(has);
  const missingNames = [!has('experience') && 'Experience', !has('education') && 'Education', !has('skills') && 'Skills'].filter(Boolean) as string[];
  add({
    id: 'sections',
    part: 'read',
    title: 'Section names programs know',
    value: (has('experience') ? 0.5 : 0) + (has('education') ? 0.25 : 0) + (has('skills') ? 0.25 : 0),
    weight: 10,
    reason: named.length === 3 ? 'It has Experience, Education and Skills under names these programs look for.' : `LiferOS couldn’t find a heading for ${missingNames.join(', ')}. Programs file what they read under headings like these, and miss what sits under a heading they don’t know.`,
    fix: missingNames.length ? `Give each section a plain heading on its own line: “${missingNames.join('”, “')}”. A creative name (“Where I’ve been”) isn’t read as one.` : undefined,
  });

  if (facts?.kind === 'pdf' && facts.pages) {
    const cols = facts.columnPages ?? 0;
    add({
      id: 'columns',
      part: 'read',
      title: 'One column',
      value: cols === 0 ? 1 : cols < facts.pages ? 0.4 : 0,
      weight: 8,
      reason:
        cols === 0
          ? 'The text runs in one column, so it’s read in the right order.'
          : `On ${cols === facts.pages ? (facts.pages === 1 ? 'its page' : 'every page') : plural(cols, 'page')} the text sits side by side in columns or a table. Many programs read straight across, mixing the two sides together.${cols === facts.pages ? ' Until it’s one column it can’t be ready to send, however good the rest is: mixed-up text spoils everything else.' : ''}`,
      fix: cols ? 'Use a one-column layout. Put skills and contact details in their own sections above or below, not in a side column.' : undefined,
    });
  } else {
    add({ id: 'columns', part: 'read', title: 'One column', value: null, weight: 8, reason: facts ? 'Only a PDF shows where text sits on the page.' : 'Pasted text has no layout to look at. Import the PDF you send for this check.' });
  }
  if (facts?.kind === 'docx') {
    const tables = facts.tables ?? 0;
    add({
      id: 'tables',
      part: 'read',
      title: 'No tables',
      value: tables === 0 ? 1 : 0,
      weight: 4,
      reason: tables === 0 ? 'No tables in the Word file.' : `The Word file has ${plural(tables, 'table')}. Many programs skip text in tables or read it out of order.`,
      fix: tables ? 'Turn tables into plain lines: headings, then points.' : undefined,
    });
  }

  // ---- The job's skills and words (35) ----
  if (job) {
    const asked = [...new Set((job.skills ?? []).map(toSlug).filter(Boolean))];
    if (asked.length) {
      const found = new Set(skillsInText(clean, asked));
      const missing = asked.filter((s) => !found.has(s));
      const need = Math.min(asked.length, 8);
      add({
        id: 'job-skills',
        part: 'job',
        title: 'The skills the job asks for',
        value: Math.min(1, found.size / need),
        weight: 20,
        reason: `Your CV names ${found.size} of the ${plural(asked.length, 'skill')} the posting asks for${found.size ? ` (${[...found].slice(0, 5).map(skillLabel).join(', ')}${found.size > 5 ? '…' : ''})` : ''}.${asked.length > 8 ? ' Nobody needs all of them; 8 count in full.' : ''}`,
        fix: missing.length ? 'Name the ones you really have in your skills and in the points where you used them. Programs look for the words themselves.' : undefined,
        examples: missing.slice(0, 10).map(skillLabel),
        skills: missing.map(skillLabel),
      });
    } else {
      add({ id: 'job-skills', part: 'job', title: 'The skills the job asks for', value: null, weight: 20, reason: 'The posting doesn’t list its skills.' });
    }

    const titleWords = tokens(job.title ?? '').filter((w) => w.length > 2 && !JOB_STOP.has(w) && !['senior', 'junior', 'lead', 'head', 'principal', 'staff', 'remote', 'hybrid', 'intern', 'mid', 'level'].includes(w));
    const uniqueTitle = [...new Set(titleWords)];
    if (uniqueTitle.length) {
      const inCv = uniqueTitle.filter((w) => hasWords(lower, w));
      add({
        id: 'job-title',
        part: 'job',
        title: 'The job’s title',
        value: inCv.length / uniqueTitle.length,
        weight: 5,
        reason: inCv.length === uniqueTitle.length ? `Your CV uses the words of the title “${job.title}”.` : `Of the title “${job.title}”, your CV ${inCv.length ? `has “${inCv.join('”, “')}” but not` : 'doesn’t have'} “${uniqueTitle.filter((w) => !inCv.includes(w)).join('”, “')}”.`,
        fix: inCv.length < uniqueTitle.length ? 'If it’s true of you, say it in your headline or summary in the posting’s own words (“Customer success manager”, not only “Client partner”).' : undefined,
      });
    }

    if (job.description && job.description.length > 200) {
      const skip = new Set<string>([...asked.map((s) => s.replace(/-/g, ' ')), ...uniqueTitle]);
      const wanted = postingWords(job.description, skip);
      if (wanted.length >= 3) {
        const inCv = wanted.filter((w) => hasWords(lower, w));
        const missing = wanted.filter((w) => !inCv.includes(w));
        add({
          id: 'job-words',
          part: 'job',
          title: 'Words the posting keeps using',
          value: inCv.length / wanted.length,
          weight: 10,
          reason: `The posting comes back to ${plural(wanted.length, 'word')} or phrase${wanted.length === 1 ? '' : 's'} again and again; your CV has ${inCv.length} of them.`,
          fix: missing.length ? 'Where these are true of your work, use the same words. Don’t add any that aren’t.' : undefined,
          examples: missing,
        });
      }
    }
  }

  // ---- Results and numbers (20) ----
  const points = r.points;
  if (points.length) {
    const withNumbers = points.filter(hasNumber);
    const share = withNumbers.length / points.length;
    add({
      id: 'numbers',
      part: 'results',
      title: 'Points with a number',
      value: Math.min(1, share / 0.6),
      weight: 7,
      reason: `${withNumbers.length} of your ${plural(points.length, 'point')} ${withNumbers.length === 1 ? 'has' : 'have'} a number (how much, how many, how fast). About 6 in 10 is a good aim.`,
      fix: share < 0.6 ? 'Add the real number where you have it: people led, money saved or won, time cut, customers, growth in %. Never guess one.' : undefined,
      examples: share < 0.6 ? points.filter((p) => !hasNumber(p)).slice(0, 3).map((p) => quote(p)) : undefined,
    });
  } else {
    add({ id: 'numbers', part: 'results', title: 'Points with a number', value: null, weight: 7, reason: noPoints });
  }

  if (english && points.length) {
    const firstWords = points.map((p) => p.split(/\s+/)[0] ?? '');
    // "Helped with…" opens with a verb, but it's a duty, not what you did.
    const opensWell = (p: string) => isDoingWord(p.split(/\s+/)[0] ?? '') && !WEAK_OPENING.test(p);
    const doing = points.filter(opensWell).length;
    const share = doing / points.length;
    add({
      id: 'doing-words',
      part: 'results',
      title: 'Points that start with what you did',
      value: Math.min(1, share / 0.7),
      weight: 5,
      reason: `${doing} of your ${plural(points.length, 'point')} ${doing === 1 ? 'opens' : 'open'} with a doing word (“Led”, “Built”, “Cut”).`,
      fix: share < 0.7 ? 'Start each point with what you did, then what came of it: “Cut onboarding from 6 weeks to 3 by…”.' : undefined,
      examples: share < 0.7 ? points.filter((p) => !opensWell(p)).slice(0, 3).map((p) => quote(p)) : undefined,
    });

    const weak = points.filter((p) => WEAK_OPENING.test(p));
    add({
      id: 'weak-openings',
      part: 'results',
      title: 'No “responsible for”',
      value: weak.length === 0 ? 1 : weak.length <= 2 ? 0.5 : 0,
      weight: 3,
      reason: weak.length === 0 ? 'No point opens with “responsible for”, “helped with” or the like.' : `${plural(weak.length, 'point')} open${weak.length === 1 ? 's' : ''} with a duty (“responsible for”, “worked on”, “helped with”) instead of what you did.`,
      fix: weak.length ? 'Say what you did and what came of it: “Responsible for the Nordic accounts” becomes “Grew the Nordic accounts from 12 to 30”.' : undefined,
      examples: weak.slice(0, 3).map((p) => quote(p)),
    });

    const counts = new Map<string, number>();
    for (const w of firstWords) if (isDoingWord(w)) counts.set(stemOf(w), (counts.get(stemOf(w)) ?? 0) + 1);
    const limit = points.length > 20 ? 3 : 2;
    const repeated = [...counts.entries()].filter(([, n]) => n > limit).sort((a, b) => b[1] - a[1]);
    add({
      id: 'repeated',
      part: 'results',
      title: 'Different doing words',
      value: repeated.length === 0 ? 1 : repeated.length === 1 ? 0.5 : 0,
      weight: 2,
      reason: repeated.length === 0 ? 'No doing word opens more than a couple of points.' : `Some points open with the same word again and again: ${repeated.map(([w, n]) => `“${w}” ${n} times`).join(', ')}.`,
      fix: repeated.length ? 'Vary them with the word that says it best: led, built, ran, grew, cut, won, launched.' : undefined,
    });
  } else if (points.length) {
    for (const [id, title, weight] of [['doing-words', 'Points that start with what you did', 5], ['weak-openings', 'No “responsible for”', 3], ['repeated', 'Different doing words', 2]] as const) add({ id, part: 'results', title, value: null, weight, reason: englishNote });
  } else {
    for (const [id, title, weight] of [['doing-words', 'Points that start with what you did', 5], ['weak-openings', 'No “responsible for”', 3], ['repeated', 'Different doing words', 2]] as const) add({ id, part: 'results', title, value: null, weight, reason: noPoints });
  }

  if (english) {
    const found = EMPTY_PHRASES.filter((p) => lower.includes(p));
    add({
      id: 'empty-phrases',
      part: 'results',
      title: 'No empty phrases',
      value: found.length === 0 ? 1 : found.length <= 2 ? 0.5 : 0,
      weight: 3,
      reason: found.length === 0 ? 'No phrases that every CV says (“team player”, “results-driven”).' : `It says ${found.map((p) => `“${p}”`).join(', ')}. Every CV says these, so readers skip them.`,
      fix: found.length ? 'Show it instead: one point where the result proves it says more than the word.' : undefined,
    });
  } else {
    add({ id: 'empty-phrases', part: 'results', title: 'No empty phrases', value: null, weight: 3, reason: englishNote });
  }

  // ---- Shape and length (15) ----
  const email = /[\w.+-]+@[\w-]+\.[\w.-]+/.test(clean);
  const phone = /(?:\+\s?\d|\b0\d|\(\d)[\d\s().-]{6,}\d/.test(clean.replace(RANGES, ''));
  const link = /linkedin\.com|github\.com|https?:\/\/|www\./i.test(clean);
  const contactMissing = [!email && 'an email address', !phone && 'a phone number'].filter(Boolean) as string[];
  add({
    id: 'contact',
    part: 'shape',
    title: 'Contact details',
    value: (email ? 0.5 : 0) + (phone ? 0.4 : 0) + (link ? 0.1 : 0),
    weight: 4,
    reason: contactMissing.length ? `LiferOS couldn’t find ${contactMissing.join(' or ')} in it.` : `It has an email address and a phone number${link ? ' and a link' : ''}.`,
    fix: contactMissing.length ? `Put ${contactMissing.join(' and ')} at the top, as plain text (not in a header, a picture or an icon).` : !link ? 'A link to your LinkedIn profile or your work helps too.' : undefined,
  });

  const earliest = r.spans.length ? Math.min(...r.spans.map((s) => s.from)) : null;
  const career = earliest !== null ? nowMonths - earliest : 0;
  const longCareer = career >= 15 * 12;
  const upper = longCareer ? 1100 : 800;
  const lengthValue = words < 400 ? words / 400 : words > upper ? Math.max(0, 1 - (words - upper) / upper) : 1;
  add({
    id: 'length',
    part: 'shape',
    title: 'Length',
    value: lengthValue,
    weight: 4,
    reason: `${plural(words, 'word')}. About 400 to ${upper.toLocaleString('en-GB')} reads best${longCareer ? ' for a career this long' : ''}.`,
    fix: words < 400 ? 'Add what you achieved in each job; short CVs leave the reader guessing.' : words > upper ? 'Shorten older jobs to a line or two, and cut points that don’t help with the jobs you want.' : undefined,
  });

  const judged = r.roles.filter((x) => x.span).slice(0, 3);
  if (judged.length) {
    const ok = judged.filter((x) => x.points.length >= 3 && x.points.length <= 6);
    const off = judged.filter((x) => !(x.points.length >= 3 && x.points.length <= 6));
    add({
      id: 'points-per-job',
      part: 'shape',
      title: 'Points under each job',
      value: ok.length / judged.length,
      weight: 3,
      reason: off.length === 0 ? `Your ${judged.length === 1 ? 'latest job has' : `latest ${judged.length} jobs each have`} 3 to 6 points.` : `3 to 6 points under each recent job reads best. ${off.map((x) => `${x.points.length === 0 ? 'None' : x.points.length} under “${quote(x.line, 50)}”`).join('; ')}.`,
      fix: off.some((x) => x.points.length === 0)
        ? 'Put what you did in each job as points (a line each, starting with “•” or “-”) under the job’s line.'
        : off.some((x) => x.points.length < 3)
          ? 'Give each recent job 3 to 6 points: what you did there and what came of it.'
          : off.length
            ? 'Keep the 3 to 6 points that matter most for the jobs you want; older jobs can have fewer.'
            : undefined,
    });
  } else {
    add({
      id: 'points-per-job',
      part: 'shape',
      title: 'Points under each job',
      value: 0,
      weight: 3,
      reason: 'LiferOS couldn’t find your jobs: no lines with dates like “2021 – 2024” or “Mar 2021 – present” under Experience.',
      fix: 'Give each job a line with its dates (“Mar 2021 – present”), then its points.',
    });
  }

  if (facts?.pages) {
    const most = longCareer ? 3 : 2;
    add({
      id: 'pages',
      part: 'shape',
      title: 'Pages',
      value: facts.pages <= most ? 1 : facts.pages === most + 1 ? 0.5 : 0,
      weight: 2,
      reason: `${plural(facts.pages, 'page')}. ${most === 2 ? 'One or two pages' : 'Up to three pages, for a long career,'} is what readers expect.`,
      fix: facts.pages > most ? 'Shorten older jobs and leave out what doesn’t help with the jobs you want.' : undefined,
    });
  }

  if (english && points.length) {
    const firstPerson = points.join(' ').match(FIRST_PERSON)?.length ?? 0;
    add({
      id: 'first-person',
      part: 'shape',
      title: 'Points without “I”',
      value: firstPerson <= 1 ? 1 : firstPerson <= 4 ? 0.5 : 0,
      weight: 2,
      reason: firstPerson <= 1 ? 'Your points don’t keep saying “I” and “my”.' : `Your points say “I”, “my” or “me” ${firstPerson} times. CV points usually leave them out.`,
      fix: firstPerson > 1 ? 'Drop them: “I managed a team of 8” becomes “Managed a team of 8”.' : undefined,
    });
  }

  // Gaps: to explain, never counted against the CV.
  const sorted = [...r.spans].sort((a, b) => a.from - b.from);
  const gaps: string[] = [];
  let reach = sorted[0]?.to ?? 0;
  for (const s of sorted.slice(1)) {
    if (s.from - reach > 6) gaps.push(`${months(s.from - reach - 1)} between ${monthName(reach)} and ${monthName(s.from)}`);
    reach = Math.max(reach, s.to);
  }
  if (sorted.length && nowMonths - reach > 6) gaps.push(`${months(nowMonths - reach)} since ${monthName(reach)}`);
  if (gaps.length) {
    add({
      id: 'gaps',
      part: 'shape',
      title: 'Time between jobs',
      value: null,
      weight: 0,
      reason: `From the dates in it, there’s time with no job named: ${gaps.join('; ')}. That’s not counted against your CV.`,
      fix: 'If there’s a gap, a short line says what it was (studies, family, travel, your own company) so readers don’t guess.',
    });
  }

  // ---- The score ----
  // Each check's weight is its share of its part's (they add up to the part's weight); the checks
  // that were done share the 100, so one left out neither costs nor hands its points to another.
  const done = checks.filter((c) => c.value !== null && c.weight > 0);
  const scale = 100 / (done.reduce((n, c) => n + c.weight, 0) || 1);
  const parts: CvCheckPart[] = CV_PARTS.map((p) => {
    const own = done.filter((c) => c.part === p.id);
    return {
      id: p.id,
      label: p.label,
      weight: own.reduce((n, c) => n + c.weight, 0) * scale,
      earned: own.reduce((n, c) => n + c.weight * (c.value as number), 0) * scale,
      checked: own.length > 0,
    };
  });
  // Columns on every page can scramble the whole CV for a program, so it's held below ready.
  const scrambled = checks.some((c) => c.id === 'columns' && c.value === 0);
  const score = Math.min(Math.round(parts.reduce((n, p) => n + p.earned, 0)), scrambled ? READY_FROM - 1 : 100);
  const withWorth: CvCheckItem[] = checks.map((c) => {
    const worth = c.value === null || c.weight === 0 ? 0 : (1 - c.value) * c.weight * scale;
    return { ...c, worth: Math.round(worth * 10) / 10 };
  });
  const toFix = withWorth.filter((c) => c.worth >= 0.5 && c.fix).sort((a, b) => b.worth - a.worth);
  return { score, level: levelOf(score), parts, checks: withWorth, toFix, english, words, roles: r.roles.filter((x) => x.span).length, points: points.length, readable: true, forJob: Boolean(job) };
}

/** The job an application is for, as the check reads it. */
export const checkJobOf = (application: { title: string; description?: string; skills?: string[] }): CvCheckJob => ({ title: application.title, description: application.description, skills: application.skills });

/** The CV that scores best against a job (ties: the one listed first). */
export function bestCvFor<T extends { text: string; file?: CvFileFacts }>(cvs: T[], job: CvCheckJob | undefined): { cv: T; check: CvCheck } | null {
  let best: { cv: T; check: CvCheck } | null = null;
  for (const cv of cvs) {
    const check = checkCv({ text: cv.text, file: cv.file, job });
    if (!best || check.score > best.check.score) best = { cv, check };
  }
  return best;
}

/** What the Career coach is told the check found, so its tailoring starts where the CV falls short. */
export function checkForCoach(check: CvCheck): { score: number; toFix: string[] } {
  return {
    score: check.score,
    toFix: check.toFix.slice(0, 6).map((c) => `${c.title}: ${c.reason}${c.examples?.length ? ` (${c.examples.slice(0, 8).join('; ')})` : ''}`),
  };
}
