import { ASSETS_BY_ID, assetById, isOwnAssetId } from './mapAssets';
import { area, bboxOf, centroid, pointInPolygon, polylineLength, r1, type P2 } from './cityGeom';

/**
 * City maps: a map whose picture LiferOS draws from the city's own parts —
 * districts, streets, squares and parks, blocks and buildings, walls with gates and towers, rivers, canals, lakes and
 * the sea, fields outside, and landmarks from LiferOS's assets. A plan is generated from a few choices and a seed
 * (cityGen.ts, LiferOS's own algorithm) or built by hand, and every part is the author's to change. The plan is kept
 * as a world file (it can hold thousands of buildings); the map's row keeps where it is and a summary
 * (`WorldMap.city`). Points are in the picture's pixels; lengths in the world are metres (`metresPerPx`).
 * Pure: the editor, rendering, saving and agents share it.
 */

export type { P2 } from './cityGeom';

export const CITY_SIZES = [
  { id: 'hamlet', name: 'Hamlet', radiusM: 90, cells: 7, lotM: 16, keep: 0.4, fill: 0.2, gates: 2, districts: 1, riverM: 9, says: 'A handful of houses by a road.' },
  { id: 'village', name: 'Village', radiusM: 190, cells: 16, lotM: 17, keep: 0.5, fill: 0.24, gates: 3, districts: 2, riverM: 14, says: 'A few dozen houses round a green.' },
  { id: 'town', name: 'Town', radiusM: 380, cells: 38, lotM: 17, keep: 0.8, fill: 0.3, gates: 3, districts: 4, riverM: 22, says: 'A market town of several hundred houses.' },
  { id: 'city', name: 'City', radiusM: 650, cells: 85, lotM: 18, keep: 0.9, fill: 0.34, gates: 4, districts: 6, riverM: 32, says: 'A city of a few thousand houses.' },
  { id: 'big', name: 'Big city', radiusM: 1000, cells: 160, lotM: 22, keep: 0.92, fill: 0.37, gates: 5, districts: 8, riverM: 45, says: 'A great city: many quarters, many gates.' },
  { id: 'metropolis', name: 'Metropolis', radiusM: 1500, cells: 280, lotM: 28, keep: 0.94, fill: 0.4, gates: 6, districts: 11, riverM: 60, says: 'The greatest city of its age.' },
] as const;
export type CitySize = (typeof CITY_SIZES)[number]['id'];
export const citySizeOf = (id: unknown) => CITY_SIZES.find((s) => s.id === id) ?? CITY_SIZES[2];

export const CITY_WATERS = [
  { id: 'none', name: 'No water' },
  { id: 'river', name: 'A river' },
  { id: 'coast', name: 'A coast' },
  { id: 'both', name: 'A river and a coast' },
] as const;
export type CityWaterChoice = (typeof CITY_WATERS)[number]['id'];
export const SIDES = ['north', 'east', 'south', 'west'] as const;
export type Side = (typeof SIDES)[number];
export const CITY_SHAPES = [
  { id: 'round', name: 'Round' },
  { id: 'long', name: 'Long' },
  { id: 'river', name: 'Along the river' },
] as const;
export type CityShape = (typeof CITY_SHAPES)[number]['id'];
/** How its streets are laid: grown over time round the market, or a grid. */
export const CITY_LAYOUTS = [
  { id: 'organic', name: 'Grown over time' },
  { id: 'grid', name: 'A grid of streets' },
] as const;
export type CityLayout = (typeof CITY_LAYOUTS)[number]['id'];
/** A city's age: which landmarks it gets. */
export const CITY_ERAS = [
  { id: 'medieval', name: 'Medieval' },
  { id: 'fantasy', name: 'Fantasy' },
  { id: 'wartime', name: 'The world wars' },
  { id: 'modern', name: 'Contemporary' },
  { id: 'scifi', name: 'Science fiction' },
] as const;
export type CityEra = (typeof CITY_ERAS)[number]['id'];
/** The age a world's genre gives its cities, and whether they're walled by default. */
export function eraOfGenre(genre: string | undefined): CityEra {
  if (genre === 'fantasy') return 'fantasy';
  if (genre === 'contemporary') return 'modern';
  if (genre === 'science-fiction') return 'scifi';
  if (genre === 'world-wars') return 'wartime';
  return 'medieval';
}
export const choicesForGenre = (genre: string | undefined): CityChoices => {
  const era = eraOfGenre(genre);
  return { ...DEFAULT_CHOICES, era, walls: era === 'medieval' || era === 'fantasy', layout: era === 'modern' || era === 'scifi' ? 'grid' : 'organic' };
};

