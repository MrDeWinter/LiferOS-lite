import type { Application, CoachRequest, CrmSpace, CvReview, JobCv, JobProfile, JobSearchFilters, JobSearchState, PersonId, ProfileLetter, SalaryPeriod } from '../../types/crm';
import type { CoachAnswer } from '../crm/store';
import { emptyJobProfile } from '../crm/schema';
import { companyFor, createRecord, crmState, deleteRecords, findDuplicate, newId, notifyCoachAnswer, nowIso, plainLetter, updateJobSearch, updateRecord } from '../crm/store';
import { cleanReview, translationReview, withReview } from './cvReview';
import { withTextFromParts } from './resume';
import type { DisplayContext } from '../crm/display';
import { countryName, htmlToText, loadSkillVocabulary, searchJobs, skillLabel, skillsInText, sourceKeyOf, type FreehireJob } from './freehire';
import { matchJob, profileIsUsable, type MatchResult } from './match';
import { dateLocale } from '../region';

/**
 * The job search's own actions: keeping a job as an application, dismissing
 * it, and checking saved searches for new jobs. Every write goes through the
 * CRM store, so privacy and view-only access hold here too.
 */

const DISMISSED_MAX = 500;
const CHECK_EVERY_MS = 12 * 60 * 60 * 1000;
const SUGGESTIONS_PER_CHECK = 10;
/** How much of a posting is kept with a suggestion (a full posting is kept once it's saved). */
const PREVIEW_CHARS = 1500;
const DESCRIPTION_CHARS = 8000;

/** A CV with the skills it names found (no AI: the skills employers use in postings). */
export async function cvWithSkills<T extends { text: string; skills?: string[] }>(cv: T): Promise<T> {
  const vocabulary = await loadSkillVocabulary();
  return vocabulary.length ? { ...cv, skills: skillsInText(cv.text, vocabulary) } : cv;
}

export const jobProfileOf = (space: CrmSpace): JobProfile => ({ ...emptyJobProfile(), ...space.jobProfile });
export const jobSearchOf = (space: CrmSpace): JobSearchState => ({ savedSearches: [], dismissed: [], ...space.jobSearch });

export const EMPTY_FILTERS: JobSearchFilters = { q: '', regions: [], countries: [], cities: [], workModes: [], seniority: [], postedWithinDays: 30, freshOnly: true };

/** A search built from the profile: the first target role, where and how they want to work. */
export function filtersFromProfile(profile: JobProfile): JobSearchFilters {
  return {
    ...EMPTY_FILTERS,
    q: profile.targetRoles[0] ?? '',
    regions: profile.regions ?? [],
    countries: profile.countries,
    cities: profile.cities,
    workModes: profile.workModes,
    seniority: profile.seniority,
  };
}

const findOrCreateCompany = companyFor;

/** The application a posting becomes (not yet saved). */
export function applicationFromJob(job: FreehireJob, spaceId: string, actorId: PersonId, status: string, match: MatchResult, text: string): Application {
  const e = job.enrichment;
  const money = (amount: number | undefined) => (amount !== undefined && e?.salary_currency ? { amount, currency: e.salary_currency } : undefined);
  const day = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : undefined);
  return {
    id: newId('application'),
    type: 'application',
    spaceId,
    ownerId: actorId,
    assignedTo: [actorId],
    sharedWith: [],
    custom: {},
    createdAt: '',
    updatedAt: '',
    title: job.title,
    companyName: job.company,
    contactIds: [],
    status,
    source: 'freehire',
    sourceKey: sourceKeyOf(job),
    jobUrl: job.url,
    location: job.cities?.length || job.countries?.length ? { city: job.cities?.[0], country: job.countries?.[0] ? countryName(job.countries[0]) : undefined } : undefined,
    workMode: job.work_mode,
    salaryMin: money(e?.salary_min),
    salaryMax: money(e?.salary_max),
    salaryPeriod: (e?.salary_period as SalaryPeriod | undefined) ?? (e?.salary_currency ? 'year' : undefined),
    postedAt: day(job.posted_at ?? job.created_at),
    matchScore: match.score,
    matchNotes: match.notes,
    skills: job.skills?.slice(0, 20).map(skillLabel),
    description: text ? text.slice(0, status === 'suggested' ? PREVIEW_CHARS : DESCRIPTION_CHARS) : undefined,
  };
}

