import type { CvChange, CvResume, CvReview, JobCv, TailorLevel } from '../../types/crm';
import { cleanResume, partId } from './resume';

/**
 * Changes the Career coach suggests to a CV in parts, one by one: tailoring
 * it for a job, better points, or a translation. What the coach sends is checked against the CV itself: a change
 * must point at a part that's there, "before" is always read from the CV (never taken from the coach), skills can
 * only be put in another order (never added), and a point whose number only the person knows waits for it
 * ("[…]"). The person keeps, edits or refuses each; the kept ones become a new CV, the original untouched. Pure.
 */

export const TAILOR_LEVELS: { value: TailorLevel; label: string; hint: string }[] = [
  { value: 'close', label: 'Close to your words', hint: 'Small rewording and reordering only. Nothing oversold.' },
  { value: 'balanced', label: 'Balanced', hint: 'Points reworded in the job’s own words, where your CV shows it.' },
  { value: 'bold', label: 'Bold', hint: 'Rewritten more freely for this job. Check every line before you send it.' },
];

/** How many reviews a job search keeps (the newest). */
export const REVIEWS_KEPT = 12;

const FIELDS: CvChange['field'][] = ['label', 'summary', 'entry-summary', 'point', 'drop-point', 'move-point', 'skills-order'];
const POINT_FIELDS = new Set<CvChange['field']>(['point', 'drop-point', 'move-point']);
/** The sections whose entries have points. */
const WITH_POINTS = ['work', 'projects', 'volunteer'] as const;

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\u0000/g, '').trim().slice(0, max) : '');
const list = (v: unknown, count = 20, max = 300) => (Array.isArray(v) ? v.map((x) => str(x, max)).filter(Boolean).slice(0, count) : []);
const int = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : undefined);

/** "[how many]" and the like: what only the person can fill in. */
export const PLACEHOLDER = /\[[^\]\n]{1,60}\]/g;
export const placeholdersIn = (text: string | undefined) => (text ? (text.match(PLACEHOLDER) ?? []) : []);
/** A change can be kept once nothing in it waits for the person. */
export const readyToKeep = (c: CvChange) => placeholdersIn(c.after).length === 0;

/** The points of a section's entry (a job's highlights, an own section's lines), or null when there's no such list. */
export function pointsOf(resume: CvResume, section: string, entryId?: string): string[] | null {
  if ((WITH_POINTS as readonly string[]).includes(section)) {
    const entry = (resume[section as (typeof WITH_POINTS)[number]] as { id: string; highlights: string[] }[]).find((e) => e.id === entryId);
    return entry ? entry.highlights : null;
  }
  const own = resume.own.find((o) => o.id === section);
  return own ? own.items : null;
}

function entrySummary(resume: CvResume, section: string, entryId?: string): { get: string | undefined } | null {
  if (section === 'work' || section === 'volunteer') {
    const e = resume[section].find((x) => x.id === entryId);
    return e ? { get: e.summary } : null;
  }
  if (section === 'projects') {
    const e = resume.projects.find((x) => x.id === entryId);
    return e ? { get: e.description } : null;
  }
  return null;
}

