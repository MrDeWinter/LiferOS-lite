import type { Exercise, ExerciseCategory, ExerciseRef } from './library';
import { LB_PER_KG, shownWeight, type PlannedSet, type RoutineExercise, type TempleTraining } from './plan';
import { bestOf, oneRepMax, recordsIn, xpKind } from './xp';
import { workoutMinutes, workSets, type DoneSet, type Workout, type WorkoutExercise } from './workout';

/**
 * Training's progress, by fixed rules only, worked out the same for the computer and
 * the phone (src/lib/companion/training.ts hands the phone what it needs). Pure.
 *
 * - Progression: each routine exercise's next target from what was done, with its reason in plain words.
 * - Bests over time: the estimated one-rep max (Epley, xp.ts) per session.
 * - The week's muscles: work sets per muscle group, with a common guide of 10 to 20 a week.
 * - The plate calculator: which plates go on each side of the bar.
 * - Goals with a target ("Squat 100 kg × 5", "Run 5 km"), reached by the first workout that meets it.
 * - A workout's effort (its MET over its time), for the calorie estimate and Energy.
 */

type Unit = 'kg' | 'lb';
const KG_PER_LB = 1 / LB_PER_KG;
const near = (a: number, b: number) => Math.abs(a - b) < 0.02;
/** "80 kg", "175 lb". */
export const weightText = (kg: number, unit: Unit) => `${shownWeight(kg, unit).toLocaleString('en-GB', { maximumFractionDigits: 2 })} ${unit}`;

/** The weight step when a routine doesn't say: 2.5 kg, or 5 lb. */
export const defaultStepKg = (unit: Unit) => (unit === 'lb' ? 5 * KG_PER_LB : 2.5);
/** A weight rounded to what can be loaded: the 0.25 kg, or the 2.5 lb (downwards for a lighter session). */
function loadable(kg: number, unit: Unit, down = false): number {
  const step = unit === 'lb' ? 2.5 * KG_PER_LB : 0.25;
  const n = (down ? Math.floor : Math.round)(kg / step + 1e-9) * step;
  return Math.round(n * 1000) / 1000;
}

/** Workouts newest first. */
const newestFirst = (workouts: readonly Workout[]) => [...workouts].sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0));

/** The work sets an exercise had in each workout that has it, newest first (its first place in a workout). */
export function sessionsOf(ref: ExerciseRef, workouts: readonly Workout[]): { workout: Workout; sets: DoneSet[] }[] {
  const out: { workout: Workout; sets: DoneSet[] }[] = [];
  for (const w of newestFirst(workouts)) {
    const e = w.exercises.find((x) => x.exercise === ref);
    const sets = e?.sets.filter((s) => s.kind === 'work') ?? [];
    if (sets.length) out.push({ workout: w, sets });
  }
  return out;
}

// ---- Progression ---------------------------------------------------------------------------------------------------

export interface Suggestion {
  /** The sets to aim for next time, in the plan's order (warm-ups as planned). */
  sets: PlannedSet[];
  /** Why, in plain words. */
  reason: string;
  /** up: more weight (or time); reps: same weight, more reps; same: as last time; lighter: a lighter session. */
  kind: 'up' | 'reps' | 'same' | 'lighter';
  /** The day of the session it's worked out from. */
  basedOn: string;
}

/** Sessions at the same weight without getting further before a lighter session is suggested. */
export const STALL_SESSIONS = 3;
/** A lighter session's share of the weight. */
export const LIGHTER = 0.9;

const topWeight = (sets: readonly DoneSet[]) => sets.reduce((n, s) => Math.max(n, s.weightKg ?? 0), 0);
const totalReps = (sets: readonly DoneSet[]) => sets.reduce((n, s) => n + (s.reps ?? 0), 0);