/** What a city is generated from. */
export interface CityChoices {
  size: CitySize;
  water: CityWaterChoice;
  /** Which side the coast is on (and the side a river runs towards when there's both). */
  side: Side;
  walls: boolean;
  citadel: boolean;
  temple: boolean;
  harbour: boolean;
  shape: CityShape;
  /** Farmland and woods outside. */
  fields: boolean;
  /** Its age: medieval, fantasy, contemporary or science fiction. */
  era: CityEra;
  /** Its streets grown over time, or a grid. */
  layout: CityLayout;
}
export const DEFAULT_CHOICES: CityChoices = { size: 'town', water: 'river', side: 'south', walls: true, citadel: false, temple: true, harbour: false, shape: 'round', fields: true, era: 'medieval', layout: 'organic' };

export const DISTRICT_KINDS = [
  { id: 'market', name: 'Market', color: '#d9a441' },
  { id: 'noble', name: 'Noble quarter', color: '#8a63c9' },
  { id: 'homes', name: 'Homes', color: '#c98a5a' },
  { id: 'crafts', name: 'Crafts', color: '#7d8f4a' },
  { id: 'docks', name: 'Docks', color: '#3f7fb0' },
  { id: 'temple', name: 'Temple quarter', color: '#e3c770' },
  { id: 'slums', name: 'Slums', color: '#8c7a62' },
  { id: 'citadel', name: 'Citadel', color: '#9b4a48' },
  { id: 'gardens', name: 'Gardens', color: '#5f9a55' },
  { id: 'farms', name: 'Farms', color: '#b6a35a' },
] as const;
export type DistrictKind = (typeof DISTRICT_KINDS)[number]['id'];
export const districtKindOf = (id: unknown) => DISTRICT_KINDS.find((k) => k.id === id) ?? DISTRICT_KINDS[2];

export const STREET_KINDS = [
  { id: 'main', name: 'Main street', metres: 9 },
  { id: 'side', name: 'Side street', metres: 5.5 },
  { id: 'alley', name: 'Alley', metres: 2.6 },
  { id: 'road', name: 'Country road', metres: 6 },
  { id: 'pier', name: 'Pier', metres: 7 },
] as const;
export type StreetKind = (typeof STREET_KINDS)[number]['id'];
export const streetKindOf = (id: unknown) => STREET_KINDS.find((k) => k.id === id) ?? STREET_KINDS[1];

export const WATER_KINDS = [
  { id: 'river', name: 'River', line: true },
  { id: 'canal', name: 'Canal', line: true },
  { id: 'lake', name: 'Lake or pond', line: false },
  { id: 'sea', name: 'Sea', line: false },
] as const;
export type CityWaterKind = (typeof WATER_KINDS)[number]['id'];

export const AREA_KINDS = [
  { id: 'square', name: 'Square' },
  { id: 'park', name: 'Park or green' },
  { id: 'field', name: 'Field' },
  { id: 'woods', name: 'Woods' },
  { id: 'meadow', name: 'Meadow' },
  { id: 'graveyard', name: 'Graveyard' },
] as const;
export type CityAreaKind = (typeof AREA_KINDS)[number]['id'];

