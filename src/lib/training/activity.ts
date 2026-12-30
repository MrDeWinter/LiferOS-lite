import { cleanSurface, cleanWeather, type ActivitySurface, type ActivityWeather } from './extras';
import { BEST_DISTANCES, HR_ZONES, TIMED_MET, decodePolyline, isDistanceSport, isSport, summarize, type TIMED_SPORTS, type Athlete, type Lap, type Split, type Sport, type Track, type TrackSummary } from './track';

/**
 * A run, walk, hike or ride: what it came to, kept with its workout (`Workout.activity`, about
 * 2–4 KB), and its track kept apart (`temple_tracks`, track.ts). And the person's gear: shoes and bikes (Temple items,
 * kind `gear`), with the distance they've done. Pure.
 */

export interface ActivitySummary extends TrackSummary {
  sport: Sport;
  /** No GPS: a treadmill or a turbo trainer. */
  indoor?: boolean;
  /** How hard it felt, 1 (very easy) to 10 (all out), as the person said. */
  felt?: number;
  /** The shoes or bike (a `gear` item's id). */
  gearId?: string;
  /** Its track is kept (temple_tracks, the workout's id). */
  track?: boolean;
  /** What recorded it: gps, barometer, steps (the phone's step sensor), strap, footpod, bike, meter, watch, file. */
  sensors?: string[];
  /** The weather when it started (Open-Meteo, Stage 3). */
  weather?: ActivityWeather;
  /** How it was underfoot and the kind of way (OpenStreetMap, Stage 3). */
  surface?: ActivitySurface;
}

export const SPORT_WORDS: Record<Sport, { name: string; plural: string; verb: string; ref: string }> = {
  run: { name: 'Run', plural: 'Runs', verb: 'ran', ref: 'activity:run' },
  walk: { name: 'Walk', plural: 'Walks', verb: 'walked', ref: 'activity:walk' },
  hike: { name: 'Hike', plural: 'Hikes', verb: 'hiked', ref: 'activity:hike' },
  ride: { name: 'Ride', plural: 'Rides', verb: 'rode', ref: 'activity:ride' },
  strength: { name: 'Strength', plural: 'Strength sessions', verb: 'trained', ref: 'activity:strength' },
  intervals: { name: 'Intervals', plural: 'Interval sessions', verb: 'trained', ref: 'activity:intervals' },
  yoga: { name: 'Yoga', plural: 'Yoga sessions', verb: 'did yoga', ref: 'activity:yoga' },
  swim: { name: 'Swim', plural: 'Swims', verb: 'swam', ref: 'activity:swim' },
  sport: { name: 'Sport', plural: 'Sport', verb: 'played', ref: 'activity:sport' },
  cardio: { name: 'Cardio machine', plural: 'Cardio machine sessions', verb: 'trained', ref: 'activity:cardio' },
  other: { name: 'Workout', plural: 'Other workouts', verb: 'trained', ref: 'activity:other' },
};

/** What each kind on the clock is for, in the person's words (the phone's and the computer's pickers). */
export const TIMED_HINTS: Record<(typeof TIMED_SPORTS)[number], string> = {
  strength: 'Weights or bodyweight, set by set',
  intervals: 'HIIT, circuits, bootcamp, a class',
  yoga: 'Yoga, Pilates, stretching',
  swim: 'Laps in a pool, or open water',
  sport: 'Ball games, rackets, martial arts, climbing, dancing',
  cardio: 'Rower, cross-trainer, stairs, ski machine',
  other: 'Anything else that gets you moving',
};

/** The Compendium's MET for each, for the Body tab's calories where an activity has none of its own. */
export const SPORT_MET: Record<Sport, number> = { run: 9.8, walk: 3.5, hike: 6, ride: 7.5, ...TIMED_MET };

/** What an activity's workout calls the activity itself (its one exercise). */
export const isActivityRef = (ref: string) => /^activity:(run|walk|hike|ride|strength|intervals|yoga|swim|sport|cardio|other)$/.test(ref);
export const sportOfRef = (ref: string): Sport | null => (isActivityRef(ref) ? (ref.slice('activity:'.length) as Sport) : null);

