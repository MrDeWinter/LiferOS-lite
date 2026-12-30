/**
 * An activity's track: the second-by-second record of a run, walk, hike or ride, as the phone
 * recorded it or a file brought it in: times, positions, altitude, heart rate, cadence, power. And everything worked
 * out from it, by published formulas. Pure: the computer, the website and the window answering the phone all work an
 * activity out the same way, so its numbers are the same wherever they're read.
 *
 * Kept compact: each stream is whole numbers (time in tenths of a second, positions in millionths of a degree,
 * altitude in decimetres), each written as its change from the one before in the characters map apps use for routes
 * (Google's encoded polyline, one number at a time), so an hour is about 35 KB. A reading that's missing (a heart-rate
 * strap out of reach for a moment) is -1 in the streams that are never negative.
 *
 * The formulas:
 * - Distance: GPS jumps out and back are dropped, positions are lightly smoothed, and nothing counts across a pause.
 * - Moving: speed over about five seconds at least MOVING_SPEED for the sport (standing at a crossing isn't moving).
 * - Elevation: altitude smoothed, then counted only once it has risen or fallen by more than its noise (a barometer
 *   less than GPS), so a flat road's wobbles add nothing.
 * - The cost of slopes: Minetti et al. (2002), the energy of running per kg and metre at a gradient. It gives the
 *   grade-adjusted pace (the pace on the flat that costs the same) and, for runs, the power estimate (Stryd-like:
 *   1 J per kg and metre on the flat, Minetti's ratio on slopes). Rides: the usual physics of rolling, climbing and air.
 * - Calories (active, over resting): with heart rate, Keytel et al. (2005) less resting (Mifflin-St Jeor); without,
 *   ACSM's walking and running equations; on a ride, the work done (1 kJ of work is about 1 kcal burned).
 * - The effort score: Banister's TRIMP with the heart-rate reserve; without heart rate, Foster's session RPE (how hard it
 *   felt, 1 to 10, times the minutes), scaled to about the same numbers.
 * - Heart-rate zones: five, by the heart-rate reserve (Karvonen): under 60%, 60–70%, 70–80%, 80–90%, 90% and over.
 */

/**
 * What was done. Runs, walks, hikes and rides go somewhere (GPS, a route, distance, splits and pace); the rest are on
 * the clock alone: strength (the sets are the workout's own, the clock and
 * the heart are this), intervals (HIIT, circuits, bodyweight classes), yoga (and Pilates, stretching), swimming,
 * sport (ball games, rackets, martial arts, climbing, dancing), a cardio machine (rower, cross-trainer, stairs) and
 * anything else. Moving time on the clock is the timer with pauses taken out.
 */
export type Sport = 'run' | 'walk' | 'hike' | 'ride' | 'strength' | 'intervals' | 'yoga' | 'swim' | 'sport' | 'cardio' | 'other';
export const DISTANCE_SPORTS = ['run', 'walk', 'hike', 'ride'] as const satisfies readonly Sport[];
export type DistanceSport = (typeof DISTANCE_SPORTS)[number];
export const TIMED_SPORTS = ['strength', 'intervals', 'yoga', 'swim', 'sport', 'cardio', 'other'] as const satisfies readonly Sport[];
export const SPORTS: readonly Sport[] = [...DISTANCE_SPORTS, ...TIMED_SPORTS];
export const isSport = (v: unknown): v is Sport => typeof v === 'string' && (SPORTS as readonly string[]).includes(v);
/** A run, walk, hike or ride: it goes somewhere (distance, a route, pace). */
export const isDistanceSport = (s: Sport): s is DistanceSport => (DISTANCE_SPORTS as readonly string[]).includes(s);

/** Where a stream came from (said on the activity's page). */
export interface TrackSources {
  hr?: 'strap' | 'watch' | 'file';
  cad?: 'phone' | 'footpod' | 'bike' | 'file';
  pw?: 'footpod' | 'meter' | 'file';
  alt?: 'barometer' | 'gps' | 'file' | 'ground';
  /** Indoors: distance from a footpod or a bike's speed sensor. */
  d?: 'footpod' | 'bike' | 'file';
}

/** The track as it's kept (one row each online, `temple_tracks`, and in this browser). */
export interface Track {
  v: 1;
  /** The workout it belongs to. */
  id: string;
  /** When it started (ISO): the zero of `t`. */
  start: string;
  /** How many points (every stream has this many). */
  n: number;
  /** Tenths of a second from the start. */
  t: string;
  /** Millionths of a degree (outdoors only). */
  lat?: string;
  lng?: string;
  /** Decimetres above sea level. */
  alt?: string;
  /** Beats a minute, -1 where there was no reading. */
  hr?: string;
  /** Steps a minute (pedal turns on a ride), -1 where none. */
  cad?: string;
  /** Watts measured, -1 where none. */
  pw?: string;
  /** Indoors: decimetres from the start, from a footpod or bike sensor. */
  d?: string;
  /** Paused (by hand or by itself), seconds from the start. */
  pauses?: [number, number][];
  /** Laps pressed, seconds from the start. */
  laps?: number[];
  from?: TrackSources;
}

export interface TrackPoint {
  /** Seconds from the start. */
  t: number;
  lat?: number;
  lng?: number;
  /** Metres above sea level. */
  alt?: number;
  hr?: number;
  cad?: number;
  pw?: number;
  /** Indoors: metres from the start, from a sensor. */
  d?: number;
}

// ---- The encoding ---------------------------------------------------------------------------------------------------------

/** One signed whole number in polyline characters (exact arithmetic, so any size works the same on the phone). */
function encodeSigned(change: number): string {
  let out = '';
  let z = change < 0 ? -2 * change - 1 : 2 * change;
  while (z >= 32) {
    out += String.fromCharCode(32 + (z % 32) + 63);
    z = Math.floor(z / 32);
  }
  return out + String.fromCharCode(z + 63);
}

/** Whole numbers as polyline characters, each as its change from the one before. */
export function encodeInts(values: readonly number[]): string {
  let out = '';
  let before = 0;
  for (const value of values) {
    const v = Math.round(value);
    out += encodeSigned(v - before);
    before = v;
  }
  return out;
}

