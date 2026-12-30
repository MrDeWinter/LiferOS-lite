import { seeded } from './cityGeom';
import type { MapLane, MapPin, PinSize, WorldMap } from './maps';
import { cleanRoutes, routeKindOf, ROUTE_KINDS, wayAlongRoutes, type RouteKind } from './routes';

/**
 * Space maps: a galaxy or universe, and a star system. Their sky (a star
 * field, a galaxy generated from a seed, nebulae painted in soft clouds, and for a system its orbits and belts) is
 * the map's picture, drawn by LiferOS (spaceRender.ts) from `WorldMap.sky`. Star systems are pins with a star kind
 * (`MapPin.star`), joined by hyperlanes (`WorldMap.lanes`, pin to pin). In a star system map the bodies (stars,
 * planets, moons, belts, stations, gates, comets) are kept in the sky's system and each is a pin placed on its orbit
 * (`MapPin.body`), so a planet can lead into its own painted map as any pin can. Pure: the editor, saving, the map
 * stage, sites and agents share it.
 */

export const STAR_KINDS = [
  { id: 'blue', name: 'Blue giant', asset: 'sun', fill: '#9db4ff', weight: 3, zone: 8 },
  { id: 'white', name: 'White star', asset: 'sun', fill: '#e6edff', weight: 8, zone: 2.2 },
  { id: 'yellow', name: 'Yellow star', asset: 'sun', fill: '#ffd86b', weight: 18, zone: 1 },
  { id: 'orange', name: 'Orange dwarf', asset: 'sun', fill: '#ffa95a', weight: 22, zone: 0.6 },
  { id: 'red', name: 'Red dwarf', asset: 'sun', fill: '#ff6a4d', weight: 36, zone: 0.2 },
  { id: 'red-giant', name: 'Red giant', asset: 'sun', fill: '#ff4f3a', weight: 3, zone: 4 },
  { id: 'white-dwarf', name: 'White dwarf', asset: 'sun', fill: '#f4f8ff', weight: 4, zone: 0.1 },
  { id: 'binary', name: 'Twin stars', asset: 'binary-star', fill: '#ffd86b', weight: 5, zone: 1.4 },
  { id: 'neutron', name: 'Neutron star', asset: 'sun', fill: '#b8f0ff', weight: 0.6, zone: 0.05 },
  { id: 'black-hole', name: 'Black hole', asset: 'black-hole', fill: '#e2631c', weight: 0.4, zone: 0.05 },
] as const;
export type StarKind = (typeof STAR_KINDS)[number]['id'];
export const starKindOf = (id: unknown) => STAR_KINDS.find((s) => s.id === id) ?? STAR_KINDS[2];

export const PLANET_LOOKS = [
  { id: 'rocky-planet', name: 'Rocky' },
  { id: 'earthlike', name: 'Earth-like' },
  { id: 'ocean-planet', name: 'Ocean' },
  { id: 'desert-planet', name: 'Desert' },
  { id: 'lava-planet', name: 'Lava' },
  { id: 'ice-planet', name: 'Ice' },
  { id: 'gas-giant', name: 'Gas giant' },
  { id: 'ringed-planet', name: 'Ringed giant' },
] as const;
export type PlanetLook = (typeof PLANET_LOOKS)[number]['id'];

export const BODY_KINDS = [
  { id: 'star', name: 'Star', asset: 'sun', size: 'l' },
  { id: 'planet', name: 'Planet', asset: 'rocky-planet', size: 'm' },
  { id: 'moon', name: 'Moon', asset: 'moon', size: 's' },
  { id: 'belt', name: 'Asteroid belt', asset: 'asteroid-field', size: 's' },
  { id: 'station', name: 'Station', asset: 'station', size: 's' },
  { id: 'gate', name: 'Gate', asset: 'jump-gate', size: 'm' },
  { id: 'comet', name: 'Comet', asset: 'comet', size: 's' },
] as const;
export type BodyKind = (typeof BODY_KINDS)[number]['id'];
export const bodyKindOf = (id: unknown) => BODY_KINDS.find((b) => b.id === id) ?? BODY_KINDS[1];

/** The kinds of route a galaxy's lanes start as (Stage 14 made lanes routes: every kind can be used). */
export const LANE_KINDS = ROUTE_KINDS.filter((k) => k.sets.includes('space'));
export type LaneKind = string;
export const laneKindOf = (id: unknown, own: readonly RouteKind[] = []) => routeKindOf(typeof id === 'string' ? id : 'hyperlane', own);

export const GALAXY_SHAPES = [
  { id: 'spiral', name: 'Spiral' },
  { id: 'barred', name: 'Barred spiral' },
  { id: 'elliptical', name: 'Elliptical' },
  { id: 'irregular', name: 'Irregular' },
  { id: 'galaxies', name: 'Many galaxies (a universe)' },
  { id: 'none', name: 'Stars only (a sector)' },
] as const;
export type GalaxyShape = (typeof GALAXY_SHAPES)[number]['id'];

