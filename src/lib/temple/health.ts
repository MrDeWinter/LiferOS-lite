import { addDays, dateOf, dayKey, daysBetween, isDayKey } from './days';
import type { TempleEntry } from './record';
import { effortMinutes, workoutEffort, type BodyFacts, type Sex } from './bodyStats';

/**
 * Health data in the Temple: what the person's phone reads from Health Connect (LiferCompanion), a day at a time,
 * and the fixed rules that turn it into Vitality XP. The person chose the rules (2026-10-19):
 *
 * - Conditioning: 1 XP per 250 steps past 2,000; beating their own 30-day average adds 10, and 1 more for every 5%
 *   above it (20 at most); every workout of 10 minutes or more 2 XP a minute; a week with more workout time than the
 *   week before 15 more.
 * - Recovery: 7 to 9 hours asleep 40 XP, within an hour of that 20; going to bed within 45 minutes of their usual
 *   time 10.
 * - Fuel: 2 XP for every 250 ml of water, 20 at most.
 * - Entries typed in by hand count like measured ones. The Temple's daily limit per part still applies.
 *
 * XP is given for the last HEALTH_XP_DAYS days only: the phone's first sync brings a month (for the person's normal
 * and the charts), and a month of steps at once would have jumped several levels for things done before LiferOS
 * knew of them. Only daily totals go online (healthTotals); the hour-by-hour and each workout's times stay on the
 * devices.
 */

export interface HealthWorkout {
  /** Health Connect's own id for it, so it's counted once. */
  id: string;
  /** What kind ("running"), and its words ("Run"). */
  type: string;
  label: string;
  start: string;
  end: string;
  minutes: number;
  kcal?: number;
  /** Typed in by hand (counts the same; shown as such). */
  manual?: boolean;
  /** Steps taken during it (Health Connect's own count for its time), which it counts instead of the day's steps. */
  steps?: number;
  /** Minutes at each heart rate in it (5-bpm steps: "120" is 120 to 124), for effort by heart rate. Not online. */
  hr?: Record<string, number>;
}

export interface HealthSleep {
  /** When the night began and ended (ISO). */
  start: string;
  end: string;
  /** Minutes asleep (the stages that are sleep, or the whole night when the device doesn't tell them apart). */
  asleepMin: number;
  inBedMin: number;
  /** Minutes in each stage, when the device records them. */
  deepMin?: number;
  lightMin?: number;
  remMin?: number;
  awakeMin?: number;
}

/** One day of health data: the day it's about (the person's own calendar), as the phone read it. */
export interface HealthDay {
  day: string;
  steps?: number;
  distanceM?: number;
  floors?: number;
  activeKcal?: number;
  totalKcal?: number;
  /** Minutes in workouts (all of them, short ones too). */
  exerciseMin?: number;
  workouts?: HealthWorkout[];
  /** The night that ended this morning. */
  sleep?: HealthSleep;
  restingHr?: number;
  /** Heart-rate variability (RMSSD, milliseconds), overnight when the device measured it then. */
  hrv?: number;
  avgHr?: number;
  minHr?: number;
  maxHr?: number;
  weightKg?: number;
  heightCm?: number;
  bodyFatPct?: number;
  waterMl?: number;
  kcalEaten?: number;
  proteinG?: number;
  spo2?: number;
  respiratoryRate?: number;
  vo2max?: number;
  /** Steps and active calories hour by hour (24 each, from midnight): for Energy through the day. Not online. */
  hourly?: { steps: number[]; activeKcal: number[] };
  /** When the phone read it (ISO). */
  readAt: string;
}