/** The application already made from this posting, if any. */
export function applicationForJob(spaceId: string, job: FreehireJob): Application | undefined {
  const key = sourceKeyOf(job);
  return crmState().records.find((r): r is Application => r.type === 'application' && r.spaceId === spaceId && r.sourceKey === key);
}

/**
 * Keeps a posting as an application (Saved), with its company added to the
 * CRM. A job that's already there (for example as a suggestion) is moved to
 * Saved instead of being added twice.
 */
export function saveJob(actorId: PersonId, space: CrmSpace, job: FreehireJob, fullText: string, people: DisplayContext['people']): Application {
  const existing = applicationForJob(space.id, job);
  if (existing) {
    if (existing.status === 'suggested') {
      updateRecord(actorId, existing.id, { status: 'saved', description: fullText ? fullText.slice(0, DESCRIPTION_CHARS) : existing.description } as Partial<Application>, people);
    }
    return existing;
  }
  const match = matchJob(job, jobProfileOf(space), fullText);
  const draft = applicationFromJob(job, space.id, actorId, 'saved', match, fullText);
  const organizationId = findOrCreateCompany(actorId, space.id, job.company);
  return createRecord(actorId, { ...draft, organizationId, companyName: undefined });
}

/** Hides a posting from Discover and suggestions for good. */
export function dismissJob(actorId: PersonId, space: CrmSpace, sourceKey: string): void {
  const search = jobSearchOf(space);
  if (search.dismissed.includes(sourceKey)) return;
  updateJobSearch(actorId, space.id, { jobSearch: { ...search, dismissed: [...search.dismissed, sourceKey].slice(-DISMISSED_MAX) } });
}

/** Keeps a suggestion: it moves to Saved, and its company is added to the CRM. */
export function keepSuggestion(actorId: PersonId, application: Application, people: DisplayContext['people']): void {
  const organizationId = application.organizationId ?? (application.companyName ? findOrCreateCompany(actorId, application.spaceId, application.companyName) : undefined);
  updateRecord(actorId, application.id, { status: 'saved', organizationId, companyName: organizationId ? undefined : application.companyName } as Partial<Application>, people);
}

/** Turns down a suggestion: it's removed, and that posting isn't suggested again. */
export function dismissSuggestion(actorId: PersonId, space: CrmSpace, application: Application): void {
  if (application.sourceKey) dismissJob(actorId, space, application.sourceKey);
  deleteRecords(actorId, [application.id]);
}

/** Notes a profile-level request to the Career coach (reading a CV). */
export function recordProfileCoachRequest(actorId: PersonId, space: CrmSpace, request: CoachRequest): void {
  const search = jobSearchOf(space);
  updateJobSearch(actorId, space.id, { jobSearch: { ...search, coachRequests: [...(search.coachRequests ?? []), request].slice(-20) } });
}

