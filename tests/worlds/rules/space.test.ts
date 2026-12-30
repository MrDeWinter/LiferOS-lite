import assert from 'node:assert/strict';
import * as S from 'WORLDS/space';
import { seeded } from 'WORLDS/cityGeom';
import { cleanMap, lengthInWords, newMap, scaleFrom, type MapPin, type WorldMap } from 'WORLDS/maps';
import { cleanSpeeds, SPACE_SPEEDS } from 'WORLDS/model';
import { cleanJourney, journeyTimes, legWay, LANES, newJourney } from 'WORLDS/journeys';
import { CALENDAR_PRESETS } from 'WORLDS/calendar';

const W = 3600;
const H = 2700;
const base = (): WorldMap => newMap({ id: 'map-g', worldId: 'w1', name: 'The Reach', picture: { fileId: 'file-1', width: W, height: H, type: 'image/webp' }, by: 'me', at: new Date().toISOString() });

// ---- Cleaning ----
assert.equal(S.cleanSky(null), undefined);
assert.equal(S.cleanSky({ kind: 'nebula' }), undefined, 'a sky is a galaxy or a system');
const g = S.newSky('galaxy', 9);
assert.deepEqual(S.cleanSky(JSON.parse(JSON.stringify(g))), g, 'a galaxy’s sky is kept as it was');
assert.equal(g.span?.unit, 'ly');
const messy = S.cleanSky({ kind: 'galaxy', galaxy: { shape: 'blob', arms: 40, glow: 9 }, nebulae: [{ id: 'n1', color: 'pink', puffs: [[1, 2, 3], ['x'], [5, 5, 50]] }, { id: 'n1', puffs: [[0, 0, 9]] }] })!;
assert.equal(messy.galaxy!.shape, 'spiral', 'an unknown shape is a spiral');
assert.equal(messy.galaxy!.arms, 8);
assert.equal(messy.galaxy!.glow, 1.5);
assert.equal(messy.nebulae.length, 1, 'a nebula once');
assert.equal(messy.nebulae[0]!.puffs.length, 2, 'only puffs with a place and a size');
assert.equal(messy.nebulae[0]!.color, '#8a5cff');
const sys = S.cleanSky({ kind: 'system', system: { spacing: 'scale', bodies: [{ id: 's', kind: 'star', star: 'red' }, { id: 'p', kind: 'planet', look: 'ocean-planet', au: 1 }, { id: 'm', kind: 'moon', around: 'gone', au: 200 }, { id: 'a', kind: 'moon', around: 'b' }, { id: 'b', kind: 'moon', around: 'a' }, { id: 'p', kind: 'planet' }] } })!;
assert.equal(sys.system!.spacing, 'scale');
assert.equal(sys.system!.bodies.length, 5, 'a body once');
assert.equal(sys.system!.bodies.find((b) => b.id === 'm')!.around, undefined, 'going round a body that isn’t there is dropped');
assert.ok(!sys.system!.bodies.find((b) => b.id === 'a')!.around || !sys.system!.bodies.find((b) => b.id === 'b')!.around, 'two bodies don’t go round each other');
assert.equal(sys.system!.bodies[0]!.name, 'Star', 'a body without a name is called by its kind');
const pinIds = new Set(['a', 'b', 'c']);
assert.equal(S.cleanLanes([{ id: 'l1', from: 'a', to: 'b' }, { id: 'l2', from: 'b', to: 'a' }, { id: 'l3', from: 'a', to: 'z' }, { id: 'l4', from: 'c', to: 'c' }, { id: 'l5', from: 'b', to: 'c', kind: 'nope' }], pinIds).map((l) => `${l.id}:${l.kind}`).join(), 'l1:road,l5:road', 'a lane once between two pins that are there (an unknown kind is a road)');

