import { addDays, dateOf, daysBetween } from '../temple/days';
import { BEST_DISTANCES, HR_ZONES, SPORTS, decodePolyline, encodePolyline, simplify, work, type Sport, type Track } from './track';
import type { ActivitySummary, TempleGear } from './activity';

/**
 * Runs, walks, hikes and rides over time: totals by week, month and year back to the
 * first activity, the training log, best times over time and the longest and highest, fitness, fatigue and form from
 * the effort scores, time in heart-rate zones by week, gear's distance by month and the day it reached its distance,
 * and the lines of the person's own heatmap. Pure: the computer's Activities, the phone's history
 * (src/lib/companion/training.ts) and agents (connector/training.ts) all read these.
 */

/** An activity as history reads it (a workout with `activity`). */
export interface Act {
  id: string;
  day: string;
  startedAt: string;
  title: string;
  a: ActivitySummary;
}

export const actsOf = (workouts: readonly { id: string; day: string; startedAt: string; title: string; activity?: ActivitySummary }[]): Act[] =>
  workouts.filter((w) => w.activity).map((w) => ({ id: w.id, day: w.day, startedAt: w.startedAt, title: w.title, a: w.activity! }));

/** The first day of the week holding `day`, for a week starting on `weekStart` (0 Sunday … 6 Saturday). */
export function weekStartOf(day: string, weekStart: number): string {
  const back = (dateOf(day).getDay() - weekStart + 7) % 7;
  return addDays(day, -back);
}

export type Period = 'week' | 'month' | 'year';

/** The first day of the week, month or year holding `day`. */
export const periodOf = (day: string, period: Period, weekStart: number): string => (period === 'week' ? weekStartOf(day, weekStart) : period === 'month' ? `${day.slice(0, 7)}-01` : `${day.slice(0, 4)}-01-01`);

/** The first day of the period after the one starting on `start`. */
export function nextPeriod(start: string, period: Period): string {
  if (period === 'week') return addDays(start, 7);
  const y = Number(start.slice(0, 4));
  const m = Number(start.slice(5, 7));
  if (period === 'year') return `${y + 1}-01-01`;
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
}

// ---- Totals -----------------------------------------------------------------------------------------------------------------

/** What a week, month or year came to. */
export interface PeriodTotal {
  /** Its first day and last day. */
  from: string;
  to: string;
  count: number;
  /** Days with at least one activity. */
  days: number;
  metres: number;
  movingS: number;
  elapsedS: number;
  ascentM: number;
  kcal: number;
  effort: number;
  /** Metres by sport. */
  bySport: Partial<Record<Sport, number>>;
}

const emptyTotal = (from: string, to: string): PeriodTotal => ({ from, to, count: 0, days: 0, metres: 0, movingS: 0, elapsedS: 0, ascentM: 0, kcal: 0, effort: 0, bySport: {} });

function addTo(t: PeriodTotal, x: Act) {
  t.count += 1;
  t.metres += x.a.distanceM;
  t.movingS += x.a.movingS;
  t.elapsedS += x.a.elapsedS;
  t.ascentM += x.a.ascentM ?? 0;
  t.kcal += x.a.kcal ?? 0;
  t.effort += x.a.effort ?? 0;
  t.bySport[x.a.sport] = (t.bySport[x.a.sport] ?? 0) + x.a.distanceM;
}

const rounded = (t: PeriodTotal): PeriodTotal => ({
  ...t,
  metres: Math.round(t.metres),
  movingS: Math.round(t.movingS),
  elapsedS: Math.round(t.elapsedS),
  ascentM: Math.round(t.ascentM),
  kcal: Math.round(t.kcal),
  effort: Math.round(t.effort),
  bySport: Object.fromEntries(Object.entries(t.bySport).map(([k, v]) => [k, Math.round(v ?? 0)])),
});

export interface TotalsOptions {
  weekStart: number;
  today: string;
  /** Only these sports (all when not given). */
  sports?: readonly Sport[];
  /** The earliest period shown (else the first activity's). */
  from?: string;
}

/**
 * Totals per week, month or year, oldest first, from the first activity's period (or `from`) to today's, with the
 * periods that had nothing in them too, so a chart's gaps are real.
 */
