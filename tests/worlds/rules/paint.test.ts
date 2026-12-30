import assert from 'node:assert/strict';
import {
  AROUNDS,
  aroundOf,
  blankGrid,
  blankHeights,
  brush,
  cleanPainted,
  contourSegments,
  eraseLines,
  fillArea,
  fillPolygon,
  hash2,
  heightBrush,
  insertPoint,
  insidePolygon,
  LAKE,
  landShare,
  LINE_KINDS,
  movePoint,
  nearestPoint,
  removePoint,
  SEA_LEVEL,
  shadeAt,
  splitLine,
  terrainAt,
  terrainIndex,
  TERRAINS,
  terrainsUsed,
  valueNoise,
  type PaintLine,
} from 'WORLDS/paint';

// Painting, round two.

// ---- Terrains and surroundings ----
assert.ok(TERRAINS.length >= 25, 'about twenty terrains and more');
assert.deepEqual(TERRAINS.slice(0, 8).map((t) => t.id), ['sea', 'grass', 'forest', 'hills', 'mountains', 'desert', 'swamp', 'snow'], 'Stage 8’s numbers never change');
assert.equal(new Set(TERRAINS.map((t) => t.id)).size, TERRAINS.length, 'each terrain once');
assert.ok(TERRAINS.every((t) => /^#[0-9a-f]{6}$/i.test(t.color)));
assert.ok(AROUNDS.some((a) => a.id === 'space' && a.stars) && AROUNDS.some((a) => a.id === 'lava' && a.coast === 'glow') && AROUNDS.some((a) => a.id === 'void' && a.coast === 'cliffs'));
assert.equal(aroundOf('nothing-like-it').id, 'sea', 'an unknown surrounding is sea');
const cleaned = cleanPainted({ gridFile: 'file-g', cols: 40, rows: 30, around: 'lava', roughness: 'jagged', relief: false, contours: true, peaks: true, ownColor: '#ABCDEF', lines: [{ id: 'l1', kind: 'wall', points: [[0, 0], [5, 5]], color: '#112233', dash: 'dotted' }, { id: 'l1', kind: 'nope', points: [[1, 1], [2, 2]] }] })!;
assert.equal(cleaned.around, 'lava');
assert.equal(cleaned.roughness, 'jagged');
assert.equal(cleaned.relief, false);
assert.equal(cleaned.ownColor, '#abcdef');
assert.equal(cleaned.lines[0]!.kind, 'wall');
assert.equal(cleaned.lines[0]!.width, 5, 'a line without a width gets its kind’s');
assert.equal(cleaned.lines[1]!.kind, 'river', 'an unknown kind of line is a river');
assert.notEqual(cleaned.lines[1]!.id, 'l1', 'a second line with the same id gets its own');
assert.equal(cleanPainted({ gridFile: 'file-g', cols: 40, rows: 30, around: 'mars' })!.around, 'sea');

// ---- Noise is the same every time ----
assert.equal(hash2(3, 4, 9), hash2(3, 4, 9));
assert.notEqual(hash2(3, 4, 9), hash2(4, 3, 9));
const n = valueNoise(10.5, 3.2, 4, 7);
assert.ok(n >= 0 && n <= 1 && n === valueNoise(10.5, 3.2, 4, 7));

// ---- The brush ----
const cols = 60;
const rows = 40;
let grid = blankGrid(cols, rows);
const hard = brush(grid, cols, rows, 30, 20, 8, 'land', { edge: 'hard' });
grid = blankGrid(cols, rows);
const ragged = brush(grid, cols, rows, 30, 20, 8, 'land', { edge: 'ragged', seed: 3 });
const again = blankGrid(cols, rows);
brush(again, cols, rows, 30, 20, 8, 'land', { edge: 'ragged', seed: 3 });
assert.ok(ragged > 0 && ragged !== hard, `a ragged edge isn’t a circle (${ragged} cells, a circle ${hard})`);
assert.deepEqual([...again], [...grid], 'and is the same every time for the map');
const speckle = blankGrid(cols, rows);
const some = brush(speckle, cols, rows, 30, 20, 8, 'land', { strength: 0.3 });
assert.ok(some > 0 && some < hard * 0.6, `less strength paints fewer cells (${some} of ${hard})`);
brush(grid, cols, rows, 30, 20, 3, 'lake');
assert.equal(grid[20 * cols + 30], LAKE, 'a lake is painted into the land');
assert.equal(brush(blankGrid(cols, rows), cols, rows, 5, 5, 3, 'lake'), 0, 'but not into the surroundings');
assert.equal(terrainAt(grid, cols, rows, 30, 20), 'lake', 'Pick takes the terrain under the pointer');
assert.equal(terrainAt(grid, cols, rows, -1, 0), null);

// ---- Fill and shapes ----
const fill = blankGrid(cols, rows);
brush(fill, cols, rows, 15, 15, 6, 'land', { edge: 'hard' });
brush(fill, cols, rows, 45, 15, 6, 'land', { edge: 'hard' });
const island = fillArea(fill, cols, rows, 15, 15, 'desert');
assert.ok(island > 50, 'a bucket fills the whole island');
assert.equal(fill[15 * cols + 45], terrainIndex('grass'), 'and only that island');
assert.equal(fillArea(fill, cols, rows, 15, 15, 'desert'), 0, 'filling with what’s there changes nothing');
const seaFill = fillArea(fill, cols, rows, 0, 0, 'sea');
assert.equal(seaFill, 0, 'the surroundings filled with the surroundings: nothing');
const surroundings = fill.filter((v) => v === 0).length;
assert.equal(fillArea(fill, cols, rows, 0, 0, 'land'), surroundings, 'land fills every connected cell of the surroundings');
const poly = blankGrid(cols, rows);
assert.ok(insidePolygon([[0, 0], [10, 0], [10, 10], [0, 10]], 5, 5) && !insidePolygon([[0, 0], [10, 0], [10, 10], [0, 10]], 15, 5));
const square = fillPolygon(poly, cols, rows, [[10, 10], [20, 10], [20, 20], [10, 20]], 'land');
assert.equal(square, 100, 'a polygon fills the cells inside it');
assert.equal(fillPolygon(poly, cols, rows, [[10, 10], [20, 10]], 'land'), 0, 'two points aren’t a shape');
assert.equal(landShare(poly), 100 / (cols * rows));
assert.equal(terrainsUsed(poly)[0]!.id, 'sea');

// ---- Heights ----
const heights = blankHeights(cols, rows);
assert.equal(heights[0], SEA_LEVEL);
heightBrush(heights, cols, rows, 30, 20, 6, 'raise', 1);
assert.ok(heights[20 * cols + 30]! > SEA_LEVEL + 20 && heights[20 * cols + 36] === SEA_LEVEL, 'raising lifts the middle most, nothing past the edge');
const peak = heights[20 * cols + 30]!;
heightBrush(heights, cols, rows, 30, 20, 6, 'smooth', 1);
assert.ok(heights[20 * cols + 30]! < peak, 'smoothing takes the top down');
heightBrush(heights, cols, rows, 30, 20, 6, 'flatten', 1, SEA_LEVEL);
assert.ok(Math.abs(heights[20 * cols + 30]! - SEA_LEVEL) <= 1, 'flattening levels to where the stroke began');
for (let i = 0; i < 20; i += 1) heightBrush(heights, cols, rows, 30, 20, 10, 'raise', 1);
assert.equal(heights[20 * cols + 30], 255, 'heights stop at the top');
for (let i = 0; i < 20; i += 1) heightBrush(heights, cols, rows, 30, 20, 10, 'lower', 1);
assert.equal(heights[20 * cols + 30], 0, 'and at the bottom');
const hill = blankHeights(cols, rows);
for (let i = 0; i < 6; i += 1) heightBrush(hill, cols, rows, 30, 20, 10, 'raise', 1);
assert.ok(shadeAt(hill, cols, rows, 25, 15) > shadeAt(hill, cols, rows, 35, 25), 'the north-west slope is lit, the south-east in shadow');
assert.equal(shadeAt(blankHeights(cols, rows), cols, rows, 10, 10), 1, 'flat ground is fully lit');
const contours = contourSegments(hill, cols, rows, SEA_LEVEL + 40);
assert.ok(contours.length > 8, 'a hill has a contour line round it');
assert.ok(contours.every(([ax, ay]) => Math.hypot(ax - 30, ay - 20) < 11), 'round its top');

// ---- Lines ----
const line: PaintLine = { id: 'l', kind: 'road', points: [[0, 0], [100, 0], [100, 100]], width: 3 };
assert.equal(nearestPoint(line, 98, 3, 10), 1);
assert.equal(nearestPoint(line, 50, 50, 10), -1);
assert.deepEqual(movePoint(line, 1, [90.4, 10.6]).points[1], [90, 11]);
const added = insertPoint(line, 50, 4);
assert.equal(added.index, 1);
assert.deepEqual(added.line.points, [[0, 0], [50, 4], [100, 0], [100, 100]], 'a point goes in on the segment nearest it');
assert.equal(removePoint({ ...line, points: [[0, 0], [1, 1]] }, 0), null, 'a line keeps two points');
assert.deepEqual(removePoint(line, 1)!.points, [[0, 0], [100, 100]]);
const split = splitLine(line, 1)!;
assert.deepEqual(split[0].points, [[0, 0], [100, 0]]);
assert.deepEqual(split[1].points, [[100, 0], [100, 100]]);
assert.notEqual(split[1].id, split[0].id);
assert.equal(splitLine(line, 0), null, 'not at its ends');
const cut = eraseLines([line], 50, 0, 10);
assert.equal(cut.length, 2, 'erasing through a long segment cuts the line in two');
assert.ok(cut.every((p) => p.points.every(([x, y]) => Math.hypot(x - 50, y) >= 10)), 'nothing left under the eraser');
assert.equal(cut[0]!.id, 'l', 'the first piece keeps its id');
assert.deepEqual(eraseLines([line], 500, 500, 10), [line], 'far away, nothing changes');
assert.equal(eraseLines([{ ...line, points: [[0, 0], [4, 0]] }], 2, 0, 10).length, 0, 'a line erased whole is gone');
assert.equal(LINE_KINDS.length, 7);

console.log('terrains, surroundings, the brush, fill and shapes, heights and contours, lines shaped and erased');
