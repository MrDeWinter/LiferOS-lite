/**
 * Painted maps: a map the author paints in LiferOS
 * instead of bringing a picture. Terrain is painted onto a grid of cells (4 picture pixels a cell) with heights beside
 * it, what surrounds the land is chosen (sea, space, lava…), lines (rivers, roads, walls, borders…) are drawn and
 * shaped, and LiferOS renders it all as the map's picture (paintRender.ts), so pins, regions, labels and travel times
 * work as on any map. Pure: the terrains, the surroundings, the sizes, the brushes and what's kept with the map
 * (`WorldMap.painted`).
 */

export const CELL = 4;

/** How a terrain's symbols are drawn (paintRender.ts). */
export type TerrainSymbol =
  | 'none'
  | 'grass'
  | 'meadow'
  | 'fields'
  | 'savanna'
  | 'steppe'
  | 'broadleaf'
  | 'pine'
  | 'jungle'
  | 'deadwood'
  | 'hills'
  | 'mountains'
  | 'peaks'
  | 'volcano'
  | 'mesa'
  | 'desert'
  | 'dunes'
  | 'rocks'
  | 'tundra'
  | 'snow'
  | 'marsh'
  | 'beach'
  | 'water'
  | 'ash'
  | 'crystal';

export interface TerrainDef {
  id: string;
  name: string;
  group: 'around' | 'green' | 'woods' | 'high' | 'dry' | 'wet' | 'strange';
  color: string;
  symbol: TerrainSymbol;
}

/**
 * The terrains, by their number in the grid. The numbers never change (a saved painting keeps them): 0 is whatever
 * surrounds the land, 1–7 were Stage 8's, the rest came with Stage 9.
 */
export const TERRAINS: readonly TerrainDef[] = [
  { id: 'sea', name: 'Surroundings', group: 'around', color: '#4f7da3', symbol: 'none' },
  { id: 'grass', name: 'Grassland', group: 'green', color: '#a9bf78', symbol: 'grass' },
  { id: 'forest', name: 'Broadleaf forest', group: 'woods', color: '#5e8a4e', symbol: 'broadleaf' },
  { id: 'hills', name: 'Hills', group: 'high', color: '#b3a26d', symbol: 'hills' },
  { id: 'mountains', name: 'Mountains', group: 'high', color: '#9a8f82', symbol: 'mountains' },
  { id: 'desert', name: 'Desert', group: 'dry', color: '#e0c98f', symbol: 'desert' },
  { id: 'swamp', name: 'Marsh', group: 'wet', color: '#7f9a72', symbol: 'marsh' },
  { id: 'snow', name: 'Snow and ice', group: 'dry', color: '#eef2f3', symbol: 'snow' },
  { id: 'meadow', name: 'Meadow', group: 'green', color: '#b9cf7e', symbol: 'meadow' },
  { id: 'farmland', name: 'Farmland', group: 'green', color: '#c9c47e', symbol: 'fields' },
  { id: 'savanna', name: 'Savanna', group: 'green', color: '#cdbf72', symbol: 'savanna' },
  { id: 'steppe', name: 'Steppe', group: 'green', color: '#bfb98a', symbol: 'steppe' },
  { id: 'pine', name: 'Pine forest', group: 'woods', color: '#4b6f4a', symbol: 'pine' },
  { id: 'jungle', name: 'Jungle', group: 'woods', color: '#3f7a3c', symbol: 'jungle' },
  { id: 'deadwood', name: 'Dead woods', group: 'woods', color: '#8d8a72', symbol: 'deadwood' },
  { id: 'peaks', name: 'High peaks', group: 'high', color: '#b7b3ad', symbol: 'peaks' },
  { id: 'volcano', name: 'Volcano', group: 'high', color: '#6f5a52', symbol: 'volcano' },
  { id: 'mesa', name: 'Mesa and badlands', group: 'high', color: '#c48a5e', symbol: 'mesa' },
  { id: 'dunes', name: 'Dunes', group: 'dry', color: '#e8cf8c', symbol: 'dunes' },
  { id: 'wasteland', name: 'Rock and wasteland', group: 'dry', color: '#a49a8a', symbol: 'rocks' },
  { id: 'tundra', name: 'Tundra', group: 'dry', color: '#c3c9b4', symbol: 'tundra' },
  { id: 'beach', name: 'Beach and sand', group: 'wet', color: '#ecdcae', symbol: 'beach' },
  { id: 'lake', name: 'Lake', group: 'wet', color: '#6f9cbf', symbol: 'water' },
  { id: 'ash', name: 'Ash and blight', group: 'strange', color: '#7d7670', symbol: 'ash' },
  { id: 'crystal', name: 'Crystal', group: 'strange', color: '#a9c8d8', symbol: 'crystal' },
  { id: 'own', name: 'Your own colour', group: 'strange', color: '#c08ab8', symbol: 'none' },
] as const;
export type TerrainId = string;
export const terrainIndex = (id: TerrainId) => TERRAINS.findIndex((t) => t.id === id);
export const LAKE = terrainIndex('lake');
export const OWN = terrainIndex('own');

