import assert from 'node:assert/strict';
import { canDo, findExercises, swapsFor, musclesOf, type Exercise } from 'LIB/training/library';
import { downloadRepdb, readRepdb, REPDB, repdbPicture } from 'LIB/training/repdb';
import { STARTER_PLANS, keptWeight, ownExercise, routinesFromStarter, setsWords, shownWeight, type TempleOwnExercise } from 'LIB/training/plan';
import { cleanWorkout, workSets, workoutMinutes, workoutVolumeKg } from 'LIB/training/workout';
import { cleanItem } from 'TEMPLE/record';

// Made-up exercises in RepDB's two layouts (none of RepDB's own data is in LiferOS's repository).
const repository = {
  schema_version: 3,
  exercises: [
    { id: 'press-a', name_en: 'Press A', name_de: 'Drücken A', description_en: 'Press it.', category: 'strength', force_type: 'push', mechanic: 'compound', difficulty: 'beginner', body_part: 'chest', primary_muscles: ['pectoralis_major'], secondary_muscles: ['triceps_brachii'], goals: ['strength'], is_unilateral: false, is_bodyweight: false, instructions_en: ['Lie down.', 'Press.'], tips_en: ['Breathe.'], met: 5, images: { flat: { start: 'images/flat/press-a-start.webp', peak: 'images/flat/press-a-peak.webp' } }, equipment: 'barbell', variation_group: 'press' },
    { id: 'press-b', name_en: 'Press B', category: 'strength', force_type: 'push', mechanic: 'compound', body_part: 'chest', primary_muscles: ['pectoralis_major'], is_unilateral: false, is_bodyweight: false, images: { flat: { main: 'x' } }, equipment: 'dumbbell', variation_group: 'press' },
    { id: 'push-up-x', name_en: 'Push-Up X', category: 'strength', force_type: 'push', mechanic: 'compound', body_part: 'chest', primary_muscles: ['pectoralis_major'], is_unilateral: false, is_bodyweight: true, images: { flat: { main: 'x' } } },
    { id: 'hold-x', name_en: 'Hold X', category: 'strength', force_type: 'static', body_part: 'core', primary_muscles: ['rectus_abdominis'], images: { flat: { main: 'x' } } },
    { id: 'curl-x', name_en: 'Curl X', category: 'strength', force_type: 'pull', mechanic: 'isolation', body_part: 'upper_arms', primary_muscles: ['biceps_brachii'], images: { flat: { start: 'a', peak: 'b' } }, equipment: 'cable' },
    { id: 'Bad Id!', name_en: 'Bad' },
    { id: 'no-name' },
    { id: 'press-a', name_en: 'Duplicate' },
  ],
};
const lib = readRepdb(repository);
assert.equal(lib.length, 5, 'malformed and repeated ids are left out');
const press = lib.find((e) => e.ref === 'repdb:press-a')!;
assert.equal(press.name, 'Press A');
assert.deepEqual(press.poses, ['start', 'peak'], 'the repository’s pictures by pose');
assert.deepEqual(press.instructions, ['Lie down.', 'Press.']);
assert.equal(press.equipment, 'barbell');
assert.equal(press.measure, 'reps');
assert.equal(lib.find((e) => e.ref === 'repdb:hold-x')!.measure, 'time', 'a static hold is timed');
assert.equal(lib.find((e) => e.ref === 'repdb:push-up-x')!.bodyweight, true);
assert.equal(readRepdb(repository, 'de')[0].name, 'Drücken A', 'another language where RepDB has it');
assert.equal(readRepdb(repository, 'de')[1].name, 'Press B', 'English where it hasn’t');
assert.equal(readRepdb(null).length, 0);
assert.equal(repdbPicture('press-a', 'start'), `https://raw.githubusercontent.com/RepDB/exercise-dataset/${REPDB.commit}/images/flat/press-a-start.webp`, 'pictures from the pinned commit');

// The archive's layout (one language): synonyms and equipment alternatives come with it.
const archive = { exercises: [{ id: 'row-x', name: 'Row X', category: 'strength', force_type: 'pull', primary_muscles: ['latissimus_dorsi'], images: { flat: ['main'] }, equipment: 'barbell', equipment_alternatives: ['dumbbell'], additional_required_equipment: ['flat_bench'], synonyms: ['bent row'] }] };
const row = readRepdb(archive)[0];
assert.deepEqual(row.poses, ['main']);
assert.deepEqual(row.alternatives, ['dumbbell']);
assert.deepEqual(row.extraEquipment, ['flat_bench']);
assert.deepEqual(row.synonyms, ['bent row']);

