import type { Application, CrmSpace, CvResume, DealBreakerRule, InterviewKind, InterviewOutcome, InterviewRound, JobCv, JobOffer, JobProfile, JobSearchFilters, Money, SalaryPeriod, SavedJobSearch, WorkMode } from '../../../types/crm';
import { asAgent, newId, nowIso, saveInterview, saveOffer, updateJobSearch, updateRecord } from '../../crm/store';
import { recordTitle } from '../../crm/schema';
import { EMPTY_FILTERS, applicationForJob, cvWithSkills, filtersFromProfile, jobProfileOf, jobSearchOf, saveJob } from '../../jobs/jobSearch';
import { getJob, htmlToText, postingPage, searchJobs } from '../../jobs/freehire';
import { matchJob, salaryText } from '../../jobs/match';
import { LEVEL_LABEL, checkCv, checkJobOf, type CvCheckJob } from '../../jobs/cvCheck';
import { SECTION_IDS, cleanResume, hasContent, mainCvOf, resumeText, toJsonResume, withMain } from '../../jobs/resume';
import { Refused, clean, day } from '../shared';
import type { Run } from '../crmRun';
import type { Handler } from './records';

/**
 * The CRM's job-search tools (tools/crmMore.mjs): the profile and CVs, finding real jobs (freehire, through
 * LiferOS's own address) with their match, keeping them as applications, saved searches, interviews and offers.
 * A CV is the person's own words: tools never write experience into one.
 */

const MODES: WorkMode[] = ['remote', 'hybrid', 'onsite'];
const RULES: DealBreakerRule[] = ['onsite', 'hybrid', 'not-open-to-me', 'relocation', 'no-visa', 'clearance', 'no-pay', 'contract', 'part-time'];
const strings = (value: unknown, max = 50, length = 80) => (Array.isArray(value) ? [...new Set((value as unknown[]).map((v) => clean(v, length)).filter(Boolean))].slice(0, max) : undefined);

function jobSpace(run: Run, spaceId: unknown): CrmSpace {
  const space = run.space(spaceId);
  if (space.kind !== 'jobs') throw new Refused(`“${space.name}” isn’t a job search. crm_list_spaces says which spaces are.`);
  return space;
}

const getProfile: Handler = (run, args) => {
  const space = jobSpace(run, args.spaceId);
  const p = jobProfileOf(space);
  const search = jobSearchOf(space);
  return {
    result: {
      space: space.name,
      targetRoles: p.targetRoles,
      skills: p.skills,
      regions: p.regions ?? [],
      countries: p.countries,
      ...(p.homeCountry ? { homeCountry: p.homeCountry } : {}),
      cities: p.cities,
      workModes: p.workModes,
      seniority: p.seniority,
      ...(p.minSalary ? { minSalary: p.minSalary } : {}),
      dealBreakers: p.dealBreakers,
      dealBreakerRules: p.dealBreakerRules ?? [],
      matchThreshold: p.matchThreshold,
      cvs: p.cvs.map((cv) => ({
        id: cv.id,
        name: cv.name,
        ...(mainCvOf(p.cvs)?.id === cv.id ? { main: true } : {}),
        ...(cv.purpose ? { purpose: cv.purpose } : {}),
        ...(cv.from ? { variantOf: cv.from } : {}),
        inParts: Boolean(cv.resume),
        skills: cv.skills ?? [],
        changed: day(cv.updatedAt),
        ...(args.withCvText === true ? { text: cv.text, ...(cv.resume ? { parts: partsOf(cv.resume) } : {}) } : { characters: cv.text.length }),
      })),
      savedSearches: search.savedSearches.map((s) => ({ id: s.id, name: s.name, filters: s.filters, ...(s.lastCheckedAt ? { lastChecked: day(s.lastCheckedAt) } : {}) })),
    },
    summary: `Read the job search profile of ${space.name}`,
  };
};