/** One change the coach sent, checked against the CV; null when it points at nothing that's there. */
function cleanChange(raw: Record<string, unknown>, resume: CvResume): CvChange | null {
  const field = FIELDS.find((f) => f === raw.field);
  if (!field) return null;
  const section = str(raw.section, 80) || (field === 'label' || field === 'summary' ? field : field === 'skills-order' ? 'skills' : '');
  const entryId = str(raw.entryId, 80) || undefined;
  const why = str(raw.why, 400);
  const needs = str(raw.needs, 200) || undefined;
  const base = { id: partId('change'), section, ...(entryId ? { entryId } : {}), field, why, ...(needs ? { needs } : {}), status: 'open' as const };
  const after = str(raw.after, field === 'summary' || field === 'entry-summary' ? 2000 : 600);
  switch (field) {
    case 'label':
      return after && after !== resume.basics.label ? { ...base, section: 'label', before: resume.basics.label ?? '', after } : null;
    case 'summary':
      return after && after !== resume.basics.summary ? { ...base, section: 'summary', before: resume.basics.summary ?? '', after } : null;
    case 'entry-summary': {
      const s = entrySummary(resume, section, entryId);
      return s && after && after !== s.get ? { ...base, before: s.get ?? '', after } : null;
    }
    case 'point':
    case 'drop-point':
    case 'move-point': {
      const points = pointsOf(resume, section, entryId);
      const index = int(raw.index);
      if (!points || index === undefined || index < 0 || index >= points.length) return null;
      if (field === 'point') return after && after !== points[index] ? { ...base, index, before: points[index], after } : null;
      if (field === 'drop-point') return { ...base, index, before: points[index] };
      const to = int(raw.to);
      return to !== undefined && to >= 0 && to < points.length && to !== index ? { ...base, index, to, before: points[index] } : null;
    }
    case 'skills-order': {
      // Only the skills already there, in another order: an unknown name is left out, never added.
      const names = resume.skills.map((s) => s.name);
      const asked = (Array.isArray(raw.after) ? list(raw.after, 80, 120) : after.split(/\s*[,;]\s*/)).map((n) => names.find((x) => x.toLowerCase() === n.trim().toLowerCase())).filter((n): n is string => Boolean(n));
      const order = [...new Set(asked), ...names.filter((n) => !asked.includes(n))];
      return order.join() !== names.join() ? { ...base, section: 'skills', before: names.join(', '), after: order.join(', ') } : null;
    }
  }
}

/** Where a change is: a rewrite and a removal of one point clash; moving it as well doesn't. */
const placeKey = (c: CvChange) => (POINT_FIELDS.has(c.field) ? `${c.field === 'move-point' ? 'move' : 'text'}/${c.section}/${c.entryId ?? ''}/${c.index}` : `${c.field}/${c.section}/${c.entryId ?? ''}`);

export interface ReviewAnswer {
  changes?: unknown;
  consider?: unknown;
  cvId?: unknown;
}

/** The coach's answer as a review of a CV in parts. Null when nothing in it changes that CV. */
export function cleanReview(raw: ReviewAnswer, cv: JobCv, kind: CvReview['kind'], summary: string, extra: Partial<Pick<CvReview, 'applicationId' | 'level'>> = {}, at = new Date().toISOString()): CvReview | null {
  if (!cv.resume) return null;
  const seen = new Set<string>();
  const changes: CvChange[] = [];
  for (const c of Array.isArray(raw.changes) ? (raw.changes as unknown[]).slice(0, 80) : []) {
    if (!c || typeof c !== 'object') continue;
    const change = cleanChange(c as Record<string, unknown>, cv.resume);
    if (!change || seen.has(placeKey(change))) continue;
    seen.add(placeKey(change));
    changes.push(change);
  }
  const consider = (raw.consider && typeof raw.consider === 'object' ? raw.consider : {}) as Record<string, unknown>;
  const considered = { forLetter: list(consider.forLetter), toCheck: list(consider.toCheck), skillsToBuild: list(consider.skillsToBuild), heldBack: list(consider.heldBack) };
  if (!changes.length && !Object.values(considered).some((l) => l.length)) return null;
  return { id: partId('review'), kind, cvId: cv.id, at, summary: str(summary, 600), changes, consider: considered, ...extra };
}

/** A translation as a review: the whole CV in parts, in another language. */
export function translationReview(raw: unknown, cv: JobCv, language: string, summary: string, at = new Date().toISOString()): CvReview | null {
  if (!raw || typeof raw !== 'object') return null;
  const resume = cleanResume(raw);
  if (!resume.basics.name && !resume.work.length) return null;
  resume.language = language;
  return { id: partId('review'), kind: 'translate', cvId: cv.id, at, summary: str(summary, 600), changes: [], resume, language };
}

