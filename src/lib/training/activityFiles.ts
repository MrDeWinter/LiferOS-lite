import { TRACK_MAX_POINTS, decodeTrack, encodeTrack, type Sport, type Track, type TrackPoint, type TrackSources } from './track';
import type { ImportSource } from './workout';

/**
 * Runs, walks, hikes and rides brought in from files: GPX and TCX (read here, as text,
 * without a browser's XML parser so the rules run anywhere), FIT (read by fit-file-parser, MIT, in activityImport.ts;
 * `fromFit` here turns what it found into an activity), Strava's export (its activities.csv names each file) and
 * Garmin's (its FIT files). Pure: what came in becomes a `FoundActivity` with its points; `importPlan` says which are
 * new, which LiferOS has already and which aren't runs, walks, hikes or rides; the track is LiferOS's own (track.ts).
 * And the other way: an activity as GPX, for any other app.
 */

export interface FoundActivity {
  /** The file it came from (in an archive, the file inside it). */
  file: string;
  source: Exclude<ImportSource, 'strong' | 'hevy' | 'csv'>;
  /** What tells it apart where it came from (Strava's activity id, the file and its start). */
  ref: string;
  /** What it was, when it's a run, walk, hike or ride; null otherwise (a swim, a ski). */
  sport: Sport | null;
  /** As the file says it ("running", "Trail Run"). */
  kind: string;
  title?: string;
  notes?: string;
  /** Its gear as the other app named it (Strava's "Activity Gear"). */
  gear?: string;
  /** When it started (ISO). */
  start: string;
  /** Seconds it lasted, start to end. */
  elapsedS: number;
  points: TrackPoint[];
  pauses: [number, number][];
  laps: number[];
  from: TrackSources;
  indoor: boolean;
  /** What the file says it came to, for one with no points (a manual entry). */
  totals?: { distanceM?: number; movingS?: number };
}

// ---- Sports ------------------------------------------------------------------------------------------------------------------

const SPORT_WORDS: [RegExp, Sport][] = [
  [/(^|[^a-z])(walk|walking)([^a-z]|$)/i, 'walk'],
  [/hik/i, 'hike'],
  [/(ride|bik|cycl|velo)/i, 'ride'],
  [/(run|jog|treadmill)/i, 'run'],
  // On the clock (Strava's Weight Training, Yoga, Rowing… and what watches call them).
  [/(weight|strength|lifting)/i, 'strength'],
  [/(hiit|interval|circuit|crossfit|bootcamp|functional)/i, 'intervals'],
  [/(yoga|pilates|stretch|mobility)/i, 'yoga'],
  [/swim/i, 'swim'],
  [/(rowing|rower|elliptical|stair|ski ?erg|cross.?trainer)/i, 'cardio'],
  [/(tennis|soccer|football|basket|climb|boulder|martial|boxing|danc|golf|padel|squash|badminton|volley|hockey|rugby|handball)/i, 'sport'],
  [/workout/i, 'other'],
];

/** A sport from what a file or another app calls it ("Trail Run", "cycling", "9"), or null. */
export function sportFrom(kind: string | undefined | null): Sport | null {
  const k = String(kind ?? '').trim();
  if (!k) return null;
  // Strava's GPX writes its own type numbers.
  const strava: Record<string, Sport> = { '1': 'ride', '9': 'run', '10': 'walk', '4': 'hike' };
  if (/^\d+$/.test(k)) return strava[k] ?? null;
  for (const [re, sport] of SPORT_WORDS) if (re.test(k)) return sport;
  return null;
}

const indoorWords = (kind: string) => /(treadmill|indoor|virtual|trainer|stationary)/i.test(kind);

// ---- Reading XML as text ---------------------------------------------------------------------------------------------------