export const TERRAIN_GROUPS: { id: TerrainDef['group']; name: string }[] = [
  { id: 'green', name: 'Green' },
  { id: 'woods', name: 'Woods' },
  { id: 'high', name: 'High ground' },
  { id: 'dry', name: 'Dry and cold' },
  { id: 'wet', name: 'Wet' },
  { id: 'strange', name: 'Strange' },
];

/** What surrounds the land, and how its coast is drawn. */
export interface AroundDef {
  id: string;
  name: string;
  /** Its ground, from the middle out. */
  light: string;
  deep: string;
  /** The coast: shallows (water), glow (lava), cliffs (dropping into nothing), frost (ice), or a plain edge. */
  coast: 'shallows' | 'glow' | 'cliffs' | 'frost' | 'edge';
  coastColor: string;
  /** Speckled with stars. */
  stars?: boolean;
  /** Water (a ship goes on it; journeys use it). */
  water?: boolean;
}

export const AROUNDS: readonly AroundDef[] = [
  { id: 'sea', name: 'Sea', light: '#6f9cbf', deep: '#3f6c93', coast: 'shallows', coastColor: '#a9cfe0', water: true },
  { id: 'shallow-sea', name: 'Shallow sea', light: '#8fc3d2', deep: '#5f9fb8', coast: 'shallows', coastColor: '#cfeceb', water: true },
  { id: 'lake', name: 'Lake', light: '#86aec7', deep: '#5d8aab', coast: 'shallows', coastColor: '#bfdbe4', water: true },
  { id: 'space', name: 'Space', light: '#1d2440', deep: '#07091a', coast: 'cliffs', coastColor: '#3b3229', stars: true },
  { id: 'void', name: 'Void (floating islands)', light: '#3a3f58', deep: '#14161f', coast: 'cliffs', coastColor: '#4a3c2e' },
  { id: 'lava', name: 'Lava', light: '#e2631c', deep: '#5d1406', coast: 'glow', coastColor: '#ffb347' },
  { id: 'ice', name: 'Ice sheet', light: '#eef6fa', deep: '#bcd4e2', coast: 'frost', coastColor: '#ffffff' },
  { id: 'sand', name: 'Sand sea', light: '#ecd39a', deep: '#c9a565', coast: 'edge', coastColor: '#b48a4c' },
  { id: 'clouds', name: 'Cloud sea', light: '#f4f6fb', deep: '#b9c3d8', coast: 'cliffs', coastColor: '#8a8f9e' },
  { id: 'underdark', name: 'The underdark (stone)', light: '#4a4540', deep: '#1e1b19', coast: 'edge', coastColor: '#0f0d0c' },
  { id: 'toxic', name: 'Toxic swamp', light: '#7f9a3c', deep: '#2e3d14', coast: 'glow', coastColor: '#c9f25a', water: true },
] as const;
export const aroundOf = (id: string | undefined) => AROUNDS.find((a) => a.id === id) ?? AROUNDS[0]!;

export const ROUGHNESS = ['smooth', 'natural', 'jagged'] as const;
export type Roughness = (typeof ROUGHNESS)[number];

