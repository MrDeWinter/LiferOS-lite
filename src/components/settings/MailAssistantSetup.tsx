import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw, Zap } from 'lucide-react';
import type { AssistantSettings, MailAccount } from '../../lib/mail/types';
import { updateMailAccount } from '../../lib/mail/accounts';
import { assistantSettingsOf, sortNewEmails, useAssistantState } from '../../lib/mail/assistant';
import { addLiferosAgent, businessStatus, connectionName, type BusinessStatus } from '../../lib/business';
import { openSettings, useSettings } from '../../lib/settings';

/**
 * Settings → Mail → a mailbox → Mail assistant: sorting with Jev (with an
 * OpenRouter key), adding the agent to The Business, switching it on for this
 * mailbox, and choosing, one by one, what it may do. Says exactly what goes
 * where for each email before anything is sent.
 */
export const MailAssistantSetup: React.FC<{ personId: string; account: MailAccount }> = ({ personId, account }) => {
  const settings = assistantSettingsOf(account);
  const state = useAssistantState(personId);
  const hasJevKey = Boolean(useSettings().openRouterKey);
  const jevOn = hasJevKey && settings.jev !== false;
  const [status, setStatus] = useState<BusinessStatus | null | undefined>(undefined);
  const [companyId, setCompanyId] = useState<string | undefined>(settings.companyId);
  const [fromAgent, setFromAgent] = useState('');
  const [offer, setOffer] = useState(settings.offer);
  const [busy, setBusy] = useState<null | 'adding' | 'sorting'>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const save = useCallback((patch: Partial<AssistantSettings>) => updateMailAccount(personId, account.id, { assistant: { ...assistantSettingsOf(account), ...patch } }), [personId, account]);

  const load = useCallback(async () => {
    setStatus(undefined);
    const next = await businessStatus(companyId);
    setStatus(next);
    if (next?.companyId && next.companyId !== companyId) setCompanyId(next.companyId);
    if (next?.agents.length) setFromAgent((current) => current || next.agents[0]!.id);
  }, [companyId]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => setOffer(settings.offer), [settings.offer]);

  // Keep the saved agent in step with The Business (it may have been removed or added there).
  useEffect(() => {
    if (!status?.running || !status.companyId) return;
    const agentId = status.mailAssistant?.id;
    if (agentId !== settings.agentId || status.companyId !== settings.companyId) save({ companyId: status.companyId, agentId });
  }, [status, settings.agentId, settings.companyId, save]);

  const add = async () => {
    if (!status?.companyId) return;
    setBusy('adding');
    setError(null);
    try {
      const result = await addLiferosAgent(status.companyId, fromAgent, 'mail-assistant');
      save({ companyId: status.companyId, agentId: result.agentId });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const sortNow = async () => {
    setBusy('sorting');
    setError(null);
    setNote(null);
    try {
      const result = await sortNewEmails(personId, account);
      setNote(
        result === 'sent'
          ? `Sorted what ${jevOn ? 'the rules and Jev were sure about' : 'the rules could'}; the rest went to the Mail assistant in The Business. Its answer usually takes a minute or two.`
          : result === 'sorted'
            ? jevOn
              ? 'Sorted the new emails (by the rules and Jev).'
              : 'Sorted the new emails (they were plain cases, no AI needed).'
            : result === 'waiting'
              ? 'It’s still working on the last batch.'
              : 'There are no new emails to sort.',
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const pending = state.pending.find((p) => p.accountId === account.id);
  const problem = state.problems[account.id];
  const sortedAt = state.sortedAt[account.id];
  const choose = (key: 'sortNewsletters' | 'junkSpam' | 'starNeedsReply' | 'spotLeads', label: string) => (
    <label className="mail-check">
      <input type="checkbox" checked={settings[key]} disabled={!settings.enabled} onChange={(e) => save({ [key]: e.target.checked })} />
      {label}
    </label>
  );

  // Jev: quick decisions with the person's OpenRouter key (Settings → Keys & connections).
  const jevBlock = (
    <div className="mail-assistant__jev" aria-label="Jev">
      {hasJevKey ? (
        <label className="mail-check">
          <input type="checkbox" checked={settings.jev !== false} onChange={(e) => save({ jev: e.target.checked })} />
          <span>
            <Zap size={12} aria-hidden="true" /> Sort with Jev first: under a second per email
          </span>
        </label>
      ) : (
        <span className="settings-note">
          <Zap size={12} aria-hidden="true" /> With an OpenRouter key, Jev sorts each new email in under a second, and only the ones it isn’t sure about wait for the Mail assistant in The Business.{' '}
          <button type="button" className="settings-link" onClick={() => openSettings('api')}>
            Add a key in Keys &amp; connections
          </button>
        </span>
      )}
    </div>
  );

  // The Business: the Mail assistant agent, for what Jev isn't sure about (or for everything, without Jev).
  let business: React.ReactNode;
  if (status === undefined) business = <span className="settings-note">Looking for The Business…</span>;
  else if (status === null)
    business = (
      <span className="settings-note">
        {jevOn
          ? 'The Business runs in the LiferOS desktop app. Without it, emails Jev isn’t sure about keep Jev’s best guess as a note and aren’t moved.'
          : 'The Mail assistant works in The Business, which runs in the LiferOS desktop app. Open LiferOS on your computer to use it, or sort with Jev.'}
      </span>
    );
  else if (!status.running || status.companies.length === 0)
    business = (
      <>
        <span className="settings-note">{!status.running ? 'The Business isn’t running right now. Open The Business once to start it, then check again.' : 'The Business has no active organization yet. Set one up there, then check again.'}</span>
        <div>
          <button type="button" className="btn-modern-secondary" onClick={() => void load()}>
            <RefreshCw size={13} /> Check again
          </button>
        </div>
      </>
    );
  else
    business = (
      <>
        {status.companies.length > 1 && (
          <label className="settings-field">
            <span className="settings-field__label">Organization in The Business</span>
            <select className="settings-input" value={status.companyId} onChange={(e) => setCompanyId(e.target.value)}>
              {status.companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {status.mailAssistant ? (
          <span className="settings-note" data-tone="ok">
            The Mail assistant is in The Business, using {connectionName(status.mailAssistant)}.{status.mailAssistant.status === 'paused' ? ' It’s paused there right now.' : ''}
            {jevOn ? ' It decides what Jev isn’t sure about and writes up possible leads.' : ''}
          </span>
        ) : (
          <>
            <span className="settings-note">
              This adds a separate agent, the Mail assistant, to The Business{jevOn ? ', for the emails Jev isn’t sure about and to write up possible leads' : ''}. It doesn’t replace{' '}
              {status.lead?.name ?? 'your lead agent'}: it borrows the same AI connection (and subscription) and reports to it. Nothing is sent until you switch it on for a mailbox.
            </span>
            {status.agents.length ? (
              <label className="settings-field">
                <span className="settings-field__label">Use the AI connection of</span>
                <select className="settings-input" value={fromAgent} onChange={(e) => setFromAgent(e.target.value)}>
                  {status.agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} · {connectionName(a)}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <span className="settings-note">Add an agent to The Business first; the Mail assistant uses the same AI connection.</span>
            )}
            <div>
              <button type="button" className="btn-modern-primary" onClick={() => void add()} disabled={busy !== null || !status.agents.length}>
                {busy === 'adding' ? 'Adding the Mail assistant…' : 'Add the Mail assistant to The Business'}
              </button>
            </div>
          </>
        )}
      </>
    );

  // Switching on needs Jev or the Mail assistant in The Business.
  const canSort = jevOn || Boolean(status?.mailAssistant);
  const body = (
    <>
      {jevBlock}
      {business}
      {canSort && (
        <>
          <label className="mail-check">
            <input type="checkbox" checked={settings.enabled} onChange={(e) => save({ enabled: e.target.checked })} />
            Let the Mail assistant sort new emails in this mailbox
          </label>
          <div className="mail-assistant__choices" aria-label="What the Mail assistant may do">
            <span className="settings-field__label">What it may do (each can be undone in Mail → Sorted by The Business)</span>
            {choose('sortNewsletters', 'Move newsletters and promotions to a Newsletters folder')}
            {choose('junkSpam', 'Move obvious spam to Junk')}
            {choose('starNeedsReply', 'Star emails that need a reply')}
            {choose('spotLeads', 'Point out possible leads (you decide whether to add them to the CRM)')}
          </div>
          <label className="settings-field">
            <span className="settings-field__label">What you offer, in a sentence (helps it spot leads)</span>
            <textarea
              className="settings-input settings-input--text"
              rows={2}
              value={offer}
              disabled={!settings.enabled}
              placeholder="e.g. Route-planning software for logistics companies in the Nordics"
              onChange={(e) => setOffer(e.target.value)}
              onBlur={() => offer.trim() !== settings.offer && save({ offer: offer.trim() })}
              style={{ height: 'auto', padding: '0.5rem 0.65rem', resize: 'vertical' }}
            />
          </label>
          <span className="settings-note">
            For each new email it uses who it’s from, whether it was sent to you and to how many others, the subject, the date, the first lines (up to 500 characters, without the earlier emails it quotes),
            the names of attached files, whether it’s a newsletter, and whether the sender is in your CRM. Nothing else from your mailbox: never the files themselves or your password.{' '}
            {jevOn
              ? 'Those lines go to Jev through OpenRouter, with your key; only the emails Jev isn’t sure about, and possible leads, go on to the Mail assistant in The Business. '
              : 'Those lines go to the Mail assistant in The Business, at most 20 emails at a time. '}
            Mailings (with an unsubscribe link) and no-reply senders are sorted by LiferOS itself, without AI. Nothing is moved by AI: LiferOS does only what you tick above, and never moves emails
            from people in your CRM or ones you’ve starred or answered.
          </span>
          <label className="settings-field">
            <span className="settings-field__label">When it sorts (you don’t need to start it)</span>
            <select className="settings-input" value={settings.every ?? 'ten-minutes'} disabled={!settings.enabled} onChange={(e) => save({ every: e.target.value as AssistantSettings['every'] })}>
              <option value="ten-minutes">By itself: when LiferOS starts, then every 10 minutes while it’s open</option>
              <option value="hour">By itself: when LiferOS starts, then every hour while it’s open</option>
              <option value="asked">Only when I press “Sort new emails now”</option>
            </select>
          </label>
          {settings.enabled && (
            <>
              {pending && (
                <span className="settings-note">
                  Waiting for its answer to {pending.identifier ?? 'the last batch'} ({pending.emails.length} email{pending.emails.length === 1 ? '' : 's'}).
                </span>
              )}
              {!pending && sortedAt && <span className="settings-note">Last sorted {new Date(sortedAt).toLocaleString()}.</span>}
              {problem && (
                <span className="settings-note" data-tone="error">
                  <AlertTriangle size={12} /> {problem}
                </span>
              )}
              {note && <span className="settings-note">{note}</span>}
              <div>
                <button type="button" className="btn-modern-secondary" onClick={() => void sortNow()} disabled={busy !== null || Boolean(pending)}>
                  {busy === 'sorting' ? 'Sorting…' : 'Sort new emails now'}
                </button>
              </div>
            </>
          )}
        </>
      )}
    </>
  );

  return (
    <div className="settings-field mail-assistant">
      <span className="settings-field__label">Mail assistant (The Business)</span>
      <span className="settings-note">Sorts new emails while LiferOS is open: what needs a reply, newsletters, notifications and spam, and points out possible leads. Jev sorts in under a second; the Mail assistant in The Business takes what Jev isn’t sure about.</span>
      {body}
      {error && (
        <span className="settings-note" data-tone="error">
          {error}
        </span>
      )}
    </div>
  );
};
