import { cleanSpotComments, type SpotComment } from './spotComments';
/**
 * A world's canvases: open boards for planning a story (a frame per act, cards
 * as beats, arrows for cause and effect). Pure: what's on a board, how it's cleaned, and the geometry the board and
 * the agents' tools share (bounds, where an arrow meets what it joins, the arrow's path, what a frame holds, snapping,
 * a pen stroke's outline and thinning).
 *
 * A canvas is one world_items row (kind `canvas`). Its things are in drawing order; frames are always drawn first.
 */

import { TYPE_COLORS, type TypeColor } from './model';

export type CanvasKind = 'note' | 'text' | 'shape' | 'arrow' | 'stroke' | 'image' | 'frame' | 'embed';

interface Base {
  id: string;
  kind: CanvasKind;
  /** 0.1 to 1. */
  opacity?: number;
}
interface Boxed extends Base {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const NOTE_COLORS = ['#FFE58F', '#B7EB8F', '#91D5FF', '#FFADD2', '#D3ADF7', '#FFD8BF', '#E6E6E6'] as const;
export const INK_COLORS = ['#1F1A14', '#C0392B', '#1E6FD9', '#1E8E3E', '#8E44AD', '#E67E22', '#7F8C8D', '#FFFFFF'] as const;

export interface CanvasNote extends Boxed {
  kind: 'note';
  text: string;
  color: string;
}
export interface CanvasText extends Boxed {
  kind: 'text';
  /** A little HTML: paragraphs, a title, bold, italics and bullets. */
  html: string;
  color: string;
}
export const SHAPES = ['rect', 'ellipse', 'diamond'] as const;
export type ShapeKind = (typeof SHAPES)[number];
export interface CanvasShape extends Boxed {
  kind: 'shape';
  shape: ShapeKind;
  fill: string;
  stroke: string;
  text: string;
}
export interface ArrowEnd {
  /** The thing it's joined to (it follows it), or a spot on the board. */
  id?: string;
  x: number;
  y: number;
}
export interface CanvasArrow extends Base {
  kind: 'arrow';
  from: ArrowEnd;
  to: ArrowEnd;
  route: 'straight' | 'elbow' | 'curved';
  dash: 'solid' | 'dashed';
  color: string;
  label?: string;
}
export interface CanvasStroke extends Base {
  kind: 'stroke';
  /** [x, y, pressure 0–1], thinned. */
  points: [number, number, number][];
  color: string;
  /** Its width at full pressure. */
  size: number;
  tool: 'pen' | 'highlighter';
  dash: 'solid' | 'dashed' | 'sketch';
}
export interface CanvasImage extends Boxed {
  kind: 'image';
  fileId: string;
}
export interface CanvasFrame extends Boxed {
  kind: 'frame';
  title: string;
  tint: TypeColor;
}
export interface CanvasEmbed extends Boxed {
  kind: 'embed';
  /** A card, map, timeline, tree or story of the world, shown as it is now; or the world graph. */
  of: 'card' | 'map' | 'timeline' | 'tree' | 'story' | 'graph';
  refId?: string;
}

export type CanvasObject = CanvasNote | CanvasText | CanvasShape | CanvasArrow | CanvasStroke | CanvasImage | CanvasFrame | CanvasEmbed;

export interface WorldCanvas {
  id: string;
  worldId: string;
  kind: 'canvas';
  name: string;
  objects: CanvasObject[];
  /** Snapping to the grid and to other things' edges. */
  snap: boolean;
  /** Comments pinned to spots on the board. */
  comments?: SpotComment[];
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  by?: string;
}

export const CANVAS_LIMITS = { name: 120, objects: 2000, text: 4000, html: 12_000, points: 1500, coord: 1_000_000 } as const;
export const GRID = 8;

// ---- Cleaning -----------------------------------------------------------------------------------------------------------

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\u0000/g, '').slice(0, max) : '');
const isId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,80}$/.test(v);
const iso = (v: unknown, fallback: string) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : fallback);
const num = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);
const r1 = (n: number) => Math.round(n * 10) / 10;
const coord = (v: unknown) => r1(num(v, -CANVAS_LIMITS.coord, CANVAS_LIMITS.coord, 0));
const hex = (v: unknown, fallback: string) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toUpperCase() : fallback);
const opacity = (v: unknown) => (typeof v === 'number' && v < 1 ? { opacity: Math.round(num(v, 0.1, 1, 1) * 100) / 100 } : {});

