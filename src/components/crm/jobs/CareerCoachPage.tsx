import React, { useMemo, useState } from 'react';
import { CheckCircle2, FileText, Loader2, XCircle } from 'lucide-react';
import type { CoachKind, CoachRequest } from '../../../types/crm';
import { newId, nowIso, recordsInSpace, updateJobSearch, useCrmState } from '../../../lib/crm/store';
import { formatRelative } from '../../../lib/crm/format';
import { COACH_LABEL, SEARCH_COACH_KINDS, buildSearchPayload, coachCvsOf, coachSettingsOf, payloadCvNames, sendCoachRequest, type CoachPayload } from '../../../lib/jobs/careerCoach';
import { cvWithSkills, jobProfileOf, jobSearchOf, recordProfileCoachRequest } from '../../../lib/jobs/jobSearch';
import { CrmDialog, DialogButtons, TextArea } from '../forms';
import { COACH_ICON } from '../icons';
import { useCrm } from '../CrmContext';
import { CoachSetup } from './CoachSetup';
import { CvReading } from './CvReading';
import { ChatMarkdown } from '../../chat/ChatMarkdown';
import './jobs.css';

/**
 * The Career coach (career-ops, as an agent in The Business) for the whole
 * job search: finding jobs, writing a new CV, reading a CV; everything asked
 * so far, here and on applications; and what it may read.
 */

const NOTE_HINT: Partial<Record<CoachKind, string>> = {
  'find-jobs': 'Anything it should know? For example: remote B2B SaaS sales in Europe, companies of 50–500 people, no gambling.',
  'write-cv': 'Anything it should know? For example: one page, aimed at enterprise sales, in English.',
};

type Listed = CoachRequest & { applicationId?: string; applicationTitle?: string };

