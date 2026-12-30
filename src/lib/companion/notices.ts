import { useEffect } from 'react';
import type { CrmNotification, PersonId } from '../../types/crm';
import { crmState, markNotificationsRead, onCrmChange, visibleSpaces } from '../crm/store';
import { approvalAnswers, approvalOutcome, approvalTo, dueTasksOf, noticeWho, noticesOf } from '../crm/notices';
import { COACH_ACTOR, TEMPLE_ACTOR, EMAIL_ACTOR, MESSAGE_ACTOR, REPLY_ACTOR } from '../crm/store';
import { formatDay, formatRelative } from '../crm/format';
import { localToday } from '../crm/closeDates';
import { approveRequest, declineRequest } from '../connector/executor';
import type { CompanionJob } from './answers';
import type { Everyone } from './chat';
import { isCompanionHost, tellPhoneHere } from './host';
import { pictureFor } from './temple';

/**
 * Notifications on LiferCompanion (its bell on Today): the same list as the top bar's (src/components/crm/
 * NotificationsPanel.tsx, the same words from src/lib/crm/notices.ts), and the person's answer to what their agents
 * ask (Send it / Don't send, Allow it / Don't allow), done from their own accounts on the computer as the top bar's
 * buttons do it (`approveRequest`). Saying yes twice is safe: a request already answered is left as it is. A request
 * waiting for the person also goes to the phone as a notification (`useApprovalNotices`), and leaves it once
 * answered anywhere.
 */

export const NOTICE_OPS = new Set(['list', 'read', 'approve', 'decline']);

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The person's CRM in this window, once it has loaded (notifications live there). */
async function crmReady(): Promise<void> {
  for (let waited = 0; waited < 8000; waited += 100) {
    const s = crmState();
    if (s.status === 'ready') return;
    if (s.status === 'error') throw new Error(s.error ?? 'Your notifications couldn’t be loaded.');
    await wait(100);
  }
  throw new Error('Your notifications are still loading. Try again in a moment.');
}

/** What a notification is from, for the phone's icon. */
function iconOf(n: CrmNotification): string {
  if (n.agent) return 'agent';
  if (n.actorId === COACH_ACTOR) return 'coach';
  if (n.actorId === TEMPLE_ACTOR) return 'gear';
  if (n.actorId === EMAIL_ACTOR) return 'email';
  if (n.actorId === REPLY_ACTOR) return 'reply';
  if (n.actorId === MESSAGE_ACTOR) return n.kind === 'call' ? 'call' : 'message';
  return 'person';
}

/** Where opening it goes on the phone: a CRM record, or Mail; nothing for what only the computer has. */
function opensOf(n: CrmNotification): { kind: 'record'; id: string } | { kind: 'mail' } | { kind: 'train' } | null {
  if (n.approval?.action === 'send_mail') return { kind: 'mail' };
  if (n.kind === 'gear' || n.kind === 'crossed') return { kind: 'train' };
  if (n.kind === 'access' || n.kind === 'game' || n.approval?.action === 'run_flow' || n.approval?.action === 'share_page' || n.approval?.action === 'share_board' || n.approval?.action === 'publish_post') return null;
  return n.recordId ? { kind: 'record', id: n.recordId } : null;
}

function itemOf(n: CrmNotification, personId: PersonId, everyone: Everyone) {
  const s = crmState();
  const person = everyone[n.actorId];
  const spaces = visibleSpaces(s, personId);
  return {
    id: n.id,
    kind: n.kind,
    icon: iconOf(n),
    ...(person && iconOf(n) === 'person' ? { avatar: person.avatar ?? '', color: person.color ?? '', personId: n.actorId, pictureId: pictureFor(person.picture, null).pictureId } : {}),
    who: noticeWho(s, n, everyone),
    ...(n.agent?.via ? { via: n.agent.via } : {}),
    line: n.text,
    ...(n.excerpt ? { excerpt: n.excerpt } : {}),
    at: n.at,
    ago: formatRelative(n.at),
    ...(spaces.length > 1 ? { space: s.spaces.find((sp) => sp.id === n.spaceId)?.name ?? '' } : {}),
    read: Boolean(n.readAt),
    ...(opensOf(n) ? { opens: opensOf(n) } : {}),
    ...(n.approval
      ? {
          approval: {
            state: n.approval.state,
            to: approvalTo(n.approval),
            ...(n.approval.subject ? { subject: n.approval.subject } : {}),
            text: n.approval.text.slice(0, 4000),
            ...approvalAnswers(n.approval),
            ...(n.approval.state !== 'waiting' ? { outcome: approvalOutcome(n.approval) } : {}),
          },
        }
      : {}),
  };
}

