import assert from 'node:assert/strict';
import {
  arrowPath,
  boundsOf,
  canvasSummary,
  canvasesWith,
  changeObjects,
  cleanCanvas,
  cleanCanvasHtml,
  copiesOf,
  drawOrder,
  edgePoint,
  freeSpotIn,
  GRID,
  inFrame,
  moveObjects,
  newCanvas,
  overlaps,
  removeObjects,
  reorder,
  snapOffset,
  starterObjects,
  strokeLine,
  strokeOutline,
  thin,
  unionOf,
  type CanvasArrow,
  type CanvasObject,
  type WorldCanvas,
} from 'WORLDS/canvas';
import { cleanItem } from 'WORLDS/items';

let n = 0;
const id = (p: string) => `${p}-${++n}`;
const base = newCanvas({ id: 'canvas-1', worldId: 'world-1', name: 'Book two', by: 'author', at: '2026-11-24T10:00:00.000Z' });

// ---- Cleaning ----
const raw = {
  ...base,
  objects: [
    { id: 'f1', kind: 'frame', x: 0, y: 0, w: 600, h: 400, title: '  ', tint: 'nope' },
    { id: 'n1', kind: 'note', x: 40, y: 60, w: 200, h: 160, text: 'Mira leaves\u0000 home', color: '#ffe58f' },
    { id: 'n2', kind: 'note', x: 700, y: 60, w: 200, h: 160, text: 'The storm', color: 'red' },
    { id: 'a1', kind: 'arrow', from: { id: 'n1', x: 0, y: 0 }, to: { id: 'gone', x: 5, y: 6 }, route: 'zigzag', dash: 'solid', color: '#000000' },
    { id: 't1', kind: 'text', x: 0, y: 500, w: 300, h: 40, html: '<h3 onclick="x()">Act I</h3><script>alert(1)</script><p>Begins <strong>here</strong> <a href="javascript:x">link</a></p>', color: '#1F1A14' },
    { id: 's1', kind: 'stroke', points: [[0, 0, 0.5]], color: '#1F1A14', size: 4, tool: 'pen', dash: 'solid' },
    { id: 'e1', kind: 'embed', of: 'card', x: 0, y: 0, w: 10, h: 10 },
    { id: 'e2', kind: 'embed', of: 'graph', x: 0, y: 0, w: 400, h: 300 },
    { id: 'n1', kind: 'note', x: 0, y: 0, w: 10, h: 10, text: 'a second n1', color: '#FFE58F' },
    { id: 'x1', kind: 'video', x: 0, y: 0 },
  ],
};
const clean = cleanCanvas(raw)!;
assert.ok(clean, 'a canvas cleans');
assert.deepEqual(clean.objects.map((o) => o.id), ['f1', 'n1', 'n2', 'a1', 't1', 'e2'], 'a stroke of one point, an embed with nothing to show, a second id and unknown kinds are dropped');
const f1 = clean.objects[0]!;
assert.equal(f1.kind === 'frame' && f1.title, 'Frame', 'a frame without a title is called Frame');
assert.equal(f1.kind === 'frame' && f1.tint, 'blue');
const n1 = clean.objects[1]!;
assert.equal(n1.kind === 'note' && n1.text, 'Mira leaves home', 'NUL taken out');
assert.equal(n1.kind === 'note' && n1.color, '#FFE58F', 'colours upper-cased');
assert.equal(clean.objects[2]!.kind === 'note' && (clean.objects[2] as { color: string }).color, '#FFE58F', 'a colour that isn’t one falls back');
const a1 = clean.objects[3] as CanvasArrow;
assert.equal(a1.route, 'straight');
assert.deepEqual(a1.to, { x: 5, y: 6 }, 'an arrow joined to something gone keeps its spot');
const t1 = clean.objects[4]!;
assert.equal(t1.kind === 'text' && t1.html, '<h3>Act I</h3><p>Begins <b>here</b> link</p>', 'a text keeps only paragraphs, titles, bold and italics');
assert.equal(cleanCanvasHtml('<ul><li>One</li></ul><img src=x onerror=y>'), '<ul><li>One</li></ul>');
assert.equal(cleanCanvas({ ...base, name: '' }), null, 'a canvas needs a name');
assert.equal(cleanItem({ ...base })?.kind, 'canvas', 'a canvas is one of a world’s items');