// ---- Finding and swapping ----
assert.deepEqual(findExercises(lib, { words: 'press' }).map((e) => e.ref), ['repdb:press-a', 'repdb:press-b'], 'by name');
assert.deepEqual(findExercises([...lib, row], { words: 'bent' }).map((e) => e.ref), ['repdb:row-x'], 'by another name');
assert.equal(findExercises(lib, { words: 'biceps' })[0].ref, 'repdb:curl-x', 'by muscle');
assert.equal(findExercises(lib, { words: 'press nothing-like-it' }).length, 0, 'every word has to be found');
assert.deepEqual(findExercises(lib, { part: 'upper_arms' }).map((e) => e.ref), ['repdb:curl-x']);
assert.deepEqual(findExercises(lib, { have: ['dumbbell'], part: 'chest' }).map((e) => e.ref).sort(), ['repdb:press-b', 'repdb:push-up-x'], 'with only dumbbells: no barbell press');
assert.deepEqual(findExercises(lib, { noEquipment: true }).map((e) => e.ref).sort(), ['repdb:hold-x', 'repdb:push-up-x'], 'no equipment: only what needs nothing at all');
assert.equal(findExercises([row], { noEquipment: true }).length, 0, 'a bench counts as equipment');
assert.equal(canDo(row, ['dumbbell']), false, 'needs a bench besides');
assert.equal(canDo(row, ['dumbbell', 'flat_bench']), true, 'an alternative and the bench');
assert.equal(swapsFor(press, lib)[0].ref, 'repdb:press-b', 'the same movement first');
assert.equal(swapsFor(press, lib, ['dumbbell'])[0].ref, 'repdb:press-b');
assert.ok(!swapsFor(press, lib).some((e) => e.ref === 'repdb:curl-x'), 'not another muscle');
assert.equal(musclesOf([press, lib[1]])[0].muscle, 'pectoralis_major');

// ---- The person's own exercises, routines and settings as Temple items ----
const own = cleanItem({ kind: 'exercise', id: 'ex-1', title: '  Sled push ', category: 'strength', measure: 'distance', primary: ['quadriceps', 'BAD!'], equipment: 'sled', link: 'javascript:alert(1)', createdAt: '2026-11-18T10:00:00Z' }) as TempleOwnExercise;
assert.equal(own.title, 'Sled push');
assert.deepEqual(own.primary, ['quadriceps'], 'unknown muscle ids left out');
assert.equal(own.link, undefined, 'only https links');
const asExercise: Exercise = ownExercise(own);
assert.equal(asExercise.ref, 'own:ex-1');
assert.equal(asExercise.measure, 'distance');

const routine = cleanItem({ kind: 'routine', id: 'r-1', title: 'Push', days: [1, 1, 9, 3], position: 2, exercises: [{ id: 'a', exercise: 'repdb:press-a', sets: [{ kind: 'work', reps: 8, repsTop: 6 }, { kind: 'weird', reps: 5 }], restSeconds: 90, progression: 'double', stepKg: 2.5 }, { exercise: 'evil:thing', sets: [] }], createdAt: '2026-11-18T10:00:00Z' });
assert.ok(routine && routine.kind === 'routine');
if (routine?.kind === 'routine') {
  assert.deepEqual(routine.days, [1, 3], 'weekdays once each, 0 to 6');
  assert.equal(routine.exercises.length, 1, 'an exercise that isn’t RepDB’s or the person’s own is left out');
  assert.equal(routine.exercises[0].sets[0].repsTop, undefined, 'a range’s top has to be above its bottom');
  assert.equal(routine.exercises[0].sets[1].kind, 'work', 'an unknown kind of set is a work set');
}
const training = cleanItem({ kind: 'training', id: 'training-p', title: 'x', unit: 'lb', schedule: 'rotation', restSeconds: 99999, have: ['barbell', 'NOPE!'], createdAt: '2026-11-18T10:00:00Z' });
assert.ok(training?.kind === 'training' && training.unit === 'lb' && training.schedule === 'rotation' && training.restSeconds === 120 && training.have?.join() === 'barbell');

