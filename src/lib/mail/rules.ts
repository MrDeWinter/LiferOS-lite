import type { MailAddress, MailSummary } from './types';

/**
 * Mail's rules, as Outlook has them: conditions, exceptions and actions, run in order on each new email, with "stop
 * here" to keep later rules from running. This file is only the logic (does this email match, what does it say to
 * do), so it can be tested without a mailbox; rulesRunner.ts runs them on new mail and mailActions.ts does the actions.
 *
 * LiferOS's own conditions sit beside Outlook's: whether the sender is in the CRM (a lead or a contact, at a stage,
 * in a space) and what the Mail assistant made of the email. Its own actions put the email on a CRM timeline, add
 * the sender as a lead, make a card on a board or a page, or hand the email to an agent in The Business.
 */

export type ConditionKind =
  | 'from'
  | 'to'
  | 'sentToMeOnly'
  | 'ccMe'
  | 'subject'
  | 'body'
  | 'subjectOrBody'
  | 'hasFiles'
  | 'larger'
  | 'importance'
  | 'mailing'
  | 'mailbox'
  | 'inCrm'
  | 'notInCrm'
  | 'verdict'
  | 'everything';

export interface RuleCondition {
  kind: ConditionKind;
  /** Words, an address, a domain ("@example.com"), or several, comma separated (any of them). */
  value?: string;
  /** larger: kilobytes. */
  size?: number;
  /** importance. */
  level?: 'high' | 'low';
  /** mailbox: which one. */
  accountId?: string;
  /** inCrm: which kind of record, at which stage, in which space (all optional). */
  recordType?: 'lead' | 'contact' | 'any';
  stage?: string;
  spaceId?: string;
  /** verdict: what the Mail assistant said. */
  category?: 'needs-reply' | 'newsletter' | 'notification' | 'spam' | 'other';
}

export type ActionKind =
  | 'move'
  | 'archive'
  | 'delete'
  | 'junk'
  | 'markRead'
  | 'flag'
  | 'unflag'
  | 'category'
  | 'pin'
  | 'focused'
  | 'other'
  | 'forward'
  | 'reply'
  | 'autoReply'
  | 'notify'
  | 'timeline'
  | 'addLead'
  | 'card'
  | 'page'
  | 'askCompany';

export interface RuleAction {
  kind: ActionKind;
  /** move: the folder's path. */
  folder?: string;
  /** flag: when it's due. */
  due?: FlagDue;
  /** category: which. */
  categoryId?: string;
  /** forward: to whom (addresses, comma separated); redirect keeps the sender as it was written. */
  to?: string;
  /** reply: one of the person's templates. autoReply: its words. */
  templateId?: string;
  subject?: string;
  text?: string;
  /** autoReply: only between these days (YYYY-MM-DD), both optional. */
  fromDay?: string;
  untilDay?: string;
  /** addLead: into which CRM space (the person's own private one when left out). */
  spaceId?: string;
  /** card: which board and column. */
  boardId?: string;
  columnId?: string;
  /** page: which notebook ('' for Unfiled). */
  notebookId?: string;
  /** askCompany: what to ask the agent to do with it. */
  instruction?: string;
}

export type FlagDue = 'today' | 'tomorrow' | 'this-week' | 'next-week' | 'none';

export interface MailRule {
  id: string;
  name: string;
  enabled: boolean;
  /** Only these mailboxes (all of them when empty). */
  accountIds: string[];
  /** All of them must hold, or any one. An empty list matches every email. */
  match: 'all' | 'any';
  conditions: RuleCondition[];
  /** Not when any of these holds. */
  exceptions: RuleCondition[];
  actions: RuleAction[];
  /** Later rules don't run on an email this one matched. */
  stop: boolean;
  createdAt: string;
}