/** HTML a text on the board may hold: paragraphs, a title, bold, italics, bullets; nothing else. */
export function cleanCanvasHtml(html: string): string {
  const allowed = new Set(['p', 'h3', 'b', 'strong', 'i', 'em', 'ul', 'li', 'br', 'div']);
  let out = html.replace(/\u0000/g, '').replace(/<!--[\s\S]*?-->/g, '');
  out = out.replace(/<\s*(script|style|iframe|object|embed)[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
  out = out.replace(/<\s*(\/?)\s*([a-zA-Z0-9]+)[^>]*>/g, (_all, close: string, tag: string) => {
    const t = tag.toLowerCase();
    if (!allowed.has(t)) return '';
    const name = t === 'strong' ? 'b' : t === 'em' ? 'i' : t === 'div' ? 'p' : t;
    return t === 'br' ? '<br>' : `<${close}${name}>`;
  });
  return out.slice(0, CANVAS_LIMITS.html);
}

function boxed(o: Record<string, unknown>): { x: number; y: number; w: number; h: number } {
  return { x: coord(o.x), y: coord(o.y), w: r1(num(o.w, 4, 20_000, 160)), h: r1(num(o.h, 4, 20_000, 120)) };
}

function end(v: unknown): ArrowEnd {
  const e = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return { ...(isId(e.id) ? { id: e.id } : {}), x: coord(e.x), y: coord(e.y) };
}

export function cleanObject(raw: unknown): CanvasObject | null {
  const o = raw as Record<string, unknown>;
  if (!o || typeof o !== 'object' || !isId(o.id)) return null;
  const base = { id: o.id, ...opacity(o.opacity) };
  switch (o.kind) {
    case 'note':
      return { ...base, kind: 'note', ...boxed(o), text: str(o.text, CANVAS_LIMITS.text), color: hex(o.color, NOTE_COLORS[0]) };
    case 'text':
      return { ...base, kind: 'text', ...boxed(o), html: cleanCanvasHtml(str(o.html, CANVAS_LIMITS.html * 2)), color: hex(o.color, INK_COLORS[0]) };
    case 'shape':
      return { ...base, kind: 'shape', ...boxed(o), shape: SHAPES.includes(o.shape as ShapeKind) ? (o.shape as ShapeKind) : 'rect', fill: hex(o.fill, '#FFFFFF'), stroke: hex(o.stroke, INK_COLORS[0]), text: str(o.text, CANVAS_LIMITS.text) };
    case 'arrow':
      return { ...base, kind: 'arrow', from: end(o.from), to: end(o.to), route: o.route === 'elbow' || o.route === 'curved' ? o.route : 'straight', dash: o.dash === 'dashed' ? 'dashed' : 'solid', color: hex(o.color, INK_COLORS[0]), ...(str(o.label, 120).trim() ? { label: str(o.label, 120).trim() } : {}) };
    case 'stroke': {
      const pts: [number, number, number][] = [];
      for (const p of Array.isArray(o.points) ? o.points : []) {
        if (!Array.isArray(p) || typeof p[0] !== 'number' || typeof p[1] !== 'number') continue;
        pts.push([coord(p[0]), coord(p[1]), Math.round(num(p[2], 0, 1, 0.5) * 100) / 100]);
      }
      if (pts.length < 2) return null;
      return { ...base, kind: 'stroke', points: pts.slice(0, CANVAS_LIMITS.points), color: hex(o.color, INK_COLORS[0]), size: r1(num(o.size, 1, 80, 4)), tool: o.tool === 'highlighter' ? 'highlighter' : 'pen', dash: o.dash === 'dashed' || o.dash === 'sketch' ? o.dash : 'solid' };
    }
    case 'image':
      return isId(o.fileId) ? { ...base, kind: 'image', ...boxed(o), fileId: o.fileId } : null;
    case 'frame':
      return { ...base, kind: 'frame', ...boxed(o), title: str(o.title, 120).trim() || 'Frame', tint: TYPE_COLORS.includes(o.tint as TypeColor) ? (o.tint as TypeColor) : 'blue' };
    case 'embed': {
      const of = ['card', 'map', 'timeline', 'tree', 'story', 'graph'].includes(String(o.of)) ? (o.of as CanvasEmbed['of']) : null;
      if (!of || (of !== 'graph' && !isId(o.refId))) return null;
      return { ...base, kind: 'embed', ...boxed(o), of, ...(of !== 'graph' ? { refId: o.refId as string } : {}) };
    }
    default:
      return null;
  }
}

export function cleanCanvas(raw: unknown): WorldCanvas | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const name = str(r.name, CANVAS_LIMITS.name).trim();
  if (!isId(r.id) || !isId(r.worldId) || !name) return null;
  const now = new Date().toISOString();
  const objects: CanvasObject[] = [];
  const seen = new Set<string>();
  for (const o of Array.isArray(r.objects) ? r.objects : []) {
    const clean = cleanObject(o);
    if (clean && !seen.has(clean.id)) {
      seen.add(clean.id);
      objects.push(clean);
    }
  }
  // An arrow joined to something that's gone keeps where it was.
  for (const o of objects) {
    if (o.kind !== 'arrow') continue;
    for (const k of ['from', 'to'] as const) if (o[k].id && !seen.has(o[k].id!)) o[k] = { x: o[k].x, y: o[k].y };
  }
  return {
    id: r.id,
    worldId: r.worldId,
    kind: 'canvas',
    name,
    objects: objects.slice(0, CANVAS_LIMITS.objects),
    snap: r.snap !== false,
    ...(cleanSpotComments(r.comments).length ? { comments: cleanSpotComments(r.comments) } : {}),
    createdAt: iso(r.createdAt, now),
    createdBy: str(r.createdBy, 80),
    updatedAt: iso(r.updatedAt, now),
    updatedBy: str(r.updatedBy, 80),
    ...(str(r.by, 80) ? { by: str(r.by, 80) } : {}),
  };
}

export function newCanvas(input: { id: string; worldId: string; name: string; by: string; at: string }): WorldCanvas {
  return { id: input.id, worldId: input.worldId, kind: 'canvas', name: input.name, objects: [], snap: true, createdAt: input.at, createdBy: input.by, updatedAt: input.at, updatedBy: input.by };
}

// ---- Geometry -----------------------------------------------------------------------------------------------------------

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export const isBoxed = (o: CanvasObject): o is CanvasObject & Box => 'w' in o && 'h' in o;

/** Where an arrow's end is: the middle of what it's joined to, else its own spot. */
export function endPoint(objects: Map<string, CanvasObject>, e: ArrowEnd): { x: number; y: number } {
  const o = e.id ? objects.get(e.id) : undefined;
  if (o && isBoxed(o)) return { x: o.x + o.w / 2, y: o.y + o.h / 2 };
  return { x: e.x, y: e.y };
}

/** Where the line from a box's middle towards (tx, ty) leaves the box. */
export function edgePoint(b: Box, tx: number, ty: number): { x: number; y: number } {
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const dx = tx - cx;
  const dy = ty - cy;
  if (!dx && !dy) return { x: cx, y: cy };
  const sx = dx ? b.w / 2 / Math.abs(dx) : Infinity;
  const sy = dy ? b.h / 2 / Math.abs(dy) : Infinity;
  const s = Math.min(sx, sy);
  return { x: cx + dx * s, y: cy + dy * s };
}

/** An arrow's path (SVG), its two ends at the edges of what it joins, and the middle (for its label). */
export function arrowPath(objects: Map<string, CanvasObject>, a: CanvasArrow): { d: string; start: { x: number; y: number }; end: { x: number; y: number }; mid: { x: number; y: number }; angle: number } {
  const fromBox = a.from.id ? objects.get(a.from.id) : undefined;
  const toBox = a.to.id ? objects.get(a.to.id) : undefined;
  let p1 = endPoint(objects, a.from);
  let p2 = endPoint(objects, a.to);
  if (a.route === 'elbow') {
    // Out horizontally, along, and in horizontally.
    const mx = (p1.x + p2.x) / 2;
    if (fromBox && isBoxed(fromBox)) p1 = edgePoint(fromBox, mx, p1.y);
    if (toBox && isBoxed(toBox)) p2 = edgePoint(toBox, mx, p2.y);
    const mid = { x: mx, y: (p1.y + p2.y) / 2 };
    return { d: `M${p1.x} ${p1.y} H${mx} V${p2.y} H${p2.x}`, start: p1, end: p2, mid, angle: p2.x >= mx ? 0 : Math.PI };
  }
  const q1 = fromBox && isBoxed(fromBox) ? edgePoint(fromBox, p2.x, p2.y) : p1;
  const q2 = toBox && isBoxed(toBox) ? edgePoint(toBox, p1.x, p1.y) : p2;
  if (a.route === 'curved') {
    const dx = q2.x - q1.x;
    const dy = q2.y - q1.y;
    const c = { x: (q1.x + q2.x) / 2 - dy * 0.25, y: (q1.y + q2.y) / 2 + dx * 0.25 };
    const mid = { x: (q1.x + 2 * c.x + q2.x) / 4, y: (q1.y + 2 * c.y + q2.y) / 4 };
    return { d: `M${q1.x} ${q1.y} Q${c.x} ${c.y} ${q2.x} ${q2.y}`, start: q1, end: q2, mid, angle: Math.atan2(q2.y - c.y, q2.x - c.x) };
  }
  return { d: `M${q1.x} ${q1.y} L${q2.x} ${q2.y}`, start: q1, end: q2, mid: { x: (q1.x + q2.x) / 2, y: (q1.y + q2.y) / 2 }, angle: Math.atan2(q2.y - q1.y, q2.x - q1.x) };
}

/** Anything's bounds on the board. */
export function boundsOf(objects: Map<string, CanvasObject>, o: CanvasObject): Box {
  if (isBoxed(o)) return { x: o.x, y: o.y, w: o.w, h: o.h };
  if (o.kind === 'stroke') {
    const xs = o.points.map((p) => p[0]);
    const ys = o.points.map((p) => p[1]);
    const pad = o.size / 2;
    return { x: Math.min(...xs) - pad, y: Math.min(...ys) - pad, w: Math.max(...xs) - Math.min(...xs) + pad * 2, h: Math.max(...ys) - Math.min(...ys) + pad * 2 };
  }
  const a = endPoint(objects, o.from);
  const b = endPoint(objects, o.to);
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x) || 1, h: Math.abs(a.y - b.y) || 1 };
}

