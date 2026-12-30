import assert from 'node:assert/strict';
import { cleanCarto, cleanMap, newMap, type MapRegion, type WorldMap } from 'WORLDS/maps';
import { foundLegendItems, furnitureMarkup, journeysMarkup, legendItems, wrapCopies } from 'WORLDS/mapOverlay';
import { cleanCityPlan, cleanChoices, cleanMapCity, mapCityOf, choicesForGenre } from 'WORLDS/city';
import { generateCity } from 'WORLDS/cityGen';
import { cleanBody, layoutSystem, onOrbit, generateSystem } from 'WORLDS/space';
import { cleanRoutes, routeDrawable, routeLine, routeStops, unwrapAlong, wrapWidth } from 'WORLDS/routes';
import { journeysDrawnOn, legWay, newJourney } from 'WORLDS/journeys';
import { borderLines, borderStroke, regionsAsDrawn } from 'WORLDS/nations';
import { paintMask, rasterRing, traceGridFor, traceMask } from 'WORLDS/regionTrace';
import { generateLand } from 'WORLDS/paintGen';
import { assetMarkup, registerOwnAsset } from 'WORLDS/mapAssets';

const at = '2026-11-28T10:00:00.000Z';
const blank = (extra: Partial<WorldMap> = {}): WorldMap => ({ ...newMap({ id: 'map-f', worldId: 'w1', name: 'Finishing', picture: { fileId: 'file-1', width: 2000, height: 1000, type: 'image/webp' }, by: 'me', at }), ...extra });

// ---- The map maker: furniture anywhere, a legend with lines of its own ----
{
  const c = cleanCarto({ style: 'plain', frame: 'none', title: { spot: 'top', look: 'banner', size: 1, at: { x: 0.3, y: 1.7 } }, legend: { spot: 'bottom-right', own: [{ label: 'Smugglers’ caves', shape: 'dot', color: '#aa3322' }, { label: '' }], hide: ['Castle', 'Castle'] } })!;
  assert.deepEqual(c.title!.at, { x: 0.3, y: 1 }, 'a piece dragged anywhere keeps its place, on the picture');
  assert.deepEqual(c.legend!.own, [{ label: 'Smugglers’ caves', shape: 'dot', color: '#AA3322' }], 'the legend keeps lines written by hand that have words');
  assert.deepEqual(c.legend!.hide, ['Castle'], 'and what it leaves out, once');
  const m = blank({ carto: c, decorations: [{ id: 'd1', layerId: 'layer-1', asset: 'castle', x: 100, y: 100, size: 60, rotation: 0, opacity: 1 }, { id: 'd2', layerId: 'layer-1', asset: 'tower', x: 200, y: 100, size: 60, rotation: 0, opacity: 1 }] });
  assert.deepEqual(foundLegendItems(m, () => undefined).map((i) => i.label), ['Castle', 'Tower'], 'it finds the assets by itself');
  assert.deepEqual(legendItems(m, () => undefined).map((i) => [i.label, !!i.own]), [['Tower', false], ['Smugglers’ caves', true]], 'leaves out what was ticked off and adds the lines of its own');
  const svg = furnitureMarkup(m, legendItems(m, () => undefined));
  assert.match(svg, /data-hit="carto" data-id="title"/, 'each piece can be taken hold of on the stage');
  assert.match(svg, /data-hit="carto" data-id="legend"/);
  const t = /data-id="title"><path d="M([\d.]+) /.exec(svg);
  assert.ok(t && Number(t[1]) > 300 && Number(t[1]) < 700, 'the title is drawn where it was dragged (about 30% across), not at its spot');
}

