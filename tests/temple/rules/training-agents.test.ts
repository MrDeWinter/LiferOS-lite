import assert from 'node:assert/strict';
// Plain JavaScript, shared with the server.
import { areaOf, levelOf, normalizeAccess, presetArea, withNewParts } from '../../../src/lib/connector/areas.mjs';
import { TOOLS, mayUse, toolsFor } from '../../../src/lib/connector/tools.mjs';
import { SETUP_PARTS, SPECIALISTS, specialistFor } from '../../../src/lib/connector/team.mjs';
import { cleanItem } from 'TEMPLE/record';
import { connectTemple, saveItem, templeState } from 'TEMPLE/store';
import { accepted, changeLines, planRoutines, routineSuggestions, shapeOf, undone, type TempleRoutine } from 'LIB/training/plan';
import { cleanWorkout, type Workout } from 'LIB/training/workout';
import { IMPORTED_XP_DAYS, earnsXp, trainingEntries } from 'LIB/training/xp';
import { connectWorkouts, workoutsState } from 'LIB/training/workoutStore';
import { acceptRoutine, dismissRoutine, undoRoutineChange } from 'LIB/training/actions';
import { runTempleTool } from 'LIB/connector/temple';
import { coachBrief } from 'LIB/training/coach';
import { gamemasterBrief } from 'TEMPLE/gamemaster';

/** Stage 4: Training in the Temple's AI area, agents' suggestions, the Coach, and imported XP. */

// ---- The area: Training is ordinary; changing routines directly only with Full or the person's own tick ----
const temple = areaOf('temple');
const rights = (level: string) => presetArea(temple, level).rights;
assert.deepEqual(rights('read').training, { read: true, create: false, edit: false, delete: false }, 'Read reads training');
assert.deepEqual(rights('change').training, { read: true, create: true, edit: true, delete: false }, 'Change suggests and records (an ordinary part)');
assert.deepEqual(rights('change').routines, { read: false, create: false, edit: false, delete: false }, 'Change never changes routines directly');
assert.deepEqual(rights('full').routines, { read: false, create: false, edit: true, delete: true }, 'Full does');
const ticked = normalizeAccess({ temple: { level: 'change', rights: { routines: { edit: true, delete: true } } } }, null);
assert.equal(ticked.temple.rights.routines.edit, true, 'the person’s own tick at Change');
assert.equal(levelOf(temple, ticked.temple), 'custom');
// A connection kept from before Training (the Gamemaster's, at Change) gets it as Change gives it.
const old = normalizeAccess({ temple: { level: 'change' } }, null);
delete (old.temple.rights as Record<string, unknown>).training;
delete (old.temple.rights as Record<string, unknown>).routines;
const now = withNewParts(old);
assert.equal(now.temple.rights.training.create, true);
assert.equal(now.temple.rights.routines.edit, false);
assert.equal(normalizeAccess({}, now).temple.level, 'change', 'still Change');

const names = (a: object) => toolsFor({ access: a }).map((t: { name: string }) => t.name).filter((n: string) => n.startsWith('temple_'));
const reading = names(normalizeAccess({ temple: { level: 'read' } }, null));
assert.ok(['temple_training', 'temple_list_workouts', 'temple_training_progress', 'temple_find_exercises'].every((n) => reading.includes(n)), 'reading training');
assert.ok(!reading.includes('temple_suggest_routine') && !reading.includes('temple_record_workout'));
const changing = names(normalizeAccess({ temple: { level: 'change' } }, null));
assert.ok(changing.includes('temple_suggest_routine') && changing.includes('temple_record_workout'));
assert.ok(!changing.includes('temple_change_routine'), 'no direct changes at Change');
assert.ok(names(normalizeAccess({ temple: { level: 'full' } }, null)).includes('temple_change_routine'));
assert.ok(names(ticked).includes('temple_change_routine'));

// The Training coach is a specialist, but never added when an organization is set up (opt-in).
const coach = SPECIALISTS.find((s: { kind: string }) => s.kind === 'training-coach');
assert.ok(coach && coach.levels.temple === 'change');
assert.ok(!SETUP_PARTS.some((p: { id: string }) => specialistFor(p.id)?.kind === 'training-coach'), 'no setup part brings it');
assert.equal(specialistFor('temple')?.kind, 'gamemaster', 'the Temple’s own specialist is still the Gamemaster');
assert.match(coachBrief('review', 'Sam').description, /temple_training_progress/);
assert.match(coachBrief('plan', 'Sam').description, /canDo/);
assert.match(gamemasterBrief('week', 'Sam').description, /training-sessions/, 'the Gamemaster may suggest training quests');

