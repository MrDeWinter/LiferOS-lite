import type { BodyPart, Exercise, ExerciseCategory, ExerciseRef, Measure } from './library';
import { cleanWeekGoal, type WeekGoal } from './activity';
import { cleanSharing, type ActivitySharing } from './sharing';

/**
 * What the person plans to train: routines (a session's exercises and their sets), their own
 * exercises, and their training settings, kept as Temple items (record.ts) so they follow the person to every device
 * like the rest of the Temple. Starter plans are written fresh for LiferOS. Pure.
 */

export type SetKind = 'warmup' | 'work' | 'drop';

/** One planned set: reps (a number, or a range to grow into), or seconds, or metres; a weight to start from. */
export interface PlannedSet {
  kind: SetKind;
  reps?: number;
  /** With `reps`, the top of the range (double progression adds weight once every set reaches it). */
  repsTop?: number;
  seconds?: number;
  metres?: number;
  weightKg?: number;
  /** Reps in reserve to aim for (0 = to failure), if the person plans by effort. */
  rir?: number;
}

/** How the next session's target grows (Stage 3 works these out from what was done, each with its reason). */
export type Progression = 'double' | 'linear' | 'none';

export interface RoutineExercise {
  /** Its place in this routine (an exercise can be in a routine twice). */
  id: string;
  exercise: ExerciseRef;
  sets: PlannedSet[];
  /** Rest after each set, in seconds (0: no timer). */
  restSeconds: number;
  /** Exercises sharing a group are done as a superset (one set of each in turn). */
  group?: string;
  progression: Progression;
  /** Weight added when a target is reached (kg). */
  stepKg?: number;
  notes?: string;
}

export interface TempleRoutine {
  kind: 'routine';
  id: string;
  title: string;
  /** The weekdays it's planned on (0 Sunday … 6 Saturday), for a weekly plan. */
  days: number[];
  /** Its place in the person's list and in a rotation (A, B, C…). */
  position: number;
  exercises: RoutineExercise[];
  notes?: string;
  /** The starter plan it came from, if any. */
  starter?: string;
  /**
   * An agent's suggestion waiting for the person's Accept or Not now: a new routine, or, with `replaces`, the
   * whole of a routine as the agent would change it. It's in no plan until accepted (planRoutines leaves it out).
   */
  suggested?: RoutineSuggestion;
  /** The last change an agent made to it itself (the person let it, the "routines directly" part), and what it was before, for Undo. */
  changedBy?: { by: string; at: string; why?: string; before?: RoutineShape };
  createdAt: string;
}

export interface RoutineSuggestion {
  /** The agent that suggested it. */
  by: string;
  /** Why it fits the person now, in one sentence. */
  why: string;
  at: string;
  /** The routine it would change (its id); none for a new routine. */
  replaces?: string;
}

/** What a routine is, without where it sits or who made it: a change's before and after. */
export type RoutineShape = Pick<TempleRoutine, 'title' | 'days' | 'exercises' | 'notes'>;

/** An exercise the person added themselves (RepDB doesn't have it, or they do it their own way). */
export interface TempleOwnExercise {
  kind: 'exercise';
  id: string;
  title: string;
  category: ExerciseCategory;
  measure: Measure;
  bodyPart?: BodyPart;
  primary: string[];
  secondary: string[];
  equipment?: string;
  unilateral: boolean;
  notes?: string;
  /** A video or guide (https only). */
  link?: string;
  createdAt: string;
}