// ---- Geometry ----
const board: WorldCanvas = {
  ...base,
  objects: [
    { id: 'act1', kind: 'frame', x: 0, y: 0, w: 520, h: 640, title: 'Act I', tint: 'indigo' },
    { id: 'n1', kind: 'note', x: 24, y: 48, w: 200, h: 160, text: 'Leaves home', color: '#FFE58F' },
    { id: 'n2', kind: 'note', x: 260, y: 48, w: 200, h: 160, text: 'Meets Tam', color: '#FFE58F' },
    { id: 'n3', kind: 'note', x: 800, y: 48, w: 200, h: 160, text: 'Outside', color: '#B7EB8F' },
    { id: 'a', kind: 'arrow', from: { id: 'n1', x: 0, y: 0 }, to: { id: 'n3', x: 0, y: 0 }, route: 'straight', dash: 'solid', color: '#1F1A14' },
    { id: 'e', kind: 'embed', of: 'card', refId: 'card-mira', x: 24, y: 300, w: 260, h: 104 },
  ],
};
const all = new Map(board.objects.map((o) => [o.id, o]));
assert.deepEqual(edgePoint({ x: 0, y: 0, w: 100, h: 50 }, 200, 25), { x: 100, y: 25 }, 'a line leaves a box at its edge');
const g = arrowPath(all, board.objects[4] as CanvasArrow);
assert.deepEqual(g.start, { x: 224, y: 128 }, 'an arrow starts at the edge of what it joins');
assert.deepEqual(g.end, { x: 800, y: 128 });
assert.equal(g.angle, 0);
const elbow = arrowPath(all, { ...(board.objects[4] as CanvasArrow), route: 'elbow' });
assert.match(elbow.d, /^M224 128 H512 V128 H800$/, 'an elbow goes out, along and in');
const curved = arrowPath(all, { ...(board.objects[4] as CanvasArrow), route: 'curved' });
assert.match(curved.d, /^M224 128 Q/, 'a curve bends between the edges');
assert.deepEqual(inFrame(board, 'act1').sort(), ['e', 'n1', 'n2'], 'a frame holds what’s wholly in it (not arrows, not what’s outside)');
const moved = moveObjects(board, ['act1'], 100, 10);
assert.equal((moved.objects.find((o) => o.id === 'n2') as { x: number }).x, 360, 'moving a frame moves what it holds');
assert.equal((moved.objects.find((o) => o.id === 'n3') as { x: number }).x, 800, 'and nothing else');
assert.equal(arrowPath(new Map(moved.objects.map((o) => [o.id, o])), moved.objects[4] as CanvasArrow).start.x, 324, 'arrows follow what they join (it leaves the moved note’s right edge)');
const loose = moveObjects({ ...board, objects: [{ id: 'free', kind: 'arrow', from: { x: 0, y: 0 }, to: { id: 'n1', x: 0, y: 0 }, route: 'straight', dash: 'solid', color: '#1F1A14' }, ...board.objects] }, ['free'], 5, 5);
assert.deepEqual((loose.objects[0] as CanvasArrow).from, { x: 5, y: 5 }, 'a free end moves, a joined one stays joined');
assert.deepEqual(removeObjects(board, ['n1']).objects.map((o) => o.id), ['act1', 'n2', 'n3', 'e'], 'arrows go with what they join');
assert.deepEqual(reorder(board, ['n1'], 'front').objects.at(-1)!.id, 'n1');
assert.deepEqual(reorder(board, ['e'], 'back').objects[0]!.id, 'e');
assert.equal(drawOrder(reorder(board, ['act1'], 'front').objects)[0]!.id, 'act1', 'frames are always drawn first');
assert.deepEqual(boundsOf(all, { id: 's', kind: 'stroke', points: [[0, 0, 1], [10, 20, 1]], color: '#1F1A14', size: 4, tool: 'pen', dash: 'solid' }), { x: -2, y: -2, w: 14, h: 24 });
assert.ok(overlaps({ x: 0, y: 0, w: 10, h: 10 }, { x: 9, y: 9, w: 5, h: 5 }));
assert.ok(!overlaps({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 5, h: 5 }), 'touching isn’t overlapping');
assert.deepEqual(unionOf([{ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: -5, w: 5, h: 5 }]), { x: 0, y: -5, w: 25, h: 15 });