/** How much a galaxy map spans, to set its scale. */
export const SKY_SPANS = [
  { id: 'cluster', name: 'A star cluster', across: 100, unit: 'ly' },
  { id: 'sector', name: 'A sector', across: 2000, unit: 'ly' },
  { id: 'galaxy', name: 'A galaxy', across: 120_000, unit: 'ly' },
  { id: 'universe', name: 'A group of galaxies', across: 10_000_000, unit: 'ly' },
] as const;
export type SkySpan = (typeof SKY_SPANS)[number]['id'];

export interface Galaxy {
  shape: GalaxyShape;
  arms: number;
  /** How tightly the arms wind, 0.2 to 2.5. */
  twist: number;
  /** Turned, in degrees. */
  turn: number;
  /** Seen at a slant: 0 face on, 0.7 nearly edge on. */
  tilt: number;
  /** How much of the picture it fills, 0.2 to 1. */
  size: number;
  core: string;
  armColor: string;
  /** How bright, 0.2 to 1.5. */
  glow: number;
}

export interface Nebula {
  id: string;
  color: string;
  opacity: number;
  /** Soft clouds: [x, y, radius] in the picture's pixels. */
  puffs: [number, number, number][];
}

export interface SystemBody {
  id: string;
  kind: BodyKind;
  name: string;
  /** A star's kind. */
  star?: StarKind;
  /** A planet's look (one of LiferOS's planet assets). */
  look?: PlanetLook;
  /** What it goes round (a moon's planet, a station's world); the system's star(s) when unset. */
  around?: string;
  /** How far out it goes round, in astronomical units (a moon's in thousands of km). */
  au: number;
  /** Where on its orbit, in degrees (0 is east, going clockwise on screen). */
  angle: number;
  /**
   * How stretched its orbit is: 0 a circle, up to 0.95 a comet's long ellipse, with what it goes round at
   * one end; `au` is then halfway across its orbit's long way.
   */
  ecc?: number;
  /** Which way its orbit's far end lies, in degrees (as `angle`). */
  turn?: number;
}

export interface StarSystem {
  /** To scale (distances true, inner worlds close together) or neatly spaced (easy to read). */
  spacing: 'scale' | 'neat';
  orbits: boolean;
  bodies: SystemBody[];
}

export interface Sky {
  kind: 'galaxy' | 'system';
  seed: number;
  background: string;
  /** How many background stars, 0 to 1. */
  stars: number;
  galaxy?: Galaxy;
  nebulae: Nebula[];
  system?: StarSystem;
  /** A galaxy map's span (its scale), in its unit. */
  span?: { across: number; unit: 'ly' | 'pc' };
}

export const SKY_LIMITS = { nebulae: 40, puffs: 3000, bodies: 120, lanes: 1500, name: 80 } as const;
export const DEFAULT_GALAXY: Galaxy = { shape: 'spiral', arms: 4, twist: 1.1, turn: 0, tilt: 0.25, size: 0.82, core: '#ffe9b8', armColor: '#9fc4ff', glow: 1 };

// ---- Cleaning -------------------------------------------------------------------------------------------------------

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\u0000/g, '').trim().slice(0, max) : '');
const isId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,80}$/.test(v);
const num = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);
const hex = (v: unknown, fallback: string) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : fallback);
const ids = <T extends string>(list: readonly { id: T }[]) => list.map((x) => x.id as string);
const oneOf = <T extends string>(v: unknown, list: readonly { id: T }[], fallback: T): T => (ids(list).includes(v as string) ? (v as T) : fallback);
const r1 = (n: number) => Math.round(n * 10) / 10;

export function cleanGalaxy(raw: unknown): Galaxy {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_GALAXY;
  return {
    shape: oneOf(r.shape, GALAXY_SHAPES, d.shape),
    arms: Math.round(num(r.arms, 1, 8, d.arms)),
    twist: r1(num(r.twist, 0.2, 2.5, d.twist) * 10) / 10,
    turn: Math.round(num(r.turn, -180, 180, d.turn)),
    tilt: Math.round(num(r.tilt, 0, 0.75, d.tilt) * 100) / 100,
    size: Math.round(num(r.size, 0.2, 1, d.size) * 100) / 100,
    core: hex(r.core, d.core),
    armColor: hex(r.armColor, d.armColor),
    glow: Math.round(num(r.glow, 0.2, 1.5, d.glow) * 100) / 100,
  };
}

