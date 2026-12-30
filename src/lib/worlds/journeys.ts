import { clampParts, toHours, type DateParts, type WorldCalendar } from './calendar';
import { distance, ringCentre, ringOf, type WorldMap, type XY } from './maps';
import { TYPE_COLORS, type TravelSpeed, type TypeColor } from './model';
import { CELL, smoothLine } from './paint';
import type { Timeline } from './timelines';
import { pinsById, routeBetween, routeKindOf, unwrapAlong, wayAlongRoutes, wrapWidth, lineLength, type RouteKind } from './routes';

/**
 * Journeys: a card's way across the world's maps (a character, a ship, an
 * army). A journey is its stops, in order, each on a map (a pin there or any point) with an optional date on the
 * world's calendar (written, or a timeline event's); between each two is a leg with its way of travelling (the
 * world's speeds) that goes straight or follows a river or road painted on the map. From those come each leg's
 * length and time, when the traveller is expected where, what doesn't add up, and where the marker is as the
 * journey plays back. Pure: the map stage, the card's page, the timeline and agents share it.
 */

export interface JourneyStop {
  id: string;
  mapId: string;
  x: number;
  y: number;
  /** The pin it's at (its name is the pin's). */
  pinId?: string;
  name?: string;
  /** When they're there, on the world's calendar. */
  when?: DateParts;
  /** Or when a timeline's event is (the date follows the event). */
  event?: { timelineId: string; eventId: string };
  /** How long they stay before going on. */
  waitHours?: number;
  note?: string;
}

export interface JourneyLeg {
  /** A travel speed's id (the world's). */
  way: string;
  /** What the leg follows when both stops are on one map: a line painted on it (a road, a river); `lanes`, the shortest way along the map's routes from pin to pin; or `route:<id>`, one route. */
  lineId?: string;
}

export interface Journey {
  id: string;
  worldId: string;
  kind: 'journey';
  name: string;
  /** Whose journey it is. */
  cardId?: string;
  color: TypeColor;
  stops: JourneyStop[];
  /** legs[i] goes from stops[i] to stops[i + 1]. */
  legs: JourneyLeg[];
  /** The timeline whose lanes show its stops. */
  timelineId?: string;
  hidden?: boolean;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  by?: string;
}

export const JOURNEY_LIMITS = { name: 120, stops: 300, note: 500, journeys: 500 } as const;

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\u0000/g, '').trim().slice(0, max) : '');
const isId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,80}$/.test(v);
const iso = (v: unknown, fallback: string) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : fallback);
const r2 = (n: number) => Math.round(n * 100) / 100;

function cleanParts(raw: unknown): DateParts | undefined {
  const r = raw as Record<string, unknown>;
  if (!r || typeof r !== 'object' || typeof r.y !== 'number' || !Number.isFinite(r.y)) return undefined;
  const int = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.round(v)) : undefined);
  const out: DateParts = { y: Math.round(r.y) };
  if (int(r.m) !== undefined) out.m = int(r.m);
  if (out.m !== undefined && int(r.d) !== undefined) out.d = int(r.d);
  if (out.d !== undefined && int(r.h) !== undefined) out.h = int(r.h);
  return out;
}

