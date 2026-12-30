import React, { useCallback, useEffect } from 'react';
import { currencyChoices } from '../../../lib/region';
import { FileText, ScanSearch } from 'lucide-react';
import type { DealBreakerRule, JobCv, JobProfile, WorkMode } from '../../../types/crm';
import { updateJobSearch } from '../../../lib/crm/store';
import { WORK_MODES } from '../../../lib/crm/schema';
import { SENIORITY, skillLabel, suggest } from '../../../lib/jobs/freehire';
import { DEAL_BREAKER_RULES } from '../../../lib/jobs/match';
import { cvWithSkills, jobProfileOf } from '../../../lib/jobs/jobSearch';
import { mainCvOf } from '../../../lib/jobs/resume';
import { TextInput } from '../forms';
import { CURRENCIES } from '../dialogs';
import { PROFILE_ICON } from '../icons';
import { useCrm } from '../CrmContext';
import { TagField, ToggleChips } from './JobFields';
import { PlacePicker, useCountries } from './PlacePicker';
import { CvReading } from './CvReading';
import './jobs.css';

/**
 * What you're looking for (career-ops' profile, in LiferOS): the roles, where
 * and how you want to work, the least you'd accept, your skills and your
 * deal-breakers. The CVs and letters have their own page (CvsPage.tsx). Discover's matches and the Career coach both read
 * it. Saved as you go; private to this job search.
 */

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="job-profile__section">
      <header>
        <h3 className="job-profile__title">{title}</h3>
        {hint && <p className="job-profile__hint">{hint}</p>}
      </header>
      <div className="job-profile__body">{children}</div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="job-profile__row">
      <span className="job-profile__label">{label}</span>
      <div className="job-profile__control">{children}</div>
    </div>
  );
}

const skillSuggestions = async (text: string, signal: AbortSignal) =>
  (await suggest(text, signal)).flatMap((s) => s.parts.filter((p) => p.kind === 'skill').map((p) => p.text)).filter((v, i, all) => all.indexOf(v) === i);

const roleSuggestions = async (text: string, signal: AbortSignal) =>
  (await suggest(text, signal)).filter((s) => s.parts.length === 1 && s.parts[0].kind === 'title').map((s) => s.text);

const withSkills = (cv: JobCv) => cvWithSkills(cv);

