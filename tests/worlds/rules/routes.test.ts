import assert from 'node:assert/strict';
import * as R from 'WORLDS/routes';
import { cleanMap, newMap, scaleFrom, type MapPin, type WorldMap } from 'WORLDS/maps';
import { cleanWorld, DEFAULT_SPEEDS } from 'WORLDS/model';
import { cleanJourney, journeyTimes, legWay, LANES, newJourney } from 'WORLDS/journeys';
import { CALENDAR_PRESETS } from 'WORLDS/calendar';
import { legendItems, laneMarkup } from 'WORLDS/mapOverlay';

const pins: MapPin[] = [
  { id: 'a', name: 'Aldwick', layerId: 'layer-1', x: 0, y: 0, size: 'm' },
  { id: 'b', name: 'Bramble', layerId: 'layer-1', x: 1000, y: 0, size: 'm' },
  { id: 'c', name: 'Corran', layerId: 'layer-1', x: 1000, y: 1000, size: 'm' },
  { id: 'd', name: 'Dunmere', layerId: 'layer-1', x: 2000, y: 2000, size: 'm' },
];
const base = (): WorldMap => ({ ...newMap({ id: 'map-r', worldId: 'w1', name: 'The Marches', picture: { fileId: 'file-1', width: 3000, height: 2000, type: 'image/webp' }, by: 'me', at: new Date().toISOString() }), pins, scale: scaleFrom(1000, 100, 'km') });

