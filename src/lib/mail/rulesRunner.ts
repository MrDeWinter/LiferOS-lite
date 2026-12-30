import { useEffect, useRef } from 'react';
import type { PersonId } from '../../types';
import type { MailAccount, MailSummary } from './types';
import { listMessages, locateEmail, moveMessages, newerMessages, openMessage, setFlags } from './relay';
import { folderRoles } from './whereabouts';
import { htmlToText, personName } from './display';
import { actionsFor, mayAutoReply, ruleMatches, ruleNeedsBody, ruleNeedsCrm, rulesFor, type MailRule, type RuleAction, type RuleContext } from './rules';
import { inIgnored, isBlocked, mailPrefsOf } from './prefs';
import { changeExtras, extrasOf, dropSnooze, keyFromId, logUndo, markUndone, type RuleRun, type UndoEntry } from './extras';
import { runMailActions } from './mailActions';
import { emailIdOf } from './crmMail';
import { crmState } from '../crm/store';
import { crmPeopleFor } from '../crm/emails';
import { statusesOf } from '../crm/schema';
import { useLeader } from '../leader';
import { useAssistantState, verdictFor } from './assistant';

/**
 * Mail's rules at work, while LiferOS is open: every minute, each mailbox's new Inbox emails (only those that came in
 * since the rules last looked; the first time, none of the old ones) go through the person's rules in order. Blocked
 * senders go to Junk and ignored conversations to the Trash before any rule. One LiferOS window per person does it
 * (Web Locks), so an email is never handled twice; what the rules did is listed in Rules → What rules did, and moves
 * can be undone. Also here: snoozed emails coming back, and reminders for flags that are due.
 */

const RULES_EVERY_MS = 60_000;
const TIMERS_EVERY_MS = 30_000;
/** Each look takes at most this many new emails per mailbox (the rest wait for the next minute). */
const BATCH = 40;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** What a rule can know about an email's sender and its words. */
export async function contextFor(personId: PersonId, account: MailAccount, accounts: MailAccount[], email: MailSummary, folder: string, needs: { body: boolean }, verdict?: RuleContext['verdict']): Promise<RuleContext> {
  const me = accounts.map((a) => a.email.toLowerCase());
  const s = crmState();
  let crm: RuleContext['crm'] = null;
  if (s.status === 'ready' && email.from) {
    const match = crmPeopleFor(s, personId, [email.from.address])[0];
    if (match) {
      const statusId = (match.record as { status?: string }).status;
      const stage = statusId ? statusesOf(match.space, match.record.type).find((st) => st.id === statusId)?.label : undefined;
      crm = { recordType: match.record.type, stage, spaceId: match.space.id };
    }
  }
  let body: string | undefined;
  if (needs.body) {
    const full = await openMessage(account, folder, email.uid, true);
    body = full.text ?? htmlToText(full.html ?? '');
  }
  return { accountId: account.id, me, crm, verdict, body };
}

function noteRun(personId: PersonId, run: RuleRun) {
  changeExtras(personId, (x) => ({ ruleRuns: [...x.ruleRuns, run] }));
}

/** The built-in rules first: blocked senders to Junk, ignored conversations to the Trash. */
function builtIns(personId: PersonId, email: MailSummary): { name: string; actions: RuleAction[] } | null {
  const prefs = mailPrefsOf(personId);
  if (isBlocked(prefs, email.from?.address)) return { name: 'Blocked sender', actions: [{ kind: 'junk' }] };
  if (inIgnored(prefs, [email.inReplyTo, email.messageId])) return { name: 'Ignored conversation', actions: [{ kind: 'delete' }] };
  return null;
}

