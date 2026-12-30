import assert from 'node:assert/strict';
import { barOf, bestsOver, cleanTarget, effortOf, guideOf, liftedExercises, meetsTarget, muscleWeek, platesFor, platesOf, suggestNext, targetBestWords, targetReachedIn, targetWords, trainingDay, DEFAULT_PLATES_KG } from 'LIB/training/progress';
import { cleanWorkout, type Workout } from 'LIB/training/workout';
import { cleanTraining, type RoutineExercise } from 'LIB/training/plan';
import { questProgress } from 'TEMPLE/quests';
import { trainingEntries } from 'LIB/training/xp';
import { energyOf } from 'TEMPLE/energy';
import { activeKcalEstimate } from 'TEMPLE/bodyStats';
import type { TempleDay, TempleQuest } from 'TEMPLE/record';
import type { HealthDay } from 'TEMPLE/health';

// Training's progress (lib/training/progress.ts): progression with reasons, bests over
// time, the week's muscles, plates, goals with a target, and recorded workouts in the calories and Energy.

const at = (day: string, hour: number, minute = 0) => `${day}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00.000Z`;
let n = 0;
function lift(day: string, kg: number, reps: number[], ref = 'repdb:squat', extra: Record<string, unknown> = {}): Workout {
  n += 1;
  return cleanWorkout({
    id: `workout-test-${n}`,
    day,
    title: 'Legs',
    startedAt: at(day, 17),
    endedAt: at(day, 17, 50),
    exercises: [{ exercise: ref, name: 'Squat', category: 'strength', sets: [{ kind: 'warmup', reps: 8, weightKg: 40 }, ...reps.map((r) => ({ kind: 'work', reps: r, weightKg: kg }))], ...extra }],
  })!;
}
const plan = (progression: 'double' | 'linear', reps: number, repsTop?: number, sets = 3): RoutineExercise => ({
  id: 'rx-1',
  exercise: 'repdb:squat',
  sets: [{ kind: 'warmup', reps: 8 }, ...Array.from({ length: sets }, () => ({ kind: 'work' as const, reps, ...(repsTop ? { repsTop } : {}) }))],
  restSeconds: 120,
  progression,
  stepKg: 2.5,
});

// ---- Double progression: weight up once every set reaches the top, then back to the bottom ----
let s = suggestNext(plan('double', 8, 12), [lift('2026-11-02', 60, [12, 12, 12])], 'kg')!;
assert.equal(s.kind, 'up');
assert.deepEqual(s.sets.filter((x) => x.kind === 'work').map((x) => [x.weightKg, x.reps]), [[62.5, 8], [62.5, 8], [62.5, 8]], 'all at the top: +2.5 kg, back to 8');
assert.equal(s.sets[0].kind, 'warmup', 'warm-ups stay as planned');
assert.match(s.reason, /All 3 sets reached 12 reps at 60 kg last time, so 62.5 kg, starting again at 8 reps/);
s = suggestNext(plan('double', 8, 12), [lift('2026-11-02', 60, [12, 10, 9])], 'kg')!;
assert.equal(s.kind, 'reps');
assert.deepEqual(s.sets.filter((x) => x.kind === 'work').map((x) => [x.weightKg, x.reps]), [[60, 12], [60, 11], [60, 10]], 'same weight, a rep more below the top');
s = suggestNext(plan('double', 8, 12), [lift('2026-11-02', 60, [9, 7, 6])], 'kg')!;
assert.equal(s.kind, 'same', 'missed reps never add weight');
assert.equal(s.sets[1].weightKg, 60);
assert.match(s.reason, /2 of 3 sets fell short of 8 reps/);
s = suggestNext(plan('double', 8, 12), [lift('2026-11-02', 60, [12, 12])], 'kg')!;
assert.notEqual(s.kind, 'up', 'a planned set not done is a miss');