const unescape = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&amp;/g, '&').trim();
/** The text of the first element with this local name (any namespace prefix). */
function tag(xml: string, name: string): string | undefined {
  const m = new RegExp(`<(?:[\\w-]+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>`, 'i').exec(xml);
  return m ? unescape(m[1]) : undefined;
}
/** Every element with this local name, whole. */
function blocks(xml: string, name: string): string[] {
  const out: string[] = [];
  const re = new RegExp(`<(?:[\\w-]+:)?${name}(?:\\s[^>]*)?(?:/>|>[\\s\\S]*?</(?:[\\w-]+:)?${name}>)`, 'gi');
  for (const m of xml.matchAll(re)) out.push(m[0]);
  return out;
}
const attr = (block: string, name: string): string | undefined => new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, 'i').exec(block)?.[1];
const num = (s: string | undefined): number | undefined => {
  if (s === undefined || s.trim() === '') return undefined;
  const v = Number(s);
  return Number.isFinite(v) ? v : undefined;
};

// ---- Points ------------------------------------------------------------------------------------------------------------------

interface RawPoint {
  time: number;
  lat?: number;
  lng?: number;
  alt?: number;
  hr?: number;
  cad?: number;
  pw?: number;
  d?: number;
}

/** A gap in the points of at least this long is a pause (a watch on auto-pause records nothing). */
export const PAUSE_GAP_S = 30;

/** Points sorted, checked and made relative to the start; gaps become pauses; very long ones are thinned to fit. */
function pointsFrom(raw: RawPoint[], segmentStarts: number[] = []): { start: number; points: TrackPoint[]; pauses: [number, number][]; from: TrackSources } | null {
  const good = raw
    .filter((p) => Number.isFinite(p.time))
    .filter((p) => (p.lat === undefined) === (p.lng === undefined))
    .filter((p) => p.lat === undefined || (Math.abs(p.lat) <= 90 && Math.abs(p.lng!) <= 180 && !(p.lat === 0 && p.lng === 0)))
    .sort((a, b) => a.time - b.time);
  const all: RawPoint[] = [];
  for (const p of good) if (!all.length || p.time - all[all.length - 1].time >= 0.5) all.push(p);
  // A track is outdoors with a position at every point, or indoors with none: a watch's first seconds before GPS
  // found itself (or a tunnel) are left out of an outdoor one, and a few stray positions out of an indoor one.
  const placed = all.filter((p) => p.lat !== undefined).length;
  const unique = placed >= 2 && placed >= all.length / 2 ? all.filter((p) => p.lat !== undefined) : all.map((p) => ({ ...p, lat: undefined, lng: undefined }));
  if (unique.length < 2) return null;
  const start = unique[0].time;
  // A watch's file at a point a second can be long; LiferOS keeps up to TRACK_MAX_POINTS.
  const step = Math.ceil(unique.length / TRACK_MAX_POINTS);
  const kept = step > 1 ? unique.filter((_, i) => i % step === 0 || i === unique.length - 1) : unique;
  const points: TrackPoint[] = kept.map((p) => {
    const out: TrackPoint = { t: Math.round((p.time - start) * 10) / 10 };
    if (p.lat !== undefined) {
      out.lat = p.lat;
      out.lng = p.lng;
    }
    if (p.alt !== undefined && p.alt > -500 && p.alt < 9000) out.alt = p.alt;
    if (p.hr !== undefined && p.hr >= 25 && p.hr <= 250) out.hr = Math.round(p.hr);
    if (p.cad !== undefined && p.cad > 0 && p.cad < 400) out.cad = Math.round(p.cad);
    if (p.pw !== undefined && p.pw >= 0 && p.pw < 3000) out.pw = Math.round(p.pw);
    if (p.d !== undefined && p.d >= 0) out.d = p.d;
    return out;
  });
  // Pauses: the gaps, and a new segment's start (GPX's trkseg).
  const pauses: [number, number][] = [];
  const segAt = new Set(segmentStarts.map((s) => Math.round((s - start) * 10) / 10));
  for (let i = 1; i < points.length; i++) {
    const gap = points[i].t - points[i - 1].t;
    if (gap >= PAUSE_GAP_S || (segAt.has(points[i].t) && gap >= 2)) pauses.push([points[i - 1].t, points[i].t]);
  }
  const has = (k: keyof TrackPoint) => points.some((p) => p[k] !== undefined);
  const from: TrackSources = {};
  if (has('hr')) from.hr = 'file';
  if (has('cad')) from.cad = 'file';
  if (has('pw')) from.pw = 'file';
  if (has('alt')) from.alt = 'file';
  if (has('d') && !has('lat')) from.d = 'file';
  // Indoors there's only a distance stream; outdoors the positions carry the distance.
  if (has('lat')) for (const p of points) delete p.d;
  return { start, points, pauses, from };
}