/** What's read from Health Connect, in the person's words (Settings and the Body tab say which came in). */
export const HEALTH_KINDS: { key: string; label: string }[] = [
  { key: 'steps', label: 'Steps' },
  { key: 'distance', label: 'Distance' },
  { key: 'floors', label: 'Floors climbed' },
  { key: 'activeKcal', label: 'Active calories' },
  { key: 'totalKcal', label: 'Calories burned' },
  { key: 'exercise', label: 'Workouts' },
  { key: 'sleep', label: 'Sleep' },
  { key: 'restingHr', label: 'Resting heart rate' },
  { key: 'heartRate', label: 'Heart rate' },
  { key: 'hrv', label: 'Heart-rate variability' },
  { key: 'weight', label: 'Weight' },
  { key: 'height', label: 'Height' },
  { key: 'bodyFat', label: 'Body fat' },
  { key: 'water', label: 'Water' },
  { key: 'nutrition', label: 'Food' },
  { key: 'spo2', label: 'Blood oxygen' },
  { key: 'respiratoryRate', label: 'Breathing rate' },
  { key: 'vo2max', label: 'VO2 max' },
];

// ---- Reading what the phone sent ------------------------------------------------------------------------------------

const num = (value: unknown, min: number, max: number, digits = 0): number | undefined => {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  if (!Number.isFinite(n) || n < min || n > max) return undefined;
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};
const iso = (value: unknown): string | undefined => (typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : undefined);
const words = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : '');

function cleanWorkout(value: unknown): HealthWorkout | null {
  const w = value as Partial<HealthWorkout> | null;
  if (!w || typeof w !== 'object') return null;
  const start = iso(w.start);
  const end = iso(w.end);
  const minutes = num(w.minutes, 0, 1440);
  if (!start || !end || minutes === undefined || typeof w.id !== 'string' || !w.id) return null;
  return {
    id: w.id.slice(0, 80),
    type: words(w.type, 40) || 'workout',
    label: words(w.label, 60) || 'Workout',
    start,
    end,
    minutes,
    ...(num(w.kcal, 0, 10000) !== undefined ? { kcal: num(w.kcal, 0, 10000) } : {}),
    ...(w.manual === true ? { manual: true } : {}),
    ...(num(w.steps, 1, 200000) !== undefined ? { steps: num(w.steps, 1, 200000) } : {}),
    ...(heartRates(w.hr) ? { hr: heartRates(w.hr)! } : {}),
  };
}

/** A workout's minutes at each heart rate, as sent (30 to 230 bpm, 60 steps at most). */
function heartRates(value: unknown): Record<string, number> | null {
  if (!value || typeof value !== 'object') return null;
  const out: Record<string, number> = {};
  for (const [bpm, minutes] of Object.entries(value as Record<string, unknown>).slice(0, 60)) {
    const b = Number(bpm);
    const m = num(minutes, 0, 1440, 1);
    if (Number.isInteger(b) && b >= 30 && b <= 230 && m) out[String(b)] = m;
  }
  return Object.keys(out).length ? out : null;
}

function cleanSleep(value: unknown): HealthSleep | undefined {
  const s = value as Partial<HealthSleep> | null;
  if (!s || typeof s !== 'object') return undefined;
  const start = iso(s.start);
  const end = iso(s.end);
  const asleepMin = num(s.asleepMin, 0, 1440);
  if (!start || !end || asleepMin === undefined) return undefined;
  const stage = (v: unknown) => num(v, 0, 1440);
  const out: HealthSleep = { start, end, asleepMin, inBedMin: num(s.inBedMin, 0, 1440) ?? asleepMin };
  for (const k of ['deepMin', 'lightMin', 'remMin', 'awakeMin'] as const) {
    const v = stage(s[k]);
    if (v !== undefined) out[k] = v;
  }
  return out;
}

const hours = (value: unknown): number[] | null => {
  if (!Array.isArray(value) || value.length !== 24) return null;
  const out = value.map((v) => num(v, 0, 100000) ?? 0);
  return out;
};

