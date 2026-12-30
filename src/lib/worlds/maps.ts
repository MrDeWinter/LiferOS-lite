/**
 * Worlds' maps: what a map is and every rule that changes it. Pure: no browser,
 * no store, so the rules tests, the screens and the AI connections' tools share it.
 *
 * A map is the author's own picture with things on it, in the picture's own pixels (x right, y down):
 * - **pins** (a card, a name, or a way into another map), drawn the same size at every zoom;
 * - **regions**, rings of shared **points**: two regions that use the same points share that border, so moving a
 *   point moves both, and a point put on a shared edge goes into both;
 * - **labels**, words drawn on the picture (they grow and shrink with it, like the map's own lettering).
 * Everything sits on a **layer**; layers are drawn bottom first and can be hidden. A map can have a **scale** (km per
 * pixel, set by measuring something whose length the author knows), and the world has travel speeds.
 */

import { TYPE_COLORS, TYPE_ICONS, type TypeColor, type TypeIcon } from './model';
import { cleanPainted, type PaintedMap } from './paint';
import { cleanMapCity, type MapCity } from './city';
import { cleanMapFloor, type MapFloor } from './floor';
import { cleanSpotComments, type SpotComment } from './spotComments';
import { cleanInside, cleanLock, cleanUrl, type InsideLock, type InsideThing } from './inside';
import { cleanLanes, cleanSky, STAR_KINDS, type Sky, type StarKind } from './space';
import type { MapRouteShape } from './routes';
import { ASSETS_BY_ID, isOwnAssetId } from './mapAssets';

export { DEFAULT_SPEEDS, cleanSpeeds, type TravelSpeed } from './model';

export interface MapLayer {
  id: string;
  name: string;
  hidden?: boolean;
}

export interface MapPoint {
  id: string;
  x: number;
  y: number;
}

export const LABEL_FONTS = ['serif', 'sans', 'hand', 'mono'] as const;
export type LabelFont = (typeof LABEL_FONTS)[number];

export interface LabelStyle {
  font: LabelFont;
  /** In the picture's pixels (labels are part of the map's art). */
  size: number;
  color: string;
  outline: string;
  /** 0 to 10. */
  outlineWidth: number;
  /** Degrees, −180 to 180. */
  rotation: number;
  italic?: boolean;
  bold?: boolean;
  /** Letters spaced out, as maps letter seas and ranges. */
  spaced?: boolean;
  /** How far apart the letters are, in parts of the size (0 to 1.5; Stage 10). Over `spaced` when given. */
  spacing?: number;
}

export const PIN_SIZES = ['s', 'm', 'l'] as const;
export type PinSize = (typeof PIN_SIZES)[number];
export const PIN_PX: Record<PinSize, number> = { s: 22, m: 30, l: 40 };

export interface MapPin {
  id: string;
  layerId: string;
  x: number;
  y: number;
  /** The card it stands for: the pin always shows the card's name, picture and type. */
  cardId?: string;
  /** A pin's own name, when it isn't a card. */
  name?: string;
  icon?: TypeIcon;
  color?: TypeColor;
  size: PinSize;
  /** The map it leads into (a city's own map). */
  mapId?: string;
  /** Shown as one of LiferOS's map assets instead of a round face. */
  asset?: string;
  /** A star system on a galaxy map: its star's kind, which sets how it looks. */
  star?: StarKind;
  /** A body of a star system map, placed by its orbit (`WorldMap.sky.system`); it moves only with its orbit. */
  body?: string;
  /** A link to a website. */
  url?: string;
}

/** A route from one pin to another, through its stops and bends: a road, a railway, a trade route, a hyperlane… (Stage 13's lanes; routes in Stage 14, routes.ts). */
export type MapLane = MapRouteShape;

export const REGION_PATTERNS = ['solid', 'lines', 'dots', 'cross', 'none'] as const;
export type RegionPattern = (typeof REGION_PATTERNS)[number];

/** Region colours: the Okabe–Ito set (told apart with colour blindness), new regions taking them in turn. */
export const REGION_COLORS = ['#0072B2', '#E69F00', '#009E73', '#CC79A7', '#56B4E9', '#D55E00', '#F0E442', '#999999'] as const;

export interface RegionLabel {
  text: string;
  /** Where the label sits, from the region's middle, in pixels. */
  dx: number;
  dy: number;
  style: LabelStyle;
}

/** What a region is in a map's politics: a nation, or a province inside one. */
export const REALM_LEVELS = ['nation', 'province'] as const;
export type RealmLevel = (typeof REALM_LEVELS)[number];
/** How a stretch of border is drawn. */
export const BORDER_STYLE_IDS = ['national', 'provincial', 'disputed', 'control'] as const;
export type BorderStyle = (typeof BORDER_STYLE_IDS)[number];
/** The political look's colours. */
export const POLITICAL_PALETTE_IDS = ['atlas', 'bold', 'parchment'] as const;
export type PoliticalPalette = (typeof POLITICAL_PALETTE_IDS)[number];

export interface MapRealm {
  level: RealmLevel;
  /** Its capital: a pin on this map. */
  capital?: string;
  /** A province's nation (a region's id), when it's given; otherwise the nation round its middle. */
  within?: string;
  /** A nation's coast drawn as a line too: its edges no other region shares, for an island nation. */
  coast?: true;
}

/** The border between two regions drawn in a style of its own (a disputed stretch, a line of control). */
export interface MapBorder {
  /** The two regions' ids, `a` before `b`. */
  a: string;
  b: string;
  style: BorderStyle;
}

export interface MapRegion {
  id: string;
  layerId: string;
  /** The ring, as point ids, in order. */
  points: string[];
  fill: string;
  pattern: RegionPattern;
  /** 0 to 1. */
  opacity: number;
  label?: RegionLabel;
  cardId?: string;
  mapId?: string;
  /** A nation or a province. */
  realm?: MapRealm;
  /** A link to a website. */
  url?: string;
}

export interface MapLabel {
  id: string;
  layerId: string;
  x: number;
  y: number;
  text: string;
  style: LabelStyle;
  /** Bent into an arc (-100 to 100: how far its middle rises or sinks), when it has no path. */
  curve?: number;
  /** A path the words follow (a river's name along the river), in the picture's pixels. */
  path?: XY[];
  /** The floor plan's room it names: it follows the room's name. */
  room?: string;
  /** A link to a website. */
  url?: string;
}

/** One of LiferOS's map assets put on a map: its middle at (x, y), `size` its width in the picture's pixels. */
export interface MapDecoration {
  id: string;
  layerId: string;
  asset: string;
  x: number;
  y: number;
  size: number;
  /** Degrees, -180 to 180. */
  rotation: number;
  flip?: boolean;
  /** Its ink and main colour, when not the asset's own. */
  ink?: string;
  fill?: string;
  /** 0.1 to 1. */
  opacity: number;
  /** Its own name, shown under it. */
  name?: string;
  /** The card it is, and the map it leads into (a double-click goes there), as a pin's. */
  cardId?: string;
  mapId?: string;
  /** Put there by a floor plan's furnishing: generating the plan again puts its own in again. */
  fromPlan?: true;
  /** What's inside it: the story's notes, letters, things and pictures. */
  inside?: InsideThing[];
  /** A word that opens it on a published site. */
  lock?: InsideLock;
  /** A link to a website. */
  url?: string;
}