export function totalsBy(acts: readonly Act[], period: Period, options: TotalsOptions): PeriodTotal[] {
  const { weekStart, today, sports } = options;
  const list = acts.filter((x) => (!sports || sports.includes(x.a.sport)) && x.day <= today);
  const first = options.from ?? list.reduce<string | null>((min, x) => (min === null || x.day < min ? x.day : min), null);
  if (!first) return [];
  const out: PeriodTotal[] = [];
  const byStart = new Map<string, PeriodTotal>();
  const end = periodOf(today, period, weekStart);
  for (let start = periodOf(first, period, weekStart); start <= end; start = nextPeriod(start, period)) {
    const t = emptyTotal(start, addDays(nextPeriod(start, period), -1));
    out.push(t);
    byStart.set(start, t);
    if (out.length > 5000) break;
  }
  const daysSeen = new Map<string, Set<string>>();
  for (const x of list) {
    const start = periodOf(x.day, period, weekStart);
    const t = byStart.get(start);
    if (!t) continue;
    addTo(t, x);
    const seen = daysSeen.get(start) ?? new Set<string>();
    seen.add(x.day);
    daysSeen.set(start, seen);
  }
  for (const t of out) t.days = daysSeen.get(t.from)?.size ?? 0;
  return out.map(rounded);
}

/** Everything together (all time, or from a day on). */
export function totalOf(acts: readonly Act[], from = '0000-00-00', to = '9999-12-31', sports?: readonly Sport[]): PeriodTotal {
  const t = emptyTotal(from, to);
  const days = new Set<string>();
  for (const x of acts) {
    if (x.day < from || x.day > to || (sports && !sports.includes(x.a.sport))) continue;
    addTo(t, x);
    days.add(x.day);
  }
  t.days = days.size;
  return rounded(t);
}

/** What a chart of totals can show. */
export type Measure = 'distance' | 'time' | 'climb' | 'count' | 'effort' | 'kcal';
export const MEASURES: { value: Measure; label: string }[] = [
  { value: 'distance', label: 'Distance' },
  { value: 'time', label: 'Moving time' },
  { value: 'climb', label: 'Climbing' },
  { value: 'count', label: 'Activities' },
  { value: 'effort', label: 'Effort' },
  { value: 'kcal', label: 'Calories' },
];

/** A total's number for a measure (distance in metres, time in seconds, climbing in metres). */
export const measureOf = (t: PeriodTotal, m: Measure): number => (m === 'distance' ? t.metres : m === 'time' ? t.movingS : m === 'climb' ? t.ascentM : m === 'count' ? t.count : m === 'effort' ? t.effort : t.kcal);

// ---- The training log ---------------------------------------------------------------------------------------------------------

export interface LogActivity {
  id: string;
  title: string;
  sport: Sport;
  metres: number;
  movingS: number;
  effort?: number;
  startedAt: string;
}

export interface LogWeek {
  from: string;
  /** The week's seven days, in its order, each with its activities (earliest first). */
  days: { day: string; acts: LogActivity[] }[];
  total: PeriodTotal;
}

/** The training log: `weeks` weeks, newest first, ending with the week holding `until` (today's by default). */
export function trainingLog(acts: readonly Act[], options: { weekStart: number; today: string; weeks: number; until?: string; sports?: readonly Sport[] }): LogWeek[] {
  const { weekStart, weeks, sports } = options;
  const last = weekStartOf(options.until ?? options.today, weekStart);
  const byDay = new Map<string, Act[]>();
  for (const x of acts) {
    if (sports && !sports.includes(x.a.sport)) continue;
    byDay.set(x.day, [...(byDay.get(x.day) ?? []), x]);
  }
  const out: LogWeek[] = [];
  for (let k = 0; k < weeks; k++) {
    const from = addDays(last, -7 * k);
    const total = emptyTotal(from, addDays(from, 6));
    const days = Array.from({ length: 7 }, (_, i) => {
      const day = addDays(from, i);
      const list = [...(byDay.get(day) ?? [])].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
      for (const x of list) addTo(total, x);
      if (list.length) total.days += 1;
      return { day, acts: list.map((x) => ({ id: x.id, title: x.title, sport: x.a.sport, metres: Math.round(x.a.distanceM), movingS: Math.round(x.a.movingS), ...(x.a.effort !== undefined ? { effort: x.a.effort } : {}), startedAt: x.startedAt })) };
    });
    out.push({ from, days, total: rounded(total) });
  }
  return out;
}

// ---- Records ------------------------------------------------------------------------------------------------------------------

export interface BestTime {
  id: string;
  day: string;
  title: string;
  seconds: number;
}

/** A best distance's record: the best time ever, the next ones, this year's, and each time it was beaten. */
export interface BestRecord {
  key: string;
  label: string;
  metres: number;
  /** Runs that covered it. */
  runs: number;
  best: BestTime | null;
  /** The three best times (each run once). */
  top: BestTime[];
  thisYear: BestTime | null;
  /** Each time the best was beaten, oldest first (the first run over it, then every faster one). */
  progression: BestTime[];
}

