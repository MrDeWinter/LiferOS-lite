import type { ApprovalRequest, CrmNotification, CrmTask, PersonId } from '../../types/crm';
import { COACH_ACTOR, EMAIL_ACTOR, MESSAGE_ACTOR, REPLY_ACTOR, TEMPLE_ACTOR, notificationsFor, visibleSpaces, type CrmState } from './store';
import { recordTitle } from './schema';
import { localToday } from './closeDates';

/**
 * How a notification reads, wherever it's shown (the top bar's notifications, LiferCompanion): who it's from, and
 * for an agent's request, what Send it or Allow it says and what became of it.
 */

/** Who a notification is from: an agent, the Career coach, the CRM person who wrote or called, or someone here. */
export function noticeWho(s: CrmState, n: CrmNotification, people: Record<string, { name: string }>): string {
  if (n.agent) return n.agent.name;
  if (n.actorId === COACH_ACTOR) return 'The Career coach';
  if (n.actorId === TEMPLE_ACTOR) return 'The Temple';
  if (n.actorId === EMAIL_ACTOR || n.actorId === MESSAGE_ACTOR || n.actorId === REPLY_ACTOR) {
    const record = n.recordId ? s.records.find((r) => r.id === n.recordId) : undefined;
    return record ? recordTitle(record) : 'Someone in your CRM';
  }
  return people[n.actorId] ? people[n.actorId]!.name.split(' ')[0]! : 'Someone';
}

/** Sends say send; sharing and other requests say allow. */
export const approvalSends = (a: ApprovalRequest) => a.action === 'send_email' || a.action === 'send_message' || a.action === 'send_mail' || a.action === 'start_campaign' || a.action === 'send_invite';

/** The two answers to a request waiting for the person. */
export const approvalAnswers = (a: ApprovalRequest) => (approvalSends(a) ? { yes: 'Send it', no: 'Don’t send' } : { yes: 'Allow it', no: 'Don’t allow' });

/** What it reaches, as the line above it says: "To …", "With …", "Flow: …". */
export const approvalTo = (a: ApprovalRequest) => `${a.action.startsWith('share_') ? 'With' : a.action === 'run_flow' ? 'Flow:' : a.action === 'publish_post' ? 'On' : 'To'} ${a.to}`;

/** What became of a request that isn't waiting any more, in words. */
export function approvalOutcome(a: ApprovalRequest): string {
  if (a.state === 'failed') return `It didn’t go: ${a.problem ?? 'no reason given'}`;
  const words = approvalSends(a) ? { waiting: '', sending: 'Sending…', sent: 'Sent.', declined: 'You said not to send it.' } : { waiting: '', sending: 'Doing it…', sent: 'Done.', declined: 'You said no.' };
  return words[a.state];
}

/** This person's notifications, newest first, and how many they haven't read. */
export function noticesOf(s: CrmState, personId: PersonId) {
  const list = notificationsFor(s, personId);
  return { list, unread: list.filter((n) => !n.readAt).length };
}

/** This person's open tasks due today or before, in spaces they can see (soonest first, at most five). */
export function dueTasksOf(s: CrmState, personId: PersonId): CrmTask[] {
  const spaceIds = new Set(visibleSpaces(s, personId).map((sp) => sp.id));
  const today = localToday();
  return s.tasks
    .filter((t) => t.assigneeId === personId && spaceIds.has(t.spaceId) && t.dueDate && t.dueDate <= today && t.status !== 'done' && t.status !== 'canceled')
    .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''))
    .slice(0, 5);
}
