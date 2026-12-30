import assert from 'node:assert/strict';
import { BEST_DISTANCES, cleanTrack, decodeInts, decodePolyline, decodeTrack, encodeInts, encodePolyline, encodeTrack, metresBetween, slopeCost, summarize, chartSamples, routeForMap, simplify, zoneEdges, clockSummary, TIMED_MET, type Athlete, type TrackPoint } from 'LIB/training/track';
import { activityFromTrack, cleanActivity, cleanGear, defaultGearFor, gearDistances, paceWords, activityTitle } from 'LIB/training/activity';
import { cleanWorkout, type Workout } from 'LIB/training/workout';
import { trainingEntries, activityBestsIn, ACTIVITY_BEST_XP, WEEK_DISTANCE_XP, CARDIO_XP_PER_MINUTE } from 'LIB/training/xp';
import { cleanItem } from 'TEMPLE/record';
import { activityExercise } from 'LIB/training/activityBuild';

/** An activity's own exercise for a kind on the clock (as the phone's saves make it). */
const activityExerciseFor = (sport: 'intervals' | 'yoga', seconds: number) => activityExercise({ sport, indoor: true, distanceM: 0, movingS: seconds, elapsedS: seconds, timerS: seconds, splits: [], splitUnit: 'km' }, { weightKg: 80 });

// Runs, walks and rides: the track's encoding and everything worked out from it.

