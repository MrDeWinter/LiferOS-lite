import assert from 'node:assert/strict';
import { downloadRepdb, readRepdb } from 'LIB/training/repdb';
import { ownExercise, type TempleOwnExercise } from 'LIB/training/plan';
import type { Exercise } from 'LIB/training/library';
import {
  IMPORT_ALIASES,
  csvText,
  formatOf,
  guessColumns,
  importedId,
  makeMatcher,
  nameWords,
  parseMinutes,
  parseWhen,
  planWorkouts,
  readImportFile,
  readWorkouts,
  strongName,
  strongRows,
} from 'LIB/training/importExport';
import { cleanWorkout } from 'LIB/training/workout';

/** Stage 4: workouts in from Strong, Hevy and any CSV, and out as Strong's CSV. */

const options = { weightUnit: 'kg' as const, distanceUnit: 'km' as const, dayFirst: true };

// ---- Times and lengths as apps write them ----
const local = (d: Date | null) => (d ? `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()} ${d.getHours()}:${d.getMinutes()}` : null);
assert.equal(local(parseWhen('2026-11-08 18:02:11')), '2026-11-8 18:2', 'Strong');
assert.equal(local(parseWhen('8 Nov 2026, 18:02')), '2026-11-8 18:2', 'Hevy');
assert.equal(local(parseWhen('Nov 8, 2026, 6:02 PM')), '2026-11-8 18:2');
assert.equal(local(parseWhen('08/11/2026 18:02')), '2026-11-8 18:2', 'the region’s order');
assert.equal(local(parseWhen('11/08/2026 18:02', false)), '2026-11-8 18:2', 'month first');
assert.equal(local(parseWhen('2026-11-08')), '2026-11-8 12:0', 'a day alone is noon');
assert.equal(parseWhen('yesterday'), null);
assert.equal(parseMinutes('1h 2m'), 62);
assert.equal(parseMinutes('45m'), 45);
assert.equal(parseMinutes('1:30:00'), 90);
assert.equal(parseMinutes('3720'), 62, 'seconds');
assert.equal(parseMinutes(''), undefined);

// ---- Strong's export ----
const strong = `Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE
2026-11-02 18:00:00,"Push Day",1h 5m,"Bench Press (Barbell)",W,40,10,0,0,"","Felt strong",
2026-11-02 18:00:00,"Push Day",1h 5m,"Bench Press (Barbell)",1,60,8,0,0,"","Felt strong",8
2026-11-02 18:00:00,"Push Day",1h 5m,"Bench Press (Barbell)",2,60,8,0,0,"","Felt strong",9
2026-11-02 18:00:00,"Push Day",1h 5m,"Bench Press (Barbell)",Rest Timer,0,0,0,120,"","",
2026-11-02 18:00:00,"Push Day",1h 5m,"Plank",1,0,0,0,60,"","",
2026-11-02 18:00:00,"Push Day",1h 5m,"Running (Treadmill)",1,0,0,2.5,900,"","",
2026-11-02 18:00:00,"Push Day",1h 5m,"Mystery Thing",1,10,10,0,0,"","",
2026-11-04 07:30:00,"Legs",50m,"Squat (Barbell)",1,100,5,0,0,"","",
2026-11-04 07:30:00,"Legs",50m,"Squat (Barbell)",2,,,0,0,"","",
not a date,"Legs",50m,"Squat (Barbell)",3,100,5,0,0,"","",`;
const st = readImportFile(strong);
assert.equal(formatOf(st.headers), 'strong');
const sc = guessColumns(st.headers);
assert.equal(st.headers[sc.duration!], 'Duration', 'Strong’s Duration is the workout’s');
assert.equal(st.headers[sc.seconds!], 'Seconds');
const sr = readWorkouts(st, sc, options);
assert.equal(sr.workouts.length, 2);
const push = sr.workouts[0]!;
assert.equal(push.title, 'Push Day');
assert.equal(Math.round((Date.parse(push.endedAt) - Date.parse(push.startedAt)) / 60_000), 65, 'its duration');
assert.equal(push.notes, 'Felt strong');
assert.deepEqual(push.exercises.map((e) => e.name), ['Bench Press (Barbell)', 'Plank', 'Running (Treadmill)', 'Mystery Thing']);
assert.deepEqual(push.exercises[0]!.sets.map((s) => s.kind), ['warmup', 'work', 'work'], 'W is a warm-up; the rest timer isn’t a set');
assert.equal(push.exercises[0]!.sets[1]!.rir, 2, 'RPE 8 is 2 in reserve');
assert.equal(push.exercises[1]!.sets[0]!.seconds, 60);
assert.equal(push.exercises[2]!.sets[0]!.metres, 2500, 'km to metres');
assert.equal(sr.emptyLines, 1, 'a set with nothing in it is left out');
assert.deepEqual(sr.problems.map((p) => p.line), [11], 'the line with no day, by its line number');
assert.equal(readWorkouts(st, sc, { ...options, weightUnit: 'lb' }).workouts[0]!.exercises[0]!.sets[1]!.weightKg, 27.22, 'pounds when the person says so');

