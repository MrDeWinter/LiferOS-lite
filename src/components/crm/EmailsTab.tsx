import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Paperclip, Search } from 'lucide-react';
import type { CrmActivity, CrmRecord, EmailParty } from '../../types/crm';
import { removeEmailFromTimeline, useCrmState } from '../../lib/crm/store';
import { addressesOf, emailsFor, peopleOf } from '../../lib/crm/emails';
import { RECORD_TYPES, recordTitle } from '../../lib/crm/schema';
import { formatFullDate, formatRelative } from '../../lib/crm/format';
import { askForMailSetup, useMailStore } from '../../lib/mail/accounts';
import { openCompose } from '../../lib/mail/compose';
import { findEarlierEmails } from '../../lib/mail/crmMail';
import { replySubject } from '../../lib/mail/display';
import { warmMailbox } from '../../lib/mail/relay';
import { folderRoles } from '../../lib/mail/whereabouts';
import { openWorkspacePage } from '../../lib/settings';
import { confirmAction } from '../../lib/confirm';
import { EmailReaderDialog, findTimelineEmail } from '../mail/EmailReaderDialog';
import { RecordAvatar } from './cells';
import { firstName, useCrm } from './CrmContext';

/**
 * Emails on CRM records: a record's Emails tab (Frappe's Emails tab) and the
 * email entries on its timeline. A deal shows its contacts' emails too, and a
 * company its people's. Emails are written in your own mailbox (Mail) and go on
 * the timeline when they're sent or received.
 */

const partyName = (p: EmailParty) => p.name || p.address;
const namesOf = (list: EmailParty[]) => (list.length > 2 ? `${partyName(list[0]!)} and ${list.length - 1} others` : list.map(partyName).join(' and '));

/**
 * Opens "Write email" from a record (in the person's own mailbox), addressed to
 * its people. What's sent goes on the record's timeline when they can change it.
 */
export function writeEmailFrom(record: CrmRecord, to: EmailParty[], onTimeline = true): void {
  openCompose({ kind: 'new', to: to.map((p) => ({ name: p.name, address: p.address })), recordId: onTimeline ? record.id : undefined });
}

/**
 * Answers an email on the timeline: to whoever it's from (or, one you sent, to
 * the same people), in the same conversation. The answer goes on the record's
 * timeline when the person can change the record's space.
 */
function reply(entry: CrmActivity, record: CrmRecord, onTimeline: boolean): void {
  const e = entry.email!;
  openCompose({
    kind: 'new',
    to: (e.direction === 'in' ? [e.from] : e.to).map((p) => ({ name: p.name, address: p.address })),
    subject: replySubject(e.subject, 'reply'),
    inReplyTo: e.messageId,
    references: [...(e.references ?? []), e.messageId],
    recordId: onTimeline ? record.id : undefined,
  });
}

/**
 * One email: who it's between, its subject and its first lines. Clicking it
 * opens the whole email (EmailReaderDialog) to read, reply, reply to all or forward.
 */
export const EmailCard: React.FC<{ entry: CrmActivity; record: CrmRecord; showWhen?: boolean }> = ({ entry, record, showWhen = true }) => {
  const { personId, canEdit, ctx, navigate } = useCrm();
  const mail = useMailStore(personId);
  const [reading, setReading] = useState(false);
  const resting = useRef<number | null>(null);
  // Resting on an email starts finding it in the mailbox, so it opens quickly.
  const findAhead = () => {
    if (resting.current !== null || mail.accounts.length === 0) return;
    resting.current = window.setTimeout(() => {
      resting.current = null;
      void findTimelineEmail(mail.accounts, mail.lastAccountId, entry);
    }, 150);
  };
  const stopAhead = () => {
    if (resting.current !== null) window.clearTimeout(resting.current);
    resting.current = null;
  };
  useEffect(() => stopAhead, []);
  const e = entry.email!;
  const subject = e.subject || '(no subject)';
  // An email that's on one of the record's people rather than on the record itself.
  const holder = entry.recordId !== record.id ? ctx.lookup.get(entry.recordId) : undefined;

  const remove = async () => {
    const where = holder ? `${recordTitle(holder)}’s timeline` : `this ${RECORD_TYPES[record.type].label.toLowerCase()}’s timeline`;
    const ok = await confirmAction({
      title: 'Take this email off the timeline?',
      description: `It’s taken off ${where} for everyone in this space, and isn’t put back when mail is checked. It stays in the mailbox it came from.`,
      confirmLabel: 'Remove Email',
    });
    if (ok) removeEmailFromTimeline(personId, entry.id);
  };

  return (
    <article className="crm-email" data-direction={e.direction}>
      <div
        className="crm-email__open"
        role="button"
        tabIndex={0}
        aria-label={`Open the email “${subject}”`}
        onPointerEnter={findAhead}
        onPointerLeave={stopAhead}
        onFocus={findAhead}
        onClick={() => setReading(true)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            setReading(true);
          }
        }}
      >
        <header className="crm-email__head">
          <span className="crm-email__dir" aria-hidden="true">
            {e.direction === 'in' ? <ArrowDownLeft size={13} /> : <ArrowUpRight size={13} />}
          </span>
          <span className="crm-email__who">
            <strong>{partyName(e.from)}</strong> to {namesOf(e.to) || 'nobody'}
            {e.cc?.length ? <span className="crm-email__cc"> · copy to {namesOf(e.cc)}</span> : null}
          </span>
          {showWhen && (
            <time className="crm-timeline__time" dateTime={entry.at} title={formatFullDate(entry.at)}>
              {formatRelative(entry.at)}
            </time>
          )}
        </header>
        <h4 className="crm-email__subject">{subject}</h4>
        {/* The first lines (blank lines left out, so they show more of what it says). */}
        {e.text && <p className="crm-email__text">{e.text.replace(/\n\s*\n/g, '\n')}</p>}
        {e.files?.length ? (
          <p className="crm-email__files">
            <Paperclip size={12} aria-hidden="true" /> {e.files.join(', ')}
          </p>
        ) : null}
      </div>
      <footer className="crm-email__foot">
        <button type="button" className="crm-timeline__link" onClick={() => reply(entry, record, canEdit)}>
          Reply
        </button>
        {canEdit && (
          <button type="button" className="crm-timeline__link" onClick={() => void remove()}>
            Remove
          </button>
        )}
        {holder && (
          <button type="button" className="crm-chip crm-email__holder" onClick={() => navigate({ page: 'record', type: holder.type, id: holder.id, tab: 'emails' })} title={`On ${recordTitle(holder)}’s timeline`}>
            <RecordAvatar record={holder} size={16} /> {recordTitle(holder)}
          </button>
        )}
      </footer>
      {reading && <EmailReaderDialog entry={entry} record={record} onTimeline={canEdit} onReplyFromTimeline={() => reply(entry, record, canEdit)} onClose={() => setReading(false)} />}
    </article>
  );
};

