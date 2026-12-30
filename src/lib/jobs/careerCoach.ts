import type { Application, CoachKind, CoachSettings, CrmSpace, JobCv, JobProfile, TailorLevel } from '../../types/crm';
import type { CoachAnswer } from '../crm/store';
import { formatMoney } from '../crm/format';
import { escapeBreaksInStrings } from '../business';
import { checkCv, checkForCoach, checkJobOf, type CvCheckJob } from './cvCheck';
import { cleanResume, hasContent, SECTION_IDS } from './resume';

/**
 * The Career coach: career-ops (skills/career-ops) working as an agent in The
 * Business (Paperclip). A request is a task assigned to the coach carrying
 * exactly the inputs the person agreed to send; the coach answers with one
 * comment holding a `liferos-result` block, which LiferOS reads back.
 *
 * The Business runs in the LiferOS desktop suite; on the web version these
 * calls find nothing and the coach says so.
 */

/** Help asked on an application (reading a CV is asked from the Profile). */
export const COACH_KINDS: { kind: CoachKind; label: string; hint: string }[] = [
  { kind: 'evaluate', label: 'Evaluate this job', hint: 'A 1–5 score against your CV: fit, level, pay, and signs it isn’t a real opening.' },
  { kind: 'tailor-cv', label: 'Tailor my CV', hint: 'Changes to your CV for this job, each with its reason, for you to keep or refuse one by one; never anything that isn’t true. If one of your CVs already fits as it is, it points you to that one instead.' },
  { kind: 'cover-letter', label: 'Write a cover letter', hint: 'A short letter from the facts in your CV.' },
  { kind: 'interview-prep', label: 'Prepare my interviews', hint: 'Likely questions, which of your experiences to tell, questions to ask them.' },
  { kind: 'negotiate', label: 'Prepare to negotiate', hint: 'What to check in the offer, the gap to what you want, and what to say.' },
  { kind: 'research-company', label: 'Research the company', hint: 'What they do, recent news, how they work, and what to ask them. With sources.' },
  { kind: 'outreach', label: 'Write to the hiring manager', hint: 'A short, personal message to the recruiter or hiring manager, from the facts in your CV.' },
  { kind: 'follow-up', label: 'Draft a follow-up', hint: 'A polite nudge after applying or after an interview.' },
];

/** Help for the whole job search (asked on the Career coach page). */
export const SEARCH_COACH_KINDS: { kind: CoachKind; label: string; hint: string }[] = [
  { kind: 'find-jobs', label: 'Find jobs for me', hint: 'It searches live postings and employers’ careers pages for jobs that fit your profile and CV, and adds the best ones to your suggestions.' },
  { kind: 'write-cv', label: 'Write a new CV', hint: 'A stronger, easy-to-scan CV from your current one. It rewords and reorders; it never adds anything that isn’t true.' },
  { kind: 'split-cv', label: 'Split my CV into parts', hint: 'Reads a CV written as text and puts each line where it belongs (jobs, dates, points, education, skills), without changing a word. You check it before it’s kept.' },
  { kind: 'improve-points', label: 'Better points', hint: 'Your points rewritten as what you did and what came of it. Where a number would help and only you know it, it asks you for it.' },
  { kind: 'translate-cv', label: 'Translate my CV', hint: 'Your CV in another language, its parts kept, for you to check and keep as a new CV.' },
  { kind: 'resignation-letter', label: 'Write a resignation letter', hint: 'A short, polite letter from what you tell it (your last day, anything to mention).' },
  { kind: 'read-cv', label: 'Read my CV', hint: 'Suggests skills, roles and a level for your profile, from what your CV shows.' },
];

export const COACH_LABEL = Object.fromEntries([...COACH_KINDS, ...SEARCH_COACH_KINDS].map((k) => [k.kind, k.label])) as Record<CoachKind, string>;

export interface CoachAgentInfo {
  id: string;
  name: string;
  adapterType: string;
  model: string | null;
  status?: string;
}

export interface CoachStatus {
  running: boolean;
  companyId?: string;
  companies: { id: string; name: string; prefix: string }[];
  agents: CoachAgentInfo[];
  /** The organization's lead agent, and whether it has LiferOS's guide. */
  lead?: { id: string; name: string; knowsLiferOS: boolean } | null;
  coach: CoachAgentInfo | null;
  skillInstalled: boolean;
}

async function json<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error((body as { error?: string } | null)?.error ?? `The Business answered ${response.status}.`);
  return body as T;
}