export function cleanBody(raw: unknown): SystemBody | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!isId(r.id)) return null;
  const kind = oneOf(r.kind, BODY_KINDS, 'planet');
  return {
    id: r.id,
    kind,
    name: str(r.name, SKY_LIMITS.name) || bodyKindOf(kind).name,
    ...(kind === 'star' ? { star: oneOf(r.star, STAR_KINDS, 'yellow') } : {}),
    ...(kind === 'planet' ? { look: oneOf(r.look, PLANET_LOOKS, 'rocky-planet') } : {}),
    ...(isId(r.around) && r.around !== r.id ? { around: r.around } : {}),
    au: Math.round(num(r.au, 0, 1_000_000, 1) * 1000) / 1000,
    angle: Math.round(num(r.angle, -360, 720, 0)) % 360,
    // A stretched orbit; belts and stars stay round.
    ...(() => {
      const ecc = Math.round(num(r.ecc, 0, 0.95, 0) * 100) / 100;
      if (!ecc || kind === 'belt' || kind === 'star') return {};
      return { ecc, turn: ((Math.round(num(r.turn, -360, 720, 0)) % 360) + 360) % 360 };
    })(),
  };
}

/** A sky as kept. */
export function cleanSky(raw: unknown): Sky | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const kind = r.kind === 'system' ? 'system' : r.kind === 'galaxy' ? 'galaxy' : null;
  if (!kind) return undefined;
  const nebulae: Nebula[] = [];
  let puffsLeft: number = SKY_LIMITS.puffs;
  for (const n of Array.isArray(r.nebulae) ? r.nebulae.slice(0, SKY_LIMITS.nebulae) : []) {
    const nn = n as Record<string, unknown>;
    if (!isId(nn?.id) || nebulae.some((x) => x.id === nn.id)) continue;
    const puffs: [number, number, number][] = [];
    for (const p of Array.isArray(nn.puffs) ? nn.puffs : []) {
      if (puffsLeft <= 0) break;
      if (!Array.isArray(p) || p.length < 3 || !p.slice(0, 3).every((x) => typeof x === 'number' && Number.isFinite(x))) continue;
      puffs.push([Math.round(num(p[0], -4000, 12000, 0)), Math.round(num(p[1], -4000, 12000, 0)), Math.round(num(p[2], 4, 2000, 60))]);
      puffsLeft -= 1;
    }
    if (puffs.length) nebulae.push({ id: nn.id, color: hex(nn.color, '#8a5cff'), opacity: Math.round(num(nn.opacity, 0.05, 1, 0.4) * 100) / 100, puffs });
  }
  let system: StarSystem | undefined;
  if (kind === 'system') {
    const s = (r.system && typeof r.system === 'object' ? r.system : {}) as Record<string, unknown>;
    const bodies: SystemBody[] = [];
    for (const b of Array.isArray(s.bodies) ? s.bodies : []) {
      const c = cleanBody(b);
      if (c && !bodies.some((x) => x.id === c.id) && bodies.length < SKY_LIMITS.bodies) bodies.push(c);
    }
    // What a body goes round must be in the system, and not go round it in turn.
    const byId = new Map(bodies.map((b) => [b.id, b]));
    for (const b of bodies) if (b.around && (!byId.has(b.around) || byId.get(b.around)!.around === b.id)) delete b.around;
    system = { spacing: s.spacing === 'scale' ? 'scale' : 'neat', orbits: s.orbits !== false, bodies };
  }
  const span = r.span && typeof r.span === 'object' ? (r.span as Record<string, unknown>) : null;
  return {
    kind,
    seed: Math.round(num(r.seed, 1, 2 ** 31, 1)),
    background: hex(r.background, '#05070f'),
    stars: Math.round(num(r.stars, 0, 1, 0.5) * 100) / 100,
    ...(kind === 'galaxy' ? { galaxy: cleanGalaxy(r.galaxy) } : {}),
    nebulae,
    ...(system ? { system } : {}),
    ...(span && typeof span.across === 'number' && span.across > 0 ? { span: { across: Math.min(1e9, span.across), unit: span.unit === 'pc' ? 'pc' : 'ly' } } : {}),
  };
}

/** Lanes as kept: routes (routes.ts) between pins that are on the map. */
export const cleanLanes = (raw: unknown, pinIds: ReadonlySet<string>): MapLane[] => cleanRoutes<MapLane>(raw, pinIds, SKY_LIMITS.lanes);

// ---- Names --------------------------------------------------------------------------------------------------------

const SYLLABLES = ['ka', 'ro', 'vel', 'an', 'tir', 'sol', 'mi', 'ra', 'zen', 'dor', 'eth', 'ul', 'qua', 'nox', 'ae', 'lys', 'or', 'ion', 'vak', 'sei', 'tor', 'ny', 'cal', 'phe', 'dra', 'xi', 'mar', 'um', 'os', 'ter', 'bel', 'kor', 'syn', 'ith', 'ga', 'lu', 'ven', 'ost', 'rha', 'ce'];
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV'];