export interface TempleTraining {
  kind: 'training';
  /** One per person: training-<person>. */
  id: string;
  title: string;
  unit: 'kg' | 'lb';
  /** Weekly: routines on their weekdays. Rotation: the next routine in order, whatever the day. */
  schedule: 'weekly' | 'rotation';
  /** Rest between sets when a routine doesn't say (seconds). */
  restSeconds: number;
  /** The equipment the person has (EQUIPMENT ids); unset means a full gym. */
  have?: string[];
  /** The plate calculator's bar (kg); unset: 20 kg, or 45 lb in lb. */
  barKg?: number;
  /** The plates the person's gym has, one of each size (kg); unset: the usual set for their unit (progress.ts). */
  platesKg?: number[];
  /** Runs, walks and rides in km or miles; unset: km. */
  distanceUnit?: 'km' | 'mi';
  /** The person's weekly distance (30 XP for reaching it), from the sports they chose. */
  weekGoal?: WeekGoal;
  /** Their own highest heart rate, measured (else Tanaka's from their age), for heart-rate zones and effort. */
  maxHr?: number;
  /**
   * What LiferOS looks up for a new activity by itself: the weather where it started (on unless switched
   * off: the start, to about a kilometre, and the hour go to Open-Meteo) and the ground's height along it (off unless
   * switched on: the route's points go to Open-Meteo). Either can be looked up on an activity's page any time.
   */
  lookups?: { weather?: boolean; ground?: boolean };
  /** Privacy zones for sharing: kept here, private; only what's outside them is ever shared. */
  sharing?: ActivitySharing;
  createdAt: string;
}

export const trainingItemId = (personId: string) => `training-${personId}`;
export const ownExerciseRef = (id: string): ExerciseRef => `own:${id}`;

export const DEFAULT_REST_SECONDS = 120;
export const newTraining = (personId: string): TempleTraining => ({ kind: 'training', id: trainingItemId(personId), title: 'Training', unit: 'kg', schedule: 'weekly', restSeconds: DEFAULT_REST_SECONDS, createdAt: new Date().toISOString() });

// ---- Cleaning (what's stored or comes from another device is checked, never trusted) -------------------------------

const num = (v: unknown, lo: number, hi: number, digits = 0): number | undefined => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) return undefined;
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const KEY = /^[a-z0-9_]{1,60}$/;
const keys = (v: unknown, max = 8) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && KEY.test(x)).slice(0, max) : []);
const REF = /^(repdb:[a-z0-9][a-z0-9-]{0,99}|own:[A-Za-z0-9_-]{1,80})$/;
export const isExerciseRef = (v: unknown): v is ExerciseRef => typeof v === 'string' && REF.test(v);
const CATEGORIES: ExerciseCategory[] = ['strength', 'stretching', 'cardio', 'olympic', 'plyometrics', 'strongman'];
const PARTS: BodyPart[] = ['chest', 'back', 'shoulders', 'upper_arms', 'lower_arms', 'core', 'upper_legs', 'lower_legs', 'full_body'];
const MEASURES: Measure[] = ['reps', 'time', 'distance'];
const link = (v: unknown) => (typeof v === 'string' && /^https:\/\/[^\s]{3,500}$/i.test(v) ? v : undefined);

export function cleanSet(value: unknown): PlannedSet | null {
  const s = value as Partial<PlannedSet> | null;
  if (!s || typeof s !== 'object') return null;
  const reps = num(s.reps, 1, 500);
  const top = num(s.repsTop, 1, 500);
  const out: PlannedSet = {
    kind: s.kind === 'warmup' || s.kind === 'drop' ? s.kind : 'work',
    ...(reps !== undefined ? { reps } : {}),
    ...(reps !== undefined && top !== undefined && top > reps ? { repsTop: top } : {}),
    ...(num(s.seconds, 1, 6 * 3600) !== undefined ? { seconds: num(s.seconds, 1, 6 * 3600) } : {}),
    ...(num(s.metres, 1, 500_000) !== undefined ? { metres: num(s.metres, 1, 500_000) } : {}),
    ...(num(s.weightKg, 0, 1000, 2) !== undefined ? { weightKg: num(s.weightKg, 0, 1000, 2) } : {}),
    ...(num(s.rir, 0, 10) !== undefined ? { rir: num(s.rir, 0, 10) } : {}),
  };
  return out;
}

