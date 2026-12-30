import assert from 'node:assert/strict';
import {
  addLayer,
  addRegion,
  areaInWords,
  cleanMap,
  clusterPins,
  contentBox,
  detachPoint,
  fitBox,
  insertOnEdge,
  lengthInWords,
  mapsLeadingTo,
  moveBy,
  moveLayer,
  movePoint,
  newMap,
  placesOf,
  removeLayer,
  removePoint,
  rescaleTo,
  ringArea,
  ringCentre,
  ringOf,
  routeLength,
  scaleFrom,
  sharedCorners,
  snapTarget,
  toPicture,
  toScreen,
  travelInWords,
  zoomAround,
  type WorldMap,
} from 'WORLDS/maps';
import { cleanItem } from 'WORLDS/items';
import { cleanWorld, DEFAULT_SPEEDS } from 'WORLDS/model';

const at = '2026-11-24T10:00:00.000Z';
const blank = (): WorldMap => newMap({ id: 'm1', worldId: 'w1', name: 'The Known Coast', picture: { fileId: 'file-1', width: 1000, height: 800, type: 'image/webp' }, by: 'a', at });

// Two squares side by side: the second drawn from the first's two right-hand corners shares that border.
let map = blank();
({ map } = (() => {
  const r = addRegion(map, { layerId: 'layer-1', steps: [{ at: { x: 100, y: 100 } }, { at: { x: 300, y: 100 } }, { at: { x: 300, y: 300 } }, { at: { x: 100, y: 300 } }] });
  return { map: r.map, west: r.regionId };
})());
const west = map.regions[0]!;
const [nw, ne, se, sw] = west.points;
const east = addRegion(map, { layerId: 'layer-1', steps: [{ pointId: ne! }, { at: { x: 500, y: 100 } }, { at: { x: 500, y: 300 } }, { pointId: se! }] });
map = east.map;
assert.deepEqual([...sharedCorners(map, east.regionId)].sort(), [ne, se].sort(), 'the border’s two corners are shared');
assert.equal(map.points.length, 6, 'shared corners aren’t copied');

// Moving a shared corner moves both regions.
map = movePoint(map, ne!, { x: 320, y: 90 });
assert.deepEqual(ringOf(map, map.regions[0]!)[1], { id: ne, x: 320, y: 90 });
assert.deepEqual(ringOf(map, map.regions[1]!)[0], { id: ne, x: 320, y: 90 });

// A corner put on the shared edge goes into both.
const onEdge = insertOnEdge(map, ne!, se!, { x: 310, y: 200 });
map = onEdge.map;
assert.ok(map.regions[0]!.points.includes(onEdge.pointId) && map.regions[1]!.points.includes(onEdge.pointId));
assert.deepEqual(map.regions[0]!.points, [nw, ne, onEdge.pointId, se, sw], 'in the ring, between the edge’s two corners');

// Clicks land on corners first, then edges, on the same layer only.
assert.equal(snapTarget(map, 'layer-1', { x: 103, y: 98 }, 8)?.kind, 'point');
const edge = snapTarget(map, 'layer-1', { x: 200, y: 99 }, 8);
assert.equal(edge?.kind, 'edge');
assert.equal(snapTarget(map, 'other', { x: 103, y: 98 }, 8), null, 'other layers never join');
assert.equal(snapTarget(map, 'layer-1', { x: 700, y: 700 }, 8), null);

// A third region drawn from one shared corner to another follows the border between them.
// (Out from the west square's south-west corner and back in at its north-east one: closing follows its border
// the shorter way, through its north-west corner.)
const north = addRegion(map, { layerId: 'layer-1', steps: [{ pointId: sw! }, { at: { x: 20, y: 200 } }, { pointId: ne! }] });
const northRing = north.map.regions[2]!.points;
assert.ok(northRing.includes(nw!), 'it follows the border through the corner between');
assert.deepEqual(sharedCorners(north.map, north.regionId).size, 3);
assert.equal(new Set(northRing).size, northRing.length, 'no corner twice');

