import { MINUTES_PER_XP, duration } from './computer';
import { addDays, dateOf, dayKey } from './days';
import { readingStretches } from './reading';
import type { TempleEntry } from './record';
import { record, templeState } from './store';

/**
 * Learning apps on the phone (Duolingo, Babbel, Anki…), noticed by LiferCompanion by itself: with the Usage access the
 * person allowed for Reading, it adds up each day's time a learning app was in front (by the person's own switches for
 * their apps, kept on the phone, else its guess) and sends only those stretches of time, never which apps, toward
 * Knowledge · Academy. Nothing to start or stop.
 *
 * A day counts as the phone saw it: stretches joined across a look elsewhere under 90 seconds (READING_GAP_MS), each from
 * LEARNING_STRETCH_MS (an app opened by mistake or for a reminder doesn't count), the day from LEARNING_DAY_MIN minutes,
 * at most MAX_LEARNING_MINUTES, 1 XP for every 2 minutes as reading. One entry per phone per day, replaced as the day
 * grows (and taken off if a switch means it no longer counts), for the last LEARNING_DAYS days.
 */

/** A stretch in a learning app counts from a minute. */
export const LEARNING_STRETCH_MS = 60_000;
/** A day counts from this many minutes in learning apps. */
export const LEARNING_DAY_MIN = 5;
/** No day counts for more than this. */
export const MAX_LEARNING_MINUTES = 240;
/** How far back the phone may still send a day. */
export const LEARNING_DAYS = 7;

/** A day's start and end on this computer's clock (the person's own day). */
export function dayBounds(day: string): [number, number] {
  return [dateOf(day).getTime(), dateOf(addDays(day, 1)).getTime()];
}

/** The minutes a day of learning-app stretches counts (0: under LEARNING_DAY_MIN). */
export function learningMinutes(spans: readonly [number, number][], day: string): number {
  const [from, to] = dayBounds(day);
  const ms = readingStretches(spans, from, to)
    .filter((m) => m >= LEARNING_STRETCH_MS)
    .reduce((a, b) => a + b, 0);
  const minutes = Math.min(MAX_LEARNING_MINUTES, Math.floor(ms / 60_000));
  return minutes >= LEARNING_DAY_MIN ? minutes : 0;
}

export const learningXp = (minutes: number) => Math.floor(minutes / MINUTES_PER_XP);

/** The record's entry for a day of learning on the phone (`at`: when the phone last counted it). */
export function learningEntry(minutes: number, at: string): TempleEntry {
  return {
    kind: 'learning-time',
    label: `${duration(minutes)} in learning apps on your phone`,
    at,
    xp: { 'knowledge.academy': learningXp(minutes) },
    amount: minutes,
    ref: 'learning:phone',
  };
}

/** Whether the phone may still send this day (today or the LEARNING_DAYS - 1 days before). */
export function learningDayInReach(day: string, today = dayKey()): boolean {
  return /^\d{4}-\d\d-\d\d$/.test(day) && day <= today && day >= addDays(today, -(LEARNING_DAYS - 1));
}

/**
 * Puts a phone's day of learning on the record under its own key, replacing what it said before; a day that no longer
 * counts is taken off. Answers the minutes and XP it counts for.
 */
export function recordLearning(key: string, day: string, spans: readonly [number, number][], at: string): { minutes: number; xp: number } {
  const minutes = learningMinutes(spans, day);
  if (minutes > 0) record({ day, replace: { [key]: learningEntry(minutes, at) } });
  else if (templeState().days[day]?.entries[key]) record({ day, remove: [key] });
  return { minutes, xp: learningXp(minutes) };
}