/** Made-up names for stars and moons, never twice from one maker. */
export function starNamer(rnd: () => number, taken: Iterable<string> = []) {
  const used = new Set([...taken].map((n) => n.toLowerCase()));
  return (): string => {
    for (let i = 0; i < 40; i += 1) {
      let name: string;
      if (rnd() < 0.14) name = `${String.fromCharCode(65 + Math.floor(rnd() * 26))}${String.fromCharCode(65 + Math.floor(rnd() * 26))}-${100 + Math.floor(rnd() * 900)}`;
      else {
        const n = rnd() < 0.55 ? 2 : 3;
        let s = '';
        for (let j = 0; j < n; j += 1) s += SYLLABLES[Math.floor(rnd() * SYLLABLES.length)];
        name = s[0]!.toUpperCase() + s.slice(1);
        if (rnd() < 0.12) name += rnd() < 0.5 ? ' Prime' : ' Major';
      }
      if (!used.has(name.toLowerCase())) {
        used.add(name.toLowerCase());
        return name;
      }
    }
    return `Star ${used.size + 1}`;
  };
}
export const roman = (n: number) => ROMAN[n - 1] ?? String(n);

// ---- Galaxies -----------------------------------------------------------------------------------------------------

function gauss(rnd: () => number): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = rnd();
  while (v === 0) v = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Small galaxies of a universe map: where they are, how big, their shape and turn (from the seed). */
export function universeGalaxies(g: Galaxy, w: number, h: number, seed: number) {
  const rnd = seeded(seed * 31 + 5);
  const n = 14 + Math.round(g.size * 26);
  return Array.from({ length: n }, () => ({
    x: w * (0.06 + rnd() * 0.88),
    y: h * (0.06 + rnd() * 0.88),
    r: Math.min(w, h) * (0.025 + rnd() ** 2 * 0.1),
    spiral: rnd() < 0.6,
    turn: rnd() * Math.PI,
    tilt: rnd() * 0.7,
    arms: 2 + Math.floor(rnd() * 3),
  }));
}

/**
 * A point drawn from a galaxy's stars: on an arm (wound by its twist), in the core or bar, in an elliptical's glow,
 * in an irregular's clumps, in one of a universe's galaxies, or anywhere for stars only. `where` is 0 to 1, how far
 * out (for colouring), and `arm` whether it's on an arm.
 */
export function sampleGalaxy(g: Galaxy, w: number, h: number, seed: number, rnd: () => number): { x: number; y: number; where: number; arm: boolean } {
  const cx = w / 2;
  const cy = h / 2;
  const R = (Math.min(w, h) / 2) * g.size;
  const place = (u: number, v: number, turn: number, tilt: number, ox = cx, oy = cy) => {
    const vv = v * (1 - tilt);
    return { x: ox + u * Math.cos(turn) - vv * Math.sin(turn), y: oy + u * Math.sin(turn) + vv * Math.cos(turn) };
  };
  const turn = (g.turn * Math.PI) / 180;
  switch (g.shape) {
    case 'none':
      return { x: rnd() * w, y: rnd() * h, where: rnd(), arm: false };
    case 'elliptical': {
      const r = Math.abs(gauss(rnd)) * 0.38;
      const a = rnd() * Math.PI * 2;
      return { ...place(Math.cos(a) * r * R * 1.25, Math.sin(a) * r * R * 0.8, turn, g.tilt), where: Math.min(1, r * 1.6), arm: false };
    }
    case 'irregular': {
      const clumps = seeded(seed * 7 + 1);
      const k = 3 + Math.floor(clumps() * 4);
      const list = Array.from({ length: k }, () => ({ x: (clumps() - 0.5) * 1.2, y: (clumps() - 0.5) * 0.9, s: 0.12 + clumps() * 0.22 }));
      const c = list[Math.floor(rnd() * k)]!;
      const u = (c.x + gauss(rnd) * c.s) * R;
      const v = (c.y + gauss(rnd) * c.s) * R;
      return { ...place(u, v, turn, g.tilt), where: Math.min(1, Math.hypot(u, v) / R), arm: false };
    }
    case 'galaxies': {
      const gs = universeGalaxies(g, w, h, seed);
      const one = gs[Math.floor(rnd() ** 1.4 * gs.length)]!;
      if (rnd() < 0.08) return { x: rnd() * w, y: rnd() * h, where: 1, arm: false };
      const sub: Galaxy = { ...g, shape: one.spiral ? 'spiral' : 'elliptical', arms: one.arms, tilt: one.tilt, turn: (one.turn * 180) / Math.PI, size: 1 };
      const p = sampleGalaxy(sub, one.r * 2, one.r * 2, seed + 1, rnd);
      return { x: one.x - one.r + p.x, y: one.y - one.r + p.y, where: p.where, arm: p.arm };
    }
    default: {
      // A spiral (or barred spiral): a core, a bar for the barred kind, and arms along logarithmic spirals.
      const roll = rnd();
      if (roll < 0.22) {
        const r = Math.abs(gauss(rnd)) * 0.12;
        const a = rnd() * Math.PI * 2;
        return { ...place(Math.cos(a) * r * R, Math.sin(a) * r * R, turn, g.tilt), where: r * 2, arm: false };
      }
      const barred = g.shape === 'barred';
      const bar = barred ? 0.32 : 0.08;
      if (barred && roll < 0.34) {
        const t = (rnd() * 2 - 1) * bar;
        return { ...place(t * R + gauss(rnd) * 0.02 * R, gauss(rnd) * 0.035 * R, turn, g.tilt), where: Math.abs(t), arm: false };
      }
      if (roll > 0.9) {
        // A thin halo of stars between the arms.
        const r = Math.sqrt(rnd()) * 0.95;
        const a = rnd() * Math.PI * 2;
        return { ...place(Math.cos(a) * r * R, Math.sin(a) * r * R, turn, g.tilt), where: r, arm: false };
      }
      const arm = Math.floor(rnd() * g.arms);
      const t = bar + rnd() ** 0.8 * (1 - bar);
      const a = (arm * Math.PI * 2) / g.arms + g.twist * 3.2 * Math.log(1 + t * 4) + gauss(rnd) * (0.16 + t * 0.12);
      const r = t + gauss(rnd) * 0.03;
      const off = barred ? 0 : 0;
      return { ...place(Math.cos(a) * r * R + off, Math.sin(a) * r * R, turn, g.tilt), where: t, arm: true };
    }
  }
}