export const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
export const inside = (a: Box, b: Box) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;

/** What a frame holds: everything (but other frames) wholly inside it. Moving a frame moves them with it. */
export function inFrame(c: Pick<WorldCanvas, 'objects'>, frameId: string): string[] {
  const all = new Map(c.objects.map((o) => [o.id, o]));
  const f = all.get(frameId);
  if (!f || f.kind !== 'frame') return [];
  return c.objects.filter((o) => o.id !== frameId && o.kind !== 'frame' && o.kind !== 'arrow' && inside(boundsOf(all, o), f)).map((o) => o.id);
}

/** Moves things (and what frames among them hold) by an offset. Arrows joined to them follow by themselves. */
export function moveObjects(c: WorldCanvas, ids: string[], dx: number, dy: number): WorldCanvas {
  const move = new Set(ids);
  for (const id of ids) for (const held of inFrame(c, id)) move.add(held);
  return {
    ...c,
    objects: c.objects.map((o) => {
      if (!move.has(o.id)) return o;
      if (isBoxed(o)) return { ...o, x: r1(o.x + dx), y: r1(o.y + dy) };
      if (o.kind === 'stroke') return { ...o, points: o.points.map(([x, y, p]) => [r1(x + dx), r1(y + dy), p] as [number, number, number]) };
      return { ...o, from: o.from.id ? o.from : { x: r1(o.from.x + dx), y: r1(o.from.y + dy) }, to: o.to.id ? o.to : { x: r1(o.to.x + dx), y: r1(o.to.y + dy) } };
    }),
  };
}