/** A day as the phone sent it, with anything impossible left out (null: not a day at all). */
export function cleanHealthDay(value: unknown): HealthDay | null {
  const d = value as Partial<HealthDay> & Record<string, unknown>;
  if (!d || typeof d !== 'object' || !isDayKey(d.day)) return null;
  const out: HealthDay = { day: d.day, readAt: iso(d.readAt) ?? new Date().toISOString() };
  const put = <K extends keyof HealthDay>(key: K, v: HealthDay[K] | undefined) => {
    if (v !== undefined) out[key] = v;
  };
  put('steps', num(d.steps, 0, 200000));
  put('distanceM', num(d.distanceM, 0, 500000));
  put('floors', num(d.floors, 0, 2000));
  put('activeKcal', num(d.activeKcal, 0, 20000));
  put('totalKcal', num(d.totalKcal, 0, 30000));
  put('exerciseMin', num(d.exerciseMin, 0, 1440));
  put('restingHr', num(d.restingHr, 20, 200));
  put('hrv', num(d.hrv, 1, 400, 1));
  put('avgHr', num(d.avgHr, 20, 250));
  put('minHr', num(d.minHr, 20, 250));
  put('maxHr', num(d.maxHr, 20, 250));
  put('weightKg', num(d.weightKg, 20, 400, 1));
  put('heightCm', num(d.heightCm, 80, 260, 1));
  put('bodyFatPct', num(d.bodyFatPct, 1, 80, 1));
  put('waterMl', num(d.waterMl, 0, 15000));
  put('kcalEaten', num(d.kcalEaten, 0, 20000));
  put('proteinG', num(d.proteinG, 0, 1000));
  put('spo2', num(d.spo2, 50, 100, 1));
  put('respiratoryRate', num(d.respiratoryRate, 3, 60, 1));
  put('vo2max', num(d.vo2max, 10, 100, 1));
  put('sleep', cleanSleep(d.sleep));
  if (Array.isArray(d.workouts)) {
    const list = d.workouts.map(cleanWorkout).filter((w): w is HealthWorkout => w !== null).slice(0, 30);
    if (list.length) out.workouts = list;
  }
  const h = d.hourly as { steps?: unknown; activeKcal?: unknown } | undefined;
  if (h && typeof h === 'object') {
    const steps = hours(h.steps);
    const activeKcal = hours(h.activeKcal);
    if (steps || activeKcal) out.hourly = { steps: steps ?? new Array(24).fill(0), activeKcal: activeKcal ?? new Array(24).fill(0) };
  }
  return out;
}

/** What of a day goes online: its totals, without the hour by hour or each workout's times. */
export function healthTotals(day: HealthDay): Omit<HealthDay, 'hourly' | 'workouts' | 'sleep'> & { sleep?: Omit<HealthSleep, 'start' | 'end'> & { bedtime: number; wake: number }; workoutCount?: number; workoutMin?: number } {
  const { hourly: _hourly, workouts, sleep, ...rest } = day;
  const counted = (workouts ?? []).filter((w) => w.minutes >= WORKOUT_MIN_MINUTES);
  return {
    ...rest,
    ...(sleep ? { sleep: { asleepMin: sleep.asleepMin, inBedMin: sleep.inBedMin, deepMin: sleep.deepMin, lightMin: sleep.lightMin, remMin: sleep.remMin, awakeMin: sleep.awakeMin, bedtime: clockMinutes(sleep.start), wake: clockMinutes(sleep.end) } } : {}),
    ...(workouts?.length ? { workoutCount: counted.length, workoutMin: counted.reduce((n, w) => n + w.minutes, 0) } : {}),
  };
}

/** Minutes after midnight, on this computer's clock. */
export function clockMinutes(isoTime: string): number {
  const d = new Date(isoTime);
  return d.getHours() * 60 + d.getMinutes();
}

// ---- The person's normal ------------------------------------------------------------------------------------------

/** Days before `day` (within `span`) that have a value, newest first. */
export function valuesBefore(days: Record<string, HealthDay>, day: string, read: (d: HealthDay) => number | undefined, span = 30): number[] {
  const out: number[] = [];
  for (let i = 1; i <= span; i++) {
    const d = days[addDays(day, -i)];
    const v = d ? read(d) : undefined;
    if (v !== undefined && Number.isFinite(v)) out.push(v);
  }
  return out;
}

export const median = (values: number[]): number | null => {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};

export const mean = (values: number[]): number | null => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