export const CareerCoachPage: React.FC = () => {
  const { personId, space, canEdit, navigate } = useCrm();
  const crm = useCrmState();
  const profile = jobProfileOf(space);
  const search = jobSearchOf(space);
  const settings = coachSettingsOf(space);
  const ready = settings.enabled && Boolean(settings.companyId && settings.agentId);
  const [asking, setAsking] = useState<CoachKind | null>(null);
  const [note, setNote] = useState('');
  const [cvId, setCvId] = useState(settings.cvId ?? profile.cvs[0]?.id ?? '');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showDraft, setShowDraft] = useState(false);

  // CVs go only as the person allowed (one, or all); writing a new CV starts from one they pick.
  const picksOne = asking === 'write-cv' || asking === 'read-cv' || asking === 'split-cv';
  const chosenCv = picksOne ? (profile.cvs.find((c) => c.id === cvId) ?? profile.cvs[0]) : undefined;
  const payload: CoachPayload | null = asking ? buildSearchPayload(asking, profile, picksOne ? (chosenCv ? [chosenCv] : []) : coachCvsOf(settings, profile), note) : null;
  const sentCvs = payload ? payloadCvNames(payload) : [];
  const pending = new Set((search.coachRequests ?? []).filter((r) => r.status === 'sent').map((r) => r.kind));

  const history = useMemo((): Listed[] => {
    const fromApps = recordsInSpace(crm, personId, space.id, 'application').flatMap((a) => (a.coach ?? []).map((r) => ({ ...r, applicationId: a.id, applicationTitle: a.title })));
    return [...(search.coachRequests ?? []), ...fromApps].sort((a, b) => b.sentAt.localeCompare(a.sentAt)).slice(0, 25);
  }, [crm, personId, space.id, search.coachRequests]);

  const send = async () => {
    if (!payload || !settings.companyId || !settings.agentId) return;
    setSending(true);
    setError(null);
    try {
      const task = await sendCoachRequest(settings.companyId, settings.agentId, payload);
      recordProfileCoachRequest(personId, space, { id: newId('coach'), kind: payload.kind, issueId: task.issueId, identifier: task.identifier, status: 'sent', sentAt: nowIso(), cvId: chosenCv?.id });
      setAsking(null);
      setNote('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  };

  const keepDraft = async () => {
    if (!search.cvDraft) return;
    const cv = await cvWithSkills({ id: newId('cv'), name: search.cvDraft.name, text: search.cvDraft.markdown, updatedAt: nowIso() });
    updateJobSearch(personId, space.id, { jobProfile: { ...profile, cvs: [...profile.cvs, cv] }, jobSearch: { ...jobSearchOf(space), cvDraft: undefined } });
  };

  return (
    <div className="crm-view job-profile-page">
      <header className="crm-page-header">
        <nav className="crm-breadcrumbs" aria-label="Breadcrumb">
          <span className="crm-breadcrumbs__root" data-static="">
            <span aria-hidden="true">{COACH_ICON}</span>
            Career coach
          </span>
          <span className="crm-breadcrumbs__count">{ready ? 'In The Business' : 'Off for this job search'}</span>
        </nav>
      </header>
      <div className="crm-view__body crm-view__body--padded">
        <div className="job-profile">
          {!ready && (
            <section className="job-profile__section">
              <header>
                <h3 className="job-profile__title">Set up the Career coach</h3>
                <p className="job-profile__hint">
                  An AI agent in The Business that finds jobs for you, evaluates them against your CV, writes and tailors CVs, and prepares you for interviews and offers, with career-ops’ methods. It only sees what you send it.
                </p>
              </header>
              <div className="job-profile__body">
                <CoachSetup />
              </div>
            </section>
          )}

          {ready && (
            <section className="job-profile__section">
              <header>
                <h3 className="job-profile__title">Ask the coach</h3>
                <p className="job-profile__hint">Help for your whole search. For help with one job, open it in Applications and use its Career coach tab.</p>
              </header>
              <div className="job-profile__body">
                <ul className="job-coach__asks">
                  {SEARCH_COACH_KINDS.filter((k) => k.kind !== 'read-cv' && k.kind !== 'split-cv').map((k) => (
                    <li key={k.kind}>
                      <span className="job-coach__ask-text">
                        <strong>{k.label}</strong>
                        <span>{k.hint}</span>
                      </span>
                      {canEdit && (
                        <button
                          type="button"
                          className="btn-modern-secondary"
                          disabled={pending.has(k.kind) || (k.kind === 'write-cv' && profile.cvs.length === 0)}
                          title={k.kind === 'write-cv' && profile.cvs.length === 0 ? 'Add a CV on your Profile first' : undefined}
                          onClick={() => {
                            setNote('');
                            setError(null);
                            setAsking(k.kind);
                          }}
                        >
                          {pending.has(k.kind) ? 'Asked' : 'Ask'}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
                <div className="job-coach__readcv">
                  <strong>Read my CV</strong>
                  <CvReading onChange={(patch) => updateJobSearch(personId, space.id, { jobProfile: { ...jobProfileOf(space), ...patch } })} />
                </div>
              </div>
            </section>
          )}

          {search.cvDraft && (
            <section className="job-profile__section">
              <header>
                <h3 className="job-profile__title">A new CV from the coach</h3>
                <p className="job-profile__hint">Written {formatRelative(search.cvDraft.at)}. Check every line before you use it: the coach only rewords what’s in your CV, but it’s AI.</p>
              </header>
              <div className="job-profile__body">
                <div className="job-cvdraft" data-open={showDraft ? '' : undefined}>
                  <FileText size={16} aria-hidden="true" />
                  <ChatMarkdown text={search.cvDraft.markdown} className="crm-md job-cvdraft__text" />
                </div>
                <div className="job-cvdraft__actions">
                  <button type="button" className="btn-modern-ghost" onClick={() => setShowDraft((v) => !v)}>
                    {showDraft ? 'Show less' : 'Read it all'}
                  </button>
                  {canEdit && (
                    <>
                      <button type="button" className="btn-modern-primary" onClick={keepDraft}>
                        Keep as a CV
                      </button>
                      <button type="button" className="btn-modern-ghost" onClick={() => updateJobSearch(personId, space.id, { jobSearch: { ...search, cvDraft: undefined } })}>
                        Discard
                      </button>
                    </>
                  )}
                </div>
              </div>
            </section>
          )}

          {history.length > 0 && (
            <section className="job-profile__section">
              <header>
                <h3 className="job-profile__title">What you’ve asked</h3>
                <p className="job-profile__hint">Answers arrive by themselves while your job search is open: jobs as suggestions, written help as notes on the application.</p>
              </header>
              <div className="job-profile__body">
                <ul className="job-coach__requests">
                  {history.map((r) => (
                    <li key={r.id} data-status={r.status}>
                      {r.status === 'sent' ? <Loader2 size={14} className="job-spin" aria-hidden="true" /> : r.status === 'done' ? <CheckCircle2 size={14} aria-hidden="true" /> : <XCircle size={14} aria-hidden="true" />}
                      <span className="job-coach__req-text">
                        <strong>
                          {COACH_LABEL[r.kind]}
                          {r.applicationTitle ? ` · ${r.applicationTitle}` : ''}
                        </strong>
                        <span>
                          {r.status === 'sent' ? 'Working on it' : r.status === 'done' ? 'Answered' : 'No answer'} · asked {formatRelative(r.sentAt)}
                          {r.identifier ? ` · task ${r.identifier} in The Business` : ''}
                        </span>
                        {r.note && <span className="job-coach__req-note">{r.note}</span>}
                      </span>
                      {r.applicationId && (
                        <button type="button" className="btn-modern-ghost" onClick={() => navigate({ page: 'record', type: 'application', id: r.applicationId!, tab: 'coach' })}>
                          Open
                        </button>
                      )}
                      {r.kind === 'find-jobs' && r.status === 'done' && (
                        <button type="button" className="btn-modern-ghost" onClick={() => navigate({ page: 'discover' })}>
                          See suggestions
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          )}

          {ready && (
            <section className="job-profile__section">
              <header>
                <h3 className="job-profile__title">Settings</h3>
                <p className="job-profile__hint">Which organization in The Business it works in, and which CVs it may read.</p>
              </header>
              <div className="job-profile__body">
                <CoachSetup />
              </div>
            </section>
          )}
        </div>
      </div>

      <CrmDialog
        open={asking !== null}
        onOpenChange={(o) => !o && setAsking(null)}
        title={asking ? `${COACH_LABEL[asking]}?` : ''}
        description="This goes to the Career coach in The Business as a task. Here’s everything it will see:"
        width={560}
        onSubmit={send}
        footer={<DialogButtons onCancel={() => setAsking(null)} submitLabel={sending ? 'Sending…' : 'Send to the Career coach'} disabled={sending || (asking === 'write-cv' && !chosenCv)} />}
      >
        {payload && (
          <ul className="job-coach__sends" data-wide="">
            <li>
              <strong>Your profile:</strong> roles, skills, level, where and how you want to work{payload.profile.lowestPayPerYear ? ', your lowest pay' : ''}
              {payload.profile.dealBreakers.length ? ', your deal-breaker words' : ''}
            </li>
            <li>
              <strong>{sentCvs.length > 1 ? 'Your CVs:' : 'Your CV:'}</strong>{' '}
              {asking === 'write-cv' && profile.cvs.length > 1 ? (
                <select className="crm-input crm-select job-coach__cvpick" value={chosenCv?.id} onChange={(e) => setCvId(e.target.value)} aria-label="CV to start from">
                  {profile.cvs.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              ) : sentCvs.length ? (
                sentCvs.map((n) => `“${n}”`).join(', ')
              ) : (
                'none (choose which CV it may read in Settings below)'
              )}
            </li>
            {payload.cvChecks?.length ? (
              <li>
                <strong>What the CV check found:</strong> the score and what to fix first (worked out by LiferOS’s rules)
              </li>
            ) : null}
            {payload.note && (
              <li>
                <strong>Your note:</strong> {payload.note}
              </li>
            )}
          </ul>
        )}
        {asking && NOTE_HINT[asking] && (
          <label className="crm-form__field" data-wide="">
            <span className="crm-form__label">Your note (optional)</span>
            <TextArea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder={NOTE_HINT[asking]} />
          </label>
        )}
        {error && (
          <p className="job-error" role="alert">
            {error}
          </p>
        )}
      </CrmDialog>
    </div>
  );
};
