import { isExerciseRef, type SetKind } from './plan';
import type { ExerciseCategory, ExerciseRef } from './library';
import { cleanActivity, isActivityRef, type ActivitySummary } from './activity';

const CATEGORIES: ExerciseCategory[] = ['strength', 'stretching', 'cardio', 'olympic', 'plyometrics', 'strongman'];

/**
 * A finished workout: what was done, set by set, as the person recorded it (on the phone, in
 * the gym, in Stage 2). One row each online (temple_workouts, private), about 2 KB. Pure.
 */

export interface DoneSet {
  kind: SetKind;
  reps?: number;
  weightKg?: number;
  seconds?: number;
  metres?: number;
  /** Reps in reserve as the person felt it (0 = to failure). */
  rir?: number;
  /** One side at a time: which. */
  side?: 'left' | 'right';
  /** Steps during it (cardio, from Health Connect: shown, not counted again; Health Connect's steps already are). */
  steps?: number;
  /** When it was ticked (ISO). */
  at?: string;
}

export interface WorkoutExercise {
  exercise: ExerciseRef;
  /** Its name when it was done (an own exercise renamed later still reads as it was). */
  name: string;
  /** Its kind, as the phone's library had it (what its XP goes to: strength, cardio or stretching). */
  category?: ExerciseCategory;
  /**
   * The muscles it works as the library had them when it was done (RepDB's ids), and its MET: kept with the workout so
   * the weekly muscle map and the calorie estimate don't need the library where they're worked out (the phone's
   * hidden page has none). Workouts from before 2026-11-18's Stage 3 have none; the library fills in (progress.ts).
   */
  primary?: string[];
  secondary?: string[];
  met?: number;
  sets: DoneSet[];
  group?: string;
  notes?: string;
}

export interface Workout {
  /** Made where it was recorded (`workout-<device>-<random>`), so sending it twice keeps one. */
  id: string;
  /** The day it was done (YYYY-MM-DD, the person's own day). */
  day: string;
  title: string;
  startedAt: string;
  endedAt: string;
  routineId?: string;
  exercises: WorkoutExercise[];
  notes?: string;
  /** Where it was recorded. */
  device?: string;
  /** Typed in afterwards rather than recorded as it happened. */
  byHand?: boolean;
  /**
   * Brought in from another app's export (importExport.ts): which app, and when. It counts for bests, suggestions and
   * the muscle map like any workout, but earns XP only when it was done within the IMPORTED_XP_DAYS before it was
   * brought in (history isn't paid for twice).
   */
  imported?: { from: ImportSource; at: string };
  /** The agent that recorded it, from what the person told it they did (the Temple's rule for agents: `said`). */
  recordedBy?: string;
  /**
   * A run, walk, hike or ride: what it came to, worked out from its track (kept apart in
   * temple_tracks under the workout's id). Its one exercise is the activity itself (`activity:run`…), whose set holds
   * the moving time and distance, so everything that reads workouts' cardio sets sees it.
   */
  activity?: ActivitySummary;
  updatedAt: string;
}

/** Where a workout brought in came from: a lifting app's file, or (runs, walks and rides) a route file, another app's export, Health Connect. */
export type ImportSource = 'strong' | 'hevy' | 'csv' | 'gpx' | 'tcx' | 'fit' | 'strava' | 'garmin' | 'health';
const SOURCES: ImportSource[] = ['strong', 'hevy', 'csv', 'gpx', 'tcx', 'fit', 'strava', 'garmin', 'health'];

export const IMPORT_SOURCE_WORDS: Record<ImportSource, string> = { strong: 'Strong', hevy: 'Hevy', csv: 'a CSV file', gpx: 'a GPX file', tcx: 'a TCX file', fit: 'a FIT file', strava: 'Strava', garmin: 'Garmin', health: 'Health Connect' };

const num = (v: unknown, lo: number, hi: number, digits = 0): number | undefined => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) return undefined;
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const iso = (v: unknown) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : undefined);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[A-Za-z0-9_-]{1,100}$/;
const MUSCLE = /^[a-z][a-z_]{1,40}$/;
const muscleIds = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((m): m is string => typeof m === 'string' && MUSCLE.test(m)))].slice(0, 8) : []);