export const PAINT_SIZES = [
  { id: 'province', name: 'A province', width: 2400, height: 1800, kmPerPx: 0.0625, says: 'About 150 km across: a shire, a county, a valley', wrap: false },
  { id: 'island', name: 'An island', width: 1600, height: 1200, kmPerPx: 0.05, says: 'About 80 km across', wrap: false },
  { id: 'region', name: 'A region', width: 2400, height: 1800, kmPerPx: 0.25, says: 'About 600 km across', wrap: false },
  { id: 'country', name: 'A country', width: 3200, height: 2400, kmPerPx: 0.3125, says: 'About 1,000 km across', wrap: false },
  { id: 'continent', name: 'A continent', width: 3600, height: 2700, kmPerPx: 1.2, says: 'About 4,300 km across', wrap: false },
  { id: 'planet', name: 'A whole planet', width: 4096, height: 2048, kmPerPx: 40_075 / 4096, says: 'A world map that wraps east to west, its scale true at the equator', wrap: true },
] as const;
/** How far round a whole planet is, for its scale. */
export const PLANET_SIZES = [
  { id: 'small', name: 'A small world (20,000 km round)', km: 20_000 },
  { id: 'earth', name: 'Earth-sized (40,000 km round)', km: 40_075 },
  { id: 'large', name: 'A large world (60,000 km round)', km: 60_000 },
] as const;
export type PaintSizeId = (typeof PAINT_SIZES)[number]['id'];

/** The kinds of line, each with how it's drawn unless the author says otherwise. */
export const LINE_KINDS = [
  { id: 'river', name: 'River', color: '#4d7fa6', width: 6, dash: 'solid' },
  { id: 'road', name: 'Road', color: '#7a5a3a', width: 3, dash: 'dashed' },
  { id: 'path', name: 'Path', color: '#8a6a48', width: 2, dash: 'dotted' },
  { id: 'searoute', name: 'Sea route', color: '#2f4e6e', width: 2, dash: 'dashed' },
  { id: 'wall', name: 'Wall', color: '#4a4640', width: 5, dash: 'solid' },
  { id: 'border', name: 'Border', color: '#8c3b5a', width: 3, dash: 'dashdot' },
  { id: 'cliff', name: 'Cliff', color: '#5c4b3a', width: 3, dash: 'solid' },
] as const;
export type LineKind = (typeof LINE_KINDS)[number]['id'];
export const LINE_DASHES = ['solid', 'dashed', 'dotted', 'dashdot'] as const;
export type LineDash = (typeof LINE_DASHES)[number];
export const lineKindOf = (id: string) => LINE_KINDS.find((k) => k.id === id) ?? LINE_KINDS[0]!;

export interface PaintLine {
  id: string;
  kind: LineKind;
  /** In the picture's pixels. */
  points: [number, number][];
  width: number;
  /** Its own colour and dash, when not its kind's. */
  color?: string;
  dash?: LineDash;
}

export interface PaintedMap {
  /** The grid, a PNG world file: each cell's terrain in the red channel, its height in the green. */
  gridFile: string;
  cols: number;
  rows: number;
  /** What surrounds the land (AROUNDS). */
  around: string;
  lines: PaintLine[];
  /** Where symbols are scattered and edges roughened, so a map renders the same every time. */
  seed: number;
  roughness: Roughness;
  /** Relief shading from the heights, contour lines, and mountains drawn where the land is high. */
  relief: boolean;
  contours: boolean;
  peaks: boolean;
  /** Ripple lines drawn out from the coast into the water. */
  ripples?: boolean;
  /** "Your own colour". */
  ownColor?: string;
  /** A whole planet: it wraps east to west, so painting carries on across the edge. */
  wrap?: boolean;
}

export const PAINT_LIMITS = { lines: 400, points: 800 } as const;