// Shift-drag: one region's own copy of a shared corner.
const loose = detachPoint(map, map.regions[1]!.id, se!, { x: 330, y: 330 });
assert.ok(!loose.map.regions[1]!.points.includes(se!) && loose.map.regions[0]!.points.includes(se!));
assert.equal(ringOf(loose.map, loose.map.regions[0]!).find((p) => p.id === se)?.x, 300, 'the other region keeps it where it was');

// Removing a corner: a region left with too few goes; unused corners go.
const triangle = addRegion(blank(), { layerId: 'layer-1', steps: [{ at: { x: 0, y: 0 } }, { at: { x: 10, y: 0 } }, { at: { x: 0, y: 10 } }] });
const gone = removePoint(triangle.map, triangle.map.regions[0]!.points[0]!);
assert.deepEqual(gone.removedRegions, [triangle.regionId]);
assert.equal(gone.map.points.length, 0);
assert.throws(() => addRegion(blank(), { layerId: 'layer-1', steps: [{ at: { x: 0, y: 0 } }, { at: { x: 1, y: 1 } }] }), /three corners/);

// Area, centre, length, scale, travel.
assert.equal(ringArea([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]), 100);
assert.deepEqual(ringCentre([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]), { x: 5, y: 5 });
assert.equal(routeLength([{ x: 0, y: 0 }, { x: 3, y: 4 }, { x: 3, y: 10 }]), 11);
const scale = scaleFrom(200, 50, 'km');
assert.equal(scale.kmPerPx, 0.25);
assert.equal(lengthInWords(400, scale), '100 km');
assert.equal(lengthInWords(400, undefined), '400 px on the picture');
assert.equal(areaInWords(100 * 100, scale), '625 km²');
assert.equal(scaleFrom(100, 10, 'mi').kmPerPx.toFixed(4), '0.1609');
assert.equal(travelInWords(90, 30), 'about 3 days');
assert.equal(travelInWords(10, 30), 'about 3 hours');
assert.equal(travelInWords(0.5, 30), 'under an hour');
assert.equal(travelInWords(900, 30), 'about 4 weeks');
assert.equal(DEFAULT_SPEEDS.length, 4);

// Pins close together on screen become one marker.
const clusters = clusterPins([{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 10, y: 5 }, { id: 'c', x: 200, y: 0 }], 28);
assert.deepEqual(clusters.map((c) => c.ids.sort().join('+')).sort(), ['a+b', 'c']);

// Views: fitting, zooming towards the pointer, screen and picture coordinates.
const fit = fitBox({ x: 0, y: 0, w: 1000, h: 800 }, 1040, 880, 20);
assert.equal(fit.scale, 1);
const zoomed = zoomAround(fit, 2, 520, 440, 0.5);
assert.deepEqual(toPicture(zoomed, { x: 520, y: 440 }), toPicture(fit, { x: 520, y: 440 }), 'the spot under the pointer stays put');
assert.equal(zoomAround(fit, 1000, 0, 0, 0.5).scale, 15, 'at most 15×');
assert.deepEqual(toScreen(fit, toPicture(fit, { x: 33, y: 44 })), { x: 33, y: 44 });

// A new picture of another size: everything stretched to fit.
let pinned: WorldMap = { ...map, pins: [{ id: 'p1', layerId: 'layer-1', x: 500, y: 400, name: 'Saltmarch', size: 'm' }], scale };
pinned = rescaleTo(pinned, { fileId: 'file-2', width: 2000, height: 1600, type: 'image/webp' });
assert.deepEqual([pinned.pins[0]!.x, pinned.pins[0]!.y], [1000, 800]);
assert.equal(pinned.scale!.kmPerPx, 0.125, 'the same ground in twice the pixels');
assert.equal(ringOf(pinned, pinned.regions[0]!)[0]!.x, 200);