export const CARTO_STYLES = [
  { id: 'plain', name: 'As it is' },
  { id: 'parchment', name: 'Parchment and ink' },
  { id: 'atlas', name: 'Atlas colour' },
  { id: 'modern', name: 'Modern' },
  { id: 'night', name: 'Night' },
] as const;
export type CartoStyle = (typeof CARTO_STYLES)[number]['id'];
export const FRAME_STYLES = [
  { id: 'none', name: 'No frame' },
  { id: 'line', name: 'A fine line' },
  { id: 'double', name: 'Double rule' },
  { id: 'ornate', name: 'Ornate, with corners' },
  { id: 'rope', name: 'Rope' },
  { id: 'chequer', name: 'Old atlas (chequered)' },
  { id: 'scifi', name: 'Display (science fiction)' },
] as const;
export type FrameStyle = (typeof FRAME_STYLES)[number]['id'];
export const SPOTS = ['top-left', 'top', 'top-right', 'left', 'right', 'bottom-left', 'bottom', 'bottom-right'] as const;
export type Spot = (typeof SPOTS)[number];
export const TITLE_LOOKS = [
  { id: 'banner', name: 'A banner' },
  { id: 'scroll', name: 'A scroll' },
  { id: 'plaque', name: 'A plaque' },
  { id: 'plain', name: 'Words only' },
] as const;
export type TitleLook = (typeof TITLE_LOOKS)[number]['id'];

/** Where a piece of furniture was dragged to: its middle, as a share of the picture's width and height. */
export interface CartoAt {
  x: number;
  y: number;
}
export const LEGEND_SHAPES = [
  { id: 'area', name: 'An area' },
  { id: 'line', name: 'A line' },
  { id: 'dashed', name: 'A dashed line' },
  { id: 'dotted', name: 'A dotted line' },
  { id: 'dot', name: 'A dot' },
] as const;
export type LegendShape = (typeof LEGEND_SHAPES)[number]['id'];
/** A line of the legend written by hand. */
export interface LegendLine {
  label: string;
  shape: LegendShape;
  color: string;
}
/** The pieces of furniture that can be dragged. */
export const CARTO_PIECES = ['title', 'compass', 'scaleBar', 'legend'] as const;
export type CartoPiece = (typeof CARTO_PIECES)[number];

/**
 * The map maker's furniture: drawn over the picture, each placed at a spot along the edges, or anywhere it
 * was dragged to (`at`, Stage 22).
 */
export interface MapCartography {
  style: CartoStyle;
  frame: FrameStyle;
  frameColor?: string;
  title?: { text?: string; spot: Spot; at?: CartoAt; look: TitleLook; size: number };
  compass?: { asset: string; spot: Spot; at?: CartoAt; size: number };
  scaleBar?: { spot: Spot; at?: CartoAt };
  /** `own`: lines written by hand; `hide`: lines it finds by itself that are left out, by their words. */
  legend?: { spot: Spot; at?: CartoAt; heading?: string; own?: LegendLine[]; hide?: string[] };
  /** `size` is in the map's units (km or mi) when it has a scale, else pixels. */
  /** `latlong`: lines of latitude and longitude every `size` degrees, for a whole planet. */
  grid?: { kind: 'square' | 'hex' | 'latlong'; size: number; color: string; opacity: number };
  /** The political look: nations coloured so that no two neighbours share a colour. */
  political?: { palette: PoliticalPalette };
}

export interface MapPicture {
  /** The picture, kept as a file of the world (store's world files). */
  fileId: string;
  width: number;
  height: number;
  type: string;
}

export const LENGTH_UNITS = [
  { id: 'km', name: 'km', long: 'Kilometres', km: 1 },
  { id: 'mi', name: 'mi', long: 'Miles', km: 1.609344 },
  { id: 'au', name: 'AU', long: 'Astronomical units', km: 149_597_870.7 },
  { id: 'ly', name: 'ly', long: 'Light-years', km: 9_460_730_472_580.8 },
  { id: 'pc', name: 'pc', long: 'Parsecs', km: 30_856_775_814_913.67 },
] as const;
export type LengthUnit = (typeof LENGTH_UNITS)[number]['id'];
export const unitOf = (id: unknown) => LENGTH_UNITS.find((u) => u.id === id) ?? LENGTH_UNITS[0];
/** Units for space maps. */
export const isSpaceUnit = (u: LengthUnit) => u === 'au' || u === 'ly' || u === 'pc';

export interface MapScale {
  kmPerPx: number;
  /** How lengths are shown. */
  unit: LengthUnit;
}

export interface WorldMap {
  id: string;
  worldId: string;
  kind: 'map';
  name: string;
  picture: MapPicture;
  /** A small copy (a data URL) for the list of maps and the sidebar. */
  thumb?: string;
  layers: MapLayer[];
  points: MapPoint[];
  pins: MapPin[];
  regions: MapRegion[];
  labels: MapLabel[];
  scale?: MapScale;
  /** The label style the next region or label starts with (the last one used). */
  lastStyle?: LabelStyle;
  /** A map painted in LiferOS: its terrain and lines, from which its picture is rendered. */
  painted?: PaintedMap;
  /** A city map: its picture is drawn from the city's plan, kept as a world file. */
  city?: MapCity;
  /** A storey of a building: its picture is drawn from its floor plan, kept as a world file. */
  floor?: MapFloor;
  /** A galaxy or star system map: its picture is drawn from its sky. */
  sky?: Sky;
  /** Routes between pins: roads, railways, trade routes, hyperlanes…. */
  lanes?: MapLane[];
  /** Comments pinned to spots on it, in its picture's pixels. */
  comments?: SpotComment[];
  /** LiferOS's assets put on it. */
  decorations?: MapDecoration[];
  /** Its frame, title, compass, scale bar, legend, grid and style. */
  carto?: MapCartography;
  /** Borders between two regions in a style of their own. */
  borders?: MapBorder[];
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  by?: string;
}

export const MAP_LIMITS = {
  name: 120,
  layers: 20,
  pins: 2000,
  regions: 600,
  borders: 600,
  points: 20_000,
  labels: 600,
  decorations: 3000,
  text: 200,
  thumb: 60_000,
  /** The longest side of a map's picture. */
  side: 4096,
} as const;

export const DEFAULT_LABEL: LabelStyle = { font: 'serif', size: 28, color: '#1F1A14', outline: '#F5EFE2', outlineWidth: 3, rotation: 0 };

// ---- Cleaning -------------------------------------------------------------------------------------------------------

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\u0000/g, '').trim().slice(0, max) : '');
const isId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,80}$/.test(v);
const num = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);
const iso = (v: unknown, fallback: string) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : fallback);
const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);
const hex = (v: unknown, fallback: string) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toUpperCase() : fallback);
const round = (n: number) => Math.round(n * 100) / 100;

export function cleanLabelStyle(raw: unknown, fallback: LabelStyle = DEFAULT_LABEL): LabelStyle {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    font: oneOf(r.font, LABEL_FONTS, fallback.font),
    size: round(num(r.size, 4, 600, fallback.size)),
    color: hex(r.color, fallback.color),
    outline: hex(r.outline, fallback.outline),
    outlineWidth: Math.round(num(r.outlineWidth, 0, 10, fallback.outlineWidth)),
    rotation: Math.round(num(r.rotation, -180, 180, fallback.rotation)),
    ...(r.italic === true ? { italic: true } : {}),
    ...(r.bold === true ? { bold: true } : {}),
    ...(r.spaced === true ? { spaced: true } : {}),
    ...(typeof r.spacing === 'number' && Number.isFinite(r.spacing) ? { spacing: round(Math.min(1.5, Math.max(0, r.spacing))) } : {}),
  };
}

