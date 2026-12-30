import type { DayChange } from '../temple/backend';
import { record, templeState } from '../temple/store';
import { duplicateImports } from './sameActivity';
import { deleteWorkouts, workoutsState } from './workoutStore';

let running: Promise<number> | null = null;

/** A workout's own entries on its day (its XP, its bests, what it moved), as xpOfWorkout reads them. */
const isEntryOf = (key: string, id: string) => key === `training:${id}` || key.startsWith(`training:${id}:`) || key.startsWith(`training:record:${id}:`);

/**
 * Takes out Health Connect's extra copies of activities LiferOS keeps (sameActivity.ts), with their routes: run by the
 * Temple's leader whenever workouts change, and after the phone saves an activity. Their XP goes with them: on every
 * day, since syncTrainingXp counts only the last two weeks again and copies go back further. Answers how many went.
 */
export function takeOutCopies(personId: string): Promise<number> {
  if (running) return running;
  const s = workoutsState();
  const temple = templeState();
  if (s.personId !== personId || s.status !== 'ready' || temple.personId !== personId || temple.status !== 'ready') return Promise.resolve(0);
  const ids = duplicateImports(s.workouts);
  if (!ids.length) return Promise.resolve(0);
  const copies = s.workouts.filter((w) => ids.includes(w.id));
  running = deleteWorkouts(ids)
    .then(() => {
      const changes: DayChange[] = [];
      for (const day of new Set(copies.map((w) => w.day))) {
        const here = copies.filter((w) => w.day === day).map((w) => w.id);
        const remove = Object.keys(templeState().days[day]?.entries ?? {}).filter((key) => here.some((id) => isEntryOf(key, id)));
        if (remove.length) changes.push({ day, remove });
      }
      if (changes.length) record(changes);
      return ids.length;
    })
    .catch(() => 0)
    .finally(() => {
      running = null;
    });
  return running;
}
