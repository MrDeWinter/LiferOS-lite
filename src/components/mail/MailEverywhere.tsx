import React, { useEffect, useState } from 'react';
import { CheckCircle2, Undo2 } from 'lucide-react';
import type { MailAccount } from '../../lib/mail/types';
import { askForMailSetup, useMailStore } from '../../lib/mail/accounts';
import { onComposeRequest, openCompose, type ComposeRequest } from '../../lib/mail/compose';
import { takeBack, useOutbox, useOutboxRunner } from '../../lib/mail/outbox';
import { useMailPrefsOnline } from '../../lib/mail/prefs';
import { useMailRules, useMailTimers } from '../../lib/mail/rulesRunner';
import { useLeader } from '../../lib/leader';
import { logsToCrm, useCrmMailChecks } from '../../lib/mail/crmMail';
import { assistantReady, useMailAssistant } from '../../lib/mail/assistant';
import { personName } from '../../lib/mail/display';
import { useMyCrm } from '../../lib/crm/useMyCrm';
import { openWorkspacePage, useSettings } from '../../lib/settings';
import { useCampaignRunner } from '../../lib/crm/campaigns';
import { useReplyWatch } from '../../lib/crm/useReplyWatch';
import { usePeople } from '../../lib/people';
import { CrmDialog } from '../crm/forms';
import { ComposeDialog } from './ComposeDialog';
import '../crm/crm.css';
import './mail.css';
import './mail-more.css';