/**
 * The next target for a routine's exercise, from the sessions it was done in (null: nothing to go on yet, or it
 * doesn't progress by itself; the phone then fills in last time's sets, or the plan's).
 *
 * Double progression: once every work set reaches the top of its range at a weight, the weight goes up by the step
 * and the reps start again at the bottom; until then, the same weight and one more rep on the sets below the top.
 * Linear: the weight goes up whenever every work set got its reps. Missed reps never add weight. Three sessions in a
 * row at the same weight without more reps suggest one lighter session (90%), from which the rules build back up.
 * Timed holds add 5 seconds once every set was held for its time.
 */
export function suggestNext(plan: RoutineExercise, workouts: readonly Workout[], unit: Unit): Suggestion | null {
  if (plan.progression === 'none') return null;
  const work = plan.sets.map((s, i) => ({ s, i })).filter((x) => x.s.kind === 'work');
  if (!work.length) return null;
  const sessions = sessionsOf(plan.exercise, workouts);
  if (!sessions.length) return null;
  const last = sessions[0];
  const basedOn = last.workout.day;
  const n = work.length;
  const doneAt = (k: number) => last.sets[k] ?? null;
  const setsWith = (each: (planned: PlannedSet, k: number) => PlannedSet) => {
    let k = -1;
    return plan.sets.map((s) => (s.kind === 'work' ? each(s, ++k) : s));
  };

  // Timed work (a plank): held long enough on every set, 5 seconds more.
  if (work.every((x) => x.s.seconds !== undefined && x.s.reps === undefined)) {
    const held = work.every((x, k) => (doneAt(k)?.seconds ?? 0) >= (x.s.seconds ?? 0));
    if (!held) return { sets: setsWith((p, k) => ({ ...p, seconds: doneAt(k)?.seconds ?? p.seconds })), reason: `Not every set was held for its time last time, so the same again.`, kind: 'same', basedOn };
    return { sets: setsWith((p, k) => ({ ...p, seconds: Math.max(p.seconds ?? 0, doneAt(k)?.seconds ?? 0) + 5 })), reason: `Every set was held for its time last time, so 5 seconds more.`, kind: 'up', basedOn };
  }
  if (work.some((x) => x.s.reps === undefined)) return null;

  const step = plan.stepKg ?? defaultStepKg(unit);
  const weighted = last.sets.some((s) => (s.weightKg ?? 0) > 0);
  const weight = topWeight(last.sets);
  const bottom = (p: PlannedSet) => p.reps ?? 1;
  const top = (p: PlannedSet) => (plan.progression === 'double' ? (p.repsTop ?? p.reps ?? 1) : (p.reps ?? 1));
  const short = work.filter((x, k) => (doneAt(k)?.reps ?? 0) < bottom(x.s)).length;
  const reachedTop = work.filter((x, k) => (doneAt(k)?.reps ?? 0) >= top(x.s)).length;
  const repsWord = (r: number) => `${r} ${r === 1 ? 'rep' : 'reps'}`;
  const setWord = (k: number) => `${k} ${k === 1 ? 'set' : 'sets'}`;
  const allSets = n === 1 ? 'The set' : `All ${n} sets`;

  // A stall: the last three sessions at the same weight, the target never reached, and no more reps than three back.
  if (weighted && sessions.length >= STALL_SESSIONS) {
    const run = sessions.slice(0, STALL_SESSIONS);
    const same = run.every((x) => near(topWeight(x.sets), weight));
    const never = run.every((x) => work.some((p, k) => (x.sets[k]?.reps ?? 0) < top(p.s)));
    if (same && never && totalReps(run[0].sets) <= totalReps(run[STALL_SESSIONS - 1].sets)) {
      const lighter = loadable(weight * LIGHTER, unit, true);
      return {
        sets: setsWith((p, k) => ({ ...p, reps: bottom(p), weightKg: loadable((doneAt(k)?.weightKg ?? weight) * LIGHTER, unit, true) })),
        reason: `${STALL_SESSIONS} sessions at ${weightText(weight, unit)} without getting further, so a lighter session at ${weightText(lighter, unit)}, then build back up from there.`,
        kind: 'lighter',
        basedOn,
      };
    }
  }

  if (reachedTop === n && doneAt(n - 1)) {
    if (!weighted) {
      return {
        sets: setsWith((p, k) => ({ ...p, reps: (doneAt(k)?.reps ?? bottom(p)) + 1, repsTop: undefined })),
        reason: `${allSets} reached ${repsWord(top(work[0].s))} last time, so one more rep a set (or hold a weight, if you have one).`,
        kind: 'reps',
        basedOn,
      };
    }
    const next = loadable(weight + step, unit);
    return {
      sets: setsWith((p, k) => ({ ...p, reps: bottom(p), weightKg: loadable((doneAt(k)?.weightKg ?? weight) + step, unit) })),
      reason:
        plan.progression === 'double' && top(work[0].s) !== bottom(work[0].s)
          ? `${allSets} reached ${repsWord(top(work[0].s))} at ${weightText(weight, unit)} last time, so ${weightText(next, unit)}, starting again at ${repsWord(bottom(work[0].s))}.`
          : `${allSets} got ${n === 1 ? 'its' : 'their'} ${repsWord(bottom(work[0].s))} at ${weightText(weight, unit)} last time, so ${weightText(next, unit)}.`,
      kind: 'up',
      basedOn,
    };
  }

  // Not there yet: the same weight. Double progression adds a rep on the sets below the top.
  const sameWeight = (p: PlannedSet, k: number): PlannedSet => ({ ...p, ...(weighted ? { weightKg: doneAt(k)?.weightKg ?? weight } : {}) });
  if (short > 0 || plan.progression === 'linear') {
    return {
      sets: setsWith((p, k) => ({ ...sameWeight(p, k), reps: plan.progression === 'double' ? Math.min(top(p), Math.max(bottom(p), (doneAt(k)?.reps ?? 0) + 1)) : bottom(p) })),
      reason: `${short || n - reachedTop} of ${setWord(n)} fell short of ${repsWord(plan.progression === 'double' ? bottom(work[0].s) : top(work[0].s))} last time, so ${weighted ? `the same ${weightText(weight, unit)}` : 'the same'} again.`,
      kind: 'same',
      basedOn,
    };
  }
  return {
    sets: setsWith((p, k) => ({ ...sameWeight(p, k), reps: Math.min(top(p), (doneAt(k)?.reps ?? bottom(p)) + 1) })),
    reason: `${reachedTop} of ${setWord(n)} reached ${repsWord(top(work[0].s))} last time, so ${weighted ? `${weightText(weight, unit)} again, ` : ''}one more rep on the others.`,
    kind: 'reps',
    basedOn,
  };
}