// ---- The encoding ----
const ints = [0, 1, -1, 31, 32, -32, 1_000_000, -90_000_000, 180_000_000, 864_000, 5];
assert.deepEqual(decodeInts(encodeInts(ints)), ints, 'whole numbers come back exactly, big and small');
assert.equal(decodeInts('@@@\u0001'), null, 'a stream with characters that aren’t the encoding is refused');
// Google's own example of an encoded polyline.
assert.equal(encodePolyline([[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]]), '_p~iF~ps|U_ulLnnqC_mqNvxq`@', 'routes are written the way map apps write them');
assert.deepEqual(decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@'), [[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]], 'and read back');

// A seeded wobble, so every run of the tests is the same.
let seed = 42;
const random = () => ((seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31);
const gauss = () => Math.sqrt(-2 * Math.log(random() + 1e-12)) * Math.cos(2 * Math.PI * random());
const LAT0 = 55.676;
const LNG0 = 12.568;
const north = (metres: number) => LAT0 + metres / 111_195;

/**
 * A run due north: `speed(t)` metres a second, one fix a second, with GPS error as a phone's is: a slow drift of a few
 * metres (each second 98% of the last plus a little) and a small jitter from fix to fix.
 */
function run(seconds: number, speed: (t: number) => number, extra: (t: number, metres: number) => Partial<TrackPoint> = () => ({}), drift = 3, jitter = 0.7): { points: TrackPoint[]; truth: number[] } {
  const points: TrackPoint[] = [];
  const truth: number[] = [];
  let metres = 0;
  let dn = 0;
  let de = 0;
  const step = drift * Math.sqrt(1 - 0.98 ** 2);
  for (let t = 0; t <= seconds; t++) {
    if (t) metres += speed(t);
    truth.push(metres);
    dn = 0.98 * dn + gauss() * step;
    de = 0.98 * de + gauss() * step;
    const east = (de + gauss() * jitter) / (111_195 * Math.cos((LAT0 * Math.PI) / 180));
    points.push({ t, lat: north(metres + dn + gauss() * jitter), lng: LNG0 + east, ...extra(t, metres) });
  }
  return { points, truth };
}

const athlete: Athlete = { weightKg: 70, heightCm: 178, age: 35, sex: 'male', maxHr: 184, restHr: 55, restingKcal: 1700 };

// ---- Distance, the timer and moving ----
const steady = run(1800, () => 3);
const track = encodeTrack({ id: 'workout-phone-steady', start: '2026-12-05T07:00:00.000Z', from: { alt: 'barometer' } }, steady.points);
const again = decodeTrack(track)!;
assert.equal(again.length, steady.points.length, 'every point comes back');
assert.ok(Math.abs(again[100].lat! - steady.points[100].lat!) < 1e-6 && Math.abs(again[100].lng! - steady.points[100].lng!) < 1e-6, 'positions kept to a millionth of a degree');
const bytesPerHour = (JSON.stringify(track).length / 1800) * 3600;
assert.ok(bytesPerHour < 40_000, `an hour is about 35 KB or less (${Math.round(bytesPerHour / 1000)} KB)`);
assert.ok(cleanTrack(JSON.parse(JSON.stringify(track))), 'a track sent and checked is kept');
assert.equal(cleanTrack({ ...track, n: track.n + 1 }), null, 'one whose streams don’t match its length is refused');
assert.equal(cleanTrack({ ...track, lat: 'x' }), track.lat === undefined ? null : cleanTrack({ ...track, lat: 'x' }), 'a broken stream is refused');

const s = summarize(track, 'run', athlete)!;
assert.ok(Math.abs(s.distanceM - 5400) / 5400 < 0.02, `distance within 2% through a phone's GPS error (${s.distanceM} m of 5,400)`);
assert.equal(s.elapsedS, 1800);
assert.ok(s.movingS >= 1795, 'all of it moving');
assert.equal(s.splits.length, 6, 'five whole km and the last part');
assert.ok(s.splits.slice(0, 5).every((x) => x.m === 1000) && Math.abs(s.splits[5].m - 400) < 60, 'each split a km, the last what was left');
assert.ok(s.splits.slice(0, 5).every((x) => Math.abs(x.s - 333) < 6), 'each km about 5:33');
assert.ok(s.bests?.['5k'] && Math.abs(s.bests['5k'] - 1667) < 20, 'the best 5 km');
assert.ok(!s.bests?.['10k'], 'no best for a distance it didn’t cover');
assert.ok(['5:32 /km', '5:33 /km', '5:34 /km'].includes(paceWords(s.movingS, s.distanceM, 'km')), 'pace in words');
assert.equal(paceWords(359.6, 1000, 'km'), '6:00 /km', 'a pace rounding up to the minute');
assert.ok(s.preview && decodePolyline(s.preview).length <= 120, 'a small picture of the route');
assert.ok(s.bounds && s.bounds[0] < s.bounds[2], 'its box on the map');
// Calories without heart rate: ACSM's running, about 1 kcal per kg and km over resting.
assert.ok(s.kcal && s.kcal > 320 && s.kcal < 420 && s.kcalFrom === 'pace', `calories from pace (${s.kcal})`);
assert.ok(s.avgPw && s.pwEstimated && Math.abs(s.avgPw - 210) < 25, `power estimated: about weight × speed on the flat (${s.avgPw} W)`);

// ---- Standing still, a pause, walking home while paused ----
const stops = run(1500, (t) => (t > 300 && t <= 420 ? 0 : 3));
// Paused from 900 s to 1000 s: nothing recorded meanwhile, and carrying on 500 m further north than where it stopped.
const paused = encodeTrack(
  { id: 'workout-phone-stops', start: '2026-12-05T08:00:00.000Z', pauses: [[900, 1000]] },
  stops.points.filter((p) => p.t <= 900 || p.t >= 1000).map((p) => (p.t >= 1000 ? { ...p, lat: p.lat! + 500 / 111_195 } : p)),
);
const ps = summarize(paused, 'run', athlete)!;
assert.ok(ps.movingS <= 1500 - 120 - 100 + 5 && ps.movingS >= 1500 - 120 - 100 - 15, `two minutes standing and the pause aren’t moving (${ps.movingS} s)`);
assert.ok(Math.abs(ps.timerS - 1400) <= 1, 'the timer leaves the pause out');
assert.ok(Math.abs(ps.distanceM - (stops.truth[1500] - 300)) < 80, `what was covered while paused doesn’t count (${ps.distanceM} m)`);

// ---- A fast kilometre in the middle: the best km is that one ----
const fartlek = run(1500, (t) => (t > 600 && t <= 840 ? 4.2 : 2.8));
const fs = summarize(encodeTrack({ id: 'workout-phone-fast', start: '2026-12-05T09:00:00.000Z' }, fartlek.points), 'run', athlete)!;
assert.ok(fs.bests?.['1k'] && fs.bests['1k'] < 250 && fs.bests['1k'] > 230, `the fastest km is found wherever it was (${fs.bests?.['1k']} s)`);

// ---- A hill: climbing counted once, the barometer's wobble not at all ----
const hill = run(1200, () => 3, (t, m) => ({ alt: 20 + (m < 1800 ? m / 60 : Math.max(0, 30 - (m - 1800) / 60)) + gauss() * 0.3 }));
const hs = summarize(encodeTrack({ id: 'workout-phone-hill', start: '2026-12-05T10:00:00.000Z', from: { alt: 'barometer' } }, hill.points), 'run', athlete)!;
assert.ok(hs.ascentM! >= 27 && hs.ascentM! <= 33, `30 m up (${hs.ascentM})`);
assert.ok(hs.descentM! >= 27 && hs.descentM! <= 33, `30 m down (${hs.descentM})`);
const flatOnly = run(600, () => 3, () => ({ alt: 20 + gauss() * 0.4 }));
const fls = summarize(encodeTrack({ id: 'workout-phone-flat', start: '2026-12-05T10:00:00.000Z', from: { alt: 'barometer' } }, flatOnly.points), 'run', athlete)!;
assert.ok(fls.ascentM! <= 3, `a flat road’s wobble adds next to nothing (${fls.ascentM})`);
assert.ok(slopeCost(0.1) > slopeCost(0) && slopeCost(-0.1) < slopeCost(0), 'uphill costs more, gentle downhill less (Minetti)');
const climb = run(900, () => 2.5, (t, m) => ({ alt: 10 + m * 0.06 }));
const cs = summarize(encodeTrack({ id: 'workout-phone-climb', start: '2026-12-05T11:00:00.000Z', from: { alt: 'barometer' } }, climb.points), 'run', athlete)!;
assert.ok(cs.gapS! < cs.timerS * 0.85, 'uphill, the grade-adjusted time is faster than the clock');

// ---- Heart rate: zones, the effort score, calories ----
const hrRun = run(2400, () => 3, (t) => ({ hr: Math.round(120 + Math.min(45, t / 30)), cad: 168 }));
const hrs = summarize(encodeTrack({ id: 'workout-phone-hr', start: '2026-12-05T12:00:00.000Z', from: { hr: 'strap', cad: 'phone' } }, hrRun.points), 'run', athlete)!;
assert.ok(hrs.avgHr! > 140 && hrs.avgHr! < 160 && hrs.maxHr === 165, 'average and highest heart rate');
assert.equal(hrs.zones!.reduce((a, b) => a + b, 0), 2400, 'every second in a zone');
assert.ok(hrs.effort! > 40 && hrs.effortFrom === 'heart', `an effort score from heart rate (${hrs.effort})`);
assert.ok(hrs.vigorousMin! > 0, 'minutes at a hard heart rate');
assert.ok(hrs.kcal! > 350 && hrs.kcalFrom === 'heart', `calories from heart rate (${hrs.kcal})`);
assert.equal(hrs.avgCad, 168, 'cadence');
assert.deepEqual(zoneEdges(athlete), [55, 132, 145, 158, 171], 'zones by the heart-rate reserve');
const felt = summarize(track, 'run', athlete, { felt: 5 })!;
assert.ok(felt.effortFrom === 'felt' && Math.abs(felt.effort! - Math.round(5 * 30 * 0.34)) <= 1, 'without heart rate, the effort from how it felt');

// ---- Graphs and the map ----
const samples = chartSamples(track, 'run', athlete, 200);
assert.ok(samples.length >= 195 && samples.length <= 202, 'about the samples asked for');
assert.ok(samples.slice(5, -5).every((x) => x.pace && Math.abs(x.pace - 333) < 40), 'pace around 5:33 all along');
const route = routeForMap(track, 'run', 300)!;
assert.ok(route.coords.length <= 300 && route.coords.length === route.dist.length, 'a route for the map, each point with its distance');
assert.ok(route.coords[0][0] > 12 && route.coords[0][1] > 55, 'longitude first, as maps take it');
assert.equal(simplify([[0, 0], [0, 0.5], [0, 1]], 2).length, 2, 'a straight line needs only its ends');
assert.ok(metresBetween(55, 12, 56, 12) > 111_000 && metresBetween(55, 12, 56, 12) < 111_400, 'a degree north is about 111 km');

// ---- Indoors: a footpod's distance, no positions ----
const indoor = encodeTrack({ id: 'workout-phone-indoor', start: '2026-12-05T13:00:00.000Z', from: { d: 'footpod' } }, Array.from({ length: 601 }, (_, t) => ({ t, d: t * 2.5, cad: 160 })));
const is = summarize(indoor, 'run', athlete)!;
assert.ok(Math.abs(is.distanceM - 1500) < 1 && !is.preview, 'indoors the footpod’s distance, and no map');

// ---- The summary kept with its workout ----
const summary = activityFromTrack(track, { sport: 'run', felt: 6, gearId: 'gear-phone-shoes1', sensors: ['gps', 'barometer'] }, athlete, 'km')!;
assert.equal(summary.felt, 6);
assert.equal(summary.gearId, 'gear-phone-shoes1');
assert.equal(summary.track, true);
assert.deepEqual(cleanActivity(JSON.parse(JSON.stringify(summary))), summary, 'a summary survives being stored and read back');
assert.equal(cleanActivity({ ...summary, sport: 'swim' })?.sport, 'swim', 'a swim is one too (on the clock, Stage 5)');
assert.equal(cleanActivity({ ...summary, sport: 'kayak' }), null, 'only the kinds LiferOS knows');
const typed = activityFromTrack(null, { sport: 'walk', distanceM: 3000, movingS: 2100, elapsedS: 2200, splits: [], splitUnit: 'km', felt: 3 }, athlete, 'km')!;
assert.ok(typed.distanceM === 3000 && typed.effortFrom === 'felt' && !typed.track, 'without a track, the phone’s numbers stand');
assert.equal(activityTitle('run', new Date(2026, 11, 5, 7)), 'Morning run');
assert.equal(activityTitle('ride', new Date(2026, 11, 5, 19), true), 'Evening indoor ride');

// ---- Gear ----
const shoes = cleanGear({ id: 'gear-phone-shoes1', title: 'Pegasus', type: 'shoes', startM: 120_000, replaceAtM: 700_000, isDefault: true }, '2026-12-01T00:00:00.000Z')!;
assert.deepEqual(shoes.sports, ['run', 'walk', 'hike'], 'shoes are for going on foot unless said');
assert.equal(cleanItem({ ...shoes })?.kind, 'gear', 'gear is a Temple item');
const bike = cleanGear({ id: 'gear-phone-bike1', title: 'Road bike', type: 'bike' }, '2026-12-01T00:00:00.000Z')!;
assert.equal(defaultGearFor([shoes, bike], 'run')?.id, shoes.id, 'the default shoes go on a run by themselves');
assert.equal(defaultGearFor([shoes, bike], 'ride')?.id, bike.id, 'the only bike goes on a ride');
assert.equal(defaultGearFor([{ ...shoes, retired: true }], 'run'), null, 'retired shoes don’t');

// ---- Workouts, and their XP ----
let n = 0;
function activityWorkout(day: string, sport: 'run' | 'walk', metres: number, seconds: number, extra: Partial<Workout['activity']> = {}): Workout {
  n += 1;
  return cleanWorkout({
    id: `workout-phone-a${n}`,
    day,
    title: sport === 'run' ? 'Morning run' : 'Walk',
    startedAt: `${day}T07:${String(n % 60).padStart(2, '0')}:00.000Z`,
    endedAt: `${day}T08:00:00.000Z`,
    exercises: [{ exercise: `activity:${sport}`, name: sport === 'run' ? 'Run' : 'Walk', category: 'cardio', sets: [{ kind: 'work', seconds, metres }] }],
    activity: { sport, distanceM: metres, movingS: seconds, elapsedS: seconds, timerS: seconds, splits: [], splitUnit: 'km', ...extra },
  })!;
}
const weekStart = (day: string) => {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};
const r1 = activityWorkout('2026-11-30', 'run', 5200, 1860, { vigorousMin: 10 });
assert.ok(r1?.activity && r1.exercises[0].exercise === 'activity:run', 'an activity’s workout keeps the activity as its exercise');
let e = trainingEntries([r1], [], 'rotation', weekStart, ['2026-11-30'], { effort: 1.2 })['2026-11-30'];
const cardio = e[`training:${r1.id}:cardio`];
const factor = Math.min(2, 1.2 * (1 + 10 / 31));
assert.equal(cardio.xp['vitality.conditioning'], Math.round(31 * CARDIO_XP_PER_MINUTE * factor), '2 XP a moving minute with the effort bonus');
assert.ok(/5\.20 km in 31 min/.test(cardio.label), `said in words (${cardio.label})`);
const shortWalk = activityWorkout('2026-11-30', 'walk', 600, 420);
assert.ok(!trainingEntries([shortWalk], [], 'rotation', weekStart, ['2026-11-30'])['2026-11-30']?.[`training:${shortWalk.id}:cardio`], 'under 10 minutes earns nothing');

// Bests: after three earlier runs over the distance, a faster one earns.
const history = [activityWorkout('2026-11-20', 'run', 5000, 1700, { bests: { '1k': 330, '5k': 1700 } }), activityWorkout('2026-11-22', 'run', 5000, 1690, { bests: { '1k': 325, '5k': 1690 } }), activityWorkout('2026-11-24', 'run', 5000, 1680, { bests: { '1k': 320, '5k': 1680 } })];
const faster = activityWorkout('2026-11-26', 'run', 5000, 1620, { bests: { '1k': 300, '5k': 1620 } });
const bests = activityBestsIn(faster, [...history, faster]);
assert.deepEqual(bests.map((b) => b.key).sort(), ['1k', '5k'], 'faster over 1 km and 5 km than every earlier run');
e = trainingEntries([...history, faster], [], 'rotation', weekStart, ['2026-11-26'])['2026-11-26'];
assert.equal(e[`training:record:${faster.id}:5k`].xp['vitality.conditioning'], ACTIVITY_BEST_XP, 'a new best earns 10 XP');
assert.ok(/New best: 5 km in 27:00/.test(e[`training:record:${faster.id}:5k`].label));
assert.equal(activityBestsIn(history[2], history).length, 0, 'not before three earlier runs covered it');
const walkBest = activityWorkout('2026-11-27', 'walk', 5000, 2400, { bests: { '5k': 100 } });
assert.equal(activityBestsIn(walkBest, [...history, walkBest]).length, 0, 'walks don’t race the clock');
assert.ok(BEST_DISTANCES.filter((d) => d.xp).map((d) => d.key).join() === '1k,5k,10k,half,marathon', 'the distances that earn');

// The weekly distance: 30 XP on the day it was reached.
const week = [activityWorkout('2026-11-30', 'walk', 6000, 4000), activityWorkout('2026-12-02', 'run', 5000, 1700), activityWorkout('2026-12-04', 'walk', 5000, 3600)];
const days = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'];
const all = trainingEntries(week, [], 'rotation', weekStart, days, { weekGoal: { km: 10, sports: ['run', 'walk', 'hike'] } });
assert.equal(all['2026-12-02']?.['training:distance-week:2026-11-30']?.xp['vitality.conditioning'], WEEK_DISTANCE_XP, 'reached on Wednesday');
assert.ok(!all['2026-12-04']?.['training:distance-week:2026-11-30'], 'and only once');
const ridesOnly = trainingEntries(week, [], 'rotation', weekStart, days, { weekGoal: { km: 10, sports: ['ride'] } });
assert.ok(!Object.values(ridesOnly).some((d) => d['training:distance-week:2026-11-30']), 'only the sports chosen count');

// Distances along the way of gear.
const used = gearDistances([shoes], [{ activity: { ...summary } }, { activity: { ...summary, gearId: undefined } }]);
assert.ok(Math.abs(used.get(shoes.id)! - (120_000 + summary.distanceM)) < 1, 'gear’s distance: what it had, and its activities');

// ---- On the clock: strength, intervals, yoga and the rest ----
{
  const athlete: Athlete = { weightKg: 80, age: 40, sex: 'male', restHr: 55, maxHr: 180, restingKcal: 1750 };
  // Forty minutes of intervals with a strap every 5 s, a 2-minute pause and a round pressed: no GPS, no distance.
  const pts: TrackPoint[] = [];
  for (let t = 0; t <= 2520; t += 5) pts.push({ t, hr: 120 + Math.round(30 * Math.abs(Math.sin(t / 120))) });
  const clockTrack = encodeTrack({ id: 'workout-phone-clock1', start: '2026-12-06T07:00:00.000Z', pauses: [[1200, 1320]], laps: [600, 1500], from: { hr: 'strap' } }, pts);
  const timed = summarize(clockTrack, 'intervals', athlete, { felt: 7 })!;
  assert.equal(timed.distanceM, 0, 'no distance');
  assert.equal(timed.movingS, 2400, 'every second on the timer counts, pauses left out');
  assert.equal(timed.splits.length, 0, 'no splits');
  assert.equal(timed.laps?.length, 3, 'the rounds pressed');
  assert.ok(timed.kcal && timed.kcalFrom === 'heart', 'calories from the heart');
  assert.ok(timed.effortFrom === 'heart' && (timed.zones?.reduce((a, b) => a + b, 0) ?? 0) > 2000, 'effort and zones from the heart');
  const byTime = chartSamples(clockTrack, 'intervals', athlete, 100);
  assert.ok(byTime.length > 50 && byTime.every((x) => x.d === 0 && x.pace === undefined) && byTime[byTime.length - 1].t >= 2390, 'graphs along the time, with no pace');
  // Without a strap: calories from what the kind usually costs, effort from how it felt.
  const yoga = activityFromTrack(null, { sport: 'yoga', indoor: true, felt: 4, ...clockSummary('yoga', 3600, athlete) }, athlete, 'km')!;
  assert.equal(yoga.kcal, Math.round((TIMED_MET.yoga - 1) * 80), 'an hour of yoga: (2.8 − 1) MET × 80 kg');
  assert.equal(yoga.kcalFrom, 'kind');
  assert.equal(yoga.effort, Math.round(4 * 60 * 0.34), 'how it felt × minutes');
  assert.equal(activityTitle('intervals', new Date('2026-12-06T07:00:00'), true), 'Morning intervals', 'no “indoor” in a title on the clock');

  // XP: intervals earn as a walk does; yoga as stretching; strength by its sets alone; nothing has a distance entry.
  const clockWorkout = (sport: 'intervals' | 'yoga' | 'strength', minutes: number, exercises: unknown[]) =>
    cleanWorkout({ id: `workout-phone-${sport}1`, day: '2026-12-06', title: `Morning ${sport}`, startedAt: '2026-12-06T07:00:00.000Z', endedAt: `2026-12-06T07:${String(minutes).padStart(2, '0')}:00.000Z`, exercises, activity: { sport, indoor: true, distanceM: 0, movingS: minutes * 60, elapsedS: minutes * 60, timerS: minutes * 60, splits: [], splitUnit: 'km', vigorousMin: 10 } })!;
  const intervals = clockWorkout('intervals', 40, [activityExerciseFor('intervals', 2400)]);
  let ce = trainingEntries([intervals], [], 'rotation', weekStart, ['2026-12-06'], { effort: 1.1 })['2026-12-06'];
  assert.equal(ce[`training:${intervals.id}:cardio`].xp['vitality.conditioning'], Math.round(40 * CARDIO_XP_PER_MINUTE * Math.min(2, 1.1 * (1 + 10 / 40))), 'intervals: 2 XP a minute with the effort bonus');
  assert.match(ce[`training:${intervals.id}:cardio`].label, /^Morning intervals, 40 min/);
  assert.ok(!ce[`training:${intervals.id}:moved`], 'no distance entry (quests of km and activities count runs, walks, hikes and rides)');
  const yogaW = clockWorkout('yoga', 45, [activityExerciseFor('yoga', 2700)]);
  ce = trainingEntries([yogaW], [], 'rotation', weekStart, ['2026-12-06'])['2026-12-06'];
  assert.equal(ce[`training:${yogaW.id}:stretch`].xp['vitality.recovery'], 45, 'yoga: 1 XP a minute to Recovery');
  assert.ok(!ce[`training:${yogaW.id}:cardio`], 'and nothing as cardio');
  const gym = clockWorkout('strength', 50, [{ exercise: 'repdb:bench-press', name: 'Bench press', category: 'strength', sets: [1, 2, 3, 4].map(() => ({ kind: 'work', reps: 8, weightKg: 60 })) }]);
  ce = trainingEntries([gym], [], 'rotation', weekStart, ['2026-12-06'], { effort: 1.3 })['2026-12-06'];
  assert.equal(ce[`training:${gym.id}`].xp['vitality.strength'], 12, 'strength: its sets');
  assert.ok(ce[`training:${gym.id}:session`], 'and its session');
  assert.ok(!ce[`training:${gym.id}:cardio`], 'its clock earns nothing more (no XP twice)');
}

console.log(`${Math.round(s.distanceM)} m, ${Math.round(bytesPerHour / 1000)} KB an hour, ${hrs.kcal} kcal by heart rate`);
