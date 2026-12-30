import { metresBetween, simplify, type TrackPoint } from './track';

/**
 * What an activity can learn from the world after it's recorded: the ground's height
 * along the route (Open-Meteo's elevation, from the Copernicus DEM GLO-90), the weather when it started (Open-Meteo),
 * and the surface and kind of way it went along (OpenStreetMap, through Odin's Overpass proxy). Pure: which points to
 * ask about, and what the answers come to. The asking is activityExtras.ts.
 */

// ---- The ground's height -----------------------------------------------------------------------------------------------------

/** Open-Meteo takes this many points a request. */
export const ELEVATION_BATCH = 100;
/** About a point every so many metres along the route, at most so many (the DEM is 90 m a cell). */
export const ELEVATION_EVERY_M = 30;
export const ELEVATION_MAX = 800;

/** Which points to ask the ground's height for: the first, the last, and about one every 30 m between. */
export function elevationSamples(points: readonly TrackPoint[]): number[] {
  const placed = points.map((p, i) => ({ p, i })).filter((x) => x.p.lat !== undefined);
  if (placed.length < 2) return [];
  let total = 0;
  for (let k = 1; k < placed.length; k++) total += metresBetween(placed[k - 1].p.lat!, placed[k - 1].p.lng!, placed[k].p.lat!, placed[k].p.lng!);
  const every = Math.max(ELEVATION_EVERY_M, total / ELEVATION_MAX);
  const out = [placed[0].i];
  let since = 0;
  for (let k = 1; k < placed.length; k++) {
    since += metresBetween(placed[k - 1].p.lat!, placed[k - 1].p.lng!, placed[k].p.lat!, placed[k].p.lng!);
    if (since >= every) {
      out.push(placed[k].i);
      since = 0;
    }
  }
  if (out[out.length - 1] !== placed[placed.length - 1].i) out.push(placed[placed.length - 1].i);
  return out;
}

/** The ground's height at every point, along the way between the samples (`heights[k]` is at `samples[k]`). */
export function withGround(points: readonly TrackPoint[], samples: readonly number[], heights: readonly number[]): TrackPoint[] | null {
  if (samples.length < 2 || samples.length !== heights.length || heights.some((h) => !Number.isFinite(h))) return null;
  const out = points.map((p) => ({ ...p }));
  for (let k = 0; k + 1 < samples.length; k++) {
    const a = samples[k];
    const b = samples[k + 1];
    // Along the distance between the two samples, not the time (a stop doesn't bend the line).
    let span = 0;
    const along: number[] = [0];
    for (let i = a + 1; i <= b; i++) {
      span += out[i].lat !== undefined && out[i - 1].lat !== undefined ? metresBetween(out[i - 1].lat!, out[i - 1].lng!, out[i].lat!, out[i].lng!) : 0;
      along.push(span);
    }
    for (let i = a; i <= b; i++) {
      const share = span > 0 ? along[i - a] / span : (i - a) / Math.max(1, b - a);
      out[i].alt = Math.round((heights[k] + (heights[k + 1] - heights[k]) * share) * 10) / 10;
    }
  }
  // Before the first sample and after the last: theirs.
  for (let i = 0; i < samples[0]; i++) out[i].alt = heights[0];
  for (let i = samples[samples.length - 1] + 1; i < out.length; i++) out[i].alt = heights[heights.length - 1];
  return out;
}

// ---- The weather -----------------------------------------------------------------------------------------------------------

export interface ActivityWeather {
  tempC: number;
  feelsC?: number;
  humidity?: number;
  windKmh?: number;
  /** Where the wind came from, degrees (0 north, 90 east). */
  windFrom?: number;
  precipMm?: number;
  /** WMO's weather code. */
  code?: number;
}

