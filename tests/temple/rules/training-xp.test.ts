import assert from 'node:assert/strict';
import { oneRepMax, recordedHere, recordsIn, stepsInRecorded, stepsInWorkout, trainingEntries, SET_XP, SESSION_XP, RECORD_XP, WEEK_XP } from 'LIB/training/xp';
import { cleanWorkout, type Workout } from 'LIB/training/workout';
import { healthEntries, stepsXp, type HealthDay } from 'TEMPLE/health';
import type { TempleRoutine } from 'LIB/training/plan';

// What recorded workouts earn (lib/training/xp.ts), by fixed rules only.

const weekStart = (day: string) => {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};
const at = (day: string, hour: number, minute = 0) => `${day}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00.000Z`;
let n = 0;
/** A workout of bench press sets at a weight, done on a day. */
function bench(day: string, kg: number, reps: number[], extra: Partial<Workout> = {}): Workout {
  n += 1;
  return cleanWorkout({
    id: `workout-test-${n}`,
    day,
    title: 'Push',
    startedAt: at(day, 17),
    endedAt: at(day, 17, 50),
    exercises: [{ exercise: 'repdb:bench-press', name: 'Barbell Bench Press', category: 'strength', sets: [{ kind: 'warmup', reps: 10, weightKg: 20 }, ...reps.map((r) => ({ kind: 'work', reps: r, weightKg: kg }))] }],
    ...extra,
  })!;
}

// ---- Sets and the session ----
const w1 = bench('2026-11-02', 60, [8, 8, 8, 7]);
let e = trainingEntries([w1], [], 'rotation', weekStart, ['2026-11-02'])['2026-11-02'];
assert.equal(e[`training:${w1.id}`].xp['vitality.strength'], 4 * SET_XP, 'three XP a set, warm-ups not counted');
assert.equal(e[`training:${w1.id}:session`].xp['vitality.strength'], SESSION_XP, 'a session of four sets');
const short = bench('2026-11-02', 60, [8, 8]);
e = trainingEntries([short], [], 'rotation', weekStart, ['2026-11-02'])['2026-11-02'];
assert.ok(!e[`training:${short.id}:session`], 'two sets aren’t a session');
assert.equal(Object.keys(trainingEntries([w1], [], 'rotation', weekStart, ['2026-11-03'])).length, 0, 'only the days asked for');

// ---- Personal bests: after three sessions, a real step up, three a session at most ----
assert.equal(Math.round(oneRepMax({ kind: 'work', reps: 5, weightKg: 100 })), 117, 'Epley');
assert.equal(oneRepMax({ kind: 'work', reps: 1, weightKg: 100 }), 100);
assert.equal(oneRepMax({ kind: 'work', reps: 20, weightKg: 50 }), oneRepMax({ kind: 'work', reps: 12, weightKg: 50 }), 'reps past 12 say no more');
const history = [bench('2026-11-03', 60, [8, 8, 8]), bench('2026-11-05', 62.5, [8, 8, 8]), bench('2026-11-07', 62.5, [8, 8, 8])];
const early = bench('2026-11-04', 70, [5]);
assert.equal(recordsIn(early, [history[0]]).length, 0, 'not before three earlier sessions');
const better = bench('2026-11-09', 65, [8, 8, 8]);
const same = bench('2026-11-09', 62.5, [8, 8, 8]);
assert.equal(recordsIn(better, history).length, 1, 'a heavier session is a best');
assert.equal(recordsIn(same, history).length, 0, 'the same weight again isn’t');
e = trainingEntries([...history, better], [], 'rotation', weekStart, ['2026-11-09'])['2026-11-09'];
assert.equal(e[`training:record:${better.id}:repdb:bench-press`].xp['vitality.strength'], RECORD_XP);
assert.match(e[`training:record:${better.id}:repdb:bench-press`].label, /New best: Barbell Bench Press, 65 kg × 8/);

