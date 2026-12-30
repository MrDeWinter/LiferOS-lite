import assert from 'node:assert/strict';
import * as C from 'WORLDS/city';
import * as G from 'WORLDS/cityGeom';
import { divideBlock, generateCity, isConvex, subdivide } from 'WORLDS/cityGen';
import { ASSETS_BY_ID } from 'WORLDS/mapAssets';
import { areaInWords, cleanMap, lengthInWords, newMap, shortLength } from 'WORLDS/maps';

// ---- Geometry ----
const sq: G.P2[] = [[0, 0], [100, 0], [100, 100], [0, 100]];
assert.equal(G.area(sq), 10000);
assert.deepEqual(G.centroid(sq), [50, 50]);
assert.equal(G.area(G.insetConvex(sq, 10)), 6400, 'a square shrunk by 10 on every side');
assert.equal(G.area(G.insetConvex([...sq].reverse(), 10)), 6400, 'whichever way its corners go');
const [a, b] = G.cutPolygon(sq, [50, 50], [0, 1], 10);
assert.equal(Math.round(G.area(a) + G.area(b)), 9000, 'a cut with a gap of 10');
assert.ok(G.pointInPolygon([10, 10], sq) && !G.pointInPolygon([110, 10], sq));
assert.equal(G.distToPolyline([50, 10], [[0, 0], [100, 0]]), 10);
assert.ok(G.segmentsCross([0, 0], [10, 10], [0, 10], [10, 0]));
const r1 = G.seeded(5);
const r2 = G.seeded(5);
assert.deepEqual([r1(), r1(), r1()], [r2(), r2(), r2()], 'the same seed, the same numbers');
const lots = subdivide([[0, 0], [200, 0], [200, 120], [0, 120]], 400, G.seeded(3));
assert.ok(lots.length > 20 && lots.every((l) => isConvex(l)), 'a block is cut into convex lots');
assert.ok(Math.abs(lots.reduce((s, l) => s + G.area(l), 0) - 24000) < 1, 'that cover it whole');
let n = 0;
const houses = divideBlock([[0, 0], [200, 0], [200, 120], [0, 120]], { lot: 20, keep: 1, seed: 4, blocked: (p) => p[0] > 180 }, () => `b${(n += 1)}`);
assert.ok(houses.length > 10, `buildings in a block (${houses.length})`);
assert.ok(houses.every((h) => h.points.every((p) => p[0] <= 180 && p[0] >= 0 && p[1] >= 0 && p[1] <= 120)), 'inside the block, and none where they can’t go');

// ---- Generating ----
const town = generateCity({ size: 'town', water: 'river', walls: true, temple: true }, 42);
assert.deepEqual(generateCity({ size: 'town', water: 'river', walls: true, temple: true }, 42), town, 'the same choices and seed, the same city');
assert.notDeepEqual(generateCity({ size: 'town', water: 'river', walls: true, temple: true }, 43).buildings.length, -1);
assert.notEqual(JSON.stringify(generateCity({ size: 'town', water: 'river' }, 43).streets), JSON.stringify(town.streets), 'another seed, another city');
assert.ok(town.buildings.length > 300 && town.buildings.length < 2000, `a town has several hundred buildings (${town.buildings.length})`);
assert.ok(town.districts.length >= 4, 'and districts');
assert.ok(town.districts.some((d) => d.kind === 'market') && town.districts.some((d) => d.kind === 'temple'), 'a market and a temple quarter');
assert.ok(town.walls.some((w) => w.gates.length >= 2), 'walls with gates');
assert.ok(town.streets.some((s) => s.kind === 'main' && s.name) && town.streets.some((s) => s.kind === 'side') && town.streets.some((s) => s.kind === 'road'), 'named main streets, side streets and country roads');
assert.ok(town.areas.some((x) => x.kind === 'square' && x.name === 'Market Square'), 'a market square');
assert.ok(town.areas.some((x) => x.kind === 'field'), 'fields outside');
assert.ok(town.landmarks.every((l) => ASSETS_BY_ID.has(l.asset)), 'landmarks are LiferOS’s assets');
const river = town.water.find((w) => w.kind === 'river')!;
assert.ok(river && town.buildings.every((bb) => bb.points.every((p) => G.distToPolyline(p, river.points) >= river.width! / 2)), 'no building stands in the river');
assert.ok(town.streets.filter((s) => s.kind === 'main').some((s) => s.points.some((p, i) => i > 0 && G.crossesPolyline(s.points[i - 1]!, p, river.points))), 'a main street bridges the river');
assert.equal(new Set(C.CITY_COLLECTIONS.flatMap((c) => (town[c] as { id: string }[]).map((x) => x.id))).size, C.CITY_COLLECTIONS.reduce((s, c) => s + town[c].length, 0), 'every part has its own id');

const port = generateCity({ size: 'city', water: 'coast', side: 'south', harbour: true, citadel: true }, 7);
const sea = port.water.find((w) => w.kind === 'sea')!;
assert.ok(sea && port.buildings.every((bb) => bb.points.every((p) => !G.pointInPolygon(p, sea.points))), 'no building stands in the sea');
assert.ok(port.districts.some((d) => d.kind === 'docks') && port.streets.some((s) => s.kind === 'pier'), 'a harbour has docks and piers');
assert.ok(port.districts.some((d) => d.kind === 'citadel') && port.walls.filter((w) => w.closed).length >= 1 && port.landmarks.some((l) => l.asset === 'castle'), 'a citadel has its own wall and a keep');
assert.ok(G.centroid(sea.points)[1] > port.height / 2, 'the sea is to the south');