/** WMO's weather codes in words (Open-Meteo's `weather_code`). */
export function weatherWords(code: number | undefined): string {
  if (code === undefined) return '';
  if (code === 0) return 'Clear';
  if (code === 1) return 'Mostly clear';
  if (code === 2) return 'Partly cloudy';
  if (code === 3) return 'Overcast';
  if (code === 45 || code === 48) return 'Fog';
  if (code >= 51 && code <= 55) return 'Drizzle';
  if (code === 56 || code === 57) return 'Freezing drizzle';
  if (code >= 61 && code <= 65) return code === 65 ? 'Heavy rain' : 'Rain';
  if (code === 66 || code === 67) return 'Freezing rain';
  if (code >= 71 && code <= 77) return 'Snow';
  if (code >= 80 && code <= 82) return 'Showers';
  if (code === 85 || code === 86) return 'Snow showers';
  if (code === 95) return 'Thunderstorm';
  if (code === 96 || code === 99) return 'Thunderstorm with hail';
  return '';
}

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export const windWords = (from: number | undefined) => (from === undefined ? '' : `from the ${COMPASS[Math.round((((from % 360) + 360) % 360) / 45) % 8]}`);

/** "12 °C, feels like 9 °C · Partly cloudy · wind 14 km/h from the west · 0.4 mm of rain". */
export function weatherLine(w: ActivityWeather): string {
  return [
    `${Math.round(w.tempC)} °C${w.feelsC !== undefined && Math.abs(w.feelsC - w.tempC) >= 2 ? `, feels like ${Math.round(w.feelsC)} °C` : ''}`,
    weatherWords(w.code),
    w.windKmh !== undefined ? `wind ${Math.round(w.windKmh)} km/h${w.windFrom !== undefined ? ` ${windWords(w.windFrom)}` : ''}` : '',
    w.precipMm ? `${w.precipMm.toLocaleString('en-GB', { maximumFractionDigits: 1 })} mm of rain` : '',
    w.humidity !== undefined ? `humidity ${Math.round(w.humidity)}%` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/** The hour an activity started in, from Open-Meteo's hourly answer (times in UTC, `timezone=GMT`). */
export function weatherAt(answer: unknown, startIso: string): ActivityWeather | null {
  const h = (answer as { hourly?: Record<string, unknown[]> } | null)?.hourly;
  const times = h?.time as string[] | undefined;
  if (!h || !Array.isArray(times) || !times.length) return null;
  const start = Date.parse(startIso);
  let best = -1;
  let gap = Infinity;
  times.forEach((t, i) => {
    const d = Math.abs(Date.parse(`${t}Z`) - start);
    if (d < gap) {
      gap = d;
      best = i;
    }
  });
  if (best < 0 || gap > 90 * 60_000) return null;
  const at = (key: string) => {
    const v = (h[key] as unknown[] | undefined)?.[best];
    return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
  };
  const tempC = at('temperature_2m');
  if (tempC === undefined) return null;
  const out: ActivityWeather = { tempC: Math.round(tempC * 10) / 10 };
  const put = <K extends keyof ActivityWeather>(k: K, v: number | undefined, digits = 0) => {
    if (v !== undefined) (out as unknown as Record<string, number>)[k] = Math.round(v * 10 ** digits) / 10 ** digits;
  };
  put('feelsC', at('apparent_temperature'), 1);
  put('humidity', at('relative_humidity_2m'));
  put('windKmh', at('wind_speed_10m'), 1);
  put('windFrom', at('wind_direction_10m'));
  put('precipMm', at('precipitation'), 1);
  put('code', at('weather_code'));
  return out;
}

export function cleanWeather(v: unknown): ActivityWeather | undefined {
  const w = v as Partial<ActivityWeather> | null;
  const n = (x: unknown, lo: number, hi: number) => (typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi ? x : undefined);
  const tempC = n(w?.tempC, -90, 70);
  if (!w || tempC === undefined) return undefined;
  const out: ActivityWeather = { tempC };
  const feelsC = n(w.feelsC, -100, 80);
  const humidity = n(w.humidity, 0, 100);
  const windKmh = n(w.windKmh, 0, 400);
  const windFrom = n(w.windFrom, 0, 360);
  const precipMm = n(w.precipMm, 0, 500);
  const code = n(w.code, 0, 99);
  if (feelsC !== undefined) out.feelsC = feelsC;
  if (humidity !== undefined) out.humidity = humidity;
  if (windKmh !== undefined) out.windKmh = windKmh;
  if (windFrom !== undefined) out.windFrom = windFrom;
  if (precipMm !== undefined) out.precipMm = precipMm;
  if (code !== undefined) out.code = Math.round(code);
  return out;
}

// ---- The surface and the kind of way ---------------------------------------------------------------------------------------

/** Shares of the route, in percent: how it was underfoot and what kind of way it was. */
export interface ActivitySurface {
  surfaces: { paved: number; unpaved: number; unknown: number };
  ways: { road: number; cycleway: number; footway: number; path: number; track: number; steps: number; unknown: number };
  /** When OpenStreetMap was asked. */
  at: string;
}

const PAVED = new Set(['asphalt', 'concrete', 'concrete:plates', 'concrete:lanes', 'paving_stones', 'sett', 'cobblestone', 'unhewn_cobblestone', 'paved', 'metal', 'wood', 'chipseal', 'bricks', 'tartan', 'rubber', 'acrylic']);
const UNPAVED = new Set(['unpaved', 'gravel', 'fine_gravel', 'compacted', 'dirt', 'earth', 'ground', 'grass', 'sand', 'mud', 'pebblestone', 'rock', 'woodchips', 'grass_paver', 'shells', 'snow', 'ice', 'clay']);
const ROADS = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'service', 'living_street', 'road', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'busway']);
const FOOTWAYS = new Set(['footway', 'pedestrian', 'corridor', 'sidewalk']);