/** The numbers back (null when the text isn't such a stream). */
export function decodeInts(text: string): number[] | null {
  const out: number[] = [];
  let i = 0;
  let before = 0;
  while (i < text.length) {
    let z = 0;
    let scale = 1;
    let b: number;
    do {
      if (i >= text.length) return null;
      b = text.charCodeAt(i++) - 63;
      if (b < 0 || b > 63) return null;
      z += (b % 32) * scale;
      scale *= 32;
    } while (b >= 32 && scale < 2 ** 50);
    before += z % 2 ? -(z + 1) / 2 : z / 2;
    out.push(before);
  }
  return out;
}

/** A route as map apps write it (Google's encoded polyline, 5 decimals): the activity's small picture. */
export function encodePolyline(points: readonly [number, number][]): string {
  // Interleaved: each point's latitude change, then its longitude change.
  let out = '';
  let lat = 0;
  let lng = 0;
  for (const [a, b] of points) {
    const la = Math.round(a * 1e5);
    const lo = Math.round(b * 1e5);
    out += encodeSigned(la - lat) + encodeSigned(lo - lng);
    lat = la;
    lng = lo;
  }
  return out;
}

export function decodePolyline(text: string): [number, number][] {
  const values = decodeIntsRaw(text);
  const out: [number, number][] = [];
  let lat = 0;
  let lng = 0;
  for (let k = 0; k + 1 < values.length; k += 2) {
    lat += values[k];
    lng += values[k + 1];
    out.push([lat / 1e5, lng / 1e5]);
  }
  return out;
}

/** The changes themselves (not summed): what an interleaved polyline holds. */
function decodeIntsRaw(text: string): number[] {
  const out: number[] = [];
  let i = 0;
  while (i < text.length) {
    let z = 0;
    let scale = 1;
    let b: number;
    do {
      if (i >= text.length) return out;
      b = text.charCodeAt(i++) - 63;
      z += (b % 32) * scale;
      scale *= 32;
    } while (b >= 32 && scale < 2 ** 50);
    out.push(z % 2 ? -(z + 1) / 2 : z / 2);
  }
  return out;
}

const MISSING = -1;
const STREAM = /^[?-~]*$/;

/** A track made from points (a file brought in, the tests); the phone writes the same itself (Track.kt). */
export function encodeTrack(meta: { id: string; start: string; pauses?: [number, number][]; laps?: number[]; from?: TrackSources }, points: readonly TrackPoint[]): Track {
  const has = (key: keyof TrackPoint) => points.some((p) => p[key] !== undefined);
  const outdoors = points.length > 0 && points.every((p) => p.lat !== undefined && p.lng !== undefined);
  const sensor = (key: 'hr' | 'cad' | 'pw') => encodeInts(points.map((p) => (p[key] === undefined ? MISSING : Math.round(p[key]!))));
  return {
    v: 1,
    id: meta.id,
    start: meta.start,
    n: points.length,
    t: encodeInts(points.map((p) => p.t * 10)),
    ...(outdoors ? { lat: encodeInts(points.map((p) => p.lat! * 1e6)), lng: encodeInts(points.map((p) => p.lng! * 1e6)) } : {}),
    ...(has('alt') ? { alt: encodeInts(fillGaps(points.map((p) => p.alt)).map((a) => a * 10)) } : {}),
    ...(has('hr') ? { hr: sensor('hr') } : {}),
    ...(has('cad') ? { cad: sensor('cad') } : {}),
    ...(has('pw') ? { pw: sensor('pw') } : {}),
    ...(!outdoors && has('d') ? { d: encodeInts(fillGaps(points.map((p) => p.d)).map((d) => d * 10)) } : {}),
    ...(meta.pauses?.length ? { pauses: meta.pauses } : {}),
    ...(meta.laps?.length ? { laps: meta.laps } : {}),
    ...(meta.from ? { from: meta.from } : {}),
  };
}

/** Missing values filled from their neighbours (altitude and sensor distance have no gaps in a track). */
function fillGaps(values: (number | undefined)[]): number[] {
  const first = values.find((v) => v !== undefined) ?? 0;
  let last = first;
  return values.map((v) => (v === undefined ? last : (last = v)));
}

/** The points back, or null when the track doesn't hold together (a stream of the wrong length, say). */
export function decodeTrack(track: Track): TrackPoint[] | null {
  const read = (text: string | undefined) => (text === undefined ? undefined : decodeInts(text));
  const t = read(track.t);
  if (!t || t.length !== track.n) return null;
  const lat = read(track.lat);
  const lng = read(track.lng);
  const alt = read(track.alt);
  const hr = read(track.hr);
  const cad = read(track.cad);
  const pw = read(track.pw);
  const d = read(track.d);
  for (const s of [lat, lng, alt, hr, cad, pw, d]) if (s === null || (s && s.length !== track.n)) return null;
  const out: TrackPoint[] = [];
  for (let i = 0; i < track.n; i++) {
    const p: TrackPoint = { t: t[i] / 10 };
    if (lat && lng) {
      p.lat = lat[i] / 1e6;
      p.lng = lng[i] / 1e6;
    }
    if (alt) p.alt = alt[i] / 10;
    if (hr && hr[i] > 0) p.hr = hr[i];
    if (cad && cad[i] >= 0) p.cad = cad[i];
    if (pw && pw[i] >= 0) p.pw = pw[i];
    if (d) p.d = d[i] / 10;
    out.push(p);
  }
  return out;
}

const iso = (v: unknown) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : undefined);
const SOURCE_VALUES: Record<keyof TrackSources, string[]> = {
  hr: ['strap', 'watch', 'file'],
  cad: ['phone', 'footpod', 'bike', 'file'],
  pw: ['footpod', 'meter', 'file'],
  alt: ['barometer', 'gps', 'file', 'ground'],
  d: ['footpod', 'bike', 'file'],
};
/** At most a day and a half of points, about one a second. */
export const TRACK_MAX_POINTS = 130_000;

