import { decodePolyline, encodePolyline, metresBetween, type TrackPoint } from './track';

/**
 * Sharing runs, walks, hikes and rides with the other people in this LiferOS: opt-in
 * for each person, online only. Pure: privacy zones (the area round home, or any place, hidden from anything shared),
 * the coarse where-and-when marks the database compares for crossed paths (a 100 m square and a minute; nobody reads
 * anyone's route), and route lines with the zones taken out for the shared heatmap.
 *
 * A zone's hidden circle isn't centred on the place itself: its middle is moved a random bit (up to 40% of its radius)
 * when it's made, so the ends of the routes that stop at its edge don't point at the person's door. The place itself
 * stays in the person's own private settings.
 */

export interface PrivacyZone {
  id: string;
  name: string;
  /** The place (private: never shared). */
  lat: number;
  lng: number;
  radiusM: number;
  /** The hidden circle's middle: the place moved a random bit. */
  hideLat: number;
  hideLng: number;
}

/** The person's sharing, kept with their training settings (private): the zones, and since when they've shared. */
export interface ActivitySharing {
  zones: PrivacyZone[];
}

export const ZONE_RADII = [200, 400, 800, 1600] as const;
export const DEFAULT_ZONE_RADIUS = 400;
/** How far a hidden circle's middle may be from the place, as a share of its radius. */
export const ZONE_SHIFT = 0.4;

const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : undefined);

export function cleanSharing(v: unknown): ActivitySharing | undefined {
  const s = v as Partial<ActivitySharing> | null;
  if (!s || typeof s !== 'object') return undefined;
  const zones = (Array.isArray(s.zones) ? s.zones : [])
    .map((z): PrivacyZone | null => {
      const lat = num(z?.lat, -90, 90);
      const lng = num(z?.lng, -180, 180);
      const radiusM = num(z?.radiusM, 100, 5000);
      const hideLat = num(z?.hideLat, -90, 90);
      const hideLng = num(z?.hideLng, -180, 180);
      if (lat === undefined || lng === undefined || radiusM === undefined || hideLat === undefined || hideLng === undefined || typeof z?.id !== 'string') return null;
      // The hidden circle must still hold the place well inside it.
      if (metresBetween(lat, lng, hideLat, hideLng) > radiusM * ZONE_SHIFT + 1) return null;
      return { id: z.id.slice(0, 60), name: (typeof z.name === 'string' ? z.name.trim().slice(0, 40) : '') || 'A place', lat, lng, radiusM: Math.round(radiusM), hideLat, hideLng };
    })
    .filter((z): z is PrivacyZone => z !== null)
    .slice(0, 10);
  return { zones };
}

/** A zone round a place, its hidden circle's middle moved by `random` (two numbers 0…1, fixed by the caller). */
export function makeZone(id: string, name: string, lat: number, lng: number, radiusM: number, random: () => number = Math.random): PrivacyZone {
  const angle = random() * 2 * Math.PI;
  const shift = Math.sqrt(random()) * radiusM * ZONE_SHIFT;
  const hideLat = lat + (shift * Math.cos(angle)) / 111_195;
  const hideLng = lng + (shift * Math.sin(angle)) / (111_195 * Math.cos((lat * Math.PI) / 180));
  return { id, name, lat, lng, radiusM, hideLat, hideLng };
}

/** Whether a place is hidden (inside any zone's hidden circle). */
export const hidden = (lat: number, lng: number, zones: readonly PrivacyZone[]) => zones.some((z) => metresBetween(lat, lng, z.hideLat, z.hideLng) <= z.radiusM);

/**
 * Where most activities start or end (home, usually): the place with the most starts and ends within 150 m of each
 * other, three at least. Null when there's no such place.
 */
export function homeGuess(ends: readonly [number, number][]): { lat: number; lng: number; count: number } | null {
  let best: { lat: number; lng: number; count: number } | null = null;
  for (const [la, lo] of ends) {
    const near = ends.filter(([a, b]) => metresBetween(la, lo, a, b) <= 150);
    if (near.length >= 3 && (!best || near.length > best.count)) {
      best = { lat: near.reduce((s, p) => s + p[0], 0) / near.length, lng: near.reduce((s, p) => s + p[1], 0) / near.length, count: near.length };
    }
  }
  return best;
}

// ---- Crossed paths: coarse marks -------------------------------------------------------------------------------------------

/** A mark is a 100 m square and a minute. */
export const CELL_M = 100;

/** The square a place is in: its band of latitude (a degree, so squares keep their width) and the square's x and y. */
export function cellOf(lat: number, lng: number): { band: number; ix: number; iy: number } {
  const band = Math.floor(lat);
  const k = Math.cos(((band + 0.5) * Math.PI) / 180);
  return { band, ix: Math.floor((lng * 111_195 * k) / CELL_M), iy: Math.floor((lat * 111_195) / CELL_M) };
}