export interface OsmWay {
  tags: Record<string, string>;
  geometry: { lat: number; lon: number }[];
}

type WayKind = keyof ActivitySurface['ways'];
type SurfaceKind = keyof ActivitySurface['surfaces'];

/** A way's kind and surface, from its tags (the surface guessed from the kind of way where it isn't tagged). */
export function wayOf(tags: Record<string, string>): { way: WayKind; surface: SurfaceKind } {
  const h = tags.highway ?? '';
  const way: WayKind = h === 'steps' ? 'steps' : h === 'cycleway' ? 'cycleway' : FOOTWAYS.has(h) ? 'footway' : h === 'path' || h === 'bridleway' ? 'path' : h === 'track' ? 'track' : ROADS.has(h) ? 'road' : 'unknown';
  const s = (tags.surface ?? '').split(';')[0].trim();
  const surface: SurfaceKind = PAVED.has(s) ? 'paved' : UNPAVED.has(s) ? 'unpaved' : way === 'road' || way === 'footway' || way === 'steps' || way === 'cycleway' ? 'paved' : way === 'track' || way === 'path' ? 'unpaved' : 'unknown';
  return { way, surface };
}

/** The route as the Overpass query's line: at most `max` points, 5 decimals. */
export function surfaceLine(route: readonly [number, number][], max = 300): [number, number][] {
  return simplify(route, max).map(([la, lo]) => [Math.round(la * 1e5) / 1e5, Math.round(lo * 1e5) / 1e5]);
}

/** OpenStreetMap's ways within 20 m of the route (Overpass QL; `around` along a line, so Odin's proxy takes it). */
export function surfaceQuery(line: readonly [number, number][]): string {
  return `[out:json][timeout:25];way["highway"](around:20,${line.map(([la, lo]) => `${la},${lo}`).join(',')});out tags geom;`;
}