const ms = (iso: string | undefined) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t / 1000 : NaN;
};

// ---- GPX ---------------------------------------------------------------------------------------------------------------------

/** A GPX file's tracks (each `trk` an activity). */
export function parseGpx(text: string, file: string, source: FoundActivity['source'] = 'gpx'): FoundActivity[] {
  const out: FoundActivity[] = [];
  const meta = tag(text, 'metadata');
  for (const trk of blocks(text, 'trk')) {
    const raw: RawPoint[] = [];
    const segmentStarts: number[] = [];
    for (const seg of blocks(trk, 'trkseg')) {
      let first = true;
      for (const pt of blocks(seg, 'trkpt')) {
        const time = ms(tag(pt, 'time'));
        if (first && Number.isFinite(time)) {
          segmentStarts.push(time);
          first = false;
        }
        raw.push({ time, lat: num(attr(pt, 'lat')), lng: num(attr(pt, 'lon')), alt: num(tag(pt, 'ele')), hr: num(tag(pt, 'hr')), cad: num(tag(pt, 'cad')), pw: num(tag(pt, 'power') ?? tag(pt, 'PowerInWatts')) });
      }
    }
    const made = pointsFrom(raw, segmentStarts.slice(1));
    if (!made) continue;
    const kind = tag(trk, 'type') ?? '';
    const title = tag(trk, 'name') ?? (meta ? tag(meta, 'name') : undefined);
    const last = made.points[made.points.length - 1].t;
    out.push({
      file,
      source,
      ref: `${file}|${new Date(made.start * 1000).toISOString()}`,
      sport: sportFrom(kind) ?? sportFrom(title),
      kind: kind || title || '',
      ...(title ? { title: title.slice(0, 120) } : {}),
      ...(tag(trk, 'desc') ? { notes: tag(trk, 'desc')!.slice(0, 2000) } : {}),
      start: new Date(made.start * 1000).toISOString(),
      elapsedS: last,
      points: made.points,
      pauses: made.pauses,
      laps: [],
      from: made.from,
      indoor: !made.points.some((p) => p.lat !== undefined),
    });
  }
  return out;
}

// ---- TCX ---------------------------------------------------------------------------------------------------------------------

/** A TCX file's activities (Garmin's training format: laps of trackpoints). */
export function parseTcx(text: string, file: string, source: FoundActivity['source'] = 'tcx'): FoundActivity[] {
  const out: FoundActivity[] = [];
  for (const act of blocks(text, 'Activity')) {
    const raw: RawPoint[] = [];
    const lapEnds: number[] = [];
    const kind = attr(act, 'Sport') ?? '';
    for (const lap of blocks(act, 'Lap')) {
      let lastTime = NaN;
      for (const tp of blocks(lap, 'Trackpoint')) {
        const time = ms(tag(tp, 'Time'));
        const pos = tag(tp, 'Position');
        const hrBlock = tag(tp, 'HeartRateBpm');
        raw.push({
          time,
          lat: pos ? num(tag(pos, 'LatitudeDegrees')) : undefined,
          lng: pos ? num(tag(pos, 'LongitudeDegrees')) : undefined,
          alt: num(tag(tp, 'AltitudeMeters')),
          hr: hrBlock ? num(tag(hrBlock, 'Value')) : undefined,
          // A run's cadence is each leg's (RunCadence); twice it is steps a minute. A ride's is the pedals'.
          cad: num(tag(tp, 'RunCadence')) !== undefined ? num(tag(tp, 'RunCadence'))! * 2 : num(tag(tp, 'Cadence')),
          pw: num(tag(tp, 'Watts')),
          d: num(tag(tp, 'DistanceMeters')),
        });
        if (Number.isFinite(time)) lastTime = time;
      }
      if (Number.isFinite(lastTime)) lapEnds.push(lastTime);
    }
    const made = pointsFrom(raw);
    if (!made) continue;
    const id = tag(act, 'Id');
    const last = made.points[made.points.length - 1].t;
    out.push({
      file,
      source,
      ref: `${file}|${id ?? new Date(made.start * 1000).toISOString()}`,
      sport: sportFrom(kind),
      kind,
      ...(tag(act, 'Notes') ? { notes: tag(act, 'Notes')!.slice(0, 2000) } : {}),
      start: new Date(made.start * 1000).toISOString(),
      elapsedS: last,
      points: made.points,
      pauses: made.pauses,
      // Laps but the last (whose end is the activity's), as seconds from the start.
      laps: lapEnds.slice(0, -1).map((t) => Math.round((t - made.start) * 10) / 10).filter((t) => t > 0 && t < last),
      from: made.from,
      indoor: indoorWords(kind) || !made.points.some((p) => p.lat !== undefined),
    });
  }
  return out;
}

