import { seeded } from './cityGeom';
import { CELL, hash2, lineId, SEA_LEVEL, terrainIndex, type PaintLine } from './paint';

/**
 * Generating a painted map's land: continents, an island, an
 * archipelago or a single great landmass, from a seed and a few choices (how much is sea, how rugged, how warm, how wet,
 * rivers, ice caps on a planet). LiferOS's own: smooth noise (repeating east to west on a planet that wraps) over a
 * shape for the kind of land, a sea level that leaves the asked-for share of sea, heights from it, terrains chosen by
 * height, warmth (by latitude on a planet) and wetness, and rivers run downhill to the sea as painted lines. Then it's
 * painted over by hand as any painting is. Pure.
 */

export const LAND_KINDS = [
  { id: 'continents', name: 'Continents' },
  { id: 'island', name: 'An island' },
  { id: 'archipelago', name: 'An archipelago' },
  { id: 'pangaea', name: 'One great landmass' },
] as const;
export type LandKind = (typeof LAND_KINDS)[number]['id'];

export interface LandChoices {
  kind: LandKind;
  seed: number;
  /** How much of the map is sea, 0.15 to 0.9. */
  sea: number;
  /** How rugged the land is, 0 (rolling) to 1 (mountainous). */
  rugged: number;
  /** -1 (cold) to 1 (hot). */
  warmth: number;
  /** 0 (dry) to 1 (wet). */
  wet: number;
  /** How many rivers, 0 to 1. */
  rivers: number;
  /** Ice at the poles (a planet that wraps). */
  iceCaps: boolean;
}
export const DEFAULT_LAND: LandChoices = { kind: 'continents', seed: 1, sea: 0.62, rugged: 0.5, warmth: 0, wet: 0.5, rivers: 0.5, iceCaps: true };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export function cleanLand(raw: unknown): LandChoices {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const n = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : d);
  return {
    kind: LAND_KINDS.some((k) => k.id === r.kind) ? (r.kind as LandKind) : DEFAULT_LAND.kind,
    seed: Math.round(n(r.seed, 1, 2 ** 31, 1)),
    sea: n(r.sea, 0.15, 0.9, DEFAULT_LAND.sea),
    rugged: n(r.rugged, 0, 1, DEFAULT_LAND.rugged),
    warmth: n(r.warmth, -1, 1, DEFAULT_LAND.warmth),
    wet: n(r.wet, 0, 1, DEFAULT_LAND.wet),
    rivers: n(r.rivers, 0, 1, DEFAULT_LAND.rivers),
    iceCaps: r.iceCaps !== false,
  };
}