/** A track as stored or sent, checked (never trusted): null when it isn't one or doesn't hold together. */
export function cleanTrack(value: unknown): Track | null {
  const r = value as Partial<Track> | null;
  if (!r || typeof r !== 'object' || r.v !== 1 || typeof r.id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(r.id)) return null;
  const start = iso(r.start);
  const n = typeof r.n === 'number' && Number.isInteger(r.n) && r.n >= 2 && r.n <= TRACK_MAX_POINTS ? r.n : 0;
  if (!start || !n || typeof r.t !== 'string') return null;
  const stream = (v: unknown) => (typeof v === 'string' && v.length <= 2_000_000 && STREAM.test(v) ? v : undefined);
  const pairs = (v: unknown, max: number) =>
    Array.isArray(v) ? v.filter((p): p is [number, number] => Array.isArray(p) && p.length === 2 && p.every((x) => typeof x === 'number' && Number.isFinite(x) && x >= 0) && p[1] >= p[0]).slice(0, max).map(([a, b]) => [Math.round(a * 10) / 10, Math.round(b * 10) / 10] as [number, number]) : [];
  const from: TrackSources = {};
  if (r.from && typeof r.from === 'object') for (const key of Object.keys(SOURCE_VALUES) as (keyof TrackSources)[]) if (SOURCE_VALUES[key].includes((r.from as Record<string, string>)[key])) (from as Record<string, string>)[key] = (r.from as Record<string, string>)[key];
  const track: Track = {
    v: 1,
    id: r.id,
    start,
    n,
    t: stream(r.t) ?? '',
    ...(stream(r.lat) && stream(r.lng) ? { lat: r.lat, lng: r.lng } : {}),
    ...(stream(r.alt) ? { alt: r.alt } : {}),
    ...(stream(r.hr) ? { hr: r.hr } : {}),
    ...(stream(r.cad) ? { cad: r.cad } : {}),
    ...(stream(r.pw) ? { pw: r.pw } : {}),
    ...(stream(r.d) ? { d: r.d } : {}),
    ...(pairs(r.pauses, 500).length ? { pauses: pairs(r.pauses, 500) } : {}),
    ...(Array.isArray(r.laps) ? { laps: r.laps.filter((x): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0).slice(0, 300).map((x) => Math.round(x * 10) / 10) } : {}),
    ...(Object.keys(from).length ? { from } : {}),
  };
  if (track.laps && !track.laps.length) delete track.laps;
  const points = decodeTrack(track);
  if (!points) return null;
  // Time only goes forward, and positions are on the Earth.
  for (let i = 1; i < points.length; i++) if (points[i].t < points[i - 1].t) return null;
  if (points.some((p) => p.lat !== undefined && (Math.abs(p.lat) > 90 || Math.abs(p.lng!) > 180))) return null;
  return track;
}

// ---- Working it out ---------------------------------------------------------------------------------------------------

const ON_THE_CLOCK = { strength: 0, intervals: 0, yoga: 0, swim: 0, sport: 0, cardio: 0, other: 0 } as const;
/** Moving: at least this speed over about five seconds (m/s); on the clock, every second the timer runs. */
export const MOVING_SPEED: Record<Sport, number> = { run: 0.9, walk: 0.4, hike: 0.3, ride: 1.2, ...ON_THE_CLOCK };
/** Faster than this between two fixes is GPS jumping, not the person (m/s). */
const JUMP_SPEED: Record<Sport, number> = { run: 12, walk: 7, hike: 7, ride: 35, strength: 12, intervals: 12, yoga: 12, swim: 4, sport: 12, cardio: 12, other: 35 };
/** Altitude's noise: a change smaller than this isn't counted as climbing (m). */
const CLIMB_NOISE = { barometer: 1.5, gps: 5, file: 3, ground: 2 } as const;

