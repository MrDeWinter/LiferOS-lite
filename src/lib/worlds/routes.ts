import type { MapPin, XY } from './maps';

/**
 * Routes: roads, railways, trade routes, flight paths,
 * hyperlanes and the rest, on maps of every kind. A route runs from one pin to another (`from`, `to`), through other pins
 * it stops at and points it bends through (`via`), drawn straight or as a smooth curve, with a kind (LiferOS's, by genre,
 * or the world's own: a name, colour, line style, width and speed) and a name of its own. Routes are kept on the map
 * (`WorldMap.lanes`, the name Stage 13's hyperlanes started with). Lengths come from the map's scale; a kind's speed
 * times a journey that takes it. Pure: the map stage, saved pictures, sites, journeys and agents share it.
 */

export type RoutePoint = { pin: string } | { x: number; y: number };
export type RouteStyle = 'solid' | 'dashed' | 'dotted' | 'dashdot' | 'rail' | 'double' | 'glow';
export type RouteSet = 'old' | 'war' | 'modern' | 'space';

export interface RouteKind {
  id: string;
  name: string;
  /** Which genres' set it belongs to (all are usable everywhere). */
  sets: RouteSet[];
  color: string;
  style: RouteStyle;
  /** How wide, relative to an ordinary road (1). */
  width: number;
  /** How far people get in a day along it, when the kind has its own speed (a railway, a flight path). */
  kmPerDay?: number;
  /** Drawn as a smooth curve unless the route says otherwise. */
  smooth?: boolean;
}

export const ROUTE_STYLES: { id: RouteStyle; name: string }[] = [
  { id: 'solid', name: 'A line' },
  { id: 'dashed', name: 'Dashes' },
  { id: 'dotted', name: 'Dots' },
  { id: 'dashdot', name: 'Dash and dot' },
  { id: 'rail', name: 'A railway' },
  { id: 'double', name: 'A double line' },
  { id: 'glow', name: 'A glow' },
];

export const ROUTE_SETS: { id: RouteSet; name: string }[] = [
  { id: 'old', name: 'Old roads and ways' },
  { id: 'war', name: 'The world wars' },
  { id: 'modern', name: 'Modern' },
  { id: 'space', name: 'Space' },
];