// ---- Linear: up whenever every set got its reps ----
s = suggestNext(plan('linear', 5, undefined, 5), [lift('2026-11-02', 100, [5, 5, 5, 5, 5])], 'kg')!;
assert.equal(s.kind, 'up');
assert.equal(s.sets[1].weightKg, 102.5);
assert.match(s.reason, /All 5 sets got their 5 reps at 100 kg last time, so 102.5 kg/);
s = suggestNext(plan('linear', 5, undefined, 5), [lift('2026-11-02', 100, [5, 5, 5, 4, 3])], 'kg')!;
assert.equal(s.kind, 'same');
assert.equal(s.sets[1].weightKg, 100);
assert.equal(s.sets[1].reps, 5);

// ---- A stall: three sessions at one weight without more reps, then a lighter one ----
const stalled = [lift('2026-11-02', 100, [5, 5, 4, 4, 3]), lift('2026-11-04', 100, [5, 4, 4, 4, 3]), lift('2026-11-06', 100, [5, 4, 4, 3, 3])];
s = suggestNext(plan('linear', 5, undefined, 5), stalled, 'kg')!;
assert.equal(s.kind, 'lighter');
assert.equal(s.sets[1].weightKg, 90);
assert.match(s.reason, /3 sessions at 100 kg without getting further, so a lighter session at 90 kg/);
const climbing = [lift('2026-11-02', 100, [5, 4, 4, 3, 3]), lift('2026-11-04', 100, [5, 4, 4, 4, 3]), lift('2026-11-06', 100, [5, 5, 4, 4, 3])];
assert.equal(suggestNext(plan('linear', 5, undefined, 5), climbing, 'kg')!.kind, 'same', 'more reps each time isn’t a stall');
assert.equal(suggestNext(plan('linear', 5, undefined, 5), [...stalled, lift('2026-11-08', 90, [5, 5, 5, 5, 5])], 'kg')!.sets[1].weightKg, 92.5, 'and builds back up from there');

// ---- In pounds: 5 lb steps, loadable weights ----
const lbPlan = { ...plan('linear', 5, undefined, 3), stepKg: undefined };
s = suggestNext(lbPlan, [lift('2026-11-02', 225 / 2.2046226218, [5, 5, 5])], 'lb')!;
assert.match(s.reason, /225 lb last time, so 230 lb/);
assert.equal(suggestNext({ ...plan('double', 8, 12), progression: 'none' }, [lift('2026-11-02', 60, [12, 12, 12])], 'kg'), null, 'no progression, no suggestion');
assert.equal(suggestNext(plan('double', 8, 12), [], 'kg'), null, 'nothing to go on');

// ---- A timed hold: 5 s more once every set was held ----
const plank = (secs: number[]) => cleanWorkout({ id: `workout-test-plank-${secs.join('-')}`, day: '2026-11-02', title: 'Core', startedAt: at('2026-11-02', 9), endedAt: at('2026-11-02', 9, 20), exercises: [{ exercise: 'repdb:plank', name: 'Plank', category: 'strength', sets: secs.map((x) => ({ kind: 'work', seconds: x })) }] })!;
const plankPlan: RoutineExercise = { id: 'rx-2', exercise: 'repdb:plank', sets: [{ kind: 'work', seconds: 45 }, { kind: 'work', seconds: 45 }], restSeconds: 60, progression: 'double' };
assert.deepEqual(suggestNext(plankPlan, [plank([45, 50])], 'kg')!.sets.map((x) => x.seconds), [50, 55]);
assert.equal(suggestNext(plankPlan, [plank([45, 30])], 'kg')!.kind, 'same');

// ---- Bests over time ----
const sessions = [lift('2026-11-02', 100, [5, 5, 5]), lift('2026-11-09', 105, [3, 3]), lift('2026-11-16', 100, [8])];
const points = bestsOver('repdb:squat', sessions);
assert.equal(points.length, 3);
assert.equal(points[0].max, 116.7, 'Epley, to the tenth');
assert.equal(points[2].reps, 8);
const lifted = liftedExercises([...sessions, lift('2026-11-10', 60, [8], 'repdb:bench-press')]);
assert.equal(lifted[0].ref, 'repdb:squat', 'most sessions first');
assert.equal(lifted[0].best.day, '2026-11-16', 'the best session (126.7)');

