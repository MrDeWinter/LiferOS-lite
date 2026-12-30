import React, { useEffect, useState } from 'react';
import { Forward, Paperclip, Reply, ReplyAll } from 'lucide-react';
import type { CrmActivity, CrmRecord, EmailParty } from '../../types/crm';
import type { MailAccount, MailMessage } from '../../lib/mail/types';
import { locateEmail, openMessage, setFlags } from '../../lib/mail/relay';
import { useMailStore } from '../../lib/mail/accounts';
import { openCompose, type ComposeKind } from '../../lib/mail/compose';
import { addressLine, fullMailDate, initialsFor, personName } from '../../lib/mail/display';
import { folderRoles, rememberWhere, whereIs } from '../../lib/mail/whereabouts';
import { usePeople } from '../../lib/people';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../ui/dialog';
import { CrmMailStrip } from './CrmMailStrip';
import { ConversationView } from './ConversationView';

type Reading =
  | { kind: 'finding' }
  | { kind: 'found'; account: MailAccount; folder: string; message: MailMessage }
  /** Not in any mailbox on this device: the timeline's copy is shown instead. */
  | { kind: 'elsewhere'; why: 'no-mailbox' | 'not-here' | 'problem'; problem?: string };

const asAddress = (p: EmailParty) => ({ name: p.name, address: p.address });
const bare = (id: string | null | undefined) => (id ?? '').trim().replace(/^<|>$/g, '').toLowerCase();

/**
 * Finds an email in a mailbox: where it was last seen (remembered on this
 * device, checked against what comes back), otherwise searched for by its
 * Message-ID, the likeliest folder first (Sent for one you sent).
 */
async function findIn(account: MailAccount, messageId: string, sent: boolean): Promise<{ folder: string; message: MailMessage } | null> {
  const hint = whereIs(account.id, messageId);
  if (hint) {
    const message = await openMessage(account, hint.folder, hint.uid).catch(() => null);
    if (message && bare(message.messageId) === bare(messageId)) return { folder: hint.folder, message };
  }
  const roles = await folderRoles(account).catch(() => ({}) as Record<string, string>);
  const usual = ['INBOX', roles.archive, roles.all];
  const order = [...new Set((sent ? [roles.sent, ...usual] : [...usual, roles.sent]).filter((f): f is string => Boolean(f)))];
  const where = await locateEmail(account, messageId, order);
  if (!where) return null;
  rememberWhere(account.id, messageId, where.folder, where.uid);
  return { folder: where.folder, message: await openMessage(account, where.folder, where.uid) };
}

type Found = { account: MailAccount; folder: string; message: MailMessage };
type Finding = Promise<Found | { problem: string } | null>;
/** Emails being found or found lately (a click after resting on a card finds it ready). */
const finding = new Map<string, { at: number; got: Finding }>();
const FINDING_KEEP_MS = 2 * 60_000;

/**
 * Finds a timeline email in the person's mailboxes on this device, the one
 * used last first. Started early (resting on the card, the Emails tab's
 * newest), so opening it is quick; what's found is kept for two minutes,
 * nothing is kept when it isn't found.
 */
export function findTimelineEmail(accounts: MailAccount[], lastAccountId: string | null | undefined, entry: CrmActivity): Finding {
  const e = entry.email!;
  const ordered = [...accounts].sort((a, b) => Number(b.id === lastAccountId) - Number(a.id === lastAccountId));
  const key = `${ordered.map((a) => a.id).join(',')}|${bare(e.messageId)}`;
  const known = finding.get(key);
  if (known && Date.now() - known.at < FINDING_KEEP_MS) return known.got;
  const got: Finding = (async () => {
    let problem: string | null = null;
    for (const account of ordered) {
      try {
        const found = await findIn(account, e.messageId, e.direction === 'out');
        if (found) return { account, ...found };
      } catch (error) {
        problem = error instanceof Error ? error.message : String(error);
      }
    }
    return problem ? { problem } : null;
  })();
  finding.set(key, { at: Date.now(), got });
  while (finding.size > 20) finding.delete(finding.keys().next().value!);
  void got.then((result) => (!result || 'problem' in result) && finding.delete(key));
  return got;
}

/**
 * An email from a CRM timeline, opened whole with the rest of its conversation
 * (ConversationView): found in the person's own mailbox and drawn as Mail
 * draws it, with everyone on it, its pictures on request and its files, and
 * Reply, Reply all and Forward. What the timeline kept shows at once while
 * it's found. Opening it marks it read in the mailbox, as reading it in Mail
 * does. An email that isn't in a mailbox on this device shows what the timeline kept.
 */