/** A map as kept. Anything on a layer that isn't there goes to the first layer; a region left with under three points goes. */
/** A map that wraps: its pins, labels and placed assets brought back onto the picture east to west; regions keep their corners, which may lie past the edge. */
function wrappedIn(map: WorldMap): WorldMap {
  const w = map.picture.width;
  const into = (x: number) => (x >= 0 && x < w ? 0 : -Math.floor(x / w) * w);
  const moved = <T extends { x: number }>(list: T[], also?: (t: T, dx: number) => T) =>
    list.map((t) => {
      const dx = into(t.x);
      if (!dx) return t;
      const next = { ...t, x: round(t.x + dx) };
      return also ? also(next, dx) : next;
    });
  return {
    ...map,
    pins: moved(map.pins),
    labels: moved(map.labels, (l, dx) => (l.path ? { ...l, path: l.path.map((p) => ({ x: round(p.x + dx), y: p.y })) } : l)),
    ...(map.decorations ? { decorations: moved(map.decorations) } : {}),
  };
}

export function cleanMap(raw: unknown): WorldMap | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const name = str(r.name, MAP_LIMITS.name);
  const pic = (r.picture && typeof r.picture === 'object' ? r.picture : {}) as Record<string, unknown>;
  if (!isId(r.id) || !isId(r.worldId) || !name || !isId(pic.fileId)) return null;
  const width = Math.round(num(pic.width, 1, 20_000, 0));
  const height = Math.round(num(pic.height, 1, 20_000, 0));
  if (!width || !height) return null;
  const now = new Date().toISOString();
  const W = width * 3;
  const H = height * 3;

  const layers: MapLayer[] = [];
  for (const l of Array.isArray(r.layers) ? r.layers : []) {
    const ll = l as Record<string, unknown>;
    if (!isId(ll?.id) || layers.some((x) => x.id === ll.id)) continue;
    layers.push({ id: ll.id, name: str(ll.name, 60) || 'Layer', ...(ll.hidden === true ? { hidden: true } : {}) });
  }
  if (!layers.length) layers.push({ id: 'layer-1', name: 'Map' });
  const layerIds = new Set(layers.slice(0, MAP_LIMITS.layers).map((l) => l.id));
  const layerOf = (v: unknown) => (isId(v) && layerIds.has(v) ? v : layers[0]!.id);

  const points: MapPoint[] = [];
  const pointIds = new Set<string>();
  for (const p of Array.isArray(r.points) ? r.points : []) {
    const pp = p as Record<string, unknown>;
    if (!isId(pp?.id) || pointIds.has(pp.id) || typeof pp.x !== 'number' || typeof pp.y !== 'number' || !Number.isFinite(pp.x) || !Number.isFinite(pp.y)) continue;
    pointIds.add(pp.id);
    points.push({ id: pp.id, x: round(num(pp.x, -W, W, 0)), y: round(num(pp.y, -H, H, 0)) });
  }

  const regions: MapRegion[] = [];
  let colourTurn = 0;
  for (const g of Array.isArray(r.regions) ? r.regions : []) {
    const gg = g as Record<string, unknown>;
    if (!isId(gg?.id) || regions.some((x) => x.id === gg.id)) continue;
    const ring: string[] = [];
    for (const id of Array.isArray(gg.points) ? gg.points : []) if (isId(id) && pointIds.has(id) && ring[ring.length - 1] !== id) ring.push(id);
    while (ring.length > 1 && ring[0] === ring[ring.length - 1]) ring.pop();
    if (new Set(ring).size < 3) continue;
    const lab = gg.label && typeof gg.label === 'object' ? (gg.label as Record<string, unknown>) : null;
    const text = lab ? str(lab.text, MAP_LIMITS.text) : '';
    regions.push({
      id: gg.id,
      layerId: layerOf(gg.layerId),
      points: ring,
      fill: hex(gg.fill, REGION_COLORS[colourTurn++ % REGION_COLORS.length]!),
      pattern: oneOf(gg.pattern, REGION_PATTERNS, 'solid'),
      opacity: round(num(gg.opacity, 0, 1, 0.28)),
      ...(text && lab ? { label: { text, dx: round(num(lab.dx, -W, W, 0)), dy: round(num(lab.dy, -H, H, 0)), style: cleanLabelStyle(lab.style) } } : {}),
      ...(isId(gg.cardId) ? { cardId: gg.cardId } : {}),
      ...(isId(gg.mapId) && gg.mapId !== r.id ? { mapId: gg.mapId } : {}),
      ...(cleanUrl(gg.url) ? { url: cleanUrl(gg.url)! } : {}),
      ...(() => {
        const rr = gg.realm && typeof gg.realm === 'object' ? (gg.realm as Record<string, unknown>) : null;
        if (!rr || !REALM_LEVELS.includes(rr.level as RealmLevel)) return {};
        return { realm: { level: rr.level as RealmLevel, ...(isId(rr.capital) ? { capital: rr.capital } : {}), ...(rr.level === 'province' && isId(rr.within) && rr.within !== gg.id ? { within: rr.within } : {}), ...(rr.level === 'nation' && rr.coast === true ? { coast: true as const } : {}) } };
      })(),
    });
  }
  // A province's nation must be a nation on this map.
  for (const g of regions) {
    if (g.realm?.within && regions.find((x) => x.id === g.realm!.within)?.realm?.level !== 'nation') delete g.realm.within;
  }
  const borders: MapBorder[] = [];
  const regionIds = new Set(regions.map((g) => g.id));
  for (const b of Array.isArray(r.borders) ? r.borders.slice(0, MAP_LIMITS.borders * 2) : []) {
    const bb = b as Record<string, unknown>;
    if (!isId(bb?.a) || !isId(bb.b) || bb.a === bb.b || !regionIds.has(bb.a) || !regionIds.has(bb.b) || !BORDER_STYLE_IDS.includes(bb.style as BorderStyle)) continue;
    const [a, z] = bb.a < bb.b ? [bb.a, bb.b] : [bb.b, bb.a];
    if (borders.some((x) => x.a === a && x.b === z)) continue;
    borders.push({ a, b: z, style: bb.style as BorderStyle });
  }

  const pins: MapPin[] = [];
  for (const p of Array.isArray(r.pins) ? r.pins : []) {
    const pp = p as Record<string, unknown>;
    if (!isId(pp?.id) || pins.some((x) => x.id === pp.id) || typeof pp.x !== 'number' || typeof pp.y !== 'number') continue;
    const cardId = isId(pp.cardId) ? pp.cardId : undefined;
    const mapId = isId(pp.mapId) && pp.mapId !== r.id ? pp.mapId : undefined;
    const pinName = str(pp.name, MAP_LIMITS.text);
    if (!cardId && !mapId && !pinName) continue;
    pins.push({
      id: pp.id,
      layerId: layerOf(pp.layerId),
      x: round(num(pp.x, -W, W, 0)),
      y: round(num(pp.y, -H, H, 0)),
      ...(cardId ? { cardId } : {}),
      ...(pinName ? { name: pinName } : {}),
      ...(TYPE_ICONS.includes(pp.icon as TypeIcon) ? { icon: pp.icon as TypeIcon } : {}),
      ...(TYPE_COLORS.includes(pp.color as TypeColor) ? { color: pp.color as TypeColor } : {}),
      size: oneOf(pp.size, PIN_SIZES, 'm'),
      ...(mapId ? { mapId } : {}),
      ...(typeof pp.asset === 'string' && (ASSETS_BY_ID.has(pp.asset) || isOwnAssetId(pp.asset)) ? { asset: pp.asset } : {}),
      ...(STAR_KINDS.some((k) => k.id === pp.star) ? { star: pp.star as StarKind } : {}),
      ...(isId(pp.body) ? { body: pp.body } : {}),
      ...(cleanUrl(pp.url) ? { url: cleanUrl(pp.url)! } : {}),
    });
  }

  const labels: MapLabel[] = [];
  for (const l of Array.isArray(r.labels) ? r.labels : []) {
    const ll = l as Record<string, unknown>;
    const text = str(ll?.text, MAP_LIMITS.text);
    if (!isId(ll?.id) || !text || labels.some((x) => x.id === ll.id) || typeof ll.x !== 'number' || typeof ll.y !== 'number') continue;
    const path: XY[] = [];
    for (const p of Array.isArray(ll.path) ? ll.path.slice(0, 200) : []) {
      const pp = p as Record<string, unknown>;
      if (typeof pp?.x === 'number' && typeof pp.y === 'number' && Number.isFinite(pp.x) && Number.isFinite(pp.y)) path.push({ x: round(num(pp.x, -W, W, 0)), y: round(num(pp.y, -H, H, 0)) });
    }
    const curve = typeof ll.curve === 'number' && Number.isFinite(ll.curve) ? Math.round(Math.min(100, Math.max(-100, ll.curve))) : 0;
    labels.push({ id: ll.id, layerId: layerOf(ll.layerId), x: round(num(ll.x, -W, W, 0)), y: round(num(ll.y, -H, H, 0)), text, style: cleanLabelStyle(ll.style), ...(path.length >= 2 ? { path } : curve ? { curve } : {}), ...(isId(ll.room) ? { room: ll.room } : {}), ...(cleanUrl(ll.url) ? { url: cleanUrl(ll.url)! } : {}) });
  }

  const decorations: MapDecoration[] = [];
  const decoIds = new Set<string>();
  for (const d of Array.isArray(r.decorations) ? r.decorations : []) {
    const dd = d as Record<string, unknown>;
    // An own asset is kept even before its picture is read: its id says what it is.
    if (!isId(dd?.id) || decoIds.has(dd.id) || typeof dd.asset !== 'string' || !(ASSETS_BY_ID.has(dd.asset) || isOwnAssetId(dd.asset)) || typeof dd.x !== 'number' || typeof dd.y !== 'number') continue;
    decoIds.add(dd.id);
    decorations.push({
      id: dd.id,
      layerId: layerOf(dd.layerId),
      asset: dd.asset,
      x: round(num(dd.x, -W, W, 0)),
      y: round(num(dd.y, -H, H, 0)),
      size: round(num(dd.size, 4, Math.max(width, height), 60)),
      rotation: Math.round(num(dd.rotation, -180, 180, 0)),
      ...(dd.flip === true ? { flip: true } : {}),
      ...(typeof dd.ink === 'string' && /^#[0-9a-fA-F]{6}$/.test(dd.ink) ? { ink: dd.ink.toLowerCase() } : {}),
      ...(typeof dd.fill === 'string' && /^#[0-9a-fA-F]{6}$/.test(dd.fill) ? { fill: dd.fill.toLowerCase() } : {}),
      opacity: round(num(dd.opacity, 0.1, 1, 1)),
      ...(str(dd.name, MAP_LIMITS.text) ? { name: str(dd.name, MAP_LIMITS.text) } : {}),
      ...(isId(dd.cardId) ? { cardId: dd.cardId } : {}),
      ...(isId(dd.mapId) && dd.mapId !== r.id ? { mapId: dd.mapId } : {}),
      ...(dd.fromPlan === true ? { fromPlan: true as const } : {}),
      ...(cleanInside(dd.inside).length ? { inside: cleanInside(dd.inside) } : {}),
      ...(cleanLock(dd.lock) ? { lock: cleanLock(dd.lock)! } : {}),
      ...(cleanUrl(dd.url) ? { url: cleanUrl(dd.url)! } : {}),
    });
  }

  // Points no region uses any more go.
  const used = new Set(regions.flatMap((g) => g.points));
  const sc = r.scale && typeof r.scale === 'object' ? (r.scale as Record<string, unknown>) : null;
  const kmPerPx = sc && typeof sc.kmPerPx === 'number' && Number.isFinite(sc.kmPerPx) && sc.kmPerPx > 0 ? sc.kmPerPx : 0;
  const thumb = typeof r.thumb === 'string' && /^data:image\/(webp|jpeg|png);base64,/.test(r.thumb) && r.thumb.length <= MAP_LIMITS.thumb ? r.thumb : undefined;

  const out: WorldMap = {
    id: r.id,
    worldId: r.worldId,
    kind: 'map',
    name,
    picture: { fileId: pic.fileId, width, height, type: str(pic.type, 40) || 'image/webp' },
    ...(thumb ? { thumb } : {}),
    layers: layers.slice(0, MAP_LIMITS.layers),
    points: points.filter((p) => used.has(p.id)).slice(0, MAP_LIMITS.points),
    pins: pins.slice(0, MAP_LIMITS.pins),
    // A capital must be a pin on this map.
    regions: regions.slice(0, MAP_LIMITS.regions).map((g) => {
      if (!g.realm?.capital || pins.some((p) => p.id === g.realm!.capital)) return g;
      const { capital: _c, ...realm } = g.realm;
      return { ...g, realm };
    }),
    labels: labels.slice(0, MAP_LIMITS.labels),
    ...(decorations.length ? { decorations: decorations.slice(0, MAP_LIMITS.decorations) } : {}),
    ...(borders.length ? { borders: borders.slice(0, MAP_LIMITS.borders) } : {}),
    ...(cleanCarto(r.carto) ? { carto: cleanCarto(r.carto)! } : {}),
    ...(kmPerPx ? { scale: { kmPerPx: Math.min(kmPerPx, 1e15), unit: unitOf(sc?.unit).id } } : {}),
    ...(r.lastStyle ? { lastStyle: cleanLabelStyle(r.lastStyle) } : {}),
    ...(cleanPainted(r.painted) ? { painted: cleanPainted(r.painted)! } : {}),
    ...(cleanMapCity(r.city) ? { city: cleanMapCity(r.city)! } : {}),
    ...(cleanMapFloor(r.floor) ? { floor: cleanMapFloor(r.floor)! } : {}),
    ...(cleanSpotComments(r.comments, W).length ? { comments: cleanSpotComments(r.comments, W) } : {}),
    ...(cleanSky(r.sky) ? { sky: cleanSky(r.sky)! } : {}),
    ...(() => {
      const lanes = cleanLanes(r.lanes, new Set(pins.slice(0, MAP_LIMITS.pins).map((p) => p.id)));
      return lanes.length ? { lanes } : {};
    })(),
    createdAt: iso(r.createdAt, now),
    createdBy: str(r.createdBy, 80),
    updatedAt: iso(r.updatedAt, now),
    updatedBy: str(r.updatedBy, 80),
    ...(str(r.by, 80) ? { by: str(r.by, 80) } : {}),
  };
  return out.painted?.wrap ? wrappedIn(out) : out;
}

/** The map maker's furniture as kept: only what's switched on stays. */
export function cleanCarto(raw: unknown): MapCartography | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : null);
  const spot = (v: unknown, fallback: Spot) => oneOf(v, SPOTS, fallback);
  const size = (v: unknown) => round(num(v, 0.4, 3, 1));
  // Dragged anywhere: kept as shares of the picture, on it.
  const at = (v: unknown) => {
    const a = obj(v);
    if (!a || typeof a.x !== 'number' || typeof a.y !== 'number' || !Number.isFinite(a.x) || !Number.isFinite(a.y)) return {};
    return { at: { x: Math.round(num(a.x, 0, 1, 0.5) * 1e4) / 1e4, y: Math.round(num(a.y, 0, 1, 0.5) * 1e4) / 1e4 } };
  };
  const own = (v: unknown): LegendLine[] =>
    (Array.isArray(v) ? v : [])
      .map((x) => obj(x))
      .filter((x): x is Record<string, unknown> => !!x && !!str(x.label, 60))
      .slice(0, 12)
      .map((x) => ({ label: str(x.label, 60), shape: oneOf(x.shape, LEGEND_SHAPES.map((s) => s.id), 'area'), color: hex(x.color, '#7A5C3E') }));
  const hide = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).map((x) => str(x, 80)).filter(Boolean))].slice(0, 40);
  const t = obj(r.title);
  const c = obj(r.compass);
  const s = obj(r.scaleBar);
  const l = obj(r.legend);
  const g = obj(r.grid);
  const pol = obj(r.political);
  const out: MapCartography = {
    style: oneOf(r.style, CARTO_STYLES.map((x) => x.id), 'plain'),
    frame: oneOf(r.frame, FRAME_STYLES.map((x) => x.id), 'none'),
    ...(typeof r.frameColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(r.frameColor) ? { frameColor: r.frameColor.toLowerCase() } : {}),
    ...(t ? { title: { ...(str(t.text, 120) ? { text: str(t.text, 120) } : {}), spot: spot(t.spot, 'top'), ...at(t.at), look: oneOf(t.look, TITLE_LOOKS.map((x) => x.id), 'banner'), size: size(t.size) } } : {}),
    ...(c ? { compass: { asset: typeof c.asset === 'string' && ASSETS_BY_ID.get(c.asset)?.group === 'furniture' && c.asset.startsWith('compass') ? c.asset : 'compass-star', spot: spot(c.spot, 'top-right'), ...at(c.at), size: size(c.size) } } : {}),
    ...(s ? { scaleBar: { spot: spot(s.spot, 'bottom-left'), ...at(s.at) } } : {}),
    ...(l
      ? {
          legend: {
            spot: spot(l.spot, 'bottom-right'),
            ...at(l.at),
            ...(str(l.heading, 60) ? { heading: str(l.heading, 60) } : {}),
            ...(own(l.own).length ? { own: own(l.own) } : {}),
            ...(hide(l.hide).length ? { hide: hide(l.hide) } : {}),
          },
        }
      : {}),
    ...(g ? { grid: { kind: g.kind === 'hex' ? 'hex' : g.kind === 'latlong' ? 'latlong' : 'square', size: round(num(g.size, 0.01, 1e6, 50)), color: hex(g.color, '#3B3428'), opacity: round(num(g.opacity, 0.05, 1, 0.35)) } } : {}),
    ...(pol ? { political: { palette: oneOf(pol.palette, POLITICAL_PALETTE_IDS, 'atlas') } } : {}),
  };
  return out.style === 'plain' && out.frame === 'none' && !t && !c && !s && !l && !g && !pol && !out.frameColor ? undefined : out;
}