// ---- The week's muscles: 1 a set for a main muscle, ½ besides; warm-ups and cardio not counted ----
const squat = lift('2026-11-17', 100, [5, 5, 5], 'repdb:squat', { primary: ['quadriceps', 'gluteus_maximus'], secondary: ['hamstrings', 'adductors', 'gluteus_medius'] });
const run = cleanWorkout({ id: 'workout-test-run', day: '2026-11-17', title: 'Run', startedAt: at('2026-11-17', 7), endedAt: at('2026-11-17', 7, 30), exercises: [{ exercise: 'repdb:run', name: 'Run', category: 'cardio', primary: ['quadriceps'], sets: [{ kind: 'work', seconds: 1800, metres: 5000 }] }] })!;
const unknown = lift('2026-11-18', 60, [8, 8], 'repdb:mystery');
const week = muscleWeek([squat, run, unknown, lift('2026-11-10', 100, [5])], '2026-11-16', '2026-11-22');
assert.equal(week.sets.QUADS, 3);
assert.equal(week.sets.GLUTES, 3, 'gluteus medius as a second muscle adds nothing to glutes already worked');
assert.equal(week.sets.HAMSTRINGS, 1.5);
assert.equal(week.unknown, 2, 'muscles not known here are said, not guessed');
assert.equal(guideOf(0), 'none');
assert.equal(guideOf(6), 'under');
assert.equal(guideOf(12), 'within');
assert.equal(guideOf(24), 'over');
const library = new Map([['repdb:mystery', { primary: ['pectoralis_major'], secondary: [] } as never]]);
assert.equal(muscleWeek([unknown], '2026-11-16', '2026-11-22', library).sets.CHEST, 2, 'the library fills in for older workouts');

// ---- Plates ----
assert.deepEqual(platesFor(100, 20, DEFAULT_PLATES_KG), { side: [25, 15], madeKg: 100, exact: true, belowBar: false });
assert.deepEqual(platesFor(62.5, 20, DEFAULT_PLATES_KG).side, [20, 1.25]);
const odd = platesFor(61, 20, DEFAULT_PLATES_KG);
assert.equal(odd.exact, false);
assert.equal(odd.madeKg, 60, 'the nearest under it');
assert.equal(platesFor(15, 20, DEFAULT_PLATES_KG).belowBar, true);
const lbSettings = cleanTraining({ id: 'training-me', unit: 'lb' }, '2026-11-18T00:00:00Z');
const lb315 = platesFor(315 / 2.2046226218, barOf(lbSettings), platesOf(lbSettings));
assert.equal(lb315.side.length, 3, '315 lb is three 45s a side');
assert.ok(lb315.exact);
const mine = cleanTraining({ id: 'training-me', unit: 'kg', barKg: 15, platesKg: [10, 20, 20, 5, 'x', 0] }, '2026-11-18T00:00:00Z');
assert.deepEqual(mine.platesKg, [20, 10, 5], 'cleaned, once each, heaviest first');
assert.equal(barOf(mine), 15);

// ---- Goals with a target ----
const target = cleanTarget({ exercise: 'repdb:squat', name: 'Squat', kg: 105, reps: 5 })!;
assert.equal(targetWords(target, 'kg'), 'Squat 105 kg × 5');
assert.equal(cleanTarget({ exercise: 'javascript:x', kg: 5 }), undefined);
assert.equal(cleanTarget({ exercise: 'repdb:squat', name: 'Squat' }), undefined, 'a target needs something to reach');
assert.equal(meetsTarget({ kind: 'work', weightKg: 105, reps: 5 }, target), true);
assert.equal(meetsTarget({ kind: 'warmup', weightKg: 105, reps: 5 }, target), false, 'not by a warm-up');
assert.equal(meetsTarget({ kind: 'work', weightKg: 105, reps: 3 }, target), false);
assert.equal(targetReachedIn(target, sessions, '2026-11-01T00:00:00Z'), null, '105 × 3 isn’t 105 × 5');
assert.equal(targetBestWords(target, sessions, 'kg'), 'Best so far: 100 kg × 8');
const hit = lift('2026-11-20', 105, [5, 5]);
assert.equal(targetReachedIn(target, [...sessions, hit], '2026-11-01T00:00:00Z')!.workout.id, hit.id);
assert.equal(targetReachedIn(target, [...sessions, hit], '2026-11-21T00:00:00Z'), null, 'only workouts since the goal was set');
const runTarget = cleanTarget({ exercise: 'repdb:run', name: 'Run', metres: 5000, seconds: 1800 })!;
assert.equal(targetWords(runTarget, 'kg'), 'Run 5 km in 30 min or less');
assert.ok(targetReachedIn(runTarget, [run], '2026-11-01T00:00:00Z'));

