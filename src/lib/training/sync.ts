import { startOfWeek } from '../region';
import { addDays, dateOf, dayKey } from '../temple/days';
import type { DayChange } from '../temple/backend';
import type { TempleEntry, TempleTraining } from '../temple/record';
import { record, templeState } from '../temple/store';
import { achieveGoal } from '../temple/goals';
import type { TempleGoal } from '../temple/record';
import { targetReachedIn } from './progress';
import { planRoutines, trainingItemId } from './plan';
import { workoutsState } from './workoutStore';
import { isTrainingKey, trainingEntries, TRAINING_XP_DAYS } from './xp';
import { bodyFacts } from '../temple/healthStore';
import { effortOf } from '../temple/bodyStats';
import { stableJson } from '../jsonText';

/**
 * Recorded workouts' XP on the Temple's record (xp.ts has the rules): the entries for the last TRAINING_XP_DAYS
 * days worked out from every workout and put on their days, replacing ones that changed and taking out ones whose
 * workout went. Safe from any window and any device (each entry has its own key); runs where a workout is saved
 * (the window answering the phone) and in the Temple's leader whenever workouts change.
 */

const weekStartOf = (day: string) => dayKey(startOfWeek(dateOf(day)));
const sameEntry = (a: TempleEntry | undefined, b: TempleEntry) => Boolean(a) && a!.label === b.label && a!.amount === b.amount && a!.kind === b.kind && stableJson(a!.xp) === stableJson(b.xp);

export function syncTrainingXp(personId: string, today = dayKey()): void {
  const temple = templeState();
  const workouts = workoutsState();
  if (temple.status !== 'ready' || temple.personId !== personId || workouts.personId !== personId || workouts.status !== 'ready') return;
  const routines = planRoutines(temple.items);
  const settings = temple.items.find((i): i is TempleTraining => i.kind === 'training' && i.id === trainingItemId(personId));
  const days = Array.from({ length: TRAINING_XP_DAYS }, (_, i) => addDays(today, -i));
  // Runs, walks and rides get the effort bonus from the person's body, and the weekly distance they set.
  const want = trainingEntries(workouts.workouts, routines, settings?.schedule ?? 'weekly', weekStartOf, days, { effort: effortOf(bodyFacts(personId)), weekGoal: settings?.weekGoal });
  const changes: DayChange[] = [];
  for (const day of days) {
    const wanted = want[day] ?? {};
    const have = temple.days[day]?.entries ?? {};
    const replace: Record<string, TempleEntry> = {};
    for (const [key, entry] of Object.entries(wanted)) if (!sameEntry(have[key], entry)) replace[key] = entry;
    const remove = Object.keys(have).filter((key) => isTrainingKey(key) && !wanted[key]);
    if (Object.keys(replace).length || remove.length) changes.push({ day, ...(Object.keys(replace).length ? { replace } : {}), ...(remove.length ? { remove } : {}) });
  }
  if (changes.length) record(changes);
  reachGoalTargets(workouts.workouts);
}

/**
 * Goals with a target ("Squat 100 kg × 5") reached by a workout since the goal was set: reached, on that workout's
 * time. Safe from any window or device (the goal's XP has one key); a workout deleted afterwards leaves it reached.
 */
function reachGoalTargets(workouts: Parameters<typeof targetReachedIn>[1]): void {
  for (const goal of templeState().items) {
    if (goal.kind !== 'goal' || goal.status !== 'active' || !(goal as TempleGoal).target) continue;
    const hit = targetReachedIn((goal as TempleGoal).target!, workouts, goal.createdAt);
    if (hit) achieveGoal(goal as TempleGoal, hit.workout.endedAt);
  }
}

/** XP a workout earned, from the record (once its entries are on it). */
export function xpOfWorkout(id: string, day: string): number {
  const entries = templeState().days[day]?.entries ?? {};
  let xp = 0;
  for (const [key, entry] of Object.entries(entries)) {
    if (key === `training:${id}` || key.startsWith(`training:${id}:`) || key.startsWith(`training:record:${id}:`)) xp += Object.values(entry.xp).reduce((n, v) => n + (v ?? 0), 0);
  }
  return xp;
}
