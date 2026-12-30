import ICAL from 'ical.js';
import type { CalEvent, Occurrence } from './types';

/**
 * When events happen between two moments: a single event once, a repeating one each time its rule (an iCalendar
 * RRULE, read by ical.js) says, less the times left out and those changed on their own (an exception is an event of
 * its own, with `recurringId` and the original start it replaces). Repeats are counted in this computer's own time,
 * so a weekly 9:00 meeting stays at 9:00 across the clock change.
 */

const DAY_MS = 86_400_000;
/** The most times one repeating event is expanded in one look (a daily event over three years). */
const MAX_REPEATS = 1200;

const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

/** A day (YYYY-MM-DD) as local midnight. */
export function dayDate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y!, m! - 1, d!);
}

export const dayString = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** An event's start and end as moments (an all-day event from its first day's midnight to the midnight after its last). */
export function timesOf(e: Pick<CalEvent, 'start' | 'end' | 'allDay'>): { start: Date; end: Date } {
  const start = isDay(e.start) ? dayDate(e.start) : new Date(e.start);
  let end = isDay(e.end) ? dayDate(e.end) : new Date(e.end);
  if (end.getTime() <= start.getTime()) end = new Date(start.getTime() + (e.allDay ? DAY_MS : 30 * 60_000));
  return { start, end };
}

const sameMinute = (a: Date, b: Date) => Math.floor(a.getTime() / 60_000) === Math.floor(b.getTime() / 60_000);

/** The times one event happens between `from` and `to`. */
export function occurrencesOf(event: CalEvent, from: Date, to: Date, exceptions: CalEvent[] = []): Occurrence[] {
  if (event.deleted || event.status === 'cancelled') return [];
  const { start, end } = timesOf(event);
  const length = end.getTime() - start.getTime();
  if (!event.rrule) {
    return start < to && end > from ? [{ event, start, end, key: `${event.id}|${start.toISOString()}` }] : [];
  }
  let recur: ICAL.Recur;
  try {
    recur = ICAL.Recur.fromString(event.rrule);
  } catch {
    return start < to && end > from ? [{ event, start, end, key: `${event.id}|${start.toISOString()}` }] : [];
  }
  const skipped = (event.exdates ?? []).map((x) => (isDay(x) ? dayDate(x) : new Date(x)));
  const replaced = exceptions.filter((x) => x.recurringId === event.id && x.originalStart).map((x) => (isDay(x.originalStart!) ? dayDate(x.originalStart!) : new Date(x.originalStart!)));
  const dtstart = event.allDay
    ? ICAL.Time.fromData({ year: start.getFullYear(), month: start.getMonth() + 1, day: start.getDate(), isDate: true })
    : ICAL.Time.fromData({ year: start.getFullYear(), month: start.getMonth() + 1, day: start.getDate(), hour: start.getHours(), minute: start.getMinutes(), second: 0, isDate: false });
  const iterator = recur.iterator(dtstart);
  const out: Occurrence[] = [];
  for (let i = 0; i < MAX_REPEATS; i += 1) {
    const next = iterator.next();
    if (!next) break;
    const at = event.allDay ? new Date(next.year, next.month - 1, next.day) : new Date(next.year, next.month - 1, next.day, next.hour, next.minute, 0);
    if (at >= to) break;
    const finish = new Date(at.getTime() + length);
    if (finish <= from) continue;
    if (skipped.some((x) => sameMinute(x, at)) || replaced.some((x) => sameMinute(x, at))) continue;
    out.push({ event, start: at, end: finish, key: `${event.id}|${at.toISOString()}` });
  }
  return out;
}

/** Every event's times between two moments, in order (all-day first on a day, then by start). */
export function occurrencesBetween(events: CalEvent[], from: Date, to: Date): Occurrence[] {
  const exceptions = events.filter((e) => e.recurringId);
  const all = events.filter((e) => !e.deleted).flatMap((e) => occurrencesOf(e, from, to, exceptions));
  return all.sort((a, b) => a.start.getTime() - b.start.getTime() || Number(b.event.allDay) - Number(a.event.allDay) || a.end.getTime() - b.end.getTime());
}

/** The occurrences that touch a local day. */
export function onDay(occurrences: Occurrence[], day: Date): Occurrence[] {
  const from = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  const to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 1);
  return occurrences.filter((o) => o.start < to && o.end > from);
}