// ---- Making one -----------------------------------------------------------------------------------------------------

let counter = 0;
export const mapId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${(counter++ % 1296).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function newMap(input: { id: string; worldId: string; name: string; picture: MapPicture; thumb?: string; by: string; at: string }): WorldMap {
  return {
    id: input.id,
    worldId: input.worldId,
    kind: 'map',
    name: input.name,
    picture: input.picture,
    ...(input.thumb ? { thumb: input.thumb } : {}),
    layers: [{ id: 'layer-1', name: 'Map' }],
    points: [],
    pins: [],
    regions: [],
    labels: [],
    createdAt: input.at,
    createdBy: input.by,
    updatedAt: input.at,
    updatedBy: input.by,
  };
}

// ---- Geometry -------------------------------------------------------------------------------------------------------

export interface XY {
  x: number;
  y: number;
}

export const distance = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y);

/** The nearest spot on segment a–b to p, and how far along (0 to 1). */
export function projectOnSegment(p: XY, a: XY, b: XY): { at: XY; t: number; d: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  const at = { x: a.x + t * dx, y: a.y + t * dy };
  return { at, t, d: distance(p, at) };
}

export const pointMap = (map: Pick<WorldMap, 'points'>) => new Map(map.points.map((p) => [p.id, p]));
export const ringOf = (map: Pick<WorldMap, 'points'>, region: Pick<MapRegion, 'points'>, points = pointMap(map)): XY[] => region.points.map((id) => points.get(id)).filter((p): p is MapPoint => !!p);

