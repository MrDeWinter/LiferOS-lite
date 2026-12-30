import assert from 'node:assert/strict';
import FitParser from 'fit-file-parser';
import { FitEncoder, FitBaseType as B } from 'fit-file-parser/encoder';
import { encodeTrack, decodeTrack, metresBetween, type TrackPoint } from 'LIB/training/track';
import { fromFit, importPlan, importedActivityId, parseGpx, parseTcx, sportFrom, stravaDate, stravaRows, trackAsGpx, trackOfFound, withStrava, type FitData } from 'LIB/training/activityFiles';
import { elevationSamples, surfaceLine, surfaceOf, surfaceQuery, surfaceLines, weatherAt, weatherLine, withGround, wayOf } from 'LIB/training/extras';
import { activityFromTrack, cleanActivity } from 'LIB/training/activity';
import { reworked } from 'LIB/training/activityBuild';
import { cleanWorkout } from 'LIB/training/workout';
import { earnsXp } from 'LIB/training/xp';
import { parseCsv } from 'LIB/csv';
import { sanitizeOverpassBody } from '../../../core/gods-eye-view/server/providers/overpass/query.js';

// Runs, walks and rides brought in: GPX, TCX, FIT and Strava's export; and what an
// activity learns from the world (the ground, the weather, the surface).

const athlete = { weightKg: 72, heightCm: 178, age: 36, sex: 'male' as const, maxHr: 186, restHr: 55, restingKcal: 1700 };

// ---- Sports ----
assert.equal(sportFrom('Trail Run'), 'run');
assert.equal(sportFrom('running'), 'run');
assert.equal(sportFrom('Walk'), 'walk');
assert.equal(sportFrom('Hike'), 'hike');
assert.equal(sportFrom('E-Bike Ride'), 'ride');
assert.equal(sportFrom('cycling'), 'ride');
assert.equal(sportFrom('9'), 'run', 'Strava’s GPX numbers');
assert.equal(sportFrom('Swim'), 'swim', 'a swim is on the clock');
assert.equal(sportFrom('Weight Training'), 'strength', 'Strava’s weight training is strength');
assert.equal(sportFrom('HIIT'), 'intervals');
assert.equal(sportFrom('Rowing'), 'cardio');
assert.equal(sportFrom('Kayaking'), null, 'what LiferOS has no kind for isn’t guessed');

// ---- GPX (Strava's, with heart rate and cadence, two segments) ----
const gpxPoint = (t: number, lat: number, extra = '') => `<trkpt lat="${lat.toFixed(6)}" lon="12.550000"><ele>${(12 + t / 100).toFixed(1)}</ele><time>${new Date(Date.UTC(2026, 10, 30, 7, 0, t)).toISOString()}</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${140 + (t % 7)}</gpxtpx:hr><gpxtpx:cad>86</gpxtpx:cad></gpxtpx:TrackPointExtension>${extra}</extensions></trkpt>`;
const seg1 = Array.from({ length: 300 }, (_, t) => gpxPoint(t, 55.69 + t * 0.00003)).join('\n');
const seg2 = Array.from({ length: 300 }, (_, k) => gpxPoint(400 + k, 55.69 + (300 + k) * 0.00003)).join('\n');
const gpx = `<?xml version="1.0"?><gpx creator="StravaGPX" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"><metadata><time>2026-11-30T07:00:00Z</time></metadata><trk><name>Morning Run &amp; coffee</name><type>9</type><trkseg>${seg1}</trkseg><trkseg>${seg2}</trkseg></trk></gpx>`;
const [g] = parseGpx(gpx, 'activities/123.gpx');
assert.ok(g, 'a GPX run is read');
assert.equal(g.title, 'Morning Run & coffee', 'with its name');
assert.equal(g.sport, 'run');
assert.equal(g.points.length, 600, 'every point');
assert.equal(g.points[0].hr, 140, 'heart rate from Garmin’s extension');
assert.equal(g.points[0].cad, 86);
assert.ok(g.points[0].alt === 12, 'height');
assert.deepEqual(g.pauses, [[299, 400]], 'the gap between segments is a pause');
assert.equal(g.from.hr, 'file');
const gTrack = trackOfFound(g, 'workout-imp-test1')!;
const gSum = activityFromTrack(gTrack, { sport: 'run', sensors: ['file'] }, athlete, 'km')!;
const truth = metresBetween(55.69, 12.55, 55.69 + 599 * 0.00003, 12.55) - metresBetween(55.69 + 299 * 0.00003, 12.55, 55.69 + 300 * 0.00003, 12.55);
assert.ok(Math.abs(gSum.distanceM - truth) / truth < 0.03, `its distance (${Math.round(gSum.distanceM)} of ${Math.round(truth)} m), nothing across the pause`);
assert.ok(gSum.elapsedS >= 699 && gSum.timerS < 610, 'the pause is out of the timer');

