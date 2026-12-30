import assert from 'node:assert/strict';
import { ASSET_GROUPS, ASSETS_BY_ID, assetMarkup, assetNamed, assetSvg, findAssets, MAP_ASSETS, shade } from 'WORLDS/mapAssets';
import { cleanCarto, cleanMap, moveBy, niceGrid, removeItem, rescaleTo, type WorldMap } from 'WORLDS/maps';
import { curvedLabelMarkup, decorationMarkup, furnitureMarkup, gridMarkup, labelPathD, labelWidth, legendItems, letterSpacing, niceLength, styleMarkup, underMarkup } from 'WORLDS/mapOverlay';

// Decorations and the map maker's furniture.

// ---- The assets ----
assert.ok(MAP_ASSETS.length >= 120, `about 120 assets or more (${MAP_ASSETS.length})`);
assert.equal(new Set(MAP_ASSETS.map((a) => a.id)).size, MAP_ASSETS.length, 'each asset once');
// Your own is filled by the author.
for (const g of ASSET_GROUPS.filter((x) => x.id !== 'own')) assert.ok(MAP_ASSETS.filter((a) => a.group === g.id).length >= 10, `${g.name} has ten or more`);
for (const a of MAP_ASSETS) {
  const svg = assetMarkup(a.id);
  assert.ok(svg.length > 40 && !/NaN|undefined/.test(svg), `${a.name} draws (${svg.slice(0, 60)})`);
  assert.ok(!/<script|on\w+=|javascript:/i.test(svg), `${a.name} is only drawing`);
  assert.match(a.fill, /^#[0-9a-f]{6}$/i);
}
assert.ok(assetMarkup('castle', { ink: '#112233', fill: '#445566' }).includes('#112233') && assetMarkup('castle', { ink: '#112233', fill: '#445566' }).includes('#445566'), 'its ink and main colour can be changed');
assert.equal(assetMarkup('castle', { ink: 'red" onload="x' }), assetMarkup('castle'), 'a colour that isn’t a colour is ignored');
assert.ok(assetMarkup('nothing-like-it').length > 0, 'an unknown asset draws a question mark');
assert.ok(assetSvg('pine').startsWith('<svg') && assetSvg('pine').includes('viewBox'));
assert.equal(shade('#808080', -1), '#000000');
assert.equal(shade('#808080', 1), '#ffffff');
assert.equal(findAssets('galleon')[0]?.id, 'galleon');
assert.ok(findAssets('ship').some((a) => a.id === 'starship') && findAssets('ship').some((a) => a.id === 'galleon'), 'search reads names and what they are');
assert.ok(findAssets('', 'space').every((a) => a.group === 'space'));
assert.equal(assetNamed('Snowy mountain')?.id, 'snow-peak');
assert.equal(assetNamed('VOLCANO')?.id, 'volcano');

// ---- What a map keeps ----
const raw = {
  id: 'map-1',
  worldId: 'w1',
  kind: 'map',
  name: 'The Known Coast',
  picture: { fileId: 'file-pic', width: 2000, height: 1000, type: 'image/webp' },
  layers: [{ id: 'layer-1', name: 'Map' }, { id: 'layer-2', name: 'Top', hidden: true }],
  points: [],
  pins: [{ id: 'pin-1', layerId: 'layer-1', x: 10, y: 10, name: 'Saltmarch', size: 'm', asset: 'port' }, { id: 'pin-2', layerId: 'layer-1', x: 20, y: 20, name: 'X', size: 'm', asset: 'nope' }],
  regions: [],
  labels: [
    { id: 'lab-1', layerId: 'layer-1', x: 500, y: 500, text: 'The Grey Mountains', style: { font: 'serif', size: 40, color: '#000000', outline: '#ffffff', outlineWidth: 3, rotation: 0, spacing: 9 }, curve: 300 },
    { id: 'lab-2', layerId: 'layer-1', x: 800, y: 300, text: 'River Vell', style: { font: 'serif', size: 30, color: '#000000', outline: '#ffffff', outlineWidth: 3, rotation: 0 }, path: [{ x: 900, y: 300 }, { x: 700, y: 320 }, { x: 'x', y: 0 }], curve: 20 },
    { id: 'lab-3', layerId: 'layer-1', x: 100, y: 100, text: 'Plain', style: { font: 'sans', size: 20, color: '#000000', outline: '#ffffff', outlineWidth: 0, rotation: 0, spaced: true } },
  ],
  decorations: [
    { id: 'd-1', layerId: 'layer-1', asset: 'castle', x: 400, y: 400, size: 80, rotation: 400, flip: true, ink: '#ABCDEF', fill: 'no', opacity: 3 },
    { id: 'd-1', layerId: 'layer-1', asset: 'pine', x: 0, y: 0, size: 10 },
    { id: 'd-2', layerId: 'nowhere', asset: 'unknown-thing', x: 0, y: 0, size: 10 },
    { id: 'd-3', layerId: 'layer-2', asset: 'pine', x: 600, y: 600, size: 1 },
  ],
  carto: { style: 'parchment', frame: 'ornate', frameColor: '#123456', title: { text: '  ', spot: 'nowhere', look: 'scroll', size: 9 }, compass: { asset: 'castle', spot: 'top-left' }, scaleBar: {}, legend: { heading: 'Key' }, grid: { kind: 'hex', size: -4, color: 'red' } },
  createdAt: '2026-11-26T10:00:00Z',
  createdBy: 'a',
  updatedAt: '2026-11-26T10:00:00Z',
  updatedBy: 'a',
};
const map = cleanMap(raw) as WorldMap;
assert.ok(map);
assert.equal(map.pins[0]!.asset, 'port', 'a pin can show an asset');
assert.equal(map.pins[1]!.asset, undefined, 'an unknown asset is left out');
assert.equal(map.labels[0]!.curve, 100, 'a bend is −100 to 100');
assert.equal(map.labels[0]!.style.spacing, 1.5, 'letter spacing is 0 to 1.5');
assert.equal(map.labels[1]!.path?.length, 2, 'a path keeps its good points');
assert.equal(map.labels[1]!.curve, undefined, 'a label with a path doesn’t bend too');
assert.deepEqual(map.decorations!.map((d) => d.id), ['d-1', 'd-3'], 'one decoration per id, and an unknown asset is left out');
const d1 = map.decorations![0]!;
assert.equal(d1.rotation, 180);
assert.equal(d1.opacity, 1);
assert.equal(d1.ink, '#abcdef');
assert.equal(d1.fill, undefined, 'a colour that isn’t a colour is left out');
assert.equal(map.decorations![1]!.size, 4, 'at least 4 pixels');
const c = map.carto!;
assert.equal(c.style, 'parchment');
assert.equal(c.frame, 'ornate');
assert.equal(c.title?.spot, 'top', 'an unknown spot is the usual one');
assert.equal(c.title?.size, 3);
assert.equal(c.title?.text, undefined, 'an empty title is the map’s name');
assert.equal(c.compass?.asset, 'compass-star', 'only a compass can be the compass');
assert.equal(c.scaleBar?.spot, 'bottom-left');
assert.equal(c.legend?.heading, 'Key');
assert.equal(c.grid?.kind, 'hex');
assert.equal(c.grid?.size, 0.01, 'a cell is never nothing');
assert.equal(cleanCarto({ style: 'plain', frame: 'none' }), undefined, 'nothing switched on keeps nothing');
assert.equal(cleanCarto({ style: 'mystery' }), undefined);

// Moving, removing and resizing take decorations along.
const moved = moveBy(map, { decorations: ['d-1'], labels: ['lab-2'] }, 10, -5);
assert.deepEqual([moved.decorations![0]!.x, moved.decorations![0]!.y], [410, 395]);
assert.deepEqual(moved.labels[1]!.path![0], { x: 910, y: 295 }, 'a label’s path moves with it');
assert.equal(removeItem(map, 'decoration', 'd-1').decorations!.length, 1);
const bigger = rescaleTo(map, { fileId: 'file-2', width: 4000, height: 2000, type: 'image/webp' });
assert.deepEqual([bigger.decorations![0]!.x, bigger.decorations![0]!.size], [800, 160], 'a bigger picture makes decorations bigger in step');

// ---- Drawing over the picture ----
const deco = decorationMarkup(d1);
assert.match(deco, /translate\(400 400\) rotate\(180\) scale\(-0\.8 0\.8\)/, 'a decoration sits on its middle, turned and flipped');
assert.ok(underMarkup(map).includes('scale(-0.8') && !underMarkup(map).includes('translate(600 600)'), 'decorations on hidden layers aren’t drawn');
assert.equal(letterSpacing(map.labels[2]!.style), 20 * 0.28, 'the old "spaced" still spaces');
assert.ok(labelWidth('Abc', map.labels[2]!.style) > 3 * 20 * 0.5);
const arc = labelPathD(map.labels[0]!)!;
assert.match(arc, /^M[-\d.]+ [-\d.]+ Q500 [-\d.]+ [-\d.]+ [-\d.]+$/, 'a bent label follows an arc centred on it');
const along = labelPathD(map.labels[1]!)!;
assert.ok(along.startsWith('M700 320'), 'a path drawn right to left is read left to right');
assert.equal(labelPathD(map.labels[2]!), null, 'a straight label has no path');
const curved = curvedLabelMarkup(map.labels[1]!, map.id);
assert.ok(curved.includes('<textPath') && curved.includes('River Vell') && curved.includes('id="lp-map-1-lab-2"'));
assert.ok(curvedLabelMarkup({ ...map.labels[1]!, text: '<script>x</script>' }, map.id).includes('&lt;script&gt;'), 'words are escaped');

assert.ok(styleMarkup(map, 'parchment').includes('mix-blend-mode:multiply') && styleMarkup(map, 'night').includes('#1b2a5a'));
assert.equal(styleMarkup(map, 'plain'), '');
const withScale = { ...map, scale: { kmPerPx: 0.5, unit: 'km' as const } };
const grid = gridMarkup(withScale, { kind: 'square', size: 50, color: '#000000', opacity: 0.3 });
assert.equal((grid.match(/M/g) ?? []).length, Math.ceil(2000 / 100) - 1 + Math.ceil(1000 / 100) - 1, 'a 50 km grid at 0.5 km a pixel is a line every 100 pixels');
assert.equal(gridMarkup(withScale, { kind: 'square', size: 1, color: '#000000', opacity: 0.3 }), '', 'too small to see is no grid');
assert.ok(gridMarkup(map, { kind: 'hex', size: 120, color: '#000000', opacity: 0.3 }).length > 100, 'hexes without a scale are in pixels');
assert.equal(niceGrid(withScale), 50, 'a tenth of the shorter side, rounded');
assert.equal(niceLength(37), 20);
assert.equal(niceLength(73), 50);
assert.equal(niceLength(0.13), 0.1);

const legend = legendItems({ ...map, regions: [{ id: 'g1', layerId: 'layer-1', points: ['a', 'b', 'c'], fill: '#0072B2', pattern: 'solid', opacity: 0.3, cardId: 'card-x' }], painted: { gridFile: 'f', cols: 10, rows: 10, around: 'sea', lines: [{ id: 'l', kind: 'road', points: [[0, 0], [1, 1]], width: 3 }], seed: 1, roughness: 'natural', relief: true, contours: false, peaks: false } }, () => 'Westmarch');
assert.deepEqual(legend.map((i) => i.label), ['Castle', 'Pine tree', 'Port', 'Westmarch', 'Road'], 'the legend lists the assets used once each, named regions and painted lines');
const furniture = furnitureMarkup(withScale, legend);
assert.ok(furniture.includes('The Known Coast'), 'the title is the map’s name unless written');
assert.ok(furniture.includes('>Key<') && furniture.includes('>Westmarch<'), 'the legend');
assert.ok(/>200 km</.test(furniture) && />100</.test(furniture), 'a scale bar about a fifth of the map across, in round numbers');
assert.equal(furnitureMarkup(map, legend).includes(' km<'), false, 'no scale, no scale bar');
assert.ok(!furnitureMarkup({ ...map, name: '<b>x</b>' }, []).includes('<b>'), 'the title is escaped');
assert.equal(furnitureMarkup({ ...map, carto: undefined }, legend), '');

console.log('assets, decorations kept and drawn, curved labels, the style, grid, frame, title, compass, scale bar and legend');
