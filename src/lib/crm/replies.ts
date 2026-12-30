import type { CrmActivity, CrmRecord, CrmSpace, ReplyTargets, WorkingDay } from '../../types/crm';
import { dateLocale } from '../region';
import { statusesOf } from './schema';

/**
 * Reply targets (Customise → Reply targets; Frappe's service level agreements):
 * how fast a new lead should get a reply, counted in the space's working hours
 * (a day's hours, skipping days off and holidays), in this computer's time. A
 * lead gets its reply with the first email, WhatsApp message or text sent to
 * it, or a call that was answered. Leads that came in before the targets were
 * switched on aren't measured.
 */

const NINE_TO_FIVE: WorkingDay = { start: '09:00', end: '17:00' };

/** Monday to Friday, nine to five, four working hours: until the space says otherwise. */
export function defaultReplyTargets(): ReplyTargets {
  return { on: false, hours: 4, week: [null, NINE_TO_FIVE, NINE_TO_FIVE, NINE_TO_FIVE, NINE_TO_FIVE, NINE_TO_FIVE, null], holidays: [], since: new Date().toISOString() };
}

const minutesOf = (time: string): number => {
  const [h, m] = time.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** One day's working hours as times (built from the date, so a clock change doesn't shift them), or null. */
function hoursOn(targets: ReplyTargets, day: Date): { open: number; close: number } | null {
  const hours = targets.week[day.getDay()];
  if (!hours || targets.holidays.some((h) => h.date === dayKey(day))) return null;
  const at = (minutes: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(minutes / 60), minutes % 60).getTime();
  const open = at(minutesOf(hours.start));
  const close = at(minutesOf(hours.end));
  return close > open ? { open, close } : null;
}

const nextDay = (t: number) => {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
};

/** When `hours` working hours after `from` is. */
export function addWorkingHours(from: number, hours: number, targets: ReplyTargets): number {
  let t = from;
  let left = hours * 3_600_000;
  // A year of days at most (a week with no working hours never gets there).
  for (let i = 0; i < 400 && left > 0; i++) {
    const day = hoursOn(targets, new Date(t));
    if (day) {
      const start = Math.max(t, day.open);
      if (start < day.close) {
        if (day.close - start >= left) return start + left;
        left -= day.close - start;
      }
    }
    t = nextDay(t);
  }
  return t;
}

/** The working time between two moments. */
export function workingTimeBetween(from: number, to: number, targets: ReplyTargets): number {
  if (to <= from) return 0;
  let total = 0;
  let t = from;
  for (let i = 0; i < 400 && t < to; i++) {
    const day = hoursOn(targets, new Date(t));
    if (day) total += Math.max(0, Math.min(to, day.close) - Math.max(t, day.open));
    t = nextDay(t);
  }
  return total;
}

/** A reply to a lead: an email, WhatsApp message or text sent to it, or a call that was answered. */
const isReply = (a: CrmActivity) =>
  (a.kind === 'email' && a.email?.direction === 'out' && !a.email.removed) ||
  (a.kind === 'message' && a.message?.direction === 'out' && !a.message.removed) ||
  (a.kind === 'call' && Boolean(a.call && !a.call.removed && a.call.seconds > 0 && (a.call.direction === 'in' || a.call.direction === 'out')));

export type ReplyState =
  | { kind: 'replied'; at: number; took: number; onTime: boolean; dueAt: number }
  | { kind: 'due'; dueAt: number }
  | { kind: 'overdue'; dueAt: number }
  | { kind: 'closed' };

/** Where a lead stands against the space's reply target, or null when it isn't measured. */
export function replyState(space: CrmSpace, lead: CrmRecord, activities: CrmActivity[], now = Date.now()): ReplyState | null {
  const targets = space.replyTargets;
  if (!targets?.on || lead.type !== 'lead') return null;
  const created = Date.parse(lead.createdAt);
  if (!Number.isFinite(created) || created < Date.parse(targets.since)) return null;
  const dueAt = addWorkingHours(created, targets.hours, targets);
  // Any reply counts, also one written before the lead was added (WhatsApp's times are to the second): it was answered at once.
  const reply = activities
    .filter((a) => a.recordId === lead.id && isReply(a))
    .reduce<number | null>((first, a) => (first === null || Date.parse(a.at) < first ? Date.parse(a.at) : first), null);
  if (reply !== null) return { kind: 'replied', at: reply, took: workingTimeBetween(created, Math.max(created, reply), targets), onTime: reply <= dueAt, dueAt };
  const outcome = statusesOf(space, 'lead').find((s) => s.id === lead.status)?.outcome;
  if (outcome !== 'open') return { kind: 'closed' };
  return now <= dueAt ? { kind: 'due', dueAt } : { kind: 'overdue', dueAt };
}

/** "35 min", "2 h 10 min", "1 day 3 h" (of working time). */
export function workingLength(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return `${hours} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`;
}

/** A due time as people say it: "15:30" today, "tomorrow 09:30", "Tue 14 Oct 10:00". */
export function dueText(at: number, now = Date.now()): string {
  const d = new Date(at);
  const time = d.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' });
  const today = new Date(now);
  if (dayKey(d) === dayKey(today)) return time;
  if (dayKey(d) === dayKey(new Date(nextDay(now)))) return `tomorrow ${time}`;
  if (dayKey(d) === dayKey(new Date(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)))) return `yesterday ${time}`;
  return `${d.toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short' })} ${time}`;
}

/** What a lead's reply state says, in a few words, and how it's coloured. */
export function replyLabel(state: ReplyState, now = Date.now()): { text: string; tone: 'ok' | 'soon' | 'late' | 'muted' } {
  switch (state.kind) {
    case 'replied':
      return { text: `Replied in ${workingLength(state.took)}${state.onTime ? '' : ' (late)'}`, tone: state.onTime ? 'ok' : 'muted' };
    case 'due':
      return { text: `Reply by ${dueText(state.dueAt, now)}`, tone: state.dueAt - now < 3_600_000 ? 'soon' : 'muted' };
    case 'overdue':
      return { text: `Reply was due ${dueText(state.dueAt, now)}`, tone: 'late' };
    case 'closed':
      return { text: 'Closed without a reply', tone: 'muted' };
  }
}