/** Star kinds drawn by how common they are. */
export function randomStar(rnd: () => number): StarKind {
  const total = STAR_KINDS.reduce((s, k) => s + k.weight, 0);
  let x = rnd() * total;
  for (const k of STAR_KINDS) {
    x -= k.weight;
    if (x <= 0) return k.id;
  }
  return 'red';
}

let counter = 0;
export const spaceId = (what: string) => `${what}-${Date.now().toString(36)}${(counter++ % 1296).toString(36).padStart(2, '0')}${Math.random().toString(36).slice(2, 5)}`;

/** Star systems scattered over a galaxy (as pins), where its stars are, apart from each other and from those there. */
export function scatterSystems(sky: Sky, w: number, h: number, count: number, seed: number, layerId: string, taken: MapPin[] = []): MapPin[] {
  const rnd = seeded(seed * 13 + 7);
  const g = sky.galaxy ?? { ...DEFAULT_GALAXY, shape: 'none' as const };
  const gap = Math.sqrt((w * h) / Math.max(1, count + taken.length)) * (g.shape === 'none' ? 0.55 : 0.32);
  const names = starNamer(rnd, taken.map((p) => p.name ?? ''));
  const out: MapPin[] = [];
  const near = (x: number, y: number) => [...taken, ...out].some((p) => Math.hypot(p.x - x, p.y - y) < gap);
  for (let tries = 0; out.length < count && tries < count * 60; tries += 1) {
    const p = sampleGalaxy(g, w, h, sky.seed, rnd);
    if (p.x < w * 0.03 || p.x > w * 0.97 || p.y < h * 0.03 || p.y > h * 0.97 || near(p.x, p.y)) continue;
    out.push({ id: spaceId('pin'), layerId, x: r1(p.x), y: r1(p.y), name: names(), size: 's', star: randomStar(rnd) });
  }
  return out;
}

/** Hyperlanes joining star systems: every system reached (a shortest tree), and some nearest neighbours besides. */
export function joinSystems(pins: MapPin[], have: MapLane[] = [], extra = 0.4, seed = 1): MapLane[] {
  const rnd = seeded(seed * 17 + 3);
  const stars = pins.filter((p) => p.star);
  const pair = (a: string, b: string) => [a, b].sort().join('|');
  const exists = new Set(have.map((l) => pair(l.from, l.to)));
  const out: MapLane[] = [];
  const add = (a: MapPin, b: MapPin) => {
    const k = pair(a.id, b.id);
    if (exists.has(k)) return;
    exists.add(k);
    out.push({ id: spaceId('lane'), from: a.id, to: b.id, kind: 'hyperlane' });
  };
  if (stars.length < 2) return out;
  // Prim's tree.
  const inTree = new Set([stars[0]!.id]);
  const best = new Map<string, { d: number; from: MapPin }>();
  for (const p of stars.slice(1)) best.set(p.id, { d: Math.hypot(p.x - stars[0]!.x, p.y - stars[0]!.y), from: stars[0]! });
  const lengths: number[] = [];
  while (inTree.size < stars.length) {
    let pick: MapPin | null = null;
    let d = Infinity;
    for (const p of stars) if (!inTree.has(p.id) && best.get(p.id)!.d < d) {
      d = best.get(p.id)!.d;
      pick = p;
    }
    if (!pick) break;
    inTree.add(pick.id);
    add(best.get(pick.id)!.from, pick);
    lengths.push(d);
    for (const p of stars) {
      if (inTree.has(p.id)) continue;
      const dd = Math.hypot(p.x - pick.x, p.y - pick.y);
      if (dd < best.get(p.id)!.d) best.set(p.id, { d: dd, from: pick });
    }
  }
  const mean = lengths.reduce((s, x) => s + x, 0) / Math.max(1, lengths.length);
  for (const p of stars) {
    if (rnd() > extra) continue;
    const others = stars.filter((q) => q.id !== p.id).map((q) => ({ q, d: Math.hypot(q.x - p.x, q.y - p.y) })).sort((a, b) => a.d - b.d);
    const second = others.find((o) => !exists.has(pair(p.id, o.q.id)));
    if (second && second.d < mean * 1.7) add(p, second.q);
  }
  return out;
}