/** Removes things; arrows joined to them go too. */
export function removeObjects(c: WorldCanvas, ids: string[]): WorldCanvas {
  const gone = new Set(ids);
  return { ...c, objects: c.objects.filter((o) => !gone.has(o.id) && !(o.kind === 'arrow' && ((o.from.id && gone.has(o.from.id)) || (o.to.id && gone.has(o.to.id))))) };
}

export function reorder(c: WorldCanvas, ids: string[], where: 'front' | 'back'): WorldCanvas {
  const pick = new Set(ids);
  const moved = c.objects.filter((o) => pick.has(o.id));
  const rest = c.objects.filter((o) => !pick.has(o.id));
  return { ...c, objects: where === 'front' ? [...rest, ...moved] : [...moved, ...rest] };
}

/** Drawing order: frames first (behind everything), then the rest as they're kept. */
export const drawOrder = (objects: CanvasObject[]) => [...objects.filter((o) => o.kind === 'frame'), ...objects.filter((o) => o.kind !== 'frame')];

/**
 * Where a box being moved snaps: to the grid, or to another thing's edge or middle within `reach` (screen pixels
 * already divided by the zoom). Answers the offset to add.
 */
export function snapOffset(moving: Box, others: Box[], reach: number): { dx: number; dy: number; guides: { x?: number; y?: number } } {
  let best = { dx: 0, dy: 0, guides: {} as { x?: number; y?: number } };
  const xs = [moving.x, moving.x + moving.w / 2, moving.x + moving.w];
  const ys = [moving.y, moving.y + moving.h / 2, moving.y + moving.h];
  let bx = reach + 1;
  let by = reach + 1;
  for (const o of others) {
    for (const tx of [o.x, o.x + o.w / 2, o.x + o.w]) {
      for (const sx of xs) {
        const d = tx - sx;
        if (Math.abs(d) < Math.abs(bx)) {
          bx = d;
          best = { ...best, dx: d, guides: { ...best.guides, x: tx } };
        }
      }
    }
    for (const ty of [o.y, o.y + o.h / 2, o.y + o.h]) {
      for (const sy of ys) {
        const d = ty - sy;
        if (Math.abs(d) < Math.abs(by)) {
          by = d;
          best = { ...best, dy: d, guides: { ...best.guides, y: ty } };
        }
      }
    }
  }
  if (Math.abs(bx) > reach) {
    best.dx = Math.round(moving.x / GRID) * GRID - moving.x;
    delete best.guides.x;
  }
  if (Math.abs(by) > reach) {
    best.dy = Math.round(moving.y / GRID) * GRID - moving.y;
    delete best.guides.y;
  }
  return best;
}