// ---- Bests over time ----------------------------------------------------------------------------------------------

export interface BestPoint {
  day: string;
  workoutId: string;
  /** The session's best estimated one-rep max (kg). */
  max: number;
  /** The set that made it. */
  weightKg: number;
  reps: number;
}

/** An exercise's best estimated max session by session, oldest first (sessions with weights only). */
export function bestsOver(ref: ExerciseRef, workouts: readonly Workout[]): BestPoint[] {
  const out: BestPoint[] = [];
  for (const w of [...workouts].sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1))) {
    const list = w.exercises.filter((e) => e.exercise === ref && xpKind(e) === 'strength');
    let best: { max: number; set?: DoneSet } = { max: 0 };
    for (const e of list) {
      const b = bestOf(e);
      if (b.max > best.max) best = b;
    }
    if (best.set) out.push({ day: w.day, workoutId: w.id, max: Math.round(best.max * 10) / 10, weightKg: best.set.weightKg ?? 0, reps: best.set.reps ?? 0 });
  }
  return out;
}

export interface LiftedExercise {
  ref: ExerciseRef;
  name: string;
  sessions: number;
  best: BestPoint;
  last: BestPoint;
}

/** The exercises lifted with weights, most sessions first (then the latest). */
export function liftedExercises(workouts: readonly Workout[]): LiftedExercise[] {
  const names = new Map<ExerciseRef, string>();
  for (const w of newestFirst(workouts)) for (const e of w.exercises) if (!names.has(e.exercise)) names.set(e.exercise, e.name);
  const out: LiftedExercise[] = [];
  for (const [ref, name] of names) {
    const points = bestsOver(ref, workouts);
    if (!points.length) continue;
    out.push({ ref, name, sessions: points.length, best: points.reduce((a, b) => (b.max > a.max ? b : a)), last: points[points.length - 1] });
  }
  return out.sort((a, b) => b.sessions - a.sessions || (a.last.day < b.last.day ? 1 : -1));
}

