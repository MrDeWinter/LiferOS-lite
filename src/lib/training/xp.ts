import type { TempleEntry } from '../temple/record';
import { addDays, dayOfTime } from '../temple/days';
import type { TempleRoutine } from './plan';
import { workoutMinutes, type DoneSet, type Workout, type WorkoutExercise } from './workout';
import { workoutEffort } from '../temple/bodyStats';
import { BEST_DISTANCES, isDistanceSport } from './track';
import { DEFAULT_GOAL_SPORTS, distanceWords, type WeekGoal } from './activity';

/**
 * What recorded workouts earn, by fixed rules only, as entries under "training:" keys on the
 * day each workout was done (so each counts once, whichever window or device works it out, and the day's XP limit
 * holds). Pure. Worked out again for the last TRAINING_XP_DAYS days whenever workouts change (sync.ts), so a
 * workout changed or deleted within that time changes its XP too; older days keep what they gave.
 *
 * - Strength: 3 XP for each set done (warm-ups count nothing), 15 for a session of 4 sets or more.
 * - A personal best: 10 XP, for an estimated one-rep max (Epley) above every earlier session's, once the exercise has
 *   3 sessions behind it (a first session is always a "best"), 3 a session at most.
 * - A week with every planned session done (a plan on set days): 30 XP, on the day the last one was done.
 * - Cardio in a workout: 2 XP a minute from 10 minutes, to Conditioning, as Health Connect's workouts.
 * - Stretching in a workout: 1 XP a minute from 3 minutes, to Recovery.
 * - A workout brought in from another app earns XP only when it was done within the IMPORTED_XP_DAYS before it was
 *   brought in (older history counts for bests, suggestions and the week's muscles, never for XP or a planned week).
 * - A workout an agent recorded from what the person told it earns as any other, its entries marked as the agent's.
 * - A run, walk, hike or ride: 2 XP a moving minute from 10
 *   minutes to Conditioning, with the effort bonus Health Connect workouts get (the body's factor, and minutes at a
 *   hard heart rate counting double, ×2 at most). A run's new best time over 1 km, 5 km, 10 km, a half or a full
 *   marathon: 10 XP, once 3 earlier runs covered that distance, 3 a run at most. A week reaching the person's own
 *   weekly distance: 30 XP, on the day it was reached.
 * - A workout on the clock (Stage 5, 2026-12-06): intervals, a swim, sport, a cardio machine or anything else earns as a
 *   walk does (2 XP a minute from 10, the effort bonus); yoga as stretching (1 XP a minute from 3, to Recovery); strength
 *   by its sets as ever (its clock and heart rate only show how it went), so nothing is counted twice.
 */

export const TRAINING_XP_DAYS = 14;
export const SET_XP = 3;
export const SESSION_XP = 15;
export const SESSION_SETS = 4;
export const RECORD_XP = 10;
export const RECORDS_A_SESSION = 3;
/** Sessions of an exercise before a best counts (a first session can't beat anything). */
export const RECORD_AFTER = 3;
export const WEEK_XP = 30;
export const CARDIO_XP_PER_MINUTE = 2;
export const CARDIO_MIN_MINUTES = 10;
export const STRETCH_XP_PER_MINUTE = 1;
export const STRETCH_MIN_MINUTES = 3;

export const IMPORTED_XP_DAYS = 7;
export const ACTIVITY_BEST_XP = 10;
export const ACTIVITY_BESTS_A_RUN = 3;
/** Earlier runs that covered a distance before a best over it counts. */
export const ACTIVITY_BEST_AFTER = 3;
export const WEEK_DISTANCE_XP = 30;

/** What else the rules need: the body's effort factor (bodyStats.ts effortOf) and the person's weekly distance. */
export interface TrainingXpExtra {
  effort?: number;
  weekGoal?: WeekGoal;
}

export const isTrainingKey = (key: string) => key.startsWith('training:');

/** Whether a workout earns XP at all (one brought in from another app only when it was done just before it came in). */
export const earnsXp = (w: Pick<Workout, 'day' | 'imported'>): boolean => !w.imported || w.day >= addDays(dayOfTime(w.imported.at), -(IMPORTED_XP_DAYS - 1));

/** What an exercise's sets count toward: strength (lifting, jumps, holds), cardio or stretching. */
export const xpKind = (e: WorkoutExercise): 'strength' | 'cardio' | 'stretching' => (e.category === 'cardio' ? 'cardio' : e.category === 'stretching' ? 'stretching' : 'strength');

const done = (e: WorkoutExercise) => e.sets.filter((s) => s.kind !== 'warmup');

