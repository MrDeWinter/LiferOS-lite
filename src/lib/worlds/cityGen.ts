import * as G from './cityGeom';
import type { P2 } from './cityGeom';
import { CITY_LIMITS, cleanChoices, citySizeOf, streetKindOf, type CityArea, type CityBlock, type CityBuilding, type CityChoices, type CityDistrict, type CityLandmark, type CityPlan, type CityStreet, type CityWall, type CityWater, type DistrictKind, type StreetKind } from './city';

/**
 * Generating a city: LiferOS's own algorithm, from a few choices and a seed, the same city every time for
 * the same two. Cells are grown round centres scattered in the city's outline (a sunflower spiral, loosened, then
 * relaxed), with larger cells outside for the countryside; the edges between cells are the streets. Main roads run
 * from the gates to the market along the cheapest way (bridges cost more), side streets are the other edges, big
 * blocks get an alley through them, and each block is divided into lots along its edges, most of them built on.
 * Districts grow from a few centres (the market, the temple, the citadel, the docks, crafts by the gates, homes
 * between); walls follow the city's edge with towers at their corners and gates where the main roads leave; the
 * countryside is fields, meadows and woods. Pure: no browser.
 */

type Cell = { site: P2; v: number[]; inner: boolean; nb: Set<number> };
type Edge = { a: number; b: number; cells: number[] };

const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const pick = <T>(rnd: () => number, list: readonly T[]): T => list[Math.floor(rnd() * list.length) % list.length]!;

const NAMES: Record<string, string[]> = {
  market: ['Market', 'Old Market', 'Market Hill', 'Market Quarter', 'The Exchange'],
  noble: ['Hightown', 'The Heights', 'Crown Quarter', 'Lords’ Hill', 'Gilded Row', 'Silverside'],
  homes: ['Old Town', 'Newtown', 'Hollowside', 'Greenfold', 'Lantern Ward', 'Stonegate Ward', 'Brookside', 'Elm Ward', 'Littlefield', 'Ashby Ward', 'Fernside', 'Oldwell', 'Quillby', 'Copperside'],
  crafts: ['Smiths’ Quarter', 'Weavers’ Ward', 'The Tanneries', 'Potters’ End', 'Guild Row', 'Dyers’ Ward'],
  docks: ['The Docks', 'Harbourside', 'Wharfside', 'Salt Quay', 'The Moorings'],
  temple: ['Temple Quarter', 'Sanctum', 'Holy Close', 'Bell Hill'],
  slums: ['Low End', 'The Warrens', 'Mudside', 'Outer Ward', 'Ragged Row', 'Ditchside'],
  citadel: ['The Citadel', 'The Keep', 'Castle Hill'],
};
const MAIN_NAMES = ['High Street', 'King’s Road', 'Market Street', 'Bridge Street', 'Castle Road', 'Long Street', 'Broad Street', 'Queen’s Way', 'Old Road', 'Mill Road', 'Harbour Road', 'Temple Street', 'Gate Street', 'Crown Street', 'Wide Way'];
const SIDE_NAMES = ['Baker Lane', 'Rope Walk', 'Candle Row', 'Tanners’ Lane', 'Well Street', 'Cooper Lane', 'Fish Street', 'Weavers’ Row', 'Chapel Lane', 'Smithy Lane', 'Silver Street', 'Lantern Lane', 'Bell Street', 'Salt Lane', 'Horse Lane', 'Crooked Lane', 'Glass Street', 'Wool Lane', 'Ash Row', 'Hollow Lane', 'Dyers’ Lane', 'Potter Street', 'Miller’s Way', 'Thimble Lane', 'Owl Street', 'Penny Lane', 'Copper Row', 'Fiddler’s Walk', 'Quill Street', 'Barrow Lane'];
const PARK_NAMES = ['Elm Park', 'The Commons', 'Lantern Gardens', 'Bell Green', 'The Orchard', 'Willow Park'];
const COMPASS = ['East', 'South-East', 'South', 'South-West', 'West', 'North-West', 'North', 'North-East'];

/** The names a list still has, taken in a seeded order without repeating. */
function namer(rnd: () => number, list: readonly string[]) {
  const left = [...list];
  return () => (left.length ? left.splice(Math.floor(rnd() * left.length), 1)[0]! : `${pick(rnd, list)} ${Math.ceil(rnd() * 9) + 1}`);
}

/** The Voronoi cells of the sites inside a box, each a convex polygon. */
function voronoi(sites: P2[], w: number, h: number): P2[][] {
  const box: P2[] = [[0, 0], [w, 0], [w, h], [0, h]];
  return sites.map((s, i) => {
    const order = sites.map((o, j) => ({ j, d: G.dist(s, o) })).filter((x) => x.j !== i).sort((a, b) => a.d - b.d);
    let poly = box;
    for (const { j, d } of order) {
      let far = 0;
      for (const p of poly) far = Math.max(far, G.dist(p, s));
      if (d / 2 > far) break;
      const o = sites[j]!;
      poly = G.clipHalf(poly, G.lerp(s, o, 0.5), G.norm(G.sub(s, o)));
      if (poly.length < 3) break;
    }
    return poly;
  });
}

/** Points joined when they're within a pixel of each other, so neighbouring cells share their corners. */
function pointStore() {
  const pts: P2[] = [];
  const grid = new Map<string, number[]>();
  const id = (p: P2): number => {
    const gx = Math.floor(p[0]);
    const gy = Math.floor(p[1]);
    for (let dx = -1; dx <= 1; dx += 1)
      for (let dy = -1; dy <= 1; dy += 1) for (const k of grid.get(`${gx + dx},${gy + dy}`) ?? []) if (G.dist(pts[k]!, p) < 0.9) return k;
    pts.push([p[0], p[1]]);
    const key = `${gx},${gy}`;
    const list = grid.get(key);
    if (list) list.push(pts.length - 1);
    else grid.set(key, [pts.length - 1]);
    return pts.length - 1;
  };
  return { pts, id };
}

const ek = (a: number, b: number) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** The outline of a set of cells: their edges that no other cell of the set shares, joined into rings, longest first. */
function outlineOf(cellIds: Set<number>, cells: Cell[], edges: Map<string, Edge>, pts: P2[]): P2[][] {
  const next = new Map<number, number[]>();
  for (const e of edges.values()) {
    const ins = e.cells.filter((c) => cellIds.has(c)).length;
    if (ins !== 1) continue;
    (next.get(e.a) ?? next.set(e.a, []).get(e.a)!).push(e.b);
    (next.get(e.b) ?? next.set(e.b, []).get(e.b)!).push(e.a);
  }
  const used = new Set<string>();
  const rings: number[][] = [];
  for (const [start, ns] of next) {
    for (const first of ns) {
      if (used.has(ek(start, first))) continue;
      const ring = [start];
      let prev = start;
      let cur = first;
      used.add(ek(start, first));
      for (let guard = 0; guard < 20000 && cur !== start; guard += 1) {
        ring.push(cur);
        const options = (next.get(cur) ?? []).filter((n) => n !== prev && !used.has(ek(cur, n)));
        if (!options.length) break;
        const n = options[0]!;
        used.add(ek(cur, n));
        prev = cur;
        cur = n;
      }
      if (ring.length >= 3) rings.push(ring);
    }
  }
  void cells;
  return rings.map((r) => r.map((i) => pts[i]!)).sort((a, b) => G.perimeter(b) - G.perimeter(a));
}