/** What a rule can know about an email (and its sender) when it runs. */
export interface RuleContext {
  accountId: string;
  /** The mailbox's own address (and the person's others), lower case. */
  me: string[];
  /** The email's text, when a rule needs it (read only for rules that look at it). */
  body?: string;
  /** The sender in the person's CRM, when they are. */
  crm?: { recordType: 'lead' | 'contact'; stage?: string; spaceId: string } | null;
  /** What the Mail assistant said about it. */
  verdict?: RuleCondition['category'];
}

const lower = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();
/** "a, b; c" → ["a", "b", "c"]. */
export const valuesOf = (value: string | undefined) =>
  (value ?? '')
    .split(/[,;\n]/)
    .map((v) => lower(v))
    .filter(Boolean);

/** An address matches "ann@x.com", "@x.com", "x.com" (its domain) or words in the name or address. */
export function addressMatches(a: MailAddress | null | undefined, wanted: string): boolean {
  if (!a) return false;
  const address = lower(a.address);
  const domain = address.split('@')[1] ?? '';
  const w = lower(wanted);
  if (!w) return false;
  if (w.includes('@') && !w.startsWith('@')) return address === w;
  const bareDomain = w.replace(/^@/, '');
  // A domain is that domain or one under it, never a domain that merely ends in the same letters.
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(bareDomain)) return domain === bareDomain || domain.endsWith(`.${bareDomain}`);
  return address.includes(w) || lower(a.name).includes(w);
}

const anyWord = (text: string, value: string | undefined) => {
  const hay = lower(text);
  return valuesOf(value).some((w) => hay.includes(w));
};

export function conditionHolds(c: RuleCondition, email: MailSummary, ctx: RuleContext): boolean {
  const others = (list: MailAddress[]) => list.filter((a) => !ctx.me.includes(lower(a.address)));
  switch (c.kind) {
    case 'everything':
      return true;
    case 'from':
      return valuesOf(c.value).some((w) => addressMatches(email.from, w));
    case 'to':
      return valuesOf(c.value).some((w) => [...email.to, ...email.cc].some((a) => addressMatches(a, w)));
    case 'sentToMeOnly':
      return email.to.length > 0 && others(email.to).length === 0 && others(email.cc).length === 0;
    case 'ccMe':
      return email.cc.some((a) => ctx.me.includes(lower(a.address)));
    case 'subject':
      return anyWord(email.subject, c.value);
    case 'body':
      return anyWord(ctx.body ?? '', c.value);
    case 'subjectOrBody':
      return anyWord(`${email.subject}\n${ctx.body ?? ''}`, c.value);
    case 'hasFiles':
      return email.attachments;
    case 'larger':
      return email.size > (c.size ?? 0) * 1024;
    case 'importance':
      return (email.importance ?? null) === (c.level ?? 'high');
    case 'mailing':
      return Boolean(email.mailing);
    case 'mailbox':
      return !c.accountId || c.accountId === ctx.accountId;
    case 'inCrm': {
      const crm = ctx.crm;
      if (!crm) return false;
      if (c.recordType && c.recordType !== 'any' && crm.recordType !== c.recordType) return false;
      if (c.spaceId && crm.spaceId !== c.spaceId) return false;
      if (c.stage && lower(crm.stage) !== lower(c.stage)) return false;
      return true;
    }
    case 'notInCrm':
      return !ctx.crm;
    case 'verdict':
      return Boolean(c.category) && ctx.verdict === c.category;
    default:
      return false;
  }
}

/** Whether a rule applies to an email (its mailbox, its conditions, none of its exceptions). */
export function ruleMatches(rule: MailRule, email: MailSummary, ctx: RuleContext): boolean {
  if (!rule.enabled) return false;
  if (rule.accountIds.length && !rule.accountIds.includes(ctx.accountId)) return false;
  const holds = (c: RuleCondition) => conditionHolds(c, email, ctx);
  const conditions = rule.conditions.length === 0 || (rule.match === 'any' ? rule.conditions.some(holds) : rule.conditions.every(holds));
  return conditions && !rule.exceptions.some(holds);
}