/** One-rep max in words (an estimate, so to the whole kg or lb), with the set behind it: "≈ 96 kg (80 kg × 6)". */
export const bestWords = (p: BestPoint, unit: Unit) => `≈ ${Math.round(unit === 'lb' ? p.max * LB_PER_KG : p.max).toLocaleString('en-GB')} ${unit} (${weightText(p.weightKg, unit)} × ${p.reps})`;

// ---- The week's muscles -------------------------------------------------------------------------------------------

/** The muscle groups the map shows (MuscleMap's groups; a few muscles RepDB names aren't drawn but are listed). */
export const MAP_GROUPS: { id: string; label: string; view: 'front' | 'back' | 'both' | 'none' }[] = [
  { id: 'CHEST', label: 'Chest', view: 'front' },
  { id: 'SHOULDERS_FRONT', label: 'Front shoulders', view: 'front' },
  { id: 'SHOULDERS_SIDE', label: 'Side shoulders', view: 'both' },
  { id: 'SHOULDERS_REAR', label: 'Rear shoulders', view: 'back' },
  { id: 'TRAPEZIUS', label: 'Traps', view: 'both' },
  { id: 'RHOMBOIDS', label: 'Upper back', view: 'back' },
  { id: 'LATS', label: 'Lats', view: 'back' },
  { id: 'BACK_LOWER', label: 'Lower back', view: 'back' },
  { id: 'BICEPS', label: 'Biceps', view: 'front' },
  { id: 'TRICEPS', label: 'Triceps', view: 'both' },
  { id: 'FOREARMS', label: 'Forearms', view: 'both' },
  { id: 'CORE', label: 'Abs', view: 'front' },
  { id: 'OBLIQUES', label: 'Obliques', view: 'both' },
  { id: 'GLUTES', label: 'Glutes', view: 'back' },
  { id: 'QUADS', label: 'Quads', view: 'front' },
  { id: 'HAMSTRINGS', label: 'Hamstrings', view: 'back' },
  { id: 'ADDUCTORS', label: 'Inner thighs', view: 'both' },
  { id: 'ABDUCTORS', label: 'Outer hips', view: 'both' },
  { id: 'CALVES', label: 'Calves', view: 'both' },
  { id: 'HIP_FLEXORS', label: 'Hip flexors', view: 'none' },
  { id: 'SERRATUS', label: 'Serratus', view: 'none' },
  { id: 'SHINS', label: 'Shins', view: 'none' },
];

/** RepDB's muscles (library.ts MUSCLES) to the map's groups. */
export const GROUP_OF: Record<string, string> = {
  pectoralis_major: 'CHEST',
  serratus_anterior: 'SERRATUS',
  latissimus_dorsi: 'LATS',
  trapezius: 'TRAPEZIUS',
  rhomboids: 'RHOMBOIDS',
  erector_spinae: 'BACK_LOWER',
  quadratus_lumborum: 'BACK_LOWER',
  infraspinatus_teres_minor: 'SHOULDERS_REAR',
  anterior_deltoid: 'SHOULDERS_FRONT',
  lateral_deltoid: 'SHOULDERS_SIDE',
  posterior_deltoid: 'SHOULDERS_REAR',
  biceps_brachii: 'BICEPS',
  brachialis: 'BICEPS',
  triceps_brachii: 'TRICEPS',
  brachioradialis: 'FOREARMS',
  forearm_flexors: 'FOREARMS',
  forearm_extensors: 'FOREARMS',
  rectus_abdominis: 'CORE',
  obliques: 'OBLIQUES',
  transverse_abdominis: 'CORE',
  hip_flexors: 'HIP_FLEXORS',
  gluteus_maximus: 'GLUTES',
  gluteus_medius: 'GLUTES',
  quadriceps: 'QUADS',
  hamstrings: 'HAMSTRINGS',
  adductors: 'ADDUCTORS',
  abductors: 'ABDUCTORS',
  gastrocnemius: 'CALVES',
  soleus: 'CALVES',
  tibialis_anterior: 'SHINS',
};