// ---- FIT (as fit-file-parser reads it) ---------------------------------------------------------------------------------------

/** What fit-file-parser's list mode gives (the fields LiferOS reads). */
export interface FitData {
  records?: { timestamp?: string | Date; position_lat?: number; position_long?: number; altitude?: number; enhanced_altitude?: number; heart_rate?: number; cadence?: number; fractional_cadence?: number; power?: number; distance?: number }[];
  sessions?: { start_time?: string | Date; timestamp?: string | Date; sport?: string; sub_sport?: string; total_distance?: number; total_timer_time?: number; total_elapsed_time?: number }[];
  laps?: { start_time?: string | Date; timestamp?: string | Date }[];
  events?: { timestamp?: string | Date; event?: string; event_type?: string }[];
  file_ids?: { time_created?: string | Date; serial_number?: number }[];
}

const when = (v: string | Date | undefined) => (v === undefined ? NaN : (v instanceof Date ? v.getTime() : Date.parse(v)) / 1000);

/** A FIT file's activity (a watch's or a bike computer's). Null when it isn't an activity with a time. */
export function fromFit(data: FitData, file: string, source: FoundActivity['source'] = 'fit'): FoundActivity | null {
  const session = data.sessions?.[0];
  const kind = [session?.sport, session?.sub_sport].filter((s) => s && s !== 'generic').join(' ');
  const sport = sportFrom(session?.sport) ?? sportFrom(session?.sub_sport);
  const run = sport === 'run' || sport === 'walk' || sport === 'hike';
  const raw: RawPoint[] = (data.records ?? []).map((r) => ({
    time: when(r.timestamp),
    lat: r.position_lat,
    lng: r.position_long,
    alt: r.enhanced_altitude ?? r.altitude,
    hr: r.heart_rate,
    // On foot FIT counts each leg's steps; twice it (and its half steps) is steps a minute.
    cad: r.cadence !== undefined ? (run ? (r.cadence + (r.fractional_cadence ?? 0)) * 2 : r.cadence) : undefined,
    pw: r.power,
    d: r.distance,
  }));
  const made = pointsFrom(raw);
  const start = made ? made.start : when(session?.start_time);
  if (!Number.isFinite(start)) return null;
  // The watch's own pauses (its timer stopped and started), where it wrote them.
  const pauses: [number, number][] = [];
  let stoppedAt: number | null = null;
  for (const e of [...(data.events ?? [])].sort((a, b) => when(a.timestamp) - when(b.timestamp))) {
    if (e.event !== 'timer') continue;
    const t = Math.round((when(e.timestamp) - start) * 10) / 10;
    if (/stop/.test(e.event_type ?? '')) stoppedAt = t;
    else if (e.event_type === 'start' && stoppedAt !== null) {
      if (t > stoppedAt) pauses.push([stoppedAt, t]);
      stoppedAt = null;
    }
  }
  const points = made?.points ?? [];
  const last = points.length ? points[points.length - 1].t : (session?.total_elapsed_time ?? 0);
  const laps = (data.laps ?? [])
    .map((l) => Math.round((when(l.timestamp) - start) * 10) / 10)
    .filter((t) => Number.isFinite(t) && t > 0 && t < last - 1);
  const serial = data.file_ids?.[0]?.serial_number;
  return {
    file,
    source,
    ref: `fit|${serial ?? ''}|${new Date(start * 1000).toISOString()}`,
    sport,
    kind: kind || 'activity',
    start: new Date(start * 1000).toISOString(),
    elapsedS: Math.max(last, session?.total_elapsed_time ?? 0),
    points,
    pauses: pauses.length ? pauses : (made?.pauses ?? []),
    laps,
    from: made?.from ?? {},
    indoor: /(treadmill|indoor|virtual|trainer)/i.test(kind) || !points.some((p) => p.lat !== undefined),
    ...(!points.length && session ? { totals: { distanceM: session.total_distance, movingS: session.total_timer_time } } : {}),
  };
}