// ---- Quest tracks for recorded workouts ----
const twoWorkouts = [lift('2026-11-17', 100, [5, 5, 5, 5]), run];
const entries = trainingEntries(twoWorkouts, [], 'rotation', () => '2026-11-16', ['2026-11-17'])['2026-11-17'];
const days: Record<string, TempleDay> = { '2026-11-17': { day: '2026-11-17', entries } };
const quest = (track: TempleQuest['track'], target = 1): TempleQuest => ({ kind: 'quest', id: `q-${track}`, title: track, sub: 'vitality.strength', xp: 25, target, repeat: 'week', track, createdAt: '2026-11-01T00:00:00Z' });
assert.equal(questProgress(quest('training-sessions'), days, '2026-11-18').count, 2, 'a lifting session and a run, each once');
assert.equal(questProgress(quest('training-sets'), days, '2026-11-18').count, 4);
assert.equal(questProgress(quest('training-cardio'), days, '2026-11-18').count, 30);
assert.equal(questProgress(quest('training-bests'), days, '2026-11-18').count, 0);

// ---- A recorded workout's effort, its calories, and Energy ----
const timed = cleanWorkout({
  id: 'workout-test-effort',
  day: '2026-11-18',
  title: 'Mixed',
  startedAt: at('2026-11-18', 10),
  endedAt: at('2026-11-18', 11),
  exercises: [
    { exercise: 'repdb:squat', name: 'Squat', category: 'strength', met: 6, sets: [{ kind: 'work', reps: 5, weightKg: 100, at: at('2026-11-18', 10, 30) }] },
    { exercise: 'repdb:stretch', name: 'Stretch', category: 'stretching', sets: [{ kind: 'work', seconds: 600, at: at('2026-11-18', 11) }] },
  ],
})!;
const effort = effortOf(timed);
assert.equal(effort.minutes, 60);
assert.equal(effort.met, 4.2, 'half the hour at 6, half at stretching’s 2.3');
const facts = { weightKg: 80, heightCm: 180, sex: 'male' as const };
assert.equal(activeKcalEstimate(facts, undefined, [{ type: 'recorded', minutes: 60, met: 4.2 }]), Math.round(((4.2 - 1) * 3.5 * 80) / 200 * 60));
const health: Record<string, HealthDay> = { '2026-11-18': { day: '2026-11-18', sleep: { start: at('2026-11-17', 22), end: '2026-11-18T07:00:00', asleepMin: 480 } } as HealthDay };
const now = new Date('2026-11-18T20:00:00');
const plain = energyOf(health, '2026-11-18', now).now!;
const drained = energyOf(health, '2026-11-18', now, [{ start: '2026-11-18T10:00:00', end: '2026-11-18T11:00:00', kcal: 450 }]).now!;
assert.equal(plain - drained, 10, 'a recorded workout drains Energy (450 kcal is 10)');

// ---- The day's training, for the evening review ----
const day = trainingDay(twoWorkouts, '2026-11-17', 'kg');
assert.equal(day.length, 2);
assert.equal(day[0].title, 'Run', 'in the order they were done');

console.log('progression, bests, muscles, plates, targets, quest tracks, effort');