// ---- Hevy's export (weights in its own unit, by the column's name) ----
const hevy = `"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_lbs","reps","distance_miles","duration_seconds","rpe"
"Upper","8 Nov 2026, 18:02","8 Nov 2026, 19:10","","Lat Pulldown (Cable)",,"","0","warmup","50","12","","",""
"Upper","8 Nov 2026, 18:02","8 Nov 2026, 19:10","","Lat Pulldown (Cable)",,"","1","normal","120","10","","","8.5"
"Upper","8 Nov 2026, 18:02","8 Nov 2026, 19:10","","Lat Pulldown (Cable)",,"","2","dropset","90","12","","",""
"Upper","8 Nov 2026, 18:02","8 Nov 2026, 19:10","","Running",,"","0","normal","","","2","1200",""`;
const hv = readImportFile(hevy);
assert.equal(formatOf(hv.headers), 'hevy');
const hc = guessColumns(hv.headers);
assert.equal(hv.headers[hc.seconds!], 'duration_seconds', 'Hevy’s duration is a set’s');
const hr = readWorkouts(hv, hc, options);
const upper = hr.workouts[0]!;
assert.equal(Math.round((Date.parse(upper.endedAt) - Date.parse(upper.startedAt)) / 60_000), 68, 'its end time');
assert.deepEqual(upper.exercises[0]!.sets.map((s) => s.kind), ['warmup', 'work', 'drop']);
assert.equal(upper.exercises[0]!.sets[1]!.weightKg, 54.43, 'weight_lbs is pounds, whatever the person picked');
assert.equal(upper.exercises[0]!.sets[1]!.rir, 2, 'RPE 8.5 rounds to 2 in reserve');
assert.equal(upper.exercises[1]!.sets[0]!.metres, 3219, 'distance_miles is miles');

// ---- Any CSV ----
const other = readImportFile('When;Exercise;Kilos;Reps\n03.11.2026 18:00;Deadlift;140;3\n03.11.2026 18:00;Deadlift;150;2');
assert.equal(formatOf(other.headers), 'csv');
const oc = guessColumns(other.headers);
assert.equal(oc.date, undefined, '“When” isn’t known: the person matches it');
assert.equal(oc.exercise, 1);
const ord = readWorkouts(other, { ...oc, date: 0, weight: 2 }, options);
assert.equal(ord.workouts[0]!.exercises[0]!.sets.length, 2, 'one workout, its sets together');
assert.equal(ord.workouts[0]!.title, 'Workout');
assert.ok(ord.workouts[0]!.endedAt > ord.workouts[0]!.startedAt, 'no end in the file: worked out from its sets');

// ---- Into LiferOS: ids from what a workout is, nothing twice ----
const own = (id: string, title: string): Exercise => ownExercise({ kind: 'exercise', id, title, category: 'strength', measure: 'reps', primary: ['pectoralis_major'], secondary: [], unilateral: false, createdAt: '2026-11-01T00:00:00Z' } as TempleOwnExercise);
const lib = new Map([['own:bench', own('bench', 'Bench Press')], ['own:squat', own('squat', 'Squat')]]);
const refs = new Map<string, string | null>([['Bench Press (Barbell)', 'own:bench'], ['Plank', null], ['Running (Treadmill)', null], ['Mystery Thing', null], ['Squat (Barbell)', 'own:squat']]);
const today = new Date('2026-11-06T12:00:00');
const planned = planWorkouts(sr.workouts, refs, lib, [], 'strong', today);
assert.equal(planned.workouts.length, 2);
assert.equal(planned.workouts[0]!.id, importedId('strong', sr.workouts[0]!), 'its id is made from where it came from, when and what');
assert.equal(planned.workouts[0]!.exercises.length, 1, 'exercises left out are left out');
assert.equal(planned.workouts[0]!.exercises[0]!.name, 'Bench Press', 'named as the library names it');
assert.deepEqual(planned.workouts[0]!.exercises[0]!.primary, ['pectoralis_major'], 'its muscles kept with it');
assert.equal(planned.workouts[0]!.imported?.from, 'strong');
assert.equal(planned.earning, 2, 'both within the last week of the import');
assert.equal(planWorkouts(sr.workouts, refs, lib, [], 'strong', new Date('2026-11-20T12:00:00')).earning, 0, 'two weeks later, none would');
const again = planWorkouts(sr.workouts, refs, lib, planned.workouts, 'strong', today);
assert.equal(again.workouts.length, 0, 'the same file twice adds nothing');
assert.match(again.skipped[0]!.why, /before/);
const recorded = cleanWorkout({ id: 'workout-phone-1', day: '2026-11-02', title: 'Push', startedAt: push.startedAt, endedAt: push.endedAt, exercises: [{ exercise: 'own:bench', name: 'Bench Press', sets: [{ kind: 'work', reps: 8 }] }] })!;
assert.match(planWorkouts(sr.workouts, refs, lib, [recorded], 'strong', today).skipped[0]!.why, /has it already/, 'one LiferOS recorded is kept, not doubled');

