import type { PersonId } from '../../types';
import type { MailSummary } from './types';
import { messageKey, newId, personStore } from './localStore';
import { emailIdOf } from './crmMail';

/**
 * What Mail keeps about emails on this device, per person: follow-up dates on flagged emails, pins, labels where the
 * mail server can't keep them, snoozed emails and when they come back, what rules did (so it can be undone), and a
 * little bookkeeping for the rules and nudges. Nothing about an email goes online; Move settings carries it.
 *
 * Emails are known by their mailbox and Message-ID (`emailKey`), which stay the same when an email moves between
 * folders (its number in a folder doesn't).
 */

export interface FollowUp {
  accountId: string;
  messageId: string;
  /** A local day, YYYY-MM-DD; unset: flagged without a date. */
  due?: string;
  subject: string;
  from: string;
  /** Where it was when it was flagged (a hint; it's found by its Message-ID if it moved). */
  folder: string;
  uid: number;
  at: string;
  /** Marked done: the flag came off on the server too. */
  completedAt?: string;
  /** The day a reminder was shown for it. */
  remindedOn?: string;
}

export interface Snooze {
  accountId: string;
  messageId: string;
  /** When it comes back to `back`, unread and on top. */
  until: string;
  /** The folder it goes back to (the Inbox, usually). */
  back: string;
  /** The folder it waits in. */
  folder: string;
  subject: string;
  from: string;
  at: string;
}

/** Something Mail did by itself or in bulk (a rule, a sweep, a quick step), kept so it can be undone. */
export interface UndoEntry {
  id: string;
  label: string;
  at: string;
  accountId: string;
  /** Emails moved, by Message-ID: who sent each, the folder it came from (`back`) and where it went (`to`). */
  moves: { messageId: string; subject: string; from: string; to: string; back: string }[];
  undone?: boolean;
  /** What Undo found, in words ("3 back in the Inbox; 1 had already moved"). */
  outcome?: string;
}

interface Extras {
  flags: Record<string, FollowUp>;
  pins: Record<string, string>;
  /** Category ids per email (also on the server where the folder keeps labels). */
  labels: Record<string, string[]>;
  snoozes: Record<string, Snooze>;
  log: UndoEntry[];
  /** Nudges the person waved away. */
  nudged: Record<string, string>;
  /** Per mailbox: the newest Inbox email (uid) the rules have looked at, and when. */
  rulesUpTo: Record<string, number>;
  /** Automatic replies sent: rule|address → the day, so each sender is answered once per run of days. */
  autoReplied: Record<string, string>;
  /** Forwards and automatic replies rules sent in the last hour (times), held to a limit. */
  outwardAt: string[];
  /** Focused or Other moves made by hand for single emails (by key). */
  placed: Record<string, 'focused' | 'other'>;
  /** What the rules did lately, newest last (Rules → What rules did). */
  ruleRuns: RuleRun[];
}

/** One email the rules acted on. */
export interface RuleRun {
  at: string;
  accountId: string;
  subject: string;
  from: string;
  rules: string[];
  done: string[];
  problems: string[];
  undoId?: string;
}

const EMPTY: Extras = { flags: {}, pins: {}, labels: {}, snoozes: {}, log: [], nudged: {}, rulesUpTo: {}, autoReplied: {}, outwardAt: [], placed: {}, ruleRuns: [] };
const MAX_LOG = 200;

function trim(x: Extras): Extras {
  // Lean: done flags older than 30 days, waved-away nudges older than 60, automatic replies older than 120.
  const cutoff = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
  const flags = Object.fromEntries(Object.entries(x.flags).filter(([, f]) => !f.completedAt || f.completedAt > cutoff(30)));
  const nudged = Object.fromEntries(Object.entries(x.nudged).filter(([, at]) => at > cutoff(60)));
  const autoReplied = Object.fromEntries(Object.entries(x.autoReplied).filter(([, day]) => day > cutoff(120).slice(0, 10)));
  const hour = new Date(Date.now() - 3_600_000).toISOString();
  return { ...x, flags, nudged, autoReplied, log: x.log.slice(-MAX_LOG), outwardAt: x.outwardAt.filter((t) => t > hour), ruleRuns: x.ruleRuns.slice(-150) };
}

const store = personStore<Extras>('liferos.mail.extras.v1', EMPTY, (raw) => ({ ...EMPTY, ...raw }), trim);