/** null when this LiferOS has no Business (the web version). */
export async function coachStatus(companyId?: string): Promise<CoachStatus | null> {
  try {
    const response = await fetch(`/api/liferos/career-coach/status${companyId ? `?companyId=${encodeURIComponent(companyId)}` : ''}`);
    if (response.status === 404) return null;
    return await json<CoachStatus>(response);
  } catch {
    return null;
  }
}

export async function installCoach(companyId: string, fromAgentId: string): Promise<{ agentId: string; created: boolean }> {
  return json(await fetch('/api/liferos/career-coach/install', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ companyId, fromAgentId }) }));
}

/** Exactly what a request sends, so it can be shown before it goes. */
export interface CoachPayload {
  kind: CoachKind;
  job?: {
    role: string;
    company?: string;
    location?: string;
    workMode?: string;
    salary?: string;
    postingUrl?: string;
    description?: string;
    skillsAskedFor?: string[];
  };
  profile: {
    targetRoles: string[];
    skills: string[];
    countries: string[];
    workModes: string[];
    level: string[];
    lowestPayPerYear?: string;
    dealBreakers: string[];
  };
  /** The one CV it may read (or the one picked to start from), with its id for `cvChoice`. */
  cv?: { id: string; name: string; text: string };
  /** Every CV on the profile, when the person lets the coach read them all: it picks the one that fits. */
  cvs?: { id: string; name: string; text: string }[];
  /** What LiferOS's CV check (rules only) found in each CV sent, so tailoring and rewriting start where a CV falls short. */
  cvChecks?: { cvId: string; name: string; score: number; toFix: string[] }[];
  /** Tailoring: how freely the coach may reword (close, balanced, bold). */
  level?: TailorLevel;
  /** Translating: the language to translate into (en, sv, da, nb, de, nl, fr, es). */
  language?: string;
  /** Resignation letters: the job they're leaving (from the main CV). */
  leaving?: { position?: string; employer?: string };
  /** What the person added in their own words ("remote SaaS sales in Europe", "one page"). */
  note?: string;
  /** People on the application (for outreach and follow-ups). */
  people?: { name: string; jobTitle?: string }[];
  appliedAt?: string;
  interviews?: { kind: string; at?: string; outcome: string }[];
  offer?: { pay?: string; extras?: string; startDate?: string; answerBy?: string };
}

/** The CVs a request may carry: all of them when the person allows it, else the one they chose (or none). */
export function coachCvsOf(settings: CoachSettings, profile: JobProfile): JobCv[] {
  if (settings.allCvs) return profile.cvs;
  const one = profile.cvs.find((c) => c.id === settings.cvId);
  return one ? [one] : [];
}

/** A CV as the coach gets it: its text, and its parts with their ids when it's in parts (changes point at them). */
const cvPart = (cv: JobCv) => ({ id: cv.id, name: cv.name, text: cv.text, ...(cv.resume ? { parts: cv.resume } : {}) });

/** One CV goes as `cv`; more go as `cvs`, for the coach to choose from. */
const withCvs = (cvs: JobCv[]): Pick<CoachPayload, 'cv' | 'cvs'> => (cvs.length > 1 ? { cvs: cvs.map(cvPart) } : cvs[0] ? { cv: cvPart(cvs[0]) } : {});

/** The CV check of each CV a request carries (for tailoring and writing a CV). */
const cvChecksFor = (cvs: JobCv[], job: CvCheckJob | undefined): Pick<CoachPayload, 'cvChecks'> =>
  cvs.length ? { cvChecks: cvs.map((cv) => ({ cvId: cv.id, name: cv.name, ...checkForCoach(checkCv({ text: cv.text, file: cv.file, job })) })) } : {};

/** The CV names a request carries, for showing before it goes. */
export const payloadCvNames = (payload: CoachPayload): string[] => (payload.cvs ?? (payload.cv ? [payload.cv] : [])).map((c) => c.name);

/**
 * Help for the whole search: reading a CV, finding jobs, writing a new CV.
 * CVs go only if given; the note is the person's own words.
 */
export function buildSearchPayload(kind: CoachKind, profile: JobProfile, cvs: JobCv[], note?: string, extra: Pick<CoachPayload, 'language' | 'leaving'> = {}): CoachPayload {
  return { ...buildCvPayload(profile, undefined), ...withCvs(cvs), ...(kind === 'write-cv' || kind === 'improve-points' ? cvChecksFor(cvs, undefined) : {}), ...extra, kind, note: note?.trim() || undefined };
}