/** Estimated one-rep max (Epley), from a set's weight and reps; reps past 12 say little about a max, so they stop counting. */
export function oneRepMax(set: DoneSet): number {
  const reps = Math.min(set.reps ?? 0, 12);
  const kg = set.weightKg ?? 0;
  if (reps <= 0 || kg <= 0) return 0;
  return reps === 1 ? kg : kg * (1 + reps / 30);
}

/** An exercise's best estimated max in a workout, and the set that made it. */
export function bestOf(e: WorkoutExercise): { max: number; set?: DoneSet } {
  let best: { max: number; set?: DoneSet } = { max: 0 };
  for (const s of done(e)) {
    const max = oneRepMax(s);
    if (max > best.max) best = { max, set: s };
  }
  return best;
}

const minutesOf = (sets: DoneSet[]) => Math.floor(sets.reduce((n, s) => n + (s.seconds ?? 0), 0) / 60);
const kg = (n: number) => (Math.round(n * 4) / 4).toLocaleString('en-GB', { maximumFractionDigits: 2 });

/** The personal bests in a workout: exercises beating every earlier session's estimated max (with enough sessions). */
export function recordsIn(workout: Workout, earlier: readonly Workout[]): { exercise: WorkoutExercise; set: DoneSet; max: number; before: number }[] {
  const out: { exercise: WorkoutExercise; set: DoneSet; max: number; before: number }[] = [];
  for (const e of workout.exercises) {
    if (xpKind(e) !== 'strength') continue;
    const best = bestOf(e);
    if (!best.set) continue;
    let sessions = 0;
    let before = 0;
    for (const w of earlier) {
      if (w.id === workout.id || w.startedAt >= workout.startedAt) continue;
      const same = w.exercises.filter((x) => x.exercise === e.exercise);
      if (!same.length) continue;
      sessions += 1;
      for (const x of same) before = Math.max(before, bestOf(x).max);
    }
    // A best is a real step up (half a percent), not the same weight typed again.
    if (sessions >= RECORD_AFTER && best.max > before * 1.005) out.push({ exercise: e, set: best.set, max: best.max, before });
  }
  return out.sort((a, b) => b.max / (b.before || 1) - a.max / (a.before || 1)).slice(0, RECORDS_A_SESSION);
}

/**
 * The entries recorded workouts give, by day, for the given days. `all` is every workout the person has (for bests
 * and the week), `routines` their plan (for the week on set days).
 */