/** A ring's area in square pixels (positive whichever way round it goes). */
export function ringArea(ring: XY[]): number {
  let a = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    a += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a) / 2;
}

/** Where a region's label goes by default: the ring's centre of mass (its corners' middle when it has no area). */
export function ringCentre(ring: XY[]): XY {
  if (!ring.length) return { x: 0, y: 0 };
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    const f = p.x * q.y - q.x * p.y;
    a += f;
    cx += (p.x + q.x) * f;
    cy += (p.y + q.y) * f;
  }
  if (Math.abs(a) < 1e-9) return { x: ring.reduce((s, p) => s + p.x, 0) / ring.length, y: ring.reduce((s, p) => s + p.y, 0) / ring.length };
  return { x: cx / (3 * a), y: cy / (3 * a) };
}

export function insideRing(p: XY, ring: XY[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export const routeLength = (route: XY[]) => route.slice(1).reduce((s, p, i) => s + distance(route[i]!, p), 0);

// ---- Snapping and shared borders -----------------------------------------------------------------------------------

export type SnapTarget = { kind: 'point'; pointId: string; at: XY } | { kind: 'edge'; a: string; b: string; at: XY } | null;

/**
 * What a click at `p` lands on, within `radius` pixels: a corner of a region on the same layer first, else one of its
 * edges. Regions on other layers never join.
 */
export function snapTarget(map: WorldMap, layerId: string, p: XY, radius: number, skip: Set<string> = new Set()): SnapTarget {
  const points = pointMap(map);
  const onLayer = map.regions.filter((g) => g.layerId === layerId);
  let best: SnapTarget = null;
  let bestD = radius;
  for (const id of new Set(onLayer.flatMap((g) => g.points))) {
    if (skip.has(id)) continue;
    const q = points.get(id);
    if (!q) continue;
    const d = distance(p, q);
    if (d <= bestD) {
      bestD = d;
      best = { kind: 'point', pointId: id, at: { x: q.x, y: q.y } };
    }
  }
  if (best) return best;
  bestD = radius;
  for (const g of onLayer) {
    for (let i = 0; i < g.points.length; i += 1) {
      const a = g.points[i]!;
      const b = g.points[(i + 1) % g.points.length]!;
      const pa = points.get(a);
      const pb = points.get(b);
      if (!pa || !pb || skip.has(a) || skip.has(b)) continue;
      const { at, d, t } = projectOnSegment(p, pa, pb);
      if (d <= bestD && t > 0.02 && t < 0.98) {
        bestD = d;
        best = { kind: 'edge', a, b, at };
      }
    }
  }
  return best;
}

const sameEdge = (ring: string[], a: string, b: string) => {
  for (let i = 0; i < ring.length; i += 1) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    if ((p === a && q === b) || (p === b && q === a)) return i;
  }
  return -1;
};

/** Puts a new point on the edge a–b, in every region that has that edge (so a shared border stays shared). */
export function insertOnEdge(map: WorldMap, a: string, b: string, at: XY, id = mapId('pt')): { map: WorldMap; pointId: string } {
  const regions = map.regions.map((g) => {
    const i = sameEdge(g.points, a, b);
    if (i < 0) return g;
    const points = [...g.points];
    points.splice(i + 1, 0, id);
    return { ...g, points };
  });
  return { map: { ...map, points: [...map.points, { id, x: round(at.x), y: round(at.y) }], regions }, pointId: id };
}

/**
 * The corners between two corners of one region, along its shorter way round (not counting the two), so a new region
 * drawn from one shared corner to another follows the border between them. Empty when they're next to each other or
 * not both in one region.
 */
export function traceBetween(map: WorldMap, layerId: string, from: string, to: string): string[] {
  let best: string[] | null = null;
  for (const g of map.regions) {
    if (g.layerId !== layerId) continue;
    const i = g.points.indexOf(from);
    const j = g.points.indexOf(to);
    if (i < 0 || j < 0 || i === j) continue;
    const n = g.points.length;
    const forward: string[] = [];
    for (let k = (i + 1) % n; k !== j; k = (k + 1) % n) forward.push(g.points[k]!);
    const back: string[] = [];
    for (let k = (i - 1 + n) % n; k !== j; k = (k - 1 + n) % n) back.push(g.points[k]!);
    const way = forward.length <= back.length ? forward : back;
    if (!best || way.length < best.length) best = way;
  }
  return best ?? [];
}

export type RingStep = { pointId: string } | { at: XY } | { edge: { a: string; b: string }; at: XY };

/**
 * A new region from what was clicked: existing corners are shared, a click on an edge puts a corner into that edge
 * (in every region that has it), anything else is a new corner. Two existing corners clicked one after the other that
 * belong to one region follow its border between them.
 */
export function addRegion(map: WorldMap, input: { id?: string; layerId: string; steps: RingStep[]; fill?: string; label?: RegionLabel; cardId?: string }): { map: WorldMap; regionId: string } {
  let next = map;
  const ring: string[] = [];
  const added: MapPoint[] = [];
  for (const step of input.steps) {
    let id: string;
    if ('pointId' in step) id = step.pointId;
    else if ('edge' in step) {
      const done = insertOnEdge(next, step.edge.a, step.edge.b, step.at);
      next = done.map;
      id = done.pointId;
    } else {
      id = mapId('pt');
      added.push({ id, x: round(step.at.x), y: round(step.at.y) });
    }
    const last = ring[ring.length - 1];
    const known = new Set(next.points.map((p) => p.id));
    if (last && known.has(last) && known.has(id)) ring.push(...traceBetween(next, input.layerId, last, id).filter((x) => !ring.includes(x)));
    if (ring[ring.length - 1] !== id) ring.push(id);
  }
  while (ring.length > 1 && ring[0] === ring[ring.length - 1]) ring.pop();
  // Closing on an existing corner from another: follow the border back to the start too.
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first && last && first !== last) {
    const known = new Set([...next.points, ...added].map((p) => p.id));
    if (known.has(first) && known.has(last) && !added.some((p) => p.id === first || p.id === last)) {
      for (const id of traceBetween(next, input.layerId, last, first)) if (!ring.includes(id)) ring.push(id);
    }
  }
  if (new Set(ring).size < 3) throw new Error('A region needs at least three corners.');
  const regionId = input.id ?? mapId('region');
  const fill = input.fill ?? REGION_COLORS[map.regions.length % REGION_COLORS.length]!;
  const region: MapRegion = { id: regionId, layerId: input.layerId, points: ring, fill, pattern: 'solid', opacity: 0.28, ...(input.label ? { label: input.label } : {}), ...(input.cardId ? { cardId: input.cardId } : {}) };
  return { map: { ...next, points: [...next.points, ...added], regions: [...next.regions, region] }, regionId };
}