// ---- TCX (Garmin's: laps, a run's cadence per leg, watts) ----
const tcxPoint = (t: number) => `<Trackpoint><Time>${new Date(Date.UTC(2026, 10, 29, 6, 30, t)).toISOString()}</Time><Position><LatitudeDegrees>${(55.7 + t * 0.00003).toFixed(6)}</LatitudeDegrees><LongitudeDegrees>12.6</LongitudeDegrees></Position><AltitudeMeters>8</AltitudeMeters><DistanceMeters>${(t * 3.3).toFixed(1)}</DistanceMeters><HeartRateBpm><Value>150</Value></HeartRateBpm><Extensions><ns3:TPX><ns3:RunCadence>84</ns3:RunCadence><ns3:Watts>260</ns3:Watts></ns3:TPX></Extensions></Trackpoint>`;
const tcx = `<TrainingCenterDatabase><Activities><Activity Sport="Running"><Id>2026-11-29T06:30:00Z</Id><Lap StartTime="2026-11-29T06:30:00Z"><Track>${Array.from({ length: 200 }, (_, t) => tcxPoint(t)).join('')}</Track></Lap><Lap StartTime="2026-11-29T06:33:20Z"><Track>${Array.from({ length: 200 }, (_, t) => tcxPoint(200 + t)).join('')}</Track></Lap><Notes>Felt quick</Notes></Activity></Activities></TrainingCenterDatabase>`;
const [t] = parseTcx(tcx, 'run.tcx');
assert.equal(t.sport, 'run');
assert.equal(t.points.length, 400);
assert.equal(t.points[0].cad, 168, 'a run’s cadence per leg becomes steps a minute');
assert.equal(t.points[0].pw, 260);
assert.deepEqual(t.laps, [199], 'its laps');
assert.equal(t.notes, 'Felt quick');
assert.ok(t.points.every((p) => p.d === undefined), 'outdoors the positions carry the distance');
const treadmill = parseTcx(tcx.replace('Sport="Running"', 'Sport="Running"').replace(/<Position>[\s\S]*?<\/Position>/g, ''), 'treadmill.tcx')[0];
assert.ok(treadmill.indoor && treadmill.points[10].d !== undefined && treadmill.from.d === 'file', 'without positions: indoors, the watch’s distance');