/** A common guide for a muscle someone is training: 10 to 20 hard sets a week (a guide, not a rule). */
export const WEEK_GUIDE = { low: 10, high: 20 } as const;
export type GuideMark = 'none' | 'under' | 'within' | 'over';
export const guideOf = (sets: number): GuideMark => (sets <= 0 ? 'none' : sets < WEEK_GUIDE.low ? 'under' : sets <= WEEK_GUIDE.high ? 'within' : 'over');
export const GUIDE_WORDS: Record<GuideMark, string> = { none: 'Not trained', under: 'Under the guide', within: 'Within the guide', over: 'Over the guide' };

/** What an exercise in a workout works (kept with it, else from the library) and its MET. */
export function exerciseFacts(e: WorkoutExercise, byRef?: ReadonlyMap<ExerciseRef, Exercise>): { primary: string[]; secondary: string[]; met?: number; category?: ExerciseCategory } {
  const known = byRef?.get(e.exercise);
  return {
    primary: e.primary ?? known?.primary ?? [],
    secondary: e.secondary ?? known?.secondary ?? [],
    ...((e.met ?? known?.met) !== undefined ? { met: e.met ?? known?.met } : {}),
    ...((e.category ?? known?.category) ? { category: e.category ?? known?.category } : {}),
  };
}

/** A workout with each exercise's muscles and MET kept from the library where it hasn't its own yet. */
export function withExerciseFacts(w: Workout, byRef?: ReadonlyMap<ExerciseRef, Exercise>): Workout {
  if (!byRef?.size) return w;
  return {
    ...w,
    exercises: w.exercises.map((e) => {
      const known = byRef.get(e.exercise);
      if (!known) return e;
      return {
        ...e,
        ...(!e.primary && known.primary.length ? { primary: known.primary.slice(0, 8) } : {}),
        ...(!e.secondary && known.secondary.length ? { secondary: known.secondary.slice(0, 8) } : {}),
        ...(e.met === undefined && known.met !== undefined ? { met: known.met } : {}),
        ...(!e.category ? { category: known.category } : {}),
      };
    }),
  };
}

export interface MuscleWeek {
  from: string;
  to: string;
  /** Work sets per group: 1 for each group a set's exercise mainly works, ½ for one it works besides. */
  sets: Record<string, number>;
  /** Sets whose exercise's muscles aren't known here (the library isn't on this device yet). */
  unknown: number;
}

/** Work sets per muscle group between two days (inclusive): strength exercises' work and drop sets, not warm-ups. */
export function muscleWeek(workouts: readonly Workout[], from: string, to: string, byRef?: ReadonlyMap<ExerciseRef, Exercise>): MuscleWeek {
  const sets: Record<string, number> = {};
  let unknown = 0;
  for (const w of workouts) {
    if (w.day < from || w.day > to) continue;
    for (const e of w.exercises) {
      if (xpKind(e) !== 'strength') continue;
      const count = e.sets.filter((s) => s.kind !== 'warmup').length;
      if (!count) continue;
      const facts = exerciseFacts(e, byRef);
      const main = new Set(facts.primary.map((m) => GROUP_OF[m]).filter(Boolean));
      const also = new Set(facts.secondary.map((m) => GROUP_OF[m]).filter((g) => g && !main.has(g)));
      if (!main.size && !also.size) {
        unknown += count;
        continue;
      }
      for (const g of main) sets[g] = (sets[g] ?? 0) + count;
      for (const g of also) sets[g] = (sets[g] ?? 0) + count / 2;
    }
  }
  return { from, to, sets, unknown };
}

// ---- Plates -------------------------------------------------------------------------------------------------------