const updateProfile: Handler = (run, args) => {
  const space = jobSpace(run, args.spaceId);
  run.needEdit(space);
  const p = jobProfileOf(space);
  const next: JobProfile = { ...p };
  const set = <K extends keyof JobProfile>(key: K, value: JobProfile[K] | undefined) => {
    if (value !== undefined) next[key] = value;
  };
  set('targetRoles', strings(args.targetRoles));
  set('skills', strings(args.skills, 100));
  set('regions', strings(args.regions, 20, 20));
  set('countries', strings(args.countries, 60, 2)?.map((c) => c.toLowerCase()));
  if (args.homeCountry !== undefined) next.homeCountry = clean(args.homeCountry, 2).toLowerCase() || undefined;
  set('cities', strings(args.cities));
  if (args.workModes !== undefined) next.workModes = (strings(args.workModes, 3, 10) ?? []).filter((m): m is WorkMode => MODES.includes(m as WorkMode));
  set('seniority', strings(args.seniority, 10, 20));
  if (args.minSalary !== undefined) {
    const given = args.minSalary as { amount?: unknown; currency?: unknown } | null;
    const amount = Number(given?.amount);
    next.minSalary = given && Number.isFinite(amount) && amount > 0 ? ({ amount, currency: clean(given.currency, 3).toUpperCase() || space.currency } as Money) : undefined;
  }
  set('dealBreakers', strings(args.dealBreakers));
  if (args.dealBreakerRules !== undefined) next.dealBreakerRules = (strings(args.dealBreakerRules, 20, 20) ?? []).filter((r): r is DealBreakerRule => RULES.includes(r as DealBreakerRule));
  if (args.matchThreshold !== undefined && Number.isFinite(Number(args.matchThreshold))) next.matchThreshold = Math.min(100, Math.max(0, Math.round(Number(args.matchThreshold))));
  asAgent(run.agent, () => updateJobSearch(run.personId, space.id, { jobProfile: next }));
  return { result: { changed: true }, summary: `Changed the job search profile of ${space.name}` };
};

/** A CV in parts as agents read it: JSON Resume's shape, without LiferOS's ids. */
const partsOf = (resume: CvResume) => {
  const { $schema: _schema, meta, ...rest } = toJsonResume(resume) as Record<string, unknown>;
  const own = (meta as { liferos?: { own?: unknown } } | undefined)?.liferos?.own;
  return { ...rest, ...(own ? { own } : {}) };
};

/** Parts an agent sent, cleaned as anything that claims to be a CV; refused when there's nothing in them. */
function partsFrom(value: unknown): CvResume | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'object') throw new Refused('parts is a CV in JSON Resume’s shape: basics, work, education, skills…');
  const resume = cleanResume(value);
  if (!resume.basics.name && !SECTION_IDS.some((id) => hasContent(resume, id))) throw new Refused('Those parts have nothing in them.');
  return resume;
}

const addCv: Handler = async (run, args) => {
  const space = jobSpace(run, args.spaceId);
  run.needEdit(space);
  const name = clean(args.name, 120);
  const resume = partsFrom(args.parts);
  const text = resume ? resumeText(resume) : clean(args.text, 100_000);
  if (!name || text.length < 100) throw new Refused('A CV needs a name and its text or its parts (at least a few lines).');
  const p = jobProfileOf(space);
  const from = clean(args.variantOf, 120);
  if (from && !p.cvs.some((c) => c.id === from)) throw new Refused('There’s no CV with that id to be a variant of (crm_get_job_profile lists them).');
  const purpose = clean(args.purpose, 120);
  const cv = await cvWithSkills<JobCv>({ id: newId('cv'), name, text, ...(resume ? { resume } : {}), ...(purpose ? { purpose } : {}), ...(from ? { from } : {}), updatedAt: nowIso() });
  const cvs = args.main === true ? withMain([...p.cvs, cv], cv.id) : [...p.cvs, cv];
  asAgent(run.agent, () => updateJobSearch(run.personId, space.id, { jobProfile: { ...p, cvs } }));
  return { result: { added: true, cv: { id: cv.id, name, inParts: Boolean(resume), skillsFound: cv.skills ?? [] } }, summary: `Added the CV ${name}` };
};