export const R_EARTH = 6_371_008.8;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Metres between two points (haversine). */
export function metresBetween(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const dLat = rad(bLat - aLat);
  const dLng = rad(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Minetti et al. (2002): the energy of running at gradient `g` (a fraction, −0.45…0.45), J per kg and metre. */
export function slopeCost(g: number): number {
  const i = Math.max(-0.45, Math.min(0.45, g));
  return 155.4 * i ** 5 - 30.4 * i ** 4 - 43.3 * i ** 3 + 46.3 * i ** 2 + 19.5 * i + 3.6;
}
const FLAT_COST = slopeCost(0);

/** Seconds of pause between two times (the stretch from `t0` to `t1`). */
const pausedWithin = (pauses: readonly [number, number][], t0: number, t1: number) => pauses.reduce((s, [a, b]) => s + Math.max(0, Math.min(b, t1) - Math.max(a, t0)), 0);

/** What a track comes to, point by point: the base everything else is worked out from. */
export interface Worked {
  points: TrackPoint[];
  /** Metres from the start at each point. */
  dist: number[];
  /** The timer at each point: seconds from the start with pauses taken out. */
  timer: number[];
  /** Was the person moving over the stretch that ends at each point. */
  moving: boolean[];
  /** Metres a second around each point (about five seconds). */
  speed: number[];
  /** Smoothed altitude (m), when there is altitude. */
  alt: number[] | null;
  /** The gradient around each point (a fraction). */
  grade: number[];
  outdoors: boolean;
}

/** The base of everything: distance, the timer, moving, speed, smoothed altitude and gradient at each point. */
export function work(track: Track, sport: Sport): Worked | null {
  const points = decodeTrack(track);
  if (!points || points.length < 2) return null;
  const pauses = track.pauses ?? [];
  const outdoors = points[0].lat !== undefined;
  const n = points.length;
  const dist = new Array<number>(n).fill(0);
  if (outdoors) {
    // GPS jumping out and back (one fix far off) is left out; a lasting jump (found again after a tunnel) is kept.
    const good = new Array<boolean>(n).fill(true);
    const fast = (a: TrackPoint, b: TrackPoint) => metresBetween(a.lat!, a.lng!, b.lat!, b.lng!) / Math.max(0.5, b.t - a.t) > JUMP_SPEED[sport];
    let last = 0;
    for (let i = 1; i < n; i++) {
      if (fast(points[last], points[i]) && i + 1 < n && fast(points[i], points[i + 1]) && !fast(points[last], points[i + 1])) good[i] = false;
      else last = i;
    }
    // Smoothed over five fixes (1 2 3 2 1, good neighbours only, never across a pause): GPS's wobble from fix to fix
    // doesn't add distance.
    const lat = points.map((p) => p.lat!);
    const lng = points.map((p) => p.lng!);
    const sLat = [...lat];
    const sLng = [...lng];
    const WEIGHTS = [1, 2, 3, 2, 1];
    for (let i = 0; i < n; i++) {
      if (!good[i]) continue;
      let w = 0;
      let a = 0;
      let b = 0;
      for (let k = -2; k <= 2; k++) {
        const j = i + k;
        if (j < 0 || j >= n || !good[j] || pausedWithin(pauses, points[Math.min(i, j)].t, points[Math.max(i, j)].t) > 0) continue;
        w += WEIGHTS[k + 2];
        a += WEIGHTS[k + 2] * lat[j];
        b += WEIGHTS[k + 2] * lng[j];
      }
      sLat[i] = a / w;
      sLng[i] = b / w;
    }
    // A step counts once it's at least STEP_M from where the last one ended (jitter while slow adds nothing), and
    // nothing counts across a pause (stopped, walked home, carried on elsewhere). Points between steps are given the
    // distance so far plus how far they are from the step's start, never going backwards.
    const STEP_M = 5;
    let anchor = 0;
    for (let i = 1; i < n; i++) {
      dist[i] = dist[i - 1];
      if (!good[i]) continue;
      if (pausedWithin(pauses, points[anchor].t, points[i].t) > 0) {
        anchor = i;
        continue;
      }
      const away = metresBetween(sLat[anchor], sLng[anchor], sLat[i], sLng[i]);
      dist[i] = Math.max(dist[i], dist[anchor] + away);
      if (away >= STEP_M) anchor = i;
    }
  } else {
    // Indoors, from a sensor; one going back (a new connection starting from nought) adds nothing.
    let added = 0;
    for (let i = 0; i < n; i++) {
      const d = points[i].d ?? 0;
      const before = i ? (points[i - 1].d ?? 0) : 0;
      if (i && d > before && pausedWithin(pauses, points[i - 1].t, points[i].t) === 0) added += d - before;
      dist[i] = added;
    }
  }
  // The timer: pauses taken out.
  const timer = new Array<number>(n).fill(0);
  for (let i = 1; i < n; i++) {
    const dt = points[i].t - points[i - 1].t;
    timer[i] = timer[i - 1] + Math.max(0, dt - pausedWithin(pauses, points[i - 1].t, points[i].t));
  }
  // Speed over about five seconds around each point (two points each side, at least 4 s).
  const speed = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    let a = Math.max(0, i - 2);
    let b = Math.min(n - 1, i + 2);
    while (a > 0 && points[b].t - points[a].t < 4) a -= 1;
    while (b < n - 1 && points[b].t - points[a].t < 4) b += 1;
    const dt = timer[b] - timer[a];
    speed[i] = dt > 0 ? (dist[b] - dist[a]) / dt : 0;
  }
  const moving = points.map((p, i) => {
    if (i === 0 || timer[i] - timer[i - 1] <= 0) return false;
    // A long stretch without fixes (a tunnel): moving if it went far enough in the time.
    if (p.t - points[i - 1].t > 20) return (dist[i] - dist[i - 1]) / (timer[i] - timer[i - 1]) >= MOVING_SPEED[sport];
    return speed[i] >= MOVING_SPEED[sport];
  });
  // Altitude smoothed over about ten seconds (a barometer is steady; GPS's is not, so twenty).
  const hasAlt = points.some((p) => p.alt !== undefined);
  const alt = hasAlt ? smoothOverTime(points, points.map((p) => p.alt ?? 0), track.from?.alt === 'barometer' ? 5 : 10) : null;
  // The gradient over about 20 m either side.
  const grade = new Array<number>(n).fill(0);
  if (alt && outdoors) {
    let a = 0;
    let b = 0;
    for (let i = 0; i < n; i++) {
      while (a < i && dist[i] - dist[a] > 20) a += 1;
      while (b < n - 1 && dist[b] - dist[i] < 20) b += 1;
      const run = dist[b] - dist[a];
      grade[i] = run >= 10 ? Math.max(-0.45, Math.min(0.45, (alt[b] - alt[a]) / run)) : i ? grade[i - 1] : 0;
    }
  }
  return { points, dist, timer, moving, speed, alt, grade, outdoors };
}

/** A centred average over ±`seconds`. */
function smoothOverTime(points: readonly TrackPoint[], values: readonly number[], seconds: number): number[] {
  const out = new Array<number>(values.length).fill(0);
  let a = 0;
  let b = 0;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    while (b < values.length && points[b].t - points[i].t <= seconds) sum += values[b++];
    while (points[i].t - points[a].t > seconds) sum -= values[a++];
    out[i] = sum / (b - a);
  }
  return out;
}

/** Climbing and descending: changes bigger than the altitude's noise, from the smoothed altitude. */
export function climbOf(alt: readonly number[], noise: number): { ascent: number; descent: number } {
  if (!alt.length) return { ascent: 0, descent: 0 };
  let ref = alt[0];
  let ascent = 0;
  let descent = 0;
  for (const a of alt) {
    if (a - ref >= noise) {
      ascent += a - ref;
      ref = a;
    } else if (ref - a >= noise) {
      descent += ref - a;
      ref = a;
    }
  }
  return { ascent, descent };
}

// ---- The person, for heart rate, calories and power -------------------------------------------------------------------

export interface Athlete {
  weightKg?: number;
  heightCm?: number;
  /** Years. */
  age?: number;
  sex?: 'female' | 'male' | 'other';
  /** Beats a minute. */
  maxHr?: number | null;
  restHr?: number;
  /** Resting calories a day (Mifflin-St Jeor), to take resting out of what heart rate says. */
  restingKcal?: number | null;
}

/** The heart-rate reserve used at a heart rate (0…1). */
const reserveAt = (hr: number, a: Athlete) => (a.maxHr && a.restHr !== undefined && a.maxHr > a.restHr + 20 ? Math.max(0, Math.min(1, (hr - a.restHr) / (a.maxHr - a.restHr))) : null);

/** The zones' lower edges as shares of the heart-rate reserve (zone 1 is everything under 60%). */
export const HR_ZONES = [0, 0.6, 0.7, 0.8, 0.9];
export const HR_ZONE_WORDS = ['Easy', 'Steady', 'Moderate', 'Hard', 'Maximum'];