// ---- Strava's export ---------------------------------------------------------------------------------------------------------

/** A row of Strava's activities.csv, as LiferOS reads it (by column name). */
export interface StravaRow {
  id: string;
  date: string;
  name: string;
  type: string;
  description: string;
  elapsedS?: number;
  movingS?: number;
  distanceM?: number;
  gear: string;
  filename: string;
}

/**
 * Strava's activities.csv (its export's list of every activity): the columns by name. It has two Distance columns (the
 * first in the person's unit, the second in metres) and two Elapsed Times; the later, exact ones win.
 */
export function stravaRows(table: string[][]): StravaRow[] {
  const [head, ...rows] = table;
  if (!head) return [];
  const names = head.map((h) => h.trim().toLowerCase());
  const col = (name: string, last = false) => (last ? names.lastIndexOf(name) : names.indexOf(name));
  const at = (row: string[], i: number) => (i >= 0 ? (row[i] ?? '').trim() : '');
  const idI = col('activity id');
  if (idI < 0) return [];
  return rows
    .filter((r) => at(r, idI))
    .map((r) => {
      const metres = num(at(r, col('distance', true)).replace(',', '.'));
      const firstDistance = num(at(r, col('distance')).replace(',', '.'));
      return {
        id: at(r, idI),
        date: at(r, col('activity date')),
        name: at(r, col('activity name')),
        type: at(r, col('activity type')),
        description: at(r, col('activity description')),
        elapsedS: num(at(r, col('elapsed time', true))),
        movingS: num(at(r, col('moving time'))),
        // Only one Distance column: Strava's is in km (or miles); two: the second is metres.
        distanceM: col('distance', true) !== col('distance') ? metres : firstDistance !== undefined ? firstDistance * 1000 : undefined,
        gear: at(r, col('activity gear')),
        filename: at(r, col('filename')),
      };
    });
}

/** Strava's "Nov 30, 2026, 7:00:00 AM" (UTC), or an ISO time. */
export function stravaDate(text: string): string | null {
  const iso = Date.parse(text);
  if (/\d{4}-\d{2}-\d{2}T/.test(text) && Number.isFinite(iso)) return new Date(iso).toISOString();
  const m = /^([A-Za-z]{3})\w*\s+(\d{1,2}),?\s+(\d{4}),?\s+(\d{1,2}):(\d{2}):(\d{2})\s*([AP]M)?$/i.exec(text.trim());
  if (!m) return Number.isFinite(iso) ? new Date(iso).toISOString() : null;
  const month = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m[1].toLowerCase());
  if (month < 0) return null;
  let hour = Number(m[4]) % 12;
  if (m[7]?.toUpperCase() === 'PM') hour += 12;
  if (!m[7]) hour = Number(m[4]);
  return new Date(Date.UTC(Number(m[3]), month, Number(m[2]), hour, Number(m[5]), Number(m[6]))).toISOString();
}