export const ROUTE_KINDS: RouteKind[] = [
  // Medieval, historical and fantasy.
  { id: 'road', name: 'Road', sets: ['old', 'war', 'modern'], color: '#8a5a32', style: 'solid', width: 1 },
  { id: 'track', name: 'Track', sets: ['old'], color: '#9a7a52', style: 'dashed', width: 0.75, smooth: true },
  { id: 'trade', name: 'Trade route', sets: ['old', 'space'], color: '#c9962e', style: 'dashed', width: 1, smooth: true },
  { id: 'pilgrim', name: 'Pilgrims’ way', sets: ['old'], color: '#7c5aa6', style: 'dotted', width: 0.9, smooth: true },
  { id: 'caravan', name: 'Caravan route', sets: ['old'], color: '#b8803c', style: 'dashdot', width: 0.9, smooth: true },
  { id: 'river-trade', name: 'River trade', sets: ['old'], color: '#3f7fb0', style: 'dashed', width: 1, smooth: true },
  { id: 'sealane', name: 'Sea lane', sets: ['old', 'war', 'modern'], color: '#2f5e8e', style: 'dashed', width: 0.85, smooth: true },
  { id: 'drove', name: 'Drove road', sets: ['old'], color: '#7a8a4a', style: 'dotted', width: 0.9 },
  { id: 'ley', name: 'Ley line', sets: ['old'], color: '#3fd0c0', style: 'glow', width: 0.8, smooth: true },
  { id: 'portal', name: 'A portal’s way', sets: ['old', 'space'], color: '#b06cff', style: 'dashdot', width: 0.8 },
  // The world wars.
  { id: 'front-line', name: 'Front line', sets: ['war'], color: '#b3261e', style: 'double', width: 1.4 },
  { id: 'trench-line', name: 'Trench line', sets: ['war'], color: '#6f5a43', style: 'dashdot', width: 1.1 },
  { id: 'supply-road', name: 'Supply road', sets: ['war'], color: '#7a6a3a', style: 'dashed', width: 1, kmPerDay: 250 },
  { id: 'military-rail', name: 'Military railway', sets: ['war'], color: '#4a4a3a', style: 'rail', width: 1, kmPerDay: 600, smooth: true },
  { id: 'convoy', name: 'Convoy route', sets: ['war'], color: '#33506e', style: 'dashed', width: 0.9, kmPerDay: 450, smooth: true },
  { id: 'bombing-run', name: 'Bombing run', sets: ['war'], color: '#5a4a7a', style: 'dotted', width: 0.9, kmPerDay: 6000, smooth: true },
  { id: 'advance', name: 'Line of advance', sets: ['war'], color: '#c0392b', style: 'solid', width: 1.3, kmPerDay: 25, smooth: true },
  { id: 'retreat', name: 'Retreat', sets: ['war'], color: '#7f8c8d', style: 'dashed', width: 1.1, kmPerDay: 30, smooth: true },
  // Contemporary.
  { id: 'motorway', name: 'Motorway', sets: ['modern'], color: '#d0533a', style: 'double', width: 1.5, kmPerDay: 900, smooth: true },
  { id: 'main-road', name: 'Main road', sets: ['modern'], color: '#e6a23c', style: 'double', width: 1.1, kmPerDay: 550, smooth: true },
  { id: 'railway', name: 'Railway', sets: ['war', 'modern'], color: '#3b3b3b', style: 'rail', width: 1.1, kmPerDay: 1500, smooth: true },
  { id: 'highspeed', name: 'High-speed rail', sets: ['modern'], color: '#c0392b', style: 'rail', width: 1.2, kmPerDay: 4000, smooth: true },
  { id: 'metro', name: 'Metro or tram', sets: ['modern'], color: '#2e86de', style: 'solid', width: 1, kmPerDay: 400 },
  { id: 'ferry', name: 'Ferry', sets: ['modern'], color: '#1f78b4', style: 'dashed', width: 0.9, kmPerDay: 600, smooth: true },
  { id: 'shipping', name: 'Shipping lane', sets: ['modern'], color: '#345b84', style: 'dashed', width: 0.75, kmPerDay: 900, smooth: true },
  { id: 'flight', name: 'Flight path', sets: ['modern'], color: '#6c5ce7', style: 'dashed', width: 0.7, kmPerDay: 15000, smooth: true },
  { id: 'pipeline', name: 'Pipeline', sets: ['modern'], color: '#7f8c8d', style: 'dashdot', width: 0.9 },
  { id: 'power', name: 'Power line', sets: ['modern'], color: '#b38b00', style: 'dotted', width: 0.7 },
  // Science fiction (the first five are Stage 13's lanes).
  { id: 'hyperlane', name: 'Hyperlane', sets: ['space'], color: '#8ab8ff', style: 'glow', width: 0.8 },
  { id: 'jump', name: 'Jump route', sets: ['space'], color: '#c9a7ff', style: 'dashed', width: 0.8 },
  { id: 'wormhole', name: 'Wormhole', sets: ['space'], color: '#7ff0d8', style: 'dotted', width: 0.8 },
  { id: 'border', name: 'Contested way', sets: ['space'], color: '#ff7a6a', style: 'dashdot', width: 0.8 },
  { id: 'maglev', name: 'Maglev', sets: ['space', 'modern'], color: '#22c5d8', style: 'rail', width: 1.1, kmPerDay: 9000, smooth: true },
  { id: 'lift', name: 'Orbital lift', sets: ['space'], color: '#d8dde6', style: 'double', width: 1.1 },
  { id: 'shuttle', name: 'Shuttle route', sets: ['space'], color: '#a3e635', style: 'dashed', width: 0.7, kmPerDay: 40000, smooth: true },
];
const BUILT_IN = new Map(ROUTE_KINDS.map((k) => [k.id, k]));
export const isOwnKind = (id: string) => /^own-[a-z0-9-]{1,40}$/.test(id);

/** The set a world's genre puts first. */
export function setForGenre(genre: string | undefined): RouteSet {
  if (genre === 'science-fiction') return 'space';
  if (genre === 'contemporary') return 'modern';
  if (genre === 'world-wars') return 'war';
  return 'old';
}

