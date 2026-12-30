/**
 * Plane geometry for city maps: areas and middles, half-planes, cutting
 * and shrinking convex polygons, points inside polygons, distances to lines, crossings and lengths, and a seeded
 * random. Pure: the generator, the city editor, rendering and agents share it. Points are [x, y] in picture pixels.
 */

export type P2 = [number, number];

export const sub = (a: P2, b: P2): P2 => [a[0] - b[0], a[1] - b[1]];
export const add = (a: P2, b: P2): P2 => [a[0] + b[0], a[1] + b[1]];
export const mul = (a: P2, k: number): P2 => [a[0] * k, a[1] * k];
export const dot = (a: P2, b: P2) => a[0] * b[0] + a[1] * b[1];
export const cross = (a: P2, b: P2) => a[0] * b[1] - a[1] * b[0];
export const len = (a: P2) => Math.hypot(a[0], a[1]);
export const dist = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const norm = (a: P2): P2 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l];
};
export const perp = (a: P2): P2 => [-a[1], a[0]];
export const lerp = (a: P2, b: P2, t: number): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** The signed area (positive when the corners go clockwise on screen, y down). */
export function signedArea(p: P2[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i += 1) {
    const a = p[i]!;
    const b = p[(i + 1) % p.length]!;
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}
export const area = (p: P2[]) => Math.abs(signedArea(p));

export function centroid(p: P2[]): P2 {
  const A = signedArea(p);
  if (Math.abs(A) < 1e-9) {
    let x = 0;
    let y = 0;
    for (const q of p) {
      x += q[0];
      y += q[1];
    }
    return [x / (p.length || 1), y / (p.length || 1)];
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < p.length; i += 1) {
    const a = p[i]!;
    const b = p[(i + 1) % p.length]!;
    const k = a[0] * b[1] - b[0] * a[1];
    cx += (a[0] + b[0]) * k;
    cy += (a[1] + b[1]) * k;
  }
  return [cx / (6 * A), cy / (6 * A)];
}

export function perimeter(p: P2[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i += 1) s += dist(p[i]!, p[(i + 1) % p.length]!);
  return s;
}

export function polylineLength(p: P2[]): number {
  let s = 0;
  for (let i = 1; i < p.length; i += 1) s += dist(p[i - 1]!, p[i]!);
  return s;
}

/** The part of a polygon where dot(point − at, normal) ≥ offset (Sutherland–Hodgman against one line). */
export function clipHalf(poly: P2[], at: P2, normal: P2, offset = 0): P2[] {
  const out: P2[] = [];
  const side = (q: P2) => dot(sub(q, at), normal) - offset;
  for (let i = 0; i < poly.length; i += 1) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const sa = side(a);
    const sb = side(b);
    if (sa >= 0) out.push(a);
    if ((sa >= 0) !== (sb >= 0)) out.push(lerp(a, b, sa / (sa - sb)));
  }
  return out;
}

/** A convex polygon cut in two by the line through `at` along `dir`, with an optional gap of `gap` between them. */
export function cutPolygon(poly: P2[], at: P2, dir: P2, gap = 0): [P2[], P2[]] {
  const n = norm(perp(dir));
  return [clipHalf(poly, at, n, gap / 2), clipHalf(poly, at, mul(n, -1), gap / 2)];
}

/** A convex polygon with each edge moved inward by its own distance (edge i runs from corner i to corner i + 1). */
export function insetConvex(poly: P2[], dists: number | number[]): P2[] {
  if (poly.length < 3) return [];
  const sign = signedArea(poly) > 0 ? 1 : -1;
  let out = poly;
  for (let i = 0; i < poly.length; i += 1) {
    const d = typeof dists === 'number' ? dists : (dists[i] ?? 0);
    if (!(d > 0)) continue;
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    // The inward normal: for clockwise corners on screen (positive signed area, y down) it's the edge turned right.
    const e = norm(sub(b, a));
    const inward: P2 = sign > 0 ? [-e[1], e[0]] : [e[1], -e[0]];
    out = clipHalf(out, a, inward, d);
    if (out.length < 3) return [];
  }
  return out;
}

/** A polygon (any shape) shrunk toward its middle, for drawing gaps where an exact inset isn't needed. */
export const shrinkToward = (poly: P2[], k: number): P2[] => {
  const c = centroid(poly);
  return poly.map((p) => lerp(c, p, k));
};

export function pointInPolygon(pt: P2, poly: P2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a[1] > pt[1] !== b[1] > pt[1] && pt[0] < ((b[0] - a[0]) * (pt[1] - a[1])) / (b[1] - a[1] || 1e-12) + a[0]) inside = !inside;
  }
  return inside;
}