// ---- Pen strokes ------------------------------------------------------------------------------------------------------

/** Fewer points along the same line (Ramer–Douglas–Peucker), within `tolerance`. */
export function thin(points: [number, number, number][], tolerance = 0.8): [number, number, number][] {
  if (points.length <= 2) return points;
  const keep = new Array<boolean>(points.length).fill(false);
  keep[0] = keep[points.length - 1] = true;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = points[a]!;
    const [bx, by] = points[b]!;
    let far = -1;
    let dist = tolerance;
    for (let i = a + 1; i < b; i += 1) {
      const [px, py] = points[i]!;
      const len = Math.hypot(bx - ax, by - ay) || 1;
      const d = Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / len;
      if (d > dist) {
        dist = d;
        far = i;
      }
    }
    if (far > 0) {
      keep[far] = true;
      stack.push([a, far], [far, b]);
    }
  }
  return points.filter((_p, i) => keep[i]);
}

/**
 * A stroke's outline as a filled SVG path: as wide as `size` at full pressure (a pen narrows with less, a
 * highlighter doesn't), smoothed through the middles of its points.
 */
export function strokeOutline(s: Pick<CanvasStroke, 'points' | 'size' | 'tool'>): string {
  const pts = s.points;
  if (pts.length < 2) return '';
  const width = (p: number) => (s.tool === 'highlighter' ? s.size : s.size * (0.35 + 0.65 * p));
  const left: [number, number][] = [];
  const right: [number, number][] = [];
  for (let i = 0; i < pts.length; i += 1) {
    const prev = pts[Math.max(0, i - 1)]!;
    const next = pts[Math.min(pts.length - 1, i + 1)]!;
    let nx = -(next[1] - prev[1]);
    let ny = next[0] - prev[0];
    const len = Math.hypot(nx, ny) || 1;
    nx /= len;
    ny /= len;
    const w = width(pts[i]![2]) / 2;
    left.push([pts[i]![0] + nx * w, pts[i]![1] + ny * w]);
    right.push([pts[i]![0] - nx * w, pts[i]![1] - ny * w]);
  }
  const smooth = (line: [number, number][]) => line.slice(1).map((p, i) => {
    const m = [(line[i]![0] + p[0]) / 2, (line[i]![1] + p[1]) / 2];
    return `Q${r1(line[i]![0])} ${r1(line[i]![1])} ${r1(m[0]!)} ${r1(m[1]!)}`;
  });
  const back = [...right].reverse();
  const r = width(pts[pts.length - 1]![2]) / 2;
  const r0 = width(pts[0]![2]) / 2;
  return `M${r1(left[0]![0])} ${r1(left[0]![1])} ${smooth(left).join(' ')} L${r1(left[left.length - 1]![0])} ${r1(left[left.length - 1]![1])} A${r1(r)} ${r1(r)} 0 0 1 ${r1(back[0]![0])} ${r1(back[0]![1])} ${smooth(back).join(' ')} L${r1(back[back.length - 1]![0])} ${r1(back[back.length - 1]![1])} A${r1(r0)} ${r1(r0)} 0 0 1 ${r1(left[0]![0])} ${r1(left[0]![1])} Z`;
}