export const DEFAULT_BAR_KG = 20;
export const DEFAULT_BAR_LB_KG = 45 * KG_PER_LB;
export const DEFAULT_PLATES_KG = [25, 20, 15, 10, 5, 2.5, 1.25];
export const DEFAULT_PLATES_LB = [45, 35, 25, 10, 5, 2.5];
const lbPlate = (lb: number) => Math.round(lb * KG_PER_LB * 1000) / 1000;

/** The person's bar and plates (kg), or the usual ones for their unit. */
export function barOf(t: Pick<TempleTraining, 'unit' | 'barKg'>): number {
  return t.barKg ?? (t.unit === 'lb' ? lbPlate(45) : DEFAULT_BAR_KG);
}
export function platesOf(t: Pick<TempleTraining, 'unit' | 'platesKg'>): number[] {
  return t.platesKg?.length ? [...t.platesKg].sort((a, b) => b - a) : t.unit === 'lb' ? DEFAULT_PLATES_LB.map(lbPlate) : [...DEFAULT_PLATES_KG];
}
/** Plates a person can pick from for their unit (the usual sizes, kg plates in kg and lb plates in lb). */
export const plateChoices = (unit: Unit): number[] => (unit === 'lb' ? [55, 45, 35, 25, 10, 5, 2.5, 1.25].map(lbPlate) : [50, 25, 20, 15, 10, 5, 2.5, 2, 1.25, 1, 0.5, 0.25]);

export interface PlateLoad {
  /** Plates on each side, heaviest first (kg). */
  side: number[];
  /** What the bar and those plates make (kg). */
  madeKg: number;
  exact: boolean;
  /** The weight is less than the bar. */
  belowBar: boolean;
}

/**
 * Which plates go on each side of the bar for a weight: the heaviest that fit first, as many of each as needed (a
 * gym's plates are pairs). When they can't make it exactly, the nearest they can make under it.
 */
export function platesFor(totalKg: number, barKg: number, platesKg: readonly number[]): PlateLoad {
  if (totalKg < barKg - 0.01) return { side: [], madeKg: barKg, exact: false, belowBar: true };
  let left = (totalKg - barKg) / 2;
  const side: number[] = [];
  for (const p of [...platesKg].sort((a, b) => b - a)) {
    while (left >= p - 0.005 && side.length < 40) {
      side.push(p);
      left -= p;
    }
  }
  const madeKg = Math.round((barKg + side.reduce((n, p) => n + p, 0) * 2) * 1000) / 1000;
  return { side, madeKg, exact: Math.abs(madeKg - totalKg) < 0.02, belowBar: false };
}

/** A plate's size in the person's unit, without a trailing unit: "20", "2.5", "1.25". */
export const plateText = (kg: number, unit: Unit) => {
  const n = unit === 'lb' ? Math.round(kg * LB_PER_KG * 100) / 100 : Math.round(kg * 100) / 100;
  return n.toLocaleString('en-GB', { maximumFractionDigits: 2 });
};

// ---- Goals with a target -----------------------------------------------------------------------------------------

/** What a goal is reached by, by itself: a lift (weight × reps), reps alone, a distance (in a time), or a hold. */
export interface GoalTarget {
  exercise: ExerciseRef;
  /** Its name when the goal was set. */
  name: string;
  kg?: number;
  reps?: number;
  metres?: number;
  /** With metres: at most this long. Alone: held at least this long. */
  seconds?: number;
}

export function cleanTarget(value: unknown): GoalTarget | undefined {
  const t = value as Partial<GoalTarget> | null;
  if (!t || typeof t !== 'object' || typeof t.exercise !== 'string' || !/^(repdb|own):[A-Za-z0-9_.-]{1,120}$/.test(t.exercise)) return undefined;
  const n = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? Math.round(v * 1000) / 1000 : undefined);
  const out: GoalTarget = { exercise: t.exercise as ExerciseRef, name: typeof t.name === 'string' && t.name.trim() ? t.name.trim().slice(0, 120) : 'Exercise' };
  const kg = n(t.kg, 0.5, 1000);
  const reps = n(t.reps, 1, 1000);
  const metres = n(t.metres, 10, 500_000);
  const seconds = n(t.seconds, 1, 24 * 3600);
  if (kg !== undefined) out.kg = kg;
  if (reps !== undefined) out.reps = Math.round(reps);
  if (metres !== undefined) out.metres = Math.round(metres);
  if (seconds !== undefined) out.seconds = Math.round(seconds);
  return out.kg !== undefined || out.reps !== undefined || out.metres !== undefined || out.seconds !== undefined ? out : undefined;
}