/** Reading a CV: the CV, and the profile as it is, so the coach can suggest what's missing. */
export function buildCvPayload(profile: JobProfile, cv: JobCv | undefined): CoachPayload {
  return {
    kind: 'read-cv',
    profile: {
      targetRoles: profile.targetRoles,
      skills: profile.skills,
      countries: profile.countries,
      workModes: profile.workModes,
      level: profile.seniority,
      lowestPayPerYear: profile.minSalary ? formatMoney(profile.minSalary) : undefined,
      dealBreakers: profile.dealBreakers,
    },
    cv: cv ? cvPart(cv) : undefined,
  };
}

export function buildPayload(
  kind: CoachKind,
  application: Application,
  companyName: string | undefined,
  profile: JobProfile,
  cvs: JobCv[],
  people: { name: string; jobTitle?: string }[] = [],
  options: { level?: TailorLevel } = {},
): CoachPayload {
  const salary =
    application.salaryMin || application.salaryMax
      ? [application.salaryMin && formatMoney(application.salaryMin), application.salaryMax && formatMoney(application.salaryMax)].filter(Boolean).join('–') + (application.salaryPeriod ? ` per ${application.salaryPeriod}` : '')
      : undefined;
  return {
    kind,
    job: {
      role: application.title,
      company: companyName,
      location: [application.location?.city, application.location?.country].filter(Boolean).join(', ') || undefined,
      workMode: application.workMode,
      salary,
      postingUrl: application.jobUrl,
      description: application.description,
      skillsAskedFor: application.skills,
    },
    profile: {
      targetRoles: profile.targetRoles,
      skills: profile.skills,
      countries: profile.countries,
      workModes: profile.workModes,
      level: profile.seniority,
      lowestPayPerYear: profile.minSalary ? formatMoney(profile.minSalary) : undefined,
      dealBreakers: profile.dealBreakers,
    },
    ...withCvs(cvs),
    ...(kind === 'tailor-cv' ? cvChecksFor(cvs, checkJobOf(application)) : {}),
    ...(kind === 'tailor-cv' && options.level ? { level: options.level } : {}),
    people: kind === 'outreach' || kind === 'follow-up' ? people : undefined,
    appliedAt: kind === 'follow-up' ? application.appliedAt : undefined,
    interviews: kind === 'interview-prep' || kind === 'follow-up' ? application.interviews?.map((r) => ({ kind: r.kind, at: r.at, outcome: r.outcome })) : undefined,
    offer:
      kind === 'negotiate' && application.offer
        ? { pay: application.offer.salary ? `${formatMoney(application.offer.salary)} per ${application.offer.salaryPeriod ?? 'year'}` : undefined, extras: application.offer.extras, startDate: application.offer.startDate, answerBy: application.offer.answerBy }
        : undefined,
  };
}

const TITLE: Record<CoachKind, string> = {
  evaluate: 'Evaluate',
  'tailor-cv': 'Tailor CV for',
  'cover-letter': 'Cover letter for',
  'interview-prep': 'Interview prep for',
  negotiate: 'Negotiation prep for',
  'read-cv': 'Read CV',
  'find-jobs': 'Find jobs',
  'write-cv': 'Write a new CV',
  'split-cv': 'Split CV into parts',
  'improve-points': 'Better points for',
  'translate-cv': 'Translate CV',
  'resignation-letter': 'Resignation letter',
  'research-company': 'Research',
  outreach: 'Message to the hiring manager for',
  'follow-up': 'Follow-up for',
};

/** Sends a request: a task in The Business, assigned to the Career coach. */
export async function sendCoachRequest(companyId: string, agentId: string, payload: CoachPayload): Promise<{ issueId: string; identifier?: string }> {
  const title = payload.job
    ? `${TITLE[payload.kind]}: ${payload.job.role}${payload.job.company ? ` at ${payload.job.company}` : ''}`
    : `${TITLE[payload.kind]}: ${payload.cv?.name ?? (payload.cvs ? `${payload.cvs.length} CVs` : 'CV')}`;
  const description = [
    `A job-search request from LiferOS. Follow the **LiferOS Career coach** skill: everything you need is in the block below, and the answer goes back as one comment with a \`liferos-result\` block.`,
    '',
    '```liferos-request',
    JSON.stringify(payload, null, 2),
    '```',
  ].join('\n');
  const issue = await json<{ id: string; identifier?: string }>(
    await fetch(`/api/companies/${companyId}/issues`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title, description, status: 'todo', priority: 'medium', assigneeAgentId: agentId }),
    }),
  );
  return { issueId: issue.id, identifier: issue.identifier };
}

