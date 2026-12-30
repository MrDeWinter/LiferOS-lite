import * as M from './maps';
import type { RingStep, WorldMap, XY } from './maps';

/**
 * Painting a nation or a province: brush strokes on a painted map become a cell mask, kept to the land
 * and off the nations (or provinces) already there, then traced into a ring of corners. Corners that fall on a
 * neighbour's corners or edges become theirs, so the new region shares the border it was painted up to. Pure.
 */

export interface TraceGrid {
  cols: number;
  rows: number;
  /** A cell's size in the picture's pixels. */
  cell: number;
}

export interface PaintStroke {
  points: XY[];
  /** The brush's radius, in the picture's pixels. */
  radius: number;
  erase?: boolean;
}

/** A grid of cells about `most` across at most, for a picture `width` by `height`. */
export function traceGridFor(width: number, height: number, most = 512): TraceGrid {
  const cell = Math.max(1, Math.ceil(Math.max(width, height) / most));
  return { cols: Math.ceil(width / cell), rows: Math.ceil(height / cell), cell };
}

/** Cells whose middles are inside a ring (scanlines, even-odd). */
export function rasterRing(ring: XY[], g: TraceGrid, into: Uint8Array = new Uint8Array(g.cols * g.rows), value = 1): Uint8Array {
  if (ring.length < 3) return into;
  for (let y = 0; y < g.rows; y += 1) {
    const cy = (y + 0.5) * g.cell;
    const xs: number[] = [];
    for (let i = 0; i < ring.length; i += 1) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      if ((a.y <= cy && b.y > cy) || (b.y <= cy && a.y > cy)) xs.push(a.x + ((cy - a.y) / (b.y - a.y)) * (b.x - a.x));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const x0 = Math.max(0, Math.ceil(xs[k]! / g.cell - 0.5));
      const x1 = Math.min(g.cols - 1, Math.floor(xs[k + 1]! / g.cell - 0.5));
      for (let x = x0; x <= x1; x += 1) into[y * g.cols + x] = value;
    }
  }
  return into;
}

/** The cells the strokes cover (erasing strokes take cells away), in order. */
export function paintMask(strokes: PaintStroke[], g: TraceGrid, into: Uint8Array = new Uint8Array(g.cols * g.rows)): Uint8Array {
  for (const s of strokes) {
    const r = s.radius / g.cell;
    const pts = s.points.map((p) => ({ x: p.x / g.cell, y: p.y / g.cell }));
    const dabs: XY[] = [];
    for (let i = 0; i < pts.length; i += 1) {
      const a = pts[i]!;
      const b = pts[i + 1];
      dabs.push(a);
      if (!b) break;
      const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / Math.max(0.5, r / 2));
      for (let k = 1; k < steps; k += 1) dabs.push({ x: a.x + ((b.x - a.x) * k) / steps, y: a.y + ((b.y - a.y) * k) / steps });
    }
    for (const d of dabs) {
      for (let y = Math.max(0, Math.floor(d.y - r)); y <= Math.min(g.rows - 1, Math.ceil(d.y + r)); y += 1)
        for (let x = Math.max(0, Math.floor(d.x - r)); x <= Math.min(g.cols - 1, Math.ceil(d.x + r)); x += 1)
          if ((x + 0.5 - d.x) ** 2 + (y + 0.5 - d.y) ** 2 <= r * r) into[y * g.cols + x] = s.erase ? 0 : 1;
    }
  }
  return into;
}