// ---- Cardio and stretching inside a workout ----
const mixed = cleanWorkout({
  id: 'workout-test-mixed',
  day: '2026-11-10',
  title: 'Gym',
  startedAt: at('2026-11-10', 9),
  endedAt: at('2026-11-10', 10),
  exercises: [
    { exercise: 'repdb:rower', name: 'Rowing', category: 'cardio', sets: [{ kind: 'work', seconds: 12 * 60 }] },
    { exercise: 'repdb:90-90-hold', name: '90/90 Hold', category: 'stretching', sets: [{ kind: 'work', seconds: 90 }, { kind: 'work', seconds: 90 }] },
  ],
})!;
e = trainingEntries([mixed], [], 'rotation', weekStart, ['2026-11-10'])['2026-11-10'];
assert.equal(e['training:workout-test-mixed:cardio'].xp['vitality.conditioning'], 24, 'cardio: 2 XP a minute from 10 minutes');
assert.equal(e['training:workout-test-mixed:stretch'].xp['vitality.recovery'], 3, 'stretching: 1 XP a minute from 3 minutes');
assert.ok(!e['training:workout-test-mixed'], 'no strength sets, no strength XP');

// ---- A week with every planned session done ----
const routine = (id: string, days: number[]): TempleRoutine => ({ kind: 'routine', id, title: id, days, position: 0, exercises: [{ id: 'a', exercise: 'repdb:bench-press', sets: [{ kind: 'work', reps: 8 }], restSeconds: 90, progression: 'double' }], createdAt: '2026-11-01T00:00:00Z' });
const plan = [routine('upper', [1, 4]), routine('lower', [2])];
// The week of Monday 16 November: Upper, Lower, then Upper again (the third and last planned session).
const week = [bench('2026-11-16', 60, [8], { routineId: 'upper' }), bench('2026-11-17', 60, [8], { routineId: 'lower' }), bench('2026-11-19', 60, [8], { routineId: 'upper' })];
const days = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19'];
let all = trainingEntries(week, plan, 'weekly', weekStart, days);
assert.equal(all['2026-11-19']['training:week:2026-11-16'].xp['vitality.strength'], WEEK_XP, 'on the day the last planned session was done');
all = trainingEntries([week[0], week[2], bench('2026-11-20', 60, [8], { routineId: 'upper' })], plan, 'weekly', weekStart, [...days, '2026-11-20']);
assert.ok(!Object.values(all).some((d) => d['training:week:2026-11-16']), 'a third Upper doesn’t stand in for the missed Lower');
assert.ok(!Object.values(trainingEntries(week, plan, 'rotation', weekStart, days)).some((d) => d['training:week:2026-11-16']), 'in turn there’s no planned week');

// ---- Health Connect's copy of a recorded workout counts once ----
const recorded = [bench('2026-11-18', 60, [8, 8, 8, 8])];
assert.equal(recordedHere(at('2026-11-18', 17, 2), at('2026-11-18', 17, 48), recorded), true, 'the band’s session inside it');
assert.equal(recordedHere(at('2026-11-18', 7), at('2026-11-18', 8), recorded), false, 'a morning run isn’t');
const day: HealthDay = { day: '2026-11-18', readAt: at('2026-11-18', 20), workouts: [
  { id: 'hc-1', type: 'strength_training', label: 'Strength training', start: at('2026-11-18', 17, 1), end: at('2026-11-18', 17, 49), minutes: 48 },
  { id: 'hc-2', type: 'running', label: 'Run', start: at('2026-11-18', 7), end: at('2026-11-18', 7, 30), minutes: 30 },
] } as HealthDay;
const health = healthEntries({ '2026-11-18': day }, '2026-11-18', weekStart, undefined, (w) => recordedHere(w.start, w.end, recorded));
assert.ok(!health['health:workout:hc-1'], 'the recorded workout’s Health Connect copy earns nothing more');
assert.ok(health['health:workout:hc-2'], 'other workouts still count');
assert.ok(healthEntries({ '2026-11-18': day }, '2026-11-18', weekStart)['health:workout:hc-1'], 'without a recorded workout it counts as before');

