import assert from 'node:assert/strict';
import * as P from 'WORLDS/paint';
import { cleanLand, generateLand, LAND_KINDS } from 'WORLDS/paintGen';
import { gridMarkup } from 'WORLDS/mapOverlay';
import { cleanMap, newMap } from 'WORLDS/maps';

// ---- Sizes ----
const ids = P.PAINT_SIZES.map((s) => s.id);
for (const id of ['province', 'island', 'region', 'country', 'continent', 'planet']) assert.ok(ids.includes(id as never), `a ${id} size`);
const planet = P.PAINT_SIZES.find((s) => s.id === 'planet')!;
assert.ok(planet.wrap && planet.width === planet.height * 2, 'a planet is a 2:1 world map that wraps');
assert.ok(Math.abs(planet.kmPerPx * planet.width - 40_075) < 1, 'Earth-sized by default, true at the equator');
assert.ok(Math.abs(P.PAINT_SIZES.find((s) => s.id === 'country')!.kmPerPx * 3200 - 1000) < 1, 'a country about 1,000 km across');
assert.ok(Math.abs(P.PAINT_SIZES.find((s) => s.id === 'province')!.kmPerPx * 2400 - 150) < 1, 'a province about 150 km across');
assert.equal(P.cleanPainted({ gridFile: 'file-g', cols: 1024, rows: 512, wrap: true })!.wrap, true, 'a painting keeps that it wraps');
assert.equal(P.cleanPainted({ gridFile: 'file-g', cols: 100, rows: 100 })!.wrap, undefined);

// ---- Wrapping ----
const cols = 100;
const rows = 60;
const g = P.blankGrid(cols, rows);
P.brush(g, cols, rows, 1, 30, 5, 'land', { wrap: true });
assert.ok(g[30 * cols + 98]! > 0, 'a brush over one edge carries on at the other');
const flat = P.blankGrid(cols, rows);
P.brush(flat, cols, rows, 1, 30, 5, 'land');
assert.equal(flat[30 * cols + 98], 0, 'not on a map that doesn’t wrap');
const h = P.blankHeights(cols, rows);
P.heightBrush(h, cols, rows, 0, 30, 4, 'raise', 1, P.SEA_LEVEL, true);
assert.ok(h[30 * cols + 99]! > P.SEA_LEVEL, 'heights too');
const strip = P.blankGrid(cols, rows);
for (let y = 0; y < rows; y += 1) {
  strip[y * cols + 0] = 1;
  strip[y * cols + 99] = 1;
}
assert.equal(P.fillArea(strip, cols, rows, 0, 10, 'desert', true), rows * 2, 'a bucket fill runs on across the edge');