/** A route's kind: one of LiferOS's, or the world's own; one that's gone draws as a plain road. */
export function routeKindOf(id: string, own: readonly RouteKind[] = []): RouteKind {
  return BUILT_IN.get(id) ?? own.find((k) => k.id === id) ?? { id, name: 'A route', sets: ['old'], color: '#808080', style: 'solid', width: 1 };
}

/** Every kind for a world, in the order its genre puts them: its own first, then its genre's set, then the others. */
export function routeKindsFor(genre: string | undefined, own: readonly RouteKind[] = []): { set: RouteSet | 'own'; name: string; kinds: RouteKind[] }[] {
  const first = setForGenre(genre);
  const order: RouteSet[] = [first, ...ROUTE_SETS.map((s) => s.id).filter((s) => s !== first)];
  const shown = new Set<string>();
  const groups = order.map((set) => {
    const kinds = ROUTE_KINDS.filter((k) => k.sets.includes(set) && !shown.has(k.id));
    kinds.forEach((k) => shown.add(k.id));
    return { set, name: ROUTE_SETS.find((s) => s.id === set)!.name, kinds };
  });
  return [...(own.length ? [{ set: 'own' as const, name: 'Your own', kinds: [...own] }] : []), ...groups.filter((g) => g.kinds.length)];
}

