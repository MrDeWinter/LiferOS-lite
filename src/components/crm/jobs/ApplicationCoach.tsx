import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Copy, FileCheck2, Loader2, Sparkles, XCircle } from 'lucide-react';
import type { Application, CoachKind, TailorLevel } from '../../../types/crm';
import { TAILOR_LEVELS } from '../../../lib/jobs/cvReview';
import './cvReview.css';
import { applyCoachAnswer, coachVerdictText, newId, nowIso, recordCoachRequest, updateRecord } from '../../../lib/crm/store';
import { ChatMarkdown } from '../../chat/ChatMarkdown';
import { recordTitle } from '../../../lib/crm/schema';
import { formatRelative } from '../../../lib/crm/format';
import { COACH_KINDS, COACH_LABEL, buildPayload, coachCvsOf, coachSettingsOf, payloadCvNames, sendCoachRequest, type CoachPayload } from '../../../lib/jobs/careerCoach';
import { jobProfileOf } from '../../../lib/jobs/jobSearch';
import { CrmDialog, DialogButtons } from '../forms';
import { useCrm } from '../CrmContext';
import './jobs.css';

/**
 * An application's Career coach tab: the coach's evaluation, the help you can
 * ask for, and what you've asked so far. Each request shows what it will send
 * before it goes; answers arrive as the score here and as notes.
 */

const KIND_LABEL = COACH_LABEL;
const AFTER_APPLYING = ['applied', 'interviewing', 'offer'];