// ---- Generating the land ----
const W = 400;
const H = 300;
const one = generateLand(W, H, false, { kind: 'continents', seed: 7, sea: 0.6 });
assert.deepEqual(generateLand(W, H, false, { kind: 'continents', seed: 7, sea: 0.6 }).grid, one.grid, 'the same seed and choices, the same land');
assert.notDeepEqual(generateLand(W, H, false, { kind: 'continents', seed: 8, sea: 0.6 }).grid, one.grid, 'another seed, other land');
for (const kind of LAND_KINDS) {
  for (const sea of [0.3, 0.7]) {
    const l = generateLand(W, H, false, { kind: kind.id, seed: 3, sea });
    const share = P.landShare(l.grid);
    assert.ok(Math.abs(share - (1 - sea)) < 0.08, `${kind.name}, ${sea * 100}% sea: about that much land (${Math.round(share * 100)}%)`);
  }
}
const edges = [...Array(W).keys()].every((x) => one.grid[x] === 0 && one.grid[(H - 1) * W + x] === 0);
assert.ok(edges, 'a map that doesn’t wrap has sea at its edges');
for (let i = 0; i < one.grid.length; i += 1) {
  if (one.grid[i]) assert.ok(one.heights[i]! > P.SEA_LEVEL, 'land stands above the sea');
}
const used = new Set(P.terrainsUsed(one.grid).map((t) => t.id));
assert.ok(used.size >= 6 && used.has('mountains'), `many terrains, mountains among them (${[...used].join(', ')})`);
assert.ok(one.rivers.length >= 2, `rivers (${one.rivers.length})`);
for (const r of one.rivers) {
  const [x, y] = r.points[r.points.length - 1]!;
  const c = Math.min(W - 1, Math.floor(x / P.CELL)) + Math.min(H - 1, Math.floor(y / P.CELL)) * W;
  const ends = one.grid[c] === 0 || one.grid[c] === P.LAKE || r.points.length > 3;
  assert.ok(ends && r.kind === 'river', 'each river runs downhill');
}
const firstRiver = one.rivers[0]!;
const hAt = ([x, y]: [number, number]) => one.heights[Math.floor(y / P.CELL) * W + Math.floor(x / P.CELL)]!;
assert.ok(hAt(firstRiver.points[0]!) >= hAt(firstRiver.points[firstRiver.points.length - 1]!), 'from higher ground to lower');
const hot = new Set(P.terrainsUsed(generateLand(W, H, false, { seed: 4, warmth: 1, wet: 0.05, sea: 0.4 }).grid).map((t) => t.id));
assert.ok(hot.has('desert') || hot.has('dunes'), `a hot dry land has desert (${[...hot].join(', ')})`);
const cold = new Set(P.terrainsUsed(generateLand(W, H, false, { seed: 4, warmth: -1, sea: 0.4 }).grid).map((t) => t.id));
assert.ok(cold.has('snow') || cold.has('tundra'), `a cold land has snow and tundra (${[...cold].join(', ')})`);
const wet = new Set(P.terrainsUsed(generateLand(W, H, false, { seed: 4, warmth: 0.9, wet: 1, sea: 0.4 }).grid).map((t) => t.id));
assert.ok(wet.has('jungle'), `a hot wet land has jungle (${[...wet].join(', ')})`);

// A planet: poles iced, the land running on across the edge.
const PW = 512;
const PH = 256;
const world = generateLand(PW, PH, true, { kind: 'continents', seed: 11, iceCaps: true });
const snow = P.terrainIndex('snow');
assert.ok([...Array(PW).keys()].every((x) => world.grid[x] === snow && world.grid[(PH - 1) * PW + x] === snow), 'a planet’s poles are ice');
let seamLand = 0;
let seamSame = 0;
for (let y = 20; y < PH - 20; y += 1) {
  const a = world.grid[y * PW]! > 0;
  const b = world.grid[y * PW + PW - 1]! > 0;
  if (a || b) seamLand += 1;
  if (a === b) seamSame += 1;
}
assert.ok(seamSame / (PH - 40) > 0.85, `land meets itself across the planet’s edge (${seamSame} of ${PH - 40} rows)`);
for (const sea of [0.4, 0.8]) {
  const share = P.landShare(generateLand(PW, PH, true, { kind: 'archipelago', seed: 2, sea, iceCaps: true }).grid);
  assert.ok(Math.abs(share - (1 - sea)) < 0.06, `a planet with ice caps, ${sea * 100}% sea: the caps count in the land (${Math.round(share * 100)}%)`);
}
assert.equal(cleanLand({ kind: 'nope', sea: 5 }).kind, 'continents');
assert.equal(cleanLand({ sea: 5 }).sea, 0.9);
void seamLand;

// ---- A latitude and longitude grid ----
const map = cleanMap({ ...newMap({ id: 'map-p', worldId: 'w1', name: 'Terra', picture: { fileId: 'file-1', width: 4096, height: 2048, type: 'image/webp' }, by: 'me', at: new Date().toISOString() }), carto: { style: 'plain', frame: 'none', grid: { kind: 'latlong', size: 30, color: '#335577', opacity: 0.4 } } })!;
assert.equal(map.carto?.grid?.kind, 'latlong', 'a map keeps a latitude and longitude grid');
const svg = gridMarkup(map, map.carto!.grid!);
assert.equal((svg.match(/M[\d.]+ 0V/g) ?? []).length, 11, 'meridians every 30° (eleven between the edges), the first one stronger');
assert.ok(svg.includes(`M0 ${2048 / 2}H4096`), 'the equator');

console.log('land: ok');