/** What Strava's list says about an activity, laid over what its file says (its name, kind, words and gear). */
export function withStrava(found: FoundActivity | null, row: StravaRow): FoundActivity | null {
  const start = stravaDate(row.date);
  if (!found) {
    // No file: an activity typed into Strava. Its numbers, without a route.
    if (!start) return null;
    return {
      file: 'activities.csv',
      source: 'strava',
      ref: `strava|${row.id}`,
      sport: sportFrom(row.type),
      kind: row.type,
      ...(row.name ? { title: row.name.slice(0, 120) } : {}),
      ...(row.description ? { notes: row.description.slice(0, 2000) } : {}),
      ...(row.gear ? { gear: row.gear } : {}),
      start,
      elapsedS: row.elapsedS ?? row.movingS ?? 0,
      points: [],
      pauses: [],
      laps: [],
      from: {},
      indoor: indoorWords(row.type),
      totals: { distanceM: row.distanceM, movingS: row.movingS ?? row.elapsedS },
    };
  }
  return {
    ...found,
    source: 'strava',
    ref: `strava|${row.id}`,
    sport: sportFrom(row.type) ?? found.sport,
    kind: row.type || found.kind,
    ...(row.name ? { title: row.name.slice(0, 120) } : {}),
    ...(row.description ? { notes: row.description.slice(0, 2000) } : {}),
    ...(row.gear ? { gear: row.gear } : {}),
    indoor: found.indoor || indoorWords(row.type),
  };
}

// ---- What comes in ---------------------------------------------------------------------------------------------------------

/** A stable id from where it came from: the same file brought in twice adds nothing (FNV-1a, 64 bits as two halves). */
export function importedActivityId(found: Pick<FoundActivity, 'source' | 'ref' | 'start'>): string {
  const text = `${found.source}|${found.ref}|${found.start}`;
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
  }
  return `workout-imp-${a.toString(36)}${b.toString(36)}`;
}

/** Its track (LiferOS's own), or null when it has no points. */
export function trackOfFound(found: FoundActivity, id: string): Track | null {
  if (found.points.length < 2) return null;
  return encodeTrack({ id, start: found.start, pauses: found.pauses, laps: found.laps, from: found.from }, found.points);
}

export type ImportStatus = 'new' | 'same' | 'other';

export interface PlannedImport {
  found: FoundActivity;
  id: string;
  status: ImportStatus;
  /** Why it's left out ("you have it already: …", "a swim"). */
  why?: string;
}

/**
 * Which are new: one LiferOS has already (the same id, or an activity starting within 3 minutes of it), and one that
 * isn't a run, walk, hike or ride, are left out (the person can still pick a sport for the other).
 */
export function importPlan(found: readonly FoundActivity[], existing: readonly { id: string; startedAt: string; title: string; day: string; activity?: unknown }[]): PlannedImport[] {
  const starts = existing.filter((w) => w.activity).map((w) => ({ w, t: Date.parse(w.startedAt) }));
  const seen = new Set<string>();
  const picked: number[] = [];
  return [...found]
    .sort((a, b) => b.start.localeCompare(a.start))
    .map((f) => {
      const id = importedActivityId(f);
      const t = Date.parse(f.start);
      const same = existing.find((w) => w.id === id) ?? starts.find((s) => Math.abs(s.t - t) <= 3 * 60_000)?.w;
      if (same) return { found: f, id, status: 'same' as const, why: `You have it already: “${same.title}” on ${same.day}.` };
      // The same activity twice in what was picked (a watch's FIT file and Garmin's export of it): once.
      if (seen.has(id) || (f.sport && picked.some((p) => Math.abs(p - t) <= 3 * 60_000))) return { found: f, id, status: 'same' as const, why: 'It’s in what you picked twice.' };
      seen.add(id);
      if (f.sport) picked.push(t);
      if (!f.sport) return { found: f, id, status: 'other' as const, why: `It’s ${f.kind ? `“${f.kind}”` : 'something else'}, not a kind of workout LiferOS knows.` };
      return { found: f, id, status: 'new' as const };
    });
}

// ---- And out: GPX ----------------------------------------------------------------------------------------------------------

const escapeXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const GPX_TYPE: Record<Sport, string> = { run: 'running', walk: 'walking', hike: 'hiking', ride: 'cycling', strength: 'strength_training', intervals: 'hiit', yoga: 'yoga', swim: 'swimming', sport: 'sport', cardio: 'fitness_equipment', other: 'training' };