// ---- Suggestions and agents' changes, pure ----
const at = '2026-11-19T10:00:00.000Z';
const ex = (exercise: string, reps = 8) => ({ id: exercise, exercise, sets: [{ kind: 'work' as const, reps, repsTop: reps + 4 }], restSeconds: 90, progression: 'double' as const, stepKg: 2.5 });
const upper = cleanItem({ kind: 'routine', id: 'routine-upper', title: 'Upper', days: [1, 4], position: 2, exercises: [ex('own:exercise-bench'), ex('own:exercise-row')], createdAt: at }) as TempleRoutine;
const change = cleanItem({ kind: 'routine', id: 'routine-s1', title: 'Upper', days: [1, 4], position: 0, exercises: [ex('own:exercise-bench', 6), ex('own:exercise-pulldown')], suggested: { by: 'Coach', why: 'Back sets were low.', at, replaces: 'routine-upper' }, createdAt: at }) as TempleRoutine;
assert.equal(change.suggested?.replaces, 'routine-upper', 'kept as saved');
const fresh = cleanItem({ kind: 'routine', id: 'routine-s2', title: 'Legs', days: [2], position: 0, exercises: [ex('own:exercise-squat')], suggested: { by: 'Coach', why: 'Legs.', at }, createdAt: at }) as TempleRoutine;
const items = [upper, change, fresh];
assert.deepEqual(planRoutines(items).map((r) => r.id), ['routine-upper'], 'suggestions aren’t in the plan');
assert.deepEqual(routineSuggestions(items).map((r) => r.id).sort(), ['routine-s1', 'routine-s2']);
const took = accepted(change, [upper]);
assert.equal(took.save.id, 'routine-upper', 'a change goes into its routine, which keeps its id (its workouts stay its own)');
assert.equal(took.save.position, 2, 'and its place');
assert.equal(took.save.suggested, undefined);
assert.deepEqual(took.save.exercises.map((e) => e.exercise), ['own:exercise-bench', 'own:exercise-pulldown']);
assert.equal(took.remove, 'routine-s1');
const joined = accepted(fresh, [upper]);
assert.equal(joined.remove, undefined);
assert.equal(joined.save.id, 'routine-s2');
assert.equal(joined.save.position, 3, 'a new one joins at the end');
assert.equal(accepted(change, []).save.id, 'routine-s1', 'a change whose routine went joins as a new one');
const names2 = (ref: string) => ({ 'own:exercise-bench': 'Bench', 'own:exercise-row': 'Row', 'own:exercise-pulldown': 'Pulldown' })[ref] ?? ref;
assert.deepEqual(changeLines(shapeOf(upper), shapeOf(change), 'kg', names2, (d) => d.join(',')), ['Bench: 1 × 6–10 reps (was 1 × 8–12 reps)', 'Adds Pulldown: 1 × 8–12 reps', 'Takes out Row']);
assert.deepEqual(changeLines(shapeOf(upper), shapeOf(upper), 'kg', names2, String), [], 'no change, no lines');
const changed = { ...upper, exercises: change.exercises, changedBy: { by: 'Coach', at, before: shapeOf(upper) } } as TempleRoutine;
assert.deepEqual(cleanItem(changed) && (cleanItem(changed) as TempleRoutine).changedBy?.before?.exercises.length, 2, 'what it was is kept, for Undo');
assert.deepEqual(undone(changed)?.exercises.map((e) => e.exercise), ['own:exercise-bench', 'own:exercise-row'], 'Undo puts it back');
assert.equal(undone(changed)?.changedBy, undefined);
assert.equal(undone(upper), null, 'nothing to undo');

// ---- Imported workouts earn XP for the last week only; agents' are marked ----
const workout = (id: string, day: string, extra: Partial<Workout> = {}, kg = 60) =>
  cleanWorkout({ id, day, title: 'Push', startedAt: `${day}T17:00:00Z`, endedAt: `${day}T18:00:00Z`, exercises: [{ exercise: 'own:exercise-bench', name: 'Bench', category: 'strength', sets: [1, 2, 3, 4].map(() => ({ kind: 'work', reps: 8, weightKg: kg })) }], updatedAt: at, ...extra })!;