/** The person's notifications as the phone shows them: tasks due, then the newest 50. */
function listFor(personId: PersonId, everyone: Everyone) {
  const s = crmState();
  const { list, unread } = noticesOf(s, personId);
  const today = localToday();
  const spaces = visibleSpaces(s, personId);
  return {
    unread,
    waiting: list.filter((n) => n.approval?.state === 'waiting').length,
    due: dueTasksOf(s, personId).map((t) => ({
      id: t.id,
      title: t.title,
      when: t.dueDate === today ? 'Due today' : `Overdue since ${formatDay(t.dueDate)}`,
      ...(t.recordId ? { recordId: t.recordId } : {}),
      ...(spaces.length > 1 ? { space: s.spaces.find((sp) => sp.id === t.spaceId)?.name ?? '' } : {}),
    })),
    items: list.slice(0, 50).map((n) => itemOf(n, personId, everyone)),
  };
}

export async function answerNotices(job: CompanionJob, personId: PersonId, everyone: Everyone): Promise<unknown> {
  await crmReady();
  const args = job.args ?? {};
  const mine = (id: unknown) => crmState().notifications.find((n) => n.id === String(id ?? '') && n.personId === personId);
  switch (job.op) {
    case 'list':
      return listFor(personId, everyone);
    case 'read': {
      const ids = Array.isArray(args.ids) ? args.ids.map(String).slice(0, 200) : undefined;
      markNotificationsRead(personId, ids);
      return listFor(personId, everyone);
    }
    case 'approve':
    case 'decline': {
      const n = mine(args.id);
      if (!n?.approval) throw new Error('That request isn’t there any more.');
      // Answered already (here or on the computer): left as it is, and said so.
      if (n.approval.state === 'waiting') {
        if (job.op === 'approve') await approveRequest(personId, n.id);
        else declineRequest(personId, n.id);
      }
      const now = mine(args.id) ?? n;
      return { item: itemOf(now, personId, everyone), ...listFor(personId, everyone) };
    }
    default:
      throw new Error('LiferOS doesn’t know that request.');
  }
}

// ---- Telling the phone ----------------------------------------------------------------------------------

/**
 * A request waiting for the person goes to the phone as a notification (with Send it and Don't send); once it's
 * answered, anywhere, the phone is told so its notification goes. Requests that were already waiting when this
 * window started aren't announced again. One window per person does this (the companion's leader).
 */
export function useApprovalNotices(personId: PersonId, everyone: Everyone, on: boolean): void {
  useEffect(() => {
    if (!on) return;
    let known: Map<string, string> | null = null;
    const check = () => {
      const s = crmState();
      if (s.status !== 'ready') return;
      const now = new Map(s.notifications.filter((n) => n.personId === personId && n.approval).map((n) => [n.id, n.approval!.state]));
      if (!known) {
        // LiferCompanion's own LiferOS opens now and then to tell what came while nothing was open (NewsJob.kt): there a
        // request still waiting is news at the first look (the phone shows each once).
        known = isCompanionHost() ? new Map() : now;
        if (!isCompanionHost()) return;
      }
      const notes: unknown[] = [];
      for (const [id, state] of now) {
        const was = known.get(id);
        if (state === was) continue;
        const n = s.notifications.find((x) => x.id === id)!;
        if (state === 'waiting' && was === undefined) {
          const a = n.approval!;
          notes.push({
            key: `approval:${id}`,
            kind: 'approval',
            id,
            title: `${noticeWho(s, n, everyone)} ${n.text}`.slice(0, 120),
            text: [a.subject, a.text].filter(Boolean).join(' · ').slice(0, 300),
            yes: approvalAnswers(a).yes,
            no: approvalAnswers(a).no,
            at: n.at,
          });
        } else if (was === 'waiting' && state !== 'waiting') {
          notes.push({ key: `approval:${id}`, kind: 'approval-done', id, title: '', text: approvalOutcome(n.approval!), at: new Date().toISOString() });
        }
      }
      known = now;
      // Inside LiferCompanion (its own LiferOS, with the computer off): straight to the phone.
      if (notes.length && !tellPhoneHere(notes)) void fetch('/api/liferos/relay/companion-notify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ person: personId, notes }) }).catch(() => undefined);
    };
    check();
    const off = onCrmChange(check);
    return () => {
      off();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [personId, on]);
}
