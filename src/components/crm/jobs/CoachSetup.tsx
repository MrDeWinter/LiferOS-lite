import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { CoachSettings } from '../../../types/crm';
import { updateJobSearch } from '../../../lib/crm/store';
import { coachSettingsOf, coachStatus, installCoach, type CoachAgentInfo, type CoachStatus } from '../../../lib/jobs/careerCoach';
import { jobProfileOf, jobSearchOf } from '../../../lib/jobs/jobSearch';
import { useCrm } from '../CrmContext';
import { DesktopOnlyNote } from '../../download/DesktopOnly';

/** The CV choice that lets the coach read every CV. */
const ALL_CVS = '__all';

/**
 * Setting up the Career coach (career-ops, as an agent in The Business) and
 * deciding what it may see: whether it helps with this job search at all, and
 * which CVs it may read (one, or all of them to pick from). Nothing is sent
 * until you ask for help on a job.
 */

const ADAPTER: Record<string, string> = {
  claude_local: 'Claude',
  antigravity_local: 'Antigravity (Gemini and others)',
  gemini_local: 'Gemini',
  codex_local: 'ChatGPT (Codex)',
  opencode_local: 'OpenCode',
  cursor: 'Cursor',
};

export const connectionName = (agent: Pick<CoachAgentInfo, 'adapterType' | 'model'>) =>
  [ADAPTER[agent.adapterType] ?? agent.adapterType.replace(/_/g, ' '), agent.model].filter(Boolean).join(' · ');

export const CoachSetup: React.FC = () => {
  const { personId, space, canEdit } = useCrm();
  const settings = coachSettingsOf(space);
  const profile = jobProfileOf(space);
  const [status, setStatus] = useState<CoachStatus | null | undefined>(undefined);
  const [companyId, setCompanyId] = useState<string | undefined>(settings.companyId);
  const [fromAgent, setFromAgent] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = useCallback(
    (patch: Partial<CoachSettings>) => {
      const search = jobSearchOf(space);
      updateJobSearch(personId, space.id, { jobSearch: { ...search, coach: { ...coachSettingsOf(space), ...patch } } });
    },
    [personId, space],
  );

  const load = useCallback(async () => {
    setStatus(undefined);
    const next = await coachStatus(companyId);
    setStatus(next);
    if (next?.companyId && next.companyId !== companyId) setCompanyId(next.companyId);
    if (next?.agents.length && !fromAgent) setFromAgent(next.agents[0].id);
  }, [companyId, fromAgent]);

  useEffect(() => {
    void load();
    // Loads when the organization changes; the agent choice doesn't need a reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  // Keep the saved coach in step with The Business (it may have been removed or re-added there).
  useEffect(() => {
    if (!canEdit || !status?.running || !status.companyId) return;
    const agentId = status.coach?.id;
    if (agentId !== settings.agentId || status.companyId !== settings.companyId) save({ companyId: status.companyId, agentId });
  }, [status, settings.agentId, settings.companyId, canEdit, save]);

  const install = async () => {
    if (!status?.companyId) return;
    setBusy(true);
    setError(null);
    try {
      const result = await installCoach(status.companyId, fromAgent);
      save({ enabled: true, companyId: status.companyId, agentId: result.agentId });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (status === undefined) return <p className="job-profile__hint">Looking for The Business…</p>;
  if (status === null)
    return (
      <p className="job-profile__hint">
        <DesktopOnlyNote>The Career coach works in The Business, which runs in the LiferOS desktop app. Open LiferOS on your computer to use it.</DesktopOnlyNote>
      </p>
    );
  if (!status.running)
    return (
      <div className="job-coach-setup">
        <p className="job-profile__hint">The Business isn’t running right now. Open The Business once to start it, then check again.</p>
        <button type="button" className="btn-modern-secondary" onClick={load}>
          <RefreshCw size={13} /> Check again
        </button>
      </div>
    );
  if (!status.companies.length)
    return (
      <div className="job-coach-setup">
        <p className="job-profile__hint">The Business has no active organization yet. Set one up in The Business, then check again.</p>
        <button type="button" className="btn-modern-secondary" onClick={load}>
          <RefreshCw size={13} /> Check again
        </button>
      </div>
    );

  return (
    <div className="job-coach-setup">
      {status.companies.length > 1 && (
        <div className="job-profile__row">
          <span className="job-profile__label">Organization</span>
          <label className="crm-control crm-control--select">
            <select value={status.companyId} onChange={(e) => setCompanyId(e.target.value)} disabled={!canEdit} aria-label="Organization in The Business">
              {status.companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {status.coach ? (
        <>
          <p className="job-coach-setup__ready">
            <span className="job-coach-setup__dot" aria-hidden="true" />
            The Career coach is in The Business, using {connectionName(status.coach)}.{status.coach.status === 'paused' ? ' It’s paused there right now.' : ''}
          </p>
          <label className="job-toggle">
            <input type="checkbox" checked={settings.enabled} disabled={!canEdit} onChange={(e) => save({ enabled: e.target.checked })} />
            Let the Career coach help with this job search
          </label>
          <div className="job-profile__row">
            <span className="job-profile__label">CVs it may read</span>
            <label className="crm-control crm-control--select">
              <select
                value={settings.allCvs ? ALL_CVS : (settings.cvId ?? '')}
                disabled={!canEdit || !settings.enabled}
                onChange={(e) => save(e.target.value === ALL_CVS ? { allCvs: true, cvId: undefined } : { allCvs: false, cvId: e.target.value || undefined })}
                aria-label="CVs the Career coach may read"
              >
                <option value="">None</option>
                {(profile.cvs.length > 1 || settings.allCvs) && <option value={ALL_CVS}>All my CVs ({profile.cvs.length}): it picks the one that fits</option>}
                {profile.cvs.map((cv) => (
                  <option key={cv.id} value={cv.id}>
                    {cv.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="job-profile__hint">
            You’ll see exactly what goes with each request before it’s sent. To use another AI model, change the Career coach’s settings in The Business.
          </p>
          {canEdit && (
            <button type="button" className="btn-modern-ghost job-profile__add" onClick={install} disabled={busy}>
              <RefreshCw size={13} className={busy ? 'job-spin' : undefined} /> {busy ? 'Updating…' : 'Update the coach’s methods'}
            </button>
          )}
        </>
      ) : canEdit ? (
        <>
          <p className="job-profile__hint">
            This adds a separate agent, the Career coach, to The Business. It doesn’t replace {status.lead?.name ?? 'your lead agent'}: it only borrows the same AI connection (and subscription), and reports to
            it. {status.lead?.knowsLiferOS ? `${status.lead.name} knows about LiferOS and can also hire the coach for you if you ask.` : ''}
          </p>
          {status.agents.length ? (
            <div className="job-profile__row">
              <span className="job-profile__label">Use the AI connection of</span>
              <label className="crm-control crm-control--select">
                <select value={fromAgent} onChange={(e) => setFromAgent(e.target.value)} aria-label="Agent whose AI connection the coach uses">
                  {status.agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} · {connectionName(a)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          ) : (
            <p className="job-profile__hint">Add an agent to The Business first; the Career coach uses the same AI connection.</p>
          )}
          <button type="button" className="btn-modern-primary job-profile__add" onClick={install} disabled={busy || !status.agents.length}>
            {busy ? 'Adding the Career coach…' : 'Add the Career coach to The Business'}
          </button>
        </>
      ) : (
        <p className="job-profile__hint">The owner of this job search hasn’t set up a Career coach.</p>
      )}
      {error && (
        <p className="job-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
};