export const CITY_STYLES = [
  { id: 'ink', name: 'Ink' },
  { id: 'colour', name: 'Colour' },
  { id: 'blueprint', name: 'Blueprint' },
] as const;
export type CityStyle = (typeof CITY_STYLES)[number]['id'];

export interface CityStreet {
  id: string;
  kind: StreetKind;
  points: P2[];
  name?: string;
}
export interface CityWall {
  id: string;
  points: P2[];
  closed: boolean;
  towers: boolean;
  /** Gates, as points on the wall. */
  gates: P2[];
}
export interface CityWater {
  id: string;
  kind: CityWaterKind;
  /** A river's or canal's line, or a lake's or the sea's outline. */
  points: P2[];
  /** A river's or canal's width in pixels. */
  width?: number;
  name?: string;
}
export interface CityBlock {
  id: string;
  points: P2[];
}
export interface CityBuilding {
  id: string;
  points: P2[];
  /** A bigger or grander building (halls, a keep's yards). */
  large?: boolean;
}
export interface CityArea {
  id: string;
  kind: CityAreaKind;
  points: P2[];
  name?: string;
  /** Which way a field's furrows run, in degrees. */
  turn?: number;
}
export interface CityDistrict {
  id: string;
  kind: DistrictKind;
  name: string;
  points: P2[];
}
export interface CityLandmark {
  id: string;
  /** One of LiferOS's assets (mapAssets.ts). */
  asset: string;
  x: number;
  y: number;
  /** Its width in pixels. */
  size: number;
  rotation?: number;
  name?: string;
  ink?: string;
  fill?: string;
}

export interface CityPlan {
  v: 1;
  width: number;
  height: number;
  metresPerPx: number;
  seed: number;
  /** What it was generated from, when it was. */
  choices?: CityChoices;
  style: CityStyle;
  showDistrictNames: boolean;
  showStreetNames: boolean;
  water: CityWater[];
  areas: CityArea[];
  districts: CityDistrict[];
  blocks: CityBlock[];
  streets: CityStreet[];
  walls: CityWall[];
  buildings: CityBuilding[];
  landmarks: CityLandmark[];
}

/** What the map's row keeps of its city: where the plan is, and enough to describe it without reading it. */
export interface MapCity {
  planFile: string;
  size?: CitySize;
  style: CityStyle;
  buildings: number;
  districts: number;
  /** What the map maker's legend lists of the city: its kinds of district and its landmarks' assets, once each. */
  legend?: { districts: DistrictKind[]; landmarks: string[] };
}

export const CITY_LIMITS = {
  buildings: 14_000,
  blocks: 3_000,
  streets: 4_000,
  walls: 60,
  water: 60,
  areas: 1_200,
  districts: 60,
  landmarks: 600,
  points: 600,
  name: 80,
  /** The picture's size LiferOS draws a city at. */
  width: 3600,
  height: 2700,
} as const;

export const CITY_COLLECTIONS = ['water', 'areas', 'districts', 'blocks', 'streets', 'walls', 'buildings', 'landmarks'] as const;
export type CityCollection = (typeof CITY_COLLECTIONS)[number];
export type CityRef = { in: CityCollection; id: string };

// ---- Cleaning -------------------------------------------------------------------------------------------------------

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\u0000/g, '').trim().slice(0, max) : '');
const isId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,80}$/.test(v);
const num = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);
/** `v` when it's one of the list's ids (or strings), else the fallback. */
const oneOf = <T extends string>(v: unknown, list: readonly (string | { id: string })[], fallback: T): T => {
  const ids = list.map((x) => (typeof x === 'string' ? x : x.id));
  return ids.includes(v as string) ? (v as T) : fallback;
};
const hex = (v: unknown) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : undefined);