function cleanRoutineExercise(value: unknown): RoutineExercise | null {
  const e = value as Partial<RoutineExercise> | null;
  if (!e || typeof e !== 'object' || !isExerciseRef(e.exercise)) return null;
  const sets = (Array.isArray(e.sets) ? e.sets : []).map(cleanSet).filter((s): s is PlannedSet => s !== null).slice(0, 20);
  const id = str(e.id, 60) || `${e.exercise}-${Math.random().toString(36).slice(2, 8)}`;
  return {
    id,
    exercise: e.exercise,
    sets: sets.length ? sets : [{ kind: 'work', reps: 10 }],
    restSeconds: num(e.restSeconds, 0, 1800) ?? DEFAULT_REST_SECONDS,
    ...(str(e.group, 40) ? { group: str(e.group, 40) } : {}),
    progression: e.progression === 'double' || e.progression === 'linear' ? e.progression : 'none',
    ...(num(e.stepKg, 0.25, 50, 2) !== undefined ? { stepKg: num(e.stepKg, 0.25, 50, 2) } : {}),
    ...(str(e.notes, 500) ? { notes: str(e.notes, 500) } : {}),
  };
}

const ROUTINE_REF = /^routine-[A-Za-z0-9_-]{1,100}$/;
const cleanDays = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
const cleanExercises = (v: unknown) => (Array.isArray(v) ? v : []).map(cleanRoutineExercise).filter((e): e is RoutineExercise => e !== null).slice(0, 40);
const when = (v: unknown, fallback: string) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : fallback);

function cleanShape(value: unknown): RoutineShape | undefined {
  const s = value as Partial<RoutineShape> | null;
  if (!s || typeof s !== 'object') return undefined;
  return { title: str(s.title, 80) || 'Routine', days: cleanDays(s.days), exercises: cleanExercises(s.exercises), ...(str(s.notes, 1000) ? { notes: str(s.notes, 1000) } : {}) };
}

export function cleanRoutine(raw: Record<string, unknown>, createdAt: string): TempleRoutine {
  const r = raw as Partial<TempleRoutine>;
  const s = r.suggested as Partial<RoutineSuggestion> | undefined;
  const c = r.changedBy as Partial<NonNullable<TempleRoutine['changedBy']>> | undefined;
  const before = c && typeof c === 'object' ? cleanShape(c.before) : undefined;
  return {
    kind: 'routine',
    id: r.id!,
    title: str(r.title, 80) || 'Routine',
    days: cleanDays(r.days),
    position: num(r.position, -1e9, 1e9, 3) ?? 0,
    exercises: cleanExercises(r.exercises),
    ...(str(r.notes, 1000) ? { notes: str(r.notes, 1000) } : {}),
    ...(str(r.starter, 40) ? { starter: str(r.starter, 40) } : {}),
    ...(s && typeof s === 'object' && str(s.by, 80)
      ? { suggested: { by: str(s.by, 80), why: str(s.why, 400), at: when(s.at, createdAt), ...(typeof s.replaces === 'string' && ROUTINE_REF.test(s.replaces) ? { replaces: s.replaces } : {}) } }
      : {}),
    ...(c && typeof c === 'object' && str(c.by, 80) ? { changedBy: { by: str(c.by, 80), at: when(c.at, createdAt), ...(str(c.why, 400) ? { why: str(c.why, 400) } : {}), ...(before ? { before } : {}) } } : {}),
    createdAt,
  };
}

// ---- Suggestions and agents' changes -----------------------------------------------------------------------

/** The person's plan: their routines in order, without the suggestions waiting for their yes. */
export const planRoutines = (items: readonly { kind: string }[]): TempleRoutine[] => inOrder(items.filter((i): i is TempleRoutine => i.kind === 'routine' && !(i as TempleRoutine).suggested));
/** Agents' suggestions waiting for the person, newest first. */
export const routineSuggestions = (items: readonly { kind: string }[]): TempleRoutine[] =>
  items.filter((i): i is TempleRoutine => i.kind === 'routine' && Boolean((i as TempleRoutine).suggested)).sort((a, b) => b.suggested!.at.localeCompare(a.suggested!.at));

export const shapeOf = (r: RoutineShape): RoutineShape => ({ title: r.title, days: [...r.days], exercises: r.exercises, ...(r.notes ? { notes: r.notes } : {}) });

/**
 * What accepting a suggestion does: a change is written into the routine it changes (which keeps its place and its id,
 * so its workouts stay its own), a new one joins the plan at the end; either way the suggestion goes. A change whose
 * routine was deleted meanwhile joins as a new routine. Pure: answers what to save and what to delete.
 */