export function cleanJourney(raw: unknown): Journey | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!isId(r.id) || !isId(r.worldId)) return null;
  const now = new Date().toISOString();
  const stops: JourneyStop[] = [];
  const ids = new Set<string>();
  for (const s of Array.isArray(r.stops) ? r.stops : []) {
    const ss = s as Record<string, unknown>;
    if (!isId(ss?.id) || ids.has(ss.id) || !isId(ss.mapId) || typeof ss.x !== 'number' || typeof ss.y !== 'number' || !Number.isFinite(ss.x) || !Number.isFinite(ss.y)) continue;
    ids.add(ss.id);
    const ev = ss.event as Record<string, unknown> | undefined;
    const wait = typeof ss.waitHours === 'number' && Number.isFinite(ss.waitHours) ? Math.min(1e7, Math.max(0, ss.waitHours)) : 0;
    stops.push({
      id: ss.id,
      mapId: ss.mapId,
      x: r2(ss.x),
      y: r2(ss.y),
      ...(isId(ss.pinId) ? { pinId: ss.pinId } : {}),
      ...(str(ss.name, 120) ? { name: str(ss.name, 120) } : {}),
      ...(ev && isId(ev.timelineId) && isId(ev.eventId) ? { event: { timelineId: ev.timelineId, eventId: ev.eventId } } : cleanParts(ss.when) ? { when: cleanParts(ss.when)! } : {}),
      ...(wait ? { waitHours: r2(wait) } : {}),
      ...(str(ss.note, JOURNEY_LIMITS.note) ? { note: str(ss.note, JOURNEY_LIMITS.note) } : {}),
    });
  }
  const kept = stops.slice(0, JOURNEY_LIMITS.stops);
  const rawLegs = Array.isArray(r.legs) ? r.legs : [];
  const legs: JourneyLeg[] = [];
  for (let i = 0; i < Math.max(0, kept.length - 1); i += 1) {
    const l = (rawLegs[i] ?? {}) as Record<string, unknown>;
    legs.push({ way: isId(l.way) ? l.way : 'foot', ...(isId(l.lineId) ? { lineId: l.lineId } : {}) });
  }
  return {
    id: r.id,
    worldId: r.worldId,
    kind: 'journey',
    name: str(r.name, JOURNEY_LIMITS.name) || 'A journey',
    ...(isId(r.cardId) ? { cardId: r.cardId } : {}),
    color: TYPE_COLORS.includes(r.color as TypeColor) ? (r.color as TypeColor) : 'rose',
    stops: kept,
    legs,
    ...(isId(r.timelineId) ? { timelineId: r.timelineId } : {}),
    ...(r.hidden === true ? { hidden: true } : {}),
    createdAt: iso(r.createdAt, now),
    createdBy: str(r.createdBy, 80),
    updatedAt: iso(r.updatedAt, now),
    updatedBy: str(r.updatedBy, 80),
    ...(str(r.by, 80) ? { by: str(r.by, 80) } : {}),
  };
}