function pointsOf(v: unknown, w: number, h: number, least: number): P2[] | null {
  if (!Array.isArray(v)) return null;
  const out: P2[] = [];
  for (const p of v.slice(0, CITY_LIMITS.points)) {
    if (!Array.isArray(p) || typeof p[0] !== 'number' || typeof p[1] !== 'number' || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
    const q: P2 = [r1(Math.min(w * 2, Math.max(-w, p[0]))), r1(Math.min(h * 2, Math.max(-h, p[1])))];
    const last = out[out.length - 1];
    if (last && last[0] === q[0] && last[1] === q[1]) continue;
    out.push(q);
  }
  return out.length >= least ? out : null;
}

export function cleanChoices(raw: unknown): CityChoices {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const water = oneOf(r.water, CITY_WATERS, DEFAULT_CHOICES.water);
  return {
    size: oneOf(r.size, CITY_SIZES, DEFAULT_CHOICES.size),
    water,
    side: oneOf(r.side, SIDES, DEFAULT_CHOICES.side),
    walls: typeof r.walls === 'boolean' ? r.walls : DEFAULT_CHOICES.walls,
    citadel: r.citadel === true,
    temple: typeof r.temple === 'boolean' ? r.temple : DEFAULT_CHOICES.temple,
    harbour: r.harbour === true && water !== 'none',
    shape: oneOf(r.shape, CITY_SHAPES, 'round'),
    fields: typeof r.fields === 'boolean' ? r.fields : true,
    era: oneOf(r.era, CITY_ERAS, 'medieval'),
    layout: oneOf(r.layout, CITY_LAYOUTS, 'organic'),
  };
}

/** A plan as kept: unknown parts dropped, ids unique, every list within its limit. */
export function cleanCityPlan(raw: unknown): CityPlan | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const width = Math.round(num(r.width, 200, 8000, 0));
  const height = Math.round(num(r.height, 200, 8000, 0));
  if (!width || !height) return null;
  const ids = new Set<string>();
  const fresh = (v: unknown) => {
    if (!isId(v) || ids.has(v)) return null;
    ids.add(v);
    return v;
  };
  const list = <T>(v: unknown, max: number, make: (o: Record<string, unknown>, id: string) => T | null): T[] => {
    const out: T[] = [];
    for (const x of Array.isArray(v) ? v : []) {
      if (out.length >= max) break;
      if (!x || typeof x !== 'object') continue;
      const o = x as Record<string, unknown>;
      const id = fresh(o.id);
      if (!id) continue;
      const made = make(o, id);
      if (made) out.push(made);
    }
    return out;
  };
  const name = (o: Record<string, unknown>) => {
    const n = str(o.name, CITY_LIMITS.name);
    return n ? { name: n } : {};
  };
  const water = list(r.water, CITY_LIMITS.water, (o, id): CityWater | null => {
    const kind = oneOf(o.kind, WATER_KINDS, 'river');
    const line = kind === 'river' || kind === 'canal';
    const points = pointsOf(o.points, width, height, line ? 2 : 3);
    if (!points) return null;
    return { id, kind, points, ...(line ? { width: r1(num(o.width, 2, 800, 30)) } : {}), ...name(o) };
  });
  const areas = list(r.areas, CITY_LIMITS.areas, (o, id): CityArea | null => {
    const points = pointsOf(o.points, width, height, 3);
    if (!points) return null;
    return { id, kind: oneOf(o.kind, AREA_KINDS, 'square'), points, ...name(o), ...(typeof o.turn === 'number' && Number.isFinite(o.turn) ? { turn: Math.round(num(o.turn, -180, 180, 0)) } : {}) };
  });
  const districts = list(r.districts, CITY_LIMITS.districts, (o, id): CityDistrict | null => {
    const points = pointsOf(o.points, width, height, 3);
    if (!points) return null;
    const kind = oneOf(o.kind, DISTRICT_KINDS, 'homes');
    return { id, kind, name: str(o.name, CITY_LIMITS.name) || districtKindOf(kind).name, points };
  });
  const blocks = list(r.blocks, CITY_LIMITS.blocks, (o, id): CityBlock | null => {
    const points = pointsOf(o.points, width, height, 3);
    return points ? { id, points } : null;
  });
  const streets = list(r.streets, CITY_LIMITS.streets, (o, id): CityStreet | null => {
    const points = pointsOf(o.points, width, height, 2);
    return points ? { id, kind: oneOf(o.kind, STREET_KINDS, 'side'), points, ...name(o) } : null;
  });
  const walls = list(r.walls, CITY_LIMITS.walls, (o, id): CityWall | null => {
    const points = pointsOf(o.points, width, height, 2);
    if (!points) return null;
    const gates = (pointsOf(o.gates, width, height, 1) ?? []).slice(0, 40);
    return { id, points, closed: o.closed === true && points.length >= 3, towers: o.towers !== false, gates };
  });
  const buildings = list(r.buildings, CITY_LIMITS.buildings, (o, id): CityBuilding | null => {
    const points = pointsOf(o.points, width, height, 3);
    return points ? { id, points, ...(o.large === true ? { large: true } : {}) } : null;
  });
  const landmarks = list(r.landmarks, CITY_LIMITS.landmarks, (o, id): CityLandmark | null => {
    // An author's own asset too: its id says what it is, before its picture is read.
    if (typeof o.asset !== 'string' || !(ASSETS_BY_ID.has(o.asset) || isOwnAssetId(o.asset)) || typeof o.x !== 'number' || typeof o.y !== 'number') return null;
    return {
      id,
      asset: o.asset,
      x: r1(num(o.x, -width, width * 2, 0)),
      y: r1(num(o.y, -height, height * 2, 0)),
      size: r1(num(o.size, 8, Math.max(width, height), 80)),
      ...(typeof o.rotation === 'number' && Number.isFinite(o.rotation) && o.rotation ? { rotation: Math.round(num(o.rotation, -180, 180, 0)) } : {}),
      ...name(o),
      ...(hex(o.ink) ? { ink: hex(o.ink)! } : {}),
      ...(hex(o.fill) ? { fill: hex(o.fill)! } : {}),
    };
  });
  return {
    v: 1,
    width,
    height,
    metresPerPx: num(r.metresPerPx, 0.01, 100, 0.5),
    seed: Math.round(num(r.seed, 1, 2 ** 31, 1)),
    ...(r.choices && typeof r.choices === 'object' ? { choices: cleanChoices(r.choices) } : {}),
    style: oneOf(r.style, CITY_STYLES, 'ink'),
    showDistrictNames: r.showDistrictNames !== false,
    showStreetNames: r.showStreetNames !== false,
    water,
    areas,
    districts,
    blocks,
    streets,
    walls,
    buildings,
    landmarks,
  };
}