export function distToSegment(p: P2, a: P2, b: P2): number {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  const t = l2 ? Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2)) : 0;
  return dist(p, add(a, mul(ab, t)));
}

/** How far a point is from a line of points, and where on it the nearest place is (its segment and how far along). */
export function nearestOnPolyline(p: P2, line: P2[]): { d: number; seg: number; t: number; at: P2 } {
  let best = { d: Infinity, seg: 0, t: 0, at: line[0] ?? p };
  for (let i = 1; i < line.length; i += 1) {
    const a = line[i - 1]!;
    const b = line[i]!;
    const ab = sub(b, a);
    const l2 = dot(ab, ab);
    const t = l2 ? Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2)) : 0;
    const at = add(a, mul(ab, t));
    const d = dist(p, at);
    if (d < best.d) best = { d, seg: i - 1, t, at };
  }
  return best;
}
export const distToPolyline = (p: P2, line: P2[]) => (line.length === 1 ? dist(p, line[0]!) : nearestOnPolyline(p, line).d);

export function distToPolygonEdge(p: P2, poly: P2[]): number {
  return distToPolyline(p, [...poly, poly[0]!]);
}

/** Where segments a–b and c–d cross: how far along each (0 to 1) and the point. */
export function segmentsCross(a: P2, b: P2, c: P2, d: P2): { t: number; u: number; at: P2 } | null {
  const r = sub(b, a);
  const s = sub(d, c);
  const den = cross(r, s);
  if (Math.abs(den) < 1e-12) return null;
  const t = cross(sub(c, a), s) / den;
  const u = cross(sub(c, a), r) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { t, u, at: add(a, mul(r, t)) };
}

/** The first place a segment crosses a line of points (how far along the segment), or null. */
export function crossesPolyline(a: P2, b: P2, line: P2[]): { t: number; at: P2 } | null {
  let best: { t: number; at: P2 } | null = null;
  for (let i = 1; i < line.length; i += 1) {
    const x = segmentsCross(a, b, line[i - 1]!, line[i]!);
    if (x && (!best || x.t < best.t)) best = { t: x.t, at: x.at };
  }
  return best;
}

export function bboxOf(p: P2[]): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const q of p) {
    if (q[0] < x0) x0 = q[0];
    if (q[1] < y0) y0 = q[1];
    if (q[0] > x1) x1 = q[0];
    if (q[1] > y1) y1 = q[1];
  }
  return { x0, y0, x1, y1 };
}

/** A rectangle w by h centred at (x, y), turned by `turn` degrees. */
export function rectAt(x: number, y: number, w: number, h: number, turn = 0): P2[] {
  const a = (turn * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return ([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]] as P2[]).map(([u, v]) => [x + u * c - v * s, y + u * s + v * c]);
}

/** A point `s` along a line of points (clamped), with the line's direction there. */
export function alongPolyline(line: P2[], s: number): { at: P2; dir: P2 } {
  let left = Math.max(0, s);
  for (let i = 1; i < line.length; i += 1) {
    const a = line[i - 1]!;
    const b = line[i]!;
    const l = dist(a, b);
    if (left <= l || i === line.length - 1) return { at: lerp(a, b, l ? Math.min(1, left / l) : 0), dir: norm(sub(b, a)) };
    left -= l;
  }
  return { at: line[0] ?? [0, 0], dir: [1, 0] };
}

/** Rounded to a tenth of a pixel, the way plans are kept. */
export const r1 = (n: number) => Math.round(n * 10) / 10;
/** Rounded, with a point that lands on the one before it left out (as a plan keeps them). */
export const roundPoints = (p: P2[]): P2[] => {
  const out: P2[] = [];
  for (const [x, y] of p) {
    const q: P2 = [r1(x), r1(y)];
    const last = out[out.length - 1];
    if (!last || last[0] !== q[0] || last[1] !== q[1]) out.push(q);
  }
  return out;
};

/** A seeded random: the same seed, the same numbers (mulberry32). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A smooth wave made of a few sines with seeded phases, about −1 to 1. */
export function wave(rnd: () => number, parts = 3): (x: number) => number {
  const ps = Array.from({ length: parts }, (_, i) => ({ f: (i + 1) * (0.8 + rnd() * 0.6), ph: rnd() * Math.PI * 2, a: 1 / (i + 1) }));
  const sum = ps.reduce((s, p) => s + p.a, 0);
  return (x: number) => ps.reduce((s, p) => s + Math.sin(x * p.f + p.ph) * p.a, 0) / sum;
}