let seq = 0;
export const journeyPartId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${(seq++ % 1296).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export function newJourney(input: { id: string; worldId: string; name: string; cardId?: string; color?: TypeColor; by: string; at: string }): Journey {
  return { id: input.id, worldId: input.worldId, kind: 'journey', name: input.name, ...(input.cardId ? { cardId: input.cardId } : {}), color: input.color ?? 'rose', stops: [], legs: [], createdAt: input.at, createdBy: input.by, updatedAt: input.at, updatedBy: input.by };
}

/** A stop put in at `index` (the end without one); the leg into it takes the way of the leg before (or the first speed). */
export function addStop(j: Journey, stop: JourneyStop, index = j.stops.length, way?: string): Journey {
  const at = Math.max(0, Math.min(j.stops.length, index));
  const stops = [...j.stops.slice(0, at), stop, ...j.stops.slice(at)];
  if (stops.length < 2) return { ...j, stops, legs: [] };
  const like = way ?? j.legs[Math.max(0, at - 1)]?.way ?? j.legs[0]?.way ?? 'foot';
  const legs = [...j.legs];
  // The leg that went from stop at-1 to stop at now ends at the new stop; one more goes on from it.
  if (at === 0) legs.unshift({ way: like });
  else if (at >= j.stops.length) legs.push({ way: like });
  else legs.splice(at, 0, { way: legs[at - 1]?.way ?? like });
  return { ...j, stops, legs: legs.slice(0, stops.length - 1) };
}

/** A stop taken out; the legs on either side become one (keeping the way of the one before). */
export function removeStop(j: Journey, index: number): Journey {
  if (index < 0 || index >= j.stops.length) return j;
  const stops = j.stops.filter((_, i) => i !== index);
  const legs = [...j.legs];
  if (index === 0) legs.shift();
  else legs.splice(index, 1);
  return { ...j, stops, legs: legs.slice(0, Math.max(0, stops.length - 1)) };
}

/** A stop moved one place earlier or later in the journey (legs stay with their place in the order). */
export function moveStop(j: Journey, index: number, by: -1 | 1): Journey {
  const to = index + by;
  if (to < 0 || to >= j.stops.length) return j;
  const stops = [...j.stops];
  [stops[index], stops[to]] = [stops[to]!, stops[index]!];
  return { ...j, stops };
}

// ---- Where a stop is, and its name ----

export interface JourneyWorld {
  mapsById: ReadonlyMap<string, WorldMap>;
  maps: readonly WorldMap[];
  cardName: (id: string) => string | undefined;
  timelinesById?: ReadonlyMap<string, Timeline>;
  calendar: WorldCalendar;
  speeds: readonly TravelSpeed[];
  /** The world's own kinds of route (their speeds time legs along them). */
  routeKinds?: readonly RouteKind[];
}

export function stopName(stop: JourneyStop, w: Pick<JourneyWorld, 'mapsById' | 'cardName'>, index: number): string {
  if (stop.name) return stop.name;
  const pin = stop.pinId ? w.mapsById.get(stop.mapId)?.pins.find((p) => p.id === stop.pinId) : undefined;
  const named = pin ? (pin.cardId ? w.cardName(pin.cardId) : undefined) ?? pin.name ?? (pin.mapId ? w.mapsById.get(pin.mapId)?.name : undefined) : undefined;
  return named ?? `Stop ${index + 1}`;
}

/** A stop's place now: on its pin when it's at one (the pin may have moved), else where it was put. */
export function stopAt(stop: JourneyStop, mapsById: ReadonlyMap<string, WorldMap>): XY {
  const pin = stop.pinId ? mapsById.get(stop.mapId)?.pins.find((p) => p.id === stop.pinId) : undefined;
  return pin ? { x: pin.x, y: pin.y } : { x: stop.x, y: stop.y };
}

/** A stop's date in hours on the world's calendar: its own, or its event's. */
export function stopHours(stop: JourneyStop, w: Pick<JourneyWorld, 'calendar' | 'timelinesById'>): number | undefined {
  if (stop.event) {
    const ev = w.timelinesById?.get(stop.event.timelineId)?.events.find((e) => e.id === stop.event!.eventId);
    return ev ? toHours(w.calendar, clampParts(w.calendar, ev.at)) : undefined;
  }
  return stop.when ? toHours(w.calendar, clampParts(w.calendar, stop.when)) : undefined;
}

// ---- A leg's way across the maps ----

/** The part of a polyline between the points nearest to a and b, in its own order from a to b. */
export function alongLine(line: XY[], a: XY, b: XY): XY[] {
  if (line.length < 2) return [a, b];
  const project = (p: XY) => {
    let best = { i: 0, t: 0, d: Infinity };
    for (let i = 1; i < line.length; i += 1) {
      const u = line[i - 1]!;
      const v = line[i]!;
      const len2 = (v.x - u.x) ** 2 + (v.y - u.y) ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((p.x - u.x) * (v.x - u.x) + (p.y - u.y) * (v.y - u.y)) / len2));
      const d = Math.hypot(p.x - (u.x + t * (v.x - u.x)), p.y - (u.y + t * (v.y - u.y)));
      if (d < best.d) best = { i, t, d };
    }
    return best;
  };
  const pa = project(a);
  const pb = project(b);
  const at = (q: { i: number; t: number }) => ({ x: line[q.i - 1]!.x + q.t * (line[q.i]!.x - line[q.i - 1]!.x), y: line[q.i - 1]!.y + q.t * (line[q.i]!.y - line[q.i - 1]!.y) });
  const forward = pa.i < pb.i || (pa.i === pb.i && pa.t <= pb.t);
  const [s, e] = forward ? [pa, pb] : [pb, pa];
  const mid: XY[] = [];
  for (let k = s.i; k < e.i; k += 1) mid.push(line[k]!);
  const path = [at(s), ...mid, at(e)];
  if (!forward) path.reverse();
  // From the stop to the line and from the line to the next stop.
  return [a, ...path, b];
}

