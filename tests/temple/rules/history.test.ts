import assert from 'node:assert/strict';
import { encodeTrack, type TrackPoint } from 'LIB/training/track';
import { cleanWorkout, type Workout } from 'LIB/training/workout';
import { trainingEntries } from 'LIB/training/xp';
import { actsOf, bestRecords, fitnessSeries, formWords, gearHistory, heatCoords, heatLine, nextPeriod, periodOf, sportRecords, totalOf, totalsBy, trainingLog, weekStartOf, zonesByWeek, FITNESS_DAYS, FATIGUE_DAYS } from 'LIB/training/history';
import type { TempleGear } from 'LIB/training/activity';
import { questProgress } from 'TEMPLE/quests';
import type { TempleDay, TempleQuest } from 'TEMPLE/record';
import { latestEntries } from 'TEMPLE/derive';

// Runs, walks and rides over time: totals, the log, records, fitness, zones, gear, the
// heatmap's lines, and the quests of distance.

let n = 0;
function act(day: string, sport: 'run' | 'walk' | 'hike' | 'ride', metres: number, seconds: number, extra: Partial<NonNullable<Workout['activity']>> = {}, hour = 7): Workout {
  n += 1;
  return cleanWorkout({
    id: `workout-phone-h${n}`,
    day,
    title: `${sport} ${n}`,
    startedAt: `${day}T${String(hour).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}:00.000Z`,
    endedAt: `${day}T${String(hour + 1).padStart(2, '0')}:30:00.000Z`,
    exercises: [{ exercise: `activity:${sport}`, name: sport, category: 'cardio', sets: [{ kind: 'work', seconds, metres }] }],
    activity: { sport, distanceM: metres, movingS: seconds, elapsedS: seconds + 60, timerS: seconds, splits: [], splitUnit: 'km', ...extra },
  })!;
}

// ---- Weeks, months and years ----
assert.equal(weekStartOf('2026-12-05', 1), '2026-11-30', 'a Saturday’s week starts the Monday before');
assert.equal(weekStartOf('2026-12-05', 0), '2026-11-29', 'or the Sunday, where weeks start on Sunday');
assert.equal(weekStartOf('2026-11-30', 1), '2026-11-30', 'a Monday starts its own week');
assert.equal(periodOf('2026-12-05', 'month', 1), '2026-12-01');
assert.equal(periodOf('2026-12-05', 'year', 1), '2026-01-01');
assert.equal(nextPeriod('2026-12-01', 'month'), '2027-01-01', 'December runs into the next year');
assert.equal(nextPeriod('2026-01-01', 'year'), '2027-01-01');
assert.equal(nextPeriod('2026-12-28', 'week'), '2027-01-04');

// ---- Totals ----
const workouts = [
  act('2026-11-16', 'walk', 4000, 2700, { ascentM: 20, kcal: 200, effort: 30 }),
  act('2026-11-18', 'run', 6000, 1950, { ascentM: 45, kcal: 420, effort: 70, bests: { '1k': 310, '1mi': 505, '5k': 1610 } }),
  act('2026-11-18', 'walk', 2000, 1300, {}, 18),
  // Nothing the week of the 23rd.
  act('2026-12-01', 'run', 10_200, 3300, { ascentM: 80, effort: 120, bests: { '1k': 300, '1mi': 490, '5k': 1580, '10k': 3240 } }),
  act('2026-12-03', 'ride', 25_000, 3600, { ascentM: 210, effort: 90 }),
  act('2026-12-04', 'run', 5100, 1520, { effort: 60, bests: { '1k': 285, '1mi': 470, '5k': 1505 } }),
];
const acts = actsOf(workouts);
assert.equal(acts.length, 6, 'every activity');
const weeks = totalsBy(acts, 'week', { weekStart: 1, today: '2026-12-05' });
assert.deepEqual(weeks.map((w) => w.from), ['2026-11-16', '2026-11-23', '2026-11-30'], 'from the first activity’s week to this one, the empty week too');
assert.equal(weeks[0].metres, 12_000, 'a week’s distance');
assert.equal(weeks[0].count, 3, 'and how many');
assert.equal(weeks[0].days, 2, 'on how many days');
assert.equal(weeks[0].to, '2026-11-22', 'to its last day');
assert.equal(weeks[1].count, 0, 'a week with nothing is there, empty');
assert.equal(weeks[2].bySport.ride, 25_000, 'by sport');
assert.equal(weeks[2].ascentM, 290, 'climbing adds up');
const onFoot = totalsBy(acts, 'week', { weekStart: 1, today: '2026-12-05', sports: ['run', 'walk', 'hike'] });
assert.equal(onFoot[2].metres, 15_300, 'only the sports asked for');
const months = totalsBy(acts, 'month', { weekStart: 1, today: '2027-01-10' });
assert.deepEqual(months.map((m) => [m.from, m.to, m.metres]), [['2026-11-01', '2026-11-30', 12_000], ['2026-12-01', '2026-12-31', 40_300], ['2027-01-01', '2027-01-31', 0]], 'months, into the new year');
const years = totalsBy(acts, 'year', { weekStart: 1, today: '2027-01-10' });
assert.deepEqual(years.map((y) => y.from), ['2026-01-01', '2027-01-01'], 'and years');
assert.equal(totalOf(acts).metres, 52_300, 'all time');
assert.equal(totalOf(acts, '2026-12-01').count, 3, 'or from a day on');
assert.equal(totalsBy([], 'week', { weekStart: 1, today: '2026-12-05' }).length, 0, 'nothing before the first activity');

