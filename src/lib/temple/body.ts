import { addDays, dateOf, dayKey } from './days';
import { energyOf, type Energy, type TrainedDrain } from './energy';
import { effortOf as trainingEffort } from '../training/progress';
import type { Workout } from '../training/workout';
import { recordedHere } from '../training/xp';
import {
  bodyFactsFrom,
  clockMinutes,
  countedWorkouts,
  isHealthKey,
  median,
  stepsNormal,
  usualBedtime,
  valuesBefore,
  workoutXp,
  type HealthDay,
} from './health';
import type { HealthPhone } from './healthStore';
import type { TempleBody, TempleDay } from './record';
import { activeKcalEstimate, ageOf, bmiOf, bmiWords, effortMinutes, effortOf, kcalAt, maxHeartRate, restingKcal, type BodyFacts, type Sex } from './bodyStats';

/**
 * Workouts recorded in LiferOS as Energy's drain and the calorie estimate's: each one's MET (its exercises', by their
 * time, training/progress.ts) over its minutes, leaving out the time of cardio whose steps the phone already counted.
 */
export function trainedDrains(workouts: readonly Workout[], facts: BodyFacts, fromDay: string): (TrainedDrain & { day: string; minutes: number; met: number })[] {
  if (!facts.weightKg) return [];
  return workouts
    .filter((w) => w.day >= fromDay)
    .map((w) => {
      const e = trainingEffort(w);
      const onFoot = w.exercises.filter((x) => x.category === 'cardio').flatMap((x) => x.sets).filter((s) => (s.steps ?? 0) > 0).reduce((n, s) => n + (s.seconds ?? 0), 0) / 60;
      const minutes = Math.max(0, e.minutes - onFoot);
      return { day: w.day, start: w.startedAt, end: w.endedAt, minutes, met: e.met, kcal: Math.round(kcalAt(facts, e.met, minutes)) };
    })
    .filter((t) => t.minutes > 0);
}

/**
 * The Temple's Body tab, worked out once for the computer's screen and LiferCompanion's (src/lib/companion/temple.ts
 * sends it as it is): today against the person's normal, last night, Energy with why, the workouts, and the last 30
 * days for the charts. Plain numbers only; each screen words and draws them itself.
 */

export interface BodyDay {
  day: string;
  steps?: number;
  asleepMin?: number;
  restingHr?: number;
  hrv?: number;
  weightKg?: number;
  workoutMin?: number;
  activeKcal?: number;
  energy?: number;
}

export interface BodyView {
  day: string;
  /** Anything from the phone at all. */
  connected: boolean;
  phone: HealthPhone | null;
  energy: Energy;
  today: {
    steps?: number;
    stepsNormal?: number;
    distanceM?: number;
    floors?: number;
    activeKcal?: number;
    totalKcal?: number;
    exerciseMin?: number;
    restingHr?: number;
    restingNormal?: number;
    hrv?: number;
    hrvNormal?: number;
    avgHr?: number;
    weightKg?: number;
    /** Kilograms against 30 days ago (or the first weighing since). */
    weightChange?: number;
    bodyFatPct?: number;
    waterMl?: number;
    kcalEaten?: number;
    proteinG?: number;
    spo2?: number;
    respiratoryRate?: number;
    vo2max?: number;
  };
  /** Last night (the one that ended today, or the latest in the last two days). */
  sleep: { day: string; asleepMin: number; inBedMin: number; bedtime: number; wake: number; usualBedtime: number | null; deepMin?: number; lightMin?: number; remMin?: number; awakeMin?: number } | null;
  /** `xp`: what it earned on the record (effort included); `vigorous`: minutes at vigorous effort by heart rate. */
  workouts: { day: string; label: string; minutes: number; manual: boolean; xp: number; start: string; vigorous: number; moderate: number }[];
  /** The person's body (what they gave, a newer weight from Health Connect), and what follows from it. */
  you: {
    heightCm?: number;
    weightKg?: number;
    weightFrom: 'you' | 'health' | null;
    weightDay?: string;
    sex?: Sex;
    birthYear?: number;
    age?: number;
    bmi: number | null;
    bmiWords: string | null;
    /** About, a day at rest (Mifflin-St Jeor). */
    restingKcal: number | null;
    /** The corrected MET's factor on steps and workouts (1 to 1.5). */
    effort: number;
    maxHr: number | null;
    /** What's missing for the effort bonus, in the person's words. */
    missing: string[];
  };
  /** Today's calories: the watch's where it counted them, else LiferOS's estimate from the body. */
  calories: { total: number | null; resting: number | null; active: number | null; activeEstimated: boolean; totalEstimated: boolean };
  /** Workout minutes (10 minutes or more) this week and last week. */
  week: { minutes: number; lastWeek: number };
  /** XP from health today. */
  xpToday: number;
  /** The last 30 days, oldest first. */
  days: BodyDay[];
}