/** A link that opens the person's own email app, addressed and with the subject filled in. */
function mailtoFor(request: ComposeRequest): string {
  // Addresses stay readable ("@" as it is); only what would break the link is encoded.
  const to = (request.to ?? []).map((a) => a.address.replace(/[?#&%]/g, (c) => encodeURIComponent(c))).join(',');
  const query = new URLSearchParams(request.subject ? { subject: request.subject } : {}).toString().replace(/\+/g, '%20');
  return `mailto:${to}${query ? `?${query}` : ''}`;
}

/** Writing an email from anywhere (a CRM record's Write email), in the person's own mailbox. */
const ComposeHost: React.FC<{ accounts: MailAccount[]; lastAccountId?: string }> = ({ accounts, lastAccountId }) => {
  const [request, setRequest] = useState<ComposeRequest | null>(null);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);

  useEffect(
    () =>
      onComposeRequest((next) => {
        setAccountId(next.accountId ?? null);
        setRequest(next);
      }),
    [],
  );
  useEffect(() => {
    if (!sent) return;
    const timer = window.setTimeout(() => setSent(null), 5000);
    return () => window.clearTimeout(timer);
  }, [sent]);

  const account = accounts.find((a) => a.id === accountId) ?? accounts.find((a) => a.id === lastAccountId) ?? accounts[0] ?? null;
  const to = request?.to?.length ? request.to.map((a) => personName(a)).join(', ') : null;

  return (
    <>
      {account ? (
        <ComposeDialog account={account} accounts={accounts} onChangeAccount={setAccountId} request={request} folder="INBOX" sentFolder={null} onClose={() => setRequest(null)} onSent={setSent} />
      ) : (
        <CrmDialog
          open={request !== null}
          onOpenChange={(open) => !open && setRequest(null)}
          title={to ? `Write to ${to}` : 'Write an email'}
          description="There’s no mailbox on this device yet. Add yours to write from LiferOS (what you send then goes on the CRM timeline), or write in your own email app."
          width={480}
          onSubmit={() => {
            setRequest(null);
            askForMailSetup();
            openWorkspacePage('mail');
          }}
          footer={
            <>
              <button type="button" className="btn-modern-secondary" onClick={() => setRequest(null)}>
                Cancel
              </button>
              {request && (
                <a className="btn-modern-secondary" href={mailtoFor(request)} onClick={() => setRequest(null)}>
                  Use My Email App
                </a>
              )}
              <button type="submit" className="btn-modern-primary">
                Add a Mailbox
              </button>
            </>
          }
        >
          <span />
        </CrmDialog>
      )}
      {sent && (
        <div className="mail-sent-note" role="status">
          <CheckCircle2 size={15} />
          {sent}
        </div>
      )}
    </>
  );
};

/**
 * While LiferOS is open: checks the person's mailboxes for emails with CRM
 * people, and lets the Mail assistant sort new emails (the CRM is loaded for
 * both: it says whose emails are never moved).
 */
const MailWork: React.FC<{ personId: string; accounts: MailAccount[] }> = ({ personId, accounts }) => {
  const source = useMyCrm();
  useCrmMailChecks(personId, accounts, source);
  useMailAssistant(personId, accounts);
  return null;
};

/**
 * Mail's parts that work anywhere in LiferOS: writing an email from a CRM
 * record, putting emails with CRM people on their timelines while LiferOS is
 * open, and the Mail assistant sorting new emails (for the mailboxes on this
 * device that have them switched on). Also CRM campaigns (Mailjet) going out
 * and their results coming in, when this device has Mailjet keys.
 */
export const MailEverywhere: React.FC = () => {
  const { me, client, mode } = usePeople();
  const store = useMailStore(me.id);
  const settings = useSettings();
  useMailPrefsOnline(me.id, mode === 'online' ? client : null);
  return (
    <>
      <ComposeHost accounts={store.accounts} lastAccountId={store.lastAccountId} />
      {store.accounts.some((a) => logsToCrm(a) || assistantReady(a)) && <MailWork personId={me.id} accounts={store.accounts} />}
      {store.accounts.length > 0 && <InboxWork personId={me.id} accounts={store.accounts} />}
      <UndoSend personId={me.id} />
      {settings.mailjetApiKey && settings.mailjetSecretKey && <CampaignWork personId={me.id} name={me.name} />}
      <ReplyWork personId={me.id} />
    </>
  );
};

/**
 * While LiferOS is open, for each person (one window each): rules on new mail, snoozed emails coming back, flags
 * that are due, and the outbox sending scheduled emails and the ones held for Undo.
 */
const InboxWork: React.FC<{ personId: string; accounts: MailAccount[] }> = ({ personId, accounts }) => {
  const source = useMyCrm();
  const outboxLeader = useLeader(`liferos-mail-outbox-${personId}`);
  useOutboxRunner(personId, outboxLeader);
  useMailRules(personId, accounts, source !== null);
  useMailTimers(personId, accounts);
  return null;
};

/** "Sending… Undo" for an email in its few seconds (in every window, so it can be taken back from any). */
const UndoSend: React.FC<{ personId: string }> = ({ personId }) => {
  const items = useOutbox(personId).filter((i) => i.kind === 'undo' && i.status === 'waiting');
  const [, tick] = useState(0);
  useEffect(() => {
    if (!items.length) return;
    const timer = window.setInterval(() => tick((t) => t + 1), 500);
    return () => window.clearInterval(timer);
  }, [items.length]);
  const item = items[items.length - 1];
  if (!item) return null;
  const left = Math.max(0, Math.ceil((Date.parse(item.sendAt) - Date.now()) / 1000));
  return (
    <div className="mail-sent-note mail-undo-send" role="status">
      <CheckCircle2 size={15} />
      Sending to {item.mail.to.map((a) => personName(a)).join(', ')}{left ? ` in ${left} s` : '…'}
      <button
        type="button"
        className="btn-modern-ghost"
        onClick={async () => {
          const taken = await takeBack(item.id);
          if (!taken) return;
          openCompose({ kind: taken.draft.kind, accountId: taken.accountId, original: taken.draft.original, folder: taken.draft.folder, inReplyTo: taken.draft.inReplyTo, references: taken.draft.references, recordId: taken.recordId, draft: { ...taken.draft, outboxId: taken.id } });
        }}
      >
        <Undo2 size={13} /> Undo
      </button>
    </div>
  );
};

/** Leads waiting past their space's reply target, told about once (lib/crm/useReplyWatch.ts). */
const ReplyWork: React.FC<{ personId: string }> = ({ personId }) => {
  useReplyWatch(personId);
  return null;
};

/** Due campaign emails, results and replies, while LiferOS is open (lib/crm/campaigns.ts). */
const CampaignWork: React.FC<{ personId: string; name: string }> = ({ personId, name }) => {
  const source = useMyCrm();
  useCampaignRunner(personId, name, source !== null);
  return null;
};