// ---- Weights and words ----
assert.equal(shownWeight(60, 'kg'), 60);
assert.equal(shownWeight(60, 'lb'), 132.5);
assert.equal(keptWeight(135, 'lb'), 61.23);
assert.equal(setsWords([{ kind: 'warmup', reps: 10 }, { kind: 'work', reps: 8, repsTop: 12 }, { kind: 'work', reps: 8, repsTop: 12 }, { kind: 'work', reps: 8, repsTop: 12 }], 'kg'), '3 × 8–12 reps · 1 warm-up');
assert.equal(setsWords([{ kind: 'work', seconds: 45 }], 'kg'), '1 × 45 s');

// ---- Starter plans ----
let next = 0;
const made = routinesFromStarter(STARTER_PLANS[1], 4, () => `r-${++next}`, '2026-11-18T10:00:00.000Z');
assert.deepEqual(made.map((r) => [r.id, r.title, r.position]), [['r-1', 'Upper', 5], ['r-2', 'Lower', 6]], 'after the routines the person has');
assert.ok(made.every((r) => r.starter === 'upper-lower'));
assert.equal(made[0].exercises[0].sets.length, 4, 'one planned set per set');
for (const r of made) assert.ok(cleanItem(r)?.kind === 'routine', 'a starter routine is a valid Temple item');

// ---- Workouts ----
const w = cleanWorkout({ id: 'workout-phone-1', day: '2026-11-18', title: 'Push', startedAt: '2026-11-18T17:00:00Z', endedAt: '2026-11-18T17:52:00Z', exercises: [{ exercise: 'repdb:press-a', name: 'Press A', sets: [{ kind: 'warmup', reps: 10, weightKg: 20 }, { kind: 'work', reps: 8, weightKg: 60 }, { kind: 'work', reps: 7, weightKg: 60, rir: 1 }, { kind: 'work' }] }, { exercise: 'nope', name: 'x', sets: [{ reps: 1 }] }, { exercise: 'repdb:hold-x', name: 'Hold X', sets: [] }] });
assert.ok(w);
if (w) {
  assert.equal(w.exercises.length, 1, 'unknown exercises and ones with no sets done are left out');
  assert.equal(w.exercises[0].sets.length, 3, 'a set with nothing in it wasn’t done');
  assert.equal(workSets(w), 2);
  assert.equal(workoutVolumeKg(w), 8 * 60 + 7 * 60);
  assert.equal(workoutMinutes(w), 52);
}
assert.equal(cleanWorkout({ id: 'x', day: '18-11-2026', startedAt: '2026-11-18T17:00:00Z' }), null, 'a day as YYYY-MM-DD');
assert.equal(cleanWorkout({ id: 'x', day: '2026-11-18', startedAt: '2026-11-18T17:00:00Z', endedAt: '2026-11-18T16:00:00Z' })?.endedAt, '2026-11-18T17:00:00.000Z', 'it can’t end before it started');

// ---- The download is the one RepDB published, or nothing ----
const wrong = await downloadRepdb((async () => new Response('{"exercises":[]}')) as typeof fetch).then(() => 'used', (e: Error) => e.message);
assert.match(wrong, /fingerprint differs/, 'a file that isn’t the pinned one is refused');
const offline = await downloadRepdb((async () => { throw new TypeError('Failed to fetch'); }) as typeof fetch).then(() => 'used', (e: Error) => e.message);
assert.match(offline, /offline/);

// ---- Every starter plan's exercise is in RepDB's pinned release (downloaded and checked, when there's a connection) ----
let said = '';
try {
  const real = readRepdb(await downloadRepdb());
  assert.equal(real.length, REPDB.count, 'the pinned release has its count');
  const refs = new Set(real.map((e) => e.ref));
  for (const plan of STARTER_PLANS) for (const r of plan.routines) for (const e of r.exercises) assert.ok(refs.has(e.exercise), `${plan.id}: ${e.exercise} is in RepDB`);
  const byRef = new Map(real.map((e) => [e.ref, e]));
  for (const plan of STARTER_PLANS) for (const r of plan.routines) for (const e of r.exercises) assert.equal(Boolean(e.seconds), byRef.get(e.exercise)!.measure === 'time', `${e.exercise}: timed in the plan exactly when RepDB times it`);
  said = `starter plans checked against RepDB ${REPDB.release}`;
} catch (error) {
  if (error instanceof Error && /offline|couldn’t be downloaded/.test(error.message)) said = 'starter plans not checked against RepDB (offline)';
  else throw error;
}
console.log(said);
