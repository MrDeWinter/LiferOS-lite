import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Bookmark, BookmarkCheck, ChevronDown, ExternalLink, RefreshCw, Save, Search, Sparkles, X } from 'lucide-react';
import type { Application, JobSearchFilters, SavedJobSearch, WorkMode } from '../../../types/crm';
import { recordsInSpace, updateJobSearch, useCrmState, newId, nowIso } from '../../../lib/crm/store';
import { WORK_MODES } from '../../../lib/crm/schema';
import { formatRelative } from '../../../lib/crm/format';
import { confirmAction } from '../../../lib/confirm';
import { FREEHIRE_SITE, SENIORITY, JobSourceError, countryName, getJob, htmlToText, postingPage, searchJobs, skillLabel, sourceKeyOf, tidyPlace, type FreehireJob } from '../../../lib/jobs/freehire';
import { matchJob, profileIsUsable, salaryText, type MatchResult } from '../../../lib/jobs/match';
import { EMPTY_FILTERS, checkSavedSearches, dismissJob, dismissSuggestion, filtersFromProfile, jobProfileOf, jobSearchOf, keepSuggestion, saveJob } from '../../../lib/jobs/jobSearch';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from '../../ui/dropdown-menu';
import { MatchMeter, StatusPill, statusOf } from '../cells';
import { CrmDialog, DialogButtons, FormField, TextInput } from '../forms';
import { ResizeHandle, useResizableWidth } from '../ResizeHandle';
import { DISCOVER_ICON } from '../icons';
import { useCrm } from '../CrmContext';
import { PlacePicker } from './PlacePicker';
import { bestCvFor } from '../../../lib/jobs/cvCheck';
import { CvCheckDialog, CvScore } from './CvCheckView';
import { Spot } from '../../illustrations/Spot';
import { RECORD_ICON_TYPES } from '../icons';
import './jobs.css';

/**
 * Discover: search live job postings (freehire), each scored against your
 * profile with plain reasons; keep the good ones as applications, dismiss the
 * rest for good. Saved searches bring new matches in as suggestions.
 */

const PAGE = 20;
const LISTED: { value: string; label: string }[] = [
  { value: '1', label: 'Listed today' },
  { value: '7', label: 'Listed this week' },
  { value: '30', label: 'Listed this month' },
  { value: '', label: 'Listed any time' },
];

const filtersKey = (spaceId: string) => `liferos.crm.discover.${spaceId}`;

function readFilters(spaceId: string): JobSearchFilters | null {
  try {
    const raw = localStorage.getItem(filtersKey(spaceId));
    return raw ? { ...EMPTY_FILTERS, ...(JSON.parse(raw) as Partial<JobSearchFilters>) } : null;
  } catch {
    return null;
  }
}

function writeFilters(spaceId: string, filters: JobSearchFilters) {
  try {
    localStorage.setItem(filtersKey(spaceId), JSON.stringify(filters));
  } catch {
    // not remembered
  }
}

const freshnessLabel = (job: FreehireJob) =>
  job.reality?.class === 'fresh' ? 'New' : job.reality?.class === 'stale' ? 'Older posting' : job.reality?.class === 'likely-evergreen' ? 'Always-open ad' : undefined;