/** A stroke as a line through its points (dashed and sketched strokes are drawn as lines, not outlines). */
export function strokeLine(s: Pick<CanvasStroke, 'points'>): string {
  const p = s.points;
  return `M${p[0]![0]} ${p[0]![1]} ${p
    .slice(1)
    .map((q, i) => `Q${p[i]![0]} ${p[i]![1]} ${(p[i]![0] + q[0]) / 2} ${(p[i]![1] + q[1]) / 2}`)
    .join(' ')} L${p[p.length - 1]![0]} ${p[p.length - 1]![1]}`;
}

// ---- Reading a board -------------------------------------------------------------------------------------------------

/** Where a world's card, map, timeline or tree is placed on its canvases. */
export function canvasesWith(canvases: WorldCanvas[], refId: string): WorldCanvas[] {
  return canvases.filter((c) => c.objects.some((o) => o.kind === 'embed' && o.refId === refId));
}

/** A spot to put something new that doesn't cover what's there: to the right of everything in a frame, or of the board. */
export function freeSpotIn(c: WorldCanvas, w: number, h: number, frameId?: string): { x: number; y: number } {
  const all = new Map(c.objects.map((o) => [o.id, o]));
  const frame = frameId ? all.get(frameId) : undefined;
  if (frame && frame.kind === 'frame') {
    const held = inFrame(c, frame.id).map((id) => boundsOf(all, all.get(id)!));
    const pad = 24;
    for (let row = 0; row < 40; row += 1) {
      for (let col = 0; col < 40; col += 1) {
        const box = { x: frame.x + pad + col * (w + pad), y: frame.y + 48 + row * (h + pad), w, h };
        if (box.x + w > frame.x + frame.w - pad) break;
        if (!held.some((b) => overlaps(b, box))) return { x: box.x, y: box.y };
      }
    }
    return { x: frame.x + pad, y: frame.y + frame.h + pad };
  }
  if (!c.objects.length) return { x: 0, y: 0 };
  const bounds = c.objects.map((o) => boundsOf(all, o));
  return { x: Math.round((Math.max(...bounds.map((b) => b.x + b.w)) + 48) / GRID) * GRID, y: Math.round(Math.min(...bounds.map((b) => b.y)) / GRID) * GRID };
}

// ---- Starting a canvas ------------------------------------------------------------------------------------------------