// ---- Kinds ----
assert.ok(R.ROUTE_KINDS.length >= 25, 'kinds for every genre');
assert.equal(new Set(R.ROUTE_KINDS.map((k) => k.id)).size, R.ROUTE_KINDS.length, 'each kind once');
for (const id of ['hyperlane', 'jump', 'trade', 'wormhole', 'border']) assert.ok(R.ROUTE_KINDS.some((k) => k.id === id), `Stage 13's ${id} is still a kind`);
assert.equal(R.setForGenre('contemporary'), 'modern');
assert.equal(R.setForGenre('science-fiction'), 'space');
assert.equal(R.setForGenre('fantasy'), 'old');
assert.equal(R.setForGenre('historical'), 'old');
const modern = R.routeKindsFor('contemporary');
assert.equal(modern[0]!.set, 'modern', 'a contemporary world’s kinds come first');
assert.ok(modern[0]!.kinds.some((k) => k.id === 'railway') && modern[0]!.kinds.some((k) => k.id === 'road'), 'with railways and roads');
assert.equal(new Set(modern.flatMap((g) => g.kinds.map((k) => k.id))).size, R.ROUTE_KINDS.length, 'and every kind is usable, once');
const own = R.cleanRouteKinds([{ id: 'own-canal', name: 'Canal', color: '#3366FF', style: 'double', width: 9, kmPerDay: 40 }, { id: 'bad', name: 'X' }, { id: 'own-canal', name: 'Again' }, { id: 'own-post', name: '  ', style: 'neon' }]);
assert.deepEqual(own, [{ id: 'own-canal', name: 'Canal', sets: ['old'], color: '#3366ff', style: 'double', width: 3, kmPerDay: 40 }], 'own kinds are cleaned: their own ids, a name, a style that exists, a width within reach');
const withOwn = R.routeKindsFor('fantasy', own);
assert.equal(withOwn[0]!.set, 'own', 'the world’s own kinds come first');
assert.equal(R.routeKindOf('own-canal', own).name, 'Canal');
assert.equal(R.routeKindOf('own-gone', own).name, 'A route', 'a kind that’s gone draws as a plain route');
assert.equal(cleanWorld({ id: 'w1', name: 'W', genre: 'fantasy', ownerId: 'me', members: [], types: [], createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', routeKinds: own })!.routeKinds?.[0]?.id, 'own-canal', 'a world keeps its own kinds');

// ---- Cleaning ----
const ids = new Set(pins.map((p) => p.id));
const routes = R.cleanRoutes<R.MapRouteShape>(
  [
    { id: 'r1', from: 'a', to: 'c', kind: 'railway', via: [{ pin: 'b' }, { x: 1500.04, y: 500 }, { pin: 'gone' }, { x: 'x' }], name: 'The Iron Line' },
    { id: 'r2', from: 'a', to: 'b', kind: 'road' },
    { id: 'r3', from: 'b', to: 'a', kind: 'road' },
    { id: 'r4', from: 'a', to: 'b', kind: 'trade' },
    { id: 'r5', from: 'a', to: 'zz' },
    { id: 'r6', from: 'c', to: 'c' },
    { id: 'r7', from: 'c', to: 'd', kind: 'own-canal', smooth: false },
    { id: 'r8', from: 'c', to: 'd', kind: 'teleport' },
  ],
  ids,
);
assert.deepEqual(routes.map((r) => r.id), ['r1', 'r2', 'r4', 'r7', 'r8'], 'routes between pins that are there; the same straight pair of a kind once');
assert.deepEqual(routes[0]!.via, [{ pin: 'b' }, { x: 1500, y: 500 }], 'stops that are there and bends with a place');
assert.equal(routes[0]!.name, 'The Iron Line');
assert.equal(routes.find((r) => r.id === 'r8')!.kind, 'road', 'an unknown kind is a road');
assert.equal(routes.find((r) => r.id === 'r7')!.kind, 'own-canal', 'an own kind is kept');
const kept = cleanMap({ ...base(), lanes: routes })!;
assert.equal(kept.lanes?.length, 5, 'a map keeps its routes');
assert.equal(cleanMap({ ...base(), pins: pins.filter((p) => p.id !== 'b'), lanes: routes })!.lanes!.find((r) => r.id === 'r1')!.via!.length, 1, 'a stop whose pin is gone is let go');

// ---- Geometry ----
const pinMap = R.pinsById(pins);
const r1 = routes[0]!;
assert.deepEqual(R.routeStops(r1, pinMap).map((s) => s.pin ?? 'bend'), ['a', 'b', 'bend', 'c'], 'a route’s points in order');
const straight = R.routeLine({ ...r1, smooth: false }, pinMap);
assert.equal(straight.length, 4);
const curve = R.routeLine(r1, pinMap);
assert.ok(curve.length > 10, 'a railway is drawn as a smooth curve');
assert.ok(curve.some((p) => p.x === 1000 && p.y === 0), 'that passes its stops');
assert.ok(Math.abs(R.lineLength(straight) - (1000 + Math.hypot(500, 500) * 2)) < 0.01);
const part = R.routeBetween({ ...r1, smooth: false }, 'c', 'b', pinMap)!;
assert.deepEqual(part[0], { x: 1000, y: 1000 }, 'the part between two stops, either way round');
assert.deepEqual(part[part.length - 1], { x: 1000, y: 0 });
assert.equal(R.routeBetween(r1, 'a', 'd', pinMap), null, 'none to a pin it doesn’t stop at');
const map: WorldMap = { ...base(), lanes: [{ id: 'x1', from: 'a', to: 'b', kind: 'road' }, { id: 'x2', from: 'b', to: 'c', kind: 'railway', smooth: false }, { id: 'x3', from: 'a', to: 'c', kind: 'track', via: [{ x: 3000, y: 0 }], smooth: false }] };
const way = R.wayAlongRoutes(map, 'a', 'c')!;
assert.deepEqual(way.map((s) => s.routeId), ['x1', 'x2'], 'the shortest way along the routes');
assert.equal(R.wayAlongRoutes(map, 'a', 'd'), null, 'none when they aren’t joined');

// ---- Drawing ----
for (const k of R.ROUTE_KINDS) assert.ok(R.strokesOf(k, 4).length >= 1 && R.strokesOf(k, 4).every((s) => s.width > 0), `${k.name} is drawn`);
assert.equal(R.strokesOf(R.routeKindOf('railway'), 4).length, 2, 'a railway is a line with ties');
const svg = laneMarkup(map, undefined, own);
assert.equal((svg.match(/<path /g) ?? []).length, 1 + 2 + 1, 'every route drawn, as its kind is');
const legend = legendItems(map, () => undefined).map((i) => i.label);
assert.ok(legend.includes('Road') && legend.includes('Railway') && legend.includes('Track'), 'the legend names the kinds used');

// ---- Journeys along routes ----
const world = { maps: [map], mapsById: new Map([[map.id, map]]), cardName: () => undefined, calendar: CALENDAR_PRESETS.simple, speeds: DEFAULT_SPEEDS, routeKinds: own };
const trip = cleanJourney({ ...newJourney({ id: 'journey-1', worldId: 'w1', name: 'By rail', by: 'me', at: new Date().toISOString() }), stops: [{ id: 's1', mapId: map.id, x: 1000, y: 0, pinId: 'b' }, { id: 's2', mapId: map.id, x: 1000, y: 1000, pinId: 'c' }], legs: [{ way: 'foot', lineId: 'route:x2' }] })!;
const lw = legWay(trip, 0, world);
assert.ok(Math.abs(lw.km! - 100) < 0.01, 'a leg along one route: its length');
const t = journeyTimes(trip, world);
assert.ok(Math.abs(t.legs[0]!.days! - 100 / 1500) < 1e-9, 'at the railway’s speed, not on foot');
assert.equal(t.legs[0]!.by, 'railway');
const walk = cleanJourney({ ...trip, legs: [{ way: 'foot', lineId: LANES }], stops: [{ ...trip.stops[0]!, pinId: 'a', x: 0 }, trip.stops[1]!] })!;
const tw = journeyTimes(walk, world);
assert.ok(Math.abs(tw.legs[0]!.km! - 200) < 0.01, 'the shortest way along the routes: road then railway');
assert.ok(Math.abs(tw.legs[0]!.days! - (100 / 30 + 100 / 1500)) < 1e-9, 'the road on foot, the railway at its own speed');

console.log('routes: ok');