export { escapeBreaksInStrings };

/** Finds the answer in a comment: the last `liferos-result` block that parses. */
export function parseCoachAnswer(text: string): CoachAnswer | null {
  const blocks = [...text.matchAll(/```liferos-result\s*\n([\s\S]*?)```/g)].map((m) => m[1]);
  for (const block of blocks.reverse()) {
    try {
      const data = JSON.parse(escapeBreaksInStrings(block)) as Partial<CoachAnswer> & { score?: unknown };
      if (typeof data.summary !== 'string') continue;
      const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
      const choice = (data as Record<string, unknown>).cvChoice as Record<string, unknown> | undefined;
      return {
        summary: data.summary,
        cvChoice: choice && typeof choice.cvId === 'string' && choice.cvId ? { cvId: choice.cvId, why: typeof choice.why === 'string' ? choice.why : '' } : undefined,
        score: typeof data.score === 'number' && Number.isFinite(data.score) ? data.score : undefined,
        verdict: data.verdict === 'apply' || data.verdict === 'maybe' || data.verdict === 'skip' ? data.verdict : undefined,
        strengths: list(data.strengths),
        gaps: list(data.gaps),
        warnings: list(data.warnings),
        profile: data.profile && typeof data.profile === 'object'
          ? { skills: list((data.profile as Record<string, unknown>).skills), targetRoles: list((data.profile as Record<string, unknown>).targetRoles), seniority: list((data.profile as Record<string, unknown>).seniority) }
          : undefined,
        jobs: Array.isArray((data as Record<string, unknown>).jobs)
          ? ((data as Record<string, unknown>).jobs as Record<string, unknown>[])
              .filter((j) => j && typeof j.title === 'string' && typeof j.url === 'string' && /^https?:\/\//.test(j.url as string))
              .map((j) => ({
                title: String(j.title),
                company: String(j.company ?? ''),
                url: String(j.url),
                location: typeof j.location === 'string' ? j.location : undefined,
                workMode: typeof j.workMode === 'string' ? j.workMode : undefined,
                why: typeof j.why === 'string' ? j.why : undefined,
                description: typeof j.description === 'string' ? j.description : undefined,
              }))
          : undefined,
        review: (data as Record<string, unknown>).review && typeof (data as Record<string, unknown>).review === 'object' ? ((data as Record<string, unknown>).review as CoachAnswer['review']) : undefined,
        resume: (() => {
          const raw = (data as Record<string, unknown>).resume;
          if (!raw || typeof raw !== 'object') return undefined;
          const resume = cleanResume(raw);
          return resume.basics.name || SECTION_IDS.some((id) => hasContent(resume, id)) ? resume : undefined;
        })(),
        documents: Array.isArray(data.documents)
          ? data.documents.filter((d): d is { title: string; markdown: string } => Boolean(d) && typeof d.markdown === 'string').map((d) => ({ title: String(d.title ?? ''), markdown: d.markdown }))
          : [],
      };
    } catch {
      // not valid JSON: look at the next block
    }
  }
  return null;
}

export type CoachReading = { state: 'waiting' } | { state: 'answered'; answer: CoachAnswer } | { state: 'failed'; reason: string };

/** Looks at a request's task: still working, answered, or stopped without an answer. */
export async function readCoachRequest(issueId: string): Promise<CoachReading> {
  const issueResponse = await fetch(`/api/issues/${issueId}`);
  if (issueResponse.status === 404) return { state: 'failed', reason: 'The task no longer exists in The Business.' };
  const issue = await json<{ status: string }>(issueResponse);
  const raw = await json<unknown>(await fetch(`/api/issues/${issueId}/comments?order=desc&limit=50`));
  const comments = (Array.isArray(raw) ? raw : ((raw as { items?: unknown[]; comments?: unknown[] })?.items ?? (raw as { comments?: unknown[] })?.comments ?? [])) as { body?: string }[];
  for (const comment of comments) {
    const answer = comment.body ? parseCoachAnswer(comment.body) : null;
    if (answer) return { state: 'answered', answer };
  }
  if (issue.status === 'cancelled') return { state: 'failed', reason: 'The task was cancelled in The Business.' };
  if (issue.status === 'done') return { state: 'failed', reason: 'The task was closed without an answer LiferOS could read.' };
  return { state: 'waiting' };
}

export const coachSettingsOf = (space: CrmSpace) => space.jobSearch?.coach ?? { enabled: false };