export function accepted(suggestion: TempleRoutine, plan: readonly TempleRoutine[]): { save: TempleRoutine; remove?: string } {
  const target = suggestion.suggested?.replaces ? plan.find((r) => r.id === suggestion.suggested!.replaces) : undefined;
  if (target) {
    const { changedBy: _was, ...rest } = target;
    const save = { ...rest, ...shapeOf(suggestion) } as TempleRoutine;
    if (!suggestion.notes) delete save.notes;
    return { save, remove: suggestion.id };
  }
  const { suggested: _s, ...rest } = suggestion;
  return { save: { ...rest, position: plan.reduce((n, r) => Math.max(n, r.position), 0) + 1 } };
}

/** A change an agent made itself, taken back: the routine as it was before (when it was kept). */
export function undone(routine: TempleRoutine): TempleRoutine | null {
  const before = routine.changedBy?.before;
  if (!before) return null;
  const { changedBy: _c, ...rest } = routine;
  const out = { ...rest, ...shapeOf(before) } as TempleRoutine;
  if (!before.notes) delete out.notes;
  return out;
}

/**
 * What a change does, in plain lines ("Adds Lat Pulldown: 3 × 8–12 reps", "Bench press: 4 × 6–8 reps (was 3 × 8–10
 * reps)"), for the person deciding and for the agent's answer. `nameOf` names an exercise by its ref, `dayNames`
 * a routine's days.
 */
export function changeLines(before: RoutineShape, after: RoutineShape, unit: 'kg' | 'lb', nameOf: (ref: ExerciseRef) => string, dayNames: (days: number[]) => string): string[] {
  const lines: string[] = [];
  if (before.title !== after.title) lines.push(`Renamed to “${after.title}” (was “${before.title}”)`);
  if (before.days.join() !== after.days.join()) lines.push(`On ${after.days.length ? dayNames(after.days) : 'no set days'} (was ${before.days.length ? dayNames(before.days) : 'no set days'})`);
  const left = [...before.exercises];
  for (const e of after.exercises) {
    const at = left.findIndex((b) => b.exercise === e.exercise);
    if (at < 0) {
      lines.push(`Adds ${nameOf(e.exercise)}: ${setsWords(e.sets, unit)}`);
      continue;
    }
    const was = left.splice(at, 1)[0]!;
    const now = setsWords(e.sets, unit);
    const then = setsWords(was.sets, unit);
    const parts: string[] = [];
    if (now !== then) parts.push(`${now} (was ${then})`);
    if (e.restSeconds !== was.restSeconds) parts.push(`rest ${e.restSeconds} s (was ${was.restSeconds} s)`);
    if (e.progression !== was.progression || e.stepKg !== was.stepKg) parts.push(`progression ${e.progression}${e.stepKg ? ` by ${shownWeight(e.stepKg, unit)} ${unit}` : ''}`);
    if ((e.group ?? '') !== (was.group ?? '')) parts.push(e.group ? 'in a superset' : 'no longer in a superset');
    if (parts.length) lines.push(`${nameOf(e.exercise)}: ${parts.join(', ')}`);
  }
  for (const gone of left) lines.push(`Takes out ${nameOf(gone.exercise)}`);
  const order = (s: RoutineShape) => s.exercises.map((e) => e.exercise).filter((x) => before.exercises.some((b) => b.exercise === x) && after.exercises.some((a) => a.exercise === x)).join();
  if (order(before) !== order(after)) lines.push('Puts the exercises in a new order');
  if ((before.notes ?? '') !== (after.notes ?? '')) lines.push(after.notes ? 'New notes' : 'Takes out the notes');
  return lines;
}

export function cleanOwnExercise(raw: Record<string, unknown>, createdAt: string): TempleOwnExercise {
  const e = raw as Partial<TempleOwnExercise>;
  const equipment = keys([e.equipment], 1)[0];
  return {
    kind: 'exercise',
    id: e.id!,
    title: str(e.title, 120) || 'Exercise',
    category: CATEGORIES.includes(e.category as ExerciseCategory) ? (e.category as ExerciseCategory) : 'strength',
    measure: MEASURES.includes(e.measure as Measure) ? (e.measure as Measure) : 'reps',
    ...(PARTS.includes(e.bodyPart as BodyPart) ? { bodyPart: e.bodyPart as BodyPart } : {}),
    primary: keys(e.primary),
    secondary: keys(e.secondary),
    ...(equipment ? { equipment } : {}),
    unilateral: e.unilateral === true,
    ...(str(e.notes, 2000) ? { notes: str(e.notes, 2000) } : {}),
    ...(link(e.link) ? { link: link(e.link) } : {}),
    createdAt,
  };
}

