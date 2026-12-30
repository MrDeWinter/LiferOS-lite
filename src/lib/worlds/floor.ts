import type { XY } from './maps';

/**
 * Indoor maps: a floor plan of one storey of a building:
 * rooms (named, each with a floor), walls (thick outside, thin within, of a material), and openings in the walls
 * (doors of several kinds, arches, windows). It's kept as a world file (JSON, like a city's plan) and drawn into the
 * map's picture (floorRender.ts); its furniture and fittings are the map's own placed assets, so they're moved, named,
 * linked and filled as any are. A building's storeys are maps of their own, joined by stairs that lead into each
 * other, and grouped by `MapFloor.building`. Pure.
 */

/** A plan's pixels per metre: a 30 m house is 1,200 px across, its walls 6 and 16 px thick. */
export const PX_PER_M = 40;
/** Walls and corners snap to half a metre. */
export const SNAP_M = 0.5;
export const SNAP_PX = SNAP_M * PX_PER_M;
/** Open ground drawn round the building, in metres. */
export const MARGIN_M = 3;
export const WALL_PX = { thick: 0.4 * PX_PER_M, thin: 0.15 * PX_PER_M } as const;

export const FLOOR_THEMES = [
  { id: 'medieval', name: 'Medieval' },
  { id: 'fantasy', name: 'Fantasy' },
  { id: 'wartime', name: 'The world wars' },
  { id: 'modern', name: 'Contemporary' },
  { id: 'scifi', name: 'Science fiction' },
] as const;
export type FloorTheme = (typeof FLOOR_THEMES)[number]['id'];

/** Social and economic class: how big, how many rooms, what they're made of and furnished with. */
export const SOCIAL_CLASSES = [
  { id: 'poor', name: 'The poor', says: 'a hovel, a tenement, a crew bunk' },
  { id: 'common', name: 'Common folk', says: 'a farmhouse, a flat, a shop' },
  { id: 'wealthy', name: 'The well-off', says: 'a merchant’s house, a villa' },
  { id: 'grand', name: 'The grand', says: 'a palace, an embassy, a flagship' },
] as const;
export type SocialClass = (typeof SOCIAL_CLASSES)[number]['id'];
export const classRank = (c: SocialClass) => SOCIAL_CLASSES.findIndex((x) => x.id === c);

export const ROOM_KINDS = [
  { id: 'hall', name: 'Hall' },
  { id: 'great-hall', name: 'Great hall' },
  { id: 'throne', name: 'Throne room' },
  { id: 'living', name: 'Living room' },
  { id: 'parlour', name: 'Parlour' },
  { id: 'dining', name: 'Dining room' },
  { id: 'kitchen', name: 'Kitchen' },
  { id: 'pantry', name: 'Pantry' },
  { id: 'bedroom', name: 'Bedroom' },
  { id: 'bath', name: 'Bathroom' },
  { id: 'study', name: 'Study' },
  { id: 'library', name: 'Library' },
  { id: 'chapel', name: 'Chapel' },
  { id: 'nave', name: 'Nave' },
  { id: 'altar', name: 'Sanctuary' },
  { id: 'shop', name: 'Shop' },
  { id: 'workshop', name: 'Workshop' },
  { id: 'taproom', name: 'Taproom' },
  { id: 'guest', name: 'Guest room' },
  { id: 'office', name: 'Office' },
  { id: 'meeting', name: 'Meeting room' },
  { id: 'archive', name: 'Archive' },
  { id: 'dormitory', name: 'Dormitory' },
  { id: 'mess', name: 'Mess' },
  { id: 'armoury', name: 'Armoury' },
  { id: 'guard', name: 'Guard room' },
  { id: 'command', name: 'Command room' },
  { id: 'ward', name: 'Ward' },
  { id: 'surgery', name: 'Surgery' },
  { id: 'lab', name: 'Laboratory' },
  { id: 'bridge', name: 'Bridge' },
  { id: 'quarters', name: 'Quarters' },
  { id: 'engine', name: 'Engine room' },
  { id: 'cargo', name: 'Cargo hold' },
  { id: 'airlock', name: 'Airlock' },
  { id: 'stable', name: 'Byre and stable' },
  { id: 'storage', name: 'Storeroom' },
  { id: 'cellar', name: 'Cellar' },
  { id: 'prison', name: 'Cells' },
  { id: 'treasury', name: 'Treasury' },
  { id: 'servants', name: 'Servants’ hall' },
  { id: 'corridor', name: 'Corridor' },
] as const;
export type RoomKind = (typeof ROOM_KINDS)[number]['id'];
export const roomKindOf = (id: string) => ROOM_KINDS.find((r) => r.id === id) ?? ROOM_KINDS[0];