/** Steps on a day the phone was carried (a day left at home shouldn't lower the person's normal). */
const STEPS_CARRIED = 500;
/** Days of data it takes before LiferOS compares with the person's normal. */
export const NORMAL_LEAST_DAYS = 7;

/** The person's 30-day average of steps before `day` (null with fewer than a week of days). */
export function stepsNormal(days: Record<string, HealthDay>, day: string): number | null {
  const values = valuesBefore(days, day, (d) => (d.steps !== undefined && d.steps >= STEPS_CARRIED ? d.steps : undefined));
  return values.length >= NORMAL_LEAST_DAYS ? Math.round(mean(values)!) : null;
}

/** Bedtime as minutes after noon, so 23:30 and 00:30 sit an hour apart. */
export const bedtimeMinutes = (isoTime: string) => (clockMinutes(isoTime) + 12 * 60) % (24 * 60);

/** The person's usual bedtime (minutes after noon): the middle of the last 14 nights, with 5 at least. */
export function usualBedtime(days: Record<string, HealthDay>, day: string): number | null {
  const values = valuesBefore(days, day, (d) => (d.sleep ? bedtimeMinutes(d.sleep.start) : undefined), 14);
  return values.length >= 5 ? median(values) : null;
}

// ---- XP --------------------------------------------------------------------------------------------------------------

export const STEPS_FLOOR = 2000;
export const STEPS_PER_XP = 250;
export const NORMAL_BEAT_XP = 10;
export const NORMAL_STEP_PCT = 5;
export const NORMAL_EXTRA_MAX = 20;
export const WORKOUT_MIN_MINUTES = 10;
export const WORKOUT_XP_PER_MINUTE = 2;
export const WEEK_BONUS_XP = 15;
/** A week has to have this much workout time to beat the one before (so a week off followed by one walk doesn't). */
export const WEEK_LEAST_MINUTES = 30;
export const SLEEP_XP = 40;
export const SLEEP_NEAR_XP = 20;
export const BEDTIME_XP = 10;
export const BEDTIME_WINDOW_MIN = 45;
export const WATER_ML_PER_STEP = 250;
export const WATER_XP_PER_STEP = 2;
export const WATER_XP_MAX = 20;
/** XP is given for this many days back, today included. */
export const HEALTH_XP_DAYS = 7;

export const stepsXp = (steps: number) => Math.floor(Math.max(0, steps - STEPS_FLOOR) / STEPS_PER_XP);

/** Beating the person's own normal: 10, and 1 more for every 5% above it, 20 more at most. */
export function beatNormalXp(steps: number, normal: number | null): number {
  if (!normal || steps < normal) return 0;
  return NORMAL_BEAT_XP + Math.min(NORMAL_EXTRA_MAX, Math.floor(((steps / normal - 1) * 100) / NORMAL_STEP_PCT));
}

export const workoutXp = (minutes: number) => (minutes >= WORKOUT_MIN_MINUTES ? Math.floor(minutes) * WORKOUT_XP_PER_MINUTE : 0);

/** 7 to 9 hours asleep is the healthy range; an hour either side of it counts half. */
export function sleepXp(asleepMin: number): number {
  if (asleepMin >= 420 && asleepMin <= 540) return SLEEP_XP;
  if ((asleepMin >= 360 && asleepMin < 420) || (asleepMin > 540 && asleepMin <= 600)) return SLEEP_NEAR_XP;
  return 0;
}

export const waterXp = (ml: number) => Math.min(WATER_XP_MAX, Math.floor(ml / WATER_ML_PER_STEP) * WATER_XP_PER_STEP);

/** Workouts that count (10 minutes or more). */
export const countedWorkouts = (day: HealthDay | undefined) => (day?.workouts ?? []).filter((w) => w.minutes >= WORKOUT_MIN_MINUTES);
const workoutMinutes = (day: HealthDay | undefined) => countedWorkouts(day).reduce((n, w) => n + w.minutes, 0);

/** "7 h 25 min", "45 min". */
export function hoursAndMinutes(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, '0')} min` : ''}`;
}