/** Runs the rules on one email in a folder; answers what was done (null: no rule applied). */
async function handleEmail(personId: PersonId, account: MailAccount, accounts: MailAccount[], folder: string, email: MailSummary, rules: MailRule[], verdict?: RuleContext['verdict']): Promise<RuleRun | null> {
  const builtIn = builtIns(personId, email);
  let names: string[];
  let actions: RuleAction[];
  if (builtIn) {
    names = [builtIn.name];
    actions = builtIn.actions;
  } else {
    const mine = rules.filter((r) => r.enabled && (!r.accountIds.length || r.accountIds.includes(account.id)));
    if (!mine.length) return null;
    // The email is only opened when a rule looks at what it says.
    const ctx = await contextFor(personId, account, accounts, email, folder, { body: mine.some(ruleNeedsBody) }, verdict);
    const applying = rulesFor(mine, email, ctx);
    if (!applying.length) return null;
    names = applying.map((r) => r.name);
    actions = actionsFor(applying).filter((a) => a.kind !== 'autoReply' || mayAutoReply(email, ctx));
  }
  if (!actions.length) return null;
  const outcome = await runMailActions(personId, { account, folder, emails: [email] }, actions, { label: names.join(', '), rule: true });
  return { at: new Date().toISOString(), accountId: account.id, subject: email.subject, from: personName(email.from), rules: names, done: outcome.done, problems: outcome.problems, undoId: outcome.undo?.id };
}

/** One look at a mailbox's new Inbox emails. */
async function lookAt(personId: PersonId, account: MailAccount, accounts: MailAccount[], crmReady: boolean, verdictOf: (email: MailSummary) => RuleContext['verdict']): Promise<void> {
  const prefs = mailPrefsOf(personId);
  const rules = prefs.rules.filter((r) => r.enabled && (!r.accountIds.length || r.accountIds.includes(account.id)));
  const anything = rules.length > 0 || prefs.blocked.length > 0 || prefs.ignored.length > 0;
  const upTo = extrasOf(personId).rulesUpTo[account.id];
  if (upTo === undefined) {
    // The first look: rules start from the emails that come in from now on (Run now does the ones already there).
    const { messages } = await listMessages(account, 'INBOX', 0);
    const newest = Math.max(0, ...messages.map((m) => m.uid));
    changeExtras(personId, (x) => ({ rulesUpTo: { ...x.rulesUpTo, [account.id]: newest } }));
    return;
  }
  if (!anything) return;
  // Rules about the CRM wait for it (the email waits too: nothing is skipped).
  if (!crmReady && rules.some(ruleNeedsCrm)) return;
  const { messages } = await newerMessages(account, 'INBOX', upTo);
  const oldestFirst = [...messages].sort((a, b) => a.uid - b.uid).slice(0, BATCH);
  for (const email of oldestFirst) {
    // Emails the person sent (a copy to themselves) aren't theirs to sort.
    if (email.from && accounts.some((a) => a.email.toLowerCase() === email.from!.address.toLowerCase())) {
      changeExtras(personId, (x) => ({ rulesUpTo: { ...x.rulesUpTo, [account.id]: Math.max(x.rulesUpTo[account.id] ?? 0, email.uid) } }));
      continue;
    }
    try {
      const run = await handleEmail(personId, account, accounts, 'INBOX', email, rules, verdictOf(email));
      if (run) noteRun(personId, run);
    } catch (error) {
      noteRun(personId, { at: new Date().toISOString(), accountId: account.id, subject: email.subject, from: personName(email.from), rules: [], done: [], problems: [message(error)] });
    }
    changeExtras(personId, (x) => ({ rulesUpTo: { ...x.rulesUpTo, [account.id]: Math.max(x.rulesUpTo[account.id] ?? 0, email.uid) } }));
  }
}