/** The zones' heart rates for this person (each zone's lowest bpm), or null without a maximum and a rest. */
export function zoneEdges(a: Athlete): number[] | null {
  if (!a.maxHr || a.restHr === undefined || a.maxHr <= a.restHr + 20) return null;
  return HR_ZONES.map((share) => Math.round(a.restHr! + share * (a.maxHr! - a.restHr!)));
}

// ---- The summary -----------------------------------------------------------------------------------------------------------

export interface Split {
  /** 1, 2, 3… (the last may be part of one). */
  n: number;
  /** Its distance (m): a whole km or mile, or less for the last. */
  m: number;
  /** Seconds on the timer, and moving. */
  s: number;
  moving: number;
  /** Grade-adjusted seconds (as if on the flat). */
  gap?: number;
  up?: number;
  down?: number;
  hr?: number;
  cad?: number;
  pw?: number;
}

export interface Lap {
  n: number;
  m: number;
  s: number;
  moving: number;
  hr?: number;
  cad?: number;
}

/** The distances bests are kept for (metres), and their words. */
export const BEST_DISTANCES: { key: string; m: number; label: string; xp: boolean }[] = [
  { key: '400m', m: 400, label: '400 m', xp: false },
  { key: '1k', m: 1000, label: '1 km', xp: true },
  { key: '1mi', m: 1609.344, label: '1 mile', xp: false },
  { key: '5k', m: 5000, label: '5 km', xp: true },
  { key: '10k', m: 10000, label: '10 km', xp: true },
  { key: '15k', m: 15000, label: '15 km', xp: false },
  { key: 'half', m: 21097.5, label: 'Half marathon', xp: true },
  { key: '30k', m: 30000, label: '30 km', xp: false },
  { key: 'marathon', m: 42195, label: 'Marathon', xp: true },
];

/** What an activity comes to (kept with its workout: `ActivitySummary` in activity.ts adds what the person said). */
export interface TrackSummary {
  distanceM: number;
  movingS: number;
  elapsedS: number;
  /** On the timer (pauses taken out). */
  timerS: number;
  ascentM?: number;
  descentM?: number;
  minAltM?: number;
  maxAltM?: number;
  /** Grade-adjusted seconds for the whole (the time it would have taken on the flat). */
  gapS?: number;
  avgHr?: number;
  maxHr?: number;
  avgCad?: number;
  maxCad?: number;
  avgPw?: number;
  maxPw?: number;
  /** The power is an estimate (from speed, hills and weight), not measured. */
  pwEstimated?: boolean;
  kcal?: number;
  kcalFrom?: 'heart' | 'pace' | 'power' | 'kind';
  effort?: number;
  effortFrom?: 'heart' | 'felt';
  /** Minutes at 60% of the heart-rate reserve and over (the effort bonus's vigorous minutes). */
  vigorousMin?: number;
  /** Seconds in each heart-rate zone. */
  zones?: number[];
  splits: Split[];
  splitUnit: 'km' | 'mi';
  laps?: Lap[];
  /** The best time over each distance it covered (seconds on the timer). */
  bests?: Record<string, number>;
  /** Its small picture: the route simplified, as a polyline (5 decimals). */
  preview?: string;
  /** South, west, north, east. */
  bounds?: [number, number, number, number];
}

const round = (v: number, digits = 0) => Math.round(v * 10 ** digits) / 10 ** digits;

/** Time-weighted average of a sensor's readings over the timer (readings only where there are some). */
function sensorAverage(w: Worked, key: 'hr' | 'cad' | 'pw', from = 0, to = w.points.length - 1, movingOnly = false): number | undefined {
  let sum = 0;
  let time = 0;
  for (let i = Math.max(1, from); i <= to; i++) {
    const v = w.points[i][key];
    const dt = w.timer[i] - w.timer[i - 1];
    if (v === undefined || dt <= 0 || dt > 30 || (movingOnly && !w.moving[i])) continue;
    sum += v * dt;
    time += dt;
  }
  return time > 0 ? sum / time : undefined;
}

/** The largest of a sensor's readings, after a 3-point median (a strap's single spikes don't count). */
function sensorMax(w: Worked, key: 'hr' | 'cad' | 'pw'): number | undefined {
  let max: number | undefined;
  for (let i = 1; i + 1 < w.points.length; i++) {
    const a = w.points[i - 1][key];
    const b = w.points[i][key];
    const c = w.points[i + 1][key];
    if (a === undefined || b === undefined || c === undefined) continue;
    const median = Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
    if (max === undefined || median > max) max = median;
  }
  return max;
}

/** The timer at a distance (interpolated), searching forward from `from`. */
function timerAt(w: Worked, metres: number, from: number): { t: number; i: number } | null {
  let i = Math.max(1, from);
  while (i < w.dist.length && w.dist[i] < metres) i += 1;
  if (i >= w.dist.length) return null;
  const d0 = w.dist[i - 1];
  const d1 = w.dist[i];
  const share = d1 > d0 ? (metres - d0) / (d1 - d0) : 1;
  return { t: w.timer[i - 1] + share * (w.timer[i] - w.timer[i - 1]), i };
}

/** The best (shortest) timer time over each distance covered. */
export function bestEfforts(w: Worked): Record<string, number> {
  const out: Record<string, number> = {};
  const total = w.dist[w.dist.length - 1];
  for (const { key, m } of BEST_DISTANCES) {
    if (total < m) continue;
    let best = Infinity;
    let j = 1;
    for (let i = 0; i < w.dist.length; i++) {
      const target = w.dist[i] + m;
      if (target > total) break;
      while (j < w.dist.length && w.dist[j] < target) j += 1;
      if (j >= w.dist.length) break;
      const d0 = w.dist[j - 1];
      const d1 = w.dist[j];
      const end = w.timer[j - 1] + (d1 > d0 ? (target - d0) / (d1 - d0) : 1) * (w.timer[j] - w.timer[j - 1]);
      best = Math.min(best, end - w.timer[i]);
    }
    if (Number.isFinite(best) && best > 0) out[key] = round(best, 1);
  }
  return out;
}

