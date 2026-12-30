import { useEffect } from 'react';
import type { CrmRecord, EmailParty, TimelineEmail } from '../../types/crm';
import { crmState, emailEntryOn, logEmail, notifyNewEmail } from '../crm/store';
import { crmPeopleFor, timelineText } from '../crm/emails';
import type { MailAccount, MailAddress, MailMessage, MailSummary, OutgoingMail } from './types';
import { listFolders, listMessages, newerMessages, openMessage, searchByAddress, warmMailbox } from './relay';
import { htmlToText } from './display';
import { rememberWhere } from './whereabouts';

/**
 * Mail and the CRM: emails with people who are in the CRM (leads and
 * contacts, by address) go on their timelines. Mail is checked for them while
 * LiferOS is open: what's new in the Inbox and Sent every minute (and as soon
 * as LiferOS is back on screen), and whatever list Mail is showing. A new
 * unread email from one of them is also a notification in the CRM. Email with anyone who isn't in the CRM is
 * never looked at. By itself LiferOS only fills spaces the person owns; in a
 * space someone shares with them, an email goes on a timeline when they put it
 * there (Mail's "Put on … timeline", Find earlier emails, or sending from the record).
 */

/** How often the Inbox and Sent are checked for emails with CRM people (while LiferOS is open and on screen). */
export const CRM_CHECK_MS = 60_000;
/** A new email is a notification when it's unread and at most this old (older mail found later isn't news). */
const NEWS_MS = 3 * 24 * 60 * 60_000;
/** The most emails fetched for the CRM in one go per folder (the rest come next time). */
const PER_PASS = 10;

/** This mailbox puts emails with CRM people on their timelines by itself (on unless turned off in Settings → Mail). */
export const logsToCrm = (account: MailAccount) => account.logToCrm !== false;

type Source = 'local' | 'online';

const lower = (address: string) => address.trim().toLowerCase();
const party = (a: MailAddress): EmailParty => ({ name: a.name, address: lower(a.address) });

/** Sent from this mailbox, or received. */
export function directionOf(account: MailAccount, email: Pick<MailSummary, 'from'>): 'in' | 'out' {
  return email.from && lower(email.from.address) === lower(account.email) ? 'out' : 'in';
}