export function trainingEntries(all: readonly Workout[], routines: readonly TempleRoutine[], schedule: 'weekly' | 'rotation', weekStart: (day: string) => string, days: readonly string[], extra: TrainingXpExtra = {}): Record<string, Record<string, TempleEntry>> {
  const out: Record<string, Record<string, TempleEntry>> = {};
  const wanted = new Set(days);
  const put = (day: string, key: string, entry: TempleEntry, w?: Workout) => {
    (out[day] ??= {})[key] = w?.recordedBy ? { ...entry, by: w.recordedBy } : entry;
  };
  for (const w of all) {
    if (!wanted.has(w.day) || !earnsXp(w)) continue;
    const strength = w.exercises.filter((e) => xpKind(e) === 'strength');
    const sets = strength.reduce((n, e) => n + done(e).length, 0);
    if (sets > 0) put(w.day, `training:${w.id}`, { kind: 'training', label: `${w.title}: ${sets} ${sets === 1 ? 'set' : 'sets'}`, at: w.endedAt, xp: { 'vitality.strength': sets * SET_XP }, amount: sets, ref: 'training' }, w);
    if (sets >= SESSION_SETS) put(w.day, `training:${w.id}:session`, { kind: 'training', label: `Finished ${w.title} (${workoutMinutes(w)} min)`, at: w.endedAt, xp: { 'vitality.strength': SESSION_XP }, amount: workoutMinutes(w), ref: 'training' }, w);
    // A run, walk, hike or ride, or a workout on the clock (intervals, a swim, sport…): its moving minutes, with the
    // effort bonus. Strength earns by its sets (the clock and the heart only show how it went) and yoga as stretching.
    const a = w.activity;
    if (a && a.sport !== 'strength' && a.sport !== 'yoga') {
      const minutes = Math.floor(a.movingS / 60);
      if (minutes >= CARDIO_MIN_MINUTES) {
        const factor = workoutEffort(extra.effort ?? 1, minutes, a.vigorousMin ?? 0);
        const what = isDistanceSport(a.sport) ? `${w.title}, ${distanceWords(a.distanceM, a.splitUnit)} in ${minutes} min` : `${w.title}, ${minutes} min`;
        const words = [what, a.vigorousMin ? `${a.vigorousMin} min vigorous` : null].filter(Boolean).join(', ');
        put(w.day, `training:${w.id}:cardio`, { kind: 'workout', label: `${words}${factor > 1.005 ? ` (effort ×${factor.toFixed(2)})` : ''}`, at: w.endedAt, xp: { 'vitality.conditioning': Math.round(minutes * CARDIO_XP_PER_MINUTE * factor) }, amount: minutes, ref: 'training' }, w);
      }
    }
    if (a && isDistanceSport(a.sport)) {
      // No XP of its own: what quests of distance and activities count (quests.ts), each activity once.
      put(w.day, `training:${w.id}:moved`, { kind: 'workout', label: `${w.title}, ${distanceWords(a.distanceM, a.splitUnit)}`, at: w.endedAt, xp: {}, amount: Math.round(a.distanceM), ref: `activity:${a.sport}` }, w);
      for (const best of activityBestsIn(w, all)) {
        put(w.day, `training:record:${w.id}:${best.key}`, { kind: 'record', label: `New best: ${best.label} in ${clock(best.seconds)}`, at: w.endedAt, xp: { 'vitality.conditioning': ACTIVITY_BEST_XP }, amount: best.seconds, ref: 'training' }, w);
      }
    }
    if (!a || a.sport === 'strength') {
      const cardio = minutesOf(w.exercises.filter((e) => xpKind(e) === 'cardio').flatMap(done));
      if (cardio >= CARDIO_MIN_MINUTES) put(w.day, `training:${w.id}:cardio`, { kind: 'workout', label: `Cardio in ${w.title} (${cardio} min)`, at: w.endedAt, xp: { 'vitality.conditioning': cardio * CARDIO_XP_PER_MINUTE }, amount: cardio, ref: 'training' }, w);
    }
    const stretch = minutesOf(w.exercises.filter((e) => xpKind(e) === 'stretching').flatMap(done));
    if (stretch >= STRETCH_MIN_MINUTES) put(w.day, `training:${w.id}:stretch`, { kind: 'training', label: a?.sport === 'yoga' ? `${w.title} (${stretch} min)` : `Stretching in ${w.title} (${stretch} min)`, at: w.endedAt, xp: { 'vitality.recovery': stretch * STRETCH_XP_PER_MINUTE }, amount: stretch, ref: 'training' }, w);
    for (const r of recordsIn(w, all)) {
      put(w.day, `training:record:${w.id}:${r.exercise.exercise}`, { kind: 'record', label: `New best: ${r.exercise.name}, ${kg(r.set.weightKg ?? 0)} kg × ${r.set.reps}`, at: w.endedAt, xp: { 'vitality.strength': RECORD_XP }, amount: Math.round(r.max * 10) / 10, ref: 'training' }, w);
    }
  }
  // The person's weekly distance, on the day it was reached.
  if (extra.weekGoal) {
    const goal = extra.weekGoal;
    const sports = goal.sports.length ? goal.sports : DEFAULT_GOAL_SPORTS;
    const byWeek = new Map<string, Workout[]>();
    for (const w of all) {
      if (!w.activity || !sports.includes(w.activity.sport) || !earnsXp(w)) continue;
      const week = weekStart(w.day);
      byWeek.set(week, [...(byWeek.get(week) ?? []), w]);
    }
    for (const [week, list] of byWeek) {
      let metres = 0;
      for (const w of [...list].sort((a, b) => a.startedAt.localeCompare(b.startedAt))) {
        metres += w.activity!.distanceM;
        if (metres >= goal.km * 1000) {
          if (wanted.has(w.day)) put(w.day, `training:distance-week:${week}`, { kind: 'training-week', label: `Your weekly distance: ${distanceWords(metres, 'km', 1)} of ${goal.km} km`, at: w.endedAt, xp: { 'vitality.conditioning': WEEK_DISTANCE_XP }, amount: Math.round(metres / 100) / 10, ref: 'training' });
          break;
        }
      }
    }
  }
  // The week on a plan of set days: every planned session done (each routine as many times as its days).
  if (schedule === 'weekly') {
    const planned = routines.reduce((n, r) => n + (r.exercises.length ? r.days.length : 0), 0);
    if (planned > 0) {
      const byWeek = new Map<string, Workout[]>();
      for (const w of all) {
        if (!w.routineId || !earnsXp(w) || !routines.some((r) => r.id === w.routineId)) continue;
        const week = weekStart(w.day);
        byWeek.set(week, [...(byWeek.get(week) ?? []), w]);
      }
      for (const [week, list] of byWeek) {
        const ordered = [...list].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
        // Each routine counts up to its own days (a third Push doesn't stand in for a missed Legs).
        const count = new Map<string, number>();
        let reached = 0;
        for (const w of ordered) {
          const routine = routines.find((r) => r.id === w.routineId)!;
          const n = (count.get(routine.id) ?? 0) + 1;
          count.set(routine.id, n);
          if (n <= routine.days.length) reached += 1;
          if (reached === planned) {
            if (wanted.has(w.day)) put(w.day, `training:week:${week}`, { kind: 'training-week', label: `Every planned session this week (${planned})`, at: w.endedAt, xp: { 'vitality.strength': WEEK_XP }, amount: planned, ref: 'training' });
            break;
          }
        }
      }
    }
  }
  return out;
}

