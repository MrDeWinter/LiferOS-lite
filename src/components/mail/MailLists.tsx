import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Clock, Flag, Pencil, RefreshCw, Send, Trash2 } from 'lucide-react';
import type { MailAccount, MailSummary } from '../../lib/mail/types';
import { useOutbox, reschedule, sendNow, takeBack, type OutboxItem } from '../../lib/mail/outbox';
import { openCompose } from '../../lib/mail/compose';
import { clearFollowUp, completeFollowUp, openFollowUps, useMailExtras, type FollowUp } from '../../lib/mail/extras';
import { listMessages, locateEmail, setFlags } from '../../lib/mail/relay';
import { mailDate, personName } from '../../lib/mail/display';
import { conversationsOf } from '../../lib/mail/threads';
import { usePeople } from '../../lib/people';
import { dateLocale } from '../../lib/region';
import { confirmAction } from '../../lib/confirm';
import { CrmDialog, FormField, TextInput } from '../crm/forms';
import { dueWords } from './EmailMenus';

const when = (iso: string) => new Date(iso).toLocaleString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Emails waiting to go: scheduled ones, Missed ones, and ones that couldn't be sent, with what can be done with each. */
export const ScheduledView: React.FC<{ accounts: MailAccount[] }> = ({ accounts }) => {
  const { me } = usePeople();
  const items = useOutbox(me.id).filter((i) => i.status !== 'sent');
  const [moving, setMoving] = useState<OutboxItem | null>(null);
  const [at, setAt] = useState('');
  const mailbox = (id: string) => accounts.find((a) => a.id === id)?.email ?? 'a mailbox';
  const edit = async (item: OutboxItem) => {
    const taken = await takeBack(item.id);
    if (!taken) return;
    openCompose({ kind: taken.draft.kind, accountId: taken.accountId, original: taken.draft.original, folder: taken.draft.folder, inReplyTo: taken.draft.inReplyTo, references: taken.draft.references, recordId: taken.recordId, draft: { ...taken.draft, sendAt: taken.kind === 'scheduled' ? taken.sendAt : undefined } });
  };
  return (
    <section className="mail-page" aria-label="Scheduled">
      <header className="mail-page__head">
        <h2 className="t-title3">Scheduled</h2>
        <p className="mail-page__says">Emails waiting to go. LiferOS sends each at its time while it’s open (the desktop app keeps going in the tray). One more than three hours late is Missed and waits for you.</p>
      </header>
      {items.length === 0 && <p className="mail-empty">Nothing waiting to go.</p>}
      <ul className="mail-out">
        {items.map((item) => (
          <li key={item.id} className="mail-out__item" data-status={item.status}>
            <span className="mail-out__icon">{item.status === 'failed' || item.status === 'missed' ? <AlertTriangle size={15} /> : <Clock size={15} />}</span>
            <div className="mail-out__body">
              <strong>{item.mail.subject || '(no subject)'}</strong>
              <span>
                To {item.mail.to.map((a) => personName(a)).join(', ')} · from {mailbox(item.accountId)}
              </span>
              <span className="mail-out__when">
                {item.status === 'missed' ? `Missed: it was due ${when(item.sendAt)} while LiferOS was closed.` : item.status === 'failed' ? `Couldn’t be sent: ${item.problem}` : item.status === 'sending' ? 'Sending…' : item.kind === 'undo' ? 'Going in a moment' : `Goes ${when(item.sendAt)}`}
              </span>
            </div>
            <div className="mail-out__actions">
              <button type="button" className="btn-modern-ghost" onClick={() => void sendNow(item.id)} disabled={item.status === 'sending'}>
                <Send size={13} /> Send now
              </button>
              <button
                type="button"
                className="btn-modern-ghost"
                onClick={() => {
                  setMoving(item);
                  const d = new Date(item.sendAt);
                  setAt(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
                }}
                disabled={item.status === 'sending'}
              >
                <Clock size={13} /> Another time
              </button>
              <button type="button" className="icon-btn" aria-label="Change it" title="Change it" onClick={() => void edit(item)} disabled={item.status === 'sending'}>
                <Pencil size={14} />
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label="Don’t send it"
                title="Don’t send it"
                disabled={item.status === 'sending'}
                onClick={async () => {
                  if (await confirmAction({ title: 'Don’t send this email?', description: 'It’s taken out of Scheduled and isn’t kept anywhere.', confirmLabel: 'Don’t Send' })) await takeBack(item.id);
                }}
              >
                <Trash2 size={14} />
              </button>
            </div>
          </li>
        ))}
      </ul>
      <CrmDialog
        open={Boolean(moving)}
        onOpenChange={(o) => !o && setMoving(null)}
        title="Send it at another time"
        width={400}
        onSubmit={() => {
          const d = new Date(at);
          if (!moving || Number.isNaN(d.getTime())) return;
          void reschedule(moving.id, d.toISOString());
          setMoving(null);
        }}
        footer={
          <>
            <button type="button" className="btn-modern-secondary" onClick={() => setMoving(null)}>
              Cancel
            </button>
            <button type="submit" className="btn-modern-primary" disabled={!at}>
              Schedule
            </button>
          </>
        }
      >
        <FormField label="Day and time" wide>
          <TextInput type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} autoFocus />
        </FormField>
      </CrmDialog>
    </section>
  );
};