/** How far a point is from a way (metres; a flat projection is plenty for 25 m). */
function distanceToWay(lat: number, lng: number, way: OsmWay): number {
  const k = Math.cos((lat * Math.PI) / 180) * 111_195;
  let best = Infinity;
  for (let i = 1; i < way.geometry.length; i++) {
    const ax = (way.geometry[i - 1].lon - lng) * k;
    const ay = (way.geometry[i - 1].lat - lat) * 111_195;
    const bx = (way.geometry[i].lon - lng) * k;
    const by = (way.geometry[i].lat - lat) * 111_195;
    const dx = bx - ax;
    const dy = by - ay;
    const len = dx * dx + dy * dy;
    const t = len > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

/** Each stretch of the route counted to the nearest way within 25 m (or unknown), as shares of the distance. */
export function surfaceOf(route: readonly [number, number][], ways: readonly OsmWay[], at = new Date().toISOString()): ActivitySurface | null {
  if (route.length < 2) return null;
  const surfaces: Record<SurfaceKind, number> = { paved: 0, unpaved: 0, unknown: 0 };
  const kinds: Record<WayKind, number> = { road: 0, cycleway: 0, footway: 0, path: 0, track: 0, steps: 0, unknown: 0 };
  const usable = ways.filter((w) => Array.isArray(w.geometry) && w.geometry.length >= 2 && w.tags?.highway);
  let total = 0;
  for (let i = 1; i < route.length; i++) {
    const [aLa, aLo] = route[i - 1];
    const [bLa, bLo] = route[i];
    const len = metresBetween(aLa, aLo, bLa, bLo);
    if (len <= 0) continue;
    const midLa = (aLa + bLa) / 2;
    const midLo = (aLo + bLo) / 2;
    let near: OsmWay | null = null;
    let gap = 25;
    for (const w of usable) {
      const d = distanceToWay(midLa, midLo, w);
      if (d < gap) {
        gap = d;
        near = w;
      }
    }
    const what = near ? wayOf(near.tags) : { way: 'unknown' as WayKind, surface: 'unknown' as SurfaceKind };
    surfaces[what.surface] += len;
    kinds[what.way] += len;
    total += len;
  }
  if (!total) return null;
  const pct = <T extends string>(r: Record<T, number>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Math.round(((v as number) / total) * 100)])) as Record<T, number>;
  return { surfaces: pct(surfaces), ways: pct(kinds), at };
}

const WAY_WORDS: Record<WayKind, string> = { road: 'roads', cycleway: 'cycle paths', footway: 'pavements and footpaths', path: 'paths and trails', track: 'tracks', steps: 'steps', unknown: 'not on the map' };

/** "Paved 72% · unpaved 25%", and the ways: "roads 48% · paths and trails 30% · …" (the largest first). */
export function surfaceLines(s: ActivitySurface): { surface: string; ways: string } {
  const surface = [s.surfaces.paved ? `paved ${s.surfaces.paved}%` : '', s.surfaces.unpaved ? `unpaved ${s.surfaces.unpaved}%` : '', s.surfaces.unknown ? `not known ${s.surfaces.unknown}%` : ''].filter(Boolean).join(' · ');
  const ways = (Object.entries(s.ways) as [WayKind, number][])
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${WAY_WORDS[k]} ${v}%`)
    .join(' · ');
  return { surface: surface.charAt(0).toUpperCase() + surface.slice(1), ways: ways.charAt(0).toUpperCase() + ways.slice(1) };
}

export function cleanSurface(v: unknown): ActivitySurface | undefined {
  const s = v as Partial<ActivitySurface> | null;
  if (!s || typeof s !== 'object' || !s.surfaces || !s.ways || typeof s.at !== 'string') return undefined;
  const pct = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 100 ? Math.round(x) : 0);
  return {
    surfaces: { paved: pct(s.surfaces.paved), unpaved: pct(s.surfaces.unpaved), unknown: pct(s.surfaces.unknown) },
    ways: { road: pct(s.ways.road), cycleway: pct(s.ways.cycleway), footway: pct(s.ways.footway), path: pct(s.ways.path), track: pct(s.ways.track), steps: pct(s.ways.steps), unknown: pct(s.ways.unknown) },
    at: s.at.slice(0, 40),
  };
}