/** Lines made of edges that carry on through their corners as straight as they can (turning 50° at most). */
function chains(keys: Set<string>, edges: Map<string, Edge>, pts: P2[]): number[][] {
  const at = new Map<number, string[]>();
  for (const k of keys) {
    const e = edges.get(k)!;
    (at.get(e.a) ?? at.set(e.a, []).get(e.a)!).push(k);
    (at.get(e.b) ?? at.set(e.b, []).get(e.b)!).push(k);
  }
  const left = new Set(keys);
  const out: number[][] = [];
  const other = (k: string, v: number) => {
    const e = edges.get(k)!;
    return e.a === v ? e.b : e.a;
  };
  const extend = (line: number[]) => {
    for (;;) {
      const tip = line[line.length - 1]!;
      const prev = line[line.length - 2]!;
      const d0 = G.norm(G.sub(pts[tip]!, pts[prev]!));
      let best: string | null = null;
      let bestTurn = Math.cos((50 * Math.PI) / 180);
      for (const k of at.get(tip) ?? []) {
        if (!left.has(k)) continue;
        const d1 = G.norm(G.sub(pts[other(k, tip)]!, pts[tip]!));
        const c = G.dot(d0, d1);
        if (c > bestTurn) {
          bestTurn = c;
          best = k;
        }
      }
      if (!best) return;
      left.delete(best);
      line.push(other(best, tip));
    }
  };
  // Start where lines end (a corner with one edge), then anywhere.
  const starts = [...keys].sort((x, y) => {
    const ex = edges.get(x)!;
    const ey = edges.get(y)!;
    return Math.min(at.get(ex.a)!.length, at.get(ex.b)!.length) - Math.min(at.get(ey.a)!.length, at.get(ey.b)!.length);
  });
  for (const k of starts) {
    if (!left.has(k)) continue;
    left.delete(k);
    const e = edges.get(k)!;
    const line = [e.a, e.b];
    extend(line);
    line.reverse();
    extend(line);
    out.push(line);
  }
  return out;
}

/** Where a line through `at` along `dir` enters and leaves a convex polygon. */
function chord(poly: P2[], at: P2, dir: P2): [P2, P2] | null {
  const ts: number[] = [];
  const far = 1e6;
  const a = G.sub(at, G.mul(dir, far));
  const b = G.add(at, G.mul(dir, far));
  for (let i = 0; i < poly.length; i += 1) {
    const x = G.segmentsCross(a, b, poly[i]!, poly[(i + 1) % poly.length]!);
    if (x) ts.push(x.t);
  }
  if (ts.length < 2) return null;
  return [G.lerp(a, b, Math.min(...ts)), G.lerp(a, b, Math.max(...ts))];
}

/** The polygon's longest way across (its two corners farthest apart), as a direction. */
function longAxis(poly: P2[]): P2 {
  let best: [P2, P2] = [poly[0]!, poly[1] ?? poly[0]!];
  let d = 0;
  for (let i = 0; i < poly.length; i += 1)
    for (let j = i + 1; j < poly.length; j += 1) {
      const dd = G.dist(poly[i]!, poly[j]!);
      if (dd > d) {
        d = dd;
        best = [poly[i]!, poly[j]!];
      }
    }
  return G.norm(G.sub(best[1], best[0]));
}

export function isConvex(poly: P2[]): boolean {
  let sign = 0;
  for (let i = 0; i < poly.length; i += 1) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const c = poly[(i + 2) % poly.length]!;
    const z = G.cross(G.sub(b, a), G.sub(c, b));
    if (Math.abs(z) < 1e-6) continue;
    const s = z > 0 ? 1 : -1;
    if (sign && s !== sign) return false;
    sign = s;
  }
  return true;
}

/** A block divided into lots: cut across its longest edge again and again until each is about `lotArea`. */
export function subdivide(block: P2[], lotArea: number, rnd: () => number, depth = 0): P2[][] {
  const a = G.area(block);
  if (a < lotArea * (0.55 + rnd() * 0.9) || depth > 16) return [block];
  let edge = 0;
  let longest = 0;
  for (let i = 0; i < block.length; i += 1) {
    const l = G.dist(block[i]!, block[(i + 1) % block.length]!);
    if (l > longest) {
      longest = l;
      edge = i;
    }
  }
  const p = block[edge]!;
  const q = block[(edge + 1) % block.length]!;
  const at = G.lerp(p, q, 0.38 + rnd() * 0.24);
  const dir = G.perp(G.norm(G.sub(q, p)));
  const [x, y] = G.cutPolygon(block, at, dir);
  if (x.length < 3 || y.length < 3) return [block];
  return [...subdivide(x, lotArea, rnd, depth + 1), ...subdivide(y, lotArea, rnd, depth + 1)];
}

export interface DivideOptions {
  /** A lot's side in pixels. */
  lot: number;
  /** How many lots get a building (0 to 1). */
  keep?: number;
  /** Lots away from the block's edges (yards and gardens) are left empty. */
  frontage?: boolean;
  /** The gap between buildings, in pixels. */
  gap?: number;
  seed?: number;
  /** Where buildings can't go (water). */
  blocked?: (p: P2) => boolean;
}

/** Buildings for a block: its lots, most built on, with a gap between them. Used by the generator and the editor. */
export function divideBlock(block: P2[], o: DivideOptions, makeId: () => string): CityBuilding[] {
  const rnd = G.seeded(o.seed ?? Math.floor(G.area(block)) + block.length);
  const lotArea = o.lot * o.lot;
  const keep = o.keep ?? 0.92;
  const gap = o.gap ?? Math.max(0.8, o.lot * 0.07);
  const out: CityBuilding[] = [];
  for (const lot of subdivide(block, lotArea, rnd)) {
    const inner = G.distToPolygonEdge(G.centroid(lot), block) > o.lot * 1.25;
    if (rnd() > (inner ? (o.frontage ? 0 : keep * 0.3) : keep)) continue;
    if (!isConvex(lot)) continue;
    const b = G.insetConvex(lot, gap);
    if (b.length < 3) continue;
    const ar = G.area(b);
    if (ar < lotArea * 0.12 || ar / (G.perimeter(b) ** 2) < 0.025) continue;
    if (o.blocked && b.some(o.blocked)) continue;
    out.push({ id: makeId(), points: G.roundPoints(b), ...(ar > lotArea * 2.2 ? { large: true } : {}) });
  }
  return out;
}