const lastOf = (days: Record<string, HealthDay>, today: string, read: (d: HealthDay) => number | undefined, span = 30): { day: string; value: number } | null => {
  for (let i = 0; i <= span; i++) {
    const day = addDays(today, -i);
    const v = days[day] ? read(days[day]!) : undefined;
    if (v !== undefined) return { day, value: v };
  }
  return null;
};

export function bodyView(days: Record<string, HealthDay>, temple: Record<string, TempleDay>, phone: HealthPhone | null, weekStart: (day: string) => string, now = new Date(), given?: TempleBody, recorded: readonly Workout[] = []): BodyView {
  const facts = bodyFactsFrom(given, days);
  const trained = trainedDrains(recorded, facts, addDays(dayKey(now), -31));
  const age = ageOf(facts.birthYear, now);
  const bmi = bmiOf(facts);
  const resting = restingKcal(facts, now);
  const maxHr = maxHeartRate(facts, now);
  const missing = [
    !facts.heightCm && 'your height',
    !facts.weightKg && 'your weight',
    age === undefined && 'your birth year',
  ].filter((m): m is string => Boolean(m));
  const today = dayKey(now);
  const d = days[today];
  const normalOf = (read: (x: HealthDay) => number | undefined) => {
    const values = valuesBefore(days, today, read);
    return values.length >= 4 ? Math.round(median(values)!) : undefined;
  };
  const weight = lastOf(days, today, (x) => x.weightKg);
  const weightThen = (() => {
    for (let i = 30; i >= 1; i--) {
      const x = days[addDays(today, -i)];
      if (x?.weightKg !== undefined && (!weight || addDays(today, -i) < weight.day)) return x.weightKg;
    }
    return undefined;
  })();
  const night = [today, addDays(today, -1)].map((day) => (days[day]?.sleep ? { day, s: days[day]!.sleep! } : null)).find(Boolean) ?? null;
  const first = weekStart(today);
  const minutesBetween = (from: string, count: number) => Array.from({ length: count }, (_, i) => countedWorkouts(days[addDays(from, i)]).reduce((n, w) => n + w.minutes, 0)).reduce((a, b) => a + b, 0);
  const workouts = Array.from({ length: 7 }, (_, i) => addDays(today, -i))
    .flatMap((day) =>
      (days[day]?.workouts ?? []).map((w) => {
        const rest = days[day]?.restingHr ?? median(valuesBefore(days, day, (x) => x.restingHr)) ?? 60;
        const zones = effortMinutes(w.hr, rest, maxHr);
        const earned = temple[day]?.entries[`health:workout:${w.id}`]?.xp['vitality.conditioning'];
        return { day, label: w.label, minutes: Math.round(w.minutes), manual: Boolean(w.manual), xp: earned ?? workoutXp(w.minutes), start: w.start, vigorous: zones.vigorous, moderate: zones.moderate };
      }),
    )
    .sort((a, b) => (a.start < b.start ? 1 : -1));
  const xpToday = Object.entries(temple[today]?.entries ?? {})
    .filter(([key]) => isHealthKey(key))
    .reduce((n, [, e]) => n + Object.values(e.xp).reduce<number>((m, v) => m + (v ?? 0), 0), 0);
  const series: BodyDay[] = Array.from({ length: 30 }, (_, i) => {
    const day = addDays(today, i - 29);
    const x = days[day];
    if (!x) return { day };
    const energy = energyOf(days, day, now, trained).morning;
    return {
      day,
      ...(x.steps !== undefined ? { steps: x.steps } : {}),
      ...(x.sleep ? { asleepMin: x.sleep.asleepMin } : {}),
      ...(x.restingHr !== undefined ? { restingHr: x.restingHr } : {}),
      ...(x.hrv !== undefined ? { hrv: x.hrv } : {}),
      ...(x.weightKg !== undefined ? { weightKg: x.weightKg } : {}),
      ...(x.workouts ? { workoutMin: countedWorkouts(x).reduce((n, w) => n + w.minutes, 0) } : {}),
      ...(x.activeKcal !== undefined ? { activeKcal: x.activeKcal } : {}),
      ...(energy !== null ? { energy } : {}),
    };
  });
  const usual = night ? usualBedtime(days, night.day) : null;
  return {
    day: today,
    connected: Object.keys(days).length > 0,
    phone,
    energy: energyOf(days, today, now, trained),
    today: {
      ...(d?.steps !== undefined ? { steps: d.steps } : {}),
      ...(stepsNormal(days, today) !== null ? { stepsNormal: stepsNormal(days, today)! } : {}),
      ...(d?.distanceM !== undefined ? { distanceM: d.distanceM } : {}),
      ...(d?.floors !== undefined ? { floors: d.floors } : {}),
      ...(d?.activeKcal !== undefined ? { activeKcal: d.activeKcal } : {}),
      ...(d?.totalKcal !== undefined ? { totalKcal: d.totalKcal } : {}),
      ...(d?.exerciseMin !== undefined ? { exerciseMin: d.exerciseMin } : {}),
      ...(d?.restingHr !== undefined ? { restingHr: d.restingHr } : {}),
      ...(normalOf((x) => x.restingHr) !== undefined ? { restingNormal: normalOf((x) => x.restingHr) } : {}),
      ...(d?.hrv !== undefined ? { hrv: d.hrv } : {}),
      ...(normalOf((x) => x.hrv) !== undefined ? { hrvNormal: normalOf((x) => x.hrv) } : {}),
      ...(d?.avgHr !== undefined ? { avgHr: d.avgHr } : {}),
      ...(weight ? { weightKg: weight.value } : {}),
      ...(weight && weightThen !== undefined ? { weightChange: Math.round((weight.value - weightThen) * 10) / 10 } : {}),
      ...(lastOf(days, today, (x) => x.bodyFatPct) ? { bodyFatPct: lastOf(days, today, (x) => x.bodyFatPct)!.value } : {}),
      ...(d?.waterMl !== undefined ? { waterMl: d.waterMl } : {}),
      ...(d?.kcalEaten !== undefined ? { kcalEaten: d.kcalEaten } : {}),
      ...(d?.proteinG !== undefined ? { proteinG: d.proteinG } : {}),
      ...(lastOf(days, today, (x) => x.spo2, 2) ? { spo2: lastOf(days, today, (x) => x.spo2, 2)!.value } : {}),
      ...(lastOf(days, today, (x) => x.respiratoryRate, 2) ? { respiratoryRate: lastOf(days, today, (x) => x.respiratoryRate, 2)!.value } : {}),
      ...(lastOf(days, today, (x) => x.vo2max) ? { vo2max: lastOf(days, today, (x) => x.vo2max)!.value } : {}),
    },
    sleep: night
      ? {
          day: night.day,
          asleepMin: night.s.asleepMin,
          inBedMin: night.s.inBedMin,
          bedtime: clockMinutes(night.s.start),
          wake: clockMinutes(night.s.end),
          usualBedtime: usual === null ? null : (usual + 12 * 60) % (24 * 60),
          ...(night.s.deepMin !== undefined ? { deepMin: night.s.deepMin } : {}),
          ...(night.s.lightMin !== undefined ? { lightMin: night.s.lightMin } : {}),
          ...(night.s.remMin !== undefined ? { remMin: night.s.remMin } : {}),
          ...(night.s.awakeMin !== undefined ? { awakeMin: night.s.awakeMin } : {}),
        }
      : null,
    workouts,
    you: {
      ...(facts.heightCm !== undefined ? { heightCm: facts.heightCm } : {}),
      ...(facts.weightKg !== undefined ? { weightKg: facts.weightKg } : {}),
      weightFrom: facts.weightFrom,
      ...(facts.weightDay ? { weightDay: facts.weightDay } : {}),
      ...(facts.sex ? { sex: facts.sex } : {}),
      ...(facts.birthYear ? { birthYear: facts.birthYear } : {}),
      ...(age !== undefined ? { age } : {}),
      bmi,
      bmiWords: bmi === null ? null : bmiWords(bmi),
      restingKcal: resting,
      effort: effortOf(facts, now),
      maxHr,
      missing,
    },
    calories: (() => {
      // Today's rest so far (the day's share of it); an earlier day's whole.
      const share = (now.getHours() * 60 + now.getMinutes()) / 1440;
      const restSoFar = resting === null ? null : Math.round(resting * share);
      // A recorded workout counts at its own MET, in place of its Health Connect copy.
      const recordedToday = trained.filter((t) => t.day === today);
      const fromHealth = (d?.workouts ?? []).filter((w) => !recordedHere(w.start, w.end, recorded));
      const estimated = d || recordedToday.length ? activeKcalEstimate(facts, d?.steps, [...fromHealth, ...recordedToday.map((t) => ({ type: 'recorded', minutes: t.minutes, met: t.met }))]) : null;
      const active = d?.activeKcal ?? estimated;
      const total = d?.totalKcal ?? (restSoFar !== null && active !== null ? restSoFar + active : null);
      return { total, resting: restSoFar, active, activeEstimated: d?.activeKcal === undefined && active !== null, totalEstimated: d?.totalKcal === undefined && total !== null };
    })(),
    week: { minutes: Math.round(minutesBetween(first, Math.min(7, Math.round((dateOf(today).getTime() - dateOf(first).getTime()) / 864e5) + 1))), lastWeek: Math.round(minutesBetween(addDays(first, -7), 7)) },
    xpToday,
    days: series,
  };
}

/** Bodyweight day by day, oldest first: Health Connect's, and the weight the person typed on the day they typed it. */
export function weightSeries(days: Record<string, HealthDay>, given: TempleBody | undefined, today: string, count = 120): { day: string; kg: number; typed: boolean }[] {
  const out: { day: string; kg: number; typed: boolean }[] = [];
  const typedDay = given?.weightKg && given.weightAt ? given.weightAt.slice(0, 10) : '';
  for (let i = count - 1; i >= 0; i--) {
    const day = addDays(today, -i);
    const measured = days[day]?.weightKg;
    if (measured !== undefined) out.push({ day, kg: measured, typed: false });
    else if (day === typedDay) out.push({ day, kg: given!.weightKg!, typed: true });
  }
  return out;
}