// ---- Cities: a grid of streets, and the legend of districts and landmarks ----
{
  assert.equal(cleanChoices({}).layout, 'organic', 'a city grows over time unless asked');
  assert.equal(choicesForGenre('contemporary').layout, 'grid', 'a contemporary city is a grid');
  assert.equal(choicesForGenre('science-fiction').layout, 'grid');
  const grid = generateCity({ size: 'city', layout: 'grid', era: 'modern', water: 'none', walls: false }, 7);
  assert.deepEqual(generateCity({ size: 'city', layout: 'grid', era: 'modern', water: 'none', walls: false }, 7).streets.length, grid.streets.length, 'the same choices and seed give the same city');
  // Its streets run two ways only.
  const angles = new Map<number, number>();
  let total = 0;
  for (const s of grid.streets.filter((x) => x.kind !== 'road')) for (let i = 1; i < s.points.length; i += 1) {
    const [a, b] = [s.points[i - 1]!, s.points[i]!];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 4) continue;
    const deg = Math.round(((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI + 180) % 90);
    angles.set(deg, (angles.get(deg) ?? 0) + len);
    total += len;
  }
  const top = [...angles.entries()].sort((x, y) => y[1] - x[1]);
  const near = top.filter(([d]) => Math.min(Math.abs(d - top[0]![0]), 90 - Math.abs(d - top[0]![0])) <= 2).reduce((s, [, l]) => s + l, 0);
  assert.ok(near / total > 0.85, `a grid's streets run at right angles to each other (${Math.round((near / total) * 100)}% do)`);
  assert.ok(grid.blocks.length > 20 && grid.buildings.length > 500, 'with blocks and buildings in them');
  const organic = generateCity({ size: 'city', era: 'medieval' }, 7);
  const mc = mapCityOf(organic, 'file-plan');
  assert.ok(mc.legend && mc.legend.districts.length >= 3, 'the map keeps the city’s kinds of district for its legend');
  assert.deepEqual(cleanMapCity(mc)?.legend, mc.legend, 'kept as it was');
  const m = blank({ city: mc, carto: { style: 'plain', frame: 'none', legend: { spot: 'bottom-right' } } });
  const items = foundLegendItems(m, () => undefined);
  assert.ok(items.some((i) => i.label === 'Market' && i.color), 'the legend lists its districts in their colours');
  assert.ok(items.some((i) => i.asset), 'and its landmarks');
  // An author's own asset can be a landmark.
  const withOwn = cleanCityPlan({ ...organic, landmarks: [{ id: 'l-own', asset: 'own-abc12345', x: 100, y: 100, size: 40 }] })!;
  assert.equal(withOwn.landmarks[0]?.asset, 'own-abc12345', 'a city keeps an own asset as a landmark');
}

// ---- Space: stretched orbits ----
{
  const near = onOrbit(500, 500, 100, 180, 0.5, 0);
  const far = onOrbit(500, 500, 100, 0, 0.5, 0);
  assert.ok(Math.abs(far.x - 650) < 0.01 && Math.abs(near.x - 450) < 0.01, 'a stretched orbit goes 1.5 times out at its far end and in to half at its near one');
  assert.ok(Math.abs(far.ox - 550) < 0.01 && Math.abs(far.ry - 100 * Math.sqrt(0.75)) < 0.01, 'its ellipse has what it goes round at one end');
  assert.equal(cleanBody({ id: 'c1', kind: 'comet', name: 'C', au: 3, angle: 10, ecc: 2, turn: 400 })!.ecc, 0.95, 'stretched 0.95 at most');
  assert.equal(cleanBody({ id: 'b1', kind: 'belt', name: 'B', au: 3, angle: 10, ecc: 0.5 })!.ecc, undefined, 'a belt stays round');
  const sys = generateSystem({ star: 'yellow', seed: 12, planets: 4 });
  const comet = sys.bodies.find((b) => b.kind === 'comet');
  if (comet) assert.ok((comet.ecc ?? 0) >= 0.6, 'a comet comes stretched');
  const placed = layoutSystem({ spacing: 'neat', orbits: true, bodies: [{ id: 's', kind: 'star', name: 'S', au: 0, angle: 0 }, { id: 'p', kind: 'planet', name: 'P', au: 1, angle: 0, ecc: 0.8, turn: 0 }] }, 2700, 2700).placed.get('p')!;
  assert.ok(placed.x <= 2700 && placed.x > 1350, 'a stretched orbit’s far end stays on the picture');
}