/**
 * Side by side: events that overlap share the width of their day, each in its column (the way a week view lays
 * them out). Answers each occurrence's column and how many columns its group has.
 */
export function layoutDay(occurrences: Occurrence[]): Map<string, { column: number; columns: number }> {
  const timed = occurrences.filter((o) => !o.event.allDay).sort((a, b) => a.start.getTime() - b.start.getTime() || b.end.getTime() - a.end.getTime());
  const placed = new Map<string, { column: number; columns: number }>();
  let group: { o: Occurrence; column: number }[] = [];
  let groupEnd = 0;
  const close = () => {
    const columns = Math.max(1, ...group.map((g) => g.column + 1));
    for (const g of group) placed.set(g.o.key, { column: g.column, columns });
    group = [];
  };
  for (const o of timed) {
    if (group.length && o.start.getTime() >= groupEnd) close();
    const taken = new Set(group.filter((g) => g.o.end.getTime() > o.start.getTime()).map((g) => g.column));
    let column = 0;
    while (taken.has(column)) column += 1;
    group.push({ o, column });
    groupEnd = Math.max(groupEnd, o.end.getTime());
  }
  if (group.length) close();
  return placed;
}

// ---- Repeats, in words and as rules ---------------------------------------------------------------------------

export type RepeatChoice = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly' | 'custom';

const BYDAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/** The RRULE for a choice, from the event's first day. */
export function ruleFor(choice: RepeatChoice, start: Date, custom?: string): string | undefined {
  switch (choice) {
    case 'daily':
      return 'FREQ=DAILY';
    case 'weekdays':
      return 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR';
    case 'weekly':
      return `FREQ=WEEKLY;BYDAY=${BYDAY[start.getDay()]}`;
    case 'monthly':
      return `FREQ=MONTHLY;BYMONTHDAY=${start.getDate()}`;
    case 'yearly':
      return 'FREQ=YEARLY';
    case 'custom':
      return custom?.trim() || undefined;
    default:
      return undefined;
  }
}

/** The choice a rule is (custom when it isn't one of the plain ones). */
export function choiceOf(rrule: string | undefined, start: Date): RepeatChoice {
  if (!rrule) return 'none';
  for (const c of ['daily', 'weekdays', 'weekly', 'monthly', 'yearly'] as RepeatChoice[]) if (ruleFor(c, start) === rrule) return c;
  return 'custom';
}

/** A rule with an end: until a day (inclusive) or a number of times. */
export function withEnd(rrule: string, end: { until?: string; count?: number } | null): string {
  const base = rrule
    .split(';')
    .filter((p) => !/^(UNTIL|COUNT)=/.test(p))
    .join(';');
  if (end?.count) return `${base};COUNT=${end.count}`;
  if (end?.until) return `${base};UNTIL=${end.until.replace(/-/g, '')}T235959Z`;
  return base;
}

/** "Every week on Monday", "Every weekday", "Every month on the 4th, 10 times". */
export function repeatWords(rrule: string | undefined, weekdayName: (index: number) => string): string {
  if (!rrule) return 'Doesn’t repeat';
  let r: ICAL.Recur;
  try {
    r = ICAL.Recur.fromString(rrule);
  } catch {
    return 'Repeats';
  }
  const every = r.interval && r.interval > 1 ? `Every ${r.interval} ` : 'Every ';
  const unit = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' }[r.freq as string] ?? 'time';
  const days = (r.parts.BYDAY as string[] | undefined) ?? [];
  let text: string;
  if (r.freq === 'WEEKLY' && days.join(',') === 'MO,TU,WE,TH,FR') text = 'Every weekday';
  else if (r.freq === 'WEEKLY' && days.length) text = `${every}${unit}${r.interval && r.interval > 1 ? 's' : ''} on ${days.map((d) => weekdayName(BYDAY.indexOf(d.slice(-2)))).join(', ')}`;
  else if (r.freq === 'MONTHLY' && r.parts.BYMONTHDAY) text = `${every}${unit}${r.interval && r.interval > 1 ? 's' : ''} on day ${(r.parts.BYMONTHDAY as number[]).join(', ')}`;
  else text = `${every}${unit}${r.interval && r.interval > 1 ? 's' : ''}`;
  if (r.count) text += `, ${r.count} times`;
  else if (r.until) text += `, until ${r.until.toJSDate().toLocaleDateString()}`;
  return text;
}