/** Runs the person's rules on new mail while LiferOS is open (one window per person). */
export function useMailRules(personId: PersonId, accounts: MailAccount[], crmReady: boolean): void {
  const leader = useLeader(`liferos-mail-rules-${personId}`);
  const assistant = useAssistantState(personId);
  const latest = useRef({ accounts, crmReady, assistant });
  latest.current = { accounts, crmReady, assistant };
  useEffect(() => {
    if (!leader) return;
    let running = false;
    const tick = async () => {
      if (running) return;
      running = true;
      try {
        const { accounts: list, crmReady: ready } = latest.current;
        for (const account of list) {
          await lookAt(personId, account, list, ready, (email) => verdictFor(latest.current.assistant, account.id, email)?.category).catch(() => undefined);
        }
      } finally {
        running = false;
      }
    };
    const first = window.setTimeout(() => void tick(), 4000);
    const timer = window.setInterval(() => void tick(), RULES_EVERY_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [leader, personId]);
}

// ---- Run now, with a look first ------------------------------------------------------------------------

export interface RulePreview {
  email: MailSummary;
  rules: string[];
  actions: RuleAction[];
}

/**
 * What these rules would do to the emails already in a folder (its newest 200 at most), without doing it: the
 * screen shows it first, then `applyPreview` does it.
 */
export async function previewRules(personId: PersonId, account: MailAccount, accounts: MailAccount[], folder: string, rules: MailRule[]): Promise<RulePreview[]> {
  const emails: MailSummary[] = [];
  for (let page = 0; page < 5; page += 1) {
    const got = await listMessages(account, folder, page);
    emails.push(...got.messages);
    if (!got.more) break;
  }
  const out: RulePreview[] = [];
  const needsBody = rules.some(ruleNeedsBody);
  for (const email of emails) {
    if (email.from && accounts.some((a) => a.email.toLowerCase() === email.from!.address.toLowerCase())) continue;
    const ctx = await contextFor(personId, account, accounts, email, folder, { body: needsBody });
    const applying = rules.filter((r) => ruleMatches({ ...r, enabled: true }, email, ctx));
    const upToStop: MailRule[] = [];
    for (const r of applying) {
      upToStop.push(r);
      if (r.stop) break;
    }
    if (!upToStop.length) continue;
    const actions = actionsFor(upToStop).filter((a) => a.kind !== 'autoReply' && a.kind !== 'forward' && a.kind !== 'reply');
    if (actions.length) out.push({ email, rules: upToStop.map((r) => r.name), actions });
  }
  return out;
}

/** Does what a preview showed (forwards and answers are left out: Run now never writes to people about old mail). */
export async function applyPreview(personId: PersonId, account: MailAccount, folder: string, preview: RulePreview[], onProgress?: (done: number) => void): Promise<{ done: number; problems: string[] }> {
  const problems: string[] = [];
  let done = 0;
  for (const item of preview) {
    const outcome = await runMailActions(personId, { account, folder, emails: [item.email] }, item.actions, { label: item.rules.join(', '), rule: false });
    problems.push(...outcome.problems);
    noteRun(personId, { at: new Date().toISOString(), accountId: account.id, subject: item.email.subject, from: personName(item.email.from), rules: item.rules, done: outcome.done, problems: outcome.problems, undoId: outcome.undo?.id });
    done += 1;
    onProgress?.(done);
  }
  return { done, problems };
}

// ---- Undo -------------------------------------------------------------------------------------------------

/** Puts emails a rule, a sweep or a quick step moved back where they were (found again by Message-ID). */
export async function undoMoves(personId: PersonId, account: MailAccount, entry: UndoEntry): Promise<string> {
  let back = 0;
  let gone = 0;
  for (const move of entry.moves) {
    try {
      const found = await locateEmail(account, move.messageId, [move.to]);
      if (!found) {
        gone += 1;
        continue;
      }
      await moveMessages(account, found.folder, [found.uid], move.back);
      back += 1;
    } catch {
      gone += 1;
    }
  }
  const outcome = back && !gone ? `${back === 1 ? 'Back' : `${back} back`} where ${back === 1 ? 'it was' : 'they were'}` : back ? `${back} back; ${gone} had moved since` : 'It had moved since, so it was left where it is';
  markUndone(personId, entry.id, outcome);
  return outcome;
}

// ---- Snoozes and flags that are due --------------------------------------------------------------------

/**
 * Snoozed emails come back to their folder at their time, unread, so they're on top; one whose time passed while
 * LiferOS was closed comes back as soon as it opens. Flags due today are a reminder once that day (a system
 * notification, when the person allowed them).
 */
export function useMailTimers(personId: PersonId, accounts: MailAccount[]): void {
  const leader = useLeader(`liferos-mail-timers-${personId}`);
  const latest = useRef(accounts);
  latest.current = accounts;
  useEffect(() => {
    if (!leader) return;
    let running = false;
    const tick = async () => {
      if (running) return;
      running = true;
      try {
        const now = new Date();
        const x = extrasOf(personId);
        for (const [key, snooze] of Object.entries(x.snoozes)) {
          if (Date.parse(snooze.until) > now.getTime()) continue;
          const account = latest.current.find((a) => a.id === snooze.accountId);
          if (!account) continue;
          try {
            const found = await locateEmail(account, snooze.messageId, [snooze.folder]);
            if (found) {
              await moveMessages(account, found.folder, [found.uid], snooze.back);
              const there = await locateEmail(account, snooze.messageId, [snooze.back]);
              if (there) await setFlags(account, there.folder, [there.uid], { remove: ['\\Seen'] });
              if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.visibilityState !== 'visible') {
                new Notification('A snoozed email is back', { body: `${snooze.from}: ${snooze.subject || '(no subject)'}`, tag: `snooze-${key}` });
              }
            }
            dropSnooze(personId, key);
          } catch {
            // the next tick tries again
          }
        }
        const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        const due = Object.entries(x.flags).filter(([, f]) => !f.completedAt && f.due && f.due <= today && f.remindedOn !== today);
        if (due.length && now.getHours() >= 8) {
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            new Notification(due.length === 1 ? 'A flagged email is due' : `${due.length} flagged emails are due`, { body: due.map(([, f]) => f.subject || '(no subject)').slice(0, 3).join(' · '), tag: `flags-${today}` });
          }
          changeExtras(personId, (now2) => ({ flags: { ...now2.flags, ...Object.fromEntries(due.map(([k, f]) => [k, { ...f, remindedOn: today }])) } }));
        }
      } finally {
        running = false;
      }
    };
    void tick();
    const timer = window.setInterval(() => void tick(), TIMERS_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [leader, personId]);
}

/** Snoozes an email: it waits in Snoozed (made the first time) and comes back at `until`. */
export async function snoozeEmail(personId: PersonId, account: MailAccount, folder: string, emails: MailSummary[], until: Date, snoozeFolder: string): Promise<void> {
  const newest = emails[0];
  if (!newest) return;
  await moveMessages(account, folder, emails.map((e) => e.uid), snoozeFolder, true);
  changeExtras(personId, (x) => ({
    snoozes: {
      ...x.snoozes,
      ...Object.fromEntries(
        emails.map((e) => [keyFromId(account.id, emailIdOf(e)), { accountId: account.id, messageId: emailIdOf(e), until: until.toISOString(), back: folder, folder: snoozeFolder, subject: e.subject, from: personName(e.from), at: new Date().toISOString() }]),
      ),
    },
  }));
}

/** Brings a snoozed email back now. */
export async function unsnooze(personId: PersonId, account: MailAccount, key: string): Promise<void> {
  const snooze = extrasOf(personId).snoozes[key];
  if (!snooze) return;
  const found = await locateEmail(account, snooze.messageId, [snooze.folder]);
  if (found) await moveMessages(account, found.folder, [found.uid], snooze.back);
  dropSnooze(personId, key);
}

/** Moves every email from one sender in a folder (Sweep): all of them, all but the newest, or those older than 10 days. */
export async function sweepSender(personId: PersonId, account: MailAccount, folder: string, from: string, emails: MailSummary[], how: 'all' | 'keep-newest' | 'older-than-10', to: 'archive' | 'trash'): Promise<{ moved: number; undo?: UndoEntry }> {
  const roles = await folderRoles(account);
  const target = to === 'archive' ? roles.archive : roles.trash;
  if (!target) throw new Error(to === 'archive' ? 'This mailbox has no Archive folder.' : 'This mailbox has no Trash folder.');
  const mine = emails.filter((e) => e.from?.address.toLowerCase() === from.toLowerCase()).sort((a, b) => b.date.localeCompare(a.date));
  const cutoff = new Date(Date.now() - 10 * 86_400_000).toISOString();
  const chosen = how === 'keep-newest' ? mine.slice(1) : how === 'older-than-10' ? mine.filter((e) => e.date < cutoff) : mine;
  if (!chosen.length) return { moved: 0 };
  await moveMessages(account, folder, chosen.map((e) => e.uid), target);
  const undo = logUndo(personId, { label: `Sweep: ${from}`, accountId: account.id, moves: chosen.map((e) => ({ messageId: emailIdOf(e), subject: e.subject, from: personName(e.from), to: target, back: folder })) });
  return { moved: chosen.length, undo };
}