export function cleanMapCity(raw: unknown): MapCity | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (!isId(r.planFile)) return undefined;
  return {
    planFile: r.planFile,
    ...(CITY_SIZES.some((s) => s.id === r.size) ? { size: r.size as CitySize } : {}),
    style: oneOf(r.style, CITY_STYLES, 'ink'),
    buildings: Math.round(num(r.buildings, 0, CITY_LIMITS.buildings, 0)),
    districts: Math.round(num(r.districts, 0, CITY_LIMITS.districts, 0)),
    ...(() => {
      const l = r.legend && typeof r.legend === 'object' ? (r.legend as Record<string, unknown>) : null;
      if (!l) return {};
      const districts = [...new Set((Array.isArray(l.districts) ? l.districts : []).filter((k): k is DistrictKind => DISTRICT_KINDS.some((d) => d.id === k)))];
      const landmarks = [...new Set((Array.isArray(l.landmarks) ? l.landmarks : []).filter((a): a is string => typeof a === 'string' && /^[\w-]{1,80}$/.test(a)))].slice(0, 16);
      return districts.length || landmarks.length ? { legend: { districts, landmarks } } : {};
    })(),
  };
}

// ---- Making and reading ------------------------------------------------------------------------------------------

let counter = 0;
/** A new id for a part of a plan. */
export const cityPartId = (what: string) => `${what}-${Date.now().toString(36)}${(counter++ % 1296).toString(36).padStart(2, '0')}${Math.random().toString(36).slice(2, 5)}`;