// ---- Out as Strong's CSV, and back ----
assert.equal(strongName('Barbell Bench Press'), 'Bench Press (Barbell)');
assert.equal(strongName('Dumbbell Bicep Curl'), 'Bicep Curl (Dumbbell)');
assert.equal(strongName('Plank'), 'Plank');
const rows = strongRows(planned.workouts, 'kg');
assert.deepEqual(rows[0], ['Date', 'Workout Name', 'Duration', 'Exercise Name', 'Set Order', 'Weight', 'Reps', 'Distance', 'Seconds', 'Notes', 'Workout Notes', 'RPE']);
assert.deepEqual(rows[1]!.slice(0, 7), ['2026-11-02 18:00:00', 'Push Day', '1h 5m', 'Bench Press', 'W', '40', '10']);
assert.equal(rows[2]![4], '1', 'work sets numbered');
assert.equal(rows[2]![11], '8', 'RPE back from reps in reserve');
const text = csvText(rows);
assert.ok(!text.startsWith('﻿'), 'no byte-order mark (other apps read it as part of the first name)');
const back = readImportFile(text);
assert.equal(formatOf(back.headers), 'strong', 'it reads as Strong’s');
const round = readWorkouts(back, guessColumns(back.headers), options);
assert.deepEqual(round.workouts.map((w) => w.exercises.map((e) => e.sets.map((s) => [s.kind, s.reps, s.weightKg]))), planned.workouts.map((w) => w.exercises.map((e) => e.sets.map((s) => [s.kind, s.reps, s.weightKg]))), 'and comes back as it went');
assert.equal(strongRows(planned.workouts, 'lb')[2]![5], '132.5', 'in pounds for someone in lb');

// ---- Names to the library ----
assert.deepEqual(nameWords('Lat Pull-Down (Cable)'), ['lat', 'pulldown', 'cable']);
assert.deepEqual(nameWords('Crunches'), ['crunch']);
assert.deepEqual(nameWords('Push Up (Bodyweight)'), ['pushup'], 'how a set is counted isn’t what it is');
const mine = makeMatcher([own('bench', 'Bench Press'), own('x', 'My Odd Lift')]);
assert.deepEqual([mine.match('my odd lift').ref, mine.match('my odd lift').certainty], ['own:x', 'sure'], 'their own exercise by its name');
assert.equal(makeMatcher([own('bench', 'Bench Press')], { 'flat press': 'own:bench' }).match('Flat Press').ref, 'own:bench', 'a choice from an earlier file');

let said = '';
try {
  const real = readRepdb(await downloadRepdb());
  const ids = new Set(real.map((e) => e.ref));
  for (const [words, ref] of Object.entries(IMPORT_ALIASES)) assert.ok(ids.has(ref), `the alias for “${words}” is in RepDB (${ref})`);
  const m = makeMatcher(real);
  const expect: [string, string, 'sure' | 'check'][] = [
    ['Bench Press (Barbell)', 'repdb:bench-press', 'sure'],
    ['Squat (Barbell)', 'repdb:squat', 'sure'],
    ['Deadlift (Barbell)', 'repdb:deadlift', 'sure'],
    ['Overhead Press (Barbell)', 'repdb:ohp', 'sure'],
    ['Lat Pulldown (Cable)', 'repdb:lat-pulldown', 'sure'],
    ['Bicep Curl (Dumbbell)', 'repdb:bicep-curl', 'sure'],
    ['Pull Up', 'repdb:pull-up', 'sure'],
    ['Running', 'repdb:running', 'sure'],
    ['Leg Press', 'repdb:leg-press', 'sure'],
    ['Incline Bench Press (Dumbbell)', 'repdb:incline-db-press', 'sure'],
    ['Skullcrusher (Barbell)', 'repdb:skull-crusher', 'check'],
    ['Back Squat (Barbell)', 'repdb:squat', 'sure'],
  ];
  for (const [name, ref, certainty] of expect) {
    const got = m.match(name);
    assert.equal(got.ref, ref, `${name} → ${ref} (got ${got.ref})`);
    if (certainty === 'sure') assert.equal(got.certainty, 'sure', `${name} is sure`);
  }
  assert.equal(m.match('Qwerty Zxcv').certainty, 'none', 'nothing close: found nothing');
  // Its own export reads back to the same exercises.
  for (const e of real.filter((x) => ['repdb:bench-press', 'repdb:bicep-curl', 'repdb:tricep-pushdown', 'repdb:squat'].includes(x.ref))) assert.equal(m.match(strongName(e.name)).ref, e.ref, `${strongName(e.name)} back to ${e.name}`);
  said = 'names matched against RepDB';
} catch (error) {
  if (error instanceof Error && /offline|couldn’t be downloaded/.test(error.message)) said = 'names not matched against RepDB (offline)';
  else throw error;
}
console.log(`Strong, Hevy and CSV in, Strong’s CSV out; ${said}`);