export const EmailReaderDialog: React.FC<{
  entry: CrmActivity;
  /** The record it's opened from: what's written from here goes on its timeline (when `onTimeline`). */
  record: CrmRecord;
  onTimeline: boolean;
  /** Replying when the email isn't in a mailbox here (from what the timeline knows). */
  onReplyFromTimeline: () => void;
  onClose: () => void;
}> = ({ entry, record, onTimeline, onReplyFromTimeline, onClose }) => {
  const { me, people } = usePeople();
  const store = useMailStore(me.id);
  const e = entry.email!;
  const [reading, setReading] = useState<Reading>({ kind: 'finding' });

  // Look for it in this person's mailboxes on this device, the one used last first.
  useEffect(() => {
    let alive = true;
    if (store.accounts.length === 0) {
      setReading({ kind: 'elsewhere', why: 'no-mailbox' });
      return;
    }
    void findTimelineEmail(store.accounts, store.lastAccountId, entry).then((got) => {
      if (!alive) return;
      if (!got || 'problem' in got) {
        setReading(got ? { kind: 'elsewhere', why: 'problem', problem: got.problem } : { kind: 'elsewhere', why: 'not-here' });
        return;
      }
      setReading({ kind: 'found', account: got.account, folder: got.folder, message: { ...got.message, seen: true } });
      // Read here is read in the mailbox too.
      if (!got.message.seen) void setFlags(got.account, got.folder, [got.message.uid], { add: ['\\Seen'] }).catch(() => {});
    });
    return () => {
      alive = false;
    };
    // Once per email opened; mailboxes changing meanwhile don't start it over.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry.id]);

  const found = reading.kind === 'found' ? reading : null;

  const answer = (kind: ComposeKind, message: MailMessage, folder: string) => {
    if (!found) return;
    openCompose({ kind, original: message, folder, accountId: found.account.id, recordId: onTimeline ? record.id : undefined });
    onClose();
  };

  // Who put it on the timeline: the mailbox it's in, when that's someone else's.
  const holder = entry.actorId !== me.id ? (people.find((p) => p.id === entry.actorId)?.name.split(' ')[0] ?? 'someone else') : null;
  const elsewhere =
    reading.kind !== 'elsewhere'
      ? null
      : reading.why === 'problem'
        ? `Your mailbox couldn’t be reached (${reading.problem}), so this is what the timeline kept of it.`
        : holder
          ? `It’s in ${holder}’s mailbox, so this is what the timeline kept of it.`
          : reading.why === 'no-mailbox'
            ? 'There’s no mailbox on this device, so this is what the timeline kept of it. Add your mailbox in Mail to read whole emails here.'
            : 'It isn’t in your mailbox any more (moved or deleted), so this is what the timeline kept of it.';

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="crm-dialog mail-reader-dialog" style={{ maxWidth: 'min(880px, calc(100% - 2rem))' }}>
        <DialogHeader>
          <DialogTitle>{found?.message.subject || e.subject || '(no subject)'}</DialogTitle>
        </DialogHeader>
        <div className="mail-toolbar mail-reader-dialog__toolbar" role="toolbar" aria-label="Email actions">
          {found ? (
            <>
              <button type="button" className="btn-modern-ghost" onClick={() => answer('reply', found.message, found.folder)}>
                <Reply size={14} /> Reply
              </button>
              <button type="button" className="btn-modern-ghost" onClick={() => answer('replyAll', found.message, found.folder)}>
                <ReplyAll size={14} /> Reply all
              </button>
              <button type="button" className="btn-modern-ghost" onClick={() => answer('forward', found.message, found.folder)}>
                <Forward size={14} /> Forward
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn-modern-ghost"
              disabled={reading.kind === 'finding'}
              onClick={() => {
                onReplyFromTimeline();
                onClose();
              }}
            >
              <Reply size={14} /> Reply
            </button>
          )}
        </div>

        <div className="mail-reader-dialog__scroll">
          {found ? (
            <ConversationView
              account={found.account}
              folder={found.folder}
              message={found.message}
              onAnswer={answer}
              extras={<CrmMailStrip account={found.account} message={found.message} onOpenRecord={onClose} />}
            />
          ) : (
            <>
              {/* What the timeline kept shows at once; the whole email follows. */}
              <header className="mail-reader__from">
                <span className="mail-avatar" aria-hidden="true">
                  {initialsFor(asAddress(e.from))}
                </span>
                <div className="mail-reader__people">
                  <div>
                    <strong>{personName(asAddress(e.from))}</strong>
                    {e.from.name && <span className="mail-reader__address"> {e.from.address}</span>}
                  </div>
                  {e.to.length > 0 && <div className="mail-reader__line">To: {addressLine(e.to.map(asAddress))}</div>}
                  {(e.cc ?? []).length > 0 && <div className="mail-reader__line">Cc: {addressLine((e.cc ?? []).map(asAddress))}</div>}
                </div>
                <time className="mail-reader__date" dateTime={entry.at}>
                  {fullMailDate(entry.at)}
                </time>
              </header>
              {reading.kind === 'finding' && (
                <p className="mail-empty mail-reader__coming" role="status">
                  Opening the whole email from your mailbox…
                </p>
              )}
              {elsewhere && (
                <p className="crm-banner" role="status">
                  {elsewhere}
                </p>
              )}
              <div className="mail-reader-dialog__kept" data-waiting={reading.kind === 'finding' ? '' : undefined}>
                {e.text || '(The timeline kept no text for this email.)'}
              </div>
              {e.files?.length ? (
                <p className="crm-email__files">
                  <Paperclip size={12} aria-hidden="true" /> {e.files.join(', ')}
                </p>
              ) : null}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};
