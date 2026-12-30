import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Lock, Mail, Plus } from 'lucide-react';
import { usePeople } from '../../lib/people';
import { openWorkspacePage } from '../../lib/settings';
import { confirmAction } from '../../lib/confirm';
import { askForMailSetup, removeMailAccount, updateMailAccount, useMailStore } from '../../lib/mail/accounts';
import type { MailAccount } from '../../lib/mail/types';
import { checkDeliverability, type DeliverabilityCheck } from '../../lib/mail/relay';
import { SectionHead } from './SectionHead';
import { MailAssistantSetup } from './MailAssistantSetup';
import { CategoriesCard, CopilotCard, InboxCard, SignaturesField, TemplatesCard } from './MailPrefsCards';

/**
 * Whether other mail servers can tell this address's emails are really from it.
 * A domain that doesn't say who may send for it (SPF) or doesn't sign what it
 * sends (DKIM) gets put in spam, above all while the address is new. Only public DNS is read.
 */
const DeliveryCheck: React.FC<{ email: string }> = ({ email }) => {
  const [check, setCheck] = useState<DeliverabilityCheck | null>(null);
  const [state, setState] = useState<'checking' | 'done' | 'failed'>('checking');
  const [problem, setProblem] = useState<string | null>(null);
  const run = useCallback(() => {
    setState('checking');
    setProblem(null);
    checkDeliverability(email)
      .then((result) => {
        setCheck(result);
        setState('done');
      })
      .catch((error: unknown) => {
        setProblem(error instanceof Error ? error.message : String(error));
        setState('failed');
      });
  }, [email]);
  useEffect(() => run(), [run]);

  const mark = (ok: boolean) => (ok ? <CheckCircle2 size={14} className="mail-delivery__ok" aria-label="Set up" /> : <AlertTriangle size={14} className="mail-delivery__missing" aria-label="Missing" />);
  const where = check?.service ? `with ${check.service}` : 'where your domain’s records (DNS) are kept';

  return (
    <div className="settings-field">
      <span className="settings-field__label">Will your emails reach people’s inboxes?</span>
      {state === 'checking' && <span className="settings-note">Checking {email.split('@')[1]}…</span>}
      {state === 'failed' && (
        <span className="settings-note" data-tone="error">
          Couldn’t check: {problem}
        </span>
      )}
      {state === 'done' && check?.personal && (
        <span className="settings-note" data-tone="ok">
          <CheckCircle2 size={12} /> Your mail service looks after this for {check.domain} addresses.
        </span>
      )}
      {state === 'done' && check && !check.personal && check.spf && check.dkim && check.dmarc && (
        <>
          <ul className="mail-delivery">
            <li>
              {mark(check.spf.ok && check.spf.coversService !== false)}
              <div>
                <span className="mail-delivery__title">
                  <strong>Your domain says who may send its email</strong> <span className="mail-delivery__name">(SPF)</span>
                </span>
                {!check.spf.ok && (
                  <span className="mail-delivery__fix">
                    Missing. Add a TXT record for {check.domain}: <code>{check.spf.suggested}</code>
                  </span>
                )}
                {check.spf.ok && check.spf.coversService === false && (
                  <span className="mail-delivery__fix">
                    It doesn’t name {check.service}, which sends your email. Change it to: <code>{check.spf.suggested}</code>
                  </span>
                )}
              </div>
            </li>
            <li>
              {mark(check.dkim.ok)}
              <div>
                <span className="mail-delivery__title">
                  <strong>Your emails are signed</strong> <span className="mail-delivery__name">(DKIM)</span>
                </span>
                {!check.dkim.ok && <span className="mail-delivery__fix">Missing. {check.help ?? 'Your mail service shows the signing key (a TXT record) to add.'}</span>}
              </div>
            </li>
            <li>
              {mark(check.dmarc.ok)}
              <div>
                <span className="mail-delivery__title">
                  <strong>Fake emails in your name are reported</strong> <span className="mail-delivery__name">(DMARC)</span>
                </span>
                {!check.dmarc.ok && (
                  <span className="mail-delivery__fix">
                    Missing. Add a TXT record for _dmarc.{check.domain}: <code>{check.dmarc.suggested}</code>
                  </span>
                )}
              </div>
            </li>
          </ul>
          {(!check.spf.ok || !check.dkim.ok) && (
            <span className="settings-note">
              Without the first two, Gmail and others often put your emails in spam, above all from a new address. Set them up {where}; changes can take a few hours to show.
            </span>
          )}
        </>
      )}
      <div>
        <button type="button" className="btn-modern-secondary" onClick={run} disabled={state === 'checking'}>
          Check again
        </button>
      </div>
    </div>
  );
};