/** Equivalent metres on the flat for each stretch (Minetti), for grade-adjusted pace. */
const flatMetres = (w: Worked, i: number) => (w.dist[i] - w.dist[i - 1]) * (slopeCost(w.grade[i]) / FLAT_COST);

/** Estimated power at each point (W): runs from speed and slope, rides from rolling, climbing and air. */
function estimatedPower(w: Worked, sport: Sport, a: Athlete): number[] | null {
  if (!a.weightKg || !w.outdoors || (sport !== 'run' && sport !== 'ride')) return null;
  return w.speed.map((v, i) => {
    if (!w.moving[i]) return 0;
    if (sport === 'run') return a.weightKg! * v * (slopeCost(w.grade[i]) / FLAT_COST);
    const mass = a.weightKg! + 9;
    const p = (9.81 * mass * v * (0.005 + w.grade[i]) + 0.5 * 1.225 * 0.32 * v ** 3) / 0.97;
    return Math.max(0, p);
  });
}

/**
 * What a workout on the clock costs an hour, in METs (about the 2024 Compendium of Physical Activities' for each:
 * weight training, vigorous circuits, Hatha yoga and Pilates, leisurely laps, a ball game, a rower or cross-trainer at a
 * moderate pace, and a general workout), for calories when no heart rate was measured.
 */
export const TIMED_MET: Record<(typeof TIMED_SPORTS)[number], number> = { strength: 3.5, intervals: 8, yoga: 2.8, swim: 6, sport: 6.5, cardio: 6, other: 5 };

/**
 * A workout on the clock with no track (strength with no strap): its time, and its calories from the kind of workout.
 * How it felt gives its effort score (activityFromTrack).
 */
export function clockSummary(sport: (typeof TIMED_SPORTS)[number], seconds: number, athlete: Pick<Athlete, 'weightKg'>): TrackSummary {
  const s = Math.max(1, Math.round(seconds));
  return {
    distanceM: 0,
    movingS: s,
    elapsedS: s,
    timerS: s,
    splits: [],
    splitUnit: 'km',
    ...(athlete.weightKg ? { kcal: Math.round(((TIMED_MET[sport] - 1) * athlete.weightKg * s) / 3600), kcalFrom: 'kind' as const } : {}),
  };
}