const updateCv: Handler = async (run, args) => {
  const space = jobSpace(run, args.spaceId);
  run.needEdit(space);
  const p = jobProfileOf(space);
  const was = p.cvs.find((c) => c.id === clean(args.cvId, 120));
  if (!was) throw new Refused('There’s no CV with that id (crm_get_job_profile lists them).');
  const resume = partsFrom(args.parts);
  if (typeof args.text === 'string' && was.resume && !resume) throw new Refused('That CV is in parts: change its parts (parts), not its text.');
  const name = clean(args.name, 120);
  const next: JobCv = {
    ...was,
    ...(name ? { name } : {}),
    ...(typeof args.purpose === 'string' ? { purpose: clean(args.purpose, 120) || undefined } : {}),
    ...(resume ? { resume, text: resumeText(resume) } : typeof args.text === 'string' ? { text: clean(args.text, 100_000) } : {}),
    updatedAt: nowIso(),
  };
  if (next.text.length < 100) throw new Refused('A CV needs its text (at least a few lines).');
  const cv = await cvWithSkills(next);
  const replaced = p.cvs.map((c) => (c.id === cv.id ? cv : c));
  asAgent(run.agent, () => updateJobSearch(run.personId, space.id, { jobProfile: { ...p, cvs: args.main === true ? withMain(replaced, cv.id) : replaced } }));
  return { result: { changed: true, cv: { id: cv.id, name: cv.name, inParts: Boolean(cv.resume) } }, summary: `Changed the CV ${cv.name}` };
};

const deleteCv: Handler = (run, args) => {
  const space = jobSpace(run, args.spaceId);
  run.needEdit(space);
  const p = jobProfileOf(space);
  const cv = p.cvs.find((c) => c.id === clean(args.cvId, 120));
  if (!cv) throw new Refused('There’s no CV with that id (crm_get_job_profile lists them).');
  asAgent(run.agent, () => updateJobSearch(run.personId, space.id, { jobProfile: { ...p, cvs: p.cvs.filter((c) => c.id !== cv.id) } }));
  return { result: { deleted: true, id: cv.id }, summary: `Deleted the CV ${cv.name}` };
};

const oneDecimal = (n: number) => Math.round(n * 10) / 10;

/** LiferOS's CV check (rules only) of one CV, every CV, or a draft given as text; against an application's job when one is named. */
const checkCvTool: Handler = (run, args) => {
  const space = jobSpace(run, args.spaceId);
  let job: CvCheckJob | undefined;
  let about = '';
  if (args.applicationId !== undefined && args.applicationId !== '') {
    const record = run.record(args.applicationId, 'read');
    if (record.type !== 'application' || record.spaceId !== space.id) throw new Refused('That isn’t a job application in this job search.');
    job = checkJobOf(record);
    about = ` against ${recordTitle(record)}`;
  }
  const p = jobProfileOf(space);
  const text = typeof args.text === 'string' ? clean(args.text, 100_000) : '';
  const cvId = clean(args.cvId, 120);
  const targets: { id?: string; name: string; text: string; file?: JobCv['file'] }[] = text ? [{ name: 'The text given', text }] : cvId ? p.cvs.filter((c) => c.id === cvId) : p.cvs;
  if (cvId && !text && !targets.length) throw new Refused('There’s no CV with that id (crm_get_job_profile lists them).');
  if (!targets.length) throw new Refused('There’s no CV on this profile yet.');
  const cvs = targets.map((cv) => {
    const c = checkCv({ text: cv.text, file: cv.file, job });
    return {
      ...(cv.id ? { cvId: cv.id } : {}),
      name: cv.name,
      score: c.score,
      level: LEVEL_LABEL[c.level],
      parts: c.parts.filter((x) => x.checked).map((x) => ({ part: x.label, points: oneDecimal(x.earned), of: oneDecimal(x.weight) })),
      toFix: c.toFix.map((x) => ({ check: x.title, found: x.reason, fix: x.fix, ...(x.examples?.length ? { about: x.examples } : {}), worth: x.worth })),
      checks: c.checks.map((x) => ({ check: x.title, result: x.weight === 0 ? 'to know' : x.value === null ? 'not checked' : x.value >= 0.85 ? 'good' : x.value >= 0.4 ? 'could be better' : 'needs fixing', found: x.reason })),
    };
  });
  return {
    result: { about: 'LiferOS’s CV check: rules only, out of 100. 75 and up is ready to send; under 60 needs work. Never fix a CV by adding what it doesn’t show.', ...(job ? { job: job.title } : {}), cvs },
    summary: `Checked ${cvs.length === 1 ? cvs[0].name : `${cvs.length} CVs`}${about}`,
  };
};