const minutesText = (s: number) => (s % 60 === 0 ? `${s / 60} min` : `${Math.floor(s / 60)} min ${s % 60} s`);
const distanceText = (m: number) => (m >= 1000 ? `${Math.round(m / 100) / 10} km` : `${m} m`);

/** "Squat 100 kg × 5", "Pull-up × 10", "Run 5 km in 30 min or less", "Plank for 2 min". */
export function targetWords(t: GoalTarget, unit: Unit): string {
  if (t.metres !== undefined) return `${t.name} ${distanceText(t.metres)}${t.seconds ? ` in ${minutesText(t.seconds)} or less` : ''}`;
  if (t.kg !== undefined) return `${t.name} ${weightText(t.kg, unit)} × ${t.reps ?? 1}`;
  if (t.reps !== undefined) return `${t.name} × ${t.reps}`;
  return `${t.name} for ${t.seconds! < 60 ? `${t.seconds} s` : minutesText(t.seconds!)}`;
}

export function meetsTarget(set: DoneSet, t: GoalTarget): boolean {
  if (set.kind === 'warmup') return false;
  if (t.metres !== undefined) return (set.metres ?? 0) >= t.metres && (!t.seconds || (set.seconds !== undefined && set.seconds <= t.seconds));
  if (t.kg !== undefined) return (set.weightKg ?? 0) >= t.kg - 0.01 && (set.reps ?? 0) >= (t.reps ?? 1);
  if (t.reps !== undefined) return (set.reps ?? 0) >= t.reps;
  return (set.seconds ?? 0) >= (t.seconds ?? Infinity);
}

/** The first workout (from `since`, ISO) with a set that meets the target. */
export function targetReachedIn(t: GoalTarget, workouts: readonly Workout[], since: string): { workout: Workout; set: DoneSet } | null {
  for (const w of [...workouts].sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1))) {
    if (w.endedAt < since) continue;
    for (const e of w.exercises) if (e.exercise === t.exercise) for (const s of e.sets) if (meetsTarget(s, t)) return { workout: w, set: s };
  }
  return null;
}

/** The closest the person has come to a target, in words ("Best so far: 90 kg × 5"), or null. */
export function targetBestWords(t: GoalTarget, workouts: readonly Workout[], unit: Unit): string | null {
  const sets = workouts.flatMap((w) => w.exercises.filter((e) => e.exercise === t.exercise).flatMap((e) => e.sets.filter((s) => s.kind !== 'warmup')));
  if (!sets.length) return null;
  if (t.metres !== undefined) {
    const far = sets.reduce((a, b) => ((b.metres ?? 0) > (a.metres ?? 0) ? b : a));
    if (!far.metres) return null;
    const fastest = t.seconds ? sets.filter((s) => (s.metres ?? 0) >= t.metres! && s.seconds).sort((a, b) => a.seconds! - b.seconds!)[0] : undefined;
    return fastest ? `Best so far: ${distanceText(fastest.metres!)} in ${minutesText(fastest.seconds!)}` : `Furthest so far: ${distanceText(far.metres)}${far.seconds ? ` in ${minutesText(far.seconds)}` : ''}`;
  }
  if (t.kg !== undefined) {
    const enough = sets.filter((s) => (s.reps ?? 0) >= (t.reps ?? 1) && s.weightKg);
    const best = enough.length ? enough.reduce((a, b) => ((b.weightKg ?? 0) > (a.weightKg ?? 0) + 0.01 || (near(b.weightKg ?? 0, a.weightKg ?? 0) && (b.reps ?? 0) > (a.reps ?? 0)) ? b : a)) : sets.reduce((a, b) => (oneRepMax(b) > oneRepMax(a) ? b : a));
    return best.weightKg ? `Best so far: ${weightText(best.weightKg, unit)} × ${best.reps ?? 0}` : null;
  }
  if (t.reps !== undefined) return `Best so far: × ${Math.max(...sets.map((s) => s.reps ?? 0))}`;
  const longest = Math.max(...sets.map((s) => s.seconds ?? 0));
  return longest ? `Longest so far: ${longest < 60 ? `${longest} s` : minutesText(longest)}` : null;
}

