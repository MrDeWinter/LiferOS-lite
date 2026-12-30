import { READING_BLOCK_MIN, MINUTES_PER_XP, duration } from './computer';
import { dayOfTime } from './days';
import type { TempleEntry } from './record';
import { record, templeState } from './store';

/**
 * Reading sessions on the phone (LiferCompanion's Reading, beside the Ritual): reading and research away from the
 * computer, toward Knowledge · Reading at the computer's own rate (1 XP per 2 minutes, computer.ts).
 *
 * - **On the phone**: the phone reads Android's usage record for the session's span only (which app was in front,
 *   with the screen on) and sends the stretches a reading app was in front, by the person's own labels for their apps
 *   (else LiferCompanion's guess). A quick look elsewhere (a dictionary, a message) up to READING_GAP_MS doesn't break
 *   a stretch, and a stretch counts from READING_BLOCK_MIN, as on the computer. App names stay on the phone.
 * - **On another device** (an e-reader, a paper book): counted on trust from the timer, like a ritual, pauses left out.
 * - **Added by hand** (`manual`: the timer was forgotten): a start and minutes, on trust, within the last
 *   MANUAL_READING_DAYS days, and said so in Latest XP.
 *
 * Both count only time the session ran (never more than MAX_READING_MINUTES), once per session under the phone's own id,
 * so the phone sending it again (it waited, or the apps were labelled again) replaces it.
 */

export type ReadingWhere = 'phone' | 'other';

export interface ReadingSession {
  id: string;
  title: string;
  where: ReadingWhere;
  startedAt: number;
  finishedAt: number;
  /** Time paused (left out). */
  pausedMs: number;
  /** On the phone: the stretches a reading app was in front, as [start, end] times, pauses already taken out. */
  spans?: [number, number][];
  /** Added by hand afterwards (the timer was forgotten): counted on trust, like another device. */
  manual?: boolean;
}

/** A look elsewhere shorter than this doesn't end a stretch of reading. */
export const READING_GAP_MS = 90_000;
/** No session counts for more than this (a timer left running overnight). */
export const MAX_READING_MINUTES = 360;
/** Reading added by hand may start at most this many days back (today counts as one). */
export const MANUAL_READING_DAYS = 7;

/** Whether reading added by hand at `startedAt` is recent enough to count (from the first of the last MANUAL_READING_DAYS days). */
export function manualInReach(startedAt: number, now = Date.now()): boolean {
  const first = new Date(now);
  first.setHours(0, 0, 0, 0);
  first.setDate(first.getDate() - (MANUAL_READING_DAYS - 1));
  return startedAt >= first.getTime() && startedAt <= now;
}

/** The stretches of reading, each as the milliseconds read in it (gaps under READING_GAP_MS join stretches). */
export function readingStretches(spans: readonly [number, number][], from: number, to: number): number[] {
  const clipped = spans
    .map(([s, e]) => [Math.max(s, from), Math.min(e, to)] as [number, number])
    .filter(([s, e]) => e > s)
    .sort((a, b) => a[0] - b[0]);
  const out: number[] = [];
  let end = -Infinity;
  for (const [s, e] of clipped) {
    if (out.length && s - end <= READING_GAP_MS) {
      // Overlapping spans count once.
      out[out.length - 1] += Math.max(0, e - Math.max(s, end));
      end = Math.max(end, e);
    } else {
      out.push(e - s);
      end = e;
    }
  }
  return out;
}

/** The minutes a session counts (0: under READING_BLOCK_MIN). */
export function readingMinutes(s: ReadingSession): number {
  const ran = Math.max(0, s.finishedAt - s.startedAt - Math.max(0, s.pausedMs));
  let ms: number;
  if (s.where === 'other' || s.manual) ms = ran;
  else ms = Math.min(ran, readingStretches(s.spans ?? [], s.startedAt, s.finishedAt).filter((m) => m >= READING_BLOCK_MIN * 60_000).reduce((a, b) => a + b, 0));
  const minutes = Math.min(MAX_READING_MINUTES, Math.floor(ms / 60_000));
  return minutes >= READING_BLOCK_MIN ? minutes : 0;
}

export const readingXp = (minutes: number) => Math.floor(minutes / MINUTES_PER_XP);

/** The record's entry for a session that counts. */
export function readingEntry(s: ReadingSession, minutes: number): TempleEntry {
  const where = s.manual ? '' : s.where === 'other' ? ' on another device' : ' on your phone';
  const title = s.title.trim();
  return {
    kind: 'reading-time',
    label: `${duration(minutes)} of reading${where}${title ? ` · ${title}` : ''}${s.manual ? ' (added by hand)' : ''}`,
    at: new Date(s.finishedAt).toISOString(),
    xp: { 'knowledge.reading': readingXp(minutes) },
    amount: minutes,
    ref: s.manual ? 'reading:manual' : s.where === 'other' ? 'reading:other' : 'reading:phone',
  };
}

/**
 * Puts a session on the record under its own key, replacing what the same session said before; one that no longer
 * counts (its apps labelled again) is taken off. Answers the minutes and XP it counts for.
 */
export function recordReading(key: string, s: ReadingSession): { minutes: number; xp: number } {
  const minutes = readingMinutes(s);
  const day = dayOfTime(new Date(s.startedAt).toISOString());
  if (minutes > 0) record({ day, replace: { [key]: readingEntry(s, minutes) } });
  else if (templeState().days[day]?.entries[key]) record({ day, remove: [key] });
  return { minutes, xp: readingXp(minutes) };
}