export const ApplicationCoach: React.FC<{ application: Application }> = ({ application }) => {
  const { personId, people, space, ctx, canEdit, navigate } = useCrm();
  const settings = coachSettingsOf(space);
  const profile = jobProfileOf(space);
  const [asking, setAsking] = useState<CoachKind | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = settings.enabled && Boolean(settings.companyId && settings.agentId);
  const company = application.organizationId ? ctx.lookup.get(application.organizationId) : undefined;
  const companyName = company ? recordTitle(company) : application.companyName;
  const cvs = coachCvsOf(settings, profile);
  const [readingCv, setReadingCv] = useState(false);
  const [level, setLevel] = useState<TailorLevel>('balanced');
  const cvToSend = application.cvToSend ? profile.cvs.find((c) => c.id === application.cvToSend!.cvId) : undefined;
  const pending = new Set((application.coach ?? []).filter((r) => r.status === 'sent').map((r) => r.kind));
  const onApplication = application.contactIds
    .map((id) => ctx.lookup.get(id))
    .filter((r): r is NonNullable<typeof r> => r?.type === 'contact')
    .map((r) => ({ name: recordTitle(r), jobTitle: r.type === 'contact' ? r.jobTitle : undefined }));
  const payload: CoachPayload | null = asking ? buildPayload(asking, application, companyName, profile, cvs, onApplication, { level }) : null;
  const sentCvs = payload ? payloadCvNames(payload) : [];
  const evaluation = application.evaluation;

  const send = async () => {
    if (!payload || !settings.companyId || !settings.agentId) return;
    setSending(true);
    setError(null);
    try {
      const task = await sendCoachRequest(settings.companyId, settings.agentId, payload);
      recordCoachRequest(personId, application.id, { id: newId('coach'), kind: payload.kind, issueId: task.issueId, identifier: task.identifier, status: 'sent', sentAt: nowIso(), ...(payload.level ? { level: payload.level } : {}) });
      setAsking(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="job-coach">
      {evaluation && (
        <section className="job-coach__eval" aria-label="The Career coach’s evaluation">
          <div className="job-coach__score" data-verdict={evaluation.verdict}>
            <strong>{evaluation.score.toFixed(1)}</strong>
            <span>of 5</span>
          </div>
          <div className="job-coach__eval-text">
            <p className="job-coach__verdict">{coachVerdictText(evaluation)}</p>
            <p className="job-coach__summary">{evaluation.summary}</p>
            {evaluation.strengths.length > 0 && (
              <ul className="job-coach__list" data-kind="good">
                {evaluation.strengths.map((s) => (
                  <li key={s}>
                    <CheckCircle2 size={13} aria-hidden="true" /> {s}
                  </li>
                ))}
              </ul>
            )}
            {evaluation.gaps.length > 0 && (
              <ul className="job-coach__list" data-kind="gap">
                {evaluation.gaps.map((s) => (
                  <li key={s}>
                    <XCircle size={13} aria-hidden="true" /> {s}
                  </li>
                ))}
              </ul>
            )}
            {evaluation.warnings.length > 0 && (
              <ul className="job-coach__list" data-kind="warn">
                {evaluation.warnings.map((s) => (
                  <li key={s}>
                    <AlertTriangle size={13} aria-hidden="true" /> {s}
                  </li>
                ))}
              </ul>
            )}
            <p className="job-note" style={{ margin: 0 }}>
              Evaluated {formatRelative(evaluation.at)} by the Career coach (AI). Treat it as advice: it can be wrong, and the decision is yours.
            </p>
          </div>
        </section>
      )}

      {cvToSend && application.cvToSend && (
        <section className="job-coach__cv" aria-label="The CV to send">
          <FileCheck2 size={18} className="job-coach__cv-icon" aria-hidden="true" />
          <div className="job-coach__cv-text">
            <p className="job-coach__verdict">Send your CV “{cvToSend.name}”</p>
            {application.cvToSend.why && <p className="job-coach__summary">{application.cvToSend.why}</p>}
            <p className="job-note" style={{ margin: 0 }}>
              The Career coach found it fits this job as it is ({formatRelative(application.cvToSend.at)}), so there’s no need for a tailored one.
            </p>
            <div className="job-coach__cv-actions">
              <button type="button" className="btn-modern-secondary" onClick={() => setReadingCv(true)}>
                Read it
              </button>
              {canEdit && (
                <button type="button" className="btn-modern-ghost" onClick={() => updateRecord(personId, application.id, { cvToSend: undefined } as Partial<Application>, people)}>
                  Not this one
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {!ready ? (
        <div className="job-hint">
          <Sparkles size={15} aria-hidden="true" />
          <span>
            <strong>The Career coach can evaluate this job, tailor your CV and prepare you for interviews.</strong> It works in The Business; set it up on your job search’s Profile page.
          </span>
          <button type="button" className="btn-modern-secondary" onClick={() => navigate({ page: 'profile' })}>
            Open profile
          </button>
        </div>
      ) : (
        <ul className="job-coach__asks">
          {COACH_KINDS.filter((k) => (k.kind !== 'negotiate' || application.offer?.salary) && (k.kind !== 'follow-up' || AFTER_APPLYING.includes(application.status) || application.appliedAt)).map((k) => (
            <li key={k.kind}>
              <span className="job-coach__ask-text">
                <strong>{k.label}</strong>
                <span>{k.hint}</span>
              </span>
              {canEdit && (
                <button type="button" className="btn-modern-secondary" onClick={() => setAsking(k.kind)} disabled={pending.has(k.kind)}>
                  {pending.has(k.kind) ? 'Asked' : 'Ask'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {(application.coach ?? []).length > 0 && (
        <section aria-label="What you’ve asked">
          <h3 className="job-detail__h">What you’ve asked</h3>
          <ul className="job-coach__requests">
            {[...(application.coach ?? [])].reverse().map((r) => (
              <li key={r.id} data-status={r.status}>
                {r.status === 'sent' ? <Loader2 size={14} className="job-spin" aria-hidden="true" /> : r.status === 'done' ? <CheckCircle2 size={14} aria-hidden="true" /> : <XCircle size={14} aria-hidden="true" />}
                <span className="job-coach__req-text">
                  <strong>{KIND_LABEL[r.kind]}</strong>
                  <span>
                    {r.status === 'sent' ? 'Working on it' : r.status === 'done' ? 'Answered' : 'No answer'} · asked {formatRelative(r.sentAt)}
                    {r.identifier ? ` · task ${r.identifier} in The Business` : ''}
                  </span>
                  {r.note && <span className="job-coach__req-note">{r.note}</span>}
                </span>
                {r.status === 'sent' && canEdit && (
                  <button type="button" className="btn-modern-ghost" onClick={() => applyCoachAnswer(personId, application.id, r.id, null, 'Stopped waiting in LiferOS.', people)}>
                    Stop waiting
                  </button>
                )}
              </li>
            ))}
          </ul>
          <p className="job-note">Written answers (CVs, letters, prep plans) are saved as notes on this application.</p>
        </section>
      )}

      <CrmDialog
        open={asking !== null}
        onOpenChange={(o) => !o && setAsking(null)}
        title={asking ? `${KIND_LABEL[asking]}?` : ''}
        description="This goes to the Career coach in The Business as a task. Here’s everything it will see:"
        width={560}
        onSubmit={send}
        footer={<DialogButtons onCancel={() => setAsking(null)} submitLabel={sending ? 'Sending…' : 'Send to the Career coach'} disabled={sending} />}
      >
        {payload && (
          <ul className="job-coach__sends" data-wide="">
            {payload.job && (
              <li>
                <strong>The job:</strong> {payload.job.role}
                {payload.job.company ? ` at ${payload.job.company}` : ''}
                {payload.job.description ? `, with its description (${payload.job.description.split(/\s+/).length.toLocaleString()} words)` : ', without a description'}
              </li>
            )}
            <li>
              <strong>Your profile:</strong> roles, skills, where and how you want to work{payload.profile.lowestPayPerYear ? ', your lowest pay' : ''}
              {payload.profile.dealBreakers.length ? ', your deal-breakers' : ''}
            </li>
            <li>
              <strong>{sentCvs.length > 1 ? 'Your CVs:' : 'Your CV:'}</strong>{' '}
              {sentCvs.length ? sentCvs.map((n) => `“${n}”`).join(', ') : 'none (choose which CVs it may read on the Career coach page)'}
              {sentCvs.length > 1 && asking !== 'research-company' ? '. It uses the one that fits this job best, and says if one already fits as it is.' : ''}
            </li>
            {asking === 'tailor-cv' && cvs.some((c) => c.resume) ? <li><strong>Your CV in parts:</strong> so its suggestions come as changes you keep or refuse one by one (under CV &amp; letter)</li> : null}
            {payload.cvChecks?.length ? <li><strong>What the CV check found:</strong> each CV’s score against this job and what to fix first (worked out by LiferOS’s rules)</li> : null}
            {payload.people?.length ? <li><strong>People on this application:</strong> {payload.people.map((p) => p.name).join(', ')} (names and job titles)</li> : null}
            {payload.appliedAt ? <li><strong>When you applied:</strong> {payload.appliedAt}</li> : null}
            {payload.interviews?.length ? <li><strong>Your interviews:</strong> when they are and how they went (not your notes)</li> : null}
            {payload.offer ? <li><strong>The offer:</strong> pay, extras and dates</li> : null}
          </ul>
        )}
        {asking === 'tailor-cv' && (
          <fieldset className="job-levels" data-wide="">
            <legend className="crm-form__label">How freely</legend>
            {TAILOR_LEVELS.map((l) => (
              <label key={l.value}>
                <input type="radio" name="tailor-level" checked={level === l.value} onChange={() => setLevel(l.value)} />
                <span>
                  {l.label}
                  <small>{l.hint}</small>
                </span>
              </label>
            ))}
            <span className="job-note" style={{ margin: 0 }}>
              At every level it never adds anything your CV doesn’t show.
            </span>
          </fieldset>
        )}
        {error && (
          <p className="job-error" role="alert">
            {error}
          </p>
        )}
      </CrmDialog>

      {cvToSend && (
        <CrmDialog
          open={readingCv}
          onOpenChange={setReadingCv}
          title={cvToSend.name}
          description="Your CV as LiferOS keeps it (its text). Send the file you made it from."
          width={760}
          footer={
            <>
              <button type="button" className="btn-modern-secondary" onClick={() => void navigator.clipboard?.writeText(cvToSend.text).catch(() => undefined)}>
                <Copy size={13} /> Copy text
              </button>
              <button type="button" className="btn-modern-primary" onClick={() => setReadingCv(false)}>
                Done
              </button>
            </>
          }
        >
          <div className="crm-note-read">
            <ChatMarkdown text={cvToSend.text} className="crm-md" />
          </div>
        </CrmDialog>
      )}
    </div>
  );
};