/** Flagged emails across the person's mailboxes, by when they're due (overdue first), to open, mark done or unflag. */
export const FlaggedView: React.FC<{ accounts: MailAccount[]; onOpen: (f: FollowUp) => void }> = ({ accounts, onOpen }) => {
  const { me } = usePeople();
  const extras = useMailExtras(me.id);
  const open = openFollowUps(extras);
  const done = async (f: FollowUp & { key: string }, remove: boolean) => {
    const account = accounts.find((a) => a.id === f.accountId);
    if (remove) clearFollowUp(me.id, f.key);
    else completeFollowUp(me.id, f.key);
    if (!account) return;
    const where = await locateEmail(account, f.messageId, [f.folder]).catch(() => null);
    if (where) await setFlags(account, where.folder, [where.uid], { remove: ['\\Flagged'] }).catch(() => undefined);
  };
  const groups: { label: string; items: typeof open }[] = [
    { label: 'Overdue', items: open.filter((f) => dueWords(f.due)?.tone === 'overdue') },
    { label: 'Today', items: open.filter((f) => dueWords(f.due)?.tone === 'today') },
    { label: 'Later', items: open.filter((f) => dueWords(f.due)?.tone === 'later') },
    { label: 'No date', items: open.filter((f) => !f.due) },
  ].filter((g) => g.items.length);
  return (
    <section className="mail-page" aria-label="Flagged">
      <header className="mail-page__head">
        <h2 className="t-title3">Flagged</h2>
        <p className="mail-page__says">Emails you flagged to follow up, from every mailbox on this device. A flag that’s due shows in the calendar’s Today too.</p>
      </header>
      {open.length === 0 && <p className="mail-empty">Nothing flagged. Flag an email from its toolbar, with a day to follow it up by.</p>}
      {groups.map((g) => (
        <div key={g.label} className="mail-flagged">
          <p className="mail-list__group">{g.label}</p>
          {g.items.map((f) => {
            const due = dueWords(f.due);
            return (
              <div key={f.key} className="mail-flagged__item">
                <Flag size={14} className="mail-flag-on" />
                <button type="button" className="mail-flagged__open" onClick={() => onOpen(f)}>
                  <strong>{f.subject || '(no subject)'}</strong>
                  <span>
                    {f.from} · {accounts.find((a) => a.id === f.accountId)?.email ?? ''}
                  </span>
                </button>
                {due && (
                  <span className="mail-due" data-tone={due.tone}>
                    {due.text}
                  </span>
                )}
                <button type="button" className="btn-modern-ghost" onClick={() => void done(f, false)}>
                  <Check size={13} /> Done
                </button>
                <button type="button" className="icon-btn" aria-label="Take the flag off" title="Take the flag off" onClick={() => void done(f, true)}>
                  <Trash2 size={14} />
                </button>
              </div>
            );
          })}
        </div>
      ))}
    </section>
  );
};

/** Every mailbox's Inbox in one list, newest first; an email opens in its own mailbox. */
export const UnifiedInbox: React.FC<{ accounts: MailAccount[]; onOpen: (accountId: string, email: MailSummary) => void }> = ({ accounts, onOpen }) => {
  const [rows, setRows] = useState<{ account: MailAccount; email: MailSummary; count: number }[] | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    void Promise.all(
      accounts.map(async (account) => {
        try {
          const got = await listMessages(account, 'INBOX', 0);
          return { account, conversations: conversationsOf(got.messages, account.email), problem: null };
        } catch (error) {
          return { account, conversations: [], problem: `${account.email}: ${error instanceof Error ? error.message : String(error)}` };
        }
      }),
    ).then((all) => {
      if (!alive) return;
      setRows(all.flatMap((a) => a.conversations.map((c) => ({ account: a.account, email: c.newest, count: c.emails.length }))).sort((x, y) => y.email.date.localeCompare(x.email.date)));
      setProblems(all.map((a) => a.problem).filter((p): p is string => Boolean(p)));
    });
    return () => {
      alive = false;
    };
  }, [accounts, tick]);
  const colors = useMemo(() => new Map(accounts.map((a, i) => [a.id, ['blue', 'green', 'orange', 'purple', 'teal', 'red'][i % 6]!])), [accounts]);
  return (
    <section className="mail-list mail-list--unified" aria-label="All inboxes">
      <header className="mail-list__head">
        <div className="mail-list__title">
          <h2 className="t-headline">All inboxes</h2>
        </div>
        <button type="button" className="icon-btn" aria-label="Check for new mail" onClick={() => setTick((t) => t + 1)}>
          <RefreshCw size={15} />
        </button>
      </header>
      {problems.map((p) => (
        <p key={p} className="crm-banner" data-tone="error">
          {p}
        </p>
      ))}
      <div className="mail-list__rows" role="list">
        {rows === null && <p className="mail-empty">Opening every Inbox…</p>}
        {rows?.length === 0 && <p className="mail-empty">Every Inbox is empty.</p>}
        {rows?.map(({ account, email, count }) => (
          <div key={`${account.id}-${email.uid}`} role="listitem" className="mail-row" data-unread={email.seen ? undefined : ''}>
            <button type="button" className="mail-row__main" onClick={() => onOpen(account.id, email)}>
              <span className="mail-row__dot" aria-hidden="true" />
              <span className="mail-row__body">
                <span className="mail-row__line">
                  <span className="mail-row__box" data-color={colors.get(account.id)} title={account.email} />
                  <span className="mail-row__who">{personName(email.from)}</span>
                  {count > 1 && <span className="mail-row__count">{count}</span>}
                  <span className="mail-row__date">{mailDate(email.date)}</span>
                </span>
                <span className="mail-row__line">
                  <span className="mail-row__subject">{email.subject || '(no subject)'}</span>
                </span>
              </span>
            </button>
          </div>
        ))}
      </div>
    </section>
  );
};
