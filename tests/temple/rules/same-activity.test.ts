import assert from 'node:assert/strict';
import { cleanWorkout, type Workout } from 'LIB/training/workout';
import { duplicateImports, keptInstead, sameActivity } from 'LIB/training/sameActivity';

// One walk kept once: Google Fit saves a walk into Health Connect again, under a new id,
// each time it grows, and also sees the walk LiferCompanion recorded. These are the shapes of that day's real walks.

function walk(id: string, start: string, end: string, metres: number, from?: 'health' | 'gpx', sport: 'walk' | 'run' | 'strength' = 'walk', at = end): Workout {
  return cleanWorkout({
    id,
    day: start.slice(0, 10),
    title: 'Afternoon walk',
    startedAt: start,
    endedAt: end,
    exercises: [{ exercise: `activity:${sport}`, name: sport, category: 'cardio', sets: [{ kind: 'work', seconds: 600, metres }] }],
    activity: { sport, distanceM: metres, movingS: 600, elapsedS: 600, timerS: 600, splits: [], splitUnit: 'km' },
    ...(from ? { imported: { from, at } } : {}),
  })!;
}

const a = walk('workout-hc-a', '2026-12-26T13:23:08Z', '2026-12-26T13:57:33Z', 1984.7, 'health');
const b = walk('workout-hc-b', '2026-12-26T13:23:08Z', '2026-12-26T14:28:41Z', 3976, 'health');
const c = walk('workout-hc-c', '2026-12-26T13:23:08Z', '2026-12-26T14:59:44Z', 5797.4, 'health');
const mine = walk('workout-phone-mine', '2026-12-26T13:26:49Z', '2026-12-26T15:18:48Z', 6945.5);

assert.ok(sameActivity(a, mine), 'the first copy overlaps the walk recorded on the phone');
assert.deepEqual(duplicateImports([a, b, c, mine]).sort(), ['workout-hc-a', 'workout-hc-b', 'workout-hc-c'], 'the phone’s own walk stays, every copy goes');
assert.deepEqual(duplicateImports([a, b, c]).sort(), ['workout-hc-a', 'workout-hc-b'], 'with no recording, the copy that ran longest stays');
assert.equal(keptInstead(a, [c])?.id, 'workout-hc-c', 'a shorter copy arriving late isn’t saved');
assert.equal(keptInstead(c, [a, b]), null, 'the longer copy is wanted (the shorter ones go once it’s saved)');

// Two walks of the same evening that only touch are two walks; a strength workout around a walk is its own.
const evening1 = walk('workout-hc-e1', '2026-12-27T19:04:10Z', '2026-12-27T19:33:01Z', 974, 'health');
const later = walk('workout-hc-e2', '2026-12-27T19:30:00Z', '2026-12-27T20:30:00Z', 4000, 'health');
assert.deepEqual(duplicateImports([evening1, later]), [], 'a few minutes’ overlap isn’t the same walk');
const gym = walk('workout-phone-gym', '2026-12-27T19:00:00Z', '2026-12-27T20:00:00Z', 0, undefined, 'strength');
assert.deepEqual(duplicateImports([evening1, gym]), [], 'a walk counted inside a strength workout isn’t a copy of it');

// The person's own things never go, even when they overlap each other.
const file = walk('workout-gpx-x', '2026-12-26T13:25:00Z', '2026-12-26T15:10:00Z', 6900, 'gpx');
assert.deepEqual(duplicateImports([mine, file]), [], 'a recording and a file brought in both stay');
assert.deepEqual(duplicateImports([mine, file, c]), ['workout-hc-c']);

console.log('same activity: ok');