/** Moves a corner (and with it every region that shares it). */
export function movePoint(map: WorldMap, pointId: string, to: XY): WorldMap {
  return { ...map, points: map.points.map((p) => (p.id === pointId ? { ...p, x: round(to.x), y: round(to.y) } : p)) };
}

/** Moves things by an offset, in pixels: pins, labels, regions (with every corner they have). */
export function moveBy(map: WorldMap, sel: { pins?: string[]; labels?: string[]; regions?: string[]; decorations?: string[] }, dx: number, dy: number): WorldMap {
  const pins = new Set(sel.pins ?? []);
  const labels = new Set(sel.labels ?? []);
  const decos = new Set(sel.decorations ?? []);
  const corners = new Set(map.regions.filter((g) => sel.regions?.includes(g.id)).flatMap((g) => g.points));
  return {
    ...map,
    pins: map.pins.map((p) => (pins.has(p.id) ? { ...p, x: round(p.x + dx), y: round(p.y + dy) } : p)),
    // A label that follows a path takes its path with it.
    labels: map.labels.map((l) => (labels.has(l.id) ? { ...l, x: round(l.x + dx), y: round(l.y + dy), ...(l.path ? { path: l.path.map((p) => ({ x: round(p.x + dx), y: round(p.y + dy) })) } : {}) } : l)),
    points: map.points.map((p) => (corners.has(p.id) ? { ...p, x: round(p.x + dx), y: round(p.y + dy) } : p)),
    ...(map.decorations && decos.size ? { decorations: map.decorations.map((d) => (decos.has(d.id) ? { ...d, x: round(d.x + dx), y: round(d.y + dy) } : d)) } : {}),
  };
}

/** Gives one region its own copy of a shared corner, so it moves without the others (Shift-drag). */
export function detachPoint(map: WorldMap, regionId: string, pointId: string, to?: XY, id = mapId('pt')): { map: WorldMap; pointId: string } {
  const was = map.points.find((p) => p.id === pointId);
  if (!was) return { map, pointId };
  const sharers = map.regions.filter((g) => g.points.includes(pointId));
  if (sharers.length < 2) return { map: to ? movePoint(map, pointId, to) : map, pointId };
  return {
    map: {
      ...map,
      points: [...map.points, { id, x: round(to?.x ?? was.x), y: round(to?.y ?? was.y) }],
      regions: map.regions.map((g) => (g.id === regionId ? { ...g, points: g.points.map((p) => (p === pointId ? id : p)) } : g)),
    },
    pointId: id,
  };
}

/**
 * A corner dropped on another corner becomes that corner (the two regions now share it). A region that would have the
 * same corner twice in a row keeps it once, and one left with under three corners goes.
 */
export function mergePoint(map: WorldMap, fromId: string, intoId: string): WorldMap {
  if (fromId === intoId) return map;
  const regions = map.regions.flatMap((g) => {
    if (!g.points.includes(fromId)) return [g];
    const ring = g.points.map((p) => (p === fromId ? intoId : p)).filter((p, i, all) => p !== all[(i + all.length - 1) % all.length] || all.length === 1);
    return new Set(ring).size < 3 ? [] : [{ ...g, points: ring }];
  });
  return dropUnusedPoints({ ...map, regions });
}

/** A corner dropped on another region's edge joins that edge: it goes into every region that has it, there. */
export function joinEdge(map: WorldMap, pointId: string, a: string, b: string, at: XY): WorldMap {
  const moved = movePoint(map, pointId, at);
  return {
    ...moved,
    regions: moved.regions.map((g) => {
      if (g.points.includes(pointId)) return g;
      const i = sameEdge(g.points, a, b);
      if (i < 0) return g;
      const points = [...g.points];
      points.splice(i + 1, 0, pointId);
      return { ...g, points };
    }),
  };
}