export const FLOOR_KINDS = [
  { id: 'earth', name: 'Beaten earth', color: '#9c8466' },
  { id: 'rushes', name: 'Rushes on earth', color: '#b39b62' },
  { id: 'flagstones', name: 'Flagstones', color: '#a9a59b' },
  { id: 'cobbles', name: 'Cobbles', color: '#9b968d' },
  { id: 'planks', name: 'Planks', color: '#b98a57' },
  { id: 'parquet', name: 'Parquet', color: '#a0703f' },
  { id: 'tiles', name: 'Tiles', color: '#d9d2c3' },
  { id: 'chequer', name: 'Chequered tiles', color: '#e6e0d2' },
  { id: 'carpet', name: 'Carpet', color: '#8e3b3b' },
  { id: 'marble', name: 'Marble', color: '#ece8df' },
  { id: 'linoleum', name: 'Linoleum', color: '#b7c2a4' },
  { id: 'concrete', name: 'Concrete', color: '#b4b1aa' },
  { id: 'deck', name: 'Deck plating', color: '#8a939c' },
  { id: 'grating', name: 'Grating', color: '#6f777e' },
] as const;
export type FloorKind = (typeof FLOOR_KINDS)[number]['id'];
export const floorKindOf = (id: string) => FLOOR_KINDS.find((f) => f.id === id) ?? FLOOR_KINDS[4];

export const WALL_MATERIALS = [
  { id: 'wattle', name: 'Wattle and daub', color: '#a98c62' },
  { id: 'timber', name: 'Timber', color: '#6e4b2e' },
  { id: 'stone', name: 'Stone', color: '#6f6a62' },
  { id: 'brick', name: 'Brick', color: '#8e4a36' },
  { id: 'plaster', name: 'Plaster', color: '#4c4743' },
  { id: 'concrete', name: 'Concrete', color: '#5e5c58' },
  { id: 'steel', name: 'Steel', color: '#46525c' },
  { id: 'hull', name: 'Hull plating', color: '#2f3a44' },
  { id: 'crystal', name: 'Crystal', color: '#6b8fa8' },
] as const;
export type WallMaterial = (typeof WALL_MATERIALS)[number]['id'];
export const wallMaterialOf = (id: string) => WALL_MATERIALS.find((w) => w.id === id) ?? WALL_MATERIALS[3];

export const OPENING_KINDS = [
  { id: 'door', name: 'Door', width: 0.9 },
  { id: 'double', name: 'Double door', width: 1.8 },
  { id: 'arch', name: 'Archway', width: 1.4 },
  { id: 'sliding', name: 'Sliding door', width: 1.2 },
  { id: 'secret', name: 'Secret door', width: 0.9 },
  { id: 'portcullis', name: 'Portcullis', width: 2.6 },
  { id: 'airlock', name: 'Airlock', width: 1.6 },
  { id: 'window', name: 'Window', width: 1.2 },
] as const;
export type OpeningKind = (typeof OPENING_KINDS)[number]['id'];
export const openingKindOf = (id: string) => OPENING_KINDS.find((o) => o.id === id) ?? OPENING_KINDS[0];
export const isWindow = (k: OpeningKind) => k === 'window';

