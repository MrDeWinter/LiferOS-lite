import assert from 'node:assert/strict';
import * as N from 'WORLDS/nations';
import * as T from 'WORLDS/regionTrace';
import { cleanMap, newMap, removeItem, sharedCorners, type MapPoint, type MapRegion, type WorldMap } from 'WORLDS/maps';
import { legendItems } from 'WORLDS/mapOverlay';
import type { Card, CardType } from 'WORLDS/model';

// Two nations side by side (A of two provinces, B), a third east of B, and an island.
//   a0 ── m0 ── a1 ── b1 ── c1
//   │  P1 │  P2 │  B  │  C  │
//   a3 ── m1 ── a2 ── b2 ── c2
const pts: [string, number, number][] = [
  ['a0', 0, 0], ['m0', 500, 0], ['a1', 1000, 0], ['a2', 1000, 1000], ['m1', 500, 1000], ['a3', 0, 1000],
  ['b1', 2000, 0], ['b2', 2000, 1000], ['c1', 3000, 0], ['c2', 3000, 1000],
  ['i0', 3500, 1500], ['i1', 3800, 1500], ['i2', 3800, 1800], ['i3', 3500, 1800],
];
const points: MapPoint[] = pts.map(([id, x, y]) => ({ id, x, y }));
const region = (id: string, ring: string[], extra: Partial<MapRegion> = {}): MapRegion => ({ id, layerId: 'layer-1', points: ring, fill: '#0072b2', pattern: 'solid', opacity: 0.28, ...extra });
const base = (): WorldMap => ({
  ...newMap({ id: 'map-n', worldId: 'w1', name: 'The Continent', picture: { fileId: 'file-1', width: 4000, height: 2000, type: 'image/webp' }, by: 'me', at: new Date().toISOString() }),
  points,
  pins: [
    { id: 'pin-cap', layerId: 'layer-1', x: 250, y: 500, name: 'Aldmoor', size: 'm' },
    { id: 'pin-b', layerId: 'layer-1', x: 1500, y: 500, name: 'Brenn', size: 'm' },
  ],
  regions: [
    region('A', ['a0', 'm0', 'a1', 'a2', 'm1', 'a3'], { realm: { level: 'nation', capital: 'pin-cap' }, label: { text: 'Aldria', dx: 0, dy: 0, style: { font: 'serif', size: 30, color: '#000000', outline: '#ffffff', outlineWidth: 3, rotation: 0 } } }),
    region('P1', ['a0', 'm0', 'm1', 'a3'], { realm: { level: 'province' } }),
    region('P2', ['m0', 'a1', 'a2', 'm1'], { realm: { level: 'province' } }),
    region('B', ['a1', 'b1', 'b2', 'a2'], { realm: { level: 'nation', capital: 'pin-b' }, label: { text: 'Brennmark', dx: 0, dy: 0, style: { font: 'serif', size: 30, color: '#000000', outline: '#ffffff', outlineWidth: 3, rotation: 0 } } }),
    region('C', ['b1', 'c1', 'c2', 'b2'], { realm: { level: 'nation' }, label: { text: 'Corvia', dx: 0, dy: 0, style: { font: 'serif', size: 30, color: '#000000', outline: '#ffffff', outlineWidth: 3, rotation: 0 } } }),
    region('I', ['i0', 'i1', 'i2', 'i3'], { realm: { level: 'nation' } }),
  ],
});