export function cleanTraining(raw: Record<string, unknown>, createdAt: string): TempleTraining {
  const t = raw as Partial<TempleTraining>;
  return {
    kind: 'training',
    id: t.id!,
    title: 'Training',
    unit: t.unit === 'lb' ? 'lb' : 'kg',
    schedule: t.schedule === 'rotation' ? 'rotation' : 'weekly',
    restSeconds: num(t.restSeconds, 0, 1800) ?? DEFAULT_REST_SECONDS,
    ...(Array.isArray(t.have) ? { have: keys(t.have, 80) } : {}),
    ...(num(t.barKg, 0, 60, 3) !== undefined ? { barKg: num(t.barKg, 0, 60, 3) } : {}),
    ...(Array.isArray(t.platesKg)
      ? {
          platesKg: [...new Set(t.platesKg.map((p) => num(p, 0.1, 60, 3)).filter((p): p is number => p !== undefined))].sort((a, b) => b - a).slice(0, 16),
        }
      : {}),
    ...(t.distanceUnit === 'mi' ? { distanceUnit: 'mi' as const } : {}),
    ...(cleanWeekGoal(t.weekGoal) ? { weekGoal: cleanWeekGoal(t.weekGoal) } : {}),
    ...(num(t.maxHr, 120, 240) !== undefined ? { maxHr: num(t.maxHr, 120, 240) } : {}),
    ...(cleanSharing(t.sharing)?.zones.length ? { sharing: cleanSharing(t.sharing) } : {}),
    ...(t.lookups && typeof t.lookups === 'object' ? { lookups: { ...(t.lookups.weather === false ? { weather: false } : {}), ...(t.lookups.ground === true ? { ground: true } : {}) } } : {}),
    createdAt,
  };
}

/** The person's own exercise, as the library has exercises. */
export function ownExercise(item: TempleOwnExercise): Exercise {
  return {
    ref: ownExerciseRef(item.id),
    source: 'own',
    name: item.title,
    description: item.notes ?? '',
    instructions: [],
    tips: [],
    category: item.category,
    ...(item.bodyPart ? { bodyPart: item.bodyPart } : {}),
    primary: item.primary,
    secondary: item.secondary,
    goals: [],
    ...(item.equipment ? { equipment: item.equipment } : {}),
    alternatives: [],
    extraEquipment: [],
    unilateral: item.unilateral,
    bodyweight: !item.equipment,
    poses: [],
    synonyms: [],
    measure: item.measure,
    ...(item.link ? { link: item.link } : {}),
  };
}

// ---- Weights ------------------------------------------------------------------------------------------------------

export const LB_PER_KG = 2.2046226218;
/** A weight in the person's unit, for showing (kg kept to the 0.25, lb to the 0.5). */
export const shownWeight = (kg: number, unit: 'kg' | 'lb') => (unit === 'kg' ? Math.round(kg * 4) / 4 : Math.round(kg * LB_PER_KG * 2) / 2);
/** A weight the person typed in their unit, as it's kept (kg). */
export const keptWeight = (value: number, unit: 'kg' | 'lb') => Math.round((unit === 'kg' ? value : value / LB_PER_KG) * 100) / 100;