/** Everyone on an email except you, each once. */
export function othersOn(account: MailAccount, email: { from: MailAddress | null; to: MailAddress[]; cc: MailAddress[]; bcc?: MailAddress[] }): MailAddress[] {
  const me = lower(account.email);
  const seen = new Set<string>();
  return [...(email.from ? [email.from] : []), ...email.to, ...email.cc, ...(email.bcc ?? [])].filter((a) => {
    const key = lower(a.address);
    if (!key || key === me || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** An email's own id; one without (rare) gets one made from when and from whom it was sent. */
export const emailIdOf = (email: Pick<MailSummary, 'messageId' | 'date' | 'from' | 'subject'>) => email.messageId?.trim() || `no-id:${email.date}:${email.from?.address ?? ''}:${email.subject}`;

/** An email as its timeline entry: who it's between, and what it says without the emails it quotes. */
export function timelineEmailOf(account: MailAccount, message: MailMessage): TimelineEmail {
  const raw = message.text?.trim() ? message.text : message.html ? htmlToText(message.html) : '';
  const references = message.references.slice(-9);
  return {
    direction: directionOf(account, message),
    from: message.from ? party(message.from) : { name: '', address: '' },
    to: message.to.map(party),
    ...(message.cc.length ? { cc: message.cc.map(party) } : {}),
    subject: message.subject,
    messageId: emailIdOf(message),
    ...(references.length ? { references } : {}),
    ...timelineText(raw),
    ...(message.files.length ? { files: message.files.map((f) => f.name) } : {}),
  };
}

/**
 * The CRM people an email is with whose timelines it can go on: in spaces this
 * person can change, or (`ownOnly`, what LiferOS does by itself) only in spaces they own.
 */
export function recordsFor(personId: string, account: MailAccount, email: { from: MailAddress | null; to: MailAddress[]; cc: MailAddress[]; bcc?: MailAddress[] }, options: { ownOnly?: boolean } = {}): CrmRecord[] {
  return crmPeopleFor(crmState(), personId, othersOn(account, email).map((a) => a.address))
    .filter((m) => m.canEdit && (!options.ownOnly || m.space.ownerId === personId))
    .map((m) => m.record);
}

/** Puts one email on these records' timelines. Answers how many it went on. */
export function putOnTimelines(personId: string, account: MailAccount, message: MailMessage, records: CrmRecord[]): number {
  if (records.length === 0) return 0;
  const email = timelineEmailOf(account, message);
  return records.filter((r) => logEmail(personId, r, email, message.date, { quiet: true })).length;
}

// One thing at a time per mailbox, in order (a search asked for waits for the check that's running).
const queues = new Map<string, Promise<unknown>>();
function inTurn<T>(accountId: string, work: () => Promise<T>): Promise<T> {
  const run = (queues.get(accountId) ?? Promise.resolve()).then(work, work);
  queues.set(accountId, run.catch(() => undefined));
  return run;
}

/** Emails that couldn't be read, and how often; after three tries one is left until LiferOS reloads. */
const failures = new Map<string, number>();
const TRIES = 3;

const stillLoaded = (source: Source) => crmState().status === 'ready' && crmState().source === source;

/**
 * Puts the emails of a list on the timelines of the CRM people they're with:
 * by itself, people in spaces this person owns; asked for (`only`), just those
 * people. Only emails that still have to go somewhere are fetched, one at a
 * time, on the connection Mail uses for reading ahead, so it never holds up what you open.
 */
export function logListedEmails(
  personId: string,
  account: MailAccount,
  folder: string,
  summaries: MailSummary[],
  source: Source,
  options: { limit?: number; evenIfOff?: boolean; only?: CrmRecord[]; notify?: boolean } = {},
): Promise<number> {
  if (!options.evenIfOff && !logsToCrm(account)) return Promise.resolve(0);
  const targetsOf = (email: Pick<MailSummary, 'from' | 'to' | 'cc'>): CrmRecord[] => {
    if (!options.only) return recordsFor(personId, account, email, { ownOnly: true });
    const on = new Set(othersOn(account, email).map((a) => lower(a.address)));
    return options.only.filter((r) => (r.type === 'lead' || r.type === 'contact') && r.email !== undefined && on.has(lower(r.email)));
  };
  return inTurn(account.id, async () => {
    if (!stillLoaded(source)) return 0;
    const due = summaries.filter((m) => {
      if ((failures.get(`${account.id}:${folder}:${m.uid}`) ?? 0) >= TRIES) return false;
      const id = emailIdOf(m);
      return targetsOf(m).some((r) => !emailEntryOn(crmState(), r.id, id));
    });
    let added = 0;
    for (const summary of due.slice(0, options.limit ?? PER_PASS)) {
      const message = await openMessage(account, folder, summary.uid, true).catch(() => null);
      // Where it is, so opening it from the CRM later doesn't have to search.
      if (message?.messageId) rememberWhere(account.id, message.messageId, folder, summary.uid);
      // Signed out or switched profile meanwhile: this CRM isn't theirs any more.
      if (!stillLoaded(source)) return added;
      if (!message) {
        const key = `${account.id}:${folder}:${summary.uid}`;
        failures.set(key, (failures.get(key) ?? 0) + 1);
        continue;
      }
      const targets = targetsOf(message);
      const put = putOnTimelines(personId, account, message, targets);
      added += put;
      // News: an unread email that just came in from someone in the CRM (one notification per email).
      if (put && options.notify !== false && directionOf(account, message) === 'in' && !summary.seen && Date.now() - Date.parse(message.date) < NEWS_MS) {
        notifyNewEmail(personId, targets[0]!, message.subject);
      }
    }
    return added;
  });
}

const sentFolders = new Map<string, string | null>();

/** The mailbox's Sent folder (looked up once per session). */
async function sentFolderOf(account: MailAccount): Promise<string | null> {
  if (!sentFolders.has(account.id)) {
    const { folders } = await listFolders(account);
    sentFolders.set(account.id, folders.find((f) => f.role === 'sent')?.path ?? null);
  }
  return sentFolders.get(account.id) ?? null;
}

/** The newest email (uid) each mailbox's Inbox and Sent were checked up to, this session. */
const checkedUpTo = new Map<string, number>();

/**
 * One check of the Inbox and Sent: the first time their newest 40 emails, after
 * that only what came in since (a quick question to the server when nothing has).
 */
export async function checkMailboxForCrm(personId: string, account: MailAccount, source: Source): Promise<number> {
  if (!logsToCrm(account)) return 0;
  const sent = await sentFolderOf(account);
  let added = 0;
  for (const folder of ['INBOX', ...(sent ? [sent] : [])]) {
    const key = `${account.id}:${folder}`;
    const after = checkedUpTo.get(key);
    const { messages } = after === undefined ? await listMessages(account, folder, 0) : await newerMessages(account, folder, after);
    added += await logListedEmails(personId, account, folder, messages, source, { limit: 40 });
    // Only once they're dealt with (a CRM that wasn't there to take them gets them next time).
    if (stillLoaded(source)) checkedUpTo.set(key, Math.max(after ?? 0, ...messages.map((m) => m.uid)));
  }
  return added;
}

/**
 * "Find earlier emails": looks through the Inbox and Sent for emails with these
 * CRM people (the newest 40 of each) and puts them on their timelines. Asked
 * for, so it also works when the mailbox doesn't do it by itself.
 */
export async function findEarlierEmails(personId: string, account: MailAccount, people: CrmRecord[], source: Source): Promise<{ found: number; added: number }> {
  const sent = await sentFolderOf(account);
  const addresses = [...new Set(people.flatMap((p) => ((p.type === 'lead' || p.type === 'contact') && p.email ? [lower(p.email)] : [])))];
  const seen = new Set<string>();
  let found = 0;
  let added = 0;
  for (const address of addresses.slice(0, 10)) {
    for (const folder of ['INBOX', ...(sent ? [sent] : [])]) {
      const { messages } = await searchByAddress(account, folder, address);
      const fresh = messages.filter((m) => !seen.has(`${folder}:${m.uid}`));
      fresh.forEach((m) => seen.add(`${folder}:${m.uid}`));
      found += fresh.length;
      added += await logListedEmails(personId, account, folder, fresh, source, { limit: 40, evenIfOff: true, only: people, notify: false });
    }
  }
  return { found, added };
}

/**
 * After sending: the email goes on the record it was written from, and (unless
 * this mailbox doesn't put emails in the CRM) on the timelines of the CRM people
 * it went to in spaces this person owns. `text` is what was written, without the email it answers.
 */
export function logSentEmail(personId: string, account: MailAccount, sent: { mail: OutgoingMail; text: string; messageId: string | null; date: string }, fromRecordId?: string): number {
  const s = crmState();
  if (!sent.messageId || s.status !== 'ready') return 0;
  const { mail } = sent;
  const references = (mail.references ?? []).slice(-9);
  const email: TimelineEmail = {
    direction: 'out',
    from: { name: account.name, address: lower(account.email) },
    to: mail.to.map(party),
    ...(mail.cc.length ? { cc: mail.cc.map(party) } : {}),
    subject: mail.subject,
    messageId: sent.messageId,
    ...(references.length ? { references } : {}),
    ...timelineText(sent.text),
    ...(mail.files.length ? { files: mail.files.map((f) => f.name) } : {}),
  };
  const targets = new Map<string, CrmRecord>();
  const written = fromRecordId ? s.records.find((r) => r.id === fromRecordId) : undefined;
  if (written) targets.set(written.id, written);
  if (logsToCrm(account)) for (const r of recordsFor(personId, account, { from: null, to: mail.to, cc: mail.cc, bcc: mail.bcc }, { ownOnly: true })) targets.set(r.id, r);
  // The record it was written from says so if it can't take the email; the others are skipped quietly.
  return [...targets.values()].filter((r) => logEmail(personId, r, email, sent.date, { quiet: r.id !== written?.id })).length;
}

/**
 * While LiferOS is open: checks the person's mailboxes for emails with CRM
 * people every minute while the window is on screen, shortly after starting,
 * and as soon as the window is back. `source`: where their CRM is loaded from
 * (null while it loads).
 */
export function useCrmMailChecks(personId: string, accounts: MailAccount[], source: Source | null): void {
  useEffect(() => {
    const checked = accounts.filter(logsToCrm);
    if (!source || checked.length === 0) return;
    let stopped = false;
    let running = false;
    const check = async () => {
      if (running || document.visibilityState !== 'visible') return;
      running = true;
      try {
        for (const account of checked) {
          if (stopped) return;
          // Keeps the reading connection signed in, so an email opened from the CRM doesn't wait for a sign-in.
          void warmMailbox(account).catch(() => undefined);
          await checkMailboxForCrm(personId, account, source).catch(() => 0);
        }
      } finally {
        running = false;
      }
    };
    const onBack = () => void check();
    const first = window.setTimeout(onBack, 5_000);
    const timer = window.setInterval(onBack, CRM_CHECK_MS);
    window.addEventListener('focus', onBack);
    document.addEventListener('visibilitychange', onBack);
    return () => {
      stopped = true;
      window.clearTimeout(first);
      window.clearInterval(timer);
      window.removeEventListener('focus', onBack);
      document.removeEventListener('visibilitychange', onBack);
    };
  }, [personId, accounts, source]);
}