const SENSORS = new Set(['gps', 'barometer', 'steps', 'strap', 'footpod', 'bike', 'meter', 'watch', 'file', 'ground', 'health']);
const num = (v: unknown, lo: number, hi: number, digits = 0): number | undefined => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) return undefined;
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};
const GEAR_ID = /^gear-[A-Za-z0-9_-]{4,90}$/;

function cleanSplit(v: unknown, laps = false): Split | Lap | null {
  const s = v as Partial<Split> | null;
  if (!s || typeof s !== 'object') return null;
  const n = num(s.n, 1, 10_000);
  const m = num(s.m, 0, 1_000_000, 1);
  const secs = num(s.s, 0, 400_000, 1);
  if (n === undefined || m === undefined || secs === undefined) return null;
  const out: Split = { n, m, s: secs, moving: num(s.moving, 0, 400_000) ?? 0 };
  if (!laps) {
    const gap = num(s.gap, 0, 400_000, 1);
    if (gap !== undefined) out.gap = gap;
    const up = num(s.up, 0, 20_000);
    const down = num(s.down, 0, 20_000);
    if (up !== undefined) out.up = up;
    if (down !== undefined) out.down = down;
    const pw = num(s.pw, 0, 3000);
    if (pw !== undefined) out.pw = pw;
  }
  const hr = num(s.hr, 20, 260);
  const cad = num(s.cad, 0, 400);
  if (hr !== undefined) out.hr = hr;
  if (cad !== undefined) out.cad = cad;
  return out;
}

/** An activity's summary as stored or sent, checked (never trusted). */
export function cleanActivity(value: unknown): ActivitySummary | null {
  const a = value as Partial<ActivitySummary> | null;
  if (!a || typeof a !== 'object' || !isSport(a.sport)) return null;
  const distanceM = num(a.distanceM, 0, 2_000_000, 1);
  const movingS = num(a.movingS, 0, 400_000);
  const elapsedS = num(a.elapsedS, 0, 400_000);
  if (distanceM === undefined || movingS === undefined || elapsedS === undefined) return null;
  const out: ActivitySummary = {
    sport: a.sport,
    distanceM,
    movingS,
    elapsedS,
    timerS: num(a.timerS, 0, 400_000) ?? elapsedS,
    splits: (Array.isArray(a.splits) ? a.splits : []).map((s) => cleanSplit(s)).filter((s): s is Split => s !== null).slice(0, 500),
    splitUnit: a.splitUnit === 'mi' ? 'mi' : 'km',
  };
  const put = <K extends keyof ActivitySummary>(key: K, value: ActivitySummary[K] | undefined) => {
    if (value !== undefined) out[key] = value;
  };
  if (a.indoor === true) out.indoor = true;
  put('ascentM', num(a.ascentM, 0, 20_000));
  put('descentM', num(a.descentM, 0, 20_000));
  put('minAltM', num(a.minAltM, -500, 9000));
  put('maxAltM', num(a.maxAltM, -500, 9000));
  put('gapS', num(a.gapS, 0, 800_000));
  put('avgHr', num(a.avgHr, 20, 260));
  put('maxHr', num(a.maxHr, 20, 260));
  put('avgCad', num(a.avgCad, 0, 400));
  put('maxCad', num(a.maxCad, 0, 400));
  put('avgPw', num(a.avgPw, 0, 3000));
  put('maxPw', num(a.maxPw, 0, 3000));
  if (a.pwEstimated === true && out.avgPw !== undefined) out.pwEstimated = true;
  put('kcal', num(a.kcal, 0, 50_000));
  if (out.kcal !== undefined && (a.kcalFrom === 'heart' || a.kcalFrom === 'pace' || a.kcalFrom === 'power' || a.kcalFrom === 'kind')) out.kcalFrom = a.kcalFrom;
  put('effort', num(a.effort, 0, 5000));
  if (out.effort !== undefined && (a.effortFrom === 'heart' || a.effortFrom === 'felt')) out.effortFrom = a.effortFrom;
  put('vigorousMin', num(a.vigorousMin, 0, 6000));
  if (Array.isArray(a.zones) && a.zones.length === HR_ZONES.length && a.zones.every((z) => num(z, 0, 400_000) !== undefined)) out.zones = a.zones.map((z) => Math.round(z));
  if (Array.isArray(a.laps)) {
    const laps = a.laps.map((s) => cleanSplit(s, true)).filter((s): s is Lap => s !== null).slice(0, 300);
    if (laps.length) out.laps = laps;
  }
  if (a.bests && typeof a.bests === 'object') {
    const bests: Record<string, number> = {};
    for (const { key } of BEST_DISTANCES) {
      const v = num((a.bests as Record<string, unknown>)[key], 1, 400_000, 1);
      if (v !== undefined) bests[key] = v;
    }
    if (Object.keys(bests).length) out.bests = bests;
  }
  if (typeof a.preview === 'string' && a.preview.length <= 4000 && /^[?-~]*$/.test(a.preview)) out.preview = a.preview;
  if (Array.isArray(a.bounds) && a.bounds.length === 4 && a.bounds.every((x) => typeof x === 'number' && Number.isFinite(x))) {
    const [s, w, n, e] = a.bounds;
    if (Math.abs(s) <= 90 && Math.abs(n) <= 90 && Math.abs(w) <= 180 && Math.abs(e) <= 180 && n >= s) out.bounds = [s, w, n, e];
  }
  put('felt', num(a.felt, 1, 10));
  if (typeof a.gearId === 'string' && GEAR_ID.test(a.gearId)) out.gearId = a.gearId;
  if (a.track === true) out.track = true;
  if (Array.isArray(a.sensors)) {
    const sensors = [...new Set(a.sensors.filter((s): s is string => typeof s === 'string' && SENSORS.has(s)))];
    if (sensors.length) out.sensors = sensors;
  }
  const weather = cleanWeather(a.weather);
  if (weather) out.weather = weather;
  const surface = cleanSurface(a.surface);
  if (surface) out.surface = surface;
  return out;
}