function MultiMenu<T extends string>({ label, options, values, onChange }: { label: string; options: { value: T; label: string }[]; values: T[]; onChange: (v: T[]) => void }) {
  const summary = values.length === 0 ? label : values.length === 1 ? options.find((o) => o.value === values[0])?.label ?? label : `${label} · ${values.length}`;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<button type="button" className="crm-control" data-active={values.length ? '' : undefined} />}>
        {summary} <ChevronDown size={12} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" style={{ minWidth: 200, maxHeight: 360 }}>
        {options.map((o) => (
          <DropdownMenuCheckboxItem key={o.value} checked={values.includes(o.value)} onCheckedChange={(on) => onChange(on ? [...values, o.value] : values.filter((v) => v !== o.value))}>
            {o.label}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export const DiscoverPage: React.FC = () => {
  const { personId, people, space, canEdit, navigate } = useCrm();
  const crm = useCrmState();
  const profile = jobProfileOf(space);
  const search = jobSearchOf(space);
  const usable = profileIsUsable(profile);

  const [filters, setFilters] = useState<JobSearchFilters>(() => readFilters(space.id) ?? filtersFromProfile(profile));
  const [newest, setNewest] = useState(false);
  // Jobs that break a deal-breaker are left out unless you ask to see them.
  const [showBreakers, setShowBreakers] = useState(false);
  const rules = profile.dealBreakerRules ?? [];
  const hiding = !showBreakers && (rules.length > 0 || profile.dealBreakers.length > 0);
  const ruleKey = rules.join(',');
  const [jobs, setJobs] = useState<FreehireJob[]>([]);
  const [total, setTotal] = useState(0);
  const [ignored, setIgnored] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<FreehireJob | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const [checkNote, setCheckNote] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const panel = useResizableWidth('liferos.crm.discoverPanelWidth', 460, 340, 760);
  const request = useRef<AbortController | null>(null);

  const change = (patch: Partial<JobSearchFilters>) =>
    setFilters((f) => {
      const next = { ...f, ...patch };
      writeFilters(space.id, next);
      return next;
    });

  const run = useCallback(
    async (offset: number) => {
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      setLoading(true);
      setError(null);
      try {
        const page = await searchJobs(filters, { limit: PAGE, offset, newestFirst: newest, exclude: hiding ? (ruleKey ? (ruleKey.split(',') as typeof rules) : []) : [], signal: controller.signal });
        setJobs((list) => (offset ? [...list, ...page.jobs] : page.jobs));
        setTotal(page.total);
        setIgnored(page.ignored);
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return;
        setError(e instanceof JobSourceError ? e.message : 'The job search didn’t answer. Try again in a moment.');
      } finally {
        if (request.current === controller) setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filters, newest, hiding, ruleKey],
  );

  // Searches as you change the filters (after a short pause while typing).
  useEffect(() => {
    const timer = window.setTimeout(() => run(0), 350);
    return () => window.clearTimeout(timer);
  }, [run]);
  useEffect(() => () => request.current?.abort(), []);

  const applications = useMemo(() => recordsInSpace(crm, personId, space.id, 'application'), [crm, personId, space.id]);
  const byKey = useMemo(() => new Map(applications.filter((a) => a.sourceKey).map((a) => [a.sourceKey!, a])), [applications]);
  const suggestions = useMemo(() => applications.filter((a) => a.status === 'suggested').sort((a, b) => (b.matchScore ?? 0) - (a.matchScore ?? 0)), [applications]);
  const dismissed = useMemo(() => new Set(search.dismissed), [search.dismissed]);
  const listedJobs = useMemo(() => jobs.filter((j) => !dismissed.has(sourceKeyOf(j))), [jobs, dismissed]);
  const scored = useMemo(() => {
    const current = jobProfileOf(space);
    return new Map(listedJobs.map((j) => [j.public_slug, matchJob(j, current, htmlToText(j.description, 4000))]));
    // Re-scored when the results or the profile change, not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listedJobs, space.jobProfile]);
  const visible = hiding ? listedJobs.filter((j) => !scored.get(j.public_slug)?.dealBreaker) : listedJobs;
  const hiddenHere = listedJobs.length - visible.length;

  const saveSearch = (name: string) => {
    const saved: SavedJobSearch = { id: newId('search'), name, filters, createdAt: nowIso() };
    updateJobSearch(personId, space.id, { jobSearch: { ...search, savedSearches: [...search.savedSearches, saved] } });
  };
  const removeSearch = async (s: SavedJobSearch) => {
    if (await confirmAction({ title: `Delete the saved search “${s.name}”?`, description: 'Jobs it already suggested stay in your applications.', confirmLabel: 'Delete Search' })) {
      updateJobSearch(personId, space.id, { jobSearch: { ...search, savedSearches: search.savedSearches.filter((x) => x.id !== s.id) } });
    }
  };
  const checkNow = async () => {
    setChecking(true);
    setCheckNote(null);
    try {
      const result = await checkSavedSearches(personId, space.id, { force: true });
      setCheckNote(result.added ? `Added ${result.added} new suggestion${result.added === 1 ? '' : 's'}.` : `Nothing new above your ${profile.matchThreshold}% match.`);
    } catch (e) {
      setCheckNote(e instanceof JobSourceError ? e.message : 'Checking didn’t work. Try again in a moment.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="crm-view job-discover">
      <header className="crm-page-header">
        <nav className="crm-breadcrumbs" aria-label="Breadcrumb">
          <span className="crm-breadcrumbs__root" data-static="">
            <span aria-hidden="true">{DISCOVER_ICON}</span>
            Discover
          </span>
          <span className="crm-breadcrumbs__count">{loading && !jobs.length ? 'Searching…' : `${total.toLocaleString()} job${total === 1 ? '' : 's'}`}</span>
        </nav>
        <div className="crm-page-header__actions">
          {usable && (
            <button type="button" className="btn-modern-ghost" onClick={() => setFilters(() => { const f = filtersFromProfile(profile); writeFilters(space.id, f); return f; })}>
              <Sparkles size={13} /> From my profile
            </button>
          )}
          {canEdit && (
            <button type="button" className="btn-modern-secondary" onClick={() => setNaming(filters.q.trim() || 'My search')}>
              <Save size={13} /> Save search
            </button>
          )}
        </div>
      </header>

      <div className="crm-toolbar">
        <div className="crm-toolbar__quick">
          <label className="crm-search job-discover__q">
            <Search size={13} aria-hidden="true" />
            <input value={filters.q} onChange={(e) => change({ q: e.target.value })} placeholder="Role, skill or company" aria-label="Search jobs" />
            {filters.q && (
              <button type="button" className="crm-search__clear" onClick={() => change({ q: '' })} aria-label="Clear search">
                <X size={12} />
              </button>
            )}
          </label>
          <PlacePicker regions={filters.regions ?? []} countries={filters.countries} onChange={(next) => change(next)} />
          <MultiMenu<WorkMode> label="Any way of working" options={WORK_MODES as { value: WorkMode; label: string }[]} values={filters.workModes} onChange={(workModes) => change({ workModes })} />
          <MultiMenu label="Any level" options={SENIORITY} values={filters.seniority} onChange={(seniority) => change({ seniority })} />
          <label className="crm-control crm-control--select">
            <select value={filters.postedWithinDays ? String(filters.postedWithinDays) : ''} onChange={(e) => change({ postedWithinDays: e.target.value ? Number(e.target.value) : undefined })} aria-label="Listed">
              {LISTED.map((o) => (
                <option key={o.label} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="crm-control" data-active={filters.freshOnly ? '' : undefined} aria-pressed={filters.freshOnly} onClick={() => change({ freshOnly: !filters.freshOnly })} title="Leave out old postings and always-open ads">
            Real openings only
          </button>
        </div>
        <div className="crm-toolbar__right">
          <label className="crm-control crm-control--select">
            <select value={newest ? 'newest' : 'relevance'} onChange={(e) => setNewest(e.target.value === 'newest')} aria-label="Order">
              <option value="relevance">Most relevant</option>
              <option value="newest">Newest first</option>
            </select>
          </label>
        </div>
      </div>

      <div className="job-discover__body">
        <div className="job-discover__list">
          {!usable && (
            <div className="job-hint" role="status">
              <Sparkles size={15} aria-hidden="true" />
              <span>
                <strong>Tell LiferOS what you’re looking for.</strong> Add the roles you want and your skills, and every job gets a match with the reasons behind it.
              </span>
              <button type="button" className="btn-modern-secondary" onClick={() => navigate({ page: 'profile' })}>
                Open profile
              </button>
            </div>
          )}

          {suggestions.length > 0 && (
            <section className="job-suggested" aria-label="Suggested for you">
              <header className="job-section-head">
                <h3>Suggested for you</h3>
                <span>{suggestions.length} from your saved searches</span>
              </header>
              <ul>
                {suggestions.slice(0, 6).map((a) => (
                  <SuggestionRow key={a.id} application={a} canEdit={canEdit} onOpen={() => navigate({ page: 'record', type: 'application', id: a.id })} onKeep={() => keepSuggestion(personId, a, people)} onDismiss={() => dismissSuggestion(personId, space, a)} />
                ))}
              </ul>
              {suggestions.length > 6 && (
                <button type="button" className="btn-modern-ghost" onClick={() => navigate({ page: 'list', type: 'application' })}>
                  See all {suggestions.length} in Applications
                </button>
              )}
            </section>
          )}

          {search.savedSearches.length > 0 && (
            <div className="job-saved" aria-label="Saved searches">
              <span className="job-saved__label">Saved searches</span>
              {search.savedSearches.map((s) => (
                <span key={s.id} className="job-saved__chip">
                  <button type="button" onClick={() => { writeFilters(space.id, s.filters); setFilters(s.filters); }} title={s.lastCheckedAt ? `Checked ${formatRelative(s.lastCheckedAt)}` : 'Not checked yet'}>
                    {s.name}
                  </button>
                  {canEdit && (
                    <button type="button" className="crm-tag__remove" onClick={() => removeSearch(s)} aria-label={`Delete saved search ${s.name}`}>
                      <X size={10} />
                    </button>
                  )}
                </span>
              ))}
              {canEdit && usable && (
                <button type="button" className="btn-modern-ghost job-saved__check" onClick={checkNow} disabled={checking}>
                  <RefreshCw size={12} className={checking ? 'job-spin' : undefined} /> {checking ? 'Checking…' : 'Check for new jobs'}
                </button>
              )}
              {checkNote && <span className="job-saved__note" role="status">{checkNote}</span>}
            </div>
          )}

          {(rules.length > 0 || profile.dealBreakers.length > 0) && (
            <p className="job-note job-breakers" role="status">
              {hiding
                ? `Jobs that break your deal-breakers are left out${hiddenHere ? ` (${hiddenHere} on this page)` : ''}.`
                : 'Showing jobs that break your deal-breakers too; they’re marked.'}{' '}
              <button type="button" className="job-link" onClick={() => setShowBreakers((v) => !v)}>
                {hiding ? 'Show them' : 'Leave them out'}
              </button>
            </p>
          )}
          {ignored.length > 0 && (
            <p className="job-note" role="status">
              Some filters weren’t understood and were left out: {ignored.join(', ')}.
            </p>
          )}
          {error && (
            <div className="crm-banner" data-tone="error" role="alert" style={{ margin: '0 0 0.75rem' }}>
              <AlertTriangle size={14} />
              {error}
              <button type="button" className="btn-modern-ghost" style={{ marginLeft: 'auto' }} onClick={() => run(0)}>
                Try again
              </button>
            </div>
          )}

          {!error && !loading && visible.length === 0 && (
            <div className="crm-empty">
              <Spot kind="search" icon={RECORD_ICON_TYPES.application} />
              <p className="t-title3" style={{ margin: 0 }}>No jobs match</p>
              <p className="t-subheadline" style={{ margin: '0.35rem 0 0' }}>Try fewer filters, another word for the role, or “Listed any time”.</p>
            </div>
          )}

          <ul className="job-results" aria-busy={loading}>
            {visible.map((job) => (
              <ResultRow
                key={job.public_slug}
                job={job}
                match={scored.get(job.public_slug)!}
                usable={usable}
                application={byKey.get(sourceKeyOf(job))}
                selected={selected?.public_slug === job.public_slug}
                canEdit={canEdit}
                onSelect={() => setSelected(job)}
                onSave={() => saveJob(personId, space, job, htmlToText(job.description, 8000), people)}
                onDismiss={() => {
                  dismissJob(personId, space, sourceKeyOf(job));
                  if (selected?.public_slug === job.public_slug) setSelected(null);
                }}
              />
            ))}
          </ul>
          {visible.length > 0 && jobs.length < total && (
            <button type="button" className="btn-modern-secondary job-more" onClick={() => run(jobs.length)} disabled={loading}>
              {loading ? 'Loading…' : 'Show more jobs'}
            </button>
          )}
          <p className="job-attribution">
            Jobs from{' '}
            <a href={FREEHIRE_SITE} target="_blank" rel="noreferrer">
              freehire.me
            </a>
            , collected from employers’ own careers pages. You always apply on the employer’s site.
          </p>
        </div>

        <ResizeHandle edge="left" width={panel.width} min={panel.min} max={panel.max} onResize={panel.setWidth} onReset={panel.reset} label="Resize the job details" />
        <aside className="job-discover__detail" style={{ width: panel.width }} aria-label="Job details">
          {selected ? (
            <JobDetail
              key={selected.public_slug}
              job={selected}
              usable={usable}
              application={byKey.get(sourceKeyOf(selected))}
              canEdit={canEdit}
              onSave={(job, text) => saveJob(personId, space, job, text, people)}
              onOpenApplication={(a) => navigate({ page: 'record', type: 'application', id: a.id })}
              onClose={() => setSelected(null)}
            />
          ) : (
            <div className="job-detail__empty">
              <p className="t-title3" style={{ margin: 0 }}>Pick a job</p>
              <p className="t-subheadline" style={{ margin: '0.35rem 0 0' }}>Its full description and how well it matches you show here.</p>
            </div>
          )}
        </aside>
      </div>

      <CrmDialog
        open={naming !== null}
        onOpenChange={(o) => !o && setNaming(null)}
        title="Save this search"
        description="LiferOS checks it for new jobs when you open your job search, and suggests the ones that match you well."
        width={440}
        onSubmit={() => {
          if (naming?.trim()) saveSearch(naming.trim());
          setNaming(null);
        }}
        footer={<DialogButtons onCancel={() => setNaming(null)} submitLabel="Save Search" disabled={!naming?.trim()} />}
      >
        <FormField label="Name" wide>
          <TextInput autoFocus value={naming ?? ''} onChange={(e) => setNaming(e.target.value)} />
        </FormField>
      </CrmDialog>
    </div>
  );
};

// ---- Rows ----------------------------------------------------------------------------

function jobMeta(job: FreehireJob): string {
  const mode = WORK_MODES.find((m) => m.value === job.work_mode)?.label;
  const where = tidyPlace(job.location) || [job.cities?.[0], job.countries?.[0] && countryName(job.countries[0])].filter(Boolean).join(', ');
  return [job.company, where, mode, salaryText(job)].filter(Boolean).join(' · ');
}

function ResultRow({
  job,
  match,
  usable,
  application,
  selected,
  canEdit,
  onSelect,
  onSave,
  onDismiss,
}: {
  job: FreehireJob;
  match: MatchResult;
  usable: boolean;
  application?: Application;
  selected: boolean;
  canEdit: boolean;
  onSelect: () => void;
  onSave: () => void;
  onDismiss: () => void;
}) {
  const { space } = useCrm();
  const fresh = freshnessLabel(job);
  const listed = job.created_at ?? job.posted_at;
  return (
    <li className="job-row" data-selected={selected ? '' : undefined}>
      <button type="button" className="job-row__main" onClick={onSelect} aria-current={selected ? 'true' : undefined}>
        <span className="job-row__title">{job.title}</span>
        <span className="job-row__meta">{jobMeta(job)}</span>
        <span className="job-row__foot">
          {listed && <span>Listed {formatRelative(listed)}</span>}
          {fresh && <span className="job-fresh" data-kind={job.reality?.class}>{fresh}</span>}
          {usable && match.notes[0] && (
            <span className="job-row__reason" data-breaker={match.dealBreaker ? '' : undefined}>
              {match.notes[0]}
            </span>
          )}
        </span>
      </button>
      <span className="job-row__side">
        {usable && <MatchMeter value={match.score} />}
        {application ? (
          <StatusPill status={statusOf(space, application)} />
        ) : (
          canEdit && (
            <span className="job-row__actions">
              <button type="button" className="crm-icon-btn" onClick={onSave} aria-label={`Save ${job.title} at ${job.company}`} title="Save to applications">
                <Bookmark size={14} />
              </button>
              <button type="button" className="crm-icon-btn" onClick={onDismiss} aria-label={`Dismiss ${job.title} at ${job.company}`} title="Not interested (won’t show again)">
                <X size={14} />
              </button>
            </span>
          )
        )}
      </span>
    </li>
  );
}

function SuggestionRow({ application, canEdit, onOpen, onKeep, onDismiss }: { application: Application; canEdit: boolean; onOpen: () => void; onKeep: () => void; onDismiss: () => void }) {
  return (
    <li className="job-row job-row--suggested">
      <button type="button" className="job-row__main" onClick={onOpen}>
        <span className="job-row__title">{application.title}</span>
        <span className="job-row__meta">{[application.companyName, application.location?.city, WORK_MODES.find((m) => m.value === application.workMode)?.label].filter(Boolean).join(' · ')}</span>
        {application.matchNotes?.[0] && <span className="job-row__foot"><span className="job-row__reason">{application.matchNotes[0]}</span></span>}
      </button>
      <span className="job-row__side">
        {application.matchScore !== undefined && <MatchMeter value={application.matchScore} />}
        {canEdit && (
          <span className="job-row__actions">
            <button type="button" className="btn-modern-secondary" onClick={onKeep}>
              Keep
            </button>
            <button type="button" className="crm-icon-btn" onClick={onDismiss} aria-label={`Dismiss ${application.title}`} title="Not interested (won’t be suggested again)">
              <X size={14} />
            </button>
          </span>
        )}
      </span>
    </li>
  );
}

// ---- Detail --------------------------------------------------------------------------

function JobDetail({
  job,
  usable,
  application,
  canEdit,
  onSave,
  onOpenApplication,
  onClose,
}: {
  job: FreehireJob;
  usable: boolean;
  application?: Application;
  canEdit: boolean;
  onSave: (job: FreehireJob, text: string) => void;
  onOpenApplication: (a: Application) => void;
  onClose: () => void;
}) {
  const { space } = useCrm();
  const profile = jobProfileOf(space);
  const [full, setFull] = useState<FreehireJob | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    getJob(job.public_slug, controller.signal)
      .then(setFull)
      .catch((e) => {
        if (!(e instanceof DOMException && e.name === 'AbortError')) setError(e instanceof JobSourceError ? e.message : 'The full description couldn’t be loaded.');
      });
    return () => controller.abort();
  }, [job.public_slug]);

  const shown = full ?? job;
  const text = useMemo(() => htmlToText(shown.description), [shown.description]);
  const match = useMemo(() => matchJob(shown, profile, text), [shown, profile, text]);
  // Your CV that reads best for this job, by the CV check's rules (waits for the full description).
  const best = useMemo(() => (full || error ? bestCvFor(profile.cvs, { title: shown.title, description: text, skills: shown.skills }) : null), [full, error, profile.cvs, shown.title, shown.skills, text]);
  const [checkOpen, setCheckOpen] = useState(false);
  const closed = Boolean(full?.closed_at);

  return (
    <div className="job-detail">
      <header className="job-detail__head">
        <div>
          <h2 className="job-detail__title">{shown.title}</h2>
          <p className="job-detail__meta">{jobMeta(shown)}</p>
        </div>
        <button type="button" className="crm-icon-btn" onClick={onClose} aria-label="Close job details">
          <X size={14} />
        </button>
      </header>

      <div className="job-detail__actions">
        {application ? (
          <button type="button" className="btn-modern-secondary" onClick={() => onOpenApplication(application)}>
            <BookmarkCheck size={13} /> In your applications
          </button>
        ) : (
          canEdit && (
            <button type="button" className="btn-modern-primary" onClick={() => onSave(shown, text)} disabled={closed}>
              <Bookmark size={13} /> Save to applications
            </button>
          )
        )}
        {shown.url && (
          <a className="btn-modern-secondary" href={shown.url} target="_blank" rel="noreferrer">
            <ExternalLink size={13} /> Employer’s page
          </a>
        )}
        <a className="btn-modern-ghost" href={postingPage(shown)} target="_blank" rel="noreferrer">
          On freehire
        </a>
      </div>
      {closed && <p className="job-note">This posting has closed.</p>}

      {usable && (
        <section className="job-detail__section" aria-label="How well it matches you">
          <h3 className="job-detail__h">
            How it matches you <MatchMeter value={match.score} />
          </h3>
          <ul className="job-reasons">
            {match.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
          {(match.matchedSkills.length > 0 || match.missingSkills.length > 0) && (
            <div className="job-skills">
              {match.matchedSkills.map((s) => (
                <span key={s} className="crm-tag" data-have="">
                  {skillLabel(s)}
                </span>
              ))}
              {match.missingSkills.map((s) => (
                <span key={s} className="crm-tag crm-tag--more">
                  {skillLabel(s)}
                </span>
              ))}
            </div>
          )}
          <p className="job-note">A quick match on skills and preferences, not a full evaluation. The Career coach can do that once the job is saved.</p>
        </section>
      )}

      {best && (
        <section className="job-detail__section" aria-label="Your CV for this job">
          <h3 className="job-detail__h">
            Your CV for this job <CvScore check={best.check} />
          </h3>
          <div className="cv-check-brief">
            <p className="cv-check-brief__line">
              {profile.cvs.length > 1 ? `“${best.cv.name}” reads best for it, ` : `“${best.cv.name}”: `}
              {best.check.score} of 100, {best.check.level === 'ready' ? 'ready to send' : best.check.level === 'close' ? 'nearly there' : 'needs work'}.
            </p>
            {best.check.toFix.length > 0 && (
              <ul className="cv-check-brief__fixes">
                {best.check.toFix.slice(0, 3).map((c) => (
                  <li key={c.id}>{c.title}: {c.fix}</li>
                ))}
              </ul>
            )}
            <span>
              <button type="button" className="btn-modern-ghost" onClick={() => setCheckOpen(true)}>
                See every check
              </button>
            </span>
          </div>
          <CvCheckDialog open={checkOpen} onOpenChange={setCheckOpen} title={`CV check: ${best.cv.name}`} check={best.check} />
        </section>
      )}

      {shown.enrichment?.summary && <p className="job-detail__summary">{shown.enrichment.summary}</p>}

      <section className="job-detail__section" aria-label="Job description">
        <h3 className="job-detail__h">Description</h3>
        {error && <p className="job-note">{error}</p>}
        {!full && !error && <p className="job-note">Loading the full description…</p>}
        <div className="job-detail__text">{text}</div>
      </section>
    </div>
  );
}
