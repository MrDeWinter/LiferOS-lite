import { addDays, dateOf, dayKey } from './days';
import { hoursAndMinutes, median, valuesBefore, type HealthDay } from './health';

/**
 * Energy: how ready the person is to take on the day, 0 to 100, in the spirit of Garmin's Body Battery (the person
 * asked for it on 2026-10-19). It's worked out from what the phone brings, each part compared with the person's own
 * normal, and every number comes with why in plain words. It's an estimate, not a measure: LiferOS has no stress
 * readings, so it charges from the night and drains with time awake and activity.
 *
 * In the morning (when they woke): last night's sleep weighs most (45%), then heart-rate variability against their
 * normal (25%), resting heart rate against their normal (15%), and how hard yesterday was against their normal (15%).
 * A part without data is left out and the rest weigh more; with neither sleep nor heart data there's no Energy.
 * Through the day it drains a little for every hour awake and more with activity (active calories hour by hour, or
 * the day's total where the hours didn't come along). A workout recorded in LiferOS (`trained`: its estimated calories,
 * from its exercises' METs, body.ts) drains too, in the hours it ran, where no watch measured calories in that hour.
 */

/** A recorded workout's estimated active calories and when it ran (body.ts trainedDrains). */
export interface TrainedDrain {
  start: string;
  end: string;
  kcal: number;
}

/** Of the recorded workouts' calories, the share between two minutes of `day`. */
function trainedBetween(trained: readonly TrainedDrain[], day: string, fromMin: number, toMin: number): number {
  const base = dateOf(day).getTime();
  const a = base + fromMin * 60_000;
  const b = base + toMin * 60_000;
  return trained.reduce((n, t) => {
    const s = Date.parse(t.start);
    const e = Date.parse(t.end);
    if (!(e > s)) return n;
    const overlap = Math.min(b, e) - Math.max(a, s);
    return overlap > 0 ? n + (t.kcal * overlap) / (e - s) : n;
  }, 0);
}

export interface EnergyReason {
  text: string;
  effect: 'up' | 'down' | 'even';
}

export interface EnergyPoint {
  /** Minutes after midnight. */
  minute: number;
  value: number;
}