const hamlet = generateCity({ size: 'hamlet', water: 'none', walls: false, citadel: true }, 3);
assert.ok(hamlet.buildings.length < 120 && hamlet.walls.length === 0 && hamlet.districts.length === 0, `a hamlet: a few houses, no walls, no districts (${hamlet.buildings.length})`);
assert.ok(!hamlet.districts.some((d) => d.kind === 'citadel'), 'no citadel in a hamlet');
for (const size of C.CITY_SIZES) {
  const p = generateCity({ size: size.id, water: 'both', harbour: true, citadel: true, shape: 'long' }, 11);
  assert.ok(p.buildings.length <= C.CITY_LIMITS.buildings && p.buildings.length > 5, `${size.name}: ${p.buildings.length} buildings`);
  assert.deepEqual(C.cleanCityPlan(JSON.parse(JSON.stringify(p))), p, `${size.name}: kept as it was`);
}
assert.ok(generateCity({ size: 'metropolis', water: 'none' }, 2).buildings.length > generateCity({ size: 'city', water: 'none' }, 2).buildings.length, 'bigger sizes, more buildings');

// ---- Keeping ----
assert.equal(C.cleanCityPlan(null), null);
assert.equal(C.cleanCityPlan({ width: 'x' }), null);
const messy = C.cleanCityPlan({
  width: 3600,
  height: 2700,
  metresPerPx: 0.4,
  style: 'neon',
  streets: [{ id: 's1', kind: 'motorway', points: [[0, 0], [10, 10]] }, { id: 's1', kind: 'side', points: [[0, 0], [1, 1]] }, { id: 's2', points: [[5, 5]] }],
  landmarks: [{ id: 'l1', asset: 'castle', x: 10, y: 10, size: 50 }, { id: 'l2', asset: 'spaceship-of-doom', x: 1, y: 1 }],
  walls: [{ id: 'm1', points: [[0, 0], [10, 0]], closed: true, gates: [[5, 0]] }],
  districts: [{ id: 'd1', kind: 'noble', points: [[0, 0], [10, 0], [10, 10]] }],
})!;
assert.equal(messy.style, 'ink', 'an unknown look is ink');
assert.equal(messy.streets.length, 1, 'ids once, a street needs two points');
assert.equal(messy.streets[0]!.kind, 'side', 'an unknown kind of street is a side street');
assert.equal(messy.landmarks.length, 1, 'only LiferOS’s assets');
assert.equal(messy.walls[0]!.closed, false, 'two points can’t go all the way round');
assert.equal(messy.districts[0]!.name, 'Noble quarter', 'a district without a name is called by its kind');

// ---- Editing helpers ----
const moved = C.movedPart(town.walls[0]!, 10, -5);
assert.deepEqual(moved.points[0], [G.r1(town.walls[0]!.points[0]![0] + 10), G.r1(town.walls[0]!.points[0]![1] - 5)]);
assert.equal(moved.gates.length, town.walls[0]!.gates.length, 'a wall moves with its gates');
const b0 = town.buildings[0]!;
assert.equal(C.withoutParts(town, [{ in: 'buildings', id: b0.id }]).buildings.length, town.buildings.length - 1);
assert.equal((C.partOf(C.withPart(town, { in: 'streets', id: town.streets[0]!.id }, ((s: C.CityStreet) => ({ ...s, name: 'Lamp Lane' })) as never), { in: 'streets', id: town.streets[0]!.id }) as C.CityStreet).name, 'Lamp Lane');
assert.equal(C.buildingIndex(town)(G.centroid(b0.points))?.id, b0.id, 'the building under the pointer is found');
const bb = G.bboxOf(b0.points);
assert.ok(C.partsInBox(town, bb.x0 - 1, bb.y0 - 1, bb.x1 + 1, bb.y1 + 1).some((r) => r.id === b0.id), 'a box chooses what’s in it');
assert.equal(C.districtAt(town, G.centroid(town.districts[0]!.points))?.id !== undefined, true);
assert.ok(C.isEmptyPlan(C.emptyPlan('village')) && !C.isEmptyPlan(town));

// ---- On the map ----
const m = cleanMap({ ...newMap({ id: 'map-1', worldId: 'w1', name: 'Saltmarch', picture: { fileId: 'file-1', width: 3600, height: 2700, type: 'image/webp' }, by: 'me', at: new Date().toISOString() }), city: { planFile: 'file-2', size: 'town', style: 'colour', buildings: 800, districts: 6 } })!;
assert.deepEqual(m.city, { planFile: 'file-2', size: 'town', style: 'colour', buildings: 800, districts: 6 }, 'a map keeps where its city’s plan is');
assert.equal(cleanMap({ ...m, city: { planFile: '../x' } })!.city, undefined);
assert.equal(lengthInWords(1000, { kmPerPx: 0.0004, unit: 'km' }), '400 m', 'a city’s lengths are in metres');
assert.equal(shortLength(2.5, 'km'), '2.5 km');
assert.equal(shortLength(0.2, 'mi'), '220 yd');
assert.equal(areaInWords(250 * 250, { kmPerPx: 0.0004, unit: 'km' }), '1 hectare', 'a city’s areas in hectares');
assert.equal(areaInWords(50 * 50, { kmPerPx: 0.0004, unit: 'km' }), '400 m²', 'or square metres');

console.log('city: ok');