/** A search's filters from what the agent sent, the profile's own for what it left out. */
function filtersFrom(space: CrmSpace, args: Record<string, unknown>): JobSearchFilters {
  const base = filtersFromProfile(jobProfileOf(space));
  return {
    ...EMPTY_FILTERS,
    q: typeof args.q === 'string' ? clean(args.q, 120) : base.q,
    regions: strings(args.regions, 20, 20) ?? base.regions ?? [],
    countries: strings(args.countries, 60, 2)?.map((c) => c.toLowerCase()) ?? base.countries,
    cities: strings(args.cities) ?? base.cities,
    workModes: (strings(args.workModes, 3, 10)?.filter((m): m is WorkMode => MODES.includes(m as WorkMode)) ?? base.workModes),
    seniority: strings(args.seniority, 10, 20) ?? base.seniority,
    postedWithinDays: args.postedWithinDays !== undefined && Number.isFinite(Number(args.postedWithinDays)) ? Math.min(365, Math.max(1, Math.round(Number(args.postedWithinDays)))) : EMPTY_FILTERS.postedWithinDays,
    freshOnly: args.freshOnly !== false,
  };
}

const findJobs: Handler = async (run, args) => {
  const space = jobSpace(run, args.spaceId);
  const profile = jobProfileOf(space);
  const filters = filtersFrom(space, args);
  const limit = Math.min(50, Math.max(1, Number(args.limit) || 20));
  const offset = Math.max(0, Number(args.offset) || 0);
  let page;
  try {
    page = await searchJobs(filters, { limit, offset, exclude: profile.dealBreakerRules });
  } catch (error) {
    throw new Refused(`The job search didn’t answer: ${error instanceof Error ? error.message : String(error)}`);
  }
  const jobs = page.jobs.map((job) => {
    const text = htmlToText(job.description ?? '');
    const match = matchJob(job, profile, text);
    const kept = applicationForJob(space.id, job);
    return {
      id: job.public_slug,
      title: job.title,
      company: job.company,
      ...(job.location ? { location: job.location } : {}),
      ...(job.work_mode ? { workMode: job.work_mode } : {}),
      ...(salaryText(job) ? { salary: salaryText(job) } : {}),
      ...(job.posted_at ? { posted: day(job.posted_at) } : {}),
      page: postingPage(job),
      match: match.score,
      reasons: match.notes.slice(0, 5),
      ...(match.dealBreaker ? { dealBreaker: match.dealBreaker } : {}),
      ...(kept ? { alreadyKept: kept.status } : {}),
    };
  });
  return { result: { total: page.total, filters, jobs }, summary: `Found ${page.total} jobs for “${filters.q || 'anything'}”` };
};