/** An empty plan, to build by hand. */
export function emptyPlan(size: CitySize = 'town', seed = 1): CityPlan {
  const s = citySizeOf(size);
  const W = CITY_LIMITS.width;
  const H = CITY_LIMITS.height;
  return { v: 1, width: W, height: H, metresPerPx: s.radiusM / (s.fill * H), seed, style: 'ink', showDistrictNames: true, showStreetNames: true, water: [], areas: [], districts: [], blocks: [], streets: [], walls: [], buildings: [], landmarks: [] };
}

export const mapCityOf = (plan: CityPlan, planFile: string): MapCity => {
  const districts = [...new Set(plan.districts.map((d) => d.kind))];
  const landmarks = [...new Set(plan.landmarks.map((l) => l.asset))].slice(0, 16);
  return {
    planFile,
    ...(plan.choices ? { size: plan.choices.size } : {}),
    style: plan.style,
    buildings: plan.buildings.length,
    districts: plan.districts.length,
    ...(districts.length || landmarks.length ? { legend: { districts, landmarks } } : {}),
  };
};

/** True when a plan has nothing in it. */
export const isEmptyPlan = (p: CityPlan) => CITY_COLLECTIONS.every((c) => p[c].length === 0);

/** How many of each part a plan has. */
export function cityCounts(p: CityPlan) {
  return {
    buildings: p.buildings.length,
    blocks: p.blocks.length,
    streets: p.streets.length,
    districts: p.districts.length,
    walls: p.walls.length,
    gates: p.walls.reduce((s, w) => s + w.gates.length, 0),
    landmarks: p.landmarks.length,
    water: p.water.length,
    squares: p.areas.filter((a) => a.kind === 'square' || a.kind === 'park').length,
    fields: p.areas.filter((a) => a.kind === 'field' || a.kind === 'woods' || a.kind === 'meadow').length,
  };
}

/** The district a point is in (the last drawn wins where they overlap). */
export function districtAt(p: CityPlan, at: P2): CityDistrict | undefined {
  for (let i = p.districts.length - 1; i >= 0; i -= 1) if (pointInPolygon(at, p.districts[i]!.points)) return p.districts[i];
  return undefined;
}

export const metres = (px: number, p: CityPlan) => px * p.metresPerPx;
export const pixels = (m: number, p: CityPlan) => m / p.metresPerPx;
export const metresWords = (m: number) => (m >= 1000 ? `${new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 }).format(m / 1000)} km` : `${Math.round(m)} m`);

/** A street's, wall's or river's length in metres. */
export const lineMetres = (points: P2[], p: CityPlan) => polylineLength(points) * p.metresPerPx;
/** An area in square metres. */
export const areaMetres = (points: P2[], p: CityPlan) => area(points) * p.metresPerPx * p.metresPerPx;

/** How wide a street of a kind is drawn, in pixels (never thinner than can be seen). */
export const streetWidth = (kind: StreetKind, p: CityPlan) => Math.max(kind === 'alley' ? 1.5 : 2.5, pixels(streetKindOf(kind).metres, p));

/** Where a part is, for selecting and naming. */
export function partMiddle(part: { points: P2[] } | CityLandmark): P2 {
  if ('x' in part) return [part.x, part.y];
  return part.points.length >= 3 ? centroid(part.points) : part.points[Math.floor(part.points.length / 2)] ?? [0, 0];
}

/** A part of a plan by collection and id. */
export function partOf(p: CityPlan, ref: CityRef): (CityPlan[CityCollection][number]) | undefined {
  return (p[ref.in] as { id: string }[]).find((x) => x.id === ref.id) as CityPlan[CityCollection][number] | undefined;
}

