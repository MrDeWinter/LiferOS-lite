import { ATTRIBUTE_KEYS, attributeOfSub, attributeTotals, characterLevelOf, isSubKey, sumXp, type AttributeKey, type SubKey } from './attributes';
import { addDays, dateOf, dayKey } from './days';
import { dayTotal, dayXp, lifetimeXp, type TempleDay, type TempleEntry, type TempleTotals } from './record';

/**
 * Numbers the Temple shows, worked out from the record (and remembered until
 * it changes, so screens can ask freely).
 */

export interface TempleNumbers {
  /** XP ever, per sub-attribute and per attribute. */
  subs: Record<SubKey, number>;
  attributes: Record<AttributeKey, number>;
  total: number;
  character: ReturnType<typeof characterLevelOf>;
}

let cache: { days: Record<string, TempleDay>; totals: TempleTotals; numbers: TempleNumbers } | null = null;

export function numbersOf(days: Record<string, TempleDay>, totals: TempleTotals): TempleNumbers {
  if (cache && cache.days === days && cache.totals === totals) return cache.numbers;
  const subs = lifetimeXp(totals, days);
  const attributes = attributeTotals(subs);
  const total = sumXp(attributes);
  const numbers = { subs, attributes, total, character: characterLevelOf(total) };
  cache = { days, totals, numbers };
  return numbers;
}

/** A day's XP after the limits, in all or for one attribute. */
export function xpOnDay(day: TempleDay | undefined, attribute?: AttributeKey): number {
  if (!attribute) return dayTotal(day);
  let n = 0;
  for (const [sub, xp] of Object.entries(dayXp(day))) if (isSubKey(sub) && attributeOfSub(sub) === attribute) n += xp ?? 0;
  return n;
}

export interface DayPoint {
  key: string;
  date: Date;
  xp: number;
}

/** The last `count` days up to `today`, oldest first. */
export function lastDays(days: Record<string, TempleDay>, count: number, today = dayKey(), attribute?: AttributeKey): DayPoint[] {
  return Array.from({ length: count }, (_, i) => {
    const key = addDays(today, i - count + 1);
    return { key, date: dateOf(key), xp: xpOnDay(days[key], attribute) };
  });
}

/** The last `count` weeks up to the one starting on `thisWeek` (the person's own week start), oldest first. */
export function lastWeeks(days: Record<string, TempleDay>, count: number, thisWeek: string, attribute?: AttributeKey): DayPoint[] {
  return Array.from({ length: count }, (_, i) => {
    const key = addDays(thisWeek, (i - count + 1) * 7);
    let xp = 0;
    for (let d = 0; d < 7; d++) xp += xpOnDay(days[addDays(key, d)], attribute);
    return { key, date: dateOf(key), xp };
  });
}

/** Days in a row with any XP, up to today (today not earned yet doesn't break it). */
export function xpStreak(days: Record<string, TempleDay>, today = dayKey()): number {
  let d = dayTotal(days[today]) > 0 ? today : addDays(today, -1);
  let n = 0;
  while (dayTotal(days[d]) > 0) {
    n += 1;
    d = addDays(d, -1);
  }
  return n;
}

export interface LatestEntry {
  key: string;
  day: string;
  entry: TempleEntry;
  /** Its XP in all (before the day's limits), and the attribute most of it went to. */
  xp: number;
  attribute: AttributeKey | null;
}

/** The newest entries that earned XP, newest first (optionally for one attribute). */
export function latestEntries(days: Record<string, TempleDay>, limit: number, attribute?: AttributeKey): LatestEntry[] {
  const out: LatestEntry[] = [];
  for (const day of Object.values(days)) {
    for (const [key, entry] of Object.entries(day.entries)) {
      const byAttr = attributeTotals(entry.xp);
      const xp = attribute ? byAttr[attribute] : sumXp(byAttr);
      if (!(xp > 0)) continue;
      const main = ATTRIBUTE_KEYS.reduce<AttributeKey | null>((best, k) => (byAttr[k] > (best ? byAttr[best] : 0) ? k : best), null);
      out.push({ key, day: day.day, entry, xp, attribute: attribute ?? main });
    }
  }
  return out.sort((a, b) => b.entry.at.localeCompare(a.entry.at)).slice(0, limit);
}
