import React, { useCallback, useEffect, useState } from 'react';
import { Bot, CheckCircle2 } from 'lucide-react';
import { openSettings } from '../../lib/settings';
import { addLiferosAgent, businessStatus, connectionName, type BusinessStatus } from '../../lib/business';
import { addSpecialist, updateConnection, useConnections, type Connection } from '../../lib/connector/client';

/** Social → Accounts: LiferOS's Social media manager, an agent in The Business, and a way to add it to an organization. */

/** The Social area at Change: draft, tag and plan; scheduling and posting still ask first. */
const SOCIAL_CHANGE = { social: { level: 'change' } } as unknown as Partial<Connection['access']>;

export const SocialManagerCard: React.FC<{ personId: string }> = ({ personId }) => {
  const { connections, available } = useConnections(personId);
  const [status, setStatus] = useState<BusinessStatus | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async (companyId?: string) => setStatus(await businessStatus(companyId)), []);
  useEffect(() => {
    void load();
  }, [load]);

  // The web version has no Business, and with it not running there's nothing to add the agent to yet.
  if (status === undefined || status === null || !status.running || available === false) return null;

  const companyId = status.companyId ?? '';
  const companyName = status.companies.find((c) => c.id === companyId)?.name ?? 'the organization';
  const manager = status.socialMediaManager;
  const org = connections.find((c) => c.app === 'business' && c.business?.companyId === companyId && !c.business.agentId) ?? null;
  const perAgent = Boolean(org?.business?.perAgent);

  const add = async () => {
    if (!org) return;
    setBusy(true);
    setProblem(null);
    setNote(null);
    try {
      // The organization has to be allowed to use Social at all, within what the person gave it.
      if (!org.access.social || org.access.social.level === 'off') await updateConnection(personId, org.id, { access: SOCIAL_CHANGE });
      if (perAgent) {
        const made = await addSpecialist(personId, org.id, 'social-media-manager');
        if (made.problem) throw new Error(made.problem);
      } else {
        const from = status.lead?.id ?? status.agents[0]?.id;
        if (!from) throw new Error('Add an agent to The Business first, so the Social media manager can use the same AI connection.');
        await addLiferosAgent(companyId, from, 'social-media-manager');
      }
      await load(companyId);
      setNote(`The Social media manager is in ${companyName} now. Scheduling and posting still wait for your yes.`);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="social-account" aria-label="Social media manager">
      <span className="social-account__avatar" aria-hidden="true" style={{ display: 'grid', placeItems: 'center', width: 40, height: 40 }}>
        <Bot size={22} />
      </span>
      <div className="social-account__who">
        <strong>Social media manager</strong>
        {manager ? (
          <>
            <span className="social-account__state">
              <CheckCircle2 size={12} /> In {companyName}, on {connectionName(manager)}. Change its model or instructions in The Company.
            </span>
          </>
        ) : (
          <span>An agent in The Business that drafts posts for your accounts, tags and plans them, and tells you what went out. It never posts or schedules without your yes unless you allow it.</span>
        )}
        {!manager && !org && (
          <span className="social-account__state">
            Connect {companyName} to LiferOS first.{' '}
            <button type="button" className="settings-link" onClick={() => openSettings('connections')}>
              Open AI connections
            </button>
          </span>
        )}
        {note && <span className="social-account__state" role="status">{note}</span>}
        {problem && (
          <span className="social-account__state" data-bad="" role="alert">
            {problem}
          </span>
        )}
      </div>
      {!manager && org && (
        <div className="social-account__actions">
          <button type="button" className="btn-modern-primary" disabled={busy} onClick={() => void add()}>
            {busy ? 'Adding…' : `Add to ${companyName}`}
          </button>
        </div>
      )}
    </div>
  );
};