// ---- Routes: an end in open country, and the short way round a planet ----
{
  const pins = new Set(['a', 'b']);
  const kept = cleanRoutes([{ id: 'r1', from: 'a', to: '', end: { x: 300.04, y: 40 }, kind: 'road' }, { id: 'r2', from: 'a', to: '', kind: 'road' }, { id: 'r3', from: 'a', to: 'gone', end: { x: 1, y: 1 }, kind: 'road' }], pins);
  assert.deepEqual(kept.map((r) => [r.id, r.to, r.end]), [['r1', '', { x: 300, y: 40 }], ['r3', '', { x: 1, y: 1 }]], 'a route may end at a point (a pin that’s gone leaves its end where it was given)');
  const pinMap = new Map([['a', { x: 10, y: 10 }]]);
  assert.ok(routeDrawable(kept[0]!, pinMap), 'and is drawn');
  assert.deepEqual(routeStops(kept[0]!, pinMap).map((s) => s.at), [{ x: 10, y: 10 }, { x: 300, y: 40 }], 'ending where it was let go');
  assert.deepEqual(unwrapAlong([{ x: 1950, y: 0 }, { x: 30, y: 0 }], 2000), [{ x: 1950, y: 0 }, { x: 2030, y: 0 }], 'across the seam, the short way');
  const planet = blank({ painted: { cols: 40, rows: 20, gridFile: 'file-g', seed: 1, around: 'sea', roughness: 'natural', lines: [], wrap: true } as never });
  assert.equal(wrapWidth(planet), 2000);
  const both = new Map([['a', { x: 1980, y: 500 }], ['b', { x: 20, y: 500 }]]);
  const line = routeLine({ id: 'r', from: 'a', to: 'b', kind: 'road' }, both, [], wrapWidth(planet));
  assert.equal(line[1]!.x, 2020, 'a road between pins either side of the seam crosses it');
}

// ---- Planets: pins brought back on, journeys across the seam, markup repeated ----
{
  const raw = { ...blank(), painted: { cols: 40, rows: 20, gridFile: 'file-g', seed: 1, around: 'sea', roughness: 'natural', lines: [], wrap: true }, pins: [{ id: 'p', layerId: 'layer-1', x: 2100, y: 300, name: 'Over the edge', size: 'm' }, { id: 'q', layerId: 'layer-1', x: -50, y: 300, name: 'West of it', size: 'm' }] };
  const m = cleanMap(raw)!;
  assert.deepEqual(m.pins.map((p) => p.x), [100, 1950], 'pins past a planet’s edge come back in on the other side');
  assert.equal(cleanMap({ ...raw, painted: undefined })!.pins[0]!.x, 2100, 'on a flat map they stay where they were put');
  const j = { ...newJourney({ id: 'j1', worldId: 'w1', name: 'Round the world', color: 'rose', by: 'me', at }), stops: [{ id: 's1', mapId: m.id, x: 1900, y: 500 }, { id: 's2', mapId: m.id, x: 100, y: 500 }], legs: [{ way: 'walk' }] };
  const w = { mapsById: new Map([[m.id, m]]), maps: [m], routeKinds: [] };
  assert.equal(legWay(j, 0, w).parts[0]!.points[1]!.x, 2100, 'a journey goes the short way across the seam');
  const drawn = journeysDrawnOn([j], m.id, w);
  assert.equal(drawn[0]!.stops.length, 2, 'journeys are drawn with their stops numbered');
  assert.match(journeysMarkup(drawn, 1), /<polyline/, 'as a trail');
  assert.deepEqual(journeysDrawnOn([{ ...j, hidden: true }], m.id, w), [], 'one hidden on the map isn’t drawn');
  assert.equal(wrapCopies(m, '<g/>').split('<g').length - 1, 5, 'what’s drawn over a planet is repeated east and west');
  assert.equal(wrapCopies(blank(), '<g/>'), '<g/>', 'not over a flat map');
}

// ---- Rivers on a planet carry on across the seam ----
{
  let crossed = false;
  let tried = 0;
  for (let seed = 1; seed <= 80 && !crossed; seed += 1) {
    const land = generateLand(160, 80, true, { seed, kind: 'pangaea', rivers: 1, sea: 0.2 });
    tried += 1;
    for (const r of land.rivers) {
      for (let i = 1; i < r.points.length; i += 1) assert.ok(Math.abs(r.points[i]![0] - r.points[i - 1]![0]) < 80 * 16, 'a river never jumps from one side to the other');
      if (r.points.some(([x]) => x < 0 || x > 160 * 16)) crossed = true;
    }
  }
  void tried;
  assert.ok(crossed, 'some river runs on past the edge (the picture draws it on the other side)');
}