// ---- Kept and cleaned ----
const kept = cleanMap({ ...base(), borders: [{ a: 'B', b: 'A', style: 'disputed' }, { a: 'A', b: 'B', style: 'control' }, { a: 'A', b: 'nope', style: 'national' }, { a: 'A', b: 'C', style: 'sideways' }], carto: { style: 'plain', frame: 'none', political: { palette: 'bold' } } })!;
assert.equal(kept.regions.find((g) => g.id === 'A')!.realm!.level, 'nation', 'a region keeps that it’s a nation');
assert.equal(kept.regions.find((g) => g.id === 'A')!.realm!.capital, 'pin-cap', 'and its capital');
assert.deepEqual(kept.borders, [{ a: 'A', b: 'B', style: 'disputed' }], 'border styles: in order, once each, only between regions that are there');
assert.equal(kept.carto?.political?.palette, 'bold', 'the political look is kept');
const odd = cleanMap({ ...base(), regions: [...base().regions.slice(0, 1).map((g) => ({ ...g, realm: { level: 'nation', capital: 'gone' } })), region('Q', ['a0', 'm0', 'm1', 'a3'], { realm: { level: 'province', within: 'Q' } }), region('R', ['m0', 'a1', 'a2', 'm1'], { realm: { level: 'empire' } as never })] })!;
assert.equal(odd.regions[0]!.realm!.capital, undefined, 'a capital that isn’t a pin goes');
assert.equal(odd.regions[1]!.realm!.within, undefined, 'a province can’t be in itself');
assert.equal(odd.regions[2]!.realm, undefined, 'an unknown level is no realm');

// ---- Nations, provinces, neighbours ----
const map = { ...base(), carto: { style: 'plain' as const, frame: 'none' as const, political: { palette: 'atlas' as const } } };
const p = N.politics(map);
assert.equal(p.nationOf.get('P1'), 'A', 'a province is in the nation round its middle');
assert.equal(p.nationOf.get('P2'), 'A');
assert.deepEqual(N.provincesOf(map, 'A').map((g) => g.id), ['P1', 'P2']);
assert.deepEqual([...N.neighboursOf(map, 'B')].sort(), ['A', 'C'], 'neighbours share a border');
assert.deepEqual(N.neighboursOf(map, 'P1'), ['P2'], 'provinces neighbour provinces');
assert.deepEqual(N.neighboursOf(map, 'I'), [], 'an island has none');
assert.equal(N.politics(map), p, 'worked out once per version of the map');

// ---- The political look ----
const drawn = N.regionsAsDrawn(map);
const fill = (id: string) => drawn.find((g) => g.id === id)!.fill;
assert.notEqual(fill('A'), fill('B'), 'neighbours never share a colour');
assert.notEqual(fill('B'), fill('C'));
assert.notEqual(fill('P1'), fill('P2'), 'neighbouring provinces get different shades');
assert.ok(N.POLITICAL_PALETTES[0]!.colors.includes(fill('A')), 'a nation takes the palette’s colour');
{
  const plain = base();
  assert.equal(N.regionsAsDrawn(plain), plain.regions, 'without the look, regions keep their own colours');
}
// Many nations round one: all different from it and from their neighbours.
{
  const ring: MapPoint[] = [];
  const regions: MapRegion[] = [];
  const n = 12;
  ring.push({ id: 'hub', x: 1000, y: 1000 });
  for (let i = 0; i < n; i += 1) ring.push({ id: `r${i}`, x: 1000 + Math.cos((i / n) * Math.PI * 2) * 800, y: 1000 + Math.sin((i / n) * Math.PI * 2) * 800 });
  for (let i = 0; i < n; i += 1) regions.push(region(`w${i}`, ['hub', `r${i}`, `r${(i + 1) % n}`], { realm: { level: 'nation' } }));
  const wheel = { ...base(), points: ring, regions, carto: { style: 'plain' as const, frame: 'none' as const, political: { palette: 'atlas' as const } } };
  const cols = N.regionsAsDrawn(wheel);
  for (let i = 0; i < n; i += 1) assert.notEqual(cols[i]!.fill, cols[(i + 1) % n]!.fill, `wedge ${i} and its neighbour differ`);
}