/** A plan with one part changed (or taken away, when `change` answers null). */
export function withPart(p: CityPlan, ref: CityRef, change: (part: never) => unknown | null): CityPlan {
  const arr = p[ref.in] as { id: string }[];
  const i = arr.findIndex((x) => x.id === ref.id);
  if (i < 0) return p;
  const next = (change as (x: unknown) => unknown)(arr[i]);
  const out = next === null ? [...arr.slice(0, i), ...arr.slice(i + 1)] : [...arr.slice(0, i), next, ...arr.slice(i + 1)];
  return { ...p, [ref.in]: out };
}

/** A plan with every part in the refs taken away. */
export function withoutParts(p: CityPlan, refs: CityRef[]): CityPlan {
  const out = { ...p };
  for (const c of CITY_COLLECTIONS) {
    const gone = new Set(refs.filter((r) => r.in === c).map((r) => r.id));
    if (gone.size) (out as Record<string, unknown>)[c] = (p[c] as { id: string }[]).filter((x) => !gone.has(x.id));
  }
  return out;
}

/** A part moved by (dx, dy). */
export function movedPart<T extends { points: P2[] } | CityLandmark | CityWall>(part: T, dx: number, dy: number): T {
  if ('x' in part) return { ...part, x: r1(part.x + dx), y: r1(part.y + dy) };
  const moved = { ...part, points: part.points.map(([x, y]) => [r1(x + dx), r1(y + dy)] as P2) };
  if ('gates' in part) (moved as CityWall).gates = part.gates.map(([x, y]) => [r1(x + dx), r1(y + dy)] as P2);
  return moved;
}

/** The parts whose middle (or, for buildings and landmarks, any of them) lies in a box. */
export function partsInBox(p: CityPlan, x0: number, y0: number, x1: number, y1: number, only: CityCollection[] = ['buildings', 'landmarks']): CityRef[] {
  const inBox = ([x, y]: P2) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
  const out: CityRef[] = [];
  for (const c of only) for (const part of p[c] as ({ id: string; points: P2[] } | CityLandmark)[]) if (inBox(partMiddle(part))) out.push({ in: c, id: part.id });
  return out;
}

/** A bounding box per building, for finding what's under the pointer quickly. */
export function buildingIndex(p: CityPlan, cell = 120) {
  const grid = new Map<string, number[]>();
  p.buildings.forEach((b, i) => {
    const bb = bboxOf(b.points);
    for (let gx = Math.floor(bb.x0 / cell); gx <= Math.floor(bb.x1 / cell); gx += 1)
      for (let gy = Math.floor(bb.y0 / cell); gy <= Math.floor(bb.y1 / cell); gy += 1) {
        const k = `${gx},${gy}`;
        const list = grid.get(k);
        if (list) list.push(i);
        else grid.set(k, [i]);
      }
  });
  return (at: P2): CityBuilding | undefined => {
    const list = grid.get(`${Math.floor(at[0] / cell)},${Math.floor(at[1] / cell)}`) ?? [];
    for (let j = list.length - 1; j >= 0; j -= 1) {
      const b = p.buildings[list[j]!]!;
      if (pointInPolygon(at, b.points)) return b;
    }
    return undefined;
  };
}

/** A part's kind in words, as the editor and agents name it. */
export function partWords(p: CityPlan, ref: CityRef): string {
  const part = partOf(p, ref) as unknown as Record<string, unknown> | undefined;
  if (!part) return 'Nothing';
  switch (ref.in) {
    case 'streets':
      return streetKindOf(part.kind).name;
    case 'water':
      return WATER_KINDS.find((k) => k.id === part.kind)?.name ?? 'Water';
    case 'areas':
      return AREA_KINDS.find((k) => k.id === part.kind)?.name ?? 'Area';
    case 'districts':
      return `District: ${districtKindOf(part.kind).name}`;
    case 'walls':
      return 'Wall';
    case 'blocks':
      return 'Block';
    case 'buildings':
      return part.large ? 'Large building' : 'Building';
    case 'landmarks':
      return assetById(String(part.asset))?.name ?? 'Landmark';
  }
}