// ---- Steps in a workout count with the workout, not again as the day's steps ----
{
  const walk = cleanWorkout({
    id: 'workout-walk-1', day: '2026-11-18', title: 'Morning walk', startedAt: at('2026-11-18', 8), endedAt: at('2026-11-18', 9, 30),
    activity: { sport: 'walk', distanceM: 8050, movingS: 82 * 60 + 31, elapsedS: 90 * 60, timerS: 85 * 60, avgCad: 110, splits: [], splitUnit: 'km' },
    exercises: [{ exercise: 'activity:walk', name: 'Walk', category: 'cardio', sets: [{ kind: 'work', seconds: 82 * 60 + 31, metres: 8050, steps: 9031 }] }],
  })!;
  assert.equal(stepsInWorkout(walk), 9031, 'the steps the phone counted during it');
  const noSteps = { ...walk, exercises: [{ ...walk.exercises[0], sets: [{ kind: 'work' as const, seconds: 82 * 60 + 31, metres: 8050 }] }] };
  assert.equal(stepsInWorkout(noSteps), Math.round((110 * (82 * 60 + 31)) / 60), 'else its cadence over its moving time');
  assert.equal(stepsInWorkout({ ...noSteps, activity: { ...noSteps.activity!, avgCad: undefined } }), Math.round(8050 / 0.75), 'else its distance by a usual stride');
  assert.equal(stepsInWorkout({ ...walk, activity: { ...walk.activity!, movingS: 9 * 60 } }), 0, 'a walk under 10 minutes earns no minutes, so its steps count as steps');
  assert.equal(stepsInWorkout({ ...walk, activity: { ...walk.activity!, sport: 'ride' } }), 0, 'a ride has no steps');
  assert.equal(stepsInRecorded([walk, bench('2026-11-18', 60, [8])], '2026-11-18'), 9031);
  const stepDay: HealthDay = { day: '2026-11-18', readAt: at('2026-11-18', 20), steps: 12000 } as HealthDay;
  const before = healthEntries({ '2026-11-18': stepDay }, '2026-11-18', weekStart)['health:steps']!;
  assert.equal(before.xp['vitality.conditioning'], stepsXp(12000));
  const after = healthEntries({ '2026-11-18': stepDay }, '2026-11-18', weekStart, undefined, () => false, 9031)['health:steps']!;
  assert.equal(after.xp['vitality.conditioning'], stepsXp(12000 - 9031), 'only the steps outside the walk earn as steps');
  assert.equal(after.amount, 12000, 'the day still holds every step (quests count them)');
  assert.match(after.label, /12,000 steps, 9,031 of them counted with your workouts/);
  const allWalk = healthEntries({ '2026-11-18': { ...stepDay, steps: 9031 } }, '2026-11-18', weekStart, undefined, () => false, 9031)['health:steps']!;
  assert.deepEqual(allWalk.xp, {}, 'every step in the walk: nothing more as steps');
  assert.equal(allWalk.amount, 9031, 'but the steps are still there for quests');
  // A watch's run in Health Connect counts its own steps the same way.
  const watchDay: HealthDay = { ...stepDay, workouts: [{ id: 'hc-run', type: 'running', label: 'Run', start: at('2026-11-18', 7), end: at('2026-11-18', 7, 40), minutes: 40, steps: 6000 }] } as HealthDay;
  assert.equal(healthEntries({ '2026-11-18': watchDay }, '2026-11-18', weekStart)['health:steps']!.xp['vitality.conditioning'], stepsXp(6000));
  assert.equal(healthEntries({ '2026-11-18': watchDay }, '2026-11-18', weekStart, undefined, () => true)['health:steps']!.xp['vitality.conditioning'], stepsXp(12000), 'a Health Connect copy of a recorded workout takes nothing off (the recorded one does)');
}

console.log('sets, sessions, bests, the week, cardio and stretching, steps in workouts, and Health Connect counted once');