const fmt = (n: number) => Math.round(n).toLocaleString();

/** The entries a day's health data earns, by key (all under "health:"). `weekStart` gives a day's week's first day. */
/**
 * The effort bonus (bodyStats.ts), from the person's body: `effort` multiplies steps' and workouts' XP (the corrected
 * MET, 1 to 1.5), and with `maxHr` a workout's vigorous minutes count double (at most ×2 all told).
 */
export interface HealthEffort {
  effort: number;
  maxHr: number | null;
}
export const NO_EFFORT: HealthEffort = { effort: 1, maxHr: null };

/** The person's body for the formulas: what they gave, with a newer weight (or a height) from Health Connect. */
export function bodyFactsFrom(body: { heightCm?: number; weightKg?: number; weightAt?: string; sex?: Sex; birthYear?: number } | undefined, days: Record<string, HealthDay>): BodyFacts & { weightFrom: 'you' | 'health' | null; weightDay?: string } {
  const measured = Object.values(days)
    .filter((d) => d.weightKg !== undefined)
    .sort((a, b) => (a.day < b.day ? 1 : -1))[0];
  const tall = Object.values(days)
    .filter((d) => d.heightCm !== undefined)
    .sort((a, b) => (a.day < b.day ? 1 : -1))[0];
  // A weight typed counts on its day and after, until one measured on a later day comes from the phone.
  const typedDay = body?.weightAt?.slice(0, 10) ?? '';
  const fromHealth = measured && (!body?.weightKg || measured.day > typedDay);
  return {
    heightCm: body?.heightCm ?? tall?.heightCm,
    weightKg: fromHealth ? measured.weightKg : body?.weightKg,
    sex: body?.sex,
    birthYear: body?.birthYear,
    weightFrom: fromHealth ? 'health' : body?.weightKg ? 'you' : null,
    ...(fromHealth ? { weightDay: measured.day } : body?.weightAt ? { weightDay: typedDay } : {}),
  };
}

const effortWords = (factor: number) => (factor > 1.005 ? ` (effort ×${factor.toFixed(2)})` : '');

/**
 * `recorded`: a Health Connect workout that is one recorded with LiferCompanion (training/xp.ts recordedHere), whose
 * XP the recorded workout gives instead, so it counts once. Its time still counts toward the week's workout time.
 *
 * Steps taken in a workout that earns XP for its minutes (a walk recorded here, a run from a watch) earn it there, not
 * again as steps: `recordedSteps` is how many of the day's steps were in workouts recorded in LiferOS
 * (training/xp.ts stepsInRecorded), and Health Connect's own workouts carry theirs. The day's steps entry still holds
 * every step (quests count it), and beating the person's normal still goes by every step.
 */