// ---- Nations: a coast line, and a province's name off its nation's ----
{
  const pts = [
    { id: 'a0', x: 0, y: 0 }, { id: 'a1', x: 1000, y: 0 }, { id: 'a2', x: 1000, y: 1000 }, { id: 'a3', x: 0, y: 1000 },
    { id: 'b1', x: 2000, y: 0 }, { id: 'b2', x: 2000, y: 1000 },
  ];
  const style = { font: 'serif' as const, size: 30, color: '#000000', outline: '#ffffff', outlineWidth: 3, rotation: 0 };
  const region = (id: string, ring: string[], extra: Partial<MapRegion> = {}): MapRegion => ({ id, layerId: 'layer-1', points: ring, fill: '#0072b2', pattern: 'solid', opacity: 0.28, ...extra });
  const m = blank({
    points: pts,
    regions: [
      region('A', ['a0', 'a1', 'a2', 'a3'], { realm: { level: 'nation', coast: true }, label: { text: 'Aldria', dx: 0, dy: 0, style } }),
      region('P', ['a0', 'a1', 'a2', 'a3'], { realm: { level: 'province', within: 'A' }, label: { text: 'Lowmarch', dx: 0, dy: 0, style: { ...style, size: 18 } } }),
      region('B', ['a1', 'b1', 'b2', 'a2'], { realm: { level: 'nation' } }),
    ],
  });
  const lines = borderLines(m);
  const coast = lines.filter((l) => l.style === 'coast');
  assert.ok(coast.length >= 1 && coast.every((l) => l.between[0] === 'A'), 'a nation with its coast drawn has its edges nobody else shares as a line');
  assert.ok(!lines.some((l) => l.style === 'coast' && l.between[0] === 'B'), 'one without doesn’t');
  assert.ok(borderStroke('coast', 1).width > 0);
  const drawn = regionsAsDrawn(m);
  const p = drawn.find((g) => g.id === 'P')!;
  assert.ok(Math.abs(p.label!.dy) >= 25, 'a province’s name on top of its nation’s is moved off it');
  assert.equal(m.regions.find((g) => g.id === 'P')!.label!.dy, 0, 'only as it’s drawn; what’s kept stays');
  assert.equal(cleanMap({ ...m, regions: m.regions.map((g) => (g.id === 'P' ? { ...g, realm: { level: 'province', coast: true } } : g)) })!.regions.find((g) => g.id === 'P')!.realm!.coast, undefined, 'only a nation has a coast line');
}

// ---- The district brush's tracing ----
{
  const g = traceGridFor(1000, 1000, 100);
  const mask = rasterRing([{ x: 100, y: 100 }, { x: 400, y: 100 }, { x: 400, y: 400 }, { x: 100, y: 400 }], g);
  paintMask([{ points: [{ x: 400, y: 250 }, { x: 600, y: 250 }], radius: 60 }], g, mask);
  const ring = traceMask(mask, g, 1.2)!;
  assert.ok(ring && Math.max(...ring.map((q) => q.x)) > 600, 'a district grows by what’s painted on to it');
}

// ---- Own assets: a tint ----
{
  registerOwnAsset({ id: 'own-tinttest1', name: 'Tower', group: 'own', fileId: 'file-own', type: 'image/png', width: 64, height: 64 }, { inline: 'data:image/png;base64,iVBORw0KGgo=' });
  assert.ok(!assetMarkup('own-tinttest1', {}, (id) => (id ? 'data:image/png;base64,iVBORw0KGgo=' : undefined)).includes('<filter'), 'an own asset is drawn as it is');
  const tinted = assetMarkup('own-tinttest1', { fill: '#336699' }, () => 'data:image/png;base64,iVBORw0KGgo=');
  assert.match(tinted, /<feFlood flood-color="#336699"\/>/, 'or with a tint over its picture');
  assert.match(tinted, /filter="url\(#own-tint-336699\)"/);
}

console.log('the finishing round on maps: furniture anywhere, own legend lines, grid cities, city legends, stretched orbits, open-country routes, planets across the seam, coasts, province names, tints');