const saveJobTool: Handler = async (run, args) => {
  const space = jobSpace(run, args.spaceId);
  run.need('application', 'create');
  run.needEdit(space);
  const slug = clean(args.jobId, 200);
  if (!slug) throw new Refused('Which job? Give its id from crm_find_jobs.');
  let job;
  try {
    job = await getJob(slug);
  } catch {
    throw new Refused('That job couldn’t be found (it may have closed). crm_find_jobs gives ids.');
  }
  const application = asAgent(run.agent, () => saveJob(run.personId, space, job, htmlToText(job.description ?? ''), run.people));
  return { result: { kept: true, application: run.line(application) }, summary: `Kept the job ${recordTitle(application)}` };
};

const saveSearch: Handler = (run, args) => {
  const space = jobSpace(run, args.spaceId);
  run.needEdit(space);
  const name = clean(args.name, 80);
  if (!name) throw new Refused('A saved search needs a name.');
  const search = jobSearchOf(space);
  const saved: SavedJobSearch = { id: newId('search'), name, filters: filtersFrom(space, args), createdAt: nowIso() };
  asAgent(run.agent, () => updateJobSearch(run.personId, space.id, { jobSearch: { ...search, savedSearches: [...search.savedSearches, saved] } }));
  return { result: { saved: true, search: { id: saved.id, name, filters: saved.filters } }, summary: `Saved the job search ${name}` };
};

const deleteSearch: Handler = (run, args) => {
  const space = jobSpace(run, args.spaceId);
  run.needEdit(space);
  const search = jobSearchOf(space);
  const found = search.savedSearches.find((s) => s.id === clean(args.searchId, 120));
  if (!found) throw new Refused('There’s no saved search with that id (crm_get_job_profile lists them).');
  asAgent(run.agent, () => updateJobSearch(run.personId, space.id, { jobSearch: { ...search, savedSearches: search.savedSearches.filter((s) => s.id !== found.id) } }));
  return { result: { deleted: true, id: found.id }, summary: `Deleted the saved search ${found.name}` };
};

const KINDS: InterviewKind[] = ['call', 'video', 'onsite', 'assignment', 'final', 'other'];
const OUTCOMES: InterviewOutcome[] = ['upcoming', 'waiting', 'passed', 'not-passed'];

function applicationFor(run: Run, id: unknown): Application {
  const record = run.record(id, 'edit');
  if (record.type !== 'application') throw new Refused('Interviews and offers go on a job application.');
  run.needEdit(run.spaceOf(record));
  return record;
}

const saveInterviewTool: Handler = (run, args) => {
  const application = applicationFor(run, args.applicationId);
  const before = clean(args.id, 120) ? application.interviews?.find((r) => r.id === clean(args.id, 120)) : undefined;
  if (clean(args.id, 120) && !before) throw new Refused('There’s no interview round with that id on this application.');
  const at = clean(args.at, 16);
  if (at && !/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(at)) throw new Refused('at is a local date and time, e.g. 2026-10-03T14:00.');
  const contacts = Array.isArray(args.withContactIds)
    ? (args.withContactIds as unknown[]).map((x) => clean(x, 120)).filter((cid) => run.s.records.some((r) => r.id === cid && r.type === 'contact' && r.spaceId === application.spaceId))
    : before?.withContactIds ?? [];
  const round: InterviewRound = {
    id: before?.id ?? newId('round'),
    kind: KINDS.includes(args.kind as InterviewKind) ? (args.kind as InterviewKind) : (before?.kind ?? 'call'),
    ...(at ? { at } : before?.at ? { at: before.at } : {}),
    withContactIds: contacts,
    ...(typeof args.withNames === 'string' ? { withNames: clean(args.withNames, 200) } : before?.withNames ? { withNames: before.withNames } : {}),
    prep: typeof args.prep === 'string' ? clean(args.prep, 10_000) : (before?.prep ?? ''),
    debrief: typeof args.debrief === 'string' ? clean(args.debrief, 10_000) : (before?.debrief ?? ''),
    outcome: OUTCOMES.includes(args.outcome as InterviewOutcome) ? (args.outcome as InterviewOutcome) : (before?.outcome ?? 'upcoming'),
    ...(before?.taskId ? { taskId: before.taskId } : {}),
  };
  asAgent(run.agent, () => saveInterview(run.personId, application.id, round, run.people));
  return { result: { saved: true, roundId: round.id }, summary: `${before ? 'Changed' : 'Added'} an interview round on ${recordTitle(application)}` };
};