export const FLOOR_STYLES = [
  { id: 'drawn', name: 'Drawn' },
  { id: 'parchment', name: 'Old parchment' },
  { id: 'blueprint', name: 'Blueprint' },
  { id: 'game', name: 'Game board' },
] as const;
export type FloorStyle = (typeof FLOOR_STYLES)[number]['id'];

export const OUTSIDES = [
  { id: 'grass', name: 'Grass', color: '#8fae6a' },
  { id: 'yard', name: 'A yard', color: '#a89c84' },
  { id: 'street', name: 'A street', color: '#8d8a84' },
  { id: 'sand', name: 'Sand', color: '#d8c391' },
  { id: 'snow', name: 'Snow', color: '#eef1f4' },
  { id: 'water', name: 'Water', color: '#6f9cbf' },
  { id: 'rock', name: 'Rock', color: '#7c776f' },
  { id: 'space', name: 'Space', color: '#0b0f1c' },
  { id: 'paper', name: 'Paper', color: '#f3ecdc' },
] as const;
export type Outside = (typeof OUTSIDES)[number]['id'];
export const outsideOf = (id: string) => OUTSIDES.find((o) => o.id === id) ?? OUTSIDES[0];

export const BUILDING_SIZES = [
  { id: 'small', name: 'Small', k: 0.7 },
  { id: 'medium', name: 'Medium', k: 1 },
  { id: 'large', name: 'Large', k: 1.45 },
] as const;
export type BuildingSize = (typeof BUILDING_SIZES)[number]['id'];

/** The kinds of building LiferOS lays out, and the themes they belong to. */
export const BUILDING_KINDS = [
  { id: 'cottage', name: 'A cottage or hovel', themes: ['medieval', 'fantasy', 'wartime', 'modern'] },
  { id: 'farmhouse', name: 'A farmhouse', themes: ['medieval', 'fantasy', 'wartime', 'modern'] },
  { id: 'townhouse', name: 'A town house', themes: ['medieval', 'fantasy', 'wartime', 'modern'] },
  { id: 'manor', name: 'A manor or mansion', themes: ['medieval', 'fantasy', 'wartime', 'modern'] },
  { id: 'keep', name: 'A castle keep or palace', themes: ['medieval', 'fantasy', 'wartime'] },
  { id: 'inn', name: 'An inn, tavern or cantina', themes: ['medieval', 'fantasy', 'wartime', 'modern', 'scifi'] },
  { id: 'shop', name: 'A shop and workshop', themes: ['medieval', 'fantasy', 'wartime', 'modern', 'scifi'] },
  { id: 'temple', name: 'A temple or church', themes: ['medieval', 'fantasy', 'wartime', 'modern', 'scifi'] },
  { id: 'office', name: 'A guildhall or offices', themes: ['medieval', 'fantasy', 'wartime', 'modern', 'scifi'] },
  { id: 'barracks', name: 'Barracks or a bunker', themes: ['medieval', 'fantasy', 'wartime', 'modern', 'scifi'] },
  { id: 'apartment', name: 'An apartment', themes: ['wartime', 'modern', 'scifi'] },
  { id: 'hospital', name: 'A hospital', themes: ['wartime', 'modern', 'scifi'] },
  { id: 'starship', name: 'A starship deck', themes: ['scifi'] },
] as const;
export type BuildingKind = (typeof BUILDING_KINDS)[number]['id'];
export const buildingKindOf = (id: string) => BUILDING_KINDS.find((b) => b.id === id) ?? BUILDING_KINDS[0];