// ---- FIT (made with the library's own encoder, read as LiferOS reads one) ----
const enc = new FitEncoder();
const t0 = Date.UTC(2026, 10, 28, 17, 0, 0);
const ts = (s: number) => FitEncoder.toFitTimestamp(new Date(t0 + s * 1000));
const semi = (deg: number) => Math.round((deg / 180) * 2 ** 31);
enc.writeMessage(0, [{ number: 0, size: 1, baseType: B.Enum, value: 4 }, { number: 3, size: 4, baseType: B.Uint32z, value: 3_900_123 }, { number: 4, size: 4, baseType: B.Uint32, value: ts(0) }], 0);
enc.writeMessage(21, [{ number: 253, size: 4, baseType: B.Uint32, value: ts(0) }, { number: 0, size: 1, baseType: B.Enum, value: 0 }, { number: 1, size: 1, baseType: B.Enum, value: 0 }], 1);
for (let s = 0; s < 1200; s++) {
  if (s === 600) enc.writeMessage(21, [{ number: 253, size: 4, baseType: B.Uint32, value: ts(600) }, { number: 0, size: 1, baseType: B.Enum, value: 0 }, { number: 1, size: 1, baseType: B.Enum, value: 4 }], 1);
  if (s === 660) enc.writeMessage(21, [{ number: 253, size: 4, baseType: B.Uint32, value: ts(660) }, { number: 0, size: 1, baseType: B.Enum, value: 0 }, { number: 1, size: 1, baseType: B.Enum, value: 0 }], 1);
  if (s >= 600 && s < 660) continue; // paused a minute
  const fields = [
    { number: 253, size: 4, baseType: B.Uint32, value: ts(s) },
    { number: 3, size: 1, baseType: B.Uint8, value: 130 + Math.floor(s / 40) },
    { number: 4, size: 1, baseType: B.Uint8, value: 85 },
    { number: 2, size: 2, baseType: B.Uint16, value: Math.round((30 + s / 60 + 500) * 5) },
    { number: 7, size: 2, baseType: B.Uint16, value: 240 },
  ];
  // The first 10 seconds before GPS found itself: no position.
  if (s >= 10) fields.push({ number: 0, size: 4, baseType: B.Sint32, value: semi(55.68 + s * 0.000028) }, { number: 1, size: 4, baseType: B.Sint32, value: semi(12.57) });
  enc.writeMessage(20, fields, 2);
}
enc.writeMessage(19, [{ number: 253, size: 4, baseType: B.Uint32, value: ts(500) }, { number: 2, size: 4, baseType: B.Uint32, value: ts(0) }], 3);
enc.writeMessage(19, [{ number: 253, size: 4, baseType: B.Uint32, value: ts(1199) }, { number: 2, size: 4, baseType: B.Uint32, value: ts(500) }], 3);
enc.writeMessage(18, [{ number: 253, size: 4, baseType: B.Uint32, value: ts(1199) }, { number: 2, size: 4, baseType: B.Uint32, value: ts(0) }, { number: 5, size: 1, baseType: B.Enum, value: 1 }, { number: 9, size: 4, baseType: B.Uint32, value: 370_000 }, { number: 7, size: 4, baseType: B.Uint32, value: 1_199_000 }], 4);
const bytes = enc.close();
const fit = (await new FitParser({ force: false, mode: 'list' }).parseAsync(bytes.buffer as ArrayBuffer)) as unknown as FitData;
const f = fromFit(fit, 'garmin/123.fit', 'garmin')!;
assert.ok(f, 'a FIT run is read');
assert.equal(f.sport, 'run', 'its sport');
assert.equal(f.start, new Date(t0 + 10_000).toISOString(), 'from the first position (the seconds before GPS are left out)');
assert.ok(f.points.every((p) => p.lat !== undefined), 'every point has a position');
assert.equal(f.points[0].cad, 170, 'a run’s cadence per leg becomes steps a minute');
assert.ok(f.points[0].hr === 130 && f.points[0].pw === 240, 'heart rate and power');
assert.deepEqual(f.pauses, [[590, 650]], 'the watch’s own pause');
assert.deepEqual(f.laps, [490], 'its lap');
assert.match(f.ref, /^fit\|3900123\|/, 'told apart by the watch and the start');
const fSum = activityFromTrack(trackOfFound(f, 'workout-imp-fit1'), { sport: 'run', sensors: ['file'] }, athlete, 'km')!;
assert.ok(fSum.timerS >= 1120 && fSum.timerS <= 1135 && fSum.avgPw === 240 && !fSum.pwEstimated, `the timer leaves the pause out (${fSum.timerS} s), and power is the watch’s`);

// ---- Strava's export ----
const csv = `Activity ID,Activity Date,Activity Name,Activity Type,Activity Description,Elapsed Time,Distance,Max Heart Rate,Activity Gear,Filename,Elapsed Time,Moving Time,Distance\n987,"Nov 30, 2026, 7:00:00 AM",Morning Run,Run,Lovely,700,4.95,160,Pegasus 41,activities/987.gpx.gz,700,600,4950.5\n988,"Dec 1, 2026, 6:15:00 PM",Treadmill,Run,,1800,5.0,,,,"1800","1750","5000"\n989,"Dec 2, 2026, 9:00:00 AM",Pool,Swim,,1500,1.5,,,,1500,1400,1500`;
const rows = stravaRows(parseCsv(csv));
assert.equal(rows.length, 3);
assert.equal(rows[0].distanceM, 4950.5, 'the exact distance column (metres)');
assert.equal(rows[0].movingS, 600);
assert.equal(rows[0].gear, 'Pegasus 41');
assert.equal(stravaDate(rows[0].date), '2026-11-30T07:00:00.000Z');
assert.equal(stravaDate(rows[1].date), '2026-12-01T18:15:00.000Z', 'afternoon hours');
const withFile = withStrava(g, rows[0])!;
assert.ok(withFile.title === 'Morning Run' && withFile.notes === 'Lovely' && withFile.gear === 'Pegasus 41' && withFile.source === 'strava' && withFile.ref === 'strava|987', 'Strava’s list names it, and its gear');
const typedIn = withStrava(null, rows[1])!;
assert.ok(typedIn.points.length === 0 && typedIn.totals?.distanceM === 5000 && typedIn.totals?.movingS === 1750, 'one with no file comes in with its numbers');
const typedSum = activityFromTrack(null, { sport: 'run', distanceM: 5000, movingS: 1750, elapsedS: 1800, timerS: 1750, splits: [], splitUnit: 'km' }, athlete, 'km');
assert.ok(typedSum && typedSum.distanceM === 5000, 'and is worked out from them');
const swim = withStrava(null, rows[2])!;
assert.equal(swim.sport, 'swim', 'a swim comes in as a swim, not as a run');