/** The cover letter on an application (the CV & letter tab's), written or changed; never sent anywhere. */
const saveCoverLetter: Handler = (run, args) => {
  const application = applicationFor(run, args.applicationId);
  const body = clean(args.body, 8000);
  if (body.length < 40) throw new Refused('A cover letter needs its text (body, a blank line between paragraphs).');
  const was = application.coverLetter;
  const text = (v: unknown, max: number) => (typeof v === 'string' ? clean(v, max) || undefined : undefined);
  const letter = {
    kind: 'cover' as const,
    to: typeof args.to === 'string' ? text(args.to, 400) : was?.to,
    subject: typeof args.subject === 'string' ? text(args.subject, 200) : was?.subject,
    greeting: typeof args.greeting === 'string' ? text(args.greeting, 200) : was?.greeting,
    body,
    closing: typeof args.closing === 'string' ? text(args.closing, 200) : was?.closing,
    updatedAt: nowIso(),
  };
  asAgent(run.agent, () => updateRecord(run.personId, application.id, { coverLetter: letter } as Partial<Application>, run.people));
  return { result: { saved: true }, summary: `${was ? 'Changed' : 'Wrote'} the cover letter on ${recordTitle(application)}` };
};

const PERIODS: SalaryPeriod[] = ['year', 'month', 'day', 'hour'];

const saveOfferTool: Handler = (run, args) => {
  const application = applicationFor(run, args.applicationId);
  const was = application.offer ?? {};
  const salaryGiven = args.salary as { amount?: unknown; currency?: unknown } | undefined;
  const amount = Number(salaryGiven?.amount);
  const offer: JobOffer = {
    ...was,
    ...(salaryGiven && Number.isFinite(amount) && amount > 0 ? { salary: { amount, currency: clean(salaryGiven.currency, 3).toUpperCase() || run.spaceOf(application).currency } } : {}),
    ...(PERIODS.includes(args.salaryPeriod as SalaryPeriod) ? { salaryPeriod: args.salaryPeriod as SalaryPeriod } : {}),
    ...(typeof args.extras === 'string' ? { extras: clean(args.extras, 2000) } : {}),
    ...(typeof args.startDate === 'string' ? { startDate: clean(args.startDate, 10) } : {}),
    ...(typeof args.answerBy === 'string' ? { answerBy: clean(args.answerBy, 10) } : {}),
    ...(typeof args.notes === 'string' ? { notes: clean(args.notes, 10_000) } : {}),
  };
  asAgent(run.agent, () => saveOffer(run.personId, application.id, offer, run.people));
  return { result: { saved: true }, summary: `Noted the offer on ${recordTitle(application)}` };
};

export const JOB_HANDLERS: Record<string, Handler> = {
  crm_get_job_profile: getProfile,
  crm_update_job_profile: updateProfile,
  crm_add_cv: addCv,
  crm_update_cv: updateCv,
  crm_delete_cv: deleteCv,
  crm_check_cv: checkCvTool,
  crm_find_jobs: findJobs,
  crm_save_job: saveJobTool,
  crm_save_search: saveSearch,
  crm_delete_search: deleteSearch,
  crm_save_interview: saveInterviewTool,
  crm_save_offer: saveOfferTool,
  crm_save_cover_letter: saveCoverLetter,
};