export interface FloorChoices {
  theme: FloorTheme;
  kind: BuildingKind;
  class: SocialClass;
  size: BuildingSize;
  /** Storeys above the ground, 0 to 3. */
  upper: number;
  /** A cellar (or a lower deck) below. */
  cellar: boolean;
  /** Furniture and fittings put in by LiferOS. */
  furnish: boolean;
  /** People in the rooms, as placed assets. */
  people: boolean;
}
export const DEFAULT_FLOOR_CHOICES: FloorChoices = { theme: 'medieval', kind: 'townhouse', class: 'common', size: 'medium', upper: 1, cellar: false, furnish: true, people: false };

export interface FloorRoom {
  id: string;
  kind: RoomKind;
  /** Its own name; the kind's name when not given. */
  name?: string;
  /** Its outline, in the plan's pixels. */
  points: XY[];
  floor: FloorKind;
}
export interface FloorWall {
  id: string;
  a: XY;
  b: XY;
  thick: boolean;
  material: WallMaterial;
}
export interface FloorOpening {
  id: string;
  wallId: string;
  /** Its middle, 0 to 1 along the wall from `a`. */
  t: number;
  /** In metres. */
  width: number;
  kind: OpeningKind;
  /** Opens to the other side. */
  flip?: boolean;
}

export const ROOM_NAMES = [
  { id: 'labels', name: 'Labels on the map' },
  { id: 'picture', name: 'In the picture' },
  { id: 'none', name: 'None' },
] as const;
export type RoomNames = (typeof ROOM_NAMES)[number]['id'];

export interface FloorPlan {
  v: 1;
  width: number;
  height: number;
  seed: number;
  choices: FloorChoices;
  /** 0 the ground floor, 1 the one above, -1 a cellar. */
  storey: number;
  style: FloorStyle;
  outside: Outside;
  /** A metre grid drawn over it. */
  grid: boolean;
  /** Rooms' names: written into the picture, or labels on the map (over the furniture, moved as labels are), or none. */
  names: RoomNames;
  rooms: FloorRoom[];
  walls: FloorWall[];
  openings: FloorOpening[];
}

/** What a map keeps of its floor plan (the plan itself is a world file). */
export interface MapFloor {
  planFile: string;
  /** The building it's a storey of: its storeys share this. */
  building: string;
  storey: number;
  theme: FloorTheme;
  kind: BuildingKind;
  rooms: number;
}

export const FLOOR_LIMITS = { rooms: 200, walls: 1200, openings: 800, side: 4096 } as const;

export const storeyName = (s: number) => (s === 0 ? 'Ground floor' : s < 0 ? (s === -1 ? 'Cellar' : `Cellar ${-s}`) : s === 1 ? 'First floor' : s === 2 ? 'Second floor' : s === 3 ? 'Third floor' : `Floor ${s}`);
export const roomName = (r: Pick<FloorRoom, 'kind' | 'name'>) => r.name || roomKindOf(r.kind).name;

const oneOf = <T extends string>(v: unknown, list: readonly { id: T }[], fallback: T): T => (list.some((x) => x.id === v) ? (v as T) : fallback);
const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const r1 = (n: number) => Math.round(n * 10) / 10;
const isId = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/i.test(v);
const xy = (v: unknown, w: number, h: number): XY | null => {
  const p = v as Record<string, unknown>;
  return p && typeof p.x === 'number' && typeof p.y === 'number' && Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: r1(Math.min(w, Math.max(0, p.x))), y: r1(Math.min(h, Math.max(0, p.y))) } : null;
};

export function cleanFloorChoices(raw: unknown): FloorChoices {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    theme: oneOf(r.theme, FLOOR_THEMES, DEFAULT_FLOOR_CHOICES.theme),
    kind: oneOf(r.kind, BUILDING_KINDS, DEFAULT_FLOOR_CHOICES.kind),
    class: oneOf(r.class, SOCIAL_CLASSES, DEFAULT_FLOOR_CHOICES.class),
    size: oneOf(r.size, BUILDING_SIZES, DEFAULT_FLOOR_CHOICES.size),
    upper: Math.round(num(r.upper, 0, 3, DEFAULT_FLOOR_CHOICES.upper)),
    cellar: r.cellar === true,
    furnish: r.furnish !== false,
    people: r.people === true,
  };
}