/** Takes a corner out of every region that has it; a region left with fewer than three goes. */
export function removePoint(map: WorldMap, pointId: string): { map: WorldMap; removedRegions: string[] } {
  const removedRegions: string[] = [];
  const regions = map.regions.flatMap((g) => {
    if (!g.points.includes(pointId)) return [g];
    const points = g.points.filter((p) => p !== pointId);
    if (new Set(points).size < 3) {
      removedRegions.push(g.id);
      return [];
    }
    return [{ ...g, points }];
  });
  return { map: dropUnusedPoints({ ...map, regions }), removedRegions };
}

export function dropUnusedPoints(map: WorldMap): WorldMap {
  const used = new Set(map.regions.flatMap((g) => g.points));
  return map.points.every((p) => used.has(p.id)) ? map : { ...map, points: map.points.filter((p) => used.has(p.id)) };
}

/** How many regions share each of a region's corners (more than one: a shared border). */
export function sharedCorners(map: WorldMap, regionId: string): Set<string> {
  const region = map.regions.find((g) => g.id === regionId);
  const out = new Set<string>();
  if (!region) return out;
  for (const id of region.points) if (map.regions.some((g) => g.id !== regionId && g.points.includes(id))) out.add(id);
  return out;
}

export function removeItem(map: WorldMap, kind: 'pin' | 'region' | 'label' | 'decoration', id: string): WorldMap {
  if (kind === 'pin') {
    const regions = map.regions.map((g) => {
      if (g.realm?.capital !== id) return g;
      const { capital: _c, ...realm } = g.realm;
      return { ...g, realm };
    });
    return { ...map, pins: map.pins.filter((p) => p.id !== id), regions };
  }
  if (kind === 'decoration') return { ...map, decorations: (map.decorations ?? []).filter((d) => d.id !== id) };
  if (kind === 'label') return { ...map, labels: map.labels.filter((l) => l.id !== id) };
  const regions = map.regions
    .filter((g) => g.id !== id)
    .map((g) => {
      if (g.realm?.within !== id) return g;
      const { within: _w, ...realm } = g.realm;
      return { ...g, realm };
    });
  const borders = map.borders?.filter((b) => b.a !== id && b.b !== id);
  const { borders: _b, ...rest } = map;
  return dropUnusedPoints({ ...rest, regions, ...(borders?.length ? { borders } : {}) });
}

/** Brings a region or label to the front of its layer, or sends it to the back. */
export function reorder(map: WorldMap, kind: 'region' | 'label', id: string, where: 'front' | 'back'): WorldMap {
  const list = kind === 'region' ? map.regions : map.labels;
  const item = list.find((x) => x.id === id);
  if (!item) return map;
  const rest = list.filter((x) => x.id !== id);
  const next = where === 'front' ? [...rest, item] : [item, ...rest];
  return kind === 'region' ? { ...map, regions: next as MapRegion[] } : { ...map, labels: next as MapLabel[] };
}

// ---- Layers ---------------------------------------------------------------------------------------------------------

export function addLayer(map: WorldMap, name: string, id = mapId('layer')): WorldMap {
  if (map.layers.length >= MAP_LIMITS.layers) throw new Error(`A map can have ${MAP_LIMITS.layers} layers.`);
  return { ...map, layers: [...map.layers, { id, name: name.trim().slice(0, 60) || 'Layer' }] };
}

/** Deletes a layer; what was on it moves to the layer below it (or above, for the bottom one). */
export function removeLayer(map: WorldMap, layerId: string): WorldMap {
  if (map.layers.length < 2) throw new Error('A map keeps at least one layer.');
  const i = map.layers.findIndex((l) => l.id === layerId);
  if (i < 0) return map;
  const into = (map.layers[i - 1] ?? map.layers[i + 1])!.id;
  const move = <T extends { layerId: string }>(x: T): T => (x.layerId === layerId ? { ...x, layerId: into } : x);
  return { ...map, layers: map.layers.filter((l) => l.id !== layerId), pins: map.pins.map(move), regions: map.regions.map(move), labels: map.labels.map(move) };
}

export function moveLayer(map: WorldMap, layerId: string, by: -1 | 1): WorldMap {
  const i = map.layers.findIndex((l) => l.id === layerId);
  const j = i + by;
  if (i < 0 || j < 0 || j >= map.layers.length) return map;
  const layers = [...map.layers];
  [layers[i], layers[j]] = [layers[j]!, layers[i]!];
  return { ...map, layers };
}

export const visibleLayers = (map: Pick<WorldMap, 'layers'>) => new Set(map.layers.filter((l) => !l.hidden).map((l) => l.id));
/** Draw order: a layer lower in the list is drawn first. */
export const layerRank = (map: Pick<WorldMap, 'layers'>) => new Map(map.layers.map((l, i) => [l.id, i]));

// ---- A new picture --------------------------------------------------------------------------------------------------

/** Everything on the map stretched to fit a new picture of another size. */
export function rescaleTo(map: WorldMap, picture: MapPicture): WorldMap {
  const sx = picture.width / map.picture.width;
  const sy = picture.height / map.picture.height;
  const s = Math.sqrt(sx * sy);
  return {
    ...map,
    picture,
    points: map.points.map((p) => ({ ...p, x: round(p.x * sx), y: round(p.y * sy) })),
    pins: map.pins.map((p) => ({ ...p, x: round(p.x * sx), y: round(p.y * sy) })),
    labels: map.labels.map((l) => ({ ...l, x: round(l.x * sx), y: round(l.y * sy), style: { ...l.style, size: round(Math.max(4, l.style.size * s)) } })),
    regions: map.regions.map((g) => (g.label ? { ...g, label: { ...g.label, dx: round(g.label.dx * sx), dy: round(g.label.dy * sy), style: { ...g.label.style, size: round(Math.max(4, g.label.style.size * s)) } } } : g)),
    ...(map.decorations ? { decorations: map.decorations.map((d) => ({ ...d, x: round(d.x * sx), y: round(d.y * sy), size: round(Math.max(4, d.size * s)) })) } : {}),
    ...(map.comments ? { comments: map.comments.map((c) => ({ ...c, x: round(c.x * sx), y: round(c.y * sy) })) } : {}),
    // The same ground on a bigger picture is fewer km per pixel.
    ...(map.scale ? { scale: { ...map.scale, kmPerPx: map.scale.kmPerPx / s } } : {}),
  };
}

// ---- Measuring ------------------------------------------------------------------------------------------------------

export const KM_PER_MILE = 1.609344;

/** The scale from a line the author drew over something whose length they know. */
export function scaleFrom(lengthPx: number, real: number, unit: LengthUnit): MapScale {
  if (!(lengthPx > 0) || !(real > 0)) throw new Error('Draw a line over something and say how long it really is.');
  return { kmPerPx: (real * unitOf(unit).km) / lengthPx, unit };
}

const nf = (n: number, digits: number) => new Intl.NumberFormat(undefined, { maximumFractionDigits: digits }).format(n);

/** A round grid size for a map: about a tenth of its shorter side, in its scale's units (or pixels without one). */
export function niceGrid(map: Pick<WorldMap, 'picture' | 'scale'>): number {
  const perPx = map.scale ? map.scale.kmPerPx / unitOf(map.scale.unit).km : 1;
  const target = (Math.min(map.picture.width, map.picture.height) / 10) * perPx;
  const p = 10 ** Math.floor(Math.log10(target));
  const n = target / p;
  return (n >= 5 ? 5 : n >= 2 ? 2 : 1) * p;
}

