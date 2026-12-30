import React, { useState } from 'react';
import { Loader2, Sparkles, X } from 'lucide-react';
import type { JobProfile } from '../../../types/crm';
import { newId, nowIso, updateJobSearch } from '../../../lib/crm/store';
import { formatRelative } from '../../../lib/crm/format';
import { SENIORITY } from '../../../lib/jobs/freehire';
import { buildCvPayload, coachSettingsOf, sendCoachRequest } from '../../../lib/jobs/careerCoach';
import { jobProfileOf, jobSearchOf, recordProfileCoachRequest } from '../../../lib/jobs/jobSearch';
import { CrmDialog, DialogButtons } from '../forms';
import { useCrm } from '../CrmContext';

/**
 * "Ask the Career coach to read my CV": AI (through The Business) reads a CV
 * and suggests skills, roles and a level. Nothing is added to the profile
 * until the person picks it.
 */
export const CvReading: React.FC<{ onChange: (patch: Partial<JobProfile>) => void }> = ({ onChange }) => {
  const { personId, space, canEdit } = useCrm();
  const profile = jobProfileOf(space);
  const search = jobSearchOf(space);
  const settings = coachSettingsOf(space);
  const ready = settings.enabled && Boolean(settings.companyId && settings.agentId);
  const [cvId, setCvId] = useState(settings.cvId ?? profile.cvs[0]?.id ?? '');
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cv = profile.cvs.find((c) => c.id === cvId) ?? profile.cvs[0];
  const pending = (search.coachRequests ?? []).find((r) => r.kind === 'read-cv' && r.status === 'sent');
  const lastFailed = [...(search.coachRequests ?? [])].reverse().find((r) => r.kind === 'read-cv');
  const reading = search.cvReading;

  if (!canEdit || profile.cvs.length === 0) return null;
  if (!ready) return <p className="job-profile__hint">Set up the Career coach below and it can read your CV with AI, including skills that aren’t in employers’ usual lists.</p>;

  const has = (list: string[], value: string) => list.some((v) => v.toLowerCase() === value.toLowerCase());
  const newSkills = (reading?.skills ?? []).filter((s) => !has(profile.skills, s));
  const newRoles = (reading?.targetRoles ?? []).filter((r) => !has(profile.targetRoles, r));
  const newLevels = (reading?.seniority ?? []).filter((l) => SENIORITY.some((s) => s.value === l) && !profile.seniority.includes(l));

  const send = async () => {
    if (!cv || !settings.companyId || !settings.agentId) return;
    setSending(true);
    setError(null);
    try {
      const task = await sendCoachRequest(settings.companyId, settings.agentId, buildCvPayload(profile, cv));
      recordProfileCoachRequest(personId, space, { id: newId('coach'), kind: 'read-cv', issueId: task.issueId, identifier: task.identifier, status: 'sent', sentAt: nowIso(), cvId: cv.id });
      setConfirming(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="job-cvread">
      {pending ? (
        <p className="job-cvread__status">
          <Loader2 size={13} className="job-spin" aria-hidden="true" /> The Career coach is reading your CV{pending.identifier ? ` (task ${pending.identifier} in The Business)` : ''}. Suggestions show up here.
        </p>
      ) : (
        <div className="job-cvread__ask">
          {profile.cvs.length > 1 && (
            <label className="crm-control crm-control--select">
              <select value={cv?.id} onChange={(e) => setCvId(e.target.value)} aria-label="CV to read">
                {profile.cvs.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button type="button" className="btn-modern-secondary" onClick={() => setConfirming(true)}>
            <Sparkles size={13} /> Ask the Career coach to read {profile.cvs.length > 1 ? 'it' : 'my CV'}
          </button>
          {lastFailed?.status === 'failed' && <span className="job-note" style={{ margin: 0 }}>Last time: {lastFailed.note}</span>}
        </div>
      )}

      {reading && (newSkills.length > 0 || newRoles.length > 0 || newLevels.length > 0) && (
        <section className="job-cvread__result" aria-label="The Career coach’s suggestions">
          <header>
            <strong>From your CV</strong>
            <span>
              read by the Career coach (AI) {formatRelative(reading.at)}
            </span>
            <button type="button" className="crm-icon-btn" onClick={() => updateJobSearch(personId, space.id, { jobSearch: { ...search, cvReading: undefined } })} aria-label="Dismiss these suggestions">
              <X size={13} />
            </button>
          </header>
          {reading.summary && <p className="job-cvread__summary">{reading.summary}</p>}
          {newSkills.length > 0 && (
            <div className="job-cvread__row">
              <span>Skills</span>
              <span className="crm-tags">
                {newSkills.map((s) => (
                  <button key={s} type="button" className="job-chip job-chip--small" onClick={() => onChange({ skills: [...profile.skills, s] })}>
                    + {s}
                  </button>
                ))}
              </span>
            </div>
          )}
          {newRoles.length > 0 && (
            <div className="job-cvread__row">
              <span>Roles</span>
              <span className="crm-tags">
                {newRoles.map((r) => (
                  <button key={r} type="button" className="job-chip job-chip--small" onClick={() => onChange({ targetRoles: [...profile.targetRoles, r] })}>
                    + {r}
                  </button>
                ))}
              </span>
            </div>
          )}
          {newLevels.length > 0 && (
            <div className="job-cvread__row">
              <span>Level</span>
              <span className="crm-tags">
                {newLevels.map((l) => (
                  <button key={l} type="button" className="job-chip job-chip--small" onClick={() => onChange({ seniority: [...profile.seniority, l] })}>
                    + {SENIORITY.find((s) => s.value === l)?.label ?? l}
                  </button>
                ))}
              </span>
            </div>
          )}
          <button
            type="button"
            className="btn-modern-ghost"
            onClick={() =>
              onChange({
                skills: [...profile.skills, ...newSkills],
                targetRoles: [...profile.targetRoles, ...newRoles],
                seniority: [...profile.seniority, ...newLevels],
              })
            }
          >
            Add all of them
          </button>
        </section>
      )}

      <CrmDialog
        open={confirming}
        onOpenChange={(o) => !o && setConfirming(false)}
        title="Ask the Career coach to read your CV?"
        description="This goes to the Career coach in The Business as a task. Here’s everything it will see:"
        width={520}
        onSubmit={send}
        footer={<DialogButtons onCancel={() => setConfirming(false)} submitLabel={sending ? 'Sending…' : 'Send to the Career coach'} disabled={sending} />}
      >
        <ul className="job-coach__sends" data-wide="">
          <li>
            <strong>Your CV:</strong> “{cv?.name}”
          </li>
          <li>
            <strong>Your profile:</strong> roles, skills, level, where and how you want to work, so it only suggests what’s missing
          </li>
        </ul>
        {error && (
          <p className="job-error" role="alert">
            {error}
          </p>
        )}
      </CrmDialog>
    </div>
  );
};