/** The CV with the kept changes made: rewrites first, then moves and points left out, each against the CV as it was. */
export function applyChanges(resume: CvResume, changes: CvChange[]): CvResume {
  const next: CvResume = JSON.parse(JSON.stringify(resume));
  const kept = changes.filter((c) => c.status === 'kept');
  for (const c of kept) {
    if (c.field === 'label') next.basics.label = c.after || undefined;
    else if (c.field === 'summary') next.basics.summary = c.after || undefined;
    else if (c.field === 'entry-summary') {
      if (c.section === 'work' || c.section === 'volunteer') {
        const e = next[c.section].find((x) => x.id === c.entryId);
        if (e) e.summary = c.after || undefined;
      } else if (c.section === 'projects') {
        const e = next.projects.find((x) => x.id === c.entryId);
        if (e) e.description = c.after || undefined;
      }
    } else if (c.field === 'skills-order' && c.after) {
      const order = c.after.split(/\s*,\s*/);
      next.skills = [...next.skills].sort((a, b) => (order.indexOf(a.name) + 1 || 999) - (order.indexOf(b.name) + 1 || 999));
    }
  }
  // Points: each list once, by where each point was.
  const lists = new Map<string, CvChange[]>();
  for (const c of kept.filter((x) => POINT_FIELDS.has(x.field))) {
    const key = `${c.section}/${c.entryId ?? ''}`;
    lists.set(key, [...(lists.get(key) ?? []), c]);
  }
  for (const [key, cs] of lists) {
    const [section, entryId] = key.split('/');
    const points = pointsOf(next, section, entryId || undefined);
    if (!points) continue;
    let items = points.map((text, i) => ({ text, at: i, drop: false }));
    for (const c of cs) {
      const item = items.find((x) => x.at === c.index);
      if (!item) continue;
      if (c.field === 'point' && c.after) item.text = c.after;
      if (c.field === 'drop-point') item.drop = true;
    }
    for (const c of cs.filter((x) => x.field === 'move-point')) {
      const from = items.findIndex((x) => x.at === c.index);
      if (from < 0 || c.to === undefined) continue;
      const [moved] = items.splice(from, 1);
      items.splice(Math.min(c.to, items.length), 0, moved);
    }
    items = items.filter((x) => !x.drop);
    points.splice(0, points.length, ...items.map((x) => x.text));
  }
  return next;
}

/** Adds a review to a job search's list: a newer one for the same CV and job replaces an older one still open. */
export function withReview(reviews: CvReview[] | undefined, review: CvReview): CvReview[] {
  const others = (reviews ?? []).filter((r) => r.done || !(r.kind === review.kind && r.cvId === review.cvId && r.applicationId === review.applicationId));
  return [...others, review].slice(-REVIEWS_KEPT);
}

/** Words for where a change is ("Head of customer success, Northwind · point 2"). */
export function changePlace(resume: CvResume, c: CvChange): string {
  if (c.field === 'label') return 'Headline';
  if (c.field === 'summary') return 'Summary';
  if (c.field === 'skills-order') return 'Skills';
  const work = c.section === 'work' ? resume.work.find((e) => e.id === c.entryId) : undefined;
  const project = c.section === 'projects' ? resume.projects.find((e) => e.id === c.entryId) : undefined;
  const volunteer = c.section === 'volunteer' ? resume.volunteer.find((e) => e.id === c.entryId) : undefined;
  const name = work
    ? [work.position, work.name].filter(Boolean).join(', ')
    : project
      ? project.name
      : volunteer
        ? [volunteer.position, volunteer.organization].filter(Boolean).join(', ')
        : (resume.own.find((o) => o.id === c.section)?.title ?? c.section);
  if (c.field === 'entry-summary') return `${name} · about the job`;
  return `${name} · point ${(c.index ?? 0) + 1}`;
}