/**
 * The summary worked out from a track, keeping what the person said (how it felt, the gear, indoors) and what recorded
 * it. Without a track (typed in, or a treadmill with no sensor) the phone's own totals stand.
 */
export function activityFromTrack(track: Track | null, given: Pick<ActivitySummary, 'sport' | 'indoor' | 'felt' | 'gearId' | 'sensors'> & Partial<TrackSummary>, athlete: Athlete, splitUnit: 'km' | 'mi'): ActivitySummary | null {
  const worked = track ? summarize(track, given.sport, athlete, { splitUnit, felt: given.felt }) : null;
  const base: Partial<TrackSummary> = worked ?? given;
  const out = cleanActivity({
    ...base,
    // Indoors with no sensor: the distance the person typed (a treadmill's display).
    ...(given.indoor && worked && (worked.distanceM ?? 0) < 1 && given.distanceM ? { distanceM: given.distanceM } : {}),
    sport: given.sport,
    ...(given.indoor ? { indoor: true } : {}),
    ...(given.felt ? { felt: given.felt } : {}),
    ...(given.gearId ? { gearId: given.gearId } : {}),
    ...(given.sensors ? { sensors: given.sensors } : {}),
    ...(track ? { track: true } : {}),
    splits: base.splits ?? [],
    splitUnit,
  });
  // How hard it felt gives an effort score when there's no heart rate.
  if (out && out.effort === undefined && out.felt) {
    out.effort = Math.round(out.felt * (out.movingS / 60) * 0.34);
    out.effortFrom = 'felt';
  }
  return out;
}

// ---- Words ------------------------------------------------------------------------------------------------------------------

export const KM = 1000;
export const MILE = 1609.344;
const unitM = (unit: 'km' | 'mi') => (unit === 'mi' ? MILE : KM);