/** Best times over each distance, from runs (a walk or a ride has no best times here). */
export function bestRecords(acts: readonly Act[], today: string): BestRecord[] {
  const runs = acts.filter((x) => x.a.sport === 'run' && x.a.bests).sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const year = today.slice(0, 4);
  return BEST_DISTANCES.map((d) => {
    const times: BestTime[] = [];
    for (const x of runs) {
      const s = x.a.bests?.[d.key];
      if (s !== undefined) times.push({ id: x.id, day: x.day, title: x.title, seconds: s });
    }
    const progression: BestTime[] = [];
    for (const t of times) if (!progression.length || t.seconds < progression[progression.length - 1].seconds) progression.push(t);
    const sorted = [...times].sort((a, b) => a.seconds - b.seconds);
    const mine = sorted.filter((t) => t.day.slice(0, 4) === year);
    return { key: d.key, label: d.label, metres: d.m, runs: times.length, best: sorted[0] ?? null, top: sorted.slice(0, 3), thisYear: mine[0] ?? null, progression };
  });
}

/** A sport's biggest: the longest by distance and by time, the most climbing, and (rides) the fastest over 10 km. */
export interface SportRecords {
  sport: Sport;
  count: number;
  metres: number;
  movingS: number;
  longest: { id: string; day: string; title: string; metres: number } | null;
  longestTime: { id: string; day: string; title: string; seconds: number } | null;
  mostClimb: { id: string; day: string; title: string; metres: number } | null;
  /** Rides only: the best average speed over a ride of 10 km or more (metres a second). */
  fastest: { id: string; day: string; title: string; speed: number } | null;
}

export function sportRecords(acts: readonly Act[]): SportRecords[] {
  return SPORTS.map((sport) => {
    const list = acts.filter((x) => x.a.sport === sport);
    if (!list.length) return null;
    const pick = <T,>(f: (x: Act) => number, make: (x: Act, v: number) => T, min = 0): T | null => {
      let best: Act | null = null;
      for (const x of list) if (f(x) > min && (!best || f(x) > f(best))) best = x;
      return best ? make(best, f(best)) : null;
    };
    const base = (x: Act) => ({ id: x.id, day: x.day, title: x.title });
    return {
      sport,
      count: list.length,
      metres: Math.round(list.reduce((m, x) => m + x.a.distanceM, 0)),
      movingS: Math.round(list.reduce((m, x) => m + x.a.movingS, 0)),
      longest: pick((x) => x.a.distanceM, (x, v) => ({ ...base(x), metres: Math.round(v) })),
      longestTime: pick((x) => x.a.movingS, (x, v) => ({ ...base(x), seconds: Math.round(v) })),
      mostClimb: pick((x) => x.a.ascentM ?? 0, (x, v) => ({ ...base(x), metres: Math.round(v) })),
      fastest: sport === 'ride' ? pick((x) => (x.a.distanceM >= 10_000 && x.a.movingS > 0 ? x.a.distanceM / x.a.movingS : 0), (x, v) => ({ ...base(x), speed: Math.round(v * 100) / 100 })) : null,
    };
  }).filter((r): r is SportRecords => r !== null);
}

// ---- Fitness, fatigue and form ------------------------------------------------------------------------------------------------

/** Banister's fitness-fatigue model: fitness follows the effort of about the last six weeks, fatigue the last week. */
export const FITNESS_DAYS = 42;
export const FATIGUE_DAYS = 7;

export interface FitnessDay {
  day: string;
  /** The day's effort scores added up. */
  load: number;
  /** At the end of the day. */
  fitness: number;
  fatigue: number;
  /** How fresh the person starts the day: fitness less fatigue as the day before ended. */
  form: number;
}

/**
 * Fitness, fatigue and form for each day from the first activity with an effort score to `today`: each an average
 * of the daily effort that fades away (fitness over 42 days, fatigue over 7), so a hard week shows as fatigue at once
 * and as fitness slowly. Form is fitness less fatigue. A model of the person's own effort scores, not a measure.
 */
export function fitnessSeries(acts: readonly Act[], today: string): FitnessDay[] {
  const load = new Map<string, number>();
  for (const x of acts) if (x.a.effort && x.day <= today) load.set(x.day, (load.get(x.day) ?? 0) + x.a.effort);
  if (!load.size) return [];
  const first = [...load.keys()].sort()[0];
  const kFit = 1 - Math.exp(-1 / FITNESS_DAYS);
  const kFat = 1 - Math.exp(-1 / FATIGUE_DAYS);
  const out: FitnessDay[] = [];
  let fitness = 0;
  let fatigue = 0;
  const span = daysBetween(first, today);
  for (let i = 0; i <= span; i++) {
    const day = addDays(first, i);
    const form = fitness - fatigue;
    const l = load.get(day) ?? 0;
    fitness += (l - fitness) * kFit;
    fatigue += (l - fatigue) * kFat;
    out.push({ day, load: Math.round(l), fitness: Math.round(fitness * 10) / 10, fatigue: Math.round(fatigue * 10) / 10, form: Math.round(form * 10) / 10 });
  }
  return out;
}