// ---- Borders ----
const lines = N.borderLines(map);
const ab = lines.find((l) => l.between.join() === 'A,B')!;
assert.ok(ab && ab.style === 'national', 'a national border between two nations');
assert.deepEqual(ab.points.map((q) => q.x), [1000, 1000], 'along the edge they share');
assert.ok(lines.some((l) => l.style === 'provincial' && l.between.join() === 'P1,P2'), 'a provincial border between provinces of one nation');
assert.ok(!lines.some((l) => l.points.every((q) => q.y === 0)), 'coasts and edges nobody else shares are left alone');
assert.ok(!lines.some((l) => l.between.includes('I')), 'an island has no border');
const disputed = N.setBorder(map, 'B', 'A', 'disputed');
assert.deepEqual(disputed.borders, [{ a: 'A', b: 'B', style: 'disputed' }]);
assert.equal(N.borderLines(disputed).find((l) => l.between.join() === 'A,B')!.style, 'disputed', 'a border given a style is drawn in it');
assert.equal(N.setBorder(disputed, 'A', 'B', null).borders, undefined, 'and back as usual');
const svg = N.bordersMarkup(disputed, 1);
assert.ok(svg.includes('stroke-dasharray') && svg.includes('#9b2c2c'), 'a disputed border is dashed in red');
assert.equal((svg.match(/class="world-capital"/g) ?? []).length, 2, 'capitals are marked');
assert.ok(svg.includes('<polygon'), 'a nation’s capital with a star');

// ---- Legend ----
const legend = legendItems(map, () => undefined);
assert.ok(legend.some((x) => x.label === 'Aldria' && x.color === fill('A')), 'the legend lists nations in their political colours');
assert.ok(legend.some((x) => x.label === 'National border') && legend.some((x) => x.label === 'Provincial border'), 'and the kinds of border drawn');
assert.ok(!legend.some((x) => x.label === 'P1'), 'not provinces');
const nl = N.nationLegend(map, (g) => g.label?.text);
assert.deepEqual(nl.nations.map((x) => x.name), ['Aldria', 'Brennmark', 'Corvia']);

// ---- Taking things away ----
const noPin = removeItem(map, 'pin', 'pin-cap');
assert.equal(noPin.regions.find((g) => g.id === 'A')!.realm!.capital, undefined, 'a capital’s pin taken away takes the capital');
const withWithin = { ...disputed, regions: disputed.regions.map((g) => (g.id === 'P1' ? { ...g, realm: { level: 'province' as const, within: 'A' } } : g)) };
const noA = removeItem(withWithin, 'region', 'A');
assert.equal(noA.borders, undefined, 'a nation taken away takes its border styles');
assert.equal(noA.regions.find((g) => g.id === 'P1')!.realm!.within, undefined, 'and its provinces’ link to it');

// Drawn side by side without sharing corners: still neighbours (no border line between them).
{
  const near: WorldMap = { ...base(), points: [...points, { id: 'x0', x: 1004, y: 0 }, { id: 'x1', x: 1600, y: 0 }, { id: 'x2', x: 1600, y: 1000 }, { id: 'x3', x: 1004, y: 1000 }], regions: [base().regions[0]!, region('X', ['x0', 'x1', 'x2', 'x3'], { realm: { level: 'nation' } })] };
  assert.deepEqual(N.neighboursOf(near, 'X'), ['A'], 'regions drawn a whisker apart are neighbours');
  assert.equal(N.borderLines(near).length, 0, 'but have no shared border to draw');
}

