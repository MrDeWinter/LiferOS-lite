import { addDays, dateOf, dayKey } from '../temple/days';
import type { TempleDay, TempleEntry } from '../temple/record';
import { CRITICAL, hitOf, isCritical, type Power } from './powers';
import { LIFE_RULES, LIFE_WINDOW_DAYS, anyLifeRule, lifeMisses, type LifeRuleId, type LifeWorld, type Miss, type StrikeRules } from './strikeRules';
import type { Struck } from './feed';

/**
 * What the Boss Raid and the Foot Race read from the Temple's record the same way: hits
 * from entries the game hadn't seen (an entry that grew hits for what it grew by), life rules' misses that haven't
 * struck yet, misses the record took back, and good days with nothing missed. Pure, from timestamps.
 */

const HOUR = 3_600_000;
/** Days of the record a game reads hits from. */
export const HIT_DAYS = 8;

export interface Hit {
  at: number;
  amount: number;
  critical: boolean;
  label: string;
  /** Where it came from, for the traits (raid.ts): the day, the entry's key, the entry, and the XP it hits for. */
  day?: string;
  key?: string;
  entry?: TempleEntry;
  xp?: number;
}

/** What's in the record already when a game starts: it never hits. */
export function seenAtStart(days: Record<string, TempleDay>, power: Power, now: number): Record<string, Record<string, number>> {
  const first = addDays(dayKey(new Date(now)), -HIT_DAYS);
  const seen: Record<string, Record<string, number>> = {};
  for (const day of Object.values(days)) {
    if (day.day < first) continue;
    for (const [key, entry] of Object.entries(day.entries)) {
      const v = hitOf(key, entry, power);
      if (v > 0) (seen[day.day] ??= {})[key] = v;
    }
  }
  return seen;
}

/**
 * New hits since the record was last read (`seen` is updated), each at its entry's time within [from, to]. An entry
 * made after `to` (a game's end), or before `notBefore` (a game together that started after the person joined), is
 * marked seen and doesn't hit.
 */
export function freshHits(seen: Record<string, Record<string, number>>, days: Record<string, TempleDay>, power: Power, from: number, to: number, now: number, notBefore = -Infinity): Hit[] {
  const first = addDays(dayKey(new Date(now)), -HIT_DAYS);
  const out: Hit[] = [];
  for (const day of Object.values(days)) {
    if (day.day < first) continue;
    for (const [key, entry] of Object.entries(day.entries)) {
      const v = hitOf(key, entry, power);
      const was = seen[day.day]?.[key] ?? 0;
      if (v <= was) continue;
      (seen[day.day] ??= {})[key] = v;
      const parsed = Date.parse(entry.at);
      const real = Number.isFinite(parsed) ? parsed : now;
      if (real > to + 60_000 || real < notBefore) continue;
      const at = Math.min(to, Math.max(from, real));
      const critical = isCritical(entry, power);
      out.push({ at, amount: Math.round((v - was) * (critical ? CRITICAL : 1)), critical, label: entry.label || 'Something you did', day: day.day, key, entry, xp: v - was });
    }
  }
  for (const day of Object.keys(seen)) if (day < first) delete seen[day];
  return out.sort((a, b) => a.at - b.at);
}

/** Misses already there when the game starts (a slip marked earlier today): kept as struck for nothing. */
export function struckAtStart(rules: StrikeRules, world: LifeWorld, ruleSince: Partial<Record<LifeRuleId, number>>, now: number): Record<string, Struck> {
  const struck: Record<string, Struck> = {};
  for (const m of lifeMisses(rules, world, Object.fromEntries(Object.keys(ruleSince).map((k) => [k, 0])), now)) struck[m.key] = { at: m.at, dmg: 0, day: m.day, rule: m.rule };
  return struck;
}

export interface Misses {
  /** Misses that haven't struck yet (each marked struck, with dmg 0 until the game sets it). */
  fresh: Miss[];
  /** Struck misses the record no longer shows (a habit ticked for yesterday, steps the phone sent late). */
  back: [string, Struck][];
  /** Days with life rules on and nothing missed, judged at noon the next day (each marked struck). */
  good: { day: string; at: number }[];
}

/** What the life rules did since the game was last looked at (marks what it hands out, so each counts once). */
export function readMisses(rules: StrikeRules, world: LifeWorld, ruleSince: Partial<Record<LifeRuleId, number>>, struck: Record<string, Struck>, now: number): Misses {
  const today = dayKey(new Date(now));
  const all = lifeMisses(rules, world, ruleSince, now);
  const missing = new Set(all.map((m) => m.key));
  const fresh: Miss[] = [];
  for (const m of all) {
    if (struck[m.key]) continue;
    struck[m.key] = { at: m.at, dmg: 0, day: m.day, rule: m.rule };
    fresh.push(m);
  }
  const back: [string, Struck][] = [];
  for (const [key, s] of Object.entries(struck)) {
    if (s.undone || s.rule === 'onpoint' || s.dmg <= 0 || missing.has(key)) continue;
    const since = ruleSince[s.rule];
    if (!rules.life[s.rule]?.on || since === undefined || s.at < since || s.day < addDays(today, -LIFE_WINDOW_DAYS)) continue;
    back.push([key, s]);
  }
  const good: Misses['good'] = [];
  if (anyLifeRule(rules)) {
    const firstSince = Math.min(...LIFE_RULES.map(({ id }) => ruleSince[id] ?? Infinity));
    for (let d = addDays(today, -LIFE_WINDOW_DAYS); d < today; d = addDays(d, 1)) {
      const key = `onpoint:${d}`;
      if (struck[key] || dateOf(d).getTime() < firstSince) continue;
      const noon = dateOf(addDays(d, 1)).getTime() + 12 * HOUR;
      if (noon > now) continue;
      const missed = Object.values(struck).some((s) => s.day === d && s.rule !== 'onpoint' && s.dmg > 0 && !s.undone) || all.some((m) => m.day === d);
      if (missed) continue;
      struck[key] = { at: noon, dmg: 0, day: d, rule: 'onpoint' };
      good.push({ day: d, at: noon });
    }
  }
  return { fresh, back, good };
}

/** Settled misses leave the game's memory. */
export function forgetSettled(struck: Record<string, Struck>, now: number) {
  const keepFrom = dateOf(addDays(dayKey(new Date(now)), -LIFE_WINDOW_DAYS - 2)).getTime();
  for (const [key, s] of Object.entries(struck)) if (s.at < keepFrom) delete struck[key];
}

/** "yesterday" or "that day", for a good day seen at `now`. */
export const goodDayWord = (day: string, now: number) => (day === addDays(dayKey(new Date(now)), -1) ? 'yesterday' : 'that day');

/** "3 days 4 h", "5 h 20 min", "12 min". */
export function leftText(ms: number): string {
  if (ms <= 0) return 'no time';
  const min = Math.round(ms / 60_000);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h${min % 60 ? ` ${min % 60} min` : ''}`;
  const d = Math.floor(h / 24);
  return `${d} ${d === 1 ? 'day' : 'days'}${h % 24 ? ` ${h % 24} h` : ''}`;
}
