import { dateLocale } from '../region';
import type { TempleEntry } from './record';

/**
 * The time an XP entry shows beside its day (Latest XP on the computer, an attribute's detail, LiferCompanion):
 * "14:32" for something that happened then, "by 14:32" for a day's running total (steps, words written, focus time…,
 * counted again through the day, so its time is when it was last counted), and nothing where the rules had no real
 * time to give it.
 */

/** Totals of a day, counted again as it goes (each entry's `at` is when it was last counted). */
const RUNNING_TOTALS = new Set<string>(['steps', 'water', 'focus-time', 'learning-time', 'words', 'journal-words', 'food']);

export function isRunningTotal(e: TempleEntry): boolean {
  if (RUNNING_TOTALS.has(e.kind)) return true;
  // Reading on the computer is the day's total; a session from the phone is one session.
  if (e.kind === 'reading-time') return !(e.ref ?? '').startsWith('reading:');
  // Flashcards reviewed so far (the day's "all reviewed" has no count).
  if (e.kind === 'cards') return (e.amount ?? 0) > 0;
  return false;
}

/**
 * The entry has no time of its own: marked so by its rule (`timeless`), or a habit or clean day ticked for an earlier
 * day before the mark existed (written as that day's 21:00, without a zone, which a real time never is).
 */
export const hasNoTime = (e: TempleEntry): boolean => e.timeless === true || /^\d{4}-\d\d-\d\dT21:00:00$/.test(e.at);

/** A clock time in the person's own way of writing it. */
export const clockTime = (date: Date): string => date.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' });

const localDay = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** "14:32", "by 14:32", or '' (no real time; or a whole earlier day's total, read the morning after). */
export function entryTime(e: TempleEntry, day: string): string {
  if (hasNoTime(e)) return '';
  const t = Date.parse(e.at);
  if (!Number.isFinite(t)) return '';
  const date = new Date(t);
  if (isRunningTotal(e)) return localDay(date) === day ? `by ${clockTime(date)}` : '';
  return clockTime(date);
}