// ---- A nation's name across it, and its ruler ----
const across = N.nameAcross(map, map.regions.find((g) => g.id === 'C')!, 'Corvia');
assert.ok(across.style.size > 20 && across.style.size < 400, `sized to fit (${across.style.size})`);
assert.equal(across.style.spacing, 0.45, 'letters spaced');
const tall = { ...map, points: [...points, { id: 't0', x: 0, y: 0 }, { id: 't1', x: 200, y: 0 }, { id: 't2', x: 1200, y: 1600 }, { id: 't3', x: 1000, y: 1600 }] };
assert.ok(Math.abs(N.nameAcross(tall, region('T', ['t0', 't1', 't2', 't3']), 'Longland').style.rotation) >= 30, 'along a region’s length, tilted at most 35°');
const type: CardType = { id: 't-group', name: 'Group', plural: 'Groups', icon: 'flag', color: 'amber', properties: [{ id: 'p1', name: 'Motto', kind: 'text' }, { id: 'p2', name: 'Ruler', kind: 'reference' }, { id: 'p3', name: 'Government', kind: 'choice', options: ['Monarchy'] }] };
const card = { id: 'c1', name: 'Aldria', values: { p1: 'Ever onward', p2: ['c2'] } } as unknown as Card;
assert.deepEqual(N.rulerOf(card, type.properties, (id) => (id === 'c2' ? 'Queen Mira' : undefined)), { label: 'Ruler', value: 'Queen Mira' }, 'the ruler from the nation’s card');
assert.deepEqual(N.rulerOf({ ...card, values: { p3: 'Monarchy' } } as Card, type.properties, () => undefined), { label: 'Government', value: 'Monarchy' }, 'or its government');
assert.deepEqual(N.rulerOf({ ...card, values: { pl: ['c2'] } } as Card, [{ id: 'pl', name: 'Led by', kind: 'reference' }], (id) => (id === 'c2' ? 'Queen Mira' : undefined)), { label: 'Led by', value: 'Queen Mira' }, 'a group’s leader');
assert.equal(N.rulerOf({ ...card, values: {} } as Card, type.properties, () => undefined), null);

// ---- Painting a nation, traced into a region that shares the border ----
const g = T.traceGridFor(4000, 2000, 400);
assert.equal(g.cell, 10);
const allowed = new Uint8Array(g.cols * g.rows).fill(1);
// Not over A or B (the land they hold).
for (const r of map.regions.filter((x) => x.id === 'A' || x.id === 'B')) T.rasterRing(r.points.map((id) => points.find((q) => q.id === id)!), g, allowed, 0);
const ring = T.tracePainted([{ points: [{ x: 2400, y: 1500 }, { x: 1500, y: 1500 }, { x: 600, y: 1500 }, { x: 600, y: 1200 }, { x: 1500, y: 1150 }], radius: 260 }], g, allowed);
assert.ok(ring && ring.length >= 4, `a painting is traced into corners (${ring?.length})`);
assert.ok(ring!.every((q) => q.y >= 990), 'kept off the nations already there');
const added = T.addTraced(map, { layerId: 'layer-1', ring: ring!, radius: g.cell * 1.6 });
const made = { ...added.map, regions: added.map.regions.map((x) => (x.id === added.regionId ? { ...x, realm: { level: 'nation' as const } } : x)) };
assert.ok(sharedCorners(made, added.regionId).size >= 2, `it shares corners with the nations it was painted up to (${sharedCorners(made, added.regionId).size})`);
assert.ok(N.neighboursOf(made, added.regionId).includes('A') && N.neighboursOf(made, added.regionId).includes('B'), 'and borders them');
assert.ok(N.borderLines(made).some((l) => l.between.includes(added.regionId)), 'with a border line drawn');
assert.equal(T.tracePainted([{ points: [{ x: 500, y: 500 }], radius: 200 }], g, allowed), null, 'painting only over another nation makes nothing');
// A piece with a hole and a piece touching only at a corner: one outline, holes filled.
{
  const gg: T.TraceGrid = { cols: 8, rows: 8, cell: 1 };
  const m = new Uint8Array(64);
  for (let y = 1; y < 6; y += 1) for (let x = 1; x < 6; x += 1) m[y * 8 + x] = 1;
  m[3 * 8 + 3] = 0;
  m[6 * 8 + 6] = 1;
  const piece = T.mainPiece(m, gg);
  assert.equal(piece[3 * 8 + 3], 1, 'a hole is filled');
  assert.equal(piece[6 * 8 + 6], 0, 'only the largest piece is kept');
  assert.deepEqual(T.outline(piece, gg), [{ x: 1, y: 1 }, { x: 6, y: 1 }, { x: 6, y: 6 }, { x: 1, y: 6 }], 'its outline, corner to corner');
}

console.log('nations: ok');