const isId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,80}$/.test(v);
const isColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
let lineSeq = 0;
export const lineId = () => `line-${Date.now().toString(36)}${(lineSeq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

function cleanLine(raw: unknown, fallbackKind?: LineKind): PaintLine | null {
  const ll = raw as Record<string, unknown>;
  if (!ll || typeof ll !== 'object') return null;
  const pts: [number, number][] = [];
  for (const p of Array.isArray(ll.points) ? ll.points : []) {
    if (Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number' && Number.isFinite(p[0]) && Number.isFinite(p[1])) pts.push([Math.round(p[0]), Math.round(p[1])]);
  }
  if (pts.length < 2) return null;
  const kind = (LINE_KINDS.some((k) => k.id === ll.kind) ? ll.kind : fallbackKind ?? 'river') as LineKind;
  const width = typeof ll.width === 'number' && Number.isFinite(ll.width) ? Math.min(40, Math.max(1, Math.round(ll.width))) : lineKindOf(kind).width;
  return {
    id: isId(ll.id) ? ll.id : lineId(),
    kind,
    points: pts.slice(0, PAINT_LIMITS.points),
    width,
    ...(isColor(ll.color) ? { color: ll.color.toLowerCase() } : {}),
    ...((LINE_DASHES as readonly string[]).includes(ll.dash as string) ? { dash: ll.dash as LineDash } : {}),
  };
}

export function cleanPainted(raw: unknown): PaintedMap | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const cols = typeof r.cols === 'number' ? Math.round(r.cols) : 0;
  const rows = typeof r.rows === 'number' ? Math.round(r.rows) : 0;
  if (!isId(r.gridFile) || cols < 10 || rows < 10 || cols > 2000 || rows > 2000) return undefined;
  const lines: PaintLine[] = [];
  const seen = new Set<string>();
  const take = (list: unknown, kind?: LineKind) => {
    for (const l of Array.isArray(list) ? list : []) {
      const clean = cleanLine(l, kind);
      if (!clean) continue;
      if (seen.has(clean.id)) clean.id = lineId();
      seen.add(clean.id);
      lines.push(clean);
    }
  };
  take(r.lines);
  // Stage 8 kept rivers and roads apart.
  take(r.rivers, 'river');
  take(r.roads, 'road');
  return {
    gridFile: r.gridFile,
    cols,
    rows,
    around: AROUNDS.some((a) => a.id === r.around) ? (r.around as string) : 'sea',
    lines: lines.slice(0, PAINT_LIMITS.lines),
    seed: typeof r.seed === 'number' && Number.isFinite(r.seed) ? Math.abs(Math.round(r.seed)) % 1_000_000 : 1,
    roughness: (ROUGHNESS as readonly string[]).includes(r.roughness as string) ? (r.roughness as Roughness) : 'natural',
    relief: r.relief !== false,
    contours: r.contours === true,
    peaks: r.peaks === true,
    ...(r.ripples === true ? { ripples: true } : {}),
    ...(isColor(r.ownColor) ? { ownColor: r.ownColor.toLowerCase() } : {}),
    ...(r.wrap === true ? { wrap: true } : {}),
  };
}

/** An empty grid: all surroundings. */
export const blankGrid = (cols: number, rows: number) => new Uint8Array(cols * rows);
/** Flat heights: the land a little above the surroundings. */
export const blankHeights = (cols: number, rows: number) => new Uint8Array(cols * rows).fill(SEA_LEVEL);
export const SEA_LEVEL = 40;

/** A number from 0 to 1 for a cell, the same every time for the same seed. */
export function hash2(x: number, y: number, seed: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth noise (value noise, bilinear), 0 to 1, with features about `scale` cells across. */
export function valueNoise(x: number, y: number, scale: number, seed: number): number {
  const fx = x / scale;
  const fy = y / scale;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const a = hash2(x0, y0, seed);
  const b = hash2(x0 + 1, y0, seed);
  const c = hash2(x0, y0 + 1, seed);
  const d = hash2(x0 + 1, y0 + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** What a brush puts down: land (raises grassland, leaves land alone), the surroundings, or a terrain. */
export type BrushTool = 'land' | 'sea' | TerrainId;

export interface BrushOptions {
  /** A crisp circle, or an edge roughened by noise. */
  edge?: 'hard' | 'ragged';
  /** 0 to 1: how many cells under the brush it paints (less leaves a speckled mix). */
  strength?: number;
  seed?: number;
  /** The painting wraps east to west: a brush over one edge carries on at the other. */
  wrap?: boolean;
}

/** The value a brush puts in a cell that holds `was` (or `was` itself when it leaves the cell alone). */
function valueFor(tool: BrushTool, was: number): number {
  if (tool === 'land') return was === 0 ? 1 : was;
  if (tool === 'sea') return 0;
  const v = terrainIndex(tool);
  if (v < 0) return was;
  // A terrain paints land only; a lake may be painted into the land too.
  return was === 0 ? 0 : v;
}

/**
 * Paints a round brush at (cx, cy) in cells. Land raises grassland out of the surroundings (and leaves painted land
 * alone), sea floods everything under it, and a terrain changes only land. Answers how many cells changed.
 */
export function brush(grid: Uint8Array, cols: number, rows: number, cx: number, cy: number, radius: number, tool: BrushTool, options: BrushOptions = {}): number {
  const r = Math.max(0.5, radius);
  const ragged = options.edge === 'ragged';
  const strength = Math.min(1, Math.max(0.02, options.strength ?? 1));
  const seed = options.seed ?? 1;
  const reach = ragged ? r * 1.3 : r;
  const wrap = options.wrap === true;
  let changed = 0;
  for (let y = Math.max(0, Math.floor(cy - reach)); y <= Math.min(rows - 1, Math.ceil(cy + reach)); y += 1) {
    for (let ux = wrap ? Math.floor(cx - reach) : Math.max(0, Math.floor(cx - reach)); ux <= (wrap ? Math.ceil(cx + reach) : Math.min(cols - 1, Math.ceil(cx + reach))); ux += 1) {
      const x = wrap ? ((ux % cols) + cols) % cols : ux;
      const d = Math.hypot(ux - cx, y - cy);
      const edge = ragged ? r * (0.72 + 0.56 * valueNoise(x, y, Math.max(2, r / 2.5), seed)) : r;
      if (d > edge) continue;
      if (strength < 1 && hash2(x, y, seed + 17) > strength) continue;
      const i = y * cols + x;
      const was = grid[i]!;
      const next = valueFor(tool, was);
      if (next !== was) {
        grid[i] = next;
        changed += 1;
      }
    }
  }
  return changed;
}

/** A brush stroke from one point to the next, painted every half radius. */
export function brushStroke(grid: Uint8Array, cols: number, rows: number, from: [number, number], to: [number, number], radius: number, tool: BrushTool, options: BrushOptions = {}): number {
  const d = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const steps = Math.max(1, Math.ceil(d / Math.max(0.5, radius / 2)));
  let changed = 0;
  for (let s = 0; s <= steps; s += 1) changed += brush(grid, cols, rows, from[0] + ((to[0] - from[0]) * s) / steps, from[1] + ((to[1] - from[1]) * s) / steps, radius, tool, options);
  return changed;
}

export type HeightTool = 'raise' | 'lower' | 'smooth' | 'flatten';

/**
 * Changes heights under a soft round brush: raise and lower by up to `strength` × 24 a dab, smooth towards the
 * neighbours' average, flatten towards `level` (the height where the stroke began). Answers how many changed.
 */
export function heightBrush(heights: Uint8Array, cols: number, rows: number, cx: number, cy: number, radius: number, tool: HeightTool, strength = 0.5, level = SEA_LEVEL, wrap = false): number {
  const r = Math.max(0.5, radius);
  const s = Math.min(1, Math.max(0.02, strength));
  let changed = 0;
  const source = tool === 'smooth' ? heights.slice() : heights;
  for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(rows - 1, Math.ceil(cy + r)); y += 1) {
    for (let ux = wrap ? Math.floor(cx - r) : Math.max(0, Math.floor(cx - r)); ux <= (wrap ? Math.ceil(cx + r) : Math.min(cols - 1, Math.ceil(cx + r))); ux += 1) {
      const x = wrap ? ((ux % cols) + cols) % cols : ux;
      const d = Math.hypot(ux - cx, y - cy);
      if (d > r) continue;
      const fall = Math.cos((d / r) * (Math.PI / 2)) ** 2;
      const i = y * cols + x;
      const was = heights[i]!;
      let next = was;
      if (tool === 'raise') next = was + 24 * s * fall;
      else if (tool === 'lower') next = was - 24 * s * fall;
      else if (tool === 'flatten') next = was + (level - was) * s * fall;
      else {
        let sum = 0;
        let n = 0;
        for (let oy = -1; oy <= 1; oy += 1) for (let ox = -1; ox <= 1; ox += 1) {
          const nx = x + ox;
          const ny = y + oy;
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
          sum += source[ny * cols + nx]!;
          n += 1;
        }
        next = was + (sum / n - was) * s * fall;
      }
      const v = Math.max(0, Math.min(255, Math.round(next)));
      if (v !== was) {
        heights[i] = v;
        changed += 1;
      }
    }
  }
  return changed;
}

/** Fills the area of one terrain around (x, y) (its four neighbours, like a bucket). Answers how many changed. */
export function fillArea(grid: Uint8Array, cols: number, rows: number, x: number, y: number, tool: BrushTool, wrap = false): number {
  const sx = Math.floor(x);
  const sy = Math.floor(y);
  if (sx < 0 || sy < 0 || sx >= cols || sy >= rows) return 0;
  const target = grid[sy * cols + sx]!;
  const next = valueFor(tool, target);
  if (next === target) return 0;
  const stack = [sy * cols + sx];
  const seen = new Uint8Array(cols * rows);
  let changed = 0;
  while (stack.length) {
    const i = stack.pop()!;
    if (seen[i] || grid[i] !== target) continue;
    seen[i] = 1;
    grid[i] = next;
    changed += 1;
    const cx = i % cols;
    const cy = (i - cx) / cols;
    if (cx > 0) stack.push(i - 1);
    else if (wrap) stack.push(i + cols - 1);
    if (cx < cols - 1) stack.push(i + 1);
    else if (wrap) stack.push(i - cols + 1);
    if (cy > 0) stack.push(i - cols);
    if (cy < rows - 1) stack.push(i + cols);
  }
  return changed;
}

/** Whether a point is inside a polygon (even–odd). */
export function insidePolygon(points: [number, number][], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i]!;
    const [xj, yj] = points[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-9) + xi) inside = !inside;
  }
  return inside;
}

/** Fills a polygon (in cells) with a brush's value, cell by cell (a lasso or a drawn shape). */
export function fillPolygon(grid: Uint8Array, cols: number, rows: number, points: [number, number][], tool: BrushTool): number {
  if (points.length < 3) return 0;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  let changed = 0;
  for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(rows - 1, Math.ceil(Math.max(...ys))); y += 1) {
    for (let x = Math.max(0, Math.floor(Math.min(...xs))); x <= Math.min(cols - 1, Math.ceil(Math.max(...xs))); x += 1) {
      if (!insidePolygon(points, x + 0.5, y + 0.5)) continue;
      const i = y * cols + x;
      const next = valueFor(tool, grid[i]!);
      if (next !== grid[i]) {
        grid[i] = next;
        changed += 1;
      }
    }
  }
  return changed;
}

/** The terrain in a cell (its id), for the Pick tool. */
export function terrainAt(grid: Uint8Array, cols: number, rows: number, x: number, y: number): TerrainId | null {
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  if (cx < 0 || cy < 0 || cx >= cols || cy >= rows) return null;
  return TERRAINS[grid[cy * cols + cx]!]?.id ?? null;
}

/** How much of the map is land, 0 to 1 (a lake counts as land: it's inside it). */
export function landShare(grid: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < grid.length; i += 1) if (grid[i]) n += 1;
  return grid.length ? n / grid.length : 0;
}

/** The terrains a painting uses, most first (for the legend and the agents). */
export function terrainsUsed(grid: Uint8Array): { id: TerrainId; share: number }[] {
  const counts = new Map<number, number>();
  for (let i = 0; i < grid.length; i += 1) counts.set(grid[i]!, (counts.get(grid[i]!) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([v, n]) => ({ id: TERRAINS[v]?.id ?? 'grass', share: n / grid.length }));
}

// ---- Lines ----

/** The distance from a point to a segment. */
function segDistance(x: number, y: number, a: [number, number], b: [number, number]): { d: number; t: number } {
  const len2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1;
  const t = Math.max(0, Math.min(1, ((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / len2));
  return { d: Math.hypot(x - (a[0] + t * (b[0] - a[0])), y - (a[1] + t * (b[1] - a[1]))), t };
}

/** The line nearest (x, y) within `most` pixels, or -1. */
export function nearestLine(lines: PaintLine[], x: number, y: number, most: number): number {
  let best = -1;
  let bestD = most;
  lines.forEach((l, i) => {
    for (let k = 1; k < l.points.length; k += 1) {
      const { d } = segDistance(x, y, l.points[k - 1]!, l.points[k]!);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
  });
  return best;
}

/** The point of a line nearest (x, y) within `most`, or -1. */
export function nearestPoint(line: PaintLine, x: number, y: number, most: number): number {
  let best = -1;
  let bestD = most;
  line.points.forEach(([px, py], i) => {
    const d = Math.hypot(px - x, py - y);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

export function movePoint(line: PaintLine, index: number, to: [number, number]): PaintLine {
  if (index < 0 || index >= line.points.length) return line;
  return { ...line, points: line.points.map((p, i) => (i === index ? [Math.round(to[0]), Math.round(to[1])] : p)) };
}

/** A point added on the line where (x, y) is nearest it. */
export function insertPoint(line: PaintLine, x: number, y: number): { line: PaintLine; index: number } {
  let best = 1;
  let bestD = Infinity;
  for (let k = 1; k < line.points.length; k += 1) {
    const { d } = segDistance(x, y, line.points[k - 1]!, line.points[k]!);
    if (d < bestD) {
      bestD = d;
      best = k;
    }
  }
  const points = [...line.points];
  points.splice(best, 0, [Math.round(x), Math.round(y)]);
  return { line: { ...line, points }, index: best };
}

/** A line without one of its points (a line keeps two at least: answers null when it would have fewer). */
export function removePoint(line: PaintLine, index: number): PaintLine | null {
  if (line.points.length <= 2) return null;
  return { ...line, points: line.points.filter((_, i) => i !== index) };
}

/** A line split in two at one of its points (both keep that point). */
export function splitLine(line: PaintLine, index: number): [PaintLine, PaintLine] | null {
  if (index <= 0 || index >= line.points.length - 1) return null;
  return [
    { ...line, points: line.points.slice(0, index + 1) },
    { ...line, id: lineId(), points: line.points.slice(index) },
  ];
}

/**
 * Takes away the parts of lines within `radius` of (x, y): a line loses the points there and falls into pieces
 * where it was cut (pieces of fewer than two points go). Segments passing through the circle without a point in it
 * are cut too.
 */
export function eraseLines(lines: PaintLine[], x: number, y: number, radius: number): PaintLine[] {
  const out: PaintLine[] = [];
  for (const l of lines) {
    // A segment crossing the circle gets points where it meets the circle's edge (just outside it) and one inside, so
    // the line is cut exactly there.
    const dense: [number, number][] = [l.points[0]!];
    const edge = radius * 1.02;
    for (let k = 1; k < l.points.length; k += 1) {
      const a = l.points[k - 1]!;
      const b = l.points[k]!;
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const qa = dx * dx + dy * dy;
      const qb = 2 * ((a[0] - x) * dx + (a[1] - y) * dy);
      const qc = (a[0] - x) ** 2 + (a[1] - y) ** 2 - edge * edge;
      const disc = qb * qb - 4 * qa * qc;
      if (qa > 0 && disc > 0) {
        const t1 = (-qb - Math.sqrt(disc)) / (2 * qa);
        const t2 = (-qb + Math.sqrt(disc)) / (2 * qa);
        const at = (t: number): [number, number] => [a[0] + dx * t, a[1] + dy * t];
        if (t1 > 0 && t1 < 1) dense.push(at(t1));
        const mid = Math.max(0, Math.min(1, (t1 + t2) / 2));
        if (t2 > 0 && t1 < 1) dense.push(at(mid));
        if (t2 > 0 && t2 < 1) dense.push(at(t2));
      }
      dense.push(b);
    }
    let piece: [number, number][] = [];
    const pieces: [number, number][][] = [];
    for (const p of dense) {
      if (Math.hypot(p[0] - x, p[1] - y) < radius) {
        if (piece.length) pieces.push(piece);
        piece = [];
      } else piece.push(p);
    }
    if (piece.length) pieces.push(piece);
    const kept = pieces.filter((p) => p.length >= 2);
    if (kept.length === 1 && kept[0]!.length === dense.length) {
      out.push(l);
      continue;
    }
    kept.forEach((points, i) => out.push({ ...l, id: i === 0 ? l.id : lineId(), points }));
  }
  return out;
}

/** Fewer points along a hand-drawn line (one every `step` pixels at least). */
export function thinLine(points: [number, number][], step = 6): [number, number][] {
  if (points.length < 3) return points;
  const out: [number, number][] = [points[0]!];
  for (const p of points.slice(1, -1)) {
    const last = out[out.length - 1]!;
    if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= step) out.push(p);
  }
  out.push(points[points.length - 1]!);
  return out;
}

/** A line made smooth (Chaikin's corner cutting, twice). */
export function smoothLine(points: [number, number][], rounds = 2): [number, number][] {
  let pts = points;
  for (let r = 0; r < rounds && pts.length > 2; r += 1) {
    const next: [number, number][] = [pts[0]!];
    for (let i = 0; i < pts.length - 1; i += 1) {
      const [ax, ay] = pts[i]!;
      const [bx, by] = pts[i + 1]!;
      next.push([ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25], [ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75]);
    }
    next.push(pts[pts.length - 1]!);
    pts = next;
  }
  return pts;
}

/** A seeded random number generator (mulberry32): the same map scatters its symbols the same way every time. */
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

/** Contour lines of a height grid at one level, as segments in cells (marching squares). */
export function contourSegments(heights: Uint8Array, cols: number, rows: number, level: number, mask?: Uint8Array): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  const h = (x: number, y: number) => heights[y * cols + x]!;
  const lerp = (a: number, b: number) => (level - a) / (b - a || 1e-9);
  for (let y = 0; y < rows - 1; y += 1) {
    for (let x = 0; x < cols - 1; x += 1) {
      if (mask && !(mask[y * cols + x] && mask[y * cols + x + 1] && mask[(y + 1) * cols + x] && mask[(y + 1) * cols + x + 1])) continue;
      const a = h(x, y);
      const b = h(x + 1, y);
      const c = h(x + 1, y + 1);
      const d = h(x, y + 1);
      const idx = (a >= level ? 8 : 0) | (b >= level ? 4 : 0) | (c >= level ? 2 : 0) | (d >= level ? 1 : 0);
      if (idx === 0 || idx === 15) continue;
      const top: [number, number] = [x + lerp(a, b), y];
      const right: [number, number] = [x + 1, y + lerp(b, c)];
      const bottom: [number, number] = [x + lerp(d, c), y + 1];
      const left: [number, number] = [x, y + lerp(a, d)];
      const seg = (p: [number, number], q: [number, number]) => out.push([p[0], p[1], q[0], q[1]]);
      switch (idx) {
        case 1: case 14: seg(left, bottom); break;
        case 2: case 13: seg(bottom, right); break;
        case 3: case 12: seg(left, right); break;
        case 4: case 11: seg(top, right); break;
        case 6: case 9: seg(top, bottom); break;
        case 7: case 8: seg(left, top); break;
        case 5: seg(left, top); seg(bottom, right); break;
        case 10: seg(top, right); seg(left, bottom); break;
      }
    }
  }
  return out;
}

/** The light on a cell from the north-west, 0 (shadow) to 1, from the heights' slope (1 is flat ground). */
export function shadeAt(heights: Uint8Array, cols: number, rows: number, x: number, y: number, steep = 6): number {
  const h = (cx: number, cy: number) => heights[Math.min(rows - 1, Math.max(0, cy)) * cols + Math.min(cols - 1, Math.max(0, cx))]!;
  const dx = ((h(x + 1, y) - h(x - 1, y)) / 2) * (steep / 64);
  const dy = ((h(x, y + 1) - h(x, y - 1)) / 2) * (steep / 64);
  // Light from the north-west, a little above.
  const lx = -0.6;
  const ly = -0.6;
  const lz = 0.53;
  const len = Math.hypot(dx, dy, 1);
  const dot = (-dx * lx - dy * ly + lz) / len;
  return Math.max(0, Math.min(1, dot / lz));
}