/** The largest piece of a mask, its holes filled and its corner-only touches joined. */
export function mainPiece(mask: Uint8Array, g: TraceGrid): Uint8Array {
  const { cols, rows } = g;
  const label = new Int32Array(cols * rows).fill(-1);
  let best = -1;
  let bestSize = 0;
  const queue = new Int32Array(cols * rows);
  let piece = 0;
  for (let i = 0; i < mask.length; i += 1) {
    if (!mask[i] || label[i] !== -1) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    label[i] = piece;
    while (head < tail) {
      const c = queue[head++]!;
      const x = c % cols;
      const y = (c - x) / cols;
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const n = ny * cols + nx;
        if (mask[n] && label[n] === -1) {
          label[n] = piece;
          queue[tail++] = n;
        }
      }
    }
    if (tail > bestSize) {
      bestSize = tail;
      best = piece;
    }
    piece += 1;
  }
  const out = new Uint8Array(cols * rows);
  if (best < 0) return out;
  for (let i = 0; i < out.length; i += 1) if (label[i] === best) out[i] = 1;
  // Holes: whatever the outside can't reach is filled.
  const outside = new Uint8Array(cols * rows);
  let head = 0;
  let tail = 0;
  const seed = (x: number, y: number) => {
    const n = y * cols + x;
    if (!out[n] && !outside[n]) {
      outside[n] = 1;
      queue[tail++] = n;
    }
  };
  for (let x = 0; x < cols; x += 1) {
    seed(x, 0);
    seed(x, rows - 1);
  }
  for (let y = 0; y < rows; y += 1) {
    seed(0, y);
    seed(cols - 1, y);
  }
  while (head < tail) {
    const c = queue[head++]!;
    const x = c % cols;
    const y = (c - x) / cols;
    if (x > 0) seed(x - 1, y);
    if (x < cols - 1) seed(x + 1, y);
    if (y > 0) seed(x, y - 1);
    if (y < rows - 1) seed(x, y + 1);
  }
  for (let i = 0; i < out.length; i += 1) if (!outside[i]) out[i] = 1;
  // Two cells touching only at a corner: the gap is filled, so the outline never crosses itself.
  for (let changed = true, round = 0; changed && round < 8; round += 1) {
    changed = false;
    for (let y = 0; y + 1 < rows; y += 1)
      for (let x = 0; x + 1 < cols; x += 1) {
        const a = out[y * cols + x]!;
        const b = out[y * cols + x + 1]!;
        const c = out[(y + 1) * cols + x]!;
        const d = out[(y + 1) * cols + x + 1]!;
        if (a && d && !b && !c) {
          out[y * cols + x + 1] = 1;
          changed = true;
        } else if (b && c && !a && !d) {
          out[y * cols + x] = 1;
          changed = true;
        }
      }
  }
  return out;
}

/** The outline of a filled piece, along the cells' edges, in grid units. */
export function outline(piece: Uint8Array, g: TraceGrid): XY[] | null {
  const { cols, rows } = g;
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < cols && y < rows && piece[y * cols + x] === 1;
  // Each edge with the piece on its right, from one corner to the next (corners as y * (cols + 1) + x).
  const nextOf = new Map<number, number>();
  const K = cols + 1;
  for (let y = 0; y < rows; y += 1)
    for (let x = 0; x < cols; x += 1) {
      if (!at(x, y)) continue;
      if (!at(x, y - 1)) nextOf.set(y * K + x, y * K + x + 1);
      if (!at(x + 1, y)) nextOf.set(y * K + x + 1, (y + 1) * K + x + 1);
      if (!at(x, y + 1)) nextOf.set((y + 1) * K + x + 1, (y + 1) * K + x);
      if (!at(x - 1, y)) nextOf.set((y + 1) * K + x, y * K + x);
    }
  if (!nextOf.size) return null;
  const start = Math.min(...nextOf.keys());
  const ring: XY[] = [];
  let c = start;
  for (let guard = 0; guard <= nextOf.size; guard += 1) {
    ring.push({ x: c % K, y: Math.floor(c / K) });
    const n = nextOf.get(c);
    if (n === undefined || n === start) break;
    c = n;
  }
  // Corners in a straight line go.
  return ring.filter((p, i) => {
    const a = ring[(i - 1 + ring.length) % ring.length]!;
    const b = ring[(i + 1) % ring.length]!;
    return !((a.x === p.x && p.x === b.x) || (a.y === p.y && p.y === b.y));
  });
}