const importedAt = '2026-11-19T12:00:00.000Z';
const oldOne = workout('workout-import-a', '2026-11-05', { imported: { from: 'strong', at: importedAt } });
const recentOne = workout('workout-import-b', '2026-11-14', { imported: { from: 'hevy', at: importedAt } });
assert.equal(cleanWorkout(oldOne)?.imported?.from, 'strong', 'kept');
assert.equal(earnsXp(oldOne), false, `older than ${IMPORTED_XP_DAYS} days before the import: no XP`);
assert.equal(earnsXp(recentOne), true);
assert.equal(earnsXp(workout('workout-import-c', '2026-11-13', { imported: { from: 'csv', at: importedAt } })), true, 'the seventh day back still counts');
assert.equal(earnsXp(workout('workout-import-d', '2026-11-12', { imported: { from: 'csv', at: importedAt } })), false);
const days = Array.from({ length: 20 }, (_, i) => `2026-11-${String(19 - i).padStart(2, '0')}`);
const entries = trainingEntries([oldOne, recentOne], [], 'weekly', (d) => d, days);
assert.equal(entries['2026-11-05'], undefined, 'the old one earns nothing');
assert.ok(entries['2026-11-14']?.['training:workout-import-b'], 'the recent one earns its sets');
// History counts for bests: three imported sessions, then a heavier one recorded here is a best.
const history = ['2026-10-01', '2026-10-08', '2026-10-15'].map((d, i) => workout(`workout-import-h${i}`, d, { imported: { from: 'strong', at: importedAt } }));
const heavier = workout('workout-phone-x', '2026-11-18', {}, 70);
assert.ok(trainingEntries([...history, heavier], [], 'weekly', (d) => d, days)['2026-11-18']?.['training:record:workout-phone-x:own:exercise-bench'], 'imported history counts toward a best');
const byAgent = workout('workout-agent-x', '2026-11-18', { recordedBy: 'Coach' });
assert.equal(trainingEntries([byAgent], [], 'weekly', (d) => d, days)['2026-11-18']?.['training:workout-agent-x']?.by, 'Coach', 'marked as recorded by the agent');

// ---- The tools, run in a Temple and workouts kept in memory ----
await connectTemple('tester', { kind: 'local' });
await connectWorkouts('tester', null);
assert.equal(templeState().status, 'ready');
assert.equal(workoutsState().status, 'ready');
for (const [id, title, category] of [
  ['exercise-bench', 'Bench', 'strength'],
  ['exercise-row', 'Row', 'strength'],
  ['exercise-pulldown', 'Pulldown', 'strength'],
  ['exercise-squat', 'Squat', 'strength'],
] as const) {
  saveItem(cleanItem({ kind: 'exercise', id, title, category, measure: 'reps', primary: [], secondary: [], unilateral: false, createdAt: at })!);
}
saveItem(upper);
const access = (level: string, extra: object = {}) => normalizeAccess({ temple: { level, ...extra } }, null);
// As the executor does it: the connection's rights first (mayUse), then the Temple's own rules.
const call = async (tool: string, args: Record<string, unknown>, a = access('change')) => {
  const connection = { id: 'c', name: 'Test', app: 'other', access: a, changesPerHour: 100, createdAt: at, updatedAt: at, tokenHint: 'x' };
  const def = TOOLS.find((t: { name: string }) => t.name === tool);
  if (!def || !mayUse(connection, def)) throw new Error(`This connection may not use ${tool}.`);
  return (await runTempleTool('tester', {}, { id: 'job', tool, args, agent: { name: 'Coach' }, at, connection } as never)) as { result: Record<string, unknown>; summary: string };
};
const refused = (p: Promise<unknown>) => p.then(() => 'went', (e: Error) => e.message);

const plan = await call('temple_training', {});
assert.equal((plan.result.routines as { id: string }[])[0]?.id, 'routine-upper');
assert.equal((plan.result.routines as { exercises: { name: string }[] }[])[0]?.exercises[0]?.name, 'Bench', 'exercises by name');

const suggestedChange = await call('temple_suggest_routine', { replaces: 'routine-upper', title: 'Upper', exercises: [{ exercise: 'own:exercise-bench', sets: [{ reps: 6, repsTop: 10 }] }, { exercise: 'own:exercise-pulldown', sets: [{ reps: 8, repsTop: 12 }, { reps: 8, repsTop: 12 }] }], why: 'Your back had half the sets your chest did.' });
const s1 = (suggestedChange.result.suggestion as { id: string; whatChanges: string[] });
assert.ok(s1.whatChanges.some((l) => l.startsWith('Adds Pulldown')), 'says what it changes');
assert.equal(planRoutines(templeState().items)[0]!.exercises.length, 2, 'the routine is as it was until accepted');
assert.match(await refused(call('temple_suggest_routine', { title: 'X', exercises: [{ exercise: 'repdb:nope', sets: [{ reps: 5 }] }], why: 'w' })), /library|doesn’t know/, 'unknown exercises refused');
assert.match(await refused(call('temple_suggest_routine', { title: 'X', exercises: [{ exercise: 'own:exercise-bench', sets: [{ reps: 5 }] }] })), /why/, 'a why is needed');
assert.match(await refused(call('temple_suggest_routine', { replaces: 'routine-upper', title: 'Upper', exercises: upper.exercises.map((e) => ({ exercise: e.exercise, sets: e.sets, restSeconds: e.restSeconds, progression: e.progression, stepKg: e.stepKg })), why: 'w' })), /nothing would change/);
// A newer suggestion for the same routine takes the older one's place.
await call('temple_suggest_routine', { replaces: 'routine-upper', title: 'Upper', exercises: [{ exercise: 'own:exercise-bench', sets: [{ reps: 5 }] }, { exercise: 'own:exercise-pulldown', sets: [{ reps: 8, repsTop: 12 }] }], why: 'A simpler version.' });
assert.equal(routineSuggestions(templeState().items).length, 1, 'one suggestion per routine');
const waitingId = routineSuggestions(templeState().items)[0]!.id;
assert.match(await refused(call('temple_change_routine', { id: 'routine-upper', title: 'Upper body' })), /may not use|connection/i, 'no direct change at Change');