/** The middle of a square, as a place. */
export function cellMiddle(band: number, ix: number, iy: number): [number, number] {
  const k = Math.cos(((band + 0.5) * Math.PI) / 180);
  return [((iy + 0.5) * CELL_M) / 111_195, ((ix + 0.5) * CELL_M) / (111_195 * k)];
}

/** One mark: minutes since 1970, the band, the square's x and y (as the database keeps it). */
export type Mark = [number, number, number, number];

/** The marks of an activity's points (seconds from `start`), leaving out everything inside a privacy zone. */
export function marksOf(points: readonly TrackPoint[], start: string, zones: readonly PrivacyZone[]): Mark[] {
  const t0 = Date.parse(start) / 1000;
  const seen = new Set<string>();
  const out: Mark[] = [];
  for (const p of points) {
    if (p.lat === undefined || p.lng === undefined || hidden(p.lat, p.lng, zones)) continue;
    const minute = Math.floor((t0 + p.t) / 60);
    const { band, ix, iy } = cellOf(p.lat, p.lng);
    const key = `${minute}|${band}|${ix}|${iy}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push([minute, band, ix, iy]);
  }
  return out;
}

/** Whether two marks meet: a minute apart at most, in the same or a neighbouring square (the database's own rule). */
export const marksMeet = (a: Mark, b: Mark) => Math.abs(a[0] - b[0]) <= 1 && a[1] === b[1] && Math.abs(a[2] - b[2]) <= 1 && Math.abs(a[3] - b[3]) <= 1;

// ---- The shared heatmap ------------------------------------------------------------------------------------------------------

/** A stretch outside the zones shorter than this isn't shared (a sliver at a zone's edge says little but where it is). */
export const SHARED_MIN_M = 150;

/** How finely a shared line is checked against the zones (a straight stretch may cross one between its points). */
const SHARED_STEP_M = 20;

/**
 * A heatmap line (a polyline) with the privacy zones taken out: the stretches outside them, each its own polyline, cut
 * where they meet a zone's edge (found to within a metre). Every stretch is checked every 20 m, so a long straight one
 * that passes through a zone between its points is cut there too.
 */
export function sharedLines(line: string, zones: readonly PrivacyZone[]): string[] {
  const points = decodePolyline(line);
  if (points.length < 2) return [];
  const isHidden = (p: [number, number]) => hidden(p[0], p[1], zones);
  const lerp = (a: [number, number], b: [number, number], k: number): [number, number] => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  /** Where a stretch from a to b crosses a zone's edge (a and b on either side). */
  const edge = (a: [number, number], b: [number, number]): [number, number] => {
    let lo = 0;
    let hi = 1;
    const aHidden = isHidden(a);
    for (let k = 0; k < 24; k++) {
      const mid = (lo + hi) / 2;
      if (isHidden(lerp(a, b, mid)) === aHidden) lo = mid;
      else hi = mid;
    }
    // On the side that's shown, 2 m clear of the edge (a polyline's 5 decimals round by up to a metre).
    const clear = 2 / Math.max(1, metresBetween(a[0], a[1], b[0], b[1]));
    return lerp(a, b, aHidden ? Math.min(1, hi + clear) : Math.max(0, lo - clear));
  };
  const stretches: [number, number][][] = [];
  let current: [number, number][] = [];
  let prev = points[0];
  let prevHidden = isHidden(prev);
  if (!prevHidden) current.push(prev);
  for (let i = 1; i < points.length; i++) {
    const next = points[i];
    const steps = Math.max(1, Math.ceil(metresBetween(prev[0], prev[1], next[0], next[1]) / SHARED_STEP_M));
    let from = prev;
    for (let s = 1; s <= steps; s++) {
      const q = s === steps ? next : lerp(prev, next, s / steps);
      const qHidden = isHidden(q);
      if (qHidden !== prevHidden) {
        const cut = edge(from, q);
        if (qHidden) {
          current.push(cut);
          if (current.length) stretches.push(current);
          current = [];
        } else current = [cut];
      }
      // Only the given points (and the cuts) are kept: the steps between are for checking.
      if (!qHidden && s === steps) current.push(q);
      from = q;
      prevHidden = qHidden;
    }
    prev = next;
  }
  if (current.length) stretches.push(current);
  return stretches
    .map((s) => {
      let m = 0;
      for (let i = 1; i < s.length; i++) m += metresBetween(s[i - 1][0], s[i - 1][1], s[i][0], s[i][1]);
      return { s, m };
    })
    .filter(({ s, m }) => s.length >= 2 && m >= SHARED_MIN_M)
    .map(({ s }) => encodePolyline(s));
}