/** An activity's track as GPX 1.1 (with heart rate, cadence and power as Garmin's extension writes them). */
export function trackAsGpx(track: Track, title: string, sport: Sport): string | null {
  const points = decodeTrack(track);
  if (!points || !points.some((p) => p.lat !== undefined)) return null;
  const start = Date.parse(track.start);
  const pts = points
    .filter((p) => p.lat !== undefined)
    .map((p) => {
      const ext = [p.hr !== undefined ? `<gpxtpx:hr>${p.hr}</gpxtpx:hr>` : '', p.cad !== undefined ? `<gpxtpx:cad>${p.cad}</gpxtpx:cad>` : ''].join('');
      return `      <trkpt lat="${p.lat!.toFixed(7)}" lon="${p.lng!.toFixed(7)}">${p.alt !== undefined ? `<ele>${p.alt.toFixed(1)}</ele>` : ''}<time>${new Date(start + p.t * 1000).toISOString()}</time>${ext || p.pw !== undefined ? `<extensions>${p.pw !== undefined ? `<power>${p.pw}</power>` : ''}${ext ? `<gpxtpx:TrackPointExtension>${ext}</gpxtpx:TrackPointExtension>` : ''}</extensions>` : ''}</trkpt>`;
    });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="LiferOS" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">',
    `  <metadata><name>${escapeXml(title)}</name><time>${new Date(start).toISOString()}</time></metadata>`,
    `  <trk><name>${escapeXml(title)}</name><type>${GPX_TYPE[sport]}</type><trkseg>`,
    ...pts,
    '  </trkseg></trk>',
    '</gpx>',
    '',
  ].join('\n');
}

// ---- A watch's readings (Health Connect) -------------------------------------------------------------------------------------

/** Readings by time (seconds from `start`), as the phone reads them from Health Connect. */
export interface Samples {
  start: string;
  hr?: [number, number][];
  cad?: [number, number][];
  pw?: [number, number][];
}

const SAMPLE_LIMITS = { hr: [25, 250], cad: [1, 400], pw: [0, 3000] } as const;

/** Readings as sent (never trusted): sorted, in range, at most a day of them. */
export function cleanSamples(value: unknown): Samples | null {
  const v = value as Partial<Samples> | null;
  if (!v || typeof v !== 'object' || typeof v.start !== 'string' || !Number.isFinite(Date.parse(v.start))) return null;
  const out: Samples = { start: new Date(Date.parse(v.start)).toISOString() };
  for (const key of ['hr', 'cad', 'pw'] as const) {
    const list = v[key];
    if (!Array.isArray(list)) continue;
    const [lo, hi] = SAMPLE_LIMITS[key];
    const kept = list
      .filter((p): p is [number, number] => Array.isArray(p) && p.length === 2 && p.every((x) => typeof x === 'number' && Number.isFinite(x)) && p[0] >= 0 && p[0] <= 86_400 && p[1] >= lo && p[1] <= hi)
      .sort((a, b) => a[0] - b[0])
      .slice(0, 100_000);
    if (kept.length) out[key] = kept;
  }
  return out.hr || out.cad || out.pw ? out : null;
}

/**
 * A watch's readings laid on a track's points: each point gets the nearest reading within 5 s. Only a stream the
 * points have none of is added (a strap's heart rate is never mixed with a watch's). Answers what was added.
 */
export function withSamples(points: readonly TrackPoint[], trackStart: string, samples: Samples): { points: TrackPoint[]; added: ('hr' | 'cad' | 'pw')[] } {
  const offset = (Date.parse(samples.start) - Date.parse(trackStart)) / 1000;
  const out = points.map((p) => ({ ...p }));
  const added: ('hr' | 'cad' | 'pw')[] = [];
  for (const key of ['hr', 'cad', 'pw'] as const) {
    const list = samples[key];
    if (!list?.length || points.some((p) => p[key] !== undefined)) continue;
    let j = 0;
    let filled = 0;
    for (const p of out) {
      const at = p.t - offset;
      while (j + 1 < list.length && Math.abs(list[j + 1][0] - at) <= Math.abs(list[j][0] - at)) j += 1;
      if (Math.abs(list[j][0] - at) <= 5) {
        p[key] = Math.round(list[j][1]);
        filled += 1;
      }
    }
    // Readings for less than a tenth of it are someone else's activity, not this one.
    if (filled >= out.length * 0.1) added.push(key);
    else for (const p of out) delete p[key];
  }
  return { points: out, added };
}