// Snapping: to another thing's edge within reach, else to the grid.
const near = snapOffset({ x: 203, y: 51, w: 100, h: 50 }, [{ x: 0, y: 48, w: 200, h: 160 }], 6);
assert.deepEqual([near.dx, near.dy], [-3, -3], 'its left edge snaps to the other’s right, its top to the other’s top');
assert.deepEqual(near.guides, { x: 200, y: 48 }, 'with a guide where it snapped');
const free = snapOffset({ x: 1003, y: 1013, w: 100, h: 50 }, [{ x: 0, y: 0, w: 200, h: 160 }], 6);
assert.deepEqual([free.dx, free.dy, free.guides], [1000 - 1003, 1016 - 1013, {}], `far from everything it snaps to the ${GRID}-unit grid`);

// Free spots.
const spot = freeSpotIn(board, 200, 160, 'act1');
assert.ok(spot.x >= 0 && spot.x + 200 <= 520 && spot.y >= 48, 'a free spot in a frame is inside it');
assert.ok(![...all.values()].filter((o) => inFrame(board, 'act1').includes(o.id)).some((o) => overlaps(boundsOf(all, o), { ...spot, w: 200, h: 160 })), 'and covers nothing it holds');
const outside = freeSpotIn(board, 100, 100);
assert.ok(outside.x >= 1000 + 48, 'outside frames, to the right of everything');
assert.deepEqual(freeSpotIn(base, 100, 100), { x: 0, y: 0 }, 'an empty board starts in the middle');

// ---- Pen strokes ----
const line: [number, number, number][] = Array.from({ length: 50 }, (_, i) => [i, i * 0.5 + (i % 2 ? 0.1 : -0.1), 0.5]);
assert.ok(thin(line, 0.8).length <= 4, 'a nearly straight line thins to a few points');
const bend: [number, number, number][] = [[0, 0, 1], [10, 0, 1], [20, 0, 1], [20, 10, 1], [20, 20, 1]];
assert.deepEqual(thin(bend, 0.5).map((p) => [p[0], p[1]]), [[0, 0], [20, 0], [20, 20]], 'a corner is kept');
const outline = strokeOutline({ points: bend, size: 6, tool: 'pen' });
assert.match(outline, /^M[-\d. ]+ Q.* A3 3 0 0 1 .* Z$/, 'a stroke’s outline is a closed path with round ends');
assert.match(strokeLine({ points: bend }), /^M0 0 Q/);

// ---- Starting, copying, reading ----
const acts = starterObjects('acts', id);
assert.deepEqual(acts.map((o) => o.kind === 'frame' && o.title), ['Act I · The setup', 'Act II · The confrontation', 'Act III · The resolution']);
const web = starterObjects('web', id);
assert.equal(web.filter((o) => o.kind === 'note').length, 7);
assert.equal(web.filter((o) => o.kind === 'arrow').length, 6, 'the middle joined to each');
assert.ok(cleanCanvas({ ...base, objects: web })!.objects.length === 13, 'a starter board cleans whole');
const copies = copiesOf(board.objects.filter((o) => ['n1', 'n3', 'a'].includes(o.id)), id, 24, 24);
const copyArrow = copies.find((o) => o.kind === 'arrow') as CanvasArrow;
const copyIds = copies.map((o) => o.id);
assert.ok(copyIds.every((x) => !all.has(x)), 'copies get new ids');
assert.ok(copyIds.includes(copyArrow.from.id!) && copyIds.includes(copyArrow.to.id!), 'a copied arrow joins the copies');
const half = copiesOf(board.objects.filter((o) => ['n1', 'a'].includes(o.id)), id, 0, 0);
assert.equal((half.find((o) => o.kind === 'arrow') as CanvasArrow).to.id, 'n3', 'an arrow to something not copied still points at it');
assert.equal((changeObjects(board, ['n1'], (o) => ({ ...o, text: 'Runs away' }) as CanvasObject).objects[1] as { text: string }).text, 'Runs away');
assert.equal(canvasSummary(board), '1 frame · 3 notes · 1 thing from the world · 1 arrow');
assert.equal(canvasSummary(base), 'Empty');
assert.deepEqual(canvasesWith([board, base], 'card-mira').map((c) => c.id), ['canvas-1'], 'where a card is placed');

console.log('canvas rules: ok');