/** Smooth value noise, 0 to 1, features about `scale` cells across; repeating every `period` cells in x when given. */
function noise(x: number, y: number, scale: number, seed: number, period: number | null): number {
  const p = period ? Math.max(1, Math.round(period / scale)) : 0;
  const fx = p ? (x / period!) * p : x / scale;
  const fy = y / scale;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const X = (i: number) => (p ? ((i % p) + p) % p : i);
  const a = hash2(X(x0), y0, seed);
  const b = hash2(X(x0 + 1), y0, seed);
  const c = hash2(X(x0), y0 + 1, seed);
  const d = hash2(X(x0 + 1), y0 + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
/** Several octaves of noise, 0 to 1. */
function fbm(x: number, y: number, base: number, seed: number, period: number | null, octaves = 5): number {
  let sum = 0;
  let amp = 1;
  let total = 0;
  let scale = base;
  for (let o = 0; o < octaves; o += 1) {
    sum += noise(x, y, scale, seed + o * 101, period) * amp;
    total += amp;
    amp *= 0.5;
    scale /= 2;
    if (scale < 1.5) break;
  }
  return sum / total;
}

export interface GeneratedLand {
  grid: Uint8Array;
  heights: Uint8Array;
  rivers: PaintLine[];
}

/** Land for a painting `cols` by `rows` cells. */
export function generateLand(cols: number, rows: number, wrap: boolean, given: Partial<LandChoices>): GeneratedLand {
  const c = cleanLand({ ...DEFAULT_LAND, ...given });
  const rnd = seeded(c.seed * 977 + 13);
  const period = wrap ? cols : null;
  const n = cols * rows;
  const base = Math.max(cols, rows) / 3.2;

  // ---- The shape: where land is likely, by the kind of land ----
  type Blob = { x: number; y: number; rx: number; ry: number; w: number };
  const blobs: Blob[] = [];
  const add = (count: number, size: number, spread: number) => {
    for (let i = 0; i < count; i += 1) {
      const margin = wrap ? 0 : 0.14;
      blobs.push({ x: (margin + rnd() * (1 - 2 * margin)) * cols, y: (0.18 + rnd() * 0.64) * rows, rx: cols * size * (0.6 + rnd() * 0.8) * spread, ry: rows * size * (0.6 + rnd() * 0.8), w: 0.7 + rnd() * 0.5 });
    }
  };
  if (c.kind === 'island') blobs.push({ x: cols * (0.45 + rnd() * 0.1), y: rows * (0.45 + rnd() * 0.1), rx: cols * 0.36, ry: rows * 0.36, w: 1 });
  else if (c.kind === 'pangaea') {
    blobs.push({ x: cols * (0.4 + rnd() * 0.2), y: rows * (0.42 + rnd() * 0.16), rx: cols * 0.4, ry: rows * 0.4, w: 1.1 });
    add(2, 0.16, 1.2);
  } else if (c.kind === 'archipelago') add(16 + Math.floor(rnd() * 10), 0.07, 1);
  else add(3 + Math.floor(rnd() * 3), 0.2, wrap ? 0.8 : 1);
  const dxOf = (x: number, bx: number) => {
    if (!wrap) return Math.abs(x - bx);
    const d = (((x - bx) % cols) + cols) % cols;
    return Math.min(d, cols - d);
  };
  const height = new Float32Array(n);
  for (let y = 0; y < rows; y += 1)
    for (let x = 0; x < cols; x += 1) {
      // The shapes are bent by noise, so coasts and high ground never come out as ellipses.
      const wx = x + (fbm(x, y, base / 1.4, c.seed + 201, period, 3) - 0.5) * cols * 0.22;
      const wy = y + (fbm(x, y, base / 1.4, c.seed + 307, period, 3) - 0.5) * rows * 0.22;
      let m = 0;
      for (const b of blobs) {
        const d = Math.hypot(dxOf(wx, b.x) / b.rx, (wy - b.y) / b.ry);
        m = Math.max(m, b.w * (1 - d * d));
      }
      // Edges of a flat map fade to sea along a wandering line; a planet's poles a little.
      const ex = wrap ? 1 : clamp(Math.min(wx, cols - 1 - wx) / (cols * 0.08), 0, 1);
      const ey = clamp(Math.min(wy, rows - 1 - wy) / (rows * (wrap ? 0.04 : 0.08)), 0, 1);
      const edge = Math.min(ex, ey);
      const h = fbm(x, y, base, c.seed, period);
      const detail = fbm(x, y, base / 4, c.seed + 7, period, 3);
      height[y * cols + x] = (m * 0.62 + (h - 0.5) * (0.7 + c.rugged * 0.5) + (detail - 0.5) * 0.25 * c.rugged) * edge + (edge - 1) * 0.6;
    }
  // ---- Ice caps at a planet's poles (laid over land and sea alike, after the terrains) ----
  const cap = new Uint8Array(n);
  let capped = 0;
  if (wrap && c.iceCaps) {
    for (let y = 0; y < rows; y += 1) {
      const lat = Math.abs((y + 0.5) / rows * 2 - 1);
      for (let x = 0; x < cols; x += 1) {
        const edge = 0.86 - c.warmth * 0.06 + (noise(x, y, cols / 24, c.seed + 91, period) - 0.5) * 0.06;
        if (lat < edge) continue;
        cap[y * cols + x] = 1;
        capped += 1;
      }
    }
  }
  // ---- The sea level that leaves the share of sea asked for ----
  // The caps count as land, so the sea is measured among the cells outside them: the whole map still comes out at
  // the share of sea asked for.
  const open = Float32Array.from(capped ? height.filter((_, i) => !cap[i]) : height).sort();
  const seaOpen = capped ? Math.min(0.97, c.sea / Math.max(0.05, 1 - capped / n)) : c.sea;
  const sorted = open;
  const level = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * seaOpen))]!;
  const top = sorted[sorted.length - 1]!;
  const span = Math.max(1e-6, top - level);

  const grid = new Uint8Array(n);
  const heights = new Uint8Array(n);
  const elev = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const e = (height[i]! - level) / span;
    elev[i] = e;
    if (e <= 0) {
      grid[i] = 0;
      heights[i] = Math.max(0, Math.round(SEA_LEVEL - 4 + e * 30));
    } else {
      // Ridges on rugged land.
      const x = i % cols;
      const y = (i - x) / cols;
      const ridge = 1 - Math.abs(fbm(x, y, base / 2.5, c.seed + 31, period, 3) * 2 - 1);
      const lifted = Math.min(1, e + c.rugged * ridge * ridge * e * 0.7);
      elev[i] = lifted;
      heights[i] = Math.round(SEA_LEVEL + 2 + Math.pow(lifted, 1.25) * (255 - SEA_LEVEL - 2));
      grid[i] = 1;
    }
  }

  // ---- Terrains: by height, warmth and wetness ----
  const T = (id: string) => terrainIndex(id);
  const ids = { grass: T('grass'), forest: T('forest'), hills: T('hills'), mountains: T('mountains'), desert: T('desert'), swamp: T('swamp'), snow: T('snow'), meadow: T('meadow'), savanna: T('savanna'), steppe: T('steppe'), pine: T('pine'), jungle: T('jungle'), peaks: T('peaks'), dunes: T('dunes'), tundra: T('tundra'), beach: T('beach') };
  const seaAt = (x: number, y: number) => {
    const xx = wrap ? ((x % cols) + cols) % cols : x;
    if (xx < 0 || y < 0 || xx >= cols || y >= rows) return true;
    return grid[y * cols + xx] === 0;
  };
  for (let y = 0; y < rows; y += 1) {
    const lat = Math.abs((y + 0.5) / rows * 2 - 1);
    for (let x = 0; x < cols; x += 1) {
      const i = y * cols + x;
      if (!grid[i]) continue;
      // Lowlands are commoner than high ground: terrains read a curved height.
      const e = Math.pow(elev[i]!, 1.35);
      const tNoise = (fbm(x, y, base / 1.5, c.seed + 53, period, 3) - 0.5) * 0.25;
      const warm = (wrap ? 1.05 - lat * 1.35 : 0.62) + c.warmth * 0.45 + tNoise - e * 0.35;
      const wet = clamp(c.wet * 0.85 + (fbm(x, y, base / 1.3, c.seed + 71, period, 4) - 0.5) * 0.9 + 0.08, 0, 1);
      let t: number;
      if (e > 0.82) t = warm < 0.2 ? ids.snow : ids.peaks;
      else if (e > 0.62) t = warm < 0.04 ? ids.snow : ids.mountains;
      else if (e > 0.45) t = warm < 0.15 ? ids.tundra : wet > 0.62 ? ids.pine : ids.hills;
      else if (warm < 0.08) t = ids.snow;
      else if (warm < 0.24) t = wet > 0.5 ? ids.pine : ids.tundra;
      else if (warm < 0.46) t = wet > 0.6 ? ids.pine : wet > 0.38 ? ids.grass : ids.steppe;
      else if (warm < 0.74) t = wet > 0.72 ? ids.forest : wet > 0.56 ? ids.meadow : wet > 0.36 ? ids.grass : ids.steppe;
      else t = wet > 0.72 ? ids.jungle : wet > 0.5 ? ids.savanna : wet > 0.3 ? ids.steppe : wet > 0.16 ? ids.desert : ids.dunes;
      if (e < 0.05 && wet > 0.78 && warm > 0.3) t = ids.swamp;
      else if (e < 0.03 && warm > 0.35 && t !== ids.snow && (seaAt(x - 1, y) || seaAt(x + 1, y) || seaAt(x, y - 1) || seaAt(x, y + 1)) && hash2(x, y, c.seed + 5) < 0.7) t = ids.beach;
      grid[i] = t;
    }
  }
  // Ice caps at a planet's poles, over land and sea alike.
  if (capped) {
    for (let i = 0; i < n; i += 1) {
      if (!cap[i]) continue;
      grid[i] = ids.snow;
      heights[i] = Math.max(heights[i]!, SEA_LEVEL + 6);
    }
  }

  // ---- Rivers: from high, wet ground downhill to the sea ----
  const rivers: PaintLine[] = [];
  const landCount = grid.reduce((s, v) => s + (v ? 1 : 0), 0);
  const want = Math.round(c.rivers * Math.min(40, landCount / 2500));
  const onRiver = new Uint8Array(n);
  const sources: number[] = [];
  for (let tries = 0; tries < want * 60 && sources.length < want; tries += 1) {
    const i = Math.floor(rnd() * n);
    if (!grid[i] || grid[i] === ids.snow || elev[i]! < 0.42 || elev[i]! > 0.85) continue;
    const x = i % cols;
    const y = (i - x) / cols;
    if (sources.some((s) => Math.hypot(dxOf(x, s % cols), y - Math.floor(s / cols)) < Math.max(10, cols / 30))) continue;
    sources.push(i);
  }
  for (const s of sources) {
    // On a planet a river carries on across the east–west edge: its points keep going (`ux`), past the
    // picture's edge, which the picture and the map draw on the other side.
    const path: [number, number][] = [];
    let x = s % cols;
    let ux = x;
    let y = Math.floor(s / cols);
    let reachedSea = false;
    for (let step = 0; step < cols + rows; step += 1) {
      const i = y * cols + x;
      path.push([ux, y]);
      if (onRiver[i] && step > 0) {
        reachedSea = true;
        break;
      }
      onRiver[i] = 1;
      let best: [number, number] | null = null;
      let bestH = Infinity;
      for (let oy = -1; oy <= 1; oy += 1)
        for (let ox = -1; ox <= 1; ox += 1) {
          if (!ox && !oy) continue;
          let nx = x + ox;
          const ny = y + oy;
          if (wrap) nx = ((nx % cols) + cols) % cols;
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
          const j = ny * cols + nx;
          const h = grid[j] === 0 ? -1 : heights[j]! + hash2(nx, ny, c.seed + step) * 1.5 + (ox && oy ? 0.4 : 0);
          if (h < bestH && !(onRiver[j] && path.some(([px, py]) => ((px % cols) + cols) % cols === nx && py === ny))) {
            bestH = h;
            best = [nx, ny];
          }
        }
      if (!best) break;
      let dx = best[0] - x;
      if (Math.abs(dx) > 1) dx = dx > 0 ? dx - cols : dx + cols;
      if (bestH > heights[i]! + 3) {
        // A hollow: the river ends in a lake.
        if (path.length > 12) grid[i] = T('lake');
        break;
      }
      x = best[0];
      ux += dx;
      y = best[1];
      if (grid[y * cols + x] === 0) {
        path.push([ux, y]);
        reachedSea = true;
        break;
      }
    }
    if (path.length < 14) continue;
    const points: [number, number][] = path.filter((_, k) => k % 3 === 0 || k === path.length - 1).map(([px, py]) => [Math.round((px + 0.5) * CELL), Math.round((py + 0.5) * CELL)]);
    rivers.push({ id: lineId(), kind: 'river', points: points.slice(0, 800), width: Math.min(8, Math.max(2, Math.round(path.length / 40) + (reachedSea ? 2 : 1))) });
    if (rivers.length >= 40) break;
  }
  return { grid, heights, rivers };
}