// ---- What's new ----
const id1 = importedActivityId(withFile);
assert.equal(id1, importedActivityId({ ...withFile }), 'the same activity, the same id');
assert.notEqual(id1, importedActivityId(typedIn));
assert.match(id1, /^workout-imp-[a-z0-9]+$/);
const existing = [{ id: 'workout-phone-x', startedAt: '2026-11-30T07:01:30.000Z', title: 'Run on the phone', day: '2026-11-30', activity: {} }];
const plan = importPlan([withFile, typedIn, swim, { ...typedIn }], existing);
const byRef = (ref: string) => plan.filter((p) => p.found.ref === ref);
assert.equal(byRef('strava|987')[0].status, 'same', 'one LiferOS has already (started within 3 minutes) is left out');
assert.match(byRef('strava|987')[0].why!, /Run on the phone/);
assert.deepEqual(byRef('strava|988').map((p) => p.status).sort(), ['new', 'same'], 'picked twice, it comes in once');
assert.equal(byRef('strava|989')[0].status, 'new', 'a swim comes in too (on the clock, Stage 5)');

// ---- Imported history earns XP only from the week before it came in ----
const old = cleanWorkout({ id: 'workout-imp-old1', day: '2026-10-01', title: 'Old run', startedAt: '2026-10-01T07:00:00.000Z', endedAt: '2026-10-01T07:30:00.000Z', exercises: [{ exercise: 'activity:run', name: 'Run', category: 'cardio', sets: [{ kind: 'work', seconds: 1800, metres: 5000 }] }], activity: { sport: 'run', distanceM: 5000, movingS: 1800, elapsedS: 1800, timerS: 1800, splits: [], splitUnit: 'km' }, imported: { from: 'strava', at: '2026-12-05T10:00:00.000Z' } })!;
assert.ok(old.imported?.from === 'strava', 'where it came from is kept');
assert.equal(earnsXp(old), false, 'history from months ago counts for records and totals, not XP');
assert.equal(earnsXp({ ...old, day: '2026-12-02' }), true, 'last week’s does');

// ---- GPX out and back ----
const out = trackAsGpx(gTrack, 'Out & back <test>', 'run')!;
assert.match(out, /<type>running<\/type>/);
assert.match(out, /Out &amp; back &lt;test&gt;/, 'its name, written safely');
const back = parseGpx(out, 'out.gpx')[0];
const before = decodeTrack(gTrack)!;
assert.equal(back.points.length, before.length, 'every point comes back');
assert.ok(Math.abs(back.points[123].lat! - before[123].lat!) < 1e-6 && back.points[123].hr === before[123].hr, 'with its place and heart rate');