export const JobProfilePage: React.FC = () => {
  const { personId, space, canEdit, navigate } = useCrm();
  const profile = jobProfileOf(space);
  const change = useCallback((patch: Partial<JobProfile>) => updateJobSearch(personId, space.id, { jobProfile: { ...jobProfileOf(space), ...patch } }), [personId, space]);
  const disabled = !canEdit;
  const countries = useCountries();

  // CVs added before skills were read from them get theirs now (once).
  const cvsWithoutSkills = profile.cvs.filter((cv) => !cv.skills).map((cv) => cv.id).join(',');
  useEffect(() => {
    if (!canEdit || !cvsWithoutSkills) return;
    let alive = true;
    Promise.all(profile.cvs.map((cv) => (cv.skills ? cv : withSkills(cv)))).then((cvs) => {
      if (alive && cvs.some((cv) => cv.skills)) change({ cvs });
    });
    return () => {
      alive = false;
    };
    // Runs when a CV without skills appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cvsWithoutSkills, canEdit]);

  const listed = new Set(profile.skills.map((s) => s.toLowerCase()));
  const roles = new Set(profile.targetRoles.map((r) => r.toLowerCase()));
  // Skills in the CVs that aren't on the profile yet (a skill that's really a role you're after isn't offered).
  const fromCvs = [...new Set(profile.cvs.flatMap((cv) => cv.skills ?? []))].filter((slug) => {
    const name = skillLabel(slug).toLowerCase();
    return !listed.has(name) && !listed.has(slug.replace(/-/g, ' ')) && !roles.has(name);
  });
  const rules = profile.dealBreakerRules ?? [];
  const setRule = (rule: DealBreakerRule, on: boolean) => change({ dealBreakerRules: on ? [...rules, rule] : rules.filter((r) => r !== rule) });

  return (
    <div className="crm-view job-profile-page">
      <header className="crm-page-header">
        <nav className="crm-breadcrumbs" aria-label="Breadcrumb">
          <span className="crm-breadcrumbs__root" data-static="">
            <span aria-hidden="true">{PROFILE_ICON}</span>
            Profile
          </span>
          <span className="crm-breadcrumbs__count">{canEdit ? 'Saved as you go' : 'View only'}</span>
        </nav>
      </header>
      <div className="crm-view__body crm-view__body--padded">
        <div className="job-profile">
          <Section title="What you’re looking for" hint="Discover starts from this, and every job is matched against it.">
            <Row label="Roles">
              <TagField label="Roles" values={profile.targetRoles} onChange={(targetRoles) => change({ targetRoles })} placeholder="e.g. Account executive" suggest={roleSuggestions} disabled={disabled} />
            </Row>
            <Row label="Level">
              <ToggleChips label="Level" options={SENIORITY} values={profile.seniority} onChange={(seniority) => change({ seniority })} disabled={disabled} />
            </Row>
            <Row label="Way of working">
              <ToggleChips<WorkMode> label="Way of working" options={WORK_MODES as { value: WorkMode; label: string }[]} values={profile.workModes} onChange={(workModes) => change({ workModes })} disabled={disabled} />
            </Row>
            <Row label="Where">
              <PlacePicker look="field" regions={profile.regions ?? []} countries={profile.countries} onChange={(next) => change(next)} disabled={disabled} />
            </Row>
            <Row label="You live in">
              <label className="crm-control crm-control--select">
                <select value={profile.homeCountry ?? ''} disabled={disabled} onChange={(e) => change({ homeCountry: e.target.value || undefined })} aria-label="The country you live in">
                  <option value="">Not set</option>
                  {countries.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
            </Row>
            <Row label="Cities">
              <TagField label="Cities" values={profile.cities} onChange={(cities) => change({ cities })} placeholder="Only if it has to be a particular city" disabled={disabled} />
            </Row>
            <Row label="Lowest pay you’d accept">
              <span className="crm-input-group job-profile__money">
                <TextInput
                  type="number"
                  min="0"
                  step="1000"
                  disabled={disabled}
                  value={profile.minSalary?.amount ?? ''}
                  onChange={(e) => {
                    const amount = Number(e.target.value);
                    change({ minSalary: e.target.value && Number.isFinite(amount) ? { amount, currency: profile.minSalary?.currency ?? space.currency } : undefined });
                  }}
                  placeholder="Per year, before tax"
                  aria-label="Lowest pay per year"
                />
                <select
                  className="crm-input crm-select"
                  disabled={disabled}
                  value={profile.minSalary?.currency ?? space.currency}
                  onChange={(e) => profile.minSalary && change({ minSalary: { ...profile.minSalary, currency: e.target.value } })}
                  aria-label="Currency"
                >
                  {currencyChoices(CURRENCIES).map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </span>
            </Row>
          </Section>

          <Section title="Your skills" hint="Matched against the skills each job asks for, together with the skills LiferOS finds in your CVs. Suggestions come from the skills employers use in postings.">
            <TagField label="Skills" values={profile.skills} onChange={(skills) => change({ skills })} placeholder="e.g. Salesforce, negotiation, B2B sales" suggest={skillSuggestions} disabled={disabled} />
            {fromCvs.length > 0 && (
              <div className="job-cvskills">
                <span className="job-cvskills__label">
                  <ScanSearch size={13} aria-hidden="true" /> Also in your CVs, and already counted in matches:
                </span>
                <span className="crm-tags">
                  {fromCvs.map((slug) => (
                    <button key={slug} type="button" className="job-chip job-chip--small" disabled={disabled} onClick={() => change({ skills: [...profile.skills, skillLabel(slug)] })} title="Add to your skills">
                      + {skillLabel(slug)}
                    </button>
                  ))}
                </span>
                {canEdit && (
                  <button type="button" className="btn-modern-ghost" onClick={() => change({ skills: [...profile.skills, ...fromCvs.map(skillLabel)] })}>
                    Add all to your skills
                  </button>
                )}
              </div>
            )}
            <CvReading onChange={change} />
          </Section>

          <Section
            title="Deal-breakers"
            hint="Jobs that break one of these are left out of Discover and never suggested. The rules read what a posting states; the words look for those exact words in it."
          >
            <ul className="job-rules" aria-label="Rule a job out when">
              {DEAL_BREAKER_RULES.map((r) => (
                <li key={r.value}>
                  <label className="job-toggle">
                    <input type="checkbox" checked={rules.includes(r.value)} disabled={disabled} onChange={(e) => setRule(r.value, e.target.checked)} />
                    {r.label}
                  </label>
                  {r.value === 'not-open-to-me' && rules.includes(r.value) && !profile.homeCountry && <span className="job-rules__need">Set “You live in” above for this one.</span>}
                </li>
              ))}
            </ul>
            <Row label="Words">
              <TagField label="Deal-breaker words" values={profile.dealBreakers} onChange={(dealBreakers) => change({ dealBreakers })} placeholder="e.g. commission only, night shifts" disabled={disabled} />
            </Row>
          </Section>

          <Section title="Your CVs" hint="Matching, the CV check and the Career coach read them. Adding, editing, designing and downloading them, and your letters, are on their own page.">
            <p className="job-profile__hint" style={{ margin: 0 }}>
              {profile.cvs.length
                ? `${profile.cvs.length} CV${profile.cvs.length === 1 ? '' : 's'}${mainCvOf(profile.cvs) && profile.cvs.length > 1 ? `, the main one “${mainCvOf(profile.cvs)!.name}”` : ''}.`
                : 'No CV yet.'}
            </p>
            <button type="button" className="btn-modern-secondary job-profile__add" onClick={() => navigate({ page: 'cvs' })}>
              <FileText size={13} /> Open CVs &amp; letters
            </button>
          </Section>

          <Section title="Career coach" hint="An AI agent in The Business that finds jobs, evaluates them against your CV, writes CVs and prepares interviews, with career-ops' methods. It only sees what you send it.">
            <p className="job-profile__hint" style={{ margin: 0 }}>Setting it up, what it may read, and everything you’ve asked it are on the Career coach page.</p>
            <button type="button" className="btn-modern-secondary job-profile__add" onClick={() => navigate({ page: 'coach' })}>
              Open the Career coach
            </button>
          </Section>

          <Section title="Suggestions" hint="Saved searches are checked for new jobs when you open your job search, at most twice a day.">
            <Row label="Suggest jobs that match at least">
              <span className="job-threshold">
                <input
                  type="range"
                  min={30}
                  max={90}
                  step={5}
                  disabled={disabled}
                  value={profile.matchThreshold}
                  onChange={(e) => change({ matchThreshold: Number(e.target.value) })}
                  aria-label="Lowest match for a suggestion"
                  aria-valuetext={`${profile.matchThreshold}%`}
                />
                <strong>{profile.matchThreshold}%</strong>
              </span>
            </Row>
          </Section>
        </div>
      </div>
    </div>
  );
};