export const CANVAS_STARTS = ['blank', 'acts', 'web'] as const;
export type CanvasStart = (typeof CANVAS_STARTS)[number];
export const START_NAMES: Record<CanvasStart, { name: string; says: string }> = {
  blank: { name: 'Blank', says: 'An empty board.' },
  acts: { name: 'Three acts', says: 'A frame for each act, to fill with scenes and the cards they’re about.' },
  web: { name: 'A web of people', says: 'Someone in the middle and the people around them, joined by arrows to name.' },
};

/** What a canvas starts with. `id` makes each new thing's id. */
export function starterObjects(start: CanvasStart, id: (prefix: string) => string): CanvasObject[] {
  if (start === 'acts') {
    const tints: TypeColor[] = ['indigo', 'amber', 'rose'];
    return ['Act I · The setup', 'Act II · The confrontation', 'Act III · The resolution'].map((title, i) => ({ id: id('frame'), kind: 'frame', x: i * 560, y: 0, w: 520, h: 640, title, tint: tints[i]! }));
  }
  if (start === 'web') {
    const middle: CanvasNote = { id: id('note'), kind: 'note', x: -100, y: -80, w: 200, h: 160, text: 'Who is it about?', color: NOTE_COLORS[0] };
    const around = Array.from({ length: 6 }, (_, i): CanvasNote => {
      const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
      return { id: id('note'), kind: 'note', x: Math.round((Math.cos(a) * 380 - 90) / GRID) * GRID, y: Math.round((Math.sin(a) * 290 - 70) / GRID) * GRID, w: 180, h: 140, text: '', color: NOTE_COLORS[(i % 5) + 1]! };
    });
    const arrows = around.map((n): CanvasArrow => ({ id: id('arrow'), kind: 'arrow', from: { id: middle.id, x: 0, y: 0 }, to: { id: n.id, x: n.x + n.w / 2, y: n.y + n.h / 2 }, route: 'straight', dash: 'solid', color: INK_COLORS[0] }));
    return [middle, ...around, ...arrows];
  }
  return [];
}

/** Copies of things with new ids (arrows between copied things join the copies), moved by an offset. */
export function copiesOf(objects: CanvasObject[], id: (prefix: string) => string, dx: number, dy: number): CanvasObject[] {
  const ids = new Map(objects.map((o) => [o.id, id(o.kind)]));
  const shift = (e: ArrowEnd): ArrowEnd => (e.id && ids.has(e.id) ? { id: ids.get(e.id)!, x: e.x + dx, y: e.y + dy } : e.id ? e : { x: e.x + dx, y: e.y + dy });
  return objects.map((o) => {
    const nid = ids.get(o.id)!;
    if (isBoxed(o)) return { ...o, id: nid, x: r1(o.x + dx), y: r1(o.y + dy) };
    if (o.kind === 'stroke') return { ...o, id: nid, points: o.points.map(([x, y, p]) => [r1(x + dx), r1(y + dy), p] as [number, number, number]) };
    return { ...o, id: nid, from: shift(o.from), to: shift(o.to) };
  });
}

/** Changes things by id. */
export const changeObjects = (c: WorldCanvas, ids: string[], change: (o: CanvasObject) => CanvasObject): WorldCanvas => {
  const pick = new Set(ids);
  return { ...c, objects: c.objects.map((o) => (pick.has(o.id) ? change(o) : o)) };
};

/** The box of several things together. */
export function unionOf(boxes: Box[]): Box | null {
  if (!boxes.length) return null;
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

/** What a canvas holds, in words (for lists and agents). */
export function canvasSummary(c: Pick<WorldCanvas, 'objects'>): string {
  const count = (k: CanvasKind) => c.objects.filter((o) => o.kind === k).length;
  const parts: string[] = [];
  const say = (n: number, one: string, many: string) => n && parts.push(`${n} ${n === 1 ? one : many}`);
  say(count('frame'), 'frame', 'frames');
  say(count('note'), 'note', 'notes');
  say(count('embed'), 'thing from the world', 'things from the world');
  say(count('arrow'), 'arrow', 'arrows');
  say(count('text') + count('shape'), 'text or shape', 'texts and shapes');
  say(count('image'), 'picture', 'pictures');
  say(count('stroke'), 'drawing', 'drawings');
  return parts.join(' · ') || 'Empty';
}