/** A planned set in words ("8–12 reps", "45 s", "5 × 5 at 60 kg" is the routine's job). */
export function setWords(set: PlannedSet, unit: 'kg' | 'lb'): string {
  // Time and distance together for cardio (a goal of 30 min and 5 km reads as both).
  const time = set.seconds ? (set.seconds >= 60 && set.seconds % 60 === 0 ? `${set.seconds / 60} min` : `${set.seconds} s`) : '';
  const distance = set.metres ? (set.metres >= 1000 ? `${Math.round(set.metres / 100) / 10} km` : `${set.metres} m`) : '';
  const amount = time || distance ? [time, distance].filter(Boolean).join(' · ') : set.reps ? (set.repsTop ? `${set.reps}–${set.repsTop} reps` : `${set.reps} reps`) : 'as many as you can';
  const weight = set.weightKg ? ` at ${shownWeight(set.weightKg, unit)} ${unit}` : '';
  const effort = set.rir !== undefined ? `, ${set.rir === 0 ? 'to failure' : `${set.rir} left in the tank`}` : '';
  return `${amount}${weight}${effort}`;
}

/** An exercise's planned sets in a line: "3 × 8–12 reps" when the work sets are alike, else each. */
export function setsWords(sets: readonly PlannedSet[], unit: 'kg' | 'lb'): string {
  const work = sets.filter((s) => s.kind === 'work');
  const warm = sets.length - work.length - sets.filter((s) => s.kind === 'drop').length;
  const lines = work.map((s) => setWords(s, unit));
  const same = lines.length > 0 && lines.every((l) => l === lines[0]);
  const main = same ? `${work.length} × ${lines[0]}` : lines.join(', ');
  const extras = [warm ? `${warm} warm-up` : '', sets.some((s) => s.kind === 'drop') ? 'drop set' : ''].filter(Boolean);
  return [main || 'No work sets', ...extras].join(' · ');
}

// ---- Starter plans -------------------------------------------------------------------------------------------------

interface StarterExercise {
  exercise: ExerciseRef;
  sets: number;
  reps?: number;
  repsTop?: number;
  seconds?: number;
  rest: number;
  progression: Progression;
  stepKg?: number;
}

export interface StarterPlan {
  id: string;
  title: string;
  about: string;
  schedule: 'weekly' | 'rotation';
  routines: { title: string; days: number[]; exercises: StarterExercise[] }[];
}

const work = (exercise: string, sets: number, reps: number, repsTop: number | undefined, rest: number, progression: Progression = 'double', stepKg = 2.5): StarterExercise => ({ exercise: `repdb:${exercise}`, sets, reps, ...(repsTop ? { repsTop } : {}), rest, progression, stepKg });
const hold = (exercise: string, sets: number, seconds: number, rest = 60): StarterExercise => ({ exercise: `repdb:${exercise}`, sets, seconds, rest, progression: 'none' });

/**
 * Four common ways to start, in plain words. Every exercise is one of RepDB's (tests/temple/rules/training.test.ts
 * checks each id against the pinned release). Days are weekdays (1 Monday … 5 Friday); the person changes them.
 */