/** A floor plan as kept: within its size, rooms with three corners or more, openings on walls that are there. */
export function cleanFloorPlan(raw: unknown): FloorPlan | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const width = Math.round(num(r.width, 200, FLOOR_LIMITS.side, 0));
  const height = Math.round(num(r.height, 200, FLOOR_LIMITS.side, 0));
  if (!width || !height) return null;
  const rooms: FloorRoom[] = [];
  for (const x of Array.isArray(r.rooms) ? r.rooms.slice(0, FLOOR_LIMITS.rooms) : []) {
    const g = x as Record<string, unknown>;
    const points = (Array.isArray(g?.points) ? g.points : []).map((p) => xy(p, width, height)).filter((p): p is XY => !!p).slice(0, 200);
    if (!isId(g?.id) || points.length < 3 || rooms.some((q) => q.id === g.id)) continue;
    const name = typeof g.name === 'string' ? g.name.trim().slice(0, 80) : '';
    rooms.push({ id: g.id, kind: oneOf(g.kind, ROOM_KINDS, 'hall'), ...(name ? { name } : {}), points, floor: oneOf(g.floor, FLOOR_KINDS, 'planks') });
  }
  const walls: FloorWall[] = [];
  for (const x of Array.isArray(r.walls) ? r.walls.slice(0, FLOOR_LIMITS.walls) : []) {
    const w = x as Record<string, unknown>;
    const a = xy(w?.a, width, height);
    const b = xy(w?.b, width, height);
    if (!isId(w?.id) || !a || !b || (a.x === b.x && a.y === b.y) || walls.some((q) => q.id === w.id)) continue;
    walls.push({ id: w.id, a, b, thick: w.thick === true, material: oneOf(w.material, WALL_MATERIALS, 'plaster') });
  }
  const wallIds = new Set(walls.map((w) => w.id));
  const openings: FloorOpening[] = [];
  for (const x of Array.isArray(r.openings) ? r.openings.slice(0, FLOOR_LIMITS.openings) : []) {
    const o = x as Record<string, unknown>;
    if (!isId(o?.id) || !isId(o.wallId) || !wallIds.has(o.wallId) || openings.some((q) => q.id === o.id)) continue;
    const kind = oneOf(o.kind, OPENING_KINDS, 'door');
    openings.push({ id: o.id, wallId: o.wallId, t: Math.round(num(o.t, 0, 1, 0.5) * 1000) / 1000, width: r1(num(o.width, 0.5, 6, openingKindOf(kind).width)), kind, ...(o.flip === true ? { flip: true } : {}) });
  }
  return {
    v: 1,
    width,
    height,
    seed: Math.round(num(r.seed, 1, 1e9, 1)),
    choices: cleanFloorChoices(r.choices),
    storey: Math.round(num(r.storey, -3, 9, 0)),
    style: oneOf(r.style, FLOOR_STYLES, 'drawn'),
    outside: oneOf(r.outside, OUTSIDES, 'grass'),
    grid: r.grid === true,
    names: r.names === true ? 'picture' : r.names === false ? 'none' : oneOf(r.names, ROOM_NAMES, 'picture'),
    rooms,
    walls,
    openings,
  };
}

export function cleanMapFloor(raw: unknown): MapFloor | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (!isId(r.planFile) || !isId(r.building)) return undefined;
  return { planFile: r.planFile, building: r.building, storey: Math.round(num(r.storey, -3, 9, 0)), theme: oneOf(r.theme, FLOOR_THEMES, 'medieval'), kind: oneOf(r.kind, BUILDING_KINDS, 'townhouse'), rooms: Math.round(num(r.rooms, 0, FLOOR_LIMITS.rooms, 0)) };
}