/** Form in words, a rough guide (on effort scores of about 100 for an hour at a steady, hard-ish effort). */
export function formWords(form: number): { label: string; words: string } {
  if (form > 25) return { label: 'Very fresh', words: 'Rested for a while: fitness starts to slip after a long rest.' };
  if (form > 5) return { label: 'Fresh', words: 'Rested: a good time for a race or a hard day.' };
  if (form >= -10) return { label: 'Steady', words: 'Training about as much as usual.' };
  if (form >= -30) return { label: 'Building', words: 'More than usual: this is how fitness grows. Rest days let it.' };
  return { label: 'A lot at once', words: 'Much more than usual in a short time. Easy days help now.' };
}

// ---- Heart-rate zones by week -------------------------------------------------------------------------------------------------

export interface ZoneWeek {
  from: string;
  /** Seconds in each zone (HR_ZONES). */
  seconds: number[];
  /** Moving seconds of activities with no heart rate. */
  noHeart: number;
}

/** Time in each heart-rate zone, week by week (`weeks` weeks, oldest first, ending this week). */
export function zonesByWeek(acts: readonly Act[], options: { weekStart: number; today: string; weeks: number }): ZoneWeek[] {
  const last = weekStartOf(options.today, options.weekStart);
  const out: ZoneWeek[] = Array.from({ length: options.weeks }, (_, k) => ({ from: addDays(last, -7 * (options.weeks - 1 - k)), seconds: HR_ZONES.map(() => 0), noHeart: 0 }));
  const byWeek = new Map(out.map((w) => [w.from, w]));
  for (const x of acts) {
    const w = byWeek.get(weekStartOf(x.day, options.weekStart));
    if (!w) continue;
    if (x.a.zones) x.a.zones.forEach((s, i) => (w.seconds[i] += s));
    else w.noHeart += Math.round(x.a.movingS);
  }
  return out;
}

// ---- Gear over time ----------------------------------------------------------------------------------------------------------

export interface GearHistory {
  id: string;
  /** Metres each month, the last `months` months, oldest first (`month` as YYYY-MM). */
  months: { month: string; metres: number }[];
  /** All of it, with what it had before LiferOS. */
  total: number;
  /** The day it reached the distance to replace it at (none: not yet, or no distance set). */
  wornOn: string | null;
}

/** Each piece of gear's distance by month, and the day it reached its distance to replace it at. */
export function gearHistory(gear: readonly TempleGear[], acts: readonly Act[], today: string, months = 12): GearHistory[] {
  const monthKeys: string[] = [];
  let y = Number(today.slice(0, 4));
  let m = Number(today.slice(5, 7));
  for (let i = 0; i < months; i++) {
    monthKeys.unshift(`${y}-${String(m).padStart(2, '0')}`);
    m -= 1;
    if (m === 0) {
      m = 12;
      y -= 1;
    }
  }
  const sorted = [...acts].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  return gear.map((g) => {
    const byMonth = new Map(monthKeys.map((k) => [k, 0]));
    let total = g.startM ?? 0;
    let wornOn: string | null = g.replaceAtM && total >= g.replaceAtM ? g.createdAt.slice(0, 10) : null;
    for (const x of sorted) {
      if (x.a.gearId !== g.id) continue;
      total += x.a.distanceM;
      const k = x.day.slice(0, 7);
      if (byMonth.has(k)) byMonth.set(k, byMonth.get(k)! + x.a.distanceM);
      if (!wornOn && g.replaceAtM && total >= g.replaceAtM) wornOn = x.day;
    }
    return { id: g.id, months: monthKeys.map((month) => ({ month, metres: Math.round(byMonth.get(month) ?? 0) })), total: Math.round(total), wornOn };
  });
}

// ---- The heatmap -----------------------------------------------------------------------------------------------------------

/** A route's line for the heatmap: about a point every 20 m where it bends (5 decimals, a metre or so), as a polyline. */
export function heatLine(track: Track, sport: Sport): string | null {
  const w = work(track, sport);
  if (!w || !w.outdoors) return null;
  const route = w.points.filter((p) => p.lat !== undefined && p.lng !== undefined).map((p) => [p.lat!, p.lng!] as [number, number]);
  if (route.length < 2) return null;
  const total = w.dist[w.dist.length - 1];
  const kept = simplify(route, Math.min(2500, Math.max(20, Math.ceil(total / 20))));
  return encodePolyline(kept.map(([la, lo]) => [Math.round(la * 1e5) / 1e5, Math.round(lo * 1e5) / 1e5] as [number, number]));
}

/** A heatmap line's points as [longitude, latitude] (GeoJSON's order). */
export const heatCoords = (line: string): [number, number][] => decodePolyline(line).map(([la, lo]) => [lo, la]);