export interface Energy {
  /** When the person woke (null: not enough to go on). */
  morning: number | null;
  /** Now (today), or at the end of the day (an earlier day). */
  now: number | null;
  label: string;
  reasons: EnergyReason[];
  /** From waking to now, hour by hour (today and days with the hours). */
  curve: EnergyPoint[];
  /** What would make it better informed, in the person's words. */
  missing: string[];
  /** Woke at (minutes after midnight). */
  wokeAt: number | null;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** The night's sleep against the 8 hours most people do best on (7 h scores about 80, 6 h about 63). */
function sleepPart(day: HealthDay, days: Record<string, HealthDay>, reasons: EnergyReason[]): number | null {
  const s = day.sleep;
  if (!s) return null;
  let score = 100 * Math.min(1, s.asleepMin / 480) ** 1.6;
  const slept = hoursAndMinutes(s.asleepMin);
  if (s.asleepMin >= 450) reasons.push({ text: `You slept ${slept}: plenty.`, effect: 'up' });
  else if (s.asleepMin >= 390) reasons.push({ text: `You slept ${slept}, a little under the 8 hours most people do best on.`, effect: 'even' });
  else reasons.push({ text: `Only ${slept} of sleep.`, effect: 'down' });
  if (s.asleepMin > 600) score -= 5;
  if (s.deepMin !== undefined && s.remMin !== undefined && s.asleepMin > 0) {
    const share = (s.deepMin + s.remMin) / s.asleepMin;
    if (share >= 0.35) {
      score += 5;
      reasons.push({ text: 'Plenty of deep and dream sleep.', effect: 'up' });
    } else if (share < 0.2) {
      score -= 5;
      reasons.push({ text: 'Little deep or dream sleep, so it rested you less.', effect: 'down' });
    }
  }
  // Short nights before this one leave a debt.
  const before = valuesBefore(days, day.day, (d) => d.sleep?.asleepMin, 2);
  if (before.length === 2 && (before[0]! + before[1]!) / 2 < 390) {
    score -= 5;
    reasons.push({ text: 'The two nights before were short too.', effect: 'down' });
  }
  return clamp(score, 0, 100);
}

function normalOf(days: Record<string, HealthDay>, day: string, read: (d: HealthDay) => number | undefined): number | null {
  const values = valuesBefore(days, day, read);
  return values.length >= 4 ? median(values) : null;
}

function hrvPart(day: HealthDay, days: Record<string, HealthDay>, reasons: EnergyReason[], missing: string[]): number | null {
  if (day.hrv === undefined) return null;
  const normal = normalOf(days, day.day, (d) => d.hrv);
  if (!normal) {
    missing.push('A few more days of heart data and Energy compares it with your normal.');
    return null;
  }
  const ratio = day.hrv / normal;
  const pct = Math.round((ratio - 1) * 100);
  if (pct >= 5) reasons.push({ text: `Your heart-rate variability is ${pct}% above your normal: well rested.`, effect: 'up' });
  else if (pct <= -5) reasons.push({ text: `Your heart-rate variability is ${-pct}% below your normal, a sign your body is still recovering.`, effect: 'down' });
  else reasons.push({ text: 'Your heart-rate variability is about your normal.', effect: 'even' });
  return clamp(70 + 120 * Math.log(ratio), 0, 100);
}

function restingPart(day: HealthDay, days: Record<string, HealthDay>, reasons: EnergyReason[]): number | null {
  if (day.restingHr === undefined) return null;
  const normal = normalOf(days, day.day, (d) => d.restingHr);
  if (!normal) return null;
  const diff = Math.round(day.restingHr - normal);
  if (diff >= 3) reasons.push({ text: `Your resting heart rate is ${diff} beats above your normal (stress, a late meal or a cold coming on can do that).`, effect: 'down' });
  else if (diff <= -3) reasons.push({ text: `Your resting heart rate is ${-diff} beats below your normal.`, effect: 'up' });
  return clamp(70 - 6 * (day.restingHr - normal), 0, 100);
}

/** Yesterday against the person's normal day: a much harder one leaves less for today. */
function loadPart(day: HealthDay, days: Record<string, HealthDay>, reasons: EnergyReason[]): number | null {
  const yesterday = days[addDays(day.day, -1)];
  if (!yesterday) return null;
  const read = yesterday.activeKcal !== undefined ? (d: HealthDay) => d.activeKcal : (d: HealthDay) => d.exerciseMin;
  const value = read(yesterday);
  if (value === undefined) return null;
  const normal = normalOf(days, yesterday.day, read);
  if (!normal) return null;
  const ratio = value / normal;
  if (ratio > 1.3) {
    reasons.push({
      text: yesterday.activeKcal !== undefined ? `Yesterday was a hard day (${Math.round(value).toLocaleString()} active calories; you usually burn ${Math.round(normal).toLocaleString()}).` : `Yesterday you worked out more than usual (${hoursAndMinutes(value)}).`,
      effect: 'down',
    });
    return clamp(85 - 50 * (ratio - 1.3), 30, 85);
  }
  return 85;
}

export function energyLabel(value: number): string {
  if (value >= 75) return 'Ready for a big day';
  if (value >= 55) return 'Good to go';
  if (value >= 35) return 'Take it steady';
  return 'Take it easy';
}

/** Points drained per hour awake, and per active calorie. */
const AWAKE_PER_HOUR = 2.2;
const KCAL_PER_POINT = 45;
const STEPS_PER_POINT = 1000;
const LOWEST = 5;

/** Minutes after midnight on this computer's clock. */
const minuteOf = (date: Date) => date.getHours() * 60 + date.getMinutes();

/** Energy for `day` (YYYY-MM-DD): in the morning, and drained through the day up to `now` (or the day's end). */
export function energyOf(days: Record<string, HealthDay>, day: string, now = new Date(), trained: readonly TrainedDrain[] = []): Energy {
  const d = days[day];
  const reasons: EnergyReason[] = [];
  const missing: string[] = [];
  const empty = (why: string[]): Energy => ({ morning: null, now: null, label: '', reasons: [], curve: [], missing: why, wokeAt: null });
  if (!d) return empty(['Nothing from your phone for this day yet.']);
  const parts: [number | null, number][] = [
    [sleepPart(d, days, reasons), 0.45],
    [hrvPart(d, days, reasons, missing), 0.25],
    [restingPart(d, days, reasons), 0.15],
    [loadPart(d, days, reasons), 0.15],
  ];
  if (!d.sleep) missing.unshift('Wear your watch or ring to bed and Energy starts from how you slept.');
  if (d.hrv === undefined && d.restingHr === undefined) missing.push('A watch that measures resting heart rate and heart-rate variability makes Energy more accurate.');
  const known = parts.filter((p): p is [number, number] => p[0] !== null);
  // Sleep, or heart data, or nothing to go on.
  if (parts[0][0] === null && parts[1][0] === null && parts[2][0] === null) return empty(missing);
  const weight = known.reduce((n, [, w]) => n + w, 0);
  const morning = Math.round(known.reduce((n, [v, w]) => n + v * w, 0) / weight);

  // Through the day, from waking.
  const isToday = day === dayKey(now);
  const end = isToday ? minuteOf(now) : 24 * 60 - 1;
  const woke = d.sleep && dayKey(new Date(d.sleep.end)) === day ? minuteOf(new Date(d.sleep.end)) : 7 * 60;
  const curve: EnergyPoint[] = [{ minute: woke, value: morning }];
  let value = morning;
  if (end > woke) {
    if (d.hourly) {
      for (let hour = Math.floor(woke / 60); hour * 60 < end; hour++) {
        const from = Math.max(woke, hour * 60);
        const to = Math.min(end, hour * 60 + 60);
        const share = (to - from) / 60;
        const active = d.hourly.activeKcal[hour] ?? 0;
        const lifted = active > 0 ? 0 : trainedBetween(trained, day, from, to) / KCAL_PER_POINT;
        const drain = AWAKE_PER_HOUR * share + (active > 0 ? active / KCAL_PER_POINT : (d.hourly.steps[hour] ?? 0) / STEPS_PER_POINT) * (share > 0 ? 1 : 0) + lifted;
        value = Math.max(LOWEST, value - drain);
        curve.push({ minute: to, value: Math.round(value) });
      }
    } else {
      const awakeHours = (end - woke) / 60;
      const activity = d.activeKcal !== undefined ? d.activeKcal / KCAL_PER_POINT : (d.steps ?? 0) / STEPS_PER_POINT + trainedBetween(trained, day, woke, end) / KCAL_PER_POINT;
      value = Math.max(LOWEST, morning - AWAKE_PER_HOUR * awakeHours - activity);
      curve.push({ minute: end, value: Math.round(value) });
    }
  }
  const nowValue = Math.round(value);
  return { morning, now: nowValue, label: energyLabel(isToday ? nowValue : morning), reasons, curve, missing, wokeAt: woke };
}

/** Energy in the morning, day by day (for charts). */
export function morningEnergies(days: Record<string, HealthDay>, from: string, count: number, now = new Date()): { day: string; value: number | null }[] {
  return Array.from({ length: count }, (_, i) => {
    const day = addDays(from, i);
    return { day, value: dateOf(day) > now ? null : energyOf(days, day, now).morning };
  });
}