/** A record's Emails tab: its emails, newest first, and looking for earlier ones in your mailbox. */
export const EmailsTab: React.FC<{ record: CrmRecord }> = ({ record }) => {
  const { personId, people: everyone, space, canEdit } = useCrm();
  const crm = useCrmState();
  const mail = useMailStore(personId);
  const [looking, setLooking] = useState<{ busy: boolean; result?: string }>({ busy: false });
  const emails = useMemo(() => emailsFor(crm, record), [crm, record]);
  const addresses = useMemo(() => addressesOf(crm, record), [crm, record]);
  const account = mail.accounts.find((a) => a.id === mail.lastAccountId) ?? mail.accounts[0] ?? null;
  const label = RECORD_TYPES[record.type].label.toLowerCase();
  const who = addresses.length === 1 ? addresses[0]!.name : recordTitle(record);

  // Emails here open from the mailbox: sign in to it now, and have the newest one ready.
  const newest = emails[0];
  useEffect(() => {
    if (!account) return;
    void warmMailbox(account).catch(() => undefined);
    void folderRoles(account).catch(() => undefined);
    if (newest) void findTimelineEmail(mail.accounts, mail.lastAccountId, newest);
    // Once per record (and mailbox), not on every change to the CRM.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account?.id, record.id]);

  const lookEarlier = async () => {
    if (!account || addresses.length === 0) return;
    setLooking({ busy: true });
    try {
      const { found, added } = await findEarlierEmails(
        personId,
        account,
        peopleOf(crm, record),
        crm.source,
      );
      setLooking({
        busy: false,
        result: added ? `Found ${added} more email${added === 1 ? '' : 's'} in ${account.email}.` : found ? 'Every email found in your mailbox is here already.' : `No emails with ${who} in ${account.email}.`,
      });
    } catch (error) {
      setLooking({ busy: false, result: error instanceof Error ? error.message : String(error) });
    }
  };

  // In someone else's space, emails only come here when this person puts them here.
  const owner = space.ownerId === personId ? null : firstName(everyone[space.ownerId]?.name ?? 'someone else');
  const noAddress =
    record.type === 'lead' || record.type === 'contact' ? `Add an email address to this ${label} to email them from here.` : `None of this ${label}’s people have an email address yet.`;

  return (
    <div className="crm-emails-tab">
      {addresses.length > 0 && canEdit && (
        <div className="crm-emails__bar">
          {account ? (
            <button type="button" className="btn-modern-ghost" onClick={() => void lookEarlier()} disabled={looking.busy}>
              <Search size={13} /> {looking.busy ? 'Looking…' : 'Find earlier emails'}
            </button>
          ) : (
            <button
              type="button"
              className="btn-modern-ghost"
              onClick={() => {
                askForMailSetup();
                openWorkspacePage('mail');
              }}
            >
              Add your mailbox
            </button>
          )}
          <span role="status">{looking.result ?? (account ? `Looks in the Inbox and Sent of ${account.email}.` : 'Your emails with them show up here once your mailbox is in Mail.')}</span>
        </div>
      )}
      {emails.length === 0 ? (
        <p className="crm-empty-inline">
          {addresses.length === 0
            ? noAddress
            : owner
              ? `No emails with ${who} here yet. This space is ${owner}’s, so your emails come here when you send them from here, put them here from Mail, or find them with Find earlier emails.`
              : `No emails with ${who} yet. Emails you send or receive show up here by themselves while LiferOS is open.`}
        </p>
      ) : (
        <ol className="crm-emails">
          {emails.map((entry) => (
            <li key={entry.id}>
              <EmailCard entry={entry} record={record} />
            </li>
          ))}
        </ol>
      )}
    </div>
  );
};