/** The world's own kinds as kept. */
export function cleanRouteKinds(raw: unknown): RouteKind[] {
  const out: RouteKind[] = [];
  for (const k of Array.isArray(raw) ? raw : []) {
    const r = (k ?? {}) as Record<string, unknown>;
    const id = typeof r.id === 'string' && isOwnKind(r.id) ? r.id : null;
    const name = typeof r.name === 'string' ? r.name.replace(/\u0000/g, '').trim().slice(0, 40) : '';
    if (!id || !name || out.some((x) => x.id === id)) continue;
    out.push({
      id,
      name,
      sets: ['old'],
      color: typeof r.color === 'string' && /^#[0-9a-f]{6}$/i.test(r.color) ? r.color.toLowerCase() : '#808080',
      style: ROUTE_STYLES.some((s) => s.id === r.style) ? (r.style as RouteStyle) : 'solid',
      width: Math.round(Math.min(3, Math.max(0.3, typeof r.width === 'number' && Number.isFinite(r.width) ? r.width : 1)) * 100) / 100,
      ...(typeof r.kmPerDay === 'number' && r.kmPerDay > 0 ? { kmPerDay: Math.round(Math.min(1e17, r.kmPerDay) * 100) / 100 } : {}),
      ...(r.smooth === true ? { smooth: true } : {}),
    });
    if (out.length >= 30) break;
  }
  return out;
}
export const ownKindId = () => `own-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

// ---- Routes as kept -----------------------------------------------------------------------------------------------

export interface MapRouteShape {
  id: string;
  from: string;
  /** The pin it goes to; '' when it ends in open country (`end`, Stage 22). */
  to: string;
  /** Where it ends when it ends away from a pin, in the picture's pixels. */
  end?: { x: number; y: number };
  kind: string;
  /** Pins it stops at and points it bends through, in order, between its ends. */
  via?: RoutePoint[];
  name?: string;
  /** Drawn straight or as a smooth curve; unset, its kind says. */
  smooth?: boolean;
}

const isId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,80}$/.test(v);

const pointOf = (v: unknown): { x: number; y: number } | null => {
  const p = (v ?? {}) as Record<string, unknown>;
  return typeof p.x === 'number' && typeof p.y === 'number' && Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 } : null;
};

/** Whether a route can be drawn with these pins: its first pin, and its last pin or its end in open country. */
export const routeDrawable = (r: MapRouteShape, pins: { has: (id: string) => boolean }) => pins.has(r.from) && (r.end && !r.to ? true : pins.has(r.to));

/**
 * Routes as kept: from a pin to another pin on the map, or to a point in open country, with stops that are
 * there; each pair of pins once when it's straight.
 */
export function cleanRoutes<T extends MapRouteShape>(raw: unknown, pinIds: ReadonlySet<string>, max = 1500): T[] {
  const out: T[] = [];
  const straight = new Set<string>();
  for (const l of Array.isArray(raw) ? raw : []) {
    const r = (l ?? {}) as Record<string, unknown>;
    if (!isId(r.id) || !isId(r.from) || !pinIds.has(r.from) || out.some((x) => x.id === r.id)) continue;
    const toPin = isId(r.to) && pinIds.has(r.to);
    const end = toPin ? null : pointOf(r.end);
    if (!toPin && !end) continue;
    const via: RoutePoint[] = [];
    for (const p of Array.isArray(r.via) ? r.via.slice(0, 300) : []) {
      const pp = (p ?? {}) as Record<string, unknown>;
      if (isId(pp.pin) && pinIds.has(pp.pin)) via.push({ pin: pp.pin });
      else if (typeof pp.x === 'number' && typeof pp.y === 'number' && Number.isFinite(pp.x) && Number.isFinite(pp.y)) via.push({ x: Math.round(pp.x * 10) / 10, y: Math.round(pp.y * 10) / 10 });
    }
    if (toPin && r.from === r.to && !via.length) continue;
    const kind = typeof r.kind === 'string' && (BUILT_IN.has(r.kind) || isOwnKind(r.kind)) ? r.kind : 'road';
    if (toPin && !via.length) {
      const pair = `${[r.from, r.to].sort().join('|')}|${kind}`;
      if (straight.has(pair)) continue;
      straight.add(pair);
    }
    const name = typeof r.name === 'string' ? r.name.replace(/\u0000/g, '').trim().slice(0, 80) : '';
    out.push({ id: r.id, from: r.from, to: toPin ? (r.to as string) : '', ...(end ? { end } : {}), kind, ...(via.length ? { via } : {}), ...(name ? { name } : {}), ...(typeof r.smooth === 'boolean' ? { smooth: r.smooth } : {}) } as T);
    if (out.length >= max) break;
  }
  return out;
}

// ---- Geometry -----------------------------------------------------------------------------------------------------

type Pins = ReadonlyMap<string, Pick<MapPin, 'x' | 'y'>>;
export const pinsById = (pins: readonly MapPin[]): Pins => new Map(pins.map((p) => [p.id, p]));

/** The picture's width when a map wraps east to west (a whole planet, Stage 16), else 0. */
export const wrapWidth = (map: { painted?: { wrap?: boolean }; picture: { width: number } }) => (map.painted?.wrap ? map.picture.width : 0);

/**
 * Points made to go the short way round a map that wraps `w` wide: each becomes the copy of itself, a
 * picture's width east or west, nearest the one before, so a road between pins either side of the seam crosses it.
 */
export function unwrapAlong<T extends XY>(points: T[], w: number): T[] {
  if (!w || points.length < 2) return points;
  const out: T[] = [points[0]!];
  for (let i = 1; i < points.length; i += 1) {
    const prev = out[i - 1]!;
    let x = points[i]!.x;
    while (x - prev.x > w / 2) x -= w;
    while (prev.x - x > w / 2) x += w;
    out.push(x === points[i]!.x ? points[i]! : { ...points[i]!, x });
  }
  return out;
}

/** A route's points in order (its ends, stops and bends), each saying the pin it is, if one. Stops that are gone are left out. On a map that wraps (`wrapW`), the short way round. */
export function routeStops(route: MapRouteShape, pins: Pins, wrapW = 0): { at: XY; pin?: string }[] {
  const out: { at: XY; pin?: string }[] = [];
  const push = (p: RoutePoint) => {
    if ('pin' in p) {
      const at = pins.get(p.pin);
      if (at) out.push({ at: { x: at.x, y: at.y }, pin: p.pin });
    } else out.push({ at: { x: p.x, y: p.y } });
  };
  push({ pin: route.from });
  for (const p of route.via ?? []) push(p);
  if (route.end && !route.to) out.push({ at: { x: route.end.x, y: route.end.y } });
  else push({ pin: route.to });
  if (!wrapW) return out;
  const ats = unwrapAlong(out.map((s) => s.at), wrapW);
  return out.map((s, i) => ({ ...s, at: ats[i]! }));
}

/** Catmull-Rom through the points, sampled: a smooth line that passes every one. */
export function smoothThrough(points: XY[], steps = 8): XY[] {
  if (points.length < 3) return points;
  const out: XY[] = [points[0]!];
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)]!;
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p3 = points[Math.min(points.length - 1, i + 2)]!;
    for (let s = 1; s <= steps; s += 1) {
      const t = s / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push({
        x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  return out;
}

export const smoothOf = (route: MapRouteShape, kind: RouteKind) => route.smooth ?? kind.smooth ?? false;

/** The line a route is drawn along, in the picture's pixels (the short way round a map that wraps `wrapW` wide). */
export function routeLine(route: MapRouteShape, pins: Pins, own: readonly RouteKind[] = [], wrapW = 0): XY[] {
  const pts = routeStops(route, pins, wrapW).map((p) => p.at);
  return smoothOf(route, routeKindOf(route.kind, own)) ? smoothThrough(pts) : pts;
}

export const lineLength = (pts: XY[]) => pts.reduce((s, p, i) => (i ? s + Math.hypot(p.x - pts[i - 1]!.x, p.y - pts[i - 1]!.y) : 0), 0);

/** The part of a route between two of its pins (in either order), as drawn. */
export function routeBetween(route: MapRouteShape, a: string, b: string, pins: Pins, own: readonly RouteKind[] = [], wrapW = 0): XY[] | null {
  const stops = routeStops(route, pins, wrapW);
  const ia = stops.findIndex((s) => s.pin === a);
  const ib = stops.findIndex((s) => s.pin === b);
  if (ia < 0 || ib < 0 || ia === ib) return null;
  const part = stops.slice(Math.min(ia, ib), Math.max(ia, ib) + 1).map((s) => s.at);
  const line = smoothOf(route, routeKindOf(route.kind, own)) ? smoothThrough(part) : part;
  return ia < ib ? line : [...line].reverse();
}

/** One step of a way along routes: the points between two pins on one route, and its kind. */
export interface RouteStep {
  routeId: string;
  kind: string;
  points: XY[];
}

/** The shortest way from one pin to another along a map's routes (through the pins they stop at), or null. */
export function wayAlongRoutes(map: { pins: readonly MapPin[]; lanes?: readonly MapRouteShape[]; painted?: { wrap?: boolean }; picture?: { width: number } }, fromPin: string, toPin: string, own: readonly RouteKind[] = []): RouteStep[] | null {
  const pins = pinsById([...map.pins]);
  const wrapW = map.picture ? wrapWidth({ painted: map.painted, picture: map.picture }) : 0;
  if (!pins.has(fromPin) || !pins.has(toPin)) return null;
  if (fromPin === toPin) return [];
  // Each route between two pins next to each other on it is an edge.
  const edges = new Map<string, { to: string; step: RouteStep; len: number }[]>();
  for (const r of map.lanes ?? []) {
    const stops = routeStops(r, pins, wrapW);
    const pinAt = stops.map((s, i) => (s.pin ? i : -1)).filter((i) => i >= 0);
    for (let k = 1; k < pinAt.length; k += 1) {
      const a = stops[pinAt[k - 1]!]!.pin!;
      const b = stops[pinAt[k]!]!.pin!;
      const seg = stops.slice(pinAt[k - 1]!, pinAt[k]! + 1).map((s) => s.at);
      const line = smoothOf(r, routeKindOf(r.kind, own)) ? smoothThrough(seg) : seg;
      const len = lineLength(line);
      (edges.get(a) ?? edges.set(a, []).get(a)!).push({ to: b, step: { routeId: r.id, kind: r.kind, points: line }, len });
      (edges.get(b) ?? edges.set(b, []).get(b)!).push({ to: a, step: { routeId: r.id, kind: r.kind, points: [...line].reverse() }, len });
    }
  }
  const dist = new Map<string, number>([[fromPin, 0]]);
  const via = new Map<string, { from: string; step: RouteStep }>();
  const open = new Set([fromPin]);
  while (open.size) {
    let cur = '';
    let d = Infinity;
    for (const o of open) if (dist.get(o)! < d) {
      d = dist.get(o)!;
      cur = o;
    }
    open.delete(cur);
    if (cur === toPin) break;
    for (const e of edges.get(cur) ?? []) {
      const nd = d + e.len;
      if (nd < (dist.get(e.to) ?? Infinity)) {
        dist.set(e.to, nd);
        via.set(e.to, { from: cur, step: e.step });
        open.add(e.to);
      }
    }
  }
  if (!dist.has(toPin)) return null;
  const steps: RouteStep[] = [];
  for (let at = toPin; at !== fromPin; at = via.get(at)!.from) steps.unshift(via.get(at)!.step);
  return steps;
}

// ---- Drawing ------------------------------------------------------------------------------------------------------

export interface StrokePart {
  color: string;
  width: number;
  opacity: number;
  dash?: string;
  cap: 'round' | 'butt';
}

/** How a kind is drawn, as strokes one over another, for a line `sw` wide. */
export function strokesOf(kind: RouteKind, sw: number): StrokePart[] {
  const w = sw * kind.width;
  const f = (n: number) => Math.round(n * 10) / 10;
  switch (kind.style) {
    case 'dashed':
      return [{ color: kind.color, width: w, opacity: 0.95, dash: `${f(w * 4)} ${f(w * 2.6)}`, cap: 'butt' }];
    case 'dotted':
      return [{ color: kind.color, width: w * 1.2, opacity: 0.95, dash: `0.1 ${f(w * 2.6)}`, cap: 'round' }];
    case 'dashdot':
      return [{ color: kind.color, width: w, opacity: 0.95, dash: `${f(w * 5)} ${f(w * 2)} 0.1 ${f(w * 2)}`, cap: 'round' }];
    case 'rail':
      return [
        { color: kind.color, width: w * 1.5, opacity: 0.95, cap: 'butt' },
        { color: '#ffffff', width: w * 0.7, opacity: 0.95, dash: `${f(w * 2.4)} ${f(w * 2.4)}`, cap: 'butt' },
      ];
    case 'double':
      return [
        { color: kind.color, width: w * 1.8, opacity: 0.95, cap: 'round' },
        { color: '#fff8ea', width: w * 0.75, opacity: 0.95, cap: 'round' },
      ];
    case 'glow':
      return [
        { color: kind.color, width: w * 5, opacity: 0.16, cap: 'round' },
        { color: kind.color, width: w, opacity: 0.9, cap: 'round' },
      ];
    default:
      return [{ color: kind.color, width: w, opacity: 0.95, cap: 'round' }];
  }
}

/** A route's line width on a picture of this size (about what a road looks like on a screen showing it whole). */
export const routeWidth = (picture: { width: number; height: number }) => Math.max(1.2, Math.min(picture.width, picture.height) / 700) * 2;

export const pathD = (pts: XY[]) => (pts.length ? `M${pts.map((p) => `${Math.round(p.x * 10) / 10} ${Math.round(p.y * 10) / 10}`).join(' L')}` : '');

/** Every route of a map as SVG markup in the picture's pixels (for saved pictures, sites and the phone). */
export function routesMarkup(map: { pins: readonly MapPin[]; lanes?: readonly MapRouteShape[]; picture: { width: number; height: number }; painted?: { wrap?: boolean } }, own: readonly RouteKind[] = [], shownLayers?: ReadonlySet<string>): string {
  if (!map.lanes?.length) return '';
  const pins = pinsById(map.pins.filter((p) => !shownLayers || shownLayers.has(p.layerId)));
  const sw = routeWidth(map.picture);
  let out = '';
  for (const r of map.lanes) {
    if (!routeDrawable(r, pins)) continue;
    const d = pathD(routeLine(r, pins, own, wrapWidth(map)));
    for (const s of strokesOf(routeKindOf(r.kind, own), sw)) out += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${Math.round(s.width * 10) / 10}" stroke-opacity="${s.opacity}" stroke-linecap="${s.cap}" stroke-linejoin="round"${s.dash ? ` stroke-dasharray="${s.dash}"` : ''}/>`;
  }
  return out;
}

/** The kinds a map's routes use, for its legend. */
export function routeKindsUsed(map: { lanes?: readonly MapRouteShape[] }, own: readonly RouteKind[] = []): RouteKind[] {
  const seen = new Set<string>();
  const out: RouteKind[] = [];
  for (const r of map.lanes ?? []) {
    if (seen.has(r.kind)) continue;
    seen.add(r.kind);
    out.push(routeKindOf(r.kind, own));
  }
  return out;
}