// Moving a region moves its corners (and so its neighbours' shared ones).
const moved = moveBy(map, { regions: [map.regions[0]!.id] }, 10, 0);
assert.equal(ringOf(moved, moved.regions[1]!)[0]!.x, 330, 'a shared corner moved with it');

// Layers: added, moved, deleted (what was on it goes to the one below).
let layered = addLayer(map, 'Roads', 'roads');
layered = { ...layered, regions: layered.regions.map((g, i) => (i === 0 ? { ...g, layerId: 'roads' } : g)) };
assert.deepEqual(moveLayer(layered, 'roads', -1).layers.map((l) => l.id), ['roads', 'layer-1']);
const merged = removeLayer(layered, 'roads');
assert.ok(merged.regions.every((g) => g.layerId === 'layer-1'));
assert.throws(() => removeLayer(blank(), 'layer-1'), /at least one layer/);

// Cleaning: unknown layers go to the first, broken rings and empty pins go, unused corners go.
const cleaned = cleanMap({
  ...blank(),
  pins: [{ id: 'p', layerId: 'nope', x: 1, y: 2, name: 'Here' }, { id: 'q', x: 1, y: 2 }],
  regions: [{ id: 'g', layerId: 'layer-1', points: ['x', 'y'] }],
  points: [{ id: 'x', x: 0, y: 0 }, { id: 'y', x: 1, y: 1 }],
  labels: [{ id: 'l', layerId: 'layer-1', x: 5, y: 5, text: 'The Grey Sea', style: { size: 9999, color: 'red', rotation: 400 } }],
})!;
assert.equal(cleaned.pins.length, 1);
assert.equal(cleaned.pins[0]!.layerId, 'layer-1');
assert.equal(cleaned.regions.length, 0);
assert.equal(cleaned.points.length, 0);
assert.deepEqual([cleaned.labels[0]!.style.size, cleaned.labels[0]!.style.color, cleaned.labels[0]!.style.rotation], [600, '#1F1A14', 180]);
assert.equal(cleanMap({ ...blank(), picture: { fileId: 'f' } }), null, 'a map needs its picture’s size');
assert.equal(cleanItem({ ...blank() })?.kind, 'map');
assert.equal(cleanItem({ id: 'c', worldId: 'w1', name: 'Mira', typeId: 't' })?.kind, 'card');
assert.equal(cleanItem({ id: 'x', kind: 'timeline' }), null, 'a later kind is left alone');

// Around the map: what leads into it, where a card is, the box around what's on it.
const city = { ...blank(), id: 'm2', name: 'Saltmarch' };
const coast = { ...blank(), pins: [{ id: 'p1', layerId: 'layer-1', x: 10, y: 10, cardId: 'salt', mapId: 'm2', size: 'm' as const }, { id: 'p2', layerId: 'layer-1', x: 900, y: 700, cardId: 'mira', size: 'm' as const }] };
assert.deepEqual(mapsLeadingTo([coast, city], 'm2').map((m) => m.id), ['m1']);
assert.deepEqual(placesOf([coast, city], 'mira').map((p) => `${p.map.id}/${p.id}`), ['m1/p2']);
const box = contentBox(coast)!;
assert.ok(box.x <= 10 && box.y <= 10 && box.x + box.w >= 900 && box.y + box.h >= 700);

// A world's travel speeds are cleaned too.
const world = cleanWorld({ id: 'w1', name: 'Coast', ownerId: 'a', travel: [{ id: 'wyvern', name: 'By wyvern', kmPerDay: 400 }, { id: 'bad', name: 'x', kmPerDay: -1 }] })!;
assert.deepEqual(world.travel, [{ id: 'wyvern', name: 'By wyvern', kmPerDay: 400 }]);

console.log('shared borders, tracing, snapping, measuring, travel, clustering, views, layers, cleaning');