export const extrasOf = (personId: PersonId) => store.read(personId);
export const useMailExtras = (personId: PersonId) => store.use(personId);
export const changeExtras = (personId: PersonId, change: (x: Extras) => Partial<Extras>) => store.update(personId, (x) => ({ ...x, ...change(x) }));

/** An email's key on this device: its mailbox and Message-ID (or, without one, LiferOS's stand-in id). */
export const emailKey = (accountId: string, email: Pick<MailSummary, 'messageId' | 'date' | 'from' | 'subject'>) => `${accountId}|${messageKey(emailIdOf(email))}`;
export const keyFromId = (accountId: string, messageId: string) => `${accountId}|${messageKey(messageId)}`;

// ---- Flags with follow-up dates ----------------------------------------------------------------------

export function setFollowUp(personId: PersonId, accountId: string, folder: string, email: MailSummary, due: string | null) {
  const key = emailKey(accountId, email);
  changeExtras(personId, (x) => ({
    flags: {
      ...x.flags,
      [key]: { accountId, messageId: emailIdOf(email), due: due ?? undefined, subject: email.subject, from: email.from?.name || email.from?.address || '', folder, uid: email.uid, at: new Date().toISOString() },
    },
  }));
}

export function completeFollowUp(personId: PersonId, key: string) {
  changeExtras(personId, (x) => (x.flags[key] ? { flags: { ...x.flags, [key]: { ...x.flags[key]!, completedAt: new Date().toISOString() } } } : {}));
}

export function clearFollowUp(personId: PersonId, key: string) {
  changeExtras(personId, (x) => {
    const flags = { ...x.flags };
    delete flags[key];
    return { flags };
  });
}

/** Flagged emails still to do, soonest first (no date last). */
export function openFollowUps(x: Extras): (FollowUp & { key: string })[] {
  return Object.entries(x.flags)
    .filter(([, f]) => !f.completedAt)
    .map(([key, f]) => ({ key, ...f }))
    .sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999') || b.at.localeCompare(a.at));
}

// ---- Pins and labels ------------------------------------------------------------------------------------

export function togglePin(personId: PersonId, key: string) {
  changeExtras(personId, (x) => {
    const pins = { ...x.pins };
    if (pins[key]) delete pins[key];
    else pins[key] = new Date().toISOString();
    return { pins };
  });
}

export function setLabels(personId: PersonId, key: string, ids: string[]) {
  changeExtras(personId, (x) => {
    const labels = { ...x.labels };
    if (ids.length) labels[key] = [...new Set(ids)];
    else delete labels[key];
    return { labels };
  });
}

// ---- Snoozes -----------------------------------------------------------------------------------------------

/** The folder snoozed emails wait in (made the first time it's needed). */
export const SNOOZE_FOLDER = 'Snoozed';

export function addSnooze(personId: PersonId, snooze: Snooze) {
  changeExtras(personId, (x) => ({ snoozes: { ...x.snoozes, [keyFromId(snooze.accountId, snooze.messageId)]: snooze } }));
}

export function dropSnooze(personId: PersonId, key: string) {
  changeExtras(personId, (x) => {
    const snoozes = { ...x.snoozes };
    delete snoozes[key];
    return { snoozes };
  });
}

// ---- Undo log --------------------------------------------------------------------------------------------------

export function logUndo(personId: PersonId, entry: Omit<UndoEntry, 'id' | 'at'>): UndoEntry {
  const full: UndoEntry = { ...entry, id: newId('undo'), at: new Date().toISOString() };
  if (full.moves.length) changeExtras(personId, (x) => ({ log: [...x.log, full] }));
  return full;
}

export function markUndone(personId: PersonId, id: string, outcome: string) {
  changeExtras(personId, (x) => ({ log: x.log.map((e) => (e.id === id ? { ...e, undone: true, outcome } : e)) }));
}

// ---- Limits on what reaches other people -------------------------------------------------------------------

/** Forwards and automatic replies by rules: at most this many an hour. */
export const OUTWARD_PER_HOUR = 20;

/** Takes one of the hour's outward sends; false when the hour's are used up. */
export function takeOutward(personId: PersonId): boolean {
  const hour = new Date(Date.now() - 3_600_000).toISOString();
  const recent = extrasOf(personId).outwardAt.filter((t) => t > hour);
  if (recent.length >= OUTWARD_PER_HOUR) return false;
  changeExtras(personId, () => ({ outwardAt: [...recent, new Date().toISOString()] }));
  return true;
}