/** A painted map's line in the picture's pixels. */
export function paintedLine(map: WorldMap, lineId: string): XY[] | null {
  const line = map.painted?.lines.find((l) => l.id === lineId);
  if (!line || !map.painted) return null;
  const k = map.picture.width / (map.painted.cols * CELL);
  return smoothLine(line.points.map(([x, y]) => [x * k, y * k]), 2).map(([x, y]) => ({ x, y }));
}

export interface LegWay {
  /** Where it's drawn: one or two maps (a leg into a map inside this one is drawn to the way in). */
  parts: { mapId: string; points: XY[] }[];
  /** How long it is, when the maps it's on have scales. */
  km?: number;
  /** It goes into or out of another map: the map at its other end. */
  crosses?: string;
  /** Along routes: each stretch's length and, when its kind has one, its speed. */
  along?: { km: number; kmPerDay?: number; kind: string }[];
}

const pathLength = (pts: XY[]) => pts.reduce((s, p, i) => (i ? s + distance(pts[i - 1]!, p) : 0), 0);
const kmOn = (map: WorldMap | undefined, px: number) => (map?.scale ? px * map.scale.kmPerPx : undefined);

/** Where a map leads into another (a pin or a region that goes into it): its point on the outer map. */
function wayInto(outer: WorldMap, innerId: string): XY | null {
  const pin = outer.pins.find((p) => p.mapId === innerId);
  if (pin) return { x: pin.x, y: pin.y };
  const region = outer.regions.find((g) => g.mapId === innerId);
  return region ? ringCentre(ringOf(outer, region)) : null;
}

/** A leg that follows the lanes between its stops' pins. */
export const LANES = 'lanes';

/** A leg's way: its path on its map (straight, along a painted line, or along the lanes), or across into a map inside the other. */
export function legWay(j: Journey, index: number, w: Pick<JourneyWorld, 'mapsById' | 'maps' | 'routeKinds'>): LegWay {
  const a = j.stops[index]!;
  const b = j.stops[index + 1]!;
  const pa = stopAt(a, w.mapsById);
  const pb = stopAt(b, w.mapsById);
  const leg = j.legs[index];
  if (a.mapId === b.mapId) {
    const map = w.mapsById.get(a.mapId);
    const own = w.routeKinds ?? [];
    // Along routes between the stops' pins: one route, or the shortest way along all of them.
    if (map && a.pinId && b.pinId && (leg?.lineId === LANES || leg?.lineId?.startsWith('route:'))) {
      const pins = pinsById(map.pins);
      let steps: { points: XY[]; kind: string }[] | null = null;
      if (leg.lineId === LANES) steps = wayAlongRoutes(map, a.pinId, b.pinId, own);
      else {
        const route = (map.lanes ?? []).find((r) => `route:${r.id}` === leg.lineId);
        const pts = route ? routeBetween(route, a.pinId, b.pinId, pins, own, wrapWidth(map)) : null;
        steps = route && pts ? [{ points: pts, kind: route.kind }] : null;
      }
      if (steps && steps.length) {
        const points = steps.flatMap((st, i) => (i ? st.points.slice(1) : st.points));
        const along = map.scale ? steps.map((st) => ({ km: lineLength(st.points) * map.scale!.kmPerPx, kind: st.kind, ...(routeKindOf(st.kind, own).kmPerDay ? { kmPerDay: routeKindOf(st.kind, own).kmPerDay } : {}) })) : undefined;
        return { parts: [{ mapId: a.mapId, points }], km: kmOn(map, pathLength(points)), ...(along ? { along } : {}) };
      }
    }
    const line = leg?.lineId && map && !leg.lineId.startsWith('route:') && leg.lineId !== LANES ? paintedLine(map, leg.lineId) : null;
    // Straight across a planet, the short way round.
    const points = line ? alongLine(line, pa, pb) : unwrapAlong([pa, pb], map ? wrapWidth(map) : 0);
    return { parts: [{ mapId: a.mapId, points }], km: kmOn(map, pathLength(points)) };
  }
  // Into a map inside this one, or out to the map this one is inside: measured on the outer map, to the way in.
  const ma = w.mapsById.get(a.mapId);
  const mb = w.mapsById.get(b.mapId);
  const intoB = ma ? wayInto(ma, b.mapId) : null;
  if (ma && intoB) return { parts: [{ mapId: a.mapId, points: [pa, intoB] }], km: kmOn(ma, distance(pa, intoB)), crosses: b.mapId };
  const intoA = mb ? wayInto(mb, a.mapId) : null;
  if (mb && intoA) return { parts: [{ mapId: b.mapId, points: [intoA, pb] }], km: kmOn(mb, distance(intoA, pb)), crosses: a.mapId };
  // Two maps that don't lead into each other: neither length nor path is known.
  return { parts: [], crosses: b.mapId };
}