/** Takes the coach's reading of a CV in as suggestions (nothing is added to the profile until the person picks). */
export function applyProfileCoachAnswer(actorId: PersonId, spaceId: string, requestId: string, answer: CoachAnswer | null, failure?: string): void {
  const space = crmState().spaces.find((s) => s.id === spaceId);
  if (!space) return;
  const search = jobSearchOf(space);
  const request = search.coachRequests?.find((r) => r.id === requestId);
  if (!request || request.status !== 'sent') return;
  const time = nowIso();
  const coachRequests = (search.coachRequests ?? []).map((r) => (r.id === requestId ? { ...r, status: answer ? ('done' as const) : ('failed' as const), answeredAt: time, note: answer ? answer.summary.slice(0, 280) : failure } : r));
  const cvId = request.cvId ?? '';

  // Finding jobs: each real posting becomes a Suggested application (once).
  let added = 0;
  if (answer && request.kind === 'find-jobs') {
    const dismissed = new Set(search.dismissed);
    for (const job of (answer.jobs ?? []).slice(0, 20)) {
      const sourceKey = `coach:${job.url}`;
      const exists = crmState().records.some(
        (r) => r.type === 'application' && r.spaceId === spaceId && (r.sourceKey === sourceKey || r.jobUrl === job.url || (r.title.toLowerCase() === job.title.toLowerCase() && (r.companyName ?? '').toLowerCase() === job.company.toLowerCase())),
      );
      if (exists || dismissed.has(sourceKey)) continue;
      const mode = job.workMode?.toLowerCase();
      createRecord(actorId, {
        id: newId('application'),
        type: 'application',
        spaceId,
        ownerId: actorId,
        assignedTo: [actorId],
        sharedWith: [],
        custom: {},
        createdAt: '',
        updatedAt: '',
        title: job.title,
        companyName: job.company || undefined,
        contactIds: [],
        status: 'suggested',
        source: 'Career coach',
        sourceKey,
        jobUrl: job.url,
        location: job.location ? { city: job.location } : undefined,
        workMode: mode === 'remote' || mode === 'hybrid' || mode === 'onsite' ? mode : undefined,
        matchNotes: job.why ? [job.why] : undefined,
        description: job.description?.slice(0, 1500),
      } satisfies Application);
      added += 1;
    }
  }
  const finalRequests = request.kind === 'find-jobs' && answer
    ? coachRequests.map((r) => (r.id === requestId ? { ...r, note: `${answer.summary.slice(0, 200)} Added ${added} job${added === 1 ? '' : 's'} to your suggestions.` } : r))
    : coachRequests;

  const doc = answer?.documents?.find((d) => d.markdown.trim());
  const WHAT: Partial<Record<CoachRequest['kind'], string>> = { 'find-jobs': 'find jobs', 'write-cv': 'write a new CV', 'split-cv': 'split your CV into parts', 'improve-points': 'write better points for your CV', 'translate-cv': 'translate your CV', 'resignation-letter': 'write a resignation letter' };
  const what = WHAT[request.kind] ?? 'read your CV';
  // Better points and translations wait as reviews of the CV; a resignation letter joins the profile's letters.
  const profile = jobProfileOf(space);
  const base = profile.cvs.find((c) => c.id === cvId);
  let review: CvReview | null = null;
  if (answer && base && request.kind === 'improve-points') review = cleanReview(answer.review ?? {}, base, 'points', answer.summary, {}, time);
  if (answer && base && request.kind === 'translate-cv' && request.language) review = translationReview(answer.resume, base, request.language, answer.summary, time);
  const letterDoc = request.kind === 'resignation-letter' ? doc : undefined;
  if (letterDoc) {
    const letter: ProfileLetter = { id: newId('letter'), name: `Resignation letter by the Career coach, ${new Date(time).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' })}`, kind: 'resignation', body: plainLetter(letterDoc.markdown), updatedAt: time, ...(cvId ? { cvId } : {}) };
    updateJobSearch(actorId, spaceId, { jobProfile: { ...profile, letters: [...(profile.letters ?? []), letter] } });
  }
  notifyCoachAnswer(actorId, spaceId, answer ? (request.kind === 'find-jobs' ? `found jobs for you: ${added} added to your suggestions` : `answered: ${what}`) : `couldn’t ${what}`);
  updateJobSearch(actorId, spaceId, {
    jobSearch: {
      ...search,
      coachRequests: finalRequests,
      cvReading:
        answer && request.kind === 'read-cv'
          ? { cvId, at: time, summary: answer.summary, skills: answer.profile?.skills ?? [], targetRoles: answer.profile?.targetRoles ?? [], seniority: answer.profile?.seniority ?? [] }
          : search.cvReading,
      cvSplit: answer && request.kind === 'split-cv' && answer.resume && cvId ? { cvId, at: time, resume: answer.resume } : search.cvSplit,
      cvReviews: review ? withReview(search.cvReviews, review) : search.cvReviews,
      cvDraft:
        answer && request.kind === 'write-cv' && doc
          ? { at: time, name: `CV by the Career coach, ${new Date(time).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' })}`, markdown: doc.markdown }
          : search.cvDraft,
    },
  });
}