/** Everything an activity comes to, from its track, the sport, the person and how hard it felt (1–10). */
export function summarize(track: Track, sport: Sport, athlete: Athlete, options: { splitUnit?: 'km' | 'mi'; felt?: number } = {}): TrackSummary | null {
  const w = work(track, sport);
  if (!w) return null;
  const n = w.points.length;
  const unit = options.splitUnit ?? 'km';
  const splitM = unit === 'mi' ? 1609.344 : 1000;
  let movingS = 0;
  for (let i = 1; i < n; i++) if (w.moving[i]) movingS += w.timer[i] - w.timer[i - 1];
  const distanceM = w.dist[n - 1];
  const out: TrackSummary = {
    distanceM: round(distanceM, 1),
    movingS: Math.round(movingS),
    elapsedS: Math.round(w.points[n - 1].t - w.points[0].t),
    timerS: Math.round(w.timer[n - 1]),
    splits: [],
    splitUnit: unit,
  };
  // Elevation.
  if (w.alt) {
    const { ascent, descent } = climbOf(w.alt, CLIMB_NOISE[track.from?.alt ?? 'gps']);
    out.ascentM = Math.round(ascent);
    out.descentM = Math.round(descent);
    out.minAltM = Math.round(Math.min(...w.alt));
    out.maxAltM = Math.round(Math.max(...w.alt));
  }
  // Grade-adjusted time (outdoors, with altitude, on foot).
  let flat = 0;
  if (w.alt && w.outdoors && sport !== 'ride') {
    for (let i = 1; i < n; i++) flat += flatMetres(w, i);
    if (flat > 0 && distanceM > 0) out.gapS = Math.round(out.timerS * (distanceM / flat));
  }
  // Sensors.
  const hr = sensorAverage(w, 'hr');
  if (hr !== undefined) {
    out.avgHr = Math.round(hr);
    out.maxHr = sensorMax(w, 'hr') ?? Math.round(hr);
  }
  const cad = sensorAverage(w, 'cad', 0, n - 1, true);
  if (cad !== undefined && cad > 0) {
    out.avgCad = Math.round(cad);
    out.maxCad = sensorMax(w, 'cad');
  }
  const measured = sensorAverage(w, 'pw', 0, n - 1, sport !== 'ride');
  const estimate = measured === undefined ? estimatedPower(w, sport, athlete) : null;
  if (measured !== undefined) {
    out.avgPw = Math.round(measured);
    out.maxPw = sensorMax(w, 'pw');
  } else if (estimate) {
    let sum = 0;
    let time = 0;
    for (let i = 1; i < n; i++) {
      const dt = w.timer[i] - w.timer[i - 1];
      if (dt <= 0 || dt > 30 || (sport === 'run' && !w.moving[i])) continue;
      sum += estimate[i] * dt;
      time += dt;
    }
    if (time > 0) {
      out.avgPw = Math.round(sum / time);
      // The highest 5 seconds, not a single noisy point.
      out.maxPw = Math.round(Math.max(...smoothOverTime(w.points, estimate, 2.5)));
      out.pwEstimated = true;
    }
  }
  // Heart rate: zones, the effort score, vigorous minutes, calories.
  const hrTime = (() => {
    let s = 0;
    for (let i = 1; i < n; i++) if (w.points[i].hr !== undefined && w.timer[i] > w.timer[i - 1] && w.timer[i] - w.timer[i - 1] <= 30) s += w.timer[i] - w.timer[i - 1];
    return s;
  })();
  const enoughHr = hrTime >= Math.max(60, 0.5 * out.timerS);
  if (enoughHr) {
    const zones = [0, 0, 0, 0, 0];
    let trimp = 0;
    let vigorous = 0;
    let gross = 0;
    const k = athlete.sex === 'female' ? [0.86, 1.67] : athlete.sex === 'male' ? [0.64, 1.92] : null;
    for (let i = 1; i < n; i++) {
      const bpm = w.points[i].hr;
      const dt = w.timer[i] - w.timer[i - 1];
      if (bpm === undefined || dt <= 0 || dt > 30) continue;
      const share = reserveAt(bpm, athlete);
      if (share !== null) {
        let zone = 0;
        for (let z = 0; z < HR_ZONES.length; z++) if (share >= HR_ZONES[z]) zone = z;
        zones[zone] += dt;
        const weight = k ? k[0] * Math.exp(k[1] * share) : (0.64 * Math.exp(1.92 * share) + 0.86 * Math.exp(1.67 * share)) / 2;
        trimp += (dt / 60) * share * weight;
        if (share >= 0.6) vigorous += dt / 60;
      }
      // Keytel et al. (2005): kJ a minute from heart rate, weight and age (both forms averaged when sex isn't given).
      if (athlete.weightKg && athlete.age) {
        const male = -55.0969 + 0.6309 * bpm + 0.1988 * athlete.weightKg + 0.2017 * athlete.age;
        const female = -20.4022 + 0.4472 * bpm - 0.1263 * athlete.weightKg + 0.074 * athlete.age;
        const kj = athlete.sex === 'male' ? male : athlete.sex === 'female' ? female : (male + female) / 2;
        gross += (Math.max(0, kj) / 4.184) * (dt / 60);
      }
    }
    if (zones.some((z) => z > 0)) {
      out.zones = zones.map((z) => Math.round(z));
      out.effort = Math.round(trimp);
      out.effortFrom = 'heart';
      out.vigorousMin = Math.round(vigorous);
    }
    if (gross > 0 && athlete.restingKcal) {
      out.kcal = Math.max(0, Math.round(gross - (athlete.restingKcal / 1440) * (out.timerS / 60)));
      out.kcalFrom = 'heart';
    }
  }
  if (out.effort === undefined && options.felt) {
    out.effort = Math.round(options.felt * (movingS / 60) * FELT_SCALE);
    out.effortFrom = 'felt';
  }
  // Calories without heart rate: the work on a ride, ACSM's equations on foot, and on the clock the kind of workout's
  // usual cost (TIMED_MET, less the resting 1 MET).
  if (out.kcal === undefined && athlete.weightKg) {
    if (!isDistanceSport(sport)) {
      if (movingS > 0) {
        out.kcal = Math.round(((TIMED_MET[sport] - 1) * athlete.weightKg * movingS) / 3600);
        out.kcalFrom = 'kind';
      }
    } else if (sport === 'ride' && out.avgPw) {
      out.kcal = Math.round((out.avgPw * movingS) / 1000);
      out.kcalFrom = 'power';
    } else if (sport !== 'ride' && movingS > 0) {
      let kcal = 0;
      for (let i = 1; i < n; i++) {
        if (!w.moving[i]) continue;
        const dt = w.timer[i] - w.timer[i - 1];
        if (dt <= 0 || dt > 30) continue;
        const s = Math.min(w.speed[i], 7) * 60;
        const g = Math.max(0, w.grade[i]);
        const running = sport === 'run' || w.speed[i] > 2.2;
        const vo2 = running ? 0.2 * s + 0.9 * s * g : 0.1 * s + 1.8 * s * g;
        kcal += ((vo2 * athlete.weightKg) / 1000) * 5 * (dt / 60);
      }
      out.kcal = Math.round(kcal);
      out.kcalFrom = 'pace';
    }
  }
  // Splits.
  let from = 0;
  let fromT = 0;
  let fromI = 0;
  for (let k = 1; ; k++) {
    const end = Math.min(k * splitM, distanceM);
    if (end - from < (k === 1 ? 1 : 50) && end < k * splitM) break;
    const at = end >= distanceM ? { t: w.timer[n - 1], i: n - 1 } : timerAt(w, end, fromI);
    if (!at) break;
    let moving = 0;
    let gapM = 0;
    for (let i = Math.max(1, fromI); i <= at.i; i++) {
      if (w.moving[i]) moving += w.timer[i] - w.timer[i - 1];
      if (w.alt && w.outdoors && sport !== 'ride') gapM += flatMetres(w, i);
    }
    const split: Split = { n: k, m: round(end - from, 1), s: round(at.t - fromT, 1), moving: Math.round(moving) };
    if (gapM > 0) split.gap = round((at.t - fromT) * ((end - from) / gapM), 1);
    if (w.alt) {
      const { ascent, descent } = climbOf(w.alt.slice(fromI, at.i + 1), CLIMB_NOISE[track.from?.alt ?? 'gps']);
      split.up = Math.round(ascent);
      split.down = Math.round(descent);
    }
    const sh = sensorAverage(w, 'hr', fromI, at.i);
    if (sh !== undefined) split.hr = Math.round(sh);
    const sc = sensorAverage(w, 'cad', fromI, at.i, true);
    if (sc !== undefined) split.cad = Math.round(sc);
    const sp = sensorAverage(w, 'pw', fromI, at.i);
    if (sp !== undefined) split.pw = Math.round(sp);
    out.splits.push(split);
    if (end >= distanceM) break;
    from = end;
    fromT = at.t;
    fromI = at.i;
    if (out.splits.length >= 500) break;
  }
  // Laps pressed.
  if (track.laps?.length) {
    const edges = [0, ...track.laps.filter((t) => t > 0 && t < w.points[n - 1].t), w.points[n - 1].t];
    const indexAt = (t: number) => {
      let i = 0;
      while (i < n - 1 && w.points[i].t < t) i += 1;
      return i;
    };
    out.laps = [];
    for (let k = 1; k < edges.length; k++) {
      const a = indexAt(edges[k - 1]);
      const b = indexAt(edges[k]);
      if (b <= a) continue;
      let moving = 0;
      for (let i = a + 1; i <= b; i++) if (w.moving[i]) moving += w.timer[i] - w.timer[i - 1];
      const lap: Lap = { n: out.laps.length + 1, m: round(w.dist[b] - w.dist[a], 1), s: round(w.timer[b] - w.timer[a], 1), moving: Math.round(moving) };
      const lh = sensorAverage(w, 'hr', a, b);
      if (lh !== undefined) lap.hr = Math.round(lh);
      const lc = sensorAverage(w, 'cad', a, b, true);
      if (lc !== undefined) lap.cad = Math.round(lc);
      out.laps.push(lap);
    }
  }
  const bests = bestEfforts(w);
  if (Object.keys(bests).length) out.bests = bests;
  if (w.outdoors) {
    const route = w.points.map((p) => [p.lat!, p.lng!] as [number, number]);
    out.preview = encodePolyline(simplify(route, 120));
    let s = 90;
    let wv = 180;
    let nv = -90;
    let e = -180;
    for (const [la, lo] of route) {
      s = Math.min(s, la);
      nv = Math.max(nv, la);
      wv = Math.min(wv, lo);
      e = Math.max(e, lo);
    }
    out.bounds = [round(s, 5), round(wv, 5), round(nv, 5), round(e, 5)];
  }
  return out;
}

