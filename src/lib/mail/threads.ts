import type { MailSummary } from './types';

/**
 * Conversations: the emails of one exchange shown as one row in Mail's list
 * (as Gmail does), the newest on top of it. Emails belong together when one
 * answers another in the list (In-Reply-To), or when they share a subject
 * (without "Re:", "Fwd:", "Sv:"…) and someone other than you.
 */

/** A subject without its "Re:", "Fwd:" and the like, for comparing. */
export function plainSubject(subject: string): string {
  return subject
    .replace(/^\s*((re|fwd?|aw|wg|sv|vs|tr|r|antw|odp|ynt)\s*(\[\d+\])?\s*:\s*)+/i, '')
    .trim()
    .toLowerCase();
}

const bare = (id: string | null | undefined) => (id ?? '').trim().replace(/^<|>$/g, '').toLowerCase();
const lower = (address: string) => address.trim().toLowerCase();

export interface Conversation {
  /** Stays the same while the conversation grows (its oldest email in the list). */
  key: string;
  /** Newest first. */
  emails: MailSummary[];
  newest: MailSummary;
}

/** The list's emails as conversations, in the list's order (by each one's newest email). */
export function conversationsOf(messages: MailSummary[], me: string): Conversation[] {
  const parent = new Map<number, number>();
  const find = (uid: number): number => {
    let at = uid;
    while (parent.get(at) !== undefined && parent.get(at) !== at) at = parent.get(at)!;
    return at;
  };
  const join = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };
  messages.forEach((m) => parent.set(m.uid, m.uid));

  const byId = new Map<string, number>();
  messages.forEach((m) => {
    const id = bare(m.messageId);
    if (id) byId.set(id, m.uid);
  });
  const mine = lower(me);
  const bySubject = new Map<string, number>();
  for (const m of messages) {
    const answered = byId.get(bare(m.inReplyTo));
    if (answered !== undefined) join(m.uid, answered);
    // The same subject with the same person (not "Hello" from two different people).
    const subject = plainSubject(m.subject);
    if (!subject) continue;
    const others = [m.from, ...m.to, ...m.cc].filter((a): a is NonNullable<typeof a> => Boolean(a)).map((a) => lower(a.address)).filter((a) => a !== mine);
    for (const person of new Set(others)) {
      const key = `${subject}\u0000${person}`;
      const seen = bySubject.get(key);
      if (seen === undefined) bySubject.set(key, m.uid);
      else join(m.uid, seen);
    }
  }

  const groups = new Map<number, MailSummary[]>();
  for (const m of messages) {
    const root = find(m.uid);
    groups.set(root, [...(groups.get(root) ?? []), m]);
  }
  return [...groups.values()]
    .map((emails) => {
      const sorted = [...emails].sort((a, b) => b.date.localeCompare(a.date) || b.uid - a.uid);
      return { key: String(Math.min(...emails.map((e) => e.uid))), emails: sorted, newest: sorted[0]! };
    })
    .sort((a, b) => b.newest.date.localeCompare(a.newest.date) || b.newest.uid - a.newest.uid);
}