export function healthEntries(days: Record<string, HealthDay>, day: string, weekStart: (day: string) => string, effort: HealthEffort = NO_EFFORT, recorded: (w: HealthWorkout) => boolean = () => false, recordedSteps = 0): Record<string, TempleEntry> {
  const d = days[day];
  const out: Record<string, TempleEntry> = {};
  if (!d) return out;
  const at = d.readAt;
  if (d.steps !== undefined && d.steps > 0) {
    const inWorkouts = Math.min(d.steps, Math.max(0, Math.round(recordedSteps)) + countedWorkouts(d).filter((w) => !recorded(w)).reduce((n, w) => n + (w.steps ?? 0), 0));
    const xp = Math.floor(stepsXp(d.steps - inWorkouts) * effort.effort);
    const label = `${fmt(d.steps)} steps${inWorkouts > 0 ? `, ${fmt(inWorkouts)} of them counted with your workouts` : ''}${xp > 0 ? effortWords(effort.effort) : ''}`;
    out['health:steps'] = { kind: 'steps', label, at, xp: xp > 0 ? { 'vitality.conditioning': xp } : {}, amount: d.steps, ref: 'health' };
    const normal = stepsNormal(days, day);
    const beat = beatNormalXp(d.steps, normal);
    if (beat > 0 && normal) {
      const above = Math.round((d.steps / normal - 1) * 100);
      out['health:steps-normal'] = { kind: 'steps', label: `Beat your normal of ${fmt(normal)} steps${above > 0 ? ` by ${above}%` : ''}`, at, xp: { 'vitality.conditioning': beat }, amount: d.steps, ref: 'health' };
    }
  }
  // Effort by heart rate is against the heart's rest that day (or the person's normal).
  const rest = d.restingHr ?? median(valuesBefore(days, day, (x) => x.restingHr)) ?? 60;
  for (const w of countedWorkouts(d)) {
    if (recorded(w)) continue;
    const { vigorous } = effortMinutes(w.hr, rest, effort.maxHr);
    const factor = workoutEffort(effort.effort, w.minutes, vigorous);
    const words = [`${w.label}, ${hoursAndMinutes(w.minutes)}`, vigorous > 0 ? `${vigorous} min vigorous` : null].filter(Boolean).join(', ');
    out[`health:workout:${w.id}`] = { kind: 'workout', label: `${words}${w.manual ? ' (added by hand)' : ''}${effortWords(factor)}`, at: w.end, xp: { 'vitality.conditioning': Math.round(workoutXp(w.minutes) * factor) }, amount: Math.round(w.minutes), ref: 'health' };
  }
  // The week's bonus goes on the day its workout time passed last week's.
  const first = weekStart(day);
  const lastWeek = Array.from({ length: 7 }, (_, i) => workoutMinutes(days[addDays(first, i - 7)])).reduce((a, b) => a + b, 0);
  let sum = 0;
  for (let i = 0; i <= daysBetween(first, day); i++) {
    const on = addDays(first, i);
    const before = sum;
    sum += workoutMinutes(days[on]);
    const need = Math.max(lastWeek + 1, WEEK_LEAST_MINUTES);
    if (before < need && sum >= need) {
      if (on === day) out[`health:workout-week:${first}`] = { kind: 'workout', label: `More workout time than last week (${hoursAndMinutes(sum)} against ${hoursAndMinutes(lastWeek)})`, at, xp: { 'vitality.conditioning': WEEK_BONUS_XP }, amount: Math.round(sum), ref: 'health' };
      break;
    }
  }
  if (d.sleep) {
    const xp = sleepXp(d.sleep.asleepMin);
    if (xp > 0) out['health:sleep'] = { kind: 'sleep', label: `Slept ${hoursAndMinutes(d.sleep.asleepMin)}`, at: d.sleep.end, xp: { 'vitality.recovery': xp }, amount: Math.round(d.sleep.asleepMin), ref: 'health' };
    const usual = usualBedtime(days, day);
    if (usual !== null && Math.abs(bedtimeMinutes(d.sleep.start) - usual) <= BEDTIME_WINDOW_MIN) {
      out['health:bedtime'] = { kind: 'sleep', label: 'To bed at your usual time', at: d.sleep.end, xp: { 'vitality.recovery': BEDTIME_XP }, ref: 'health' };
    }
  }
  if (d.waterMl !== undefined) {
    const xp = waterXp(d.waterMl);
    if (xp > 0) out['health:water'] = { kind: 'water', label: `${(d.waterMl / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} L of water`, at, xp: { 'vitality.fuel': xp }, amount: d.waterMl, ref: 'health' };
  }
  return out;
}

/** The days that earn XP now: the last HEALTH_XP_DAYS, today included. */
export const healthXpDays = (today = dayKey()) => Array.from({ length: HEALTH_XP_DAYS }, (_, i) => addDays(today, -i));

/** Is `key` one of health's entries? */
export const isHealthKey = (key: string) => key.startsWith('health:');

/** Days kept on a device (charts read 30, the person's normal another 30 before that). */
export const HEALTH_DAYS_KEPT = 120;
export const healthKeptFrom = (today = dayKey()) => addDays(today, -HEALTH_DAYS_KEPT);

/** A day's date at noon (for charts). */
export const noonOf = (day: string) => {
  const d = dateOf(day);
  d.setHours(12);
  return d;
};