/** "5.24 km", "820 m", "3.26 mi". */
export function distanceWords(metres: number, unit: 'km' | 'mi', digits = 2): string {
  if (unit === 'km' && metres < 1000) return `${Math.round(metres)} m`;
  const v = metres / unitM(unit);
  return `${v.toLocaleString('en-GB', { minimumFractionDigits: v < 100 ? digits : 0, maximumFractionDigits: v < 100 ? digits : 0 })} ${unit}`;
}

/** "1:02:15", "31:04", "45 s". */
export function durationWords(seconds: number): string {
  const s = Math.round(seconds);
  if (s < 60) return `${s} s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}

/** Pace: "5:42 /km" (seconds for a km or mile), or "—" when there's nothing to go on. */
export function paceWords(seconds: number, metres: number, unit: 'km' | 'mi'): string {
  if (!(metres > 0) || !(seconds > 0)) return '—';
  const per = (seconds / metres) * unitM(unit);
  if (per > 5999) return '—';
  const m = Math.floor(per / 60);
  const s = Math.round(per % 60);
  return s === 60 ? `${m + 1}:00 /${unit}` : `${m}:${String(s).padStart(2, '0')} /${unit}`;
}

/** Speed: "24.3 km/h", "15.1 mph". */
export function speedWords(seconds: number, metres: number, unit: 'km' | 'mi'): string {
  if (!(metres > 0) || !(seconds > 0)) return '—';
  const v = (metres / seconds) * 3.6 * (unit === 'mi' ? KM / MILE : 1);
  return `${v.toLocaleString('en-GB', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} ${unit === 'mi' ? 'mph' : 'km/h'}`;
}

/** Pace for running and walking, speed for riding. */
export const rateWords = (sport: Sport, seconds: number, metres: number, unit: 'km' | 'mi') => (sport === 'ride' ? speedWords(seconds, metres, unit) : paceWords(seconds, metres, unit));

/** How hard it felt, in words (the scale the phone and the computer show). */
export const FELT_WORDS: Record<number, string> = {
  1: 'Very easy',
  2: 'Easy',
  3: 'Easy',
  4: 'Moderate',
  5: 'Moderate',
  6: 'Moderate',
  7: 'Hard',
  8: 'Hard',
  9: 'Very hard',
  10: 'All out',
};

/** The word in a title for a kind on the clock ("Morning yoga", "Evening strength training"). */
const TITLE_WORDS: Record<(typeof TIMED_SPORTS)[number], string> = { strength: 'strength training', intervals: 'intervals', yoga: 'yoga', swim: 'swim', sport: 'sport', cardio: 'cardio', other: 'workout' };

/** An activity's title when the person gave none: "Morning run" (the hour it started, in their time). */
export function activityTitle(sport: Sport, start: Date, indoor = false): string {
  const h = start.getHours();
  const part = h < 5 ? 'Night' : h < 12 ? 'Morning' : h < 14 ? 'Lunchtime' : h < 18 ? 'Afternoon' : h < 22 ? 'Evening' : 'Night';
  const what = !isDistanceSport(sport) ? TITLE_WORDS[sport] : indoor ? (sport === 'ride' ? 'indoor ride' : sport === 'run' ? 'treadmill run' : `indoor ${SPORT_WORDS[sport].name.toLowerCase()}`) : SPORT_WORDS[sport].name.toLowerCase();
  return `${part} ${what}`;
}

/** The route's small picture as points (latitude, longitude). */
export const previewPoints = (a: Pick<ActivitySummary, 'preview'>) => (a.preview ? decodePolyline(a.preview) : []);

// ---- Gear ---------------------------------------------------------------------------------------------------------------------

export type GearType = 'shoes' | 'bike' | 'other';

/** Shoes or a bike (a Temple item): the distance it's done is its activities' (plus what it had before LiferOS). */
export interface TempleGear {
  kind: 'gear';
  /** gear-<random>. */
  id: string;
  title: string;
  type: GearType;
  brand?: string;
  model?: string;
  /** The sports it's for; it's picked by itself for them when it's the default. */
  sports: Sport[];
  isDefault?: boolean;
  /** Metres it had done before it came into LiferOS. */
  startM?: number;
  /** Metres to replace it at (shoes: often 500–800 km). */
  replaceAtM?: number;
  retired?: boolean;
  notes?: string;
  createdAt: string;
}

export const GEAR_WORDS: Record<GearType, string> = { shoes: 'Shoes', bike: 'Bike', other: 'Other' };
/** A usual distance to replace running shoes at (the person changes it). */
export const SHOES_REPLACE_AT_M = 700_000;

export function cleanGear(raw: Record<string, unknown>, createdAt: string): TempleGear | null {
  const g = raw as Partial<TempleGear>;
  if (typeof g.id !== 'string' || !GEAR_ID.test(g.id)) return null;
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const type: GearType = g.type === 'bike' || g.type === 'other' ? g.type : 'shoes';
  const sports = Array.isArray(g.sports) ? [...new Set(g.sports.filter(isSport))] : [];
  return {
    kind: 'gear',
    id: g.id,
    title: str(g.title, 80) || (type === 'bike' ? 'Bike' : 'Shoes'),
    type,
    ...(str(g.brand, 60) ? { brand: str(g.brand, 60) } : {}),
    ...(str(g.model, 60) ? { model: str(g.model, 60) } : {}),
    sports: sports.length ? sports : type === 'bike' ? ['ride'] : ['run', 'walk', 'hike'],
    ...(g.isDefault === true ? { isDefault: true } : {}),
    ...(num(g.startM, 1, 1_000_000_000) !== undefined ? { startM: num(g.startM, 1, 1_000_000_000) } : {}),
    ...(num(g.replaceAtM, 1000, 1_000_000_000) !== undefined ? { replaceAtM: num(g.replaceAtM, 1000, 1_000_000_000) } : {}),
    ...(g.retired === true ? { retired: true } : {}),
    ...(str(g.notes, 500) ? { notes: str(g.notes, 500) } : {}),
    createdAt,
  };
}

/** The gear picked by itself for a sport: its default, else the only one in use for it. */
export function defaultGearFor(gear: readonly TempleGear[], sport: Sport): TempleGear | null {
  const inUse = gear.filter((g) => !g.retired && g.sports.includes(sport));
  return inUse.find((g) => g.isDefault) ?? (inUse.length === 1 ? inUse[0] : null);
}

/** Metres each piece of gear has done: what it had before, and every activity that used it. */
export function gearDistances(gear: readonly TempleGear[], activities: readonly { activity?: ActivitySummary }[]): Map<string, number> {
  const out = new Map(gear.map((g) => [g.id, g.startM ?? 0]));
  for (const w of activities) {
    const id = w.activity?.gearId;
    if (id && out.has(id)) out.set(id, out.get(id)! + w.activity!.distanceM);
  }
  return out;
}

/** Whether shoes or a bike have reached the distance to replace them at. */
export const gearWornOut = (g: TempleGear, metres: number) => Boolean(g.replaceAtM && metres >= g.replaceAtM);

// ---- The week's distance --------------------------------------------------------------------------------------------------

/** The person's weekly distance: so many km, from the sports they chose (on foot by default). */
export interface WeekGoal {
  km: number;
  sports: Sport[];
}
export const DEFAULT_GOAL_SPORTS: Sport[] = ['run', 'walk', 'hike'];

export function cleanWeekGoal(v: unknown): WeekGoal | undefined {
  const g = v as Partial<WeekGoal> | null;
  const km = num(g?.km, 0.5, 2000, 1);
  if (!g || km === undefined) return undefined;
  const sports = Array.isArray(g.sports) ? [...new Set(g.sports.filter(isSport))] : [];
  return { km, sports: sports.length ? sports : [...DEFAULT_GOAL_SPORTS] };
}