// ---- When, and what doesn't add up ----

export interface StopTiming {
  /** Hours on the world's calendar: the date given (its own, or its event's), and when they'd arrive by the legs before. */
  given?: number;
  expected?: number;
  /** When they set off again (arrival plus the wait), if known. */
  leaves?: number;
}

export interface LegTiming {
  km?: number;
  /** Days on the way at its speed (undefined without a length). */
  days?: number;
  way?: TravelSpeed;
  /** The kinds of route that set its speed, when the leg follows routes that have one (a railway, a flight path). */
  by?: string;
}

export interface JourneyProblem {
  /** The stop it's about. */
  index: number;
  kind: 'before' | 'fast' | 'distance';
  says: string;
}

export interface JourneyTimes {
  stops: StopTiming[];
  legs: LegTiming[];
  km: number;
  /** Days travelling, and days waiting. */
  travelDays: number;
  waitDays: number;
  /** Some legs have no length (no scale, or between maps that don't lead into each other). */
  unmeasured: number;
  /** From the first date known to the last one (given or expected), in hours. */
  span?: number;
  problems: JourneyProblem[];
}

export function journeyTimes(j: Journey, w: JourneyWorld, names = (i: number) => stopName(j.stops[i]!, w, i)): JourneyTimes {
  const perDay = w.calendar.hoursPerDay;
  const legs: LegTiming[] = j.legs.map((leg, i) => {
    const way = w.speeds.find((s) => s.id === leg.way) ?? w.speeds[0];
    const lw = legWay(j, i, w);
    const km = lw.km;
    // Along routes whose kinds have a speed, those stretches go at it; the rest at the leg's way.
    const timed = lw.along?.some((s) => s.kmPerDay) && way ? lw.along.reduce((d, s) => d + s.km / (s.kmPerDay ?? way.kmPerDay), 0) : undefined;
    const by = lw.along?.some((s) => s.kmPerDay) ? [...new Set(lw.along.filter((s) => s.kmPerDay).map((s) => routeKindOf(s.kind, w.routeKinds ?? []).name.toLowerCase()))].join(' and ') : undefined;
    return { ...(km !== undefined ? { km } : {}), ...(km !== undefined && way ? { days: timed ?? km / way.kmPerDay } : {}), ...(way ? { way } : {}), ...(by ? { by } : {}) };
  });
  const stops: StopTiming[] = [];
  const problems: JourneyProblem[] = [];
  let lastGiven: { index: number; hours: number } | null = null;
  j.stops.forEach((s, i) => {
    const given = stopHours(s, w);
    const prev = stops[i - 1];
    const leg = legs[i - 1];
    const expected = i > 0 && prev?.leaves !== undefined && leg?.days !== undefined ? prev.leaves + leg.days * perDay : undefined;
    const arrival = given ?? expected;
    const timing: StopTiming = { ...(given !== undefined ? { given } : {}), ...(expected !== undefined ? { expected } : {}), ...(arrival !== undefined ? { leaves: arrival + (s.waitHours ?? 0) } : {}) };
    stops.push(timing);
    if (given !== undefined && lastGiven && given < lastGiven.hours) problems.push({ index: i, kind: 'before', says: `${names(i)} is dated before ${names(lastGiven.index)}, which comes earlier in the journey.` });
    else if (given !== undefined && expected !== undefined && given < expected - perDay * 0.05 && leg?.way) {
      const had = Math.max(0, given - (prev?.leaves ?? given)) / perDay;
      problems.push({ index: i, kind: 'fast', says: `${names(i - 1)} to ${names(i)} is about ${Math.round(leg.km ?? 0).toLocaleString('en-GB')} km: ${leg.way.name.toLowerCase()}, that’s ${daysWords(leg.days ?? 0)}, but the dates leave ${daysWords(had)}.` });
    }
    if (given !== undefined) lastGiven = { index: i, hours: given };
  });
  legs.forEach((l, i) => {
    if (l.km === undefined) problems.push({ index: i + 1, kind: 'distance', says: `How far it is from ${names(i)} to ${names(i + 1)} isn’t known${w.mapsById.get(j.stops[i]!.mapId)?.scale ? ' (the maps don’t lead into each other)' : ' (the map has no scale yet)'}.` });
  });
  const known = stops.flatMap((s) => [s.given, s.expected]).filter((x): x is number => x !== undefined);
  return {
    stops,
    legs,
    km: legs.reduce((s, l) => s + (l.km ?? 0), 0),
    travelDays: legs.reduce((s, l) => s + (l.days ?? 0), 0),
    waitDays: j.stops.reduce((s, x) => s + (x.waitHours ?? 0), 0) / perDay,
    unmeasured: legs.filter((l) => l.km === undefined).length,
    ...(known.length >= 2 ? { span: Math.max(...known) - Math.min(...known) } : {}),
    problems,
  };
}