// Accept puts it into the routine; the phone's and the computer's buttons are the same steps.
assert.equal(acceptRoutine(waitingId), true);
assert.equal(acceptRoutine(waitingId), false, 'twice does nothing more');
assert.deepEqual(planRoutines(templeState().items)[0]!.exercises.map((e) => e.exercise), ['own:exercise-bench', 'own:exercise-pulldown']);
assert.equal(routineSuggestions(templeState().items).length, 0);
const legs = await call('temple_suggest_routine', { title: 'Legs', days: [3], exercises: [{ exercise: 'own:exercise-squat', sets: [{ reps: 5 }, { reps: 5 }] }], why: 'Nothing trains your legs yet.' });
assert.equal(dismissRoutine((legs.result.suggestion as { id: string }).id), true, 'Not now');
assert.equal(planRoutines(templeState().items).length, 1);

// Directly, only where the person allowed it: marked as the agent's, with Undo.
const full = access('full');
const direct = await call('temple_change_routine', { id: 'routine-upper', exercises: [{ exercise: 'own:exercise-row', sets: [{ reps: 10 }] }], why: 'You asked for rows instead.' }, full);
assert.ok((direct.result.whatChanged as string[]).some((l) => l.startsWith('Adds Row')));
const after = planRoutines(templeState().items)[0]!;
assert.equal(after.changedBy?.by, 'Coach');
assert.equal(after.changedBy?.why, 'You asked for rows instead.');
assert.equal(undoRoutineChange('routine-upper'), true);
assert.deepEqual(planRoutines(templeState().items)[0]!.exercises.map((e) => e.exercise), ['own:exercise-bench', 'own:exercise-pulldown'], 'Undo puts back what the agent changed');
assert.match(await refused(call('temple_remove_routine', { id: 'routine-upper' })), /hasn’t let/, 'deleting a routine needs the person’s leave');

// A workout only from what the person said, in the last week, never twice.
const day = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const sets = [{ exercise: 'own:exercise-bench', sets: [{ reps: 8, weightKg: 60 }, { reps: 8, weightKg: 60 }, { reps: 7, weightKg: 60 }, { reps: 6, weightKg: 60 }] }];
assert.match(await refused(call('temple_record_workout', { day: 'yesterday', minutes: 50, title: 'Upper', exercises: sets, said: '' })), /said/);
assert.match(await refused(call('temple_record_workout', { day: day(9), minutes: 50, title: 'Upper', exercises: sets, said: 'I trained' })), /last 7 days/);
const recorded = await call('temple_record_workout', { day: 'yesterday', start: '18:00', minutes: 50, title: 'Upper', routineId: 'routine-upper', exercises: sets, said: 'Did upper yesterday evening: bench 4 sets of about 8 at 60' });
assert.equal((recorded.result as { recorded: boolean }).recorded, true);
const kept = workoutsState().workouts.find((w) => w.recordedBy === 'Coach');
assert.ok(kept && kept.routineId === 'routine-upper' && kept.byHand, 'saved as recorded by the agent');
assert.match(await refused(call('temple_record_workout', { day: 'yesterday', start: '18:20', minutes: 30, title: 'Upper', exercises: sets, said: 'again' })), /already a workout/, 'not twice');
const listed = await call('temple_list_workouts', {});
assert.equal((listed.result.workouts as { cameFrom: string }[])[0]?.cameFrom, 'recorded by Coach');
assert.match(await refused(call('temple_record_workout', { day: 'today', minutes: 30, title: 'X', exercises: sets, said: 'I did it' }, access('read'))), /may not use|connection/i, 'not with Read');

console.log('Training for agents: access, suggestions, Undo, recorded workouts and imported XP');
process.exit(0);