export function lengthInWords(px: number, scale: MapScale | undefined): string {
  if (!scale) return `${nf(px, 0)} px on the picture`;
  return shortLength(px * scale.kmPerPx, scale.unit);
}

/** A length in a map's unit, in metres under a kilometre (yards under a mile), as a city's lengths are. */
export function shortLength(km: number, unit: LengthUnit): string {
  if (isSpaceUnit(unit)) {
    const v = km / unitOf(unit).km;
    return `${nf(v, v < 1 ? 3 : v < 10 ? 2 : v < 100 ? 1 : 0)} ${unitOf(unit).name}`;
  }
  if (unit === 'mi') {
    const mi = km / KM_PER_MILE;
    return mi < 0.5 ? `${nf(Math.round((mi * 1760) / 5) * 5, 0)} yd` : `${nf(mi, mi < 10 ? 1 : 0)} mi`;
  }
  return km < 1 ? `${nf(Math.round(km * 1000), 0)} m` : `${nf(km, km < 10 ? 1 : 0)} km`;
}

export function areaInWords(px2: number, scale: MapScale | undefined): string | null {
  if (!scale) return null;
  const km2 = px2 * scale.kmPerPx * scale.kmPerPx;
  const k = unitOf(scale.unit).km;
  const v = km2 / (k * k);
  if (scale.unit === 'km' && km2 < 1) return km2 < 0.01 ? `${nf(Math.round(km2 * 1e6), 0)} m²` : `${nf(km2 * 100, 1)} ${Math.round(km2 * 1000) === 10 ? 'hectare' : 'hectares'}`;
  return `${nf(v, v < 10 ? 1 : 0)} ${unitOf(scale.unit).name}²`;
}

/** How long a journey takes at a speed, in plain words ("about 3 days", "about 5 hours"). Days are a day's travel. */
export function travelInWords(km: number, kmPerDay: number): string {
  const days = km / kmPerDay;
  if (days < 1 / 24) return 'under an hour';
  if (days < 1) {
    // A day's travel is about 8 hours on the move.
    const hours = Math.max(1, Math.round(days * 8));
    return `about ${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  }
  if (days < 14) {
    const d = Math.round(days * 2) / 2;
    return `about ${nf(d, 1)} ${d === 1 ? 'day' : 'days'}`;
  }
  if (days < 60) return `about ${Math.round(days / 7)} weeks`;
  return `about ${Math.round(days / 30)} months`;
}

// ---- Clustering -----------------------------------------------------------------------------------------------------

export interface ScreenPin {
  id: string;
  x: number;
  y: number;
}
export interface Cluster {
  ids: string[];
  x: number;
  y: number;
}

/** Pins closer on screen than `radius` become one marker (the first pin's place starts each group). */
export function clusterPins(pins: ScreenPin[], radius: number): Cluster[] {
  const out: Cluster[] = [];
  const taken = new Set<string>();
  const sorted = [...pins].sort((a, b) => a.y - b.y || a.x - b.x);
  for (const p of sorted) {
    if (taken.has(p.id)) continue;
    const group = sorted.filter((q) => !taken.has(q.id) && distance(p, q) <= radius);
    for (const q of group) taken.add(q.id);
    out.push({ ids: group.map((q) => q.id), x: group.reduce((s, q) => s + q.x, 0) / group.length, y: group.reduce((s, q) => s + q.y, 0) / group.length });
  }
  return out;
}

// ---- Views ----------------------------------------------------------------------------------------------------------

export interface View {
  /** Screen pixels per picture pixel. */
  scale: number;
  /** Where the picture's top-left corner is on screen. */
  tx: number;
  ty: number;
}

export const MAX_ZOOM = 15;

/** The view that shows a box of the picture (pins, or the whole map) in a viewport, with a margin. */
export function fitBox(box: { x: number; y: number; w: number; h: number }, vw: number, vh: number, margin = 40, maxScale = MAX_ZOOM): View {
  const w = Math.max(box.w, 1);
  const h = Math.max(box.h, 1);
  const scale = Math.min(maxScale, Math.max(0.01, Math.min((vw - margin * 2) / w, (vh - margin * 2) / h)));
  return { scale, tx: vw / 2 - (box.x + w / 2) * scale, ty: vh / 2 - (box.y + h / 2) * scale };
}

/** The view zoomed by `factor` around a screen spot, kept between the whole map's fit (a little smaller) and 15×. */
export function zoomAround(view: View, factor: number, sx: number, sy: number, minScale: number): View {
  const scale = Math.min(MAX_ZOOM, Math.max(minScale, view.scale * factor));
  const k = scale / view.scale;
  return { scale, tx: sx - (sx - view.tx) * k, ty: sy - (sy - view.ty) * k };
}

export const toScreen = (view: View, p: XY): XY => ({ x: p.x * view.scale + view.tx, y: p.y * view.scale + view.ty });
export const toPicture = (view: View, p: XY): XY => ({ x: (p.x - view.tx) / view.scale, y: (p.y - view.ty) / view.scale });

/** The box around what's on the map (pins first, else regions and labels), or null when nothing is. */
export function contentBox(map: WorldMap): { x: number; y: number; w: number; h: number } | null {
  const visible = visibleLayers(map);
  const spots: XY[] = map.pins.filter((p) => visible.has(p.layerId));
  if (spots.length < 2) {
    const points = pointMap(map);
    for (const g of map.regions) if (visible.has(g.layerId)) spots.push(...ringOf(map, g, points));
    for (const l of map.labels) if (visible.has(l.layerId)) spots.push(l);
  }
  if (spots.length < 2) return null;
  const xs = spots.map((p) => p.x);
  const ys = spots.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const w = Math.max(...xs) - x;
  const h = Math.max(...ys) - y;
  // A tight group would zoom in too far: at least a fifth of the map.
  const minW = map.picture.width / 5;
  const minH = map.picture.height / 5;
  return { x: x - Math.max(0, minW - w) / 2, y: y - Math.max(0, minH - h) / 2, w: Math.max(w, minW), h: Math.max(h, minH) };
}

// ---- The world around a map -----------------------------------------------------------------------------------------

/** Maps whose pins or regions lead into this one (the way up). */
export const mapsLeadingTo = (maps: WorldMap[], id: string) => maps.filter((m) => m.id !== id && (m.pins.some((p) => p.mapId === id) || m.regions.some((g) => g.mapId === id) || (m.decorations ?? []).some((d) => d.mapId === id)));

/** Where a card is on the world's maps (its pins, the regions given to it, and placed assets that are it). */
export function placesOf(maps: WorldMap[], cardId: string): { map: WorldMap; kind: 'pin' | 'region' | 'decoration'; id: string }[] {
  const out: { map: WorldMap; kind: 'pin' | 'region' | 'decoration'; id: string }[] = [];
  for (const m of maps) {
    for (const p of m.pins) if (p.cardId === cardId) out.push({ map: m, kind: 'pin', id: p.id });
    for (const g of m.regions) if (g.cardId === cardId) out.push({ map: m, kind: 'region', id: g.id });
    for (const d of m.decorations ?? []) if (d.cardId === cardId) out.push({ map: m, kind: 'decoration', id: d.id });
  }
  return out;
}

/** A pin's or region's name as shown: its card's current name first, then the map it leads to, then its own. */
export function nameOf(item: { cardId?: string; mapId?: string; name?: string; label?: RegionLabel }, cardName: (id: string) => string | undefined, mapName: (id: string) => string | undefined): string {
  return (item.cardId && cardName(item.cardId)) || item.label?.text || item.name || (item.mapId && mapName(item.mapId)) || '';
}
