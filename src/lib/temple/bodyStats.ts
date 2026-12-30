/**
 * The person's body in numbers, by published formulas (the person chose these on 2026-10-19), for the Temple's Body
 * tab and its effort bonus:
 *
 * - BMI and its ranges are the WHO's. It can't tell muscle from fat, so it's shown as a rough guide.
 * - Resting calories (shown) are Mifflin-St Jeor's, good for groups and often a couple of hundred kcal a day off for
 *   one person, so they're "about".
 * - The effort bonus is the 2024 Adult Compendium of Physical Activities' corrected MET: the Compendium's activity
 *   costs assume everyone rests at 3.5 ml of oxygen per kg a minute, which underestimates the effort for people who
 *   are heavier, older or women; dividing 3.5 by the person's own resting rate (Harris-Benedict, as the Compendium
 *   does: kcal a day ÷ 1440 ÷ 5 kcal per litre of oxygen ÷ kg × 1000) gives how much harder the same steps are for
 *   them. It's never below 1 (nobody gets less) and at most 1.5.
 * - Heart-rate effort is ACSM's: moderate from 40% of the heart-rate reserve, vigorous from 60%, the maximum from
 *   Tanaka's 208 − 0.7 × age; vigorous minutes count double, as health guidelines (and Garmin's Intensity Minutes) do.
 * - Calories not measured by a watch are estimated: walking about 0.5 kcal per kg per km (stride 41.5% of height for
 *   men, 41.3% for women), other workouts (MET − 1) × 3.5 × kg ÷ 200 a minute with the Compendium's MET for the kind.
 */

export type Sex = 'female' | 'male' | 'other';

export interface BodyFacts {
  heightCm?: number;
  weightKg?: number;
  sex?: Sex;
  birthYear?: number;
}

export const ageOf = (birthYear: number | undefined, now = new Date()): number | undefined =>
  birthYear && birthYear > 1900 && birthYear <= now.getFullYear() ? now.getFullYear() - birthYear : undefined;

export function bmiOf(f: BodyFacts): number | null {
  if (!f.heightCm || !f.weightKg) return null;
  return Math.round((f.weightKg / (f.heightCm / 100) ** 2) * 10) / 10;
}

/** The WHO's range for a BMI, in plain words. */
export function bmiWords(bmi: number): string {
  if (bmi < 18.5) return 'below the healthy range';
  if (bmi < 25) return 'in the healthy range';
  if (bmi < 30) return 'above the healthy range (overweight)';
  if (bmi < 35) return 'in the obesity range (class I)';
  if (bmi < 40) return 'in the obesity range (class II)';
  return 'in the obesity range (class III)';
}

/** Both of a formula's forms, or their average when the person didn't say. */
const bySex = (sex: Sex | undefined, male: number, female: number) => (sex === 'male' ? male : sex === 'female' ? female : (male + female) / 2);

/** Resting calories a day, Mifflin-St Jeor (what the Body tab shows). */
export function restingKcal(f: BodyFacts, now = new Date()): number | null {
  const age = ageOf(f.birthYear, now);
  if (!f.heightCm || !f.weightKg || age === undefined) return null;
  const base = 10 * f.weightKg + 6.25 * f.heightCm - 5 * age;
  return Math.round(base + bySex(f.sex, 5, -161));
}

/** Resting calories a day, Harris-Benedict (the 1918 form the Compendium uses for corrected METs). */
export function harrisBenedict(f: BodyFacts, now = new Date()): number | null {
  const age = ageOf(f.birthYear, now);
  if (!f.heightCm || !f.weightKg || age === undefined) return null;
  const male = 66.473 + 5.0033 * f.heightCm + 13.7516 * f.weightKg - 6.755 * age;
  const female = 655.0955 + 1.8496 * f.heightCm + 9.5634 * f.weightKg - 4.6756 * age;
  return bySex(f.sex, male, female);
}

export const EFFORT_MAX = 1.5;