/** Saves a CV on a job search's profile: its text from its parts, its skills found, added or put in its place. */
export async function saveCvOnProfile(actorId: PersonId, spaceId: string, raw: JobCv): Promise<JobCv> {
  const cv = await cvWithSkills(withTextFromParts(raw));
  const space = crmState().spaces.find((s) => s.id === spaceId);
  if (!space) return cv;
  const latest = jobProfileOf(space);
  const exists = latest.cvs.some((c) => c.id === cv.id);
  updateJobSearch(actorId, spaceId, { jobProfile: { ...latest, cvs: exists ? latest.cvs.map((c) => (c.id === cv.id ? cv : c)) : [...latest.cvs, cv] } });
  return cv;
}

/** Puts a review back as it is now (the person's keeps, refusals and edits, or that it was saved). */
export function saveReview(actorId: PersonId, spaceId: string, review: CvReview): void {
  const space = crmState().spaces.find((s) => s.id === spaceId);
  if (!space) return;
  const search = jobSearchOf(space);
  updateJobSearch(actorId, spaceId, { jobSearch: { ...search, cvReviews: (search.cvReviews ?? []).map((r) => (r.id === review.id ? review : r)) } });
}

/** Takes a review away (Not now). */
export function dropReview(actorId: PersonId, spaceId: string, reviewId: string): void {
  const space = crmState().spaces.find((s) => s.id === spaceId);
  if (!space) return;
  const search = jobSearchOf(space);
  updateJobSearch(actorId, spaceId, { jobSearch: { ...search, cvReviews: (search.cvReviews ?? []).filter((r) => r.id !== reviewId) } });
}

const checking = new Set<string>();

/**
 * Checks saved searches for jobs that appeared since the last check, scores
 * them against the profile, and adds the best ones above the match threshold
 * as Suggested applications. Searches checked in the last 12 hours are
 * skipped unless `force` is set. Runs in the browser while LiferOS is open
 * (a scheduled server job takes over once the CRM moves online).
 */
export async function checkSavedSearches(actorId: PersonId, spaceId: string, options: { force?: boolean; searchId?: string } = {}): Promise<{ checked: number; added: number }> {
  if (checking.has(spaceId)) return { checked: 0, added: 0 };
  checking.add(spaceId);
  try {
    let added = 0;
    let checked = 0;
    const space = () => crmState().spaces.find((s) => s.id === spaceId);
    const start = space();
    if (!start || !profileIsUsable(start.jobProfile)) return { checked, added };
    for (const search of jobSearchOf(start).savedSearches) {
      if (options.searchId && search.id !== options.searchId) continue;
      const last = search.lastCheckedAt ? new Date(search.lastCheckedAt).getTime() : 0;
      if (!options.force && Date.now() - last < CHECK_EVERY_MS) continue;
      const days = last ? Math.min(30, Math.max(1, Math.ceil((Date.now() - last) / 86_400_000) + 1)) : 14;
      const page = await searchJobs(search.filters, { limit: 50, openWithinDays: days, exclude: jobProfileOf(start).dealBreakerRules });
      const current = space();
      if (!current) break;
      const profile = jobProfileOf(current);
      const dismissed = new Set(jobSearchOf(current).dismissed);
      const picks = page.jobs
        .filter((job) => !dismissed.has(sourceKeyOf(job)) && !applicationForJob(spaceId, job))
        .map((job) => {
          const text = htmlToText(job.description, 4000);
          return { job, text, match: matchJob(job, profile, text) };
        })
        .filter((p) => p.match.score >= profile.matchThreshold && !p.match.dealBreaker)
        .sort((a, b) => b.match.score - a.match.score)
        .slice(0, SUGGESTIONS_PER_CHECK);
      for (const p of picks) {
        const draft = applicationFromJob(p.job, spaceId, actorId, 'suggested', p.match, p.text);
        if (findDuplicate(crmState(), draft)) continue;
        createRecord(actorId, draft);
        added += 1;
      }
      checked += 1;
      const latest = jobSearchOf(space() ?? current);
      updateJobSearch(actorId, spaceId, {
        jobSearch: { ...latest, savedSearches: latest.savedSearches.map((s) => (s.id === search.id ? { ...s, lastCheckedAt: nowIso() } : s)) },
      });
    }
    return { checked, added };
  } finally {
    checking.delete(spaceId);
  }
}
