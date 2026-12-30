import { dateLocale } from '../../lib/region';
import { addDays, dateOf, dayKey } from '../../lib/temple/days';
import { clockTime } from '../../lib/temple/entryTime';

/** Dates as the Temple writes them, in the person's own date order. */

export const shortDate = (date: Date) => date.toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' });
export const longDate = (date: Date) => date.toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short' });
export const monthName = (date: Date) => date.toLocaleDateString(dateLocale(), { month: 'short' });

/** "Today", "Yesterday", or the day written out. */
export function dayWords(day: string, today = dayKey()): string {
  if (day === today) return 'Today';
  if (day === addDays(today, -1)) return 'Yesterday';
  return longDate(dateOf(day));
}

/** " · 14:32" after a day, from an ISO time ('' when there's none). */
export function timeAt(iso: string | undefined): string {
  const t = Date.parse(iso ?? '');
  return Number.isFinite(t) ? ` · ${clockTime(new Date(t))}` : '';
}

export const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
