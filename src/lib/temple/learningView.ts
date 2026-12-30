import type { TempleDay } from './record';
import { addDays, dateOf } from './days';

/**
 * The Academy's Learning view (`LearningView.tsx`): the person's time in learning apps, reading and focused work, and
 * their flashcard reviews, day by day or week by week, read from the Temple's record. Pure, so it's tested
 * (`tests/temple/rules/learning-view.test.ts`).
 *
 * What's counted is what the Temple counted, by the entries' `amount`:
 * - learning: `learning-time` (minutes in learning apps on the phone, one entry per phone per day);
 * - reading: `reading-time` (sessions on the phone or another device, and reading during focus sessions on a computer,
 *   whose keys start `computer:`);
 * - focus: `focus-time` (work during focus sessions on a computer). A Deep focus session kept clear (`deep-focus`) is
 *   counted as a session, not as minutes: its time is already in `focus-time`, and counting both would count it twice;
 * - flashcards: `cards` entries' amounts (reviews; "all caught up" has none).
 * The record keeps days for 100 days (older ones are folded into totals), so a period reaches back that far at most.
 */

export interface LearningDay {
  day: string;
  learning: number;
  reading: number;
  /** Of `reading`, the minutes on a computer. */
  readingComputer: number;
  focus: number;
  /** Deep focus sessions kept clear. */
  deep: number;
  cards: number;
}

export interface LearningPeriodTotals {
  learning: number;
  reading: number;
  readingComputer: number;
  focus: number;
  deep: number;
  cards: number;
  /** Days with any of the three kinds of time or reviews. */
  activeDays: number;
  /** Days in the period. */
  days: number;
}

/** A bar: one day, or one week starting on `day`. */
export interface LearningBar extends LearningDay {
  /** The last day the bar covers (the same as `day` for a day). */
  through: string;
  /** Days of the week that were in the period (a week cut by the period's start or today has fewer). */
  span: number;
}

const EMPTY = (day: string): LearningDay => ({ day, learning: 0, reading: 0, readingComputer: 0, focus: 0, deep: 0, cards: 0 });

const amountOf = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0);

/** One day of the record, as the Learning view counts it. */
export function learningDay(day: string, record: TempleDay | undefined): LearningDay {
  const out = EMPTY(day);
  for (const [key, entry] of Object.entries(record?.entries ?? {})) {
    const amount = amountOf(entry.amount);
    switch (entry.kind) {
      case 'learning-time':
        out.learning += amount;
        break;
      case 'reading-time':
        out.reading += amount;
        if (key.startsWith('computer:')) out.readingComputer += amount;
        break;
      case 'focus-time':
        out.focus += amount;
        break;
      case 'deep-focus':
        out.deep += 1;
        break;
      case 'cards':
        out.cards += amount;
        break;
    }
  }
  return out;
}

/** The days from `from` to `to` (both included), oldest first, with nothing missed out. */
export function learningDays(days: Record<string, TempleDay>, from: string, to: string): LearningDay[] {
  const out: LearningDay[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(learningDay(d, days[d]));
  return out;
}

export const isActiveDay = (d: LearningDay) => d.learning + d.reading + d.focus + d.cards > 0;

export function learningTotals(list: LearningDay[]): LearningPeriodTotals {
  const total: LearningPeriodTotals = { learning: 0, reading: 0, readingComputer: 0, focus: 0, deep: 0, cards: 0, activeDays: 0, days: list.length };
  for (const d of list) {
    total.learning += d.learning;
    total.reading += d.reading;
    total.readingComputer += d.readingComputer;
    total.focus += d.focus;
    total.deep += d.deep;
    total.cards += d.cards;
    if (isActiveDay(d)) total.activeDays += 1;
  }
  return total;
}

/**
 * The days as bars: each day, or by week, the weeks starting on the person's first day of the week
 * (`weekStartsOn`: 0 Sunday … 6 Saturday, from `weekStartDay()`).
 */
export function learningBars(list: LearningDay[], by: 'day' | 'week', weekStartsOn = 1): LearningBar[] {
  if (by === 'day') return list.map((d) => ({ ...d, through: d.day, span: 1 }));
  const out: LearningBar[] = [];
  for (const d of list) {
    const back = (dateOf(d.day).getDay() - weekStartsOn + 7) % 7;
    const start = addDays(d.day, -back);
    let bar = out[out.length - 1];
    if (!bar || bar.day !== start) {
      bar = { ...EMPTY(start), through: d.day, span: 0 };
      out.push(bar);
    }
    bar.learning += d.learning;
    bar.reading += d.reading;
    bar.readingComputer += d.readingComputer;
    bar.focus += d.focus;
    bar.deep += d.deep;
    bar.cards += d.cards;
    bar.through = d.day;
    bar.span += 1;
  }
  return out;
}

/** Days in a row up to today with any learning, reading, focus or reviews (today not done yet doesn't break it). */
export function learningStreak(list: LearningDay[]): number {
  let i = list.length - 1;
  if (i >= 0 && !isActiveDay(list[i])) i -= 1;
  let streak = 0;
  for (; i >= 0 && isActiveDay(list[i]); i -= 1) streak += 1;
  return streak;
}

/** A round top for a minutes scale: 15, 30, 60, 90, 120 minutes, then whole hours. */
export function minutesTop(max: number): number {
  for (const top of [15, 30, 60, 90, 120, 180, 240]) if (max <= top) return top;
  return Math.ceil(max / 120) * 120;
}

/** A round top for a count's scale. */
export function countTop(max: number): number {
  for (const top of [5, 10, 20, 50, 100, 200]) if (max <= top) return top;
  return Math.ceil(max / 100) * 100;
}