// ---- Galaxies and systems ----
const rnd = seeded(4);
let onArm = 0;
let inside = 0;
for (let i = 0; i < 2000; i += 1) {
  const p = S.sampleGalaxy(g.galaxy!, W, H, g.seed, rnd);
  if (p.arm) onArm += 1;
  if (p.x > 0 && p.x < W && p.y > 0 && p.y < H) inside += 1;
}
assert.ok(onArm > 800 && inside > 1900, `a spiral’s stars are mostly on its arms and on the map (${onArm}, ${inside})`);
for (const shape of S.GALAXY_SHAPES) {
  const gg = S.cleanGalaxy({ shape: shape.id });
  const pts = Array.from({ length: 300 }, () => S.sampleGalaxy(gg, W, H, 3, rnd));
  assert.ok(pts.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)), `${shape.name}: its stars have places`);
}
const systems = S.scatterSystems(g, W, H, 40, 5, 'layer-1');
assert.equal(systems.length, 40, 'forty systems scattered');
assert.equal(new Set(systems.map((p) => p.name)).size, 40, 'each with its own name');
assert.ok(systems.every((p) => p.star && S.STAR_KINDS.some((k) => k.id === p.star)), 'and a star');
assert.deepEqual(S.scatterSystems(g, W, H, 10, 5, 'layer-1').map((p) => [p.x, p.y, p.name]), S.scatterSystems(g, W, H, 10, 5, 'layer-1').map((p) => [p.x, p.y, p.name]), 'the same seed, the same systems');
const lanes = S.joinSystems(systems, [], 0.4, 2);
assert.ok(lanes.length >= 39, 'every system is joined');
const reach = new Set([systems[0]!.id]);
for (let changed = true; changed; ) {
  changed = false;
  for (const l of lanes) for (const [a, b] of [[l.from, l.to], [l.to, l.from]] as const) if (reach.has(a) && !reach.has(b)) {
    reach.add(b);
    changed = true;
  }
}
assert.equal(reach.size, 40, 'one network reaches them all');
const pins: MapPin[] = [
  { id: 'a', name: 'Star A', layerId: 'l', x: 0, y: 0, size: 's', star: 'red' },
  { id: 'b', name: 'Star B', layerId: 'l', x: 100, y: 0, size: 's', star: 'red' },
  { id: 'c', name: 'Star C', layerId: 'l', x: 100, y: 100, size: 's', star: 'red' },
  { id: 'd', name: 'Star D', layerId: 'l', x: 900, y: 900, size: 's', star: 'red' },
];
const chain = { pins, lanes: [{ id: 'x', from: 'a', to: 'b', kind: 'hyperlane' as const }, { id: 'y', from: 'b', to: 'c', kind: 'hyperlane' as const }] };
assert.deepEqual(S.laneRoute(chain, 'a', 'c'), [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }], 'the way along the lanes');
assert.equal(S.laneRoute(chain, 'a', 'd'), null, 'none when they aren’t joined');

const one = S.generateSystem({ star: 'yellow', seed: 7, planets: 8 });
assert.deepEqual(S.generateSystem({ star: 'yellow', seed: 7, planets: 8 }), one, 'the same star and seed, the same system');
const worlds = one.bodies.filter((b) => b.kind === 'planet');
assert.equal(worlds.length, 8);
assert.ok(['lava-planet', 'rocky-planet', 'desert-planet'].includes(worlds[0]!.look!), 'the innermost world is hot and rocky');
assert.ok(['gas-giant', 'ringed-planet', 'ice-planet'].includes(worlds[7]!.look!), 'the outermost is a giant or ice');
assert.ok(one.bodies.some((b) => b.kind === 'moon' && b.around), 'giants have moons');
assert.equal(one.bodies.filter((b) => b.kind === 'star').length, 1);
const { placed, pxPerAu } = S.layoutSystem(one, W, H);
const star = one.bodies.find((b) => b.kind === 'star')!;
assert.deepEqual([placed.get(star.id)!.x, placed.get(star.id)!.y], [W / 2, H / 2], 'the star in the middle');
assert.equal(pxPerAu, null, 'neatly spaced has no scale');
const radii = worlds.map((b) => placed.get(b.id)!.r);
assert.ok(radii.every((r, i) => i === 0 || r > radii[i - 1]!), 'worlds out in order');
const scaled = S.layoutSystem({ ...one, spacing: 'scale' }, W, H);
assert.ok(scaled.pxPerAu! > 0 && Math.abs(scaled.placed.get(worlds[7]!.id)!.r - worlds[7]!.au * scaled.pxPerAu!) < 1, 'to scale, an orbit is its AU (the inner ones kept clear of the star)');
const moon = one.bodies.find((b) => b.kind === 'moon')!;
const parent = placed.get(moon.around!)!;
assert.ok(Math.hypot(placed.get(moon.id)!.x - parent.x, placed.get(moon.id)!.y - parent.y) < 300, 'a moon close round its world');

