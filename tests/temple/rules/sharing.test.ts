import assert from 'node:assert/strict';
import { decodePolyline, encodePolyline, metresBetween, type TrackPoint } from 'LIB/training/track';
import { CELL_M, ZONE_SHIFT, cellMiddle, cellOf, cleanSharing, hidden, homeGuess, makeZone, marksMeet, marksOf, sharedLines } from 'LIB/training/sharing';
import { cleanItem } from 'TEMPLE/record';

// Sharing runs with the others: privacy zones, the coarse marks crossed paths compares,
// and routes with the zones taken out for the shared heatmap.

let seed = 7;
const random = () => ((seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31);
const HOME: [number, number] = [55.6761, 12.5683];

// ---- Zones: the hidden circle's middle is moved, but the place stays well inside ----
for (let k = 0; k < 200; k++) {
  const z = makeZone(`zone-${k}`, 'Home', HOME[0], HOME[1], 400, random);
  const shift = metresBetween(HOME[0], HOME[1], z.hideLat, z.hideLng);
  assert.ok(shift <= 400 * ZONE_SHIFT + 0.5, `a zone’s middle moves at most 40% of its radius (${shift.toFixed(0)} m)`);
  assert.ok(hidden(HOME[0], HOME[1], [z]), 'the place itself is always hidden');
}
const zone = makeZone('zone-home', 'Home', HOME[0], HOME[1], 400, random);
assert.ok(metresBetween(HOME[0], HOME[1], zone.hideLat, zone.hideLng) > 1, 'its middle isn’t the place (so routes that stop at its edge don’t point at it)');
assert.ok(!hidden(HOME[0] + 0.01, HOME[1], [zone]), 'a kilometre away isn’t hidden');
const cleaned = cleanSharing({ zones: [zone, { ...zone, id: 'zone-bad', hideLat: zone.lat + 0.02 }, { id: 'zone-x' }] })!;
assert.deepEqual(cleaned.zones.map((z) => z.id), ['zone-home'], 'zones that don’t hold their place, or aren’t whole, are dropped');
const training = cleanItem({ kind: 'training', id: 'training-me', title: 'Training', schedule: 'weekly', unit: 'kg', restSeconds: 90, sharing: { zones: [zone] }, createdAt: '2026-12-01T00:00:00.000Z' }) as { sharing?: { zones: unknown[] } } | null;
assert.equal(training?.sharing?.zones.length, 1, 'zones are kept with the training settings (private)');

// ---- Where home is ----
const near = (dLat: number, dLng: number): [number, number] => [HOME[0] + dLat, HOME[1] + dLng];
const guess = homeGuess([near(0, 0), near(0.0003, 0.0002), near(-0.0004, 0.0001), near(0.05, 0.05), near(0.0501, 0.0499), near(0.0001, -0.0003)])!;
assert.ok(guess && guess.count === 4 && metresBetween(guess.lat, guess.lng, HOME[0], HOME[1]) < 50, 'where most activities start and end');
assert.equal(homeGuess([near(0, 0), near(0.05, 0.05)]), null, 'not from two');

// ---- Marks ----
const c = cellOf(55.6761, 12.5683);
const [mLat, mLng] = cellMiddle(c.band, c.ix, c.iy);
assert.deepEqual(cellOf(mLat, mLng), c, 'a square’s middle is in it');
assert.ok(metresBetween(55.6761, 12.5683, mLat, mLng) < CELL_M, 'and near the place');
const t0 = '2026-12-03T07:00:00.000Z';
// A run from home going north 2 km in 10 minutes.
const run: TrackPoint[] = Array.from({ length: 601 }, (_, t) => ({ t, lat: HOME[0] + (t * 3.4) / 111_195, lng: HOME[1] }));
const marks = marksOf(run, t0, [zone]);
assert.ok(marks.length > 10 && marks.length < 60, `a mark for each square and minute (${marks.length})`);
const firstShared = marks[0];
const firstPoint = run.find((p) => !hidden(p.lat!, p.lng!, [zone]))!;
assert.ok(metresBetween(HOME[0], HOME[1], firstPoint.lat!, firstPoint.lng!) > 200, 'nothing inside the zone is marked');
assert.equal(firstShared[0], Math.floor((Date.parse(t0) / 1000 + firstPoint.t) / 60), 'a mark’s minute');
// Someone crossing east-west a kilometre north, a minute after the run passed there.
const at1km = run.find((p) => metresBetween(HOME[0], HOME[1], p.lat!, p.lng!) >= 1000)!;
const other: TrackPoint[] = Array.from({ length: 121 }, (_, t) => ({ t, lat: at1km.lat!, lng: HOME[1] - 0.003 + t * 0.00005 }));
const otherStart = new Date(Date.parse(t0) + (at1km.t - 60 + 30) * 1000).toISOString();
const theirs = marksOf(other, otherStart, []);
assert.ok(marks.some((m) => theirs.some((o) => marksMeet(m, o))), 'passing the same place within a minute meets');
const later = marksOf(other, new Date(Date.parse(otherStart) + 10 * 60_000).toISOString(), []);
assert.ok(!marks.some((m) => later.some((o) => marksMeet(m, o))), 'ten minutes later doesn’t');
const elsewhere = marksOf(other.map((p) => ({ ...p, lat: p.lat! + 0.01 })), otherStart, []);
assert.ok(!marks.some((m) => elsewhere.some((o) => marksMeet(m, o))), 'a kilometre away doesn’t');

// ---- The shared heatmap: the zones taken out ----
const line = encodePolyline(run.filter((_, i) => i % 10 === 0).map((p) => [p.lat!, p.lng!] as [number, number]));
const parts = sharedLines(line, [zone]);
assert.equal(parts.length, 1, 'one stretch outside the zone');
const shared = decodePolyline(parts[0]);
assert.ok(shared.every(([la, lo]) => !hidden(la, lo, [zone])), 'nothing inside the zone is shared');
assert.ok(metresBetween(HOME[0], HOME[1], shared[0][0], shared[0][1]) > 200, 'the shared line starts beyond the zone');
// A route out and back through a second zone in the middle: two stretches; a sliver shorter than 150 m is left out.
const middle = run[300];
const work = makeZone('zone-work', 'Work', middle.lat!, middle.lng!, 200, random);
assert.equal(sharedLines(line, [zone, work]).length, 2, 'a zone in the middle splits it');
assert.deepEqual(sharedLines(line, [makeZone('zone-big', 'All', HOME[0] + 0.009, HOME[1], 1600, random)]), [], 'all of it hidden: nothing is shared');

// A straight line of two points, from home out: shared from the zone's edge (not lost for having one point outside).
const straight = encodePolyline([HOME, [HOME[0] + 2000 / 111_195, HOME[1]]]);
const out = sharedLines(straight, [zone]);
assert.equal(out.length, 1, 'a straight line out of a zone is shared from its edge');
const outPts = decodePolyline(out[0]);
const fromEdge = metresBetween(zone.hideLat, zone.hideLng, outPts[0][0], outPts[0][1]);
assert.ok(fromEdge > 400 && fromEdge <= 404, `it starts just beyond the zone’s edge (${fromEdge.toFixed(1)} m from its middle)`);
// A straight line passing through a zone between its two points: cut on both sides, nothing drawn across it.
const across = encodePolyline([[HOME[0] - 1500 / 111_195, HOME[1]], [HOME[0] + 1500 / 111_195, HOME[1]]]);
const split = sharedLines(across, [zone]);
assert.equal(split.length, 2, 'a straight line through a zone is cut in two');
assert.ok(split.flatMap((s) => decodePolyline(s)).every(([la, lo]) => metresBetween(zone.hideLat, zone.hideLng, la, lo) >= zone.radiusM - 1.5), 'and nothing of it is inside');

console.log(`sharing: ${marks.length} marks, ${parts.length} shared stretch`);