/** A rule that reads what the email says (so the email is opened for it); the others work from the list alone. */
export const ruleNeedsBody = (rule: MailRule) => [...rule.conditions, ...rule.exceptions].some((c) => c.kind === 'body' || c.kind === 'subjectOrBody');
/** A rule that looks at the CRM (so it waits until the CRM is loaded). */
export const ruleNeedsCrm = (rule: MailRule) => [...rule.conditions, ...rule.exceptions].some((c) => c.kind === 'inCrm' || c.kind === 'notInCrm');

/** The rules that apply to an email, in order, up to the first that says to stop. */
export function rulesFor(rules: MailRule[], email: MailSummary, ctx: RuleContext): MailRule[] {
  const out: MailRule[] = [];
  for (const rule of rules) {
    if (!ruleMatches(rule, email, ctx)) continue;
    out.push(rule);
    if (rule.stop) break;
  }
  return out;
}

/** Actions that move the email away (only the first of them is done; after it the email is somewhere else). */
export const MOVING: ActionKind[] = ['move', 'archive', 'delete', 'junk'];
/** Actions that reach other people: limited, and asked about once when the rule is saved. */
export const OUTWARD: ActionKind[] = ['forward', 'reply', 'autoReply'];

/**
 * The actions to do for an email, from the rules that apply, in the order they come: everything that keeps the
 * email where it is first, then the one move (the first rule's), so labels and flags land before it leaves.
 */
export function actionsFor(rules: MailRule[]): RuleAction[] {
  const all = rules.flatMap((r) => r.actions);
  const staying = all.filter((a) => !MOVING.includes(a.kind));
  const move = all.find((a) => MOVING.includes(a.kind));
  return move ? [...staying, move] : staying;
}

/** Whether an automatic reply's days include today (local days, YYYY-MM-DD). */
export function withinDays(action: Pick<RuleAction, 'fromDay' | 'untilDay'>, today: string): boolean {
  if (action.fromDay && today < action.fromDay) return false;
  if (action.untilDay && today > action.untilDay) return false;
  return true;
}

/** Automatic replies never go to mailings, machines or the person themselves (no loops between two away messages). */
export const AUTO_REPLY_NEVER = /^(no-?reply|do-?not-?reply|notifications?|mailer-daemon|postmaster|bounces?|list|newsletter|news)([@+._-])/i;

export function mayAutoReply(email: MailSummary, ctx: Pick<RuleContext, 'me'>): boolean {
  const from = lower(email.from?.address);
  if (!from || ctx.me.includes(from) || email.mailing || AUTO_REPLY_NEVER.test(from)) return false;
  return true;
}

/** How a condition reads, in the rule list ("From ann@x.com", "Subject has “invoice”"). */
export function describeCondition(c: RuleCondition, names: { mailbox?: (id: string) => string; space?: (id: string) => string } = {}): string {
  const quoted = (v?: string) =>
    valuesOf(v)
      .map((w) => `“${w}”`)
      .join(' or ');
  switch (c.kind) {
    case 'everything':
      return 'Every email';
    case 'from':
      return `From ${quoted(c.value)}`;
    case 'to':
      return `To or copied to ${quoted(c.value)}`;
    case 'sentToMeOnly':
      return 'Sent only to me';
    case 'ccMe':
      return 'I’m copied in';
    case 'subject':
      return `Subject has ${quoted(c.value)}`;
    case 'body':
      return `The email says ${quoted(c.value)}`;
    case 'subjectOrBody':
      return `Subject or email says ${quoted(c.value)}`;
    case 'hasFiles':
      return 'Has attached files';
    case 'larger':
      return `Bigger than ${c.size ?? 0} KB`;
    case 'importance':
      return c.level === 'low' ? 'Marked low importance' : 'Marked important';
    case 'mailing':
      return 'A mailing or newsletter';
    case 'mailbox':
      return `In ${c.accountId ? (names.mailbox?.(c.accountId) ?? 'a mailbox') : 'any mailbox'}`;
    case 'inCrm': {
      const what = c.recordType === 'lead' ? 'a lead' : c.recordType === 'contact' ? 'a contact' : 'in the CRM';
      return `The sender is ${what}${c.stage ? ` at “${c.stage}”` : ''}${c.spaceId ? ` in ${names.space?.(c.spaceId) ?? 'a space'}` : ''}`;
    }
    case 'notInCrm':
      return 'The sender isn’t in the CRM';
    case 'verdict':
      return `The Mail assistant says: ${VERDICT_WORDS[c.category ?? 'other']}`;
    default:
      return 'Unknown condition';
  }
}