// ---- The training log ----
const log = trainingLog(acts, { weekStart: 1, today: '2026-12-05', weeks: 3 });
assert.deepEqual(log.map((w) => w.from), ['2026-11-30', '2026-11-23', '2026-11-16'], 'newest week first');
assert.equal(log[0].days.length, 7, 'seven days a week');
assert.equal(log[0].days[0].day, '2026-11-30', 'in the week’s order');
const wednesday = log[2].days[2];
assert.deepEqual(wednesday.acts.map((a) => a.sport), ['run', 'walk'], 'a day’s activities, earliest first');
assert.equal(log[2].total.metres, 12_000, 'with the week’s total');

// ---- Records ----
const records = bestRecords(acts, '2026-12-05');
const fiveK = records.find((r) => r.key === '5k')!;
assert.equal(fiveK.best?.seconds, 1505, 'the best 5 km');
assert.deepEqual(fiveK.progression.map((p) => p.seconds), [1610, 1580, 1505], 'each time it was beaten');
assert.deepEqual(fiveK.top.map((p) => p.seconds), [1505, 1580, 1610], 'the three best');
assert.equal(fiveK.runs, 3, 'runs that covered it');
assert.equal(records.find((r) => r.key === '10k')!.runs, 1);
assert.equal(records.find((r) => r.key === 'marathon')!.best, null, 'a distance not run yet has none');
assert.equal(bestRecords(acts, '2027-01-02').find((r) => r.key === '5k')!.thisYear, null, 'a new year starts without one');
const sports = sportRecords(acts);
assert.deepEqual(sports.map((s) => s.sport), ['run', 'walk', 'ride'], 'only sports done, in their order');
assert.equal(sports[0].longest?.metres, 10_200, 'the longest run');
assert.equal(sports[0].mostClimb?.metres, 80, 'the most climbing');
assert.ok(Math.abs((sports[2].fastest?.speed ?? 0) - 6.94) < 0.01, 'the fastest ride over 10 km');
assert.equal(sports[0].fastest, null, 'runs have best times instead');

// ---- Fitness, fatigue and form ----
const one = fitnessSeries(actsOf([act('2026-01-01', 'run', 5000, 1500, { effort: 100 })]), '2026-01-03');
assert.equal(one.length, 3, 'a day each from the first effort to today');
assert.ok(Math.abs(one[0].fitness - 100 * (1 - Math.exp(-1 / FITNESS_DAYS))) < 0.06, 'one hard day lifts fitness a little');
assert.ok(Math.abs(one[0].fatigue - 100 * (1 - Math.exp(-1 / FATIGUE_DAYS))) < 0.06, 'and fatigue a lot');
assert.equal(one[0].form, 0, 'form is how the day starts');
assert.ok(one[1].form < -10, `the day after, form is down (${one[1].form})`);
const steady: Workout[] = [];
for (let d = 0; d < 200; d++) {
  const day = new Date(Date.UTC(2026, 0, 1 + d)).toISOString().slice(0, 10);
  steady.push(act(day, 'run', 8000, 2700, { effort: 50 }));
}
const long = fitnessSeries(actsOf(steady), '2026-07-19');
const end = long[long.length - 1];
assert.ok(Math.abs(end.fitness - 50) < 1 && Math.abs(end.fatigue - 50) < 0.1, `the same every day: fitness and fatigue settle at it (${end.fitness}, ${end.fatigue})`);
assert.ok(Math.abs(end.form) < 1.5, 'and form near nothing');
assert.equal(formWords(end.form).label, 'Steady');
assert.equal(formWords(-40).label, 'A lot at once');
assert.equal(formWords(12).label, 'Fresh');
assert.equal(fitnessSeries(actsOf([act('2026-01-01', 'walk', 1000, 600)]), '2026-01-05').length, 0, 'no effort scores, no fitness');

// ---- Heart-rate zones by week ----
const zoned = actsOf([act('2026-11-30', 'run', 5000, 1500, { zones: [100, 600, 500, 300, 0] }), act('2026-12-02', 'run', 5000, 1500, { zones: [0, 300, 900, 300, 0] }), act('2026-12-03', 'walk', 3000, 1800)]);
const zw = zonesByWeek(zoned, { weekStart: 1, today: '2026-12-05', weeks: 2 });
assert.deepEqual(zw.map((w) => w.from), ['2026-11-23', '2026-11-30'], 'oldest week first, ending this week');
assert.deepEqual(zw[1].seconds, [100, 900, 1400, 600, 0], 'seconds in each zone add up');
assert.equal(zw[1].noHeart, 1800, 'and time with no heart rate is said');