export function daysWords(days: number): string {
  if (days < 1 / 24) return 'under an hour';
  if (days < 1) {
    const h = Math.max(1, Math.round(days * 24));
    return h === 1 ? '1 hour' : `${h} hours`;
  }
  const d = days < 10 ? Math.round(days * 10) / 10 : Math.round(days);
  return d === 1 ? '1 day' : `${d} days`;
}

// ---- Playing it back ----

/** The journey as one run of segments in time: a stay at each stop, then the leg on to the next. */
export interface PlaySegment {
  kind: 'stay' | 'leg';
  index: number;
  /** Its share of the run, in hours (a leg without a time takes a day). */
  hours: number;
  start: number;
  /** Where it's drawn (a stay: one point). */
  parts: { mapId: string; points: XY[] }[];
}

export function playSegments(j: Journey, w: JourneyWorld, times = journeyTimes(j, w)): { segments: PlaySegment[]; total: number; startsAt?: number } {
  const perDay = w.calendar.hoursPerDay;
  const segments: PlaySegment[] = [];
  let t = 0;
  j.stops.forEach((s, i) => {
    const stayHours = s.waitHours ?? 0;
    segments.push({ kind: 'stay', index: i, hours: stayHours, start: t, parts: [{ mapId: s.mapId, points: [stopAt(s, w.mapsById)] }] });
    t += stayHours;
    if (i < j.stops.length - 1) {
      const next = times.stops[i + 1];
      const leaves = times.stops[i]?.leaves;
      const byDates = next?.given !== undefined && leaves !== undefined ? next.given - leaves : undefined;
      const hours = Math.max(1, byDates ?? (times.legs[i]?.days !== undefined ? times.legs[i]!.days! * perDay : perDay));
      const way = legWay(j, i, w);
      segments.push({ kind: 'leg', index: i, hours, start: t, parts: way.parts.length ? way.parts : [{ mapId: j.stops[i + 1]!.mapId, points: [stopAt(j.stops[i + 1]!, w.mapsById)] }] });
      t += hours;
    }
  });
  const first = times.stops.findIndex((s) => s.given !== undefined || s.expected !== undefined);
  const startsAt = first >= 0 ? (times.stops[first]!.given ?? times.stops[first]!.expected)! - (segments.find((x) => x.kind === 'stay' && x.index === first)?.start ?? 0) : undefined;
  return { segments, total: t, ...(startsAt !== undefined ? { startsAt } : {}) };
}