export const VERDICT_WORDS: Record<NonNullable<RuleCondition['category']>, string> = {
  'needs-reply': 'needs a reply',
  newsletter: 'newsletter',
  notification: 'notification',
  spam: 'spam',
  other: 'other',
};

export const DUE_WORDS: Record<FlagDue, string> = { today: 'today', tomorrow: 'tomorrow', 'this-week': 'this week', 'next-week': 'next week', none: 'no date' };

/** How an action reads ("Move to Receipts", "Forward to ann@x.com"). */
export function describeAction(a: RuleAction, names: { category?: (id: string) => string; board?: (id: string) => string; notebook?: (id: string) => string; template?: (id: string) => string } = {}): string {
  switch (a.kind) {
    case 'move':
      return `Move to ${a.folder || 'a folder'}`;
    case 'archive':
      return 'Archive';
    case 'delete':
      return 'Delete (to the Trash)';
    case 'junk':
      return 'Move to Junk';
    case 'markRead':
      return 'Mark as read';
    case 'flag':
      return `Flag it${a.due && a.due !== 'none' ? `, due ${DUE_WORDS[a.due]}` : ''}`;
    case 'unflag':
      return 'Take the flag off';
    case 'category':
      return `Label “${a.categoryId ? (names.category?.(a.categoryId) ?? 'a category') : 'a category'}”`;
    case 'pin':
      return 'Pin it to the top';
    case 'focused':
      return 'Show it in Focused';
    case 'other':
      return 'Show it in Other';
    case 'forward':
      return `Forward to ${a.to || '…'}`;
    case 'reply':
      return `Reply with “${a.templateId ? (names.template?.(a.templateId) ?? 'a template') : 'a template'}”`;
    case 'autoReply':
      return `Answer automatically${a.fromDay || a.untilDay ? ` (${a.fromDay ?? '…'} to ${a.untilDay ?? '…'})` : ''}`;
    case 'notify':
      return 'Tell me (a notification)';
    case 'timeline':
      return 'Put it on the CRM timeline';
    case 'addLead':
      return 'Add the sender as a lead';
    case 'card':
      return `Make a card on ${a.boardId ? (names.board?.(a.boardId) ?? 'a board') : 'a board'}`;
    case 'page':
      return `Make a page${a.notebookId ? ` in ${names.notebook?.(a.notebookId) ?? 'a notebook'}` : ''}`;
    case 'askCompany':
      return `Ask The Company: ${a.instruction ? `“${a.instruction.slice(0, 60)}”` : 'what to do'}`;
    default:
      return 'Unknown action';
  }
}

/** When a flag with this due falls (a local day, YYYY-MM-DD), from today; null for none. */
export function dueDay(due: FlagDue | undefined, today: Date, weekStartsOn: number): string | null {
  const day = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  if (!due || due === 'none') return null;
  if (due === 'today') return iso(day);
  if (due === 'tomorrow') return iso(new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1));
  // The week's last working day: the day before the week starts again, less the weekend.
  const into = (day.getDay() - weekStartsOn + 7) % 7;
  const weekEnd = new Date(day.getFullYear(), day.getMonth(), day.getDate() + (4 - into));
  const end = weekEnd < day ? day : weekEnd;
  if (due === 'this-week') return iso(end);
  return iso(new Date(end.getFullYear(), end.getMonth(), end.getDate() + 7));
}