/** The corrected MET's factor: 3.5 ÷ the person's resting oxygen use (ml/kg/min); 1 when something's missing. */
export function effortOf(f: BodyFacts, now = new Date()): number {
  const kcal = harrisBenedict(f, now);
  if (kcal === null || !f.weightKg) return 1;
  const rest = ((kcal / 1440 / 5) * 1000) / f.weightKg;
  return Math.round(Math.min(EFFORT_MAX, Math.max(1, 3.5 / rest)) * 100) / 100;
}

/** The highest heart rate to expect (Tanaka), or null without an age. */
export const maxHeartRate = (f: BodyFacts, now = new Date()): number | null => {
  const age = ageOf(f.birthYear, now);
  return age === undefined ? null : Math.round(208 - 0.7 * age);
};

/** Minutes at moderate and at vigorous effort from a workout's heart rate (minutes at each 5-bpm step). */
export function effortMinutes(hr: Record<string, number> | undefined, restingHr: number, maxHr: number | null): { moderate: number; vigorous: number } {
  const out = { moderate: 0, vigorous: 0 };
  if (!hr || !maxHr || maxHr <= restingHr + 20) return out;
  for (const [bpm, minutes] of Object.entries(hr)) {
    const share = (Number(bpm) - restingHr) / (maxHr - restingHr);
    if (share >= 0.6) out.vigorous += minutes;
    else if (share >= 0.4) out.moderate += minutes;
  }
  return { moderate: Math.round(out.moderate), vigorous: Math.round(out.vigorous) };
}

/** A workout's effort, all told: the body's factor times its vigorous minutes counted double, at most 2. */
export const WORKOUT_EFFORT_MAX = 2;
export const workoutEffort = (effort: number, minutes: number, vigorous: number) => Math.min(WORKOUT_EFFORT_MAX, effort * (1 + Math.min(vigorous, minutes) / Math.max(1, minutes)));

// ---- Calories a watch didn't measure ------------------------------------------------------------------------------------

/** The Compendium's METs for the kinds of workout LiferCompanion names (about; each kind has many entries there). */
const METS: Record<string, number> = {
  running: 9.8,
  walking: 3.5,
  hiking: 6,
  biking: 7.5,
  swimming: 6,
  strength_training: 5,
  yoga: 2.5,
  pilates: 3,
  rowing: 7,
  elliptical: 5,
  hiit: 8,
  stairs: 8.8,
  dancing: 5,
  tennis: 7.3,
  football: 7,
  basketball: 6.5,
  golf: 4.8,
  martial_arts: 5.3,
  climbing: 7.5,
  skiing: 7,
  stretching: 2.3,
  boxing: 7.8,
  workout: 5,
};
/** Kinds the step count already holds. */
const ON_FOOT = new Set(['walking', 'running', 'hiking']);

const strideM = (f: BodyFacts) => (f.heightCm ? (f.heightCm / 100) * (f.sex === 'male' ? 0.415 : f.sex === 'female' ? 0.413 : 0.414) : null);

/** Active calories in a workout of `minutes` at `met` (the Compendium's net calories: MET − 1 over rest). */
export const kcalAt = (f: BodyFacts, met: number, minutes: number) => (f.weightKg ? ((Math.max(1, met) - 1) * 3.5 * f.weightKg) / 200 * minutes : 0);

/**
 * Active calories from steps and workouts, for a day a watch didn't count them (null: not enough to go on). A workout
 * with its own `met` (one recorded in LiferOS: its exercises' METs, training/progress.ts) uses it.
 */
export function activeKcalEstimate(f: BodyFacts, steps: number | undefined, workouts: { type: string; minutes: number; met?: number }[] = []): number | null {
  if (!f.weightKg) return null;
  const stride = strideM(f);
  const walking = steps && stride ? 0.5 * f.weightKg * ((steps * stride) / 1000) : 0;
  const other = workouts.filter((w) => w.met !== undefined || !ON_FOOT.has(w.type)).reduce((n, w) => n + kcalAt(f, w.met ?? METS[w.type] ?? METS.workout!, w.minutes), 0);
  if (!walking && !other) return steps === undefined && !workouts.length ? null : 0;
  return Math.round(walking + other);
}