// ---- Bodies as pins ----
const sysMap: WorldMap = { ...base(), id: 'map-s', pins: [{ id: 'keep', layerId: 'layer-1', x: 1, y: 1, name: 'A marker', size: 'm' }] };
let synced = S.syncBodyPins(sysMap, one);
assert.equal(synced.length, one.bodies.length + 1, 'a pin per body, others kept');
const pp = synced.find((p) => p.body === worlds[2]!.id)!;
assert.equal(pp.asset, worlds[2]!.look, 'a world’s pin looks like it');
assert.equal(synced.find((p) => p.body === star.id)!.star, 'yellow', 'a star’s pin is its star');
synced = synced.map((p) => (p.id === pp.id ? { ...p, cardId: 'card-1', mapId: 'map-planet' } : p));
const fewer = { ...one, bodies: one.bodies.filter((b) => b.id !== worlds[0]!.id).map((b) => (b.id === worlds[2]!.id ? { ...b, angle: (b.angle + 90) % 360 } : b)) };
const again = S.syncBodyPins({ ...sysMap, pins: synced }, fewer);
const moved = again.find((p) => p.body === worlds[2]!.id)!;
assert.equal(moved.cardId, 'card-1', 'a body’s pin keeps its card');
assert.equal(moved.mapId, 'map-planet', 'and the map it leads into');
assert.ok(moved.x !== pp.x || moved.y !== pp.y, 'and moves with its orbit');
assert.ok(!again.some((p) => p.body === worlds[0]!.id), 'a body taken away takes its pin');
assert.deepEqual(S.pinAssetOf({ star: 'blue' }), { id: 'sun', fill: '#9db4ff' });
assert.deepEqual(S.pinAssetOf({ asset: 'moon' }), { id: 'moon' });
assert.equal(S.pinAssetOf({}), null);
assert.equal(S.aroundForPlanet('lava-planet'), 'lava');
assert.equal(S.aroundForPlanet('earthlike'), 'sea');

// ---- On the map, units and speeds ----
const lyScale = scaleFrom(1000, 500, 'ly');
assert.equal(lengthInWords(2000, lyScale), '1,000 ly');
assert.equal(lengthInWords(10, scaleFrom(100, 5, 'au')), '0.5 AU');
const kept = cleanMap({ ...base(), pins: [...pins.map((p) => ({ ...p, layerId: 'layer-1' })), { id: 'e', layerId: 'layer-1', x: 5, y: 5, name: 'Moon', size: 's', body: 'm1', star: 'nope' }], lanes: [{ id: 'x', from: 'a', to: 'b', kind: 'trade' }, { id: 'z', from: 'a', to: 'gone' }], sky: g, scale: lyScale })!;
assert.equal(kept.pins.find((p) => p.id === 'a')!.star, 'red', 'a pin keeps its star');
assert.equal(kept.pins.find((p) => p.id === 'e')!.star, undefined, 'an unknown star is dropped');
assert.equal(kept.pins.find((p) => p.id === 'e')!.body, 'm1', 'and a body its place in the system');
assert.deepEqual(kept.lanes, [{ id: 'x', from: 'a', to: 'b', kind: 'trade' }], 'lanes between pins that are there');
assert.equal(kept.sky?.kind, 'galaxy');
assert.equal(kept.scale!.unit, 'ly');
assert.ok(Math.abs(kept.scale!.kmPerPx - lyScale.kmPerPx) < 1, 'a light-year scale is kept, however big');
const speeds = cleanSpeeds([...SPACE_SPEEDS, { id: 'foot', name: 'On foot', kmPerDay: 30 }]);
assert.equal(speeds.find((s) => s.id === 'jump')!.unit, 'ly', 'a jump drive in light-years a day');
assert.ok(speeds.find((s) => s.id === 'jump')!.kmPerDay > 9e12, 'faster than light is kept');

// ---- Journeys along the lanes ----
const galaxyMap: WorldMap = { ...base(), pins, lanes: chain.lanes, scale: scaleFrom(100, 1, 'ly'), sky: g };
const world = { maps: [galaxyMap], mapsById: new Map([[galaxyMap.id, galaxyMap]]), cardName: () => undefined, calendar: CALENDAR_PRESETS.simple, speeds: SPACE_SPEEDS };
const j = cleanJourney({ ...newJourney({ id: 'journey-1', worldId: 'w1', name: 'Run', by: 'me', at: new Date().toISOString() }), stops: [{ id: 's1', mapId: galaxyMap.id, x: 0, y: 0, pinId: 'a' }, { id: 's2', mapId: galaxyMap.id, x: 100, y: 100, pinId: 'c' }], legs: [{ way: 'jump', lineId: LANES }] })!;
const way = legWay(j, 0, world);
assert.equal(way.parts[0]!.points.length, 3, 'a leg can follow the lanes');
assert.ok(Math.abs(way.km! / 9_460_730_472_580.8 - 2) < 1e-6, 'two light-years along them');
assert.ok(Math.abs(journeyTimes(j, world).legs[0]!.days! - 2) < 1e-6, 'two days by jump drive');

console.log('space: ok');