function cleanDoneSet(value: unknown): DoneSet | null {
  const s = value as Partial<DoneSet> | null;
  if (!s || typeof s !== 'object') return null;
  const out: DoneSet = { kind: s.kind === 'warmup' || s.kind === 'drop' ? s.kind : 'work' };
  const reps = num(s.reps, 0, 1000);
  const weight = num(s.weightKg, 0, 1000, 2);
  const seconds = num(s.seconds, 1, 6 * 3600);
  const metres = num(s.metres, 1, 500_000);
  const rir = num(s.rir, 0, 10);
  if (reps !== undefined) out.reps = reps;
  if (weight !== undefined) out.weightKg = weight;
  if (seconds !== undefined) out.seconds = seconds;
  if (metres !== undefined) out.metres = metres;
  if (rir !== undefined) out.rir = rir;
  const steps = num(s.steps, 1, 200_000);
  if (steps !== undefined) out.steps = steps;
  if (s.side === 'left' || s.side === 'right') out.side = s.side;
  const at = iso(s.at);
  if (at) out.at = at;
  // A set with nothing in it wasn't done.
  return out.reps !== undefined || out.seconds !== undefined || out.metres !== undefined ? out : null;
}

export function cleanWorkout(value: unknown): Workout | null {
  const w = value as Partial<Workout> | null;
  if (!w || typeof w !== 'object' || typeof w.id !== 'string' || !ID.test(w.id) || typeof w.day !== 'string' || !DAY.test(w.day)) return null;
  const startedAt = iso(w.startedAt);
  if (!startedAt) return null;
  const endedAt = iso(w.endedAt) ?? startedAt;
  const exercises = (Array.isArray(w.exercises) ? w.exercises : [])
    .map((value): WorkoutExercise | null => {
      const e = value as Partial<WorkoutExercise> | null;
      if (!e || typeof e !== 'object' || !(isExerciseRef(e.exercise) || (typeof e.exercise === 'string' && isActivityRef(e.exercise)))) return null;
      const sets = (Array.isArray(e.sets) ? e.sets : []).map(cleanDoneSet).filter((s): s is DoneSet => s !== null).slice(0, 40);
      if (!sets.length) return null;
      const primary = muscleIds(e.primary);
      const secondary = muscleIds(e.secondary);
      const met = num(e.met, 1, 25, 1);
      return { exercise: e.exercise, name: str(e.name, 120) || 'Exercise', ...(CATEGORIES.includes(e.category as ExerciseCategory) ? { category: e.category } : {}), ...(primary.length ? { primary } : {}), ...(secondary.length ? { secondary } : {}), ...(met !== undefined ? { met } : {}), sets,...(str(e.group, 40) ? { group: str(e.group, 40) } : {}), ...(str(e.notes, 500) ? { notes: str(e.notes, 500) } : {}) };
    })
    .filter((e): e is WorkoutExercise => e !== null)
    .slice(0, 40);
  return {
    id: w.id,
    day: w.day,
    title: str(w.title, 80) || 'Workout',
    startedAt,
    endedAt: Date.parse(endedAt) >= Date.parse(startedAt) ? endedAt : startedAt,
    ...(typeof w.routineId === 'string' && ID.test(w.routineId) ? { routineId: w.routineId } : {}),
    exercises,
    ...(str(w.notes, 2000) ? { notes: str(w.notes, 2000) } : {}),
    ...(str(w.device, 80) ? { device: str(w.device, 80) } : {}),
    ...(w.byHand === true ? { byHand: true } : {}),
    ...(w.imported && typeof w.imported === 'object' && SOURCES.includes(w.imported.from) && iso(w.imported.at) ? { imported: { from: w.imported.from, at: iso(w.imported.at)! } } : {}),
    ...(str(w.recordedBy, 80) ? { recordedBy: str(w.recordedBy, 80) } : {}),
    ...(w.activity !== undefined && cleanActivity(w.activity) ? { activity: cleanActivity(w.activity)! } : {}),
    updatedAt: iso(w.updatedAt) ?? endedAt,
  };
}

/** How long it took, in minutes. */
export const workoutMinutes = (w: Workout) => Math.max(0, Math.round((Date.parse(w.endedAt) - Date.parse(w.startedAt)) / 60_000));
/** Work sets done (warm-ups aren't counted). */
export const workSets = (w: Workout) => w.exercises.reduce((n, e) => n + e.sets.filter((s) => s.kind !== 'warmup').length, 0);
/** Weight lifted in all (kg × reps, work sets), the number lifting apps call volume. */
export const workoutVolumeKg = (w: Workout) => w.exercises.reduce((n, e) => n + e.sets.filter((s) => s.kind !== 'warmup').reduce((m, s) => m + (s.weightKg ?? 0) * (s.reps ?? 0), 0), 0);
