import { useMemo } from 'react';
import { newTempleId } from '../temple/actions';
import { deleteItem, saveItem, templeState, useTemple } from '../temple/store';
import type { Exercise, ExerciseRef } from './library';
import { accepted, inOrder, newTraining, ownExercise, planRoutines, routineSuggestions, routinesFromStarter, trainingItemId, undone, type StarterPlan, type TempleOwnExercise, type TempleRoutine, type TempleTraining } from './plan';
import { useRepdb } from './repdb';

/**
 * Training's changes, through the Temple's own store (every window and device shows them at once), and what the
 * screens read: the person's routines in order, their own exercises, their settings, and the library (RepDB's and
 * their own together).
 */

/** The person's plan (without agents' suggestions, which wait in useRoutineSuggestions). */
export function useRoutines(): TempleRoutine[] {
  const items = useTemple((s) => s.items);
  return useMemo(() => planRoutines(items), [items]);
}

/** Agents' routines and changes waiting for the person's Accept or Not now, newest first. */
export function useRoutineSuggestions(): TempleRoutine[] {
  const items = useTemple((s) => s.items);
  return useMemo(() => routineSuggestions(items), [items]);
}

/** The person takes up an agent's suggestion: a change goes into its routine, a new routine joins the plan. */
export function acceptRoutine(id: string): boolean {
  const items = templeState().items;
  const suggestion = routineSuggestions(items).find((r) => r.id === id);
  if (!suggestion) return false;
  const { save, remove } = accepted(suggestion, planRoutines(items));
  saveItem(save);
  if (remove) deleteItem(remove);
  return true;
}

/** The person passes on a suggestion ("Not now"): it goes. Answers whether there was one. */
export function dismissRoutine(id: string): boolean {
  if (!routineSuggestions(templeState().items).some((r) => r.id === id)) return false;
  deleteItem(id);
  return true;
}

/** Takes back the change an agent made to a routine itself. Answers whether there was one to take back. */
export function undoRoutineChange(id: string): boolean {
  const routine = planRoutines(templeState().items).find((r) => r.id === id);
  const back = routine ? undone(routine) : null;
  if (!back) return false;
  saveItem(back);
  return true;
}

export function useOwnExercises(): TempleOwnExercise[] {
  const items = useTemple((s) => s.items);
  return useMemo(() => items.filter((i): i is TempleOwnExercise => i.kind === 'exercise').sort((a, b) => a.title.localeCompare(b.title)), [items]);
}

/** The person's settings, or the defaults until they change one. */
export function useTraining(): TempleTraining {
  const personId = useTemple((s) => s.personId) ?? '';
  const stored = useTemple((s) => s.items.find((i): i is TempleTraining => i.kind === 'training' && i.id === trainingItemId(s.personId ?? '')));
  return useMemo(() => stored ?? newTraining(personId), [stored, personId]);
}

/** RepDB's exercises and the person's own, and each by its ref. */
export function useExercises(): { exercises: Exercise[]; byRef: Map<ExerciseRef, Exercise> } {
  const repdb = useRepdb((s) => s.exercises);
  const own = useOwnExercises();
  return useMemo(() => {
    const exercises = [...own.map(ownExercise), ...repdb];
    return { exercises, byRef: new Map(exercises.map((e) => [e.ref, e])) };
  }, [repdb, own]);
}

export function saveTraining(patch: Partial<Omit<TempleTraining, 'kind' | 'id'>>): void {
  const personId = templeState().personId;
  if (!personId) return;
  const current = templeState().items.find((i): i is TempleTraining => i.kind === 'training' && i.id === trainingItemId(personId)) ?? newTraining(personId);
  saveItem({ ...current, ...patch });
}

export const newRoutineId = () => newTempleId('routine');
/** The person's own change: an agent's earlier change to it can't be undone on its own after this. */
export const saveRoutine = (routine: TempleRoutine) => {
  const { changedBy: _c, ...mine } = routine;
  saveItem(mine);
};
export const removeRoutine = (id: string) => deleteItem(id);

/** The next place at the end of the person's list. */
export const lastPosition = (routines: readonly TempleRoutine[]) => routines.reduce((n, r) => Math.max(n, r.position), 0);

/** A starter plan added as routines after the person's own, and the schedule it's meant for. */
export function addStarter(plan: StarterPlan, routines: readonly TempleRoutine[]): TempleRoutine[] {
  const made = routinesFromStarter(plan, lastPosition(routines), newRoutineId);
  for (const r of made) saveItem(r);
  if (!routines.length) saveTraining({ schedule: plan.schedule });
  return made;
}

/** Moves a routine one place up or down (its position swaps with its neighbour's). */
export function moveRoutine(routines: readonly TempleRoutine[], id: string, by: -1 | 1): void {
  const list = inOrder(routines);
  const at = list.findIndex((r) => r.id === id);
  const other = list[at + by];
  if (at < 0 || !other) return;
  const here = list[at];
  // Positions that were never set apart (equal) are spread out first.
  const a = here.position === other.position ? at + 1 : here.position;
  const b = here.position === other.position ? at + 1 + by : other.position;
  saveItem({ ...here, position: b });
  saveItem({ ...other, position: a });
}

export const newOwnExerciseId = () => newTempleId('exercise');
export const saveOwnExercise = (exercise: TempleOwnExercise) => saveItem(exercise);
/** Removes the person's own exercise; routines that had it keep a line saying it's gone (their ref no longer finds it). */
export const removeOwnExercise = (id: string) => deleteItem(id);