/** A city from its choices and a seed. */
export function generateCity(given: Partial<CityChoices>, seed: number): CityPlan {
  const ch = cleanChoices(given);
  const S = citySizeOf(ch.size);
  const rnd = G.seeded(seed * 7919 + 17);
  const W = CITY_LIMITS.width;
  const H = CITY_LIMITS.height;
  const R = S.fill * H;
  const mpp = S.radiusM / R;
  const px = (m: number) => m / mpp;
  const small = ch.size === 'hamlet' || ch.size === 'village';
  const c: P2 = [W / 2 + (rnd() - 0.5) * W * 0.05, H / 2 + (rnd() - 0.5) * H * 0.05];
  const L = W + H;
  let n = 0;
  const id = (what: string) => `${what}${(n += 1).toString(36)}`;

  // ---- Water ----
  const sideVec: P2 = ({ north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] } as const)[ch.side] as unknown as P2;
  const water: CityWater[] = [];
  let sea: P2[] | null = null;
  let coast: P2[] | null = null;
  if (ch.water === 'coast' || ch.water === 'both') {
    const along = G.perp(sideVec);
    const base = G.add(c, G.mul(sideVec, R * (0.48 + rnd() * 0.22)));
    const wv = G.wave(rnd, 4);
    const pts: P2[] = [];
    for (let t = -L; t <= L; t += 40) {
      const p = G.add(G.add(base, G.mul(along, t)), G.mul(sideVec, wv(t / (R * 0.55)) * R * 0.13));
      if (p[0] > -300 && p[0] < W + 300 && p[1] > -300 && p[1] < H + 300) pts.push(p);
    }
    coast = pts;
    // Far enough out to cover the picture's edge, near enough to stay within what a plan keeps.
    sea = [...pts, G.add(pts[pts.length - 1]!, G.mul(sideVec, 2200)), G.add(pts[0]!, G.mul(sideVec, 2200))];
    water.push({ id: id('w'), kind: 'sea', points: G.roundPoints(sea) });
  }
  const inSea = (p: P2) => !!sea && G.pointInPolygon(p, sea);
  let river: P2[] | null = null;
  let riverW = 0;
  let riverDir: P2 = [1, 0];
  if (ch.water === 'river' || ch.water === 'both') {
    const turn = (v: P2, a: number): P2 => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a)];
    riverDir = ch.water === 'both' ? turn(sideVec, (rnd() - 0.5) * 0.7) : turn([1, 0], rnd() * Math.PI);
    const across = G.perp(riverDir);
    const off = (rnd() - 0.5) * R * 0.45;
    const wv = G.wave(rnd, 3);
    const pts: P2[] = [];
    for (let t = -L; t <= L; t += 30) {
      const p = G.add(G.add(c, G.mul(riverDir, t)), G.mul(across, off + wv(t / (R * 0.7)) * R * 0.2));
      if (p[0] > -300 && p[0] < W + 300 && p[1] > -300 && p[1] < H + 300) pts.push(p);
      if (sea && inSea(p) && pts.length > 2) break;
    }
    river = pts;
    riverW = Math.max(8, px(S.riverM * (0.8 + rnd() * 0.4)));
    water.push({ id: id('w'), kind: 'river', points: G.roundPoints(river), width: G.r1(riverW) });
  }
  const nearRiver = (p: P2, margin = 0) => !!river && G.distToPolyline(p, river) < riverW / 2 + margin;
  const blocked = (p: P2) => inSea(p) || nearRiver(p, px(1.5));
  /** A convex polygon's part on land: cut along the shore where it reaches into the sea (the coast is gentle at a cell's size). */
  const landPart = (poly: P2[]): P2[] => {
    if (!coast || poly.length < 3 || !poly.some(inSea)) return poly;
    let out = poly;
    for (let pass = 0; pass < 2 && out.length >= 3 && out.some(inSea); pass += 1) {
      const near = G.nearestOnPolyline(G.centroid(out), coast);
      const a = coast[near.seg]!;
      const b = coast[near.seg + 1] ?? a;
      let n = G.norm(G.perp(G.sub(b, a)));
      if (G.dot(n, sideVec) > 0) n = G.mul(n, -1);
      out = G.clipHalf(out, near.at, n, px(2));
    }
    return out.length >= 3 && G.area(out) > px(4) ** 2 ? out : [];
  };

  // ---- The city's outline ----
  let axisA = rnd() * Math.PI;
  let sx = 1;
  let sy = 1;
  if (ch.shape === 'long') {
    if (coast) axisA = Math.atan2(G.perp(sideVec)[1], G.perp(sideVec)[0]);
    sx = 1.45;
    sy = 0.72;
  } else if (ch.shape === 'river' && river) {
    axisA = Math.atan2(riverDir[1], riverDir[0]);
    sx = 1.5;
    sy = 0.68;
  }
  const ax: P2 = [Math.cos(axisA), Math.sin(axisA)];
  const ay = G.perp(ax);
  const room = Math.min(...[ax, G.mul(ax, -1)].map((d) => Math.min(d[0] > 1e-6 ? (W - c[0]) / d[0] : d[0] < -1e-6 ? -c[0] / d[0] : Infinity, d[1] > 1e-6 ? (H - c[1]) / d[1] : d[1] < -1e-6 ? -c[1] / d[1] : Infinity)));
  sx = Math.min(sx, (0.9 * room) / R);
  const rimK = [2, 3, 4].map((k) => ({ k, a: (0.11 / k) * (0.6 + rnd()), ph: rnd() * Math.PI * 2 }));
  const rim = (theta: number) => 1 + rimK.reduce((s, x) => s + x.a * Math.sin(x.k * theta + x.ph), 0);
  const toWorld = (u: P2): P2 => G.add(G.add(c, G.mul(ax, u[0] * R * sx)), G.mul(ay, u[1] * R * sy));
  const polar = (p: P2) => {
    const d = G.sub(p, c);
    const a = G.dot(d, ax) / (R * sx);
    const b = G.dot(d, ay) / (R * sy);
    return { r: Math.hypot(a, b), theta: Math.atan2(b, a) };
  };
  const inside = (p: P2, k = 1) => {
    const q = polar(p);
    return q.r < rim(q.theta) * k;
  };

  // ---- Centres of cells ----
  const N = S.cells;
  const spacing = Math.sqrt(Math.PI / N);
  const innerSites: P2[] = [];
  const outerSites: P2[] = [];
  const grid = ch.layout === 'grid';
  const onPicture = (p: P2, m: number) => p[0] > m && p[0] < W - m && p[1] > m && p[1] < H - m;
  if (grid) {
    // A grid: centres on a lattice turned with the city's long axis, so the cells are blocks and their
    // edges straight streets; the ring outside the city is on the same lattice, so the streets carry on to its edge.
    const cellU = spacing;
    const reach = Math.ceil(1.5 / cellU) + 2;
    for (let i = -reach; i <= reach; i += 1)
      for (let j = -reach; j <= reach; j += 1) {
        const u: P2 = [(i + 0.5) * cellU, (j + 0.5) * cellU];
        const r = Math.hypot(u[0], u[1]);
        const t = Math.atan2(u[1], u[0]);
        const p = toWorld(u);
        if (inSea(p)) continue;
        if (r < rim(t) * 0.97) {
          if (onPicture(p, 20)) innerSites.push(p);
        } else if (r < rim(t) * 1.3 && onPicture(p, 0)) outerSites.push(p);
      }
  } else {
    const rot0 = rnd() * Math.PI * 2;
    for (let i = 0; i < N; i += 1) {
      const r = Math.sqrt((i + 0.5) / N) * 0.97;
      const t = i * GOLDEN + rot0;
      const u: P2 = [r * Math.cos(t) * rim(t) + (rnd() - 0.5) * spacing * 0.5, r * Math.sin(t) * rim(t) + (rnd() - 0.5) * spacing * 0.5];
      const p = toWorld(u);
      if (!inSea(p) && onPicture(p, 20)) innerSites.push(p);
    }
    const ringN = Math.max(8, Math.round((2 * Math.PI * 1.18) / spacing));
    for (let i = 0; i < ringN; i += 1) {
      const t = (i / ringN) * Math.PI * 2 + rnd() * 0.2;
      const p = toWorld([Math.cos(t) * rim(t) * 1.18, Math.sin(t) * rim(t) * 1.18]);
      if (!inSea(p) && onPicture(p, 0)) outerSites.push(p);
    }
  }
  const step = Math.max(R * spacing * 2.3, 150);
  for (let gx = step / 2; gx < W; gx += step)
    for (let gy = step / 2; gy < H; gy += step) {
      const p: P2 = [gx + (rnd() - 0.5) * step * 0.7, gy + (rnd() - 0.5) * step * 0.7];
      if (!inside(p, 1.42) && !inSea(p) && p[0] > 0 && p[0] < W && p[1] > 0 && p[1] < H) outerSites.push(p);
    }

  // Relaxed twice, inner centres only, so the cells come out even (a grid's are even already).
  for (let it = 0; it < (grid ? 0 : 2); it += 1) {
    const polys = voronoi([...innerSites, ...outerSites], W, H);
    for (let i = 0; i < innerSites.length; i += 1) {
      const m = G.centroid(polys[i]!);
      if (inside(m, 1.02) && !inSea(m)) innerSites[i] = m;
    }
  }
  const sites = [...innerSites, ...outerSites];
  const polys = voronoi(sites, W, H);
  const store = pointStore();
  const cells: Cell[] = polys.map((poly, i) => {
    const v: number[] = [];
    for (const p of poly) {
      const k = store.id(p);
      if (v[v.length - 1] !== k) v.push(k);
    }
    while (v.length > 1 && v[0] === v[v.length - 1]) v.pop();
    return { site: sites[i]!, v, inner: i < innerSites.length, nb: new Set<number>() };
  });
  const pts = store.pts;
  const edges = new Map<string, Edge>();
  cells.forEach((cell, ci) => {
    if (cell.v.length < 3) return;
    for (let i = 0; i < cell.v.length; i += 1) {
      const a = cell.v[i]!;
      const b = cell.v[(i + 1) % cell.v.length]!;
      const k = ek(a, b);
      const e = edges.get(k);
      if (e) e.cells.push(ci);
      else edges.set(k, { a, b, cells: [ci] });
    }
  });
  for (const e of edges.values()) if (e.cells.length === 2) {
    cells[e.cells[0]!]!.nb.add(e.cells[1]!);
    cells[e.cells[1]!]!.nb.add(e.cells[0]!);
  }
  const cellPoly = (ci: number) => cells[ci]!.v.map((k) => pts[k]!);
  const innerIds = cells.map((x, i) => (x.inner && x.v.length >= 3 ? i : -1)).filter((i) => i >= 0);
  const innerSet = new Set(innerIds);
  const mid = (e: Edge): P2 => G.lerp(pts[e.a]!, pts[e.b]!, 0.5);

  // ---- The market: the cell nearest the middle that's on dry land ----
  const market = [...innerIds].sort((a, b) => {
    const score = (ci: number) => G.dist(cells[ci]!.site, c) + (nearRiver(G.centroid(cellPoly(ci)), riverW * 1.5) ? R : 0) + (inSea(G.centroid(cellPoly(ci))) ? R * 3 : 0);
    return score(a) - score(b);
  })[0]!;

  // ---- The edge: a wall (or where the roads come in) ----
  const isBoundary = (e: Edge) => e.cells.filter((x) => innerSet.has(x)).length === 1;
  const ringPts = outlineOf(innerSet, cells, edges, pts)[0] ?? [];
  const ringIds = ringPts.map((p) => store.id(p));
  const seaSide = (p: P2) => inSea(p) || (!!coast && G.distToPolyline(p, coast) < px(8));
  const gateCount = Math.min(S.gates, Math.max(2, Math.floor(ringIds.length / 4)));
  const gates: number[] = [];
  {
    const start = rnd() * Math.PI * 2;
    const candidates = ringIds.map((k, i) => ({ k, i, a: Math.atan2(pts[k]![1] - c[1], pts[k]![0] - c[0]) })).filter((x) => !seaSide(pts[x.k]!) && !nearRiver(pts[x.k]!, px(10)));
    for (let g = 0; g < gateCount && candidates.length; g += 1) {
      const target = start + (g * Math.PI * 2) / gateCount;
      const diff = (a: number) => Math.abs(Math.atan2(Math.sin(a - target), Math.cos(a - target)));
      const best = candidates.filter((x) => gates.every((gk) => Math.abs(ringIds.indexOf(gk) - x.i) > 2 && Math.abs(Math.abs(ringIds.indexOf(gk) - x.i) - ringIds.length) > 2)).sort((x, y) => diff(x.a) - diff(y.a))[0];
      if (best && diff(best.a) < Math.PI / gateCount) gates.push(best.k);
    }
  }

  // ---- Main roads: from each gate to the market, the cheapest way along the cells' edges ----
  const routable = [...edges.entries()].filter(([, e]) => e.cells.some((x) => innerSet.has(x)) && (!isBoundary(e) || !ch.walls) && !inSea(mid(e)));
  const graph = new Map<number, { to: number; w: number; k: string }[]>();
  for (const [k, e] of routable) {
    const bridge = river && G.crossesPolyline(pts[e.a]!, pts[e.b]!, river) ? 4 : 1;
    const w = G.dist(pts[e.a]!, pts[e.b]!) * bridge * (1 + rnd() * 0.3);
    (graph.get(e.a) ?? graph.set(e.a, []).get(e.a)!).push({ to: e.b, w, k });
    (graph.get(e.b) ?? graph.set(e.b, []).get(e.b)!).push({ to: e.a, w, k });
  }
  const mainKeys = new Set<string>();
  const marketV = new Set(cells[market]!.v);
  for (let i = 0; i < cells[market]!.v.length; i += 1) mainKeys.add(ek(cells[market]!.v[i]!, cells[market]!.v[(i + 1) % cells[market]!.v.length]!));
  for (const g of gates) {
    const distTo = new Map<number, number>([[g, 0]]);
    const via = new Map<number, { from: number; k: string }>();
    const open = new Set([g]);
    let reached = -1;
    while (open.size) {
      let cur = -1;
      let best = Infinity;
      for (const o of open) if (distTo.get(o)! < best) {
        best = distTo.get(o)!;
        cur = o;
      }
      open.delete(cur);
      if (marketV.has(cur)) {
        reached = cur;
        break;
      }
      for (const nb of graph.get(cur) ?? []) {
        const d = best + nb.w;
        if (d < (distTo.get(nb.to) ?? Infinity)) {
          distTo.set(nb.to, d);
          via.set(nb.to, { from: cur, k: nb.k });
          open.add(nb.to);
        }
      }
    }
    for (let v = reached; v >= 0 && via.has(v); v = via.get(v)!.from) mainKeys.add(via.get(v)!.k);
  }

  // ---- Districts (towns and bigger) ----
  const districtOf = new Map<number, number>();
  const districts: CityDistrict[] = [];
  const distCells: { kind: DistrictKind; cells: Set<number> }[] = [];
  const centroidOf = (ci: number) => G.centroid(cellPoly(ci));
  const onEdge = (ci: number) => cellPoly(ci) && [...cells[ci]!.nb].some((x) => !innerSet.has(x));
  const taken = new Set<number>([market]);
  let temple = -1;
  let citadel = -1;
  if (ch.temple && !small) {
    const near = [...cells[market]!.nb].filter((x) => innerSet.has(x) && !inSea(centroidOf(x)));
    if (near.length) temple = pick(rnd, near);
    if (temple >= 0) taken.add(temple);
  }
  if (ch.citadel && !small && innerIds.length >= 8) {
    const waterDist = (p: P2) => Math.min(coast ? G.distToPolyline(p, coast) : Infinity, river ? G.distToPolyline(p, river) : Infinity);
    const options = innerIds.filter((x) => !taken.has(x) && onEdge(x) && !cells[x]!.v.some((v) => gates.includes(v)) && !inSea(centroidOf(x)));
    citadel = options.sort((a, b) => waterDist(centroidOf(b)) - waterDist(centroidOf(a)))[0] ?? -1;
    if (citadel >= 0) taken.add(citadel);
  }
  if (!small) {
    const seeds: { cell: number; kind: DistrictKind; cost: number }[] = [{ cell: market, kind: 'market', cost: 2.2 }];
    if (temple >= 0) seeds.push({ cell: temple, kind: 'temple', cost: 1.8 });
    if (citadel >= 0) seeds.push({ cell: citadel, kind: 'citadel', cost: Infinity });
    const free = (x: number) => innerSet.has(x) && !taken.has(x);
    const add = (cell: number | undefined, kind: DistrictKind, cost = 1) => {
      if (cell === undefined || cell < 0 || !free(cell)) return;
      taken.add(cell);
      seeds.push({ cell, kind, cost });
    };
    if (citadel >= 0) add([...cells[citadel]!.nb].find(free), 'noble', 1);
    if (ch.harbour && (coast || river)) {
      const wd = (ci: number) => (coast ? G.distToPolyline(centroidOf(ci), coast) : G.distToPolyline(centroidOf(ci), river!));
      const byWater = innerIds.filter(free).sort((a, b) => wd(a) - wd(b));
      add(byWater[0], 'docks', 0.9);
      if (S.districts >= 6) add(byWater.find((x) => free(x) && G.dist(centroidOf(x), centroidOf(byWater[0]!)) > R * 0.5), 'docks', 0.9);
    }
    for (const g of gates.slice(0, S.districts >= 6 ? 2 : 1)) add(innerIds.filter(free).sort((a, b) => G.dist(centroidOf(a), pts[g]!) - G.dist(centroidOf(b), pts[g]!))[0], 'crafts', 1);
    if (citadel < 0 && S.districts >= 6) add(innerIds.filter(free).sort((a, b) => G.dist(centroidOf(b), c) - G.dist(centroidOf(a), c))[Math.floor(rnd() * 3)], 'noble', 1);
    while (seeds.length < S.districts) {
      const options = innerIds.filter(free);
      if (!options.length) break;
      const far = options.sort((a, b) => Math.min(...seeds.map((s) => G.dist(centroidOf(b), centroidOf(s.cell)))) - Math.min(...seeds.map((s) => G.dist(centroidOf(a), centroidOf(s.cell)))))[0]!;
      add(far, 'homes', 1);
    }
    // Grown from their centres: each cell goes to the seed it's cheapest to reach.
    const cost = new Map<number, number>();
    const owner = new Map<number, number>();
    const open = new Set<number>();
    seeds.forEach((s, i) => {
      cost.set(s.cell, 0);
      owner.set(s.cell, i);
      open.add(s.cell);
    });
    while (open.size) {
      let cur = -1;
      let best = Infinity;
      for (const o of open) if (cost.get(o)! < best) {
        best = cost.get(o)!;
        cur = o;
      }
      open.delete(cur);
      const s = seeds[owner.get(cur)!]!;
      if (s.cost === Infinity) continue;
      for (const nb of cells[cur]!.nb) {
        if (!innerSet.has(nb)) continue;
        const d = best + G.dist(centroidOf(cur), centroidOf(nb)) * s.cost * (0.8 + rnd() * 0.5);
        if (d < (cost.get(nb) ?? Infinity) && seeds.every((x) => x.cell !== nb)) {
          cost.set(nb, d);
          owner.set(nb, owner.get(cur)!);
          open.add(nb);
        }
      }
    }
    const names: Record<string, () => string> = {};
    seeds.forEach((s, i) => {
      const set = new Set([...owner.entries()].filter(([, o]) => o === i).map(([ci]) => ci));
      distCells.push({ kind: s.kind, cells: set });
      for (const ci of set) districtOf.set(ci, i);
      const ring = outlineOf(set, cells, edges, pts)[0];
      if (!ring) return;
      names[s.kind] ??= namer(rnd, NAMES[s.kind] ?? NAMES.homes!);
      districts.push({ id: id('d'), kind: s.kind, name: names[s.kind]!(), points: G.roundPoints(ring) });
    });
  }
  const kindOfCell = (ci: number): DistrictKind => (districtOf.has(ci) ? distCells[districtOf.get(ci)!]!.kind : 'homes');

  // ---- Streets ----
  const streets: CityStreet[] = [];
  const sideKeys = new Set<string>();
  const cutStreets: { kind: StreetKind; points: P2[] }[] = [];
  for (const [k, e] of edges) {
    if (!e.cells.some((x) => innerSet.has(x))) continue;
    if (isBoundary(e) && ch.walls) continue;
    const a = pts[e.a]!;
    const b = pts[e.b]!;
    if (inSea(mid(e))) continue;
    const main = mainKeys.has(k);
    const crossing = river ? G.crossesPolyline(a, b, river) : null;
    const toSea = (inSea(a) || inSea(b)) && coast ? G.crossesPolyline(a, b, coast) : null;
    if ((crossing && !main) || toSea) {
      // Side streets stop at the river's banks; any street stops at the shore.
      const l = G.dist(a, b);
      const parts: [number, number][] = [];
      if (toSea) parts.push(inSea(a) ? [toSea.t + px(2) / l, 1] : [0, toSea.t - px(2) / l]);
      else {
        const gap = (riverW / 2 + px(3)) / l;
        parts.push([0, crossing!.t - gap], [crossing!.t + gap, 1]);
      }
      for (const [t0, t1] of parts) if (t1 - t0 > px(5) / l && t0 >= 0 && t1 <= 1) cutStreets.push({ kind: main ? 'main' : 'side', points: [G.lerp(a, b, t0), G.lerp(a, b, t1)] });
      continue;
    }
    if (!main) sideKeys.add(k);
  }
  const mainLive = new Set([...mainKeys].filter((k) => {
    const e = edges.get(k)!;
    return !inSea(mid(e)) && !(isBoundary(e) && ch.walls && !gates.includes(e.a) && !gates.includes(e.b));
  }));
  const mainNamer = namer(rnd, MAIN_NAMES);
  const sideNamer = namer(rnd, SIDE_NAMES);
  const usedNames = new Set<string>();
  const nameOnce = (make: () => string) => {
    for (let i = 0; i < 8; i += 1) {
      const nm = make();
      if (!usedNames.has(nm)) {
        usedNames.add(nm);
        return nm;
      }
    }
    return undefined;
  };
  for (const line of chains(mainLive, edges, pts)) {
    const points = line.map((v) => pts[v]!);
    const gate = gates.find((g) => line[0] === g || line[line.length - 1] === g);
    let name: string | undefined;
    if (!small && G.polylineLength(points) > R * 0.25) {
      if (gate !== undefined) {
        const a = Math.atan2(pts[gate]![1] - c[1], pts[gate]![0] - c[0]);
        const dir = COMPASS[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8]!;
        name = nameOnce(() => (ch.walls ? `${dir} Gate Street` : `${dir} Road`)) ?? nameOnce(mainNamer);
      } else name = nameOnce(mainNamer);
    }
    streets.push({ id: id('s'), kind: 'main', points: G.roundPoints(points), ...(name ? { name } : {}) });
  }
  const sideLines = chains(sideKeys, edges, pts).map((line) => line.map((v) => pts[v]!)).sort((a, b) => G.polylineLength(b) - G.polylineLength(a));
  const named = small ? 0 : ({ town: 5, city: 12, big: 18, metropolis: 26 } as Record<string, number>)[ch.size] ?? 0;
  sideLines.forEach((points, i) => {
    const name = i < named ? nameOnce(sideNamer) : undefined;
    streets.push({ id: id('s'), kind: 'side', points: G.roundPoints(points), ...(name ? { name } : {}) });
  });
  for (const s of cutStreets) streets.push({ id: id('s'), kind: s.kind, points: G.roundPoints(s.points) });

  // Country roads out from the gates.
  for (const g of gates) {
    const out: P2[] = [pts[g]!];
    const dir0 = G.norm(G.sub(pts[g]!, c));
    let heading = dir0;
    const stride = Math.max(60, R * 0.1);
    for (let i = 0; i < 80; i += 1) {
      heading = G.norm(G.lerp(G.norm([heading[0] + (rnd() - 0.5) * 0.35, heading[1] + (rnd() - 0.5) * 0.35]), dir0, 0.25));
      const p = G.add(out[out.length - 1]!, G.mul(heading, stride));
      if (inSea(p)) break;
      out.push(p);
      if (p[0] < -40 || p[0] > W + 40 || p[1] < -40 || p[1] > H + 40) break;
    }
    if (out.length >= 2) streets.push({ id: id('s'), kind: 'road', points: G.roundPoints(out) });
  }

  // ---- Walls ----
  const walls: CityWall[] = [];
  const gatePts = gates.map((g) => pts[g]!);
  if (ch.walls && ringPts.length >= 3) {
    const bad = ringPts.map((p, i) => seaSide(G.lerp(p, ringPts[(i + 1) % ringPts.length]!, 0.5)));
    if (!bad.some(Boolean)) walls.push({ id: id('m'), points: G.roundPoints(ringPts), closed: true, towers: true, gates: G.roundPoints(gatePts) });
    else {
      // Open walls ending at the shore: start just after a gap, and split at each gap.
      const startAt = (bad.indexOf(true) + 1) % ringPts.length;
      let cur: P2[] = [];
      for (let j = 0; j <= ringPts.length; j += 1) {
        const i = (startAt + j) % ringPts.length;
        cur.push(ringPts[i]!);
        if (bad[i] || j === ringPts.length) {
          // Its ends stop at the shore.
          for (const end of [0, 1]) {
            if (cur.length < 2) break;
            const [tip, next] = end === 0 ? [cur[0]!, cur[1]!] : [cur[cur.length - 1]!, cur[cur.length - 2]!];
            if (!inSea(tip) || !coast) continue;
            const x = G.crossesPolyline(next, tip, coast);
            if (x) cur[end === 0 ? 0 : cur.length - 1] = x.at;
            else if (end === 0) cur.shift();
            else cur.pop();
          }
          if (cur.length >= 2) walls.push({ id: id('m'), points: G.roundPoints(cur), closed: false, towers: true, gates: G.roundPoints(gatePts.filter((gp) => cur.some((q) => G.dist(q, gp) < 1))) });
          cur = [];
        }
      }
    }
  }

  // ---- Squares, parks and the citadel ----
  const areas: CityArea[] = [];
  const landmarks: CityLandmark[] = [];
  // Landmarks by the city's age: a medieval market's stalls are a contemporary city's memorial, and so on.
  const AGE: Record<string, Partial<Record<CityChoices['era'], [string, string?]>>> = {
    well: { modern: ['water-tower'], scifi: ['water-extractor'], wartime: ['water-tower'] },
    market: { modern: ['memorial', 'Memorial'], scifi: ['nav-beacon', 'Beacon'], wartime: ['memorial', 'War Memorial'] },
    cathedral: { fantasy: ['moon-temple', 'Moon Temple'], modern: ['church', 'Cathedral'], scifi: ['research-station', 'Institute'], wartime: ['church', 'Cathedral'] },
    temple: { modern: ['church', 'Church'], scifi: ['alien-ruin', 'The Old Ruin'], wartime: ['church', 'Church'] },
    castle: { modern: ['military-base', 'The Garrison'], scifi: ['command-centre', 'Command'], wartime: ['headquarters', 'Headquarters'] },
    windmill: { modern: ['wind-farm'], scifi: ['solar-tower'] },
    sloop: { modern: ['container-ship'], scifi: ['shuttle'], wartime: ['destroyer'] },
    galleon: { modern: ['steamship'], scifi: ['dropship'], wartime: ['ocean-liner'] },
    rowboat: { scifi: ['drone'] },
    guildhall: { modern: ['office', 'Town Hall'], scifi: ['fabricator', 'Fabricators'], fantasy: ['mage-academy', 'Mages’ College'], wartime: ['department-store', 'The Emporium'] },
    palace: { modern: ['university', 'University'], scifi: ['arcology', 'Arcology'], fantasy: ['wizard-spire', 'The Spire'], wartime: ['grand-hotel', 'The Grand Hotel'] },
  };
  const lm = (asset0: string, at: P2, metres: number, name0?: string) => {
    const swap = AGE[asset0]?.[ch.era];
    const asset = swap?.[0] ?? asset0;
    const name = swap ? swap[1] : name0;
    return lmAt(asset, at, metres, name);
  };
  const lmAt = (asset: string, at: P2, metres: number, name?: string) => landmarks.push({ id: id('l'), asset, x: G.r1(at[0]), y: G.r1(at[1]), size: G.r1(Math.min(420, Math.max(36, px(metres)))), ...(name ? { name } : {}) });
  const edgeInset = (ci: number): number[] => {
    const v = cells[ci]!.v;
    return v.map((a, i) => {
      const k = ek(a, v[(i + 1) % v.length]!);
      const e = edges.get(k)!;
      if (isBoundary(e)) return ch.walls ? px(7) : px(3.5);
      if (inSea(mid(e))) return px(2);
      return (mainKeys.has(k) ? px(streetKindOf('main').metres / 2 + 0.8) : px(streetKindOf('side').metres / 2 + 0.6));
    });
  };
  const marketPoly = landPart(G.insetConvex(cellPoly(market), edgeInset(market)));
  if (marketPoly.length >= 3) {
    const mc = G.centroid(marketPoly);
    if (small) {
      areas.push({ id: id('a'), kind: 'park', points: G.roundPoints(marketPoly), ...(ch.size === 'village' ? { name: 'The Green' } : {}) });
      lm('well' , mc, 7);
    } else {
      areas.push({ id: id('a'), kind: 'square', points: G.roundPoints(marketPoly), name: 'Market Square' });
      lm('market', mc, ch.size === 'town' ? 22 : 30);
    }
  }
  let templeSquare: P2[] | null = null;
  if (temple >= 0) {
    const poly = landPart(G.insetConvex(cellPoly(temple), edgeInset(temple)));
    if (poly.length >= 3) {
      templeSquare = G.shrinkToward(poly, 0.62);
      areas.push({ id: id('a'), kind: 'square', points: G.roundPoints(templeSquare) });
      const big = ch.size === 'city' || ch.size === 'big' || ch.size === 'metropolis';
      lm(big ? 'cathedral' : 'temple', G.centroid(templeSquare), big ? 55 : 32, big ? 'Cathedral' : 'Temple');
    }
  } else if (ch.temple && small && innerIds.length > 2) {
    const chapelCell = [...cells[market]!.nb].find((x) => innerSet.has(x));
    if (chapelCell !== undefined) lm('temple', centroidOf(chapelCell), ch.size === 'village' ? 16 : 12, 'Chapel');
  }
  let keepAt: { at: P2; r: number } | null = null;
  if (citadel >= 0) {
    const poly = G.insetConvex(cellPoly(citadel), px(9));
    if (poly.length >= 3) {
      const cc = G.centroid(poly);
      const toMarket = G.norm(G.sub(G.centroid(cellPoly(market)), cc));
      const gate = poly.reduce((best, p, i) => {
        const m = G.lerp(p, poly[(i + 1) % poly.length]!, 0.5);
        return G.dot(G.norm(G.sub(m, cc)), toMarket) > G.dot(G.norm(G.sub(best, cc)), toMarket) ? m : best;
      }, poly[0]!);
      walls.push({ id: id('m'), points: G.roundPoints(poly), closed: true, towers: true, gates: G.roundPoints([gate]) });
      const r = Math.min(px(40), Math.sqrt(G.area(poly)) * 0.3);
      keepAt = { at: cc, r };
      lm('castle', cc, (r * 2 * mpp) / 1, 'The Keep');
    }
  }
  const parks = new Set<number>();
  if (ch.size === 'big' || ch.size === 'metropolis') {
    const options = innerIds.filter((x) => !taken.has(x) && !onEdge(x) && G.dist(centroidOf(x), c) > R * 0.35 && kindOfCell(x) !== 'docks');
    const parkNames = namer(rnd, PARK_NAMES);
    for (let i = 0; i < (ch.size === 'metropolis' ? 3 : 2) && options.length; i += 1) {
      const p = options.splice(Math.floor(rnd() * options.length), 1)[0]!;
      const poly = landPart(G.insetConvex(cellPoly(p), edgeInset(p)));
      if (poly.length < 3) continue;
      parks.add(p);
      areas.push({ id: id('a'), kind: 'park', points: G.roundPoints(poly), name: parkNames() });
    }
  }

  // ---- Blocks and buildings ----
  const blocks: CityBlock[] = [];
  const buildings: CityBuilding[] = [];
  const alleyArea = px(S.lotM * 7.5) ** 2;
  const lotOf: Partial<Record<DistrictKind, number>> = { noble: 1.45, slums: 0.78, docks: 1.45, crafts: 1.12, citadel: 2.1, temple: 1.2 };
  const keepOf: Partial<Record<DistrictKind, number>> = { noble: 0.78, temple: 0.85, citadel: 0.55, gardens: 0.3 };
  const build = (poly: P2[], kind: DistrictKind, frontage: boolean, keepK = 1) => {
    const queue: P2[][] = [poly];
    const done: P2[][] = [];
    for (let guard = 0; queue.length && guard < 40; guard += 1) {
      const b = queue.shift()!;
      if (G.area(b) > alleyArea && !small) {
        const dir = G.perp(longAxis(b));
        const at = G.centroid(b);
        const [x, y] = G.cutPolygon(b, at, dir, px(streetKindOf('alley').metres));
        const ch2 = chord(b, at, dir);
        if (x.length >= 3 && y.length >= 3 && ch2) {
          streets.push({ id: id('s'), kind: 'alley', points: G.roundPoints(ch2) });
          queue.push(x, y);
          continue;
        }
      }
      done.push(b);
    }
    for (const b of done) {
      blocks.push({ id: id('k'), points: G.roundPoints(b) });
      const lotM = S.lotM * (lotOf[kind] ?? 1);
      buildings.push(...divideBlock(b, { lot: px(lotM), keep: S.keep * (keepOf[kind] ?? 1) * keepK, frontage, gap: Math.max(0.8, px(lotM * 0.07)), seed: Math.floor(rnd() * 1e9), blocked: (p) => blocked(p) || (!!templeSquare && G.pointInPolygon(p, templeSquare)) || (!!keepAt && G.dist(p, keepAt.at) < keepAt.r) }, () => id('b')));
    }
  };
  for (const ci of innerIds) {
    if (ci === market || parks.has(ci)) continue;
    const poly = landPart(ci === citadel ? G.insetConvex(cellPoly(ci), px(14)) : G.insetConvex(cellPoly(ci), edgeInset(ci)));
    if (poly.length < 3 || G.area(poly) < px(S.lotM) ** 2) continue;
    if (inSea(G.centroid(poly)) && G.area(poly) < px(S.lotM * 3) ** 2) continue;
    build(poly, ci === citadel ? 'citadel' : kindOfCell(ci), small);
  }

  // ---- Outside: houses along the roads by the gates, then the countryside ----
  const outside = new Set<number>();
  if (ch.walls && !small) {
    const slumNames = namer(rnd, NAMES.slums!);
    const slumsAt = gates.slice(0, ({ town: 1, city: 2, big: 3, metropolis: 4 } as Record<string, number>)[ch.size] ?? 0);
    for (const g of slumsAt) {
      const here = cells.map((x, i) => (!x.inner && x.v.length >= 3 && x.v.includes(g) ? i : -1)).filter((i) => i >= 0 && !inSea(centroidOf(i)));
      if (!here.length) continue;
      const set = new Set(here.slice(0, 2));
      for (const ci of set) {
        outside.add(ci);
        const poly = landPart(G.insetConvex(cellPoly(ci), px(4)));
        if (poly.length >= 3) build(poly, 'slums', false, 0.75);
      }
      const ring = outlineOf(set, cells, edges, pts)[0];
      if (ring) districts.push({ id: id('d'), kind: 'slums', name: slumNames(), points: G.roundPoints(ring) });
    }
  }
  if (ch.fields) {
    let mills = small || ch.size === 'town' ? 1 + Math.floor(rnd() * 2) : 0;
    cells.forEach((cell, ci) => {
      if (cell.inner || outside.has(ci) || cell.v.length < 3) return;
      const poly = landPart(G.insetConvex(cellPoly(ci), px(3.5)));
      if (poly.length < 3) return;
      const m = G.centroid(poly);
      if (inSea(m) || nearRiver(m)) return;
      const roll = rnd();
      const kind = roll < 0.66 ? 'field' : roll < 0.84 ? 'meadow' : 'woods';
      areas.push({ id: id('a'), kind, points: G.roundPoints(poly), ...(kind === 'field' ? { turn: Math.round(rnd() * 180 - 90) } : {}) });
      if (kind !== 'woods' && (small || ch.size === 'town') && rnd() < 0.22 && G.dist(m, c) < R * 2.6) {
        const t = rnd() * 180;
        const farm = G.rectAt(m[0], m[1], px(12), px(8), t);
        if (!farm.some(blocked)) buildings.push({ id: id('b'), points: G.roundPoints(farm) });
        const shed = G.rectAt(m[0] + px(13), m[1] + px(4), px(7), px(5), t);
        if (!shed.some(blocked)) buildings.push({ id: id('b'), points: G.roundPoints(shed) });
      }
      if (mills > 0 && kind === 'field' && G.dist(m, c) < R * 1.9 && rnd() < 0.5) {
        mills -= 1;
        lm('windmill', G.add(m, [px(6), -px(6)]), 14);
      }
    });
  }

  // ---- The harbour: piers into the water, and boats ----
  if (ch.harbour) {
    const docks = districts.filter((d) => d.kind === 'docks');
    const inDocks = (p: P2) => (docks.length ? docks.some((d) => G.pointInPolygon(p, d.points)) : G.dist(p, c) < R * 1.1);
    if (coast) {
      let last: P2 | null = null;
      for (const p of coast) {
        if (!inDocks(G.sub(p, G.mul(sideVec, px(12)))) || (last && G.dist(p, last) < px(42))) continue;
        last = p;
        const end = G.add(p, G.mul(sideVec, px(30 + rnd() * 35)));
        streets.push({ id: id('s'), kind: 'pier', points: G.roundPoints([G.sub(p, G.mul(sideVec, px(4))), end]) });
        if (rnd() < 0.7) lm(pick(rnd, ['sloop', 'galleon', 'rowboat', 'sloop']), G.add(end, [px(10) * (rnd() - 0.5) * 2, px(12)]), 24);
      }
    } else if (river) {
      for (let i = 2; i < river.length - 2; i += 3) {
        const p = river[i]!;
        if (!inDocks(p) || rnd() < 0.55) continue;
        const d = G.norm(G.sub(river[i + 1]!, river[i - 1]!));
        const side = rnd() < 0.5 ? 1 : -1;
        const bank = G.add(p, G.mul(G.perp(d), (side * riverW) / 2));
        streets.push({ id: id('s'), kind: 'pier', points: G.roundPoints([G.add(bank, G.mul(G.perp(d), side * px(3))), G.sub(bank, G.mul(G.perp(d), side * riverW * 0.32))]) });
        if (rnd() < 0.6) lm('rowboat', G.sub(bank, G.mul(G.perp(d), side * riverW * 0.32)), 9);
      }
    }
  }
  if (!small && (ch.size === 'city' || ch.size === 'big' || ch.size === 'metropolis')) {
    const crafts = districts.find((d) => d.kind === 'crafts');
    if (crafts) lm('guildhall', G.centroid(crafts.points), 28, 'Guildhall');
    const noble = districts.find((d) => d.kind === 'noble');
    if (noble && citadel < 0) lm('palace', G.centroid(noble.points), 50, 'Palace');
  }

  // What a city of its age has besides: towers and a station for a contemporary city, an arcology and a
  // spaceport for a science fiction one, a wizard's spire for a fantasy one, a manor and a smithy for a medieval one.
  if (!small) {
    const big = ch.size === 'city' || ch.size === 'big' || ch.size === 'metropolis';
    const byKind = (k: DistrictKind) => districts.filter((d) => d.kind === k);
    const spotIn = (poly: P2[]): P2 | null => {
      const bb = G.bboxOf(poly);
      for (let i = 0; i < 40; i += 1) {
        const p: P2 = [bb.x0 + rnd() * (bb.x1 - bb.x0), bb.y0 + rnd() * (bb.y1 - bb.y0)];
        if (G.pointInPolygon(p, poly) && !blocked(p) && landmarks.every((l) => Math.hypot(l.x - p[0], l.y - p[1]) > l.size * 0.9)) return p;
      }
      return null;
    };
    const put = (asset: string, where: CityDistrict | undefined, metres: number, name?: string) => {
      const at = where ? spotIn(where.points) : null;
      if (at) lmAt(asset, at, metres, name);
    };
    const any = (ks: DistrictKind[]) => ks.flatMap(byKind)[Math.floor(rnd() * Math.max(1, ks.flatMap(byKind).length))];
    if (ch.era === 'modern') {
      const towers = ({ city: 3, big: 6, metropolis: 10 } as Record<string, number>)[ch.size] ?? 0;
      for (let i = 0; i < towers; i += 1) put(i % 3 ? 'skyscraper' : 'office', any(['market', 'noble', 'homes']), 70 + rnd() * 60);
      put('rail-station', any(['market', 'crafts', 'homes']), 60, 'Central Station');
      put('hospital', any(['homes', 'noble']), 45, 'Hospital');
      if (big) put('stadium', any(['homes', 'slums', 'crafts']), 90, 'Stadium');
      put('factory', any(['crafts', 'docks']), 50);
      if (ch.size === 'big' || ch.size === 'metropolis') put('tv-tower', any(['market', 'homes']), 60);
      put('apartments', any(['homes', 'slums']), 40);
    } else if (ch.era === 'scifi') {
      put('spaceport', any(['crafts', 'docks', 'slums', 'homes']), 90, 'Spaceport');
      put('reactor', any(['crafts']), 50, 'Reactor');
      if (big) put('arcology', any(['market', 'noble']), 120, 'Arcology');
      put('hab-module', any(['homes', 'slums']), 30);
      put('neon-tower', any(['market', 'homes']), 60);
      put('shield-tower', any(['noble', 'citadel', 'market']), 40);
    } else if (ch.era === 'wartime') {
      // The world wars: the station and the barracks, the war's scars, and the town's elegant side.
      put('grand-terminus', any(['market', 'crafts', 'homes']), 60, 'Central Station');
      put('barracks', any(['crafts', 'slums', 'homes']), 40, 'Barracks');
      put('field-hospital', any(['homes', 'noble']), 35, 'Hospital');
      put('munitions-factory', any(['crafts', 'docks']), 50, 'Munitions Works');
      put('aa-gun', any(['homes', 'market', 'noble']), 22);
      put('air-raid-shelter', any(['homes', 'slums']), 18);
      put('bombed-building', any(['homes', 'slums', 'crafts']), 30);
      if (big) put('burning-building', any(['crafts', 'slums']), 28);
      put('cafe', any(['market', 'noble']), 22, 'Café');
      put('picture-palace', any(['market', 'homes']), 35, 'The Picture Palace');
      if (big) put('opera-house', any(['noble', 'market']), 55, 'Opera House');
    } else if (ch.era === 'fantasy') {
      put('wizard-spire', any(['noble', 'temple', 'homes']), 45, 'The Spire');
      put('enchanted-fountain', any(['market', 'noble']), 22);
      if (big) put('mage-academy', any(['noble', 'homes']), 60, 'Mages’ College');
      put('smithy', any(['crafts']), 25, 'Smithy');
    } else {
      put('manor', any(['noble', 'homes']), 45, 'The Manor');
      put('smithy', any(['crafts']), 25, 'Smithy');
      if (big) put('abbey', any(['temple', 'homes']), 55, 'Abbey');
      put('stables', any(['crafts', 'homes', 'slums']), 30);
    }
  }

  let kept = buildings;
  if (kept.length > CITY_LIMITS.buildings) {
    const r2 = G.seeded(seed + 5);
    kept = kept.filter(() => r2() < CITY_LIMITS.buildings / buildings.length).slice(0, CITY_LIMITS.buildings);
  }
  return {
    v: 1,
    width: W,
    height: H,
    metresPerPx: mpp,
    seed,
    choices: ch,
    style: 'ink',
    showDistrictNames: !small,
    showStreetNames: !small,
    water,
    areas: areas.slice(0, CITY_LIMITS.areas),
    districts: districts.slice(0, CITY_LIMITS.districts),
    blocks: blocks.slice(0, CITY_LIMITS.blocks),
    streets: streets.slice(0, CITY_LIMITS.streets),
    walls: walls.slice(0, CITY_LIMITS.walls),
    buildings: kept,
    landmarks: landmarks.slice(0, CITY_LIMITS.landmarks),
  };
}

/** A fresh seed for Again. */
export const newSeed = () => Math.floor(Math.random() * 999_999) + 1;