// ---- The ground's height ----
const flatLine: TrackPoint[] = Array.from({ length: 2001 }, (_, i) => ({ t: i, lat: 55.69 + i * 0.000027, lng: 12.55, alt: 20 + 6 * Math.sin(i / 3) }));
const samples = elevationSamples(flatLine);
assert.ok(samples[0] === 0 && samples[samples.length - 1] === 2000, 'it asks for the first and the last');
assert.ok(samples.length >= 195 && samples.length <= 215, `and about one every 30 m (${samples.length} for 6 km)`);
const ground = withGround(flatLine, samples, samples.map((_, k) => 20 + k * 0.1))!;
assert.ok(Math.abs(ground[0].alt! - 20) < 0.01 && Math.abs(ground[2000].alt! - (20 + (samples.length - 1) * 0.1)) < 0.01, 'the ground in place of the GPS');
const noisy = activityFromTrack(encodeTrack({ id: 'workout-imp-g', start: '2026-12-01T07:00:00.000Z', from: { alt: 'gps' } }, flatLine), { sport: 'run' }, athlete, 'km')!;
const steady = reworked({ ...noisy, weather: { tempC: 8 } }, encodeTrack({ id: 'workout-imp-g', start: '2026-12-01T07:00:00.000Z', from: { alt: 'ground' } }, ground), athlete)!;
assert.ok((steady.ascentM ?? 0) < 25 && (steady.ascentM ?? 0) > 15, `the climbing is the ground’s (${steady.ascentM} m, the GPS said ${noisy.ascentM ?? 0} m)`);
assert.equal(steady.weather?.tempC, 8, 'worked out again, what was looked up stays');

// ---- The weather ----
const answer = { hourly: { time: ['2026-12-01T06:00', '2026-12-01T07:00', '2026-12-01T08:00'], temperature_2m: [3.1, 4.2, 5], apparent_temperature: [0, 1.1, 2], relative_humidity_2m: [90, 88, 80], precipitation: [0, 0.4, 0], wind_speed_10m: [10, 14.4, 12], wind_direction_10m: [260, 270, 280], weather_code: [3, 61, 2] } };
const w = weatherAt(answer, '2026-12-01T07:20:00.000Z')!;
assert.deepEqual(w, { tempC: 4.2, feelsC: 1.1, humidity: 88, windKmh: 14.4, windFrom: 270, precipMm: 0.4, code: 61 }, 'the hour it started in');
assert.equal(weatherLine(w), '4 °C, feels like 1 °C · Rain · wind 14 km/h from the west · 0.4 mm of rain · humidity 88%');
assert.equal(weatherAt(answer, '2026-12-03T07:00:00.000Z'), null, 'another day isn’t guessed');
assert.equal(cleanActivity({ ...steady, weather: { tempC: 999 } })?.weather, undefined, 'a weather that can’t be is dropped');

// ---- The surface ----
assert.deepEqual(wayOf({ highway: 'residential' }), { way: 'road', surface: 'paved' }, 'a road with no surface tag is paved');
assert.deepEqual(wayOf({ highway: 'path', surface: 'gravel' }), { way: 'path', surface: 'unpaved' });
assert.deepEqual(wayOf({ highway: 'track' }), { way: 'track', surface: 'unpaved' });
const route: [number, number][] = Array.from({ length: 101 }, (_, i) => [55.69 + i * 0.0001, 12.55]);
const ways = [
  { tags: { highway: 'residential', surface: 'asphalt' }, geometry: [{ lat: 55.69, lon: 12.55005 }, { lat: 55.696, lon: 12.55005 }] },
  { tags: { highway: 'path', surface: 'fine_gravel' }, geometry: [{ lat: 55.696, lon: 12.54995 }, { lat: 55.7, lon: 12.54995 }] },
  { tags: { highway: 'primary' }, geometry: [{ lat: 55.69, lon: 12.56 }, { lat: 55.7, lon: 12.56 }] },
];
const s = surfaceOf(route, ways, '2026-12-05T10:00:00.000Z')!;
assert.deepEqual(s.surfaces, { paved: 60, unpaved: 40, unknown: 0 }, 'how it was underfoot, by the nearest way');
assert.equal(s.ways.road, 60);
assert.equal(s.ways.path, 40, 'a road 600 m away isn’t counted');
assert.deepEqual(surfaceLines(s), { surface: 'Paved 60% · unpaved 40%', ways: 'Roads 60% · paths and trails 40%' });
const query = surfaceQuery(surfaceLine(route));
const checked = sanitizeOverpassBody(`data=${encodeURIComponent(query)}`);
assert.ok(checked.ok, `Odin’s Overpass proxy takes the surface query (${checked.ok ? '' : checked.error})`);

console.log(`files: GPX ${g.points.length} points, FIT ${f.points.length}, Strava ${rows.length} rows; ground ${steady.ascentM} m up`);