export const STARTER_PLANS: StarterPlan[] = [
  {
    id: 'full-body',
    title: 'Full body, 3 days',
    about: 'The whole body each session, three times a week. A good first plan: every big movement, with a day off between.',
    schedule: 'weekly',
    routines: [
      {
        title: 'Full body',
        days: [1, 3, 5],
        exercises: [work('squat', 3, 8, 10, 150), work('bench-press', 3, 8, 10, 150), work('barbell-row', 3, 8, 10, 120), work('dumbbell-shoulder-press', 2, 10, 12, 90, 'double', 2), work('romanian-deadlift', 2, 10, 12, 120), hold('high-plank', 3, 40)],
      },
    ],
  },
  {
    id: 'upper-lower',
    title: 'Upper and lower, 4 days',
    about: 'Upper body one day, legs the next, twice a week each. More work per muscle than full body, still two sessions for each.',
    schedule: 'weekly',
    routines: [
      { title: 'Upper', days: [1, 4], exercises: [work('bench-press', 4, 6, 8, 150), work('barbell-row', 4, 6, 8, 120), work('dumbbell-shoulder-press', 3, 8, 12, 90, 'double', 2), work('lat-pulldown', 3, 8, 12, 90), work('bicep-curl', 2, 10, 12, 60, 'double', 1), work('tricep-pushdown', 2, 10, 12, 60, 'double', 2.5)] },
      { title: 'Lower', days: [2, 5], exercises: [work('squat', 4, 6, 8, 180), work('romanian-deadlift', 3, 8, 10, 120), work('leg-press', 3, 10, 12, 120, 'double', 5), work('leg-curl', 3, 10, 12, 90), work('machine-calf-raise', 3, 12, 15, 60, 'double', 5), hold('high-plank', 3, 45)] },
    ],
  },
  {
    id: 'push-pull-legs',
    title: 'Push, pull, legs',
    about: 'Pressing muscles, then pulling muscles, then legs, in turn. Run it three days a week, or six to do each twice.',
    schedule: 'rotation',
    routines: [
      { title: 'Push', days: [1], exercises: [work('bench-press', 4, 6, 10, 150), work('ohp', 3, 6, 10, 120, 'double', 2.5), work('incline-db-press', 3, 8, 12, 90, 'double', 2), work('lateral-raise', 3, 12, 15, 60, 'double', 1), work('tricep-pushdown', 3, 10, 15, 60)] },
      { title: 'Pull', days: [3], exercises: [work('barbell-row', 4, 6, 10, 120), work('pull-up', 3, 5, 10, 120, 'double', 2.5), work('seated-cable-row', 3, 8, 12, 90), work('face-pull', 3, 12, 15, 60), work('bicep-curl', 3, 10, 12, 60, 'double', 1)] },
      { title: 'Legs', days: [5], exercises: [work('squat', 4, 6, 10, 180), work('romanian-deadlift', 3, 8, 10, 120), work('leg-press', 3, 10, 12, 120, 'double', 5), work('leg-curl', 3, 10, 12, 90), work('machine-calf-raise', 4, 10, 15, 60, 'double', 5)] },
    ],
  },
  {
    id: 'five-by-five',
    title: 'Five sets of five',
    about: 'Two short barbell sessions, A and B, in turn: few lifts, heavy, a little more weight each time all five sets of five are done.',
    schedule: 'rotation',
    routines: [
      { title: 'Workout A', days: [1, 5], exercises: [work('squat', 5, 5, undefined, 180, 'linear', 2.5), work('bench-press', 5, 5, undefined, 180, 'linear', 2.5), work('barbell-row', 5, 5, undefined, 150, 'linear', 2.5)] },
      { title: 'Workout B', days: [3], exercises: [work('squat', 5, 5, undefined, 180, 'linear', 2.5), work('ohp', 5, 5, undefined, 180, 'linear', 2.5), work('deadlift', 1, 5, undefined, 180, 'linear', 5)] },
    ],
  },
];

/** A starter plan as the person's routines, after the ones they have (`position` from `after`). */
export function routinesFromStarter(plan: StarterPlan, after: number, makeId: () => string, now = new Date().toISOString()): TempleRoutine[] {
  return plan.routines.map((r, i) => ({
    kind: 'routine',
    id: makeId(),
    title: r.title,
    days: [...r.days],
    position: after + i + 1,
    exercises: r.exercises.map((e, j) => ({
      id: `${i}-${j}-${e.exercise.slice(6)}`,
      exercise: e.exercise,
      sets: Array.from({ length: e.sets }, () => ({ kind: 'work' as const, ...(e.reps ? { reps: e.reps } : {}), ...(e.repsTop ? { repsTop: e.repsTop } : {}), ...(e.seconds ? { seconds: e.seconds } : {}) })),
      restSeconds: e.rest,
      progression: e.progression,
      ...(e.stepKg && e.progression !== 'none' ? { stepKg: e.stepKg } : {}),
    })),
    starter: plan.id,
    createdAt: now,
  }));
}

/** Weekdays (0 Sunday … 6 Saturday) in words, in the person's week order ("Mon, Thu"); 2026-11-15 was a Sunday. */
export function daysInWords(days: readonly number[], locale?: string, firstDay = 1): string {
  return [...days]
    .sort((a, b) => ((a - firstDay + 7) % 7) - ((b - firstDay + 7) % 7))
    .map((d) => new Date(2026, 10, 15 + d, 12).toLocaleDateString(locale, { weekday: 'short' }))
    .join(', ');
}

/** The routines in the person's order. */
export const inOrder = (routines: readonly TempleRoutine[]) => [...routines].sort((a, b) => a.position - b.position || a.createdAt.localeCompare(b.createdAt));