// ---- Effort (calories and Energy) ---------------------------------------------------------------------------------

/** METs when the library has none for an exercise (the 2024 Compendium's, about). */
const CATEGORY_MET: Record<ExerciseCategory, number> = { strength: 5, olympic: 6, strongman: 6, plyometrics: 8, cardio: 7, stretching: 2.3 };

export interface RecordedEffort {
  start: string;
  end: string;
  minutes: number;
  /** The workout's MET: each exercise's MET by its share of the workout's time. */
  met: number;
}

/**
 * A recorded workout's effort: each exercise's MET (RepDB's, else its kind's) weighted by the time its sets took (from
 * when each set was ticked; a set with no time is an even share).
 */
export function effortOf(w: Workout, byRef?: ReadonlyMap<ExerciseRef, Exercise>): RecordedEffort {
  const start = Date.parse(w.startedAt);
  const end = Date.parse(w.endedAt);
  const ticks = w.exercises.flatMap((e) => e.sets.map((s) => ({ e, at: s.at ? Date.parse(s.at) : NaN }))).filter((x) => Number.isFinite(x.at)).sort((a, b) => a.at - b.at);
  const weights = new Map<WorkoutExercise, number>();
  if (ticks.length) {
    let before = start;
    for (const t of ticks) {
      weights.set(t.e, (weights.get(t.e) ?? 0) + Math.max(0, t.at - before));
      before = t.at;
    }
  }
  if (![...weights.values()].some((v) => v > 0)) for (const e of w.exercises) weights.set(e, e.sets.length);
  const metOf = (e: WorkoutExercise) => {
    const f = exerciseFacts(e, byRef);
    return f.met ?? CATEGORY_MET[f.category ?? 'strength'] ?? 5;
  };
  const total = [...weights.values()].reduce((n, v) => n + v, 0);
  const met = total > 0 ? [...weights.entries()].reduce((n, [e, v]) => n + metOf(e) * v, 0) / total : 5;
  return { start: w.startedAt, end: w.endedAt, minutes: Math.max(0, Math.round((end - start) / 60_000)), met: Math.round(met * 10) / 10 };
}

// ---- A day's training, in words (the evening review, the companions) ---------------------------------------------

export interface TrainingDayLine {
  id: string;
  title: string;
  minutes: number;
  sets: number;
  /** "Squat 100 kg × 5" for each new best. */
  bests: string[];
  /** The exercises, in a line. */
  exercises: string;
}

export function trainingDay(workouts: readonly Workout[], day: string, unit: Unit): TrainingDayLine[] {
  return workouts
    .filter((w) => w.day === day)
    .sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1))
    .map((w) => ({
      id: w.id,
      title: w.title,
      minutes: workoutMinutes(w),
      sets: workSets(w),
      bests: recordsIn(w, workouts).map((r) => `${r.exercise.name} ${weightText(r.set.weightKg ?? 0, unit)} × ${r.set.reps ?? 0}`),
      exercises: w.exercises.map((e) => e.name).join(', '),
    }));
}

/** A day's training in a sentence for an AI that may read it ("Push (55 min, 16 sets: …); new best: …"). */
export function trainingDayText(lines: readonly TrainingDayLine[]): string {
  return lines.map((l) => `${l.title} (${l.minutes} min, ${l.sets} ${l.sets === 1 ? 'set' : 'sets'}: ${l.exercises})${l.bests.length ? `; new best: ${l.bests.join(', ')}` : ''}`).join('. ');
}