/** The way from one pin to another along a map's lanes and routes (the shortest), as points; null when they aren't joined. */
export function laneRoute(map: Pick<WorldMap, 'pins' | 'lanes'>, fromPin: string, toPin: string, own: readonly RouteKind[] = []): { x: number; y: number }[] | null {
  const steps = wayAlongRoutes(map, fromPin, toPin, own);
  if (!steps) return null;
  const at = map.pins.find((p) => p.id === fromPin)!;
  if (!steps.length) return [{ x: at.x, y: at.y }];
  return steps.flatMap((st, i) => (i ? st.points.slice(1) : st.points));
}

// ---- Star systems -------------------------------------------------------------------------------------------------

export interface Placed {
  x: number;
  y: number;
  /** What it goes round, and its orbit's radius in pixels (none for the middle star); halfway across the long way for a stretched one. */
  cx: number;
  cy: number;
  r: number;
  /** Its orbit as drawn: the ellipse's middle, its half-widths and its turn in radians (a circle round cx, cy otherwise). */
  ox: number;
  oy: number;
  rx: number;
  ry: number;
  rot: number;
}

/**
 * Where a body is on its orbit round (cx, cy) at `angle` degrees: on a circle of radius `r`, or on an ellipse with
 * (cx, cy) at one end (`ecc`, its far end towards `turn`), and the orbit's ellipse.
 */
export function onOrbit(cx: number, cy: number, r: number, angleDeg: number, ecc = 0, turnDeg = 0): Placed {
  const a = (angleDeg * Math.PI) / 180;
  if (!(ecc > 0) || !(r > 0)) return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, cx, cy, r, ox: cx, oy: cy, rx: r, ry: r, rot: 0 };
  const w = (turnDeg * Math.PI) / 180;
  const dist = (r * (1 - ecc * ecc)) / (1 - ecc * Math.cos(a - w));
  return { x: cx + Math.cos(a) * dist, y: cy + Math.sin(a) * dist, cx, cy, r, ox: cx + Math.cos(w) * r * ecc, oy: cy + Math.sin(w) * r * ecc, rx: r, ry: r * Math.sqrt(1 - ecc * ecc), rot: w };
}

/** Where every body of a system is drawn: stars in the middle, worlds on their orbits, moons round their worlds. */
export function layoutSystem(system: StarSystem, w: number, h: number): { placed: Map<string, Placed>; pxPerAu: number | null } {
  const cx = w / 2;
  const cy = h / 2;
  const maxR = Math.min(w, h) * 0.46;
  const unit = Math.min(w, h) / 2700;
  const placed = new Map<string, Placed>();
  const byId = new Map(system.bodies.map((b) => [b.id, b]));
  const top = system.bodies.filter((b) => !b.around || !byId.has(b.around));
  const stars = top.filter((b) => b.kind === 'star');
  stars.forEach((s, i) => {
    const off = stars.length > 1 ? 70 * unit : 0;
    const a = (i / stars.length) * Math.PI * 2 + (s.angle * Math.PI) / 180;
    placed.set(s.id, { x: cx + Math.cos(a) * off, y: cy + Math.sin(a) * off, cx, cy, r: off, ox: cx, oy: cy, rx: off, ry: off, rot: 0 });
  });
  const worlds = top.filter((b) => b.kind !== 'star').sort((a, b) => a.au - b.au);
  const starR = (stars.length > 1 ? 150 : 95) * unit;
  const maxAu = Math.max(0.0001, ...worlds.map((b) => b.au));
  const pxPerAu = system.spacing === 'scale' ? (maxR - starR * 0.5) / maxAu : null;
  worlds.forEach((b, i) => {
    let r = pxPerAu ? Math.max(starR, b.au * pxPerAu) : starR + ((maxR - starR) * (i + 1)) / worlds.length;
    // A stretched orbit's far end stays on the picture.
    if (b.ecc) r = Math.min(r, maxR / (1 + b.ecc));
    placed.set(b.id, onOrbit(cx, cy, r, b.angle, b.ecc, b.turn));
  });
  // Moons and what goes round a world: neatly round it, whatever the spacing (to scale they'd be inside it).
  for (let pass = 0; pass < 3; pass += 1)
    for (const parent of system.bodies) {
      const at = placed.get(parent.id);
      if (!at) continue;
      const kids = system.bodies.filter((b) => b.around === parent.id && !placed.has(b.id)).sort((a, b) => a.au - b.au);
      kids.forEach((b, j) => {
        const r = (46 + j * 30) * unit;
        placed.set(b.id, onOrbit(at.x, at.y, r, b.angle, b.ecc, b.turn));
      });
    }
  return { placed, pxPerAu };
}