/** A point a share of the way along a path. */
export function pointAlong(points: XY[], share: number): XY {
  if (points.length === 1) return points[0]!;
  const total = pathLength(points);
  let want = Math.max(0, Math.min(1, share)) * total;
  for (let i = 1; i < points.length; i += 1) {
    const d = distance(points[i - 1]!, points[i]!);
    if (want <= d || i === points.length - 1) {
      const t = d ? Math.min(1, want / d) : 0;
      return { x: points[i - 1]!.x + (points[i]!.x - points[i - 1]!.x) * t, y: points[i - 1]!.y + (points[i]!.y - points[i - 1]!.y) * t };
    }
    want -= d;
  }
  return points[points.length - 1]!;
}

/** Where the traveller is `t` hours into the run: the map, the point, and the stop or leg they're on. */
export function positionAt(run: ReturnType<typeof playSegments>, t: number): { mapId: string; at: XY; segment: PlaySegment } | null {
  const seg = run.segments.find((s) => t >= s.start && t < s.start + Math.max(s.hours, 1e-9)) ?? run.segments[run.segments.length - 1];
  if (!seg) return null;
  const share = seg.hours ? (t - seg.start) / seg.hours : 1;
  if (seg.parts.length === 1) return { mapId: seg.parts[0]!.mapId, at: pointAlong(seg.parts[0]!.points, share), segment: seg };
  // Over two maps: the first half on the first, the rest on the second.
  const part = share < 0.5 ? seg.parts[0]! : seg.parts[1]!;
  return { mapId: part.mapId, at: pointAlong(part.points, share < 0.5 ? share * 2 : (share - 0.5) * 2), segment: seg };
}

/** The run's time at each stop's arrival (for stepping from stop to stop). */
export const stopStarts = (run: ReturnType<typeof playSegments>) => run.segments.filter((s) => s.kind === 'stay').map((s) => s.start);

/** The journeys that touch a map, and the card's journeys. */
/** A journey as it's drawn on a saved picture or a published site: its lines on one map and its numbered stops there. */
export interface JourneyDrawn {
  id: string;
  name: string;
  color: TypeColor;
  lines: XY[][];
  stops: { at: XY; n: number }[];
}

/** The journeys shown on a map (not hidden, with a stop on it), drawn in its picture's pixels. */
export function journeysDrawnOn(journeys: readonly Journey[], mapId: string, w: Pick<JourneyWorld, 'mapsById' | 'maps' | 'routeKinds'>): JourneyDrawn[] {
  return journeys
    .filter((j) => !j.hidden && j.stops.some((s) => s.mapId === mapId))
    .map((j) => ({
      id: j.id,
      name: j.name,
      color: j.color,
      lines: j.legs.flatMap((_, i) => (j.stops[i + 1] ? legWay(j, i, w).parts.filter((p) => p.mapId === mapId && p.points.length >= 2).map((p) => p.points) : [])),
      stops: j.stops.flatMap((s, i) => (s.mapId === mapId ? [{ at: stopAt(s, w.mapsById), n: i + 1 }] : [])),
    }));
}

export const journeysOn = (journeys: readonly Journey[], mapId: string) => journeys.filter((j) => j.stops.some((s) => s.mapId === mapId));
export const journeysOf = (journeys: readonly Journey[], cardId: string) => journeys.filter((j) => j.cardId === cardId);