const clock = (seconds: number) => {
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
};

/**
 * A run's new bests: a distance where it was faster than every earlier run (by its start), once ACTIVITY_BEST_AFTER
 * earlier runs covered that distance, the biggest steps first, ACTIVITY_BESTS_A_RUN at most. Only runs count (a walk
 * or a ride isn't a race against the clock here).
 */
export function activityBestsIn(workout: Workout, earlier: readonly Workout[]): { key: string; label: string; seconds: number; before: number }[] {
  const a = workout.activity;
  if (!a || a.sport !== 'run' || !a.bests) return [];
  const out: { key: string; label: string; seconds: number; before: number }[] = [];
  for (const d of BEST_DISTANCES) {
    if (!d.xp) continue;
    const mine = a.bests[d.key];
    if (mine === undefined) continue;
    let runs = 0;
    let before = Infinity;
    for (const w of earlier) {
      if (w.id === workout.id || w.startedAt >= workout.startedAt || w.activity?.sport !== 'run') continue;
      const theirs = w.activity.bests?.[d.key];
      if (theirs === undefined) continue;
      runs += 1;
      before = Math.min(before, theirs);
    }
    // A real step (a second at least), not the same run timed again.
    if (runs >= ACTIVITY_BEST_AFTER && mine < before - 0.5) out.push({ key: d.key, label: d.label, seconds: mine, before });
  }
  return out.sort((x, y) => x.seconds / x.before - y.seconds / y.before).slice(0, ACTIVITY_BESTS_A_RUN);
}

/** A usual stride on foot (metres), for a walk or run whose steps weren't counted: walking and hiking, running. */
const STRIDE_M = { walk: 0.75, hike: 0.7, run: 1.05 } as const;

/**
 * The steps taken in a workout that earned XP for its minutes (a run, walk or hike of 10 minutes or more, or 10 minutes
 * of cardio sets), which it counts, so the day's steps don't count them again (health.ts healthEntries). From the
 * steps the phone counted during it; else its cadence over its moving time; else its distance by a usual stride.
 */
export function stepsInWorkout(w: Workout): number {
  if (!earnsXp(w)) return 0;
  const counted = (sets: DoneSet[]) => sets.reduce((n, s) => n + (s.steps ?? 0), 0);
  const a = w.activity;
  if (a && a.sport !== 'strength') {
    if (Math.floor(a.movingS / 60) < CARDIO_MIN_MINUTES || a.sport === 'ride') return 0;
    const own = counted(w.exercises.flatMap(done));
    if (own > 0) return own;
    if (a.sport !== 'run' && a.sport !== 'walk' && a.sport !== 'hike') return 0;
    if (a.avgCad && a.avgCad > 30) return Math.round((a.avgCad * a.movingS) / 60);
    return Math.round(a.distanceM / STRIDE_M[a.sport]);
  }
  const cardio = w.exercises.filter((e) => xpKind(e) === 'cardio').flatMap(done);
  return minutesOf(cardio) >= CARDIO_MIN_MINUTES ? counted(cardio) : 0;
}

/** The steps a day's recorded workouts count themselves (stepsInWorkout), for that day's steps. */
export const stepsInRecorded = (workouts: readonly Workout[], day: string): number => workouts.reduce((n, w) => n + (w.day === day ? stepsInWorkout(w) : 0), 0);

/** Whether a Health Connect workout is one recorded here (it overlaps a recorded workout by more than half its time). */
export function recordedHere(start: string, end: string, workouts: readonly Workout[]): boolean {
  const a = Date.parse(start);
  const b = Date.parse(end);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return false;
  return workouts.some((w) => {
    const overlap = Math.min(b, Date.parse(w.endedAt)) - Math.max(a, Date.parse(w.startedAt));
    return overlap > (b - a) / 2;
  });
}