/** A closed ring with fewer corners, none further than `tol` from where the outline ran (Douglas–Peucker). */
export function simplifyRing(ring: XY[], tol: number): XY[] {
  if (ring.length <= 4) return ring;
  // Split at the two corners furthest apart, and simplify each half.
  let far = 0;
  let farD = -1;
  for (let i = 1; i < ring.length; i += 1) {
    const d = M.distance(ring[0]!, ring[i]!);
    if (d > farD) {
      farD = d;
      far = i;
    }
  }
  const half = (pts: XY[]): XY[] => {
    if (pts.length <= 2) return pts;
    let idx = 0;
    let dmax = 0;
    for (let i = 1; i < pts.length - 1; i += 1) {
      const d = M.projectOnSegment(pts[i]!, pts[0]!, pts[pts.length - 1]!).d;
      if (d > dmax) {
        dmax = d;
        idx = i;
      }
    }
    if (dmax <= tol) return [pts[0]!, pts[pts.length - 1]!];
    const left = half(pts.slice(0, idx + 1));
    return [...left.slice(0, -1), ...half(pts.slice(idx))];
  };
  const a = half(ring.slice(0, far + 1));
  const b = half([...ring.slice(far), ring[0]!]);
  const out = [...a.slice(0, -1), ...b.slice(0, -1)];
  return out.length >= 3 ? out : ring;
}

/**
 * The ring a painting makes: the strokes kept to `allowed` cells, the largest piece, its outline simplified, in the
 * picture's pixels. Null when nothing is left.
 */
export function tracePainted(strokes: PaintStroke[], g: TraceGrid, allowed?: Uint8Array, tolerance = 0.9): XY[] | null {
  const mask = paintMask(strokes, g);
  if (allowed) for (let i = 0; i < mask.length; i += 1) if (!allowed[i]) mask[i] = 0;
  return traceMask(mask, g, tolerance);
}

/** The ring a mask makes: its largest piece, the outline simplified, in the picture's pixels (a city's district brush, Stage 22, starts from a district's own cells). */
export function traceMask(mask: Uint8Array, g: TraceGrid, tolerance = 0.9): XY[] | null {
  const piece = mainPiece(mask, g);
  let cells = 0;
  for (let i = 0; i < piece.length; i += 1) cells += piece[i]!;
  if (cells < 4) return null;
  const ring = outline(piece, g);
  if (!ring || ring.length < 3) return null;
  return simplifyRing(ring, tolerance).map((p) => ({ x: Math.round(p.x * g.cell), y: Math.round(p.y * g.cell) }));
}

/**
 * A region from a traced ring: a corner near a neighbour's corner becomes it, one near a neighbour's edge goes into
 * that edge (in every region that has it), against the map as it is after each, so a run of corners along one edge
 * all land on it; then addRegion follows the neighbours' borders between shared corners.
 */
export function addTraced(map: WorldMap, input: { layerId: string; ring: XY[]; radius: number; id?: string; fill?: string }): { map: WorldMap; regionId: string } {
  let next = map;
  const steps: RingStep[] = [];
  const seen = new Set<string>();
  // Each corner, snapped; where it lands.
  const placed: { at: XY; pointId: string | null }[] = [];
  for (const p of input.ring) {
    const snap = M.snapTarget(next, input.layerId, p, input.radius);
    if (snap?.kind === 'point') placed.push({ at: snap.at, pointId: snap.pointId });
    else if (snap?.kind === 'edge') {
      const done = M.insertOnEdge(next, snap.a, snap.b, snap.at);
      next = done.map;
      placed.push({ at: snap.at, pointId: done.pointId });
    } else placed.push({ at: p, pointId: null });
  }
  const onLayer = new Set(next.regions.filter((g) => g.layerId === input.layerId).flatMap((g) => g.points));
  const known = () => next.points.filter((q) => onLayer.has(q.id));
  for (let i = 0; i < placed.length; i += 1) {
    const here = placed[i]!;
    if (here.pointId) {
      if (!seen.has(here.pointId)) {
        seen.add(here.pointId);
        steps.push({ pointId: here.pointId });
      }
    } else steps.push({ at: here.at });
    // A stretch that runs along neighbours' borders picks up the corners it passes, so it shares their edges.
    const there = placed[(i + 1) % placed.length]!;
    const along = known()
      .filter((q) => !seen.has(q.id) && q.id !== there.pointId)
      .map((q) => ({ q, hit: M.projectOnSegment(q, here.at, there.at) }))
      .filter((x) => x.hit.d <= input.radius && x.hit.t > 0.001 && x.hit.t < 0.999)
      .sort((a, b) => a.hit.t - b.hit.t);
    for (const { q } of along) {
      seen.add(q.id);
      steps.push({ pointId: q.id });
    }
  }
  return M.addRegion(next, { layerId: input.layerId, steps, ...(input.id ? { id: input.id } : {}), ...(input.fill ? { fill: input.fill } : {}) });
}