const PLANET_SIZE: Record<PlanetLook, PinSize> = { 'rocky-planet': 'm', earthlike: 'm', 'ocean-planet': 'm', 'desert-planet': 'm', 'lava-planet': 'm', 'ice-planet': 'm', 'gas-giant': 'l', 'ringed-planet': 'l' };
const bodyPinId = (id: string) => `body-${id}`.slice(0, 80);

/** How a pin looks when it's one of LiferOS's assets: a star by its kind, a body by its own, or the asset it was given. */
export function pinAssetOf(p: Pick<MapPin, 'asset' | 'star'>): { id: string; fill?: string } | null {
  if (p.star) {
    const k = starKindOf(p.star);
    return { id: k.asset, fill: k.fill };
  }
  return p.asset ? { id: p.asset } : null;
}

/** A system's bodies as pins on their map: placed by their orbits; each pin's card, leads-into, layer and colour kept. */
export function syncBodyPins(map: Pick<WorldMap, 'pins' | 'layers' | 'picture'>, system: StarSystem): MapPin[] {
  const { placed } = layoutSystem(system, map.picture.width, map.picture.height);
  const keep = map.pins.filter((p) => !p.body);
  const old = new Map(map.pins.filter((p) => p.body).map((p) => [p.body!, p]));
  const layerId = map.layers[0]?.id ?? 'layer-1';
  const made: MapPin[] = [];
  for (const b of system.bodies) {
    const at = placed.get(b.id);
    if (!at) continue;
    const before = old.get(b.id);
    const k = bodyKindOf(b.kind);
    made.push({
      id: before?.id ?? bodyPinId(b.id),
      layerId: before?.layerId ?? layerId,
      x: r1(at.x),
      y: r1(at.y),
      ...(before?.cardId ? { cardId: before.cardId } : {}),
      name: b.name,
      ...(before?.color ? { color: before.color } : {}),
      size: b.kind === 'planet' ? PLANET_SIZE[b.look ?? 'rocky-planet'] : (k.size as PinSize),
      ...(before?.mapId ? { mapId: before.mapId } : {}),
      ...(b.kind === 'star' ? { star: b.star ?? 'yellow' } : { asset: b.kind === 'planet' ? (b.look ?? 'rocky-planet') : k.asset }),
      body: b.id,
    });
  }
  return [...keep, ...made];
}