/** One mailbox: the name people see, its signature, and taking it off this device. */
const MailboxCard: React.FC<{ personId: string; account: MailAccount }> = ({ personId, account }) => {
  const [name, setName] = useState(account.name);
  const [signature, setSignature] = useState(account.signature);
  useEffect(() => {
    setName(account.name);
    setSignature(account.signature);
  }, [account.name, account.signature]);

  const remove = async () => {
    const ok = await confirmAction({
      title: `Remove ${account.email} from this device?`,
      description: 'Its mail stays on your mail server, untouched. You can add the mailbox again any time.',
      confirmLabel: 'Remove Mailbox',
    });
    if (ok) removeMailAccount(personId, account.id);
  };

  return (
    <section className="settings-card">
      <div className="settings-card__head">
        <span className="settings-card__icon" style={{ background: 'linear-gradient(145deg, #5ac8fa, #0071a4)' }}>
          <Mail size={16} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="t-headline">{account.email}</div>
          <div className="t-footnote">
            Incoming {account.imap.host}:{account.imap.port} · Outgoing {account.smtp.host}:{account.smtp.port}
          </div>
        </div>
        <button type="button" className="btn-modern-secondary settings-danger" onClick={() => void remove()}>
          Remove…
        </button>
      </div>
      <label className="settings-field">
        <span className="settings-field__label">Your name on what you send</span>
        <input
          className="settings-input settings-input--text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name.trim() !== account.name && updateMailAccount(personId, account.id, { name: name.trim() })}
        />
      </label>
      <label className="settings-field">
        <span className="settings-field__label">Signature (added under what you write)</span>
        <textarea
          className="settings-input settings-input--text"
          rows={3}
          value={signature}
          onChange={(e) => setSignature(e.target.value)}
          onBlur={() => signature !== account.signature && updateMailAccount(personId, account.id, { signature })}
          style={{ height: 'auto', padding: '0.5rem 0.65rem', resize: 'vertical' }}
        />
      </label>
      <div className="settings-field">
        <label className="mail-check">
          <input type="checkbox" checked={account.logToCrm !== false} onChange={(e) => updateMailAccount(personId, account.id, { logToCrm: e.target.checked })} />
          Put emails with people in your CRM on their timelines
        </label>
        <span className="settings-note">
          Only emails with leads and contacts in your own CRM spaces, while LiferOS is open. In a space someone shares with you, an email goes on a timeline when you put it there or send it from the record.
        </span>
      </div>
      <SignaturesField personId={personId} account={account} />
      <DeliveryCheck email={account.email} />
      <MailAssistantSetup personId={personId} account={account} />
    </section>
  );
};

/** Settings → Mail: the mailboxes on this device. */
export const MailSection: React.FC = () => {
  const { me } = usePeople();
  const store = useMailStore(me.id);
  return (
    <>
      <SectionHead
        title="Mail"
        scope="On this device"
        intro={
          <>
            <Lock size={12} style={{ display: 'inline', verticalAlign: '-1px' }} /> Mailboxes and their passwords are kept on this device only. Your mail stays on your mail server; on another device, add the mailbox there.
          </>
        }
      />
      {store.accounts.map((a) => (
        <MailboxCard key={a.id} personId={me.id} account={a} />
      ))}
      <section className="settings-card">
        <div className="settings-row">
          <div>
            <div className="t-headline">{store.accounts.length ? 'Another mailbox' : 'No mailboxes on this device yet'}</div>
            <div className="t-footnote">Any provider: your own domain, Gmail (with an app password), Outlook, iCloud and others.</div>
          </div>
          <button
            type="button"
            className="btn-modern-primary"
            onClick={() => {
              askForMailSetup();
              openWorkspacePage('mail');
            }}
          >
            <Plus size={14} /> Add a mailbox
          </button>
        </div>
      </section>
      <InboxCard personId={me.id} />
      <CopilotCard personId={me.id} />
      <CategoriesCard personId={me.id} />
      <TemplatesCard personId={me.id} />
    </>
  );
};