/** A new, empty plan to draw on: open ground, a building's worth of room. */
export function emptyFloor(widthM = 24, heightM = 18, seed = 1, choices: Partial<FloorChoices> = {}): FloorPlan {
  return { v: 1, width: Math.round((widthM + MARGIN_M * 2) * PX_PER_M), height: Math.round((heightM + MARGIN_M * 2) * PX_PER_M), seed, choices: cleanFloorChoices(choices), storey: 0, style: 'drawn', outside: 'grass', grid: true, names: 'picture', rooms: [], walls: [], openings: [] };
}

/** The theme a world's genre gives its buildings. */
export function floorThemeOfGenre(genre: string | undefined): FloorTheme {
  if (genre === 'fantasy') return 'fantasy';
  if (genre === 'world-wars') return 'wartime';
  if (genre === 'contemporary') return 'modern';
  if (genre === 'science-fiction') return 'scifi';
  return 'medieval';
}

// ---- Geometry the editor and the generator share ----

export const snap = (v: number) => Math.round(v / SNAP_PX) * SNAP_PX;
export const snapXY = (p: XY): XY => ({ x: snap(p.x), y: snap(p.y) });
export const wallLength = (w: Pick<FloorWall, 'a' | 'b'>) => Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
/** Where along a wall a point is (0 to 1) and how far from it, in pixels. */
export function alongWall(w: Pick<FloorWall, 'a' | 'b'>, p: XY): { t: number; d: number } {
  const dx = w.b.x - w.a.x;
  const dy = w.b.y - w.a.y;
  const l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p.x - w.a.x) * dx + (p.y - w.a.y) * dy) / l2));
  return { t, d: Math.hypot(w.a.x + dx * t - p.x, w.a.y + dy * t - p.y) };
}
export const wallPoint = (w: Pick<FloorWall, 'a' | 'b'>, t: number): XY => ({ x: w.a.x + (w.b.x - w.a.x) * t, y: w.a.y + (w.b.y - w.a.y) * t });
export function roomArea(points: XY[]): number {
  let s = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
}
export function roomCentre(points: XY[]): XY {
  let x = 0;
  let y = 0;
  for (const p of points) {
    x += p.x;
    y += p.y;
  }
  return { x: x / points.length, y: y / points.length };
}
/** In square metres. */
export const roomAreaM2 = (points: XY[]) => roomArea(points) / (PX_PER_M * PX_PER_M);
export function insideRoom(p: XY, points: XY[]): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i]!;
    const b = points[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y || 1e-9) + a.x) inside = !inside;
  }
  return inside;
}
/** The room a point is in (the smallest, when rooms overlap). */
export function roomAt(plan: Pick<FloorPlan, 'rooms'>, p: XY): FloorRoom | undefined {
  return plan.rooms.filter((r) => insideRoom(p, r.points)).sort((a, b) => roomArea(a.points) - roomArea(b.points))[0];
}
/** The wall nearest a point, within `radius` pixels. */
export function wallNear(plan: Pick<FloorPlan, 'walls'>, p: XY, radius: number): { wall: FloorWall; t: number } | null {
  let best: { wall: FloorWall; t: number; d: number } | null = null;
  for (const w of plan.walls) {
    const { t, d } = alongWall(w, p);
    if (d <= radius && (!best || d < best.d)) best = { wall: w, t, d };
  }
  return best ? { wall: best.wall, t: best.t } : null;
}

/** What a map keeps of a plan. */
export const mapFloorOf = (plan: FloorPlan, planFile: string, building: string): MapFloor => ({ planFile, building, storey: plan.storey, theme: plan.choices.theme, kind: plan.choices.kind, rooms: plan.rooms.length });

/** A short id, with a prefix. */
let counter = 0;
export const floorId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${(counter++ % 1296).toString(36)}${Math.random().toString(36).slice(2, 5)}`;