/** Foster's session RPE (how hard × minutes) to about TRIMP's numbers (an hour at 5 of 10 ≈ an hour at 65% reserve). */
export const FELT_SCALE = 0.34;

// ---- Drawing it ---------------------------------------------------------------------------------------------------------------

/** A route with fewer points (Douglas-Peucker on a flat projection), keeping its shape, at most `max` points. */
export function simplify(route: readonly [number, number][], max: number): [number, number][] {
  if (route.length <= max) return [...route];
  const lat0 = rad(route.reduce((s, p) => s + p[0], 0) / route.length);
  const xy = route.map(([la, lo]) => [rad(lo) * Math.cos(lat0) * R_EARTH, rad(la) * R_EARTH] as [number, number]);
  const keepWith = (tolerance: number) => {
    const keep = new Uint8Array(route.length);
    keep[0] = 1;
    keep[route.length - 1] = 1;
    const stack: [number, number][] = [[0, route.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop()!;
      let far = -1;
      let farD = tolerance;
      const [ax, ay] = xy[a];
      const [bx, by] = xy[b];
      const dx = bx - ax;
      const dy = by - ay;
      const len = Math.hypot(dx, dy) || 1;
      for (let i = a + 1; i < b; i++) {
        const d = Math.abs(dy * xy[i][0] - dx * xy[i][1] + bx * ay - by * ax) / len;
        if (d > farD) {
          farD = d;
          far = i;
        }
      }
      if (far > 0) {
        keep[far] = 1;
        stack.push([a, far], [far, b]);
      }
    }
    return keep;
  };
  // Widen the tolerance until it fits.
  let tolerance = 2;
  let keep = keepWith(tolerance);
  while (keep.reduce((s, k) => s + k, 0) > max && tolerance < 100_000) {
    tolerance *= 1.6;
    keep = keepWith(tolerance);
  }
  return route.filter((_, i) => keep[i]);
}

/** One sample of an activity's graphs. */
export interface ChartSample {
  /** Metres from the start (or, indoors without a sensor, 0). */
  d: number;
  /** Seconds on the timer. */
  t: number;
  /** Seconds a km, over about 20 s (none while standing). */
  pace?: number;
  /** Metres a second. */
  speed?: number;
  /** Grade-adjusted seconds a km. */
  gap?: number;
  alt?: number;
  hr?: number;
  cad?: number;
  pw?: number;
  /** In percent. */
  grade?: number;
}

/** The graphs' samples, about `count` of them, evenly by distance (by time when it didn't move anywhere). */
export function chartSamples(track: Track, sport: Sport, athlete: Athlete, count = 400): ChartSample[] {
  const w = work(track, sport);
  if (!w) return [];
  const n = w.points.length;
  const total = w.dist[n - 1];
  const byDistance = total > 100;
  const end = byDistance ? total : w.timer[n - 1];
  const step = end / Math.max(1, count);
  const power = w.points.some((p) => p.pw !== undefined) ? null : estimatedPower(w, sport, athlete);
  // Pace over about 20 s: distance over the timer in a window around each sample.
  const out: ChartSample[] = [];
  let i = 0;
  for (let k = 0; k <= count; k++) {
    const at = Math.min(end, k * step);
    while (i < n - 1 && (byDistance ? w.dist[i] : w.timer[i]) < at) i += 1;
    let a = i;
    let b = i;
    while (a > 0 && w.timer[i] - w.timer[a] < 10) a -= 1;
    while (b < n - 1 && w.timer[b] - w.timer[i] < 10) b += 1;
    const dt = w.timer[b] - w.timer[a];
    const dd = w.dist[b] - w.dist[a];
    const moving = w.moving[i] || (dt > 0 && dd / dt >= MOVING_SPEED[sport]);
    let flat = 0;
    if (w.alt && w.outdoors) for (let j = a + 1; j <= b; j++) flat += flatMetres(w, j);
    const sample: ChartSample = { d: round(w.dist[i], 1), t: round(w.timer[i], 1) };
    if (moving && dd > 0 && dt > 0) {
      sample.speed = round(dd / dt, 2);
      if (sport !== 'ride') sample.pace = round((dt / dd) * 1000, 1);
      if (sport !== 'ride' && flat > 0) sample.gap = round((dt / flat) * 1000, 1);
    }
    if (w.alt) sample.alt = round(w.alt[i], 1);
    const p = w.points[i];
    if (p.hr !== undefined) sample.hr = p.hr;
    if (p.cad !== undefined) sample.cad = p.cad;
    if (p.pw !== undefined) sample.pw = p.pw;
    else if (power) sample.pw = Math.round(power[i]);
    if (w.outdoors && w.alt) sample.grade = round(w.grade[i] * 100, 1);
    out.push(sample);
    if (at >= end) break;
  }
  return out;
}

/** The route for a map: at most `max` points as [longitude, latitude] (GeoJSON's order), each with its distance. */
export function routeForMap(track: Track, sport: Sport, max = 1500): { coords: [number, number][]; dist: number[] } | null {
  const w = work(track, sport);
  if (!w || !w.outdoors) return null;
  const route = w.points.map((p) => [p.lat!, p.lng!] as [number, number]);
  const kept = simplify(route, max);
  // Each kept point's distance, found in order.
  const dist: number[] = [];
  let j = 0;
  for (const [la, lo] of kept) {
    while (j < route.length && (route[j][0] !== la || route[j][1] !== lo)) j += 1;
    dist.push(round(w.dist[Math.min(j, route.length - 1)], 1));
  }
  return { coords: kept.map(([la, lo]) => [round(lo, 6), round(la, 6)]), dist };
}