/** A star system generated from its star and a seed: worlds by how far out they are, moons, a belt, perhaps a gate. */
export function generateSystem(input: { star: StarKind; name?: string; planets?: number; seed: number }): StarSystem {
  const rnd = seeded(input.seed * 101 + 9);
  const k = starKindOf(input.star);
  const names = starNamer(rnd);
  const starName = input.name || names();
  let n = 0;
  const id = (w: string) => `${w}${(n += 1).toString(36)}`;
  const bodies: SystemBody[] = [{ id: id('s'), kind: 'star', name: starName, star: k.id, au: 0, angle: Math.round(rnd() * 360) }];
  const count = input.planets ?? 3 + Math.floor(rnd() * 6);
  const zone = k.zone;
  let au = zone * (0.3 + rnd() * 0.2);
  let beltDone = false;
  const pick = <T>(list: T[]) => list[Math.floor(rnd() * list.length)]!;
  for (let i = 0; i < count; i += 1) {
    const rel = au / zone;
    const look: PlanetLook = rel < 0.6 ? pick(['lava-planet', 'rocky-planet', 'desert-planet']) : rel < 1.7 ? pick(['earthlike', 'ocean-planet', 'desert-planet', 'rocky-planet']) : rel < 3.2 ? pick(['rocky-planet', 'desert-planet', 'ice-planet']) : pick(['gas-giant', 'ringed-planet', 'gas-giant', 'ice-planet']);
    if (!beltDone && rel > 2.4 && rnd() < 0.7) {
      bodies.push({ id: id('b'), kind: 'belt', name: `The ${names()} Belt`, au: Math.round(au * 1000) / 1000, angle: Math.round(rnd() * 360) });
      beltDone = true;
      au *= 1.4 + rnd() * 0.3;
    }
    const planet: SystemBody = { id: id('p'), kind: 'planet', name: `${starName} ${roman(i + 1)}`, look, au: Math.round(au * 1000) / 1000, angle: Math.round(rnd() * 360) };
    bodies.push(planet);
    const giant = look === 'gas-giant' || look === 'ringed-planet';
    const moons = giant ? 1 + Math.floor(rnd() * 4) : look === 'earthlike' || look === 'ocean-planet' ? Math.floor(rnd() * 2) : rnd() < 0.2 ? 1 : 0;
    for (let m = 0; m < moons; m += 1) bodies.push({ id: id('m'), kind: 'moon', name: names(), around: planet.id, au: Math.round((200 + m * 300 + rnd() * 200) * 1000) / 1000, angle: Math.round(rnd() * 360) });
    if ((look === 'earthlike' || look === 'ocean-planet') && rnd() < 0.5) bodies.push({ id: id('t'), kind: 'station', name: `${planet.name} Station`, around: planet.id, au: 40, angle: Math.round(rnd() * 360) });
    au *= 1.45 + rnd() * 0.5;
  }
  if (rnd() < 0.55) bodies.push({ id: id('g'), kind: 'gate', name: `${starName} Gate`, au: Math.round(au * 1000) / 1000, angle: Math.round(rnd() * 360) });
  // A comet comes in close and goes far out.
  if (rnd() < 0.35) bodies.push({ id: id('c'), kind: 'comet', name: `Comet ${names()}`, au: Math.round(au * 0.8 * 1000) / 1000, angle: Math.round(rnd() * 360), ecc: Math.round((0.6 + rnd() * 0.25) * 100) / 100, turn: Math.round(rnd() * 360) });
  return { spacing: 'neat', orbits: true, bodies };
}

/** What surrounds the land of a planet's own painted map, by how the planet looks. */
export function aroundForPlanet(look: string | undefined): string {
  switch (look) {
    case 'lava-planet':
      return 'lava';
    case 'ice-planet':
      return 'ice';
    case 'desert-planet':
      return 'sand';
    case 'gas-giant':
    case 'ringed-planet':
      return 'clouds';
    case 'rocky-planet':
    case 'moon':
    case 'asteroid-field':
      return 'void';
    default:
      return 'sea';
  }
}

/**
 * The land a planet of a look is generated with when it leads into a map of its own: an Earth-like world
 * gets continents, an ocean world islands, a desert world one dry landmass… A gas giant has no land to generate.
 */
export function landForPlanet(look: string | undefined): { kind?: 'continents' | 'island' | 'archipelago' | 'pangaea'; sea?: number; warmth?: number; wet?: number; rugged?: number; iceCaps?: boolean } | null {
  switch (look) {
    case 'gas-giant':
    case 'ringed-planet':
      return null;
    case 'ocean-planet':
      return { kind: 'archipelago', sea: 0.85, wet: 0.8 };
    case 'desert-planet':
      return { kind: 'pangaea', sea: 0.2, warmth: 0.9, wet: 0.1, iceCaps: false };
    case 'ice-planet':
      return { kind: 'continents', sea: 0.5, warmth: -1, iceCaps: true };
    case 'lava-planet':
      return { kind: 'continents', sea: 0.45, warmth: 1, wet: 0.05, rugged: 0.9, iceCaps: false };
    case 'rocky-planet':
    case 'moon':
      return { kind: 'pangaea', sea: 0.3, wet: 0.15, rugged: 0.8, iceCaps: false };
    default:
      return { kind: 'continents' };
  }
}

/** A new sky: a galaxy (spiral by default) or a star system, with a seed. */
export function newSky(kind: 'galaxy' | 'system', seed: number, galaxy: Partial<Galaxy> = {}, span: SkySpan = 'galaxy'): Sky {
  const s = SKY_SPANS.find((x) => x.id === span) ?? SKY_SPANS[2];
  return kind === 'galaxy'
    ? { kind, seed, background: '#05070f', stars: 0.55, galaxy: cleanGalaxy({ ...DEFAULT_GALAXY, ...(span === 'universe' ? { shape: 'galaxies' } : span === 'sector' || span === 'cluster' ? { shape: 'none' } : {}), ...galaxy }), nebulae: [], span: { across: s.across, unit: s.unit } }
    : { kind, seed, background: '#04060c', stars: 0.4, nebulae: [], system: generateSystem({ star: 'yellow', seed }) };
}