// ---- Gear over time ----
const shoes: TempleGear = { kind: 'gear', id: 'gear-shoes01', title: 'Pegasus', type: 'shoes', sports: ['run', 'walk'], startM: 690_000, replaceAtM: 700_000, createdAt: '2026-10-01T10:00:00.000Z' };
const fresh: TempleGear = { ...shoes, id: 'gear-shoes02', startM: undefined };
const geared = actsOf([act('2026-11-02', 'run', 6000, 1900, { gearId: shoes.id }), act('2026-12-01', 'run', 5000, 1600, { gearId: shoes.id }), act('2026-12-02', 'run', 4000, 1300, { gearId: fresh.id })]);
const gh = gearHistory([shoes, fresh], geared, '2026-12-05', 3);
assert.deepEqual(gh[0].months, [{ month: '2026-10', metres: 0 }, { month: '2026-11', metres: 6000 }, { month: '2026-12', metres: 5000 }], 'a month at a time');
assert.equal(gh[0].total, 701_000, 'with what it had before');
assert.equal(gh[0].wornOn, '2026-12-01', 'the day it reached its distance');
assert.equal(gh[1].wornOn, null, 'new ones haven’t');

// ---- The heatmap's line ----
const points: TrackPoint[] = [];
for (let t = 0; t <= 600; t++) points.push({ t, lat: 55.676 + (t * 3) / 111_195, lng: 12.568 + (t > 300 ? ((t - 300) * 3) / (111_195 * Math.cos((55.68 * Math.PI) / 180)) : 0) });
const track = encodeTrack({ id: 'workout-phone-heat', start: '2026-12-01T07:00:00.000Z' }, points);
const line = heatLine(track, 'run');
assert.ok(line, 'a route has a line');
const coords = heatCoords(line!);
assert.ok(coords.length >= 2 && coords.length < 60, `a few points where it bends (${coords.length})`);
assert.ok(Math.abs(coords[0][1] - 55.676) < 0.0001 && Math.abs(coords[0][0] - 12.568) < 0.0001, 'it starts where the run did, longitude first');
assert.ok(coords.some(([lo, la]) => Math.abs(la - (55.676 + 900 / 111_195)) < 0.0002 && Math.abs(lo - 12.568) < 0.0002), 'and keeps the corner');
assert.equal(heatLine(encodeTrack({ id: 'workout-phone-in', start: '2026-12-01T07:00:00.000Z' }, [{ t: 0 }, { t: 60 }]), 'run'), null, 'indoors there’s none');

// ---- Quests of distance and activities ----
const quest = (track: TempleQuest['track'], target: number): TempleQuest => ({ kind: 'quest', id: `quest-${track}`, title: track, sub: 'vitality.conditioning', xp: 50, target, repeat: 'week', track, createdAt: '2026-11-01T00:00:00.000Z' });
const weekWorkouts = [act('2026-11-30', 'run', 5240, 1800), act('2026-12-01', 'walk', 3100, 2200), act('2026-12-02', 'ride', 20_000, 3000), act('2026-12-03', 'walk', 700, 400)];
const weekDays = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'];
const entries = trainingEntries(weekWorkouts, [], 'rotation', (d) => weekStartOf(d, 1), weekDays);
const moved = entries['2026-11-30'][`training:${weekWorkouts[0].id}:moved`];
assert.equal(moved.amount, 5240, 'each activity leaves its metres for quests');
assert.deepEqual(moved.xp, {}, 'with no XP of its own');
assert.ok(entries['2026-12-03'][`training:${weekWorkouts[3].id}:moved`], 'a short walk too (it earns no XP, but it counts)');
const days: Record<string, TempleDay> = Object.fromEntries(Object.entries(entries).map(([day, e]) => [day, { day, entries: e }]));
assert.equal(questProgress(quest('run-km', 10), days, '2026-12-05').count, 5.2, 'kilometres run, to one decimal');
assert.equal(questProgress(quest('foot-km', 10), days, '2026-12-05').count, 9, 'on foot: runs, walks and hikes');
assert.equal(questProgress(quest('ride-km', 10), days, '2026-12-05').count, 20, 'ridden');
const four = questProgress(quest('activities', 4), days, '2026-12-05');
assert.equal(four.count, 4, 'every activity counts once');
assert.ok(four.ready, 'and the quest is ready to finish');
assert.equal(questProgress(quest('training-sessions', 9), days, '2026-12-05').count, 3, 'the short walk isn’t a training session');
assert.ok(!latestEntries(days, 50).some((e) => e.key.endsWith(':moved')), 'Latest XP doesn’t list what earned nothing');

console.log(`history: ${weeks.length} weeks, 5 km best ${fiveK.best?.seconds} s, fitness ${end.fitness}`);
