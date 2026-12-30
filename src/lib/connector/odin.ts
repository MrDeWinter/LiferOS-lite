import type { PersonId } from '../../types/crm';
import { activeRegion } from '../region';
import { openWing } from '../settings';
// Odin's own code (core/gods-eye-view): the ISS pass finder and satellites above a place.
import { findNextIssPass } from '../../../core/gods-eye-view/src/data/issPass.js';
import { findSatellite, satellitesAbove, subPoint } from '../../../core/gods-eye-view/src/data/satellitesNow.js';
import { atStoryPlaces } from '../../../core/gods-eye-view/src/layers/worldEvents/describe.js';
// Plain JavaScript, shared with the server.
import { TOOLS } from './tools.mjs';
import { Refused, clean, type ConnectorJob, type People } from './shared';
import { runSteps, withPoints } from '../odin/globeActions';
import { findMedia } from '../odin/media';
import { FindProblem, findPlaces } from '../odin/findPlaces';
import { LookupProblem, lookUp } from '../osint/relay';

/**
 * Odin for AI apps (Settings → AI connections, area `odin`; the tools are described in tools/odin.mjs). Live data comes from
 * Odin's own routes, the ones the globe uses, so it works whether or not Odin is open and Odin's keys stay in its
 * server. The globe on the person's screen is steered through Odin's own action runner (the one its voice assistant
 * uses), when Odin is open in this window.
 */

type Args = Record<string, unknown>;
type Answer = { result: unknown; summary: string };

/** One of Odin's routes, as JSON; its own error said in words. */
async function odinJson<T>(route: string, what: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(route, { headers: { Accept: 'application/json' } });
  } catch {
    throw new Refused(`${what} couldn’t be reached from LiferOS right now.`);
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // The status says it.
  }
  if (!response.ok) {
    const said = (body as { error?: unknown; message?: unknown } | null)?.error ?? (body as { message?: unknown } | null)?.message;
    if (response.status === 503 && said === 'no_key') throw new Refused(`${what} needs its key in Odin (the person adds it in Odin’s POWER UP panel).`);
    throw new Refused(`${what} didn’t answer (${response.status}${typeof said === 'string' ? `: ${said}` : ''}). Try again shortly.`);
  }
  return body as T;
}

async function odinText(route: string, what: string): Promise<string> {
  const response = await fetch(route).catch(() => null);
  if (!response?.ok) throw new Refused(`${what} didn’t answer. Try again shortly.`);
  return response.text();
}

// ---- Where -----------------------------------------------------------------------------------------------

interface Point {
  lat: number;
  lon: number;
  name: string;
}

interface Geocoded {
  results?: { formatted_address?: string; types?: string[]; geometry?: { location?: { lat: number; lng: number } } }[];
}

/** A place by name, through Odin's geocoder (OpenStreetMap's Nominatim). */
async function geocode(query: string): Promise<{ name: string; kind: string; lat: number; lon: number }[]> {
  const got = await odinJson<Geocoded>(`/api/geocode?q=${encodeURIComponent(query)}`, 'Finding places');
  return (got.results ?? [])
    .map((r) => ({ name: r.formatted_address ?? query, kind: (r.types ?? [])[0] ?? 'place', lat: r.geometry?.location?.lat ?? NaN, lon: r.geometry?.location?.lng ?? NaN }))
    .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lon));
}

/** Where a call asks about: a point given, or a place by name. */
async function pointOf(args: Args, required = true): Promise<Point | null> {
  const lat = Number(args.latitude);
  const lon = Number(args.longitude);
  if (args.latitude !== undefined && args.longitude !== undefined && Number.isFinite(lat) && Number.isFinite(lon)) {
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new Refused('latitude is −90 to 90 and longitude −180 to 180.');
    return { lat, lon, name: `${lat.toFixed(3)}, ${lon.toFixed(3)}` };
  }
  const place = clean(args.place, 200);
  if (!place) {
    if (required) throw new Refused('Where? Give a place (by name) or latitude and longitude.');
    return null;
  }
  const found = (await geocode(place))[0];
  if (!found) throw new Refused(`No place called “${place}” was found. Try it with its country, or give latitude and longitude.`);
  return { lat: found.lat, lon: found.lon, name: found.name };
}

const R_KM = 6371;
const toRad = (d: number) => (d * Math.PI) / 180;
/** Distance over the Earth, in km. */
function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

const numberIn = (value: unknown, fallback: number, min: number, max: number) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const round = (n: number | null | undefined, digits = 0) => (typeof n === 'number' && Number.isFinite(n) ? Number(n.toFixed(digits)) : undefined);
const compass = (deg: number | null | undefined) => (typeof deg === 'number' && Number.isFinite(deg) ? ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round((((deg % 360) + 360) % 360) / 45) % 8] : undefined);
const currencyOf = (args: Args) => clean(args.currency, 3).toUpperCase() || activeRegion().currency;
const norm = (text: string) => text.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

// ---- Places, weather and news ---------------------------------------------------------------------------

async function findPlace(args: Args): Promise<Answer> {
  const query = clean(args.query, 200);
  if (!query) throw new Refused('What place? query is empty.');
  const places = (await geocode(query)).slice(0, 5).map((p) => ({ ...p, lat: round(p.lat, 5), lon: round(p.lon, 5) }));
  return { result: { found: places.length, places }, summary: `Found ${places.length} place${places.length === 1 ? '' : 's'} for “${query}”` };
}

interface RegionalBrief {
  place?: { label?: string; country?: string; countryCode?: string };
  weather?: { observedAt?: string; temperatureC?: number; apparentTemperatureC?: number; precipitationMm?: number; cloudCoverPct?: number; windKph?: number; windDirectionDeg?: number; visibilityM?: number };
  articles?: { title?: string; url?: string; domain?: string; publishedAt?: string }[];
  newsSource?: string;
}

async function placeBrief(args: Args): Promise<Answer> {
  const at = (await pointOf(args))!;
  const brief = await odinJson<RegionalBrief>(`/api/regional-brief?latitude=${at.lat.toFixed(5)}&longitude=${at.lon.toFixed(5)}`, 'The place’s brief');
  const w = brief.weather;
  return {
    result: {
      place: [brief.place?.label, brief.place?.country].filter(Boolean).join(', ') || at.name,
      ...(w
        ? {
            weather: {
              at: w.observedAt,
              temperatureC: round(w.temperatureC, 1),
              feelsLikeC: round(w.apparentTemperatureC, 1),
              rainMm: round(w.precipitationMm, 1),
              cloudsPercent: round(w.cloudCoverPct),
              windKmh: round(w.windKph),
              windFrom: compass(w.windDirectionDeg),
              visibilityKm: w.visibilityM !== undefined ? round(w.visibilityM / 1000, 1) : undefined,
            },
          }
        : {}),
      news: (brief.articles ?? []).slice(0, 10).map((a) => ({ title: a.title, source: a.domain, published: a.publishedAt, url: a.url })),
      ...(brief.newsSource ? { newsFrom: brief.newsSource } : {}),
    },
    summary: `Weather and news for ${brief.place?.label ?? at.name}`,
  };
}

// ---- Flights, ships, fires -------------------------------------------------------------------------------

/** OpenSky's state vector: icao24, callsign, country, time, contact, lon, lat, baro alt, on ground, velocity, track, vertical rate, sensors, geo alt, squawk, spi, source, category. */
type StateVector = [string, string | null, string, number | null, number, number | null, number | null, number | null, boolean, number | null, number | null, number | null, unknown, number | null, string | null, boolean, number, number?];

interface Route {
  found?: boolean;
  airline?: string;
  origin?: { code?: string; name?: string };
  destination?: { code?: string; name?: string };
}

function flightLine(s: StateVector, from?: { lat: number; lon: number }) {
  const altitudeM = s[13] ?? s[7];
  const climb = s[11];
  return {
    callsign: (s[1] ?? '').trim() || undefined,
    icao24: s[0],
    country: s[2],
    ...(s[8] ? { onGround: true } : { altitudeM: round(altitudeM), altitudeFt: altitudeM != null ? round(altitudeM * 3.28084) : undefined }),
    speedKmh: s[9] != null ? round(s[9] * 3.6) : undefined,
    heading: compass(s[10]),
    ...(climb != null && Math.abs(climb) > 1 ? { going: climb > 0 ? 'up' : 'down' } : {}),
    lat: round(s[6], 4),
    lon: round(s[5], 4),
    ...(from && s[6] != null && s[5] != null ? { distanceKm: round(distanceKm(from, { lat: s[6], lon: s[5] }), 1) } : {}),
  };
}

async function flights(args: Args): Promise<Answer> {
  const callsign = clean(args.callsign, 12).toUpperCase().replace(/\s+/g, '');
  const at = callsign ? await pointOf(args, false) : await pointOf(args);
  const snapshot = await odinJson<{ time?: number; states?: StateVector[] }>(at ? `/api/opensky?lat=${at.lat.toFixed(4)}&lon=${at.lon.toFixed(4)}` : '/api/opensky', 'Live flights (OpenSky)');
  const states = (snapshot.states ?? []).filter((s) => s[5] != null && s[6] != null);
  const seenAt = snapshot.time ? new Date(snapshot.time * 1000).toISOString() : undefined;
  if (callsign) {
    const found = states.filter((s) => (s[1] ?? '').trim().toUpperCase() === callsign);
    const route = /^[A-Z0-9]{2,8}$/.test(callsign) ? await odinJson<Route>(`/api/adsbdb/route/${callsign}`, 'Flight routes').catch(() => null) : null;
    return {
      result: {
        callsign,
        ...(found.length ? { flying: found.map((s) => flightLine(s, at ?? undefined)) } : { flying: [], note: 'It isn’t in the air (or isn’t reporting its position) right now.' }),
        ...(route?.found ? { route: { airline: route.airline, from: [route.origin?.name, route.origin?.code].filter(Boolean).join(' '), to: [route.destination?.name, route.destination?.code].filter(Boolean).join(' ') } } : {}),
        seenAt,
      },
      summary: `Looked up flight ${callsign}${found.length ? '' : ' (not flying now)'}`,
    };
  }
  const radius = numberIn(args.radiusKm, 100, 1, 1000);
  const near = states
    .map((s) => ({ s, d: distanceKm(at!, { lat: s[6]!, lon: s[5]! }) }))
    .filter(({ d }) => d <= radius)
    .sort((a, b) => a.d - b.d);
  const max = numberIn(args.limit, 25, 1, 100);
  return {
    result: { around: at!.name, radiusKm: radius, total: near.length, flights: near.slice(0, max).map(({ s }) => flightLine(s, at!)), seenAt, source: 'OpenSky Network' },
    summary: `${near.length} flights within ${radius} km of ${at!.name}`,
  };
}

interface AisRow {
  lat: number;
  lon: number;
  name?: string;
  mmsi?: string;
  imo?: string;
  type?: string;
  destination?: string;
  speed?: number | null;
  course?: number | null;
  last_position_UTC?: string;
}

async function ships(args: Args): Promise<Answer> {
  const name = norm(clean(args.name, 80));
  const at = name ? await pointOf(args, false) : await pointOf(args);
  const feed = await odinJson<{ rows?: AisRow[]; status?: string; error?: string | null }>('/api/ais-live?maxRows=20000', 'Live ships (AIS)');
  if (feed.status && feed.status !== 'live' && !(feed.rows ?? []).length) throw new Refused(`Live ship positions aren’t coming in right now${feed.error ? ` (${feed.error})` : ''}.`);
  const radius = numberIn(args.radiusKm, 50, 1, 1000);
  let rows = (feed.rows ?? []).filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lon));
  if (name) rows = rows.filter((r) => norm(r.name ?? '').includes(name));
  const listed = rows
    .map((r) => ({ r, d: at ? distanceKm(at, r) : 0 }))
    .filter(({ d }) => !at || name || d <= radius)
    .sort((a, b) => a.d - b.d);
  const max = numberIn(args.limit, 25, 1, 100);
  return {
    result: {
      ...(at ? { around: at.name, ...(name ? {} : { radiusKm: radius }) } : {}),
      total: listed.length,
      ships: listed.slice(0, max).map(({ r, d }) => ({
        name: r.name || undefined,
        mmsi: r.mmsi,
        ...(r.imo ? { imo: r.imo } : {}),
        ...(r.destination ? { destination: r.destination } : {}),
        ...(r.speed != null ? { speedKnots: round(r.speed, 1) } : {}),
        ...(r.course != null ? { course: compass(r.course) } : {}),
        lat: round(r.lat, 4),
        lon: round(r.lon, 4),
        ...(at ? { distanceKm: round(d, 1) } : {}),
        seen: r.last_position_UTC,
      })),
      source: 'AISStream (what LiferOS is receiving right now)',
    },
    summary: name ? `${listed.length} ships named “${clean(args.name, 40)}”` : `${listed.length} ships within ${radius} km of ${at!.name}`,
  };
}

interface Fire {
  lat: number;
  lon: number;
  frp?: number;
  confidence?: string;
  acqDate?: string;
  acqTime?: string;
  satellite?: string;
  daynight?: string;
}

async function fires(args: Args): Promise<Answer> {
  const at = (await pointOf(args))!;
  const radius = numberIn(args.radiusKm, 100, 1, 2000);
  const got = await odinJson<{ fires?: Fire[]; fetchedAt?: number }>('/api/firms', 'Fires (NASA FIRMS)');
  const near = (got.fires ?? []).map((f) => ({ f, d: distanceKm(at, f) })).filter(({ d }) => d <= radius);
  const max = numberIn(args.limit, 20, 1, 100);
  const strongest = [...near].sort((a, b) => (b.f.frp ?? 0) - (a.f.frp ?? 0)).slice(0, max);
  return {
    result: {
      around: at.name,
      radiusKm: radius,
      fires: near.length,
      strongest: strongest.map(({ f, d }) => ({
        lat: round(f.lat, 4),
        lon: round(f.lon, 4),
        distanceKm: round(d, 1),
        powerMW: round(f.frp, 1),
        confidence: { l: 'low', n: 'nominal', h: 'high' }[String(f.confidence)] ?? f.confidence,
        seen: f.acqDate && f.acqTime ? `${f.acqDate} ${f.acqTime.padStart(4, '0').replace(/(\d\d)(\d\d)/, '$1:$2')} UTC` : f.acqDate,
        ...(f.daynight ? { by: f.daynight === 'D' ? 'day' : 'night' } : {}),
      })),
      source: 'NASA FIRMS (satellites, the last day)',
    },
    summary: `${near.length} fires within ${radius} km of ${at.name}`,
  };
}

// ---- Events, conflicts, launches -------------------------------------------------------------------------

interface WorldEvent {
  lat: number;
  lon: number;
  actor1?: string | null;
  actor2?: string | null;
  category?: string;
  numMentions?: number;
  numSources?: number;
  avgTone?: number;
  place?: string;
  placeLevel?: 'country' | 'region' | 'place';
  country?: string;
  dateAdded?: string;
  sourceUrl?: string;
}

async function worldEvents(args: Args): Promise<Answer> {
  const at = await pointOf(args, false);
  const range = ['15m', '1h', '6h', '24h', '3d', '7d'].includes(String(args.range)) ? String(args.range) : '24h';
  const got = await odinJson<{ events?: WorldEvent[]; complete?: boolean }>(`/api/gdelt-events?range=${range}`, 'World events (GDELT)');
  const radius = numberIn(args.radiusKm, 200, 1, 5000);
  const country = norm(clean(args.country, 80));
  const kind = norm(clean(args.kind, 80));
  // Each story at its one place, as Odin's map has it, not every place it mentions.
  let list = (atStoryPlaces(got.events ?? []) as WorldEvent[]).map((e) => ({ e, d: at ? distanceKm(at, e) : 0 }));
  if (at) list = list.filter(({ d }) => d <= radius);
  if (country) list = list.filter(({ e }) => norm(`${e.country ?? ''} ${e.place ?? ''}`).includes(country));
  if (kind) list = list.filter(({ e }) => norm(e.category ?? '').includes(kind));
  list.sort((a, b) => (b.e.numMentions ?? 0) - (a.e.numMentions ?? 0));
  const max = numberIn(args.limit, 25, 1, 100);
  const when = (s?: string) => (s && /^\d{14}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)} ${s.slice(8, 10)}:${s.slice(10, 12)} UTC` : s);
  return {
    result: {
      range,
      ...(at ? { around: at.name, radiusKm: radius } : {}),
      total: list.length,
      ...(got.complete === false ? { note: 'Some of this time range is still loading in Odin; ask again shortly for all of it.' } : {}),
      events: list.slice(0, max).map(({ e, d }) => ({
        what: e.category,
        who: [e.actor1, e.actor2].filter(Boolean).join(' and ') || undefined,
        // A country or state is placed at its middle, so it's no point to fly to.
        where: e.placeLevel && e.placeLevel !== 'place' ? `somewhere in ${e.place}` : e.place,
        ...(at ? { distanceKm: round(d) } : {}),
        reported: `${e.numMentions ?? 0} mentions in ${e.numSources ?? 0} sources`,
        tone: e.avgTone != null ? (e.avgTone < -2 ? 'negative' : e.avgTone > 2 ? 'positive' : 'neutral') : undefined,
        when: when(e.dateAdded),
        source: e.sourceUrl,
      })),
      source: 'GDELT',
    },
    summary: `${list.length} world events (${range})${at ? ` around ${at.name}` : ''}`,
  };
}

interface ConflictEvent {
  date?: string;
  kind?: string;
  conflict?: string;
  sideA?: string;
  sideB?: string;
  deaths?: number;
  civilians?: number;
  country?: string;
  region?: string;
  place?: string;
  lat: number;
  lon: number;
}

async function conflictEvents(args: Args): Promise<Answer> {
  const at = await pointOf(args, false);
  const country = norm(clean(args.country, 80));
  if (!at && !country) throw new Refused('Where? Give a country, or a place (or latitude and longitude).');
  const months = [1, 3, 6].includes(Number(args.months)) ? Number(args.months) : 1;
  const got = await odinJson<{ events?: ConflictEvent[]; source?: string }>(`/api/intel/conflict/events?source=ucdp&months=${months}`, 'Conflict events (UCDP)');
  const radius = numberIn(args.radiusKm, 200, 1, 5000);
  let list = (got.events ?? []).map((e) => ({ e, d: at ? distanceKm(at, e) : 0 }));
  if (at) list = list.filter(({ d }) => d <= radius);
  if (country) list = list.filter(({ e }) => norm(e.country ?? '').includes(country));
  list.sort((a, b) => (b.e.date ?? '').localeCompare(a.e.date ?? ''));
  const max = numberIn(args.limit, 25, 1, 100);
  const deaths = list.reduce((sum, { e }) => sum + (e.deaths ?? 0), 0);
  return {
    result: {
      months,
      ...(at ? { around: at.name, radiusKm: radius } : {}),
      total: list.length,
      deaths,
      events: list.slice(0, max).map(({ e, d }) => ({
        date: e.date,
        what: e.conflict,
        between: [e.sideA, e.sideB].filter(Boolean).join(' and '),
        deaths: e.deaths,
        ...(e.civilians ? { civilians: e.civilians } : {}),
        where: [e.place, e.region, e.country].filter(Boolean).join(', '),
        ...(at ? { distanceKm: round(d) } : {}),
      })),
      source: 'UCDP (about a month behind today)',
    },
    summary: `${list.length} conflict events in ${months} month${months === 1 ? '' : 's'}${at ? ` around ${at.name}` : ''}${country ? ` in ${clean(args.country, 40)}` : ''}`,
  };
}

interface Launch {
  name?: string;
  net?: string;
  status?: { name?: string; abbrev?: string };
  launch_service_provider?: { name?: string };
  rocket?: { configuration?: { full_name?: string; name?: string } };
  mission?: { name?: string; description?: string; orbit?: { name?: string } } | null;
  pad?: { name?: string; location?: { name?: string } };
}

async function launches(args: Args): Promise<Answer> {
  const got = await odinJson<{ results?: Launch[] }>('/api/launches', 'Rocket launches');
  const now = Date.now();
  const all = (got.results ?? []).filter((l) => l.net);
  const next = all.filter((l) => Date.parse(l.net!) >= now - 3600_000).sort((a, b) => a.net!.localeCompare(b.net!));
  const recent = all.filter((l) => Date.parse(l.net!) < now - 3600_000).sort((a, b) => b.net!.localeCompare(a.net!));
  const max = numberIn(args.limit, 10, 1, 25);
  const line = (l: Launch) => ({
    name: l.name,
    when: l.net,
    status: l.status?.name,
    by: l.launch_service_provider?.name,
    rocket: l.rocket?.configuration?.full_name ?? l.rocket?.configuration?.name,
    ...(l.mission?.name ? { mission: l.mission.name } : {}),
    ...(l.mission?.orbit?.name ? { orbit: l.mission.orbit.name } : {}),
    from: [l.pad?.name, l.pad?.location?.name].filter(Boolean).join(', '),
  });
  return {
    result: { next: next.slice(0, max).map(line), ...(next.length < max ? { recent: recent.slice(0, max - next.length).map(line) } : {}), source: 'The Space Devs' },
    summary: `${Math.min(next.length, max)} upcoming launches`,
  };
}

// ---- Satellites ------------------------------------------------------------------------------------------

async function satellites(args: Args): Promise<Answer> {
  const named = clean(args.satellite, 60);
  const at = await pointOf(args, !named);
  const group = ['stations', 'visual', 'gps-ops', 'glonass', 'galileo', 'geo'].includes(String(args.group)) ? String(args.group) : named ? 'stations' : 'visual';
  const tle = await odinText(`/api/celestrak/${group}`, 'Satellite orbits (CelesTrak)');
  const now = Date.now();
  const minElevDeg = numberIn(args.minElevationDeg, 10, 0, 80);
  if (named) {
    const wanted = /^iss$/i.test(named) ? '25544' : named;
    const sat = findSatellite(tle, wanted);
    if (!sat) throw new Refused(`No satellite “${named}” in CelesTrak’s ${group} group. Try another group (stations, visual, gps-ops, glonass, galileo, geo).`);
    const over = subPoint(sat.satrec, now);
    const pass = at ? findNextIssPass({ satrec: sat.satrec, latDeg: at.lat, lonDeg: at.lon, fromMs: now, minElevDeg }) : null;
    return {
      result: {
        name: sat.name,
        norad: sat.norad,
        now: over ? { lat: round(over.lat, 3), lon: round(over.lon, 3), heightKm: round(over.heightKm) } : null,
        ...(at
          ? {
              nextPassOver: at.name,
              nextPass: pass
                ? { rises: new Date(pass.riseMs).toISOString(), sets: new Date(pass.setMs).toISOString(), highestDeg: round((pass as { maxElevDeg?: number }).maxElevDeg), ...((pass as { maxElevMs?: number }).maxElevMs ? { highestAt: new Date((pass as { maxElevMs: number }).maxElevMs).toISOString() } : {}) }
                : `Not above ${minElevDeg}° there in the next 24 hours.`,
            }
          : {}),
      },
      summary: `Where ${sat.name} is${at ? `, and its next pass over ${at.name}` : ''}`,
    };
  }
  const above = satellitesAbove({ tleText: tle, latDeg: at!.lat, lonDeg: at!.lon, dateMs: now, minElevDeg, limit: numberIn(args.limit, 20, 1, 100) });
  return {
    result: { over: at!.name, group, at: new Date(now).toISOString(), aboveDeg: minElevDeg, satellites: above, note: 'Azimuth is where to look: 0 north, 90 east, 180 south, 270 west.' },
    summary: `${above.length} ${group} satellites above ${at!.name}`,
  };
}

// ---- Markets, economies, leaders, companies, history ---------------------------------------------------

interface Quote {
  ok?: boolean;
  symbol: string;
  name?: string;
  type?: string;
  exchange?: string;
  price?: number;
  currency?: string;
  previousClose?: number;
  changePct?: number;
  monthChangePct?: number;
  dayLow?: number;
  dayHigh?: number;
  yearLow?: number;
  yearHigh?: number;
}

async function markets(args: Args): Promise<Answer> {
  const query = clean(args.query, 80);
  const symbols = Array.isArray(args.symbols) ? (args.symbols as unknown[]).map((s) => clean(s, 20).toUpperCase()).filter(Boolean).slice(0, 40) : [];
  if (!query && !symbols.length) throw new Refused('Give query (a name to look for) or symbols (for prices).');
  const to = currencyOf(args);
  const found = query ? (await odinJson<{ results?: { symbol: string; name?: string; type?: string; exchange?: string }[] }>(`/api/intel/markets/search?q=${encodeURIComponent(query)}`, 'Market search')).results ?? [] : [];
  const wanted = symbols.length ? symbols : found.slice(0, 5).map((r) => r.symbol);
  const quotes = wanted.length ? ((await odinJson<{ quotes?: Quote[] }>(`/api/intel/markets/quote?symbols=${encodeURIComponent(wanted.join(','))}&to=${encodeURIComponent(to)}`, 'Market prices')).quotes ?? []) : [];
  return {
    result: {
      ...(query ? { found: found.slice(0, 10) } : {}),
      prices: quotes.map((q) => ({
        symbol: q.symbol,
        name: q.name,
        kind: q.type,
        exchange: q.exchange,
        price: round(q.price, 2),
        currency: q.currency,
        changeTodayPct: round(q.changePct, 2),
        changeMonthPct: round(q.monthChangePct, 2),
        dayRange: q.dayLow != null && q.dayHigh != null ? `${round(q.dayLow, 2)}–${round(q.dayHigh, 2)}` : undefined,
        yearRange: q.yearLow != null && q.yearHigh != null ? `${round(q.yearLow, 2)}–${round(q.yearHigh, 2)}` : undefined,
      })),
    },
    summary: query ? `Looked up “${query}” in the markets` : `Prices of ${wanted.join(', ')}`,
  };
}

async function marketChart(args: Args): Promise<Answer> {
  const symbol = clean(args.symbol, 20).toUpperCase();
  if (!symbol) throw new Refused('Which symbol?');
  const range = ['1d', '5d', '1mo', '6mo', '1y', '5y'].includes(String(args.range)) ? String(args.range) : '1mo';
  const got = await odinJson<{ currency?: string; points?: [number, number][] }>(`/api/intel/markets/chart?symbol=${encodeURIComponent(symbol)}&range=${range}&to=${encodeURIComponent(currencyOf(args))}`, 'Price history');
  const points = (got.points ?? []).filter((p) => Number.isFinite(p[1]));
  if (!points.length) throw new Refused(`No price history for ${symbol}.`);
  const prices = points.map((p) => p[1]);
  const step = Math.max(1, Math.ceil(points.length / 30));
  return {
    result: {
      symbol,
      range,
      currency: got.currency,
      start: { at: new Date(points[0]![0]).toISOString(), price: round(prices[0], 2) },
      end: { at: new Date(points[points.length - 1]![0]).toISOString(), price: round(prices[prices.length - 1], 2) },
      changePct: round(((prices[prices.length - 1]! - prices[0]!) / prices[0]!) * 100, 2),
      low: round(Math.min(...prices), 2),
      high: round(Math.max(...prices), 2),
      points: points.filter((_p, i) => i % step === 0 || i === points.length - 1).map((p) => [new Date(p[0]).toISOString().slice(0, 16).replace('T', ' '), round(p[1], 2)]),
    },
    summary: `Price history of ${symbol} (${range})`,
  };
}

async function marketForecast(args: Args): Promise<Answer> {
  const symbol = clean(args.symbol, 20).toUpperCase();
  if (!symbol) throw new Refused('Which symbol?');
  const days = numberIn(args.days, 30, 5, 90);
  const got = await odinJson<Record<string, unknown>>(`/api/intel/markets/forecast?symbol=${encodeURIComponent(symbol)}&horizon=${days}&to=${encodeURIComponent(currencyOf(args))}`, 'The forecaster (TimesFM)');
  return { result: { symbol, days, forecast: got, note: 'A model’s forecast from past prices only: not advice, and markets often do otherwise.' }, summary: `Forecast for ${symbol} (${days} days)` };
}

interface Economy {
  countries?: { features?: { properties?: { iso3?: string; name?: string } }[] };
  indicators?: { id: string; label: string; unit?: string; description?: string; values?: Record<string, { value: number; year: number }> }[];
  source?: string;
}

/** A country by name or code, from a list of { iso3, name }. */
function countryIn<T extends { iso3?: string; name?: string }>(list: T[], given: string): T | undefined {
  const wanted = norm(given);
  return list.find((c) => norm(c.iso3 ?? '') === wanted) ?? list.find((c) => norm(c.name ?? '') === wanted) ?? list.find((c) => wanted.length > 2 && norm(c.name ?? '').startsWith(wanted));
}

async function economy(args: Args): Promise<Answer> {
  const given = clean(args.country, 80);
  if (!given) throw new Refused('Which country?');
  const got = await odinJson<Economy>('/api/intel/economy', 'Economic figures (World Bank)');
  const countries = (got.countries?.features ?? []).map((f) => f.properties ?? {});
  const country = countryIn(countries, given);
  if (!country?.iso3) throw new Refused(`No country “${given}” in the World Bank’s figures.`);
  const figures = (got.indicators ?? [])
    .map((ind) => ({ ind, v: ind.values?.[country.iso3!] }))
    .filter(({ v }) => v)
    .map(({ ind, v }) => ({ what: ind.label, means: ind.description, value: round(v!.value, 2), unit: ind.unit, year: v!.year }));
  return { result: { country: country.name, figures, source: got.source ?? 'World Bank' }, summary: `Economic figures for ${country.name}` };
}

interface Leaders {
  status?: string;
  message?: string;
  countries?: { iso3?: string; name?: string; leaders?: { name?: string; roles?: string[]; office?: string; since?: string }[] }[];
}

async function leaders(args: Args): Promise<Answer> {
  const given = clean(args.country, 80);
  if (!given) throw new Refused('Which country?');
  const got = await odinJson<Leaders>('/api/intel/leaders', 'Leaders (Wikidata)');
  if (got.status && got.status !== 'ready') throw new Refused(`${got.message ?? 'Odin is still looking up who leads each country'}. Ask again in a moment.`);
  const country = countryIn(got.countries ?? [], given);
  if (!country) throw new Refused(`No country “${given}” in the list of leaders.`);
  return {
    result: { country: country.name, leaders: (country.leaders ?? []).map((l) => ({ name: l.name, office: l.office, leads: (l.roles ?? []).map((r) => (r === 'state' ? 'the state' : r === 'government' ? 'the government' : r)), since: l.since })), source: 'Wikidata' },
    summary: `Who leads ${country.name}`,
  };
}

interface Profile {
  found?: boolean;
  name?: string;
  description?: string;
  summary?: { extract?: string; url?: string };
  [key: string]: unknown;
}

async function company(args: Args): Promise<Answer> {
  const name = clean(args.name, 120);
  if (!name) throw new Refused('Which company?');
  const profile = await odinJson<Profile>(`/api/intel/companies/profile?name=${encodeURIComponent(name)}`, 'Company profiles');
  if (!profile.found) return { result: { found: false, message: `No encyclopedia entry for “${name}”: it may be small or local.` }, summary: `No profile for ${name}` };
  const { found: _found, logo: _logo, image: _image, ...rest } = profile as Profile & { logo?: unknown; image?: unknown };
  const listed = await odinJson<{ results?: { symbol: string; name?: string; exchange?: string }[] }>(`/api/intel/markets/search?q=${encodeURIComponent(profile.name ?? name)}`, 'Market search').catch(() => ({ results: [] }));
  return { result: { ...rest, ...(listed.results?.length ? { listedAs: listed.results.slice(0, 3) } : {}) }, summary: `Profile of ${profile.name ?? name}` };
}

interface PlaceHistory {
  place?: { main?: { name?: string; country?: string; population?: number } };
  summaries?: { town?: { title?: string; extract?: string; url?: string }; country?: { title?: string; extract?: string; url?: string } };
  events?: { title?: string; description?: string; kind?: string; year?: number; date?: string | null; url?: string; lat?: number; lon?: number }[];
}

async function placeHistory(args: Args): Promise<Answer> {
  const at = (await pointOf(args))!;
  const radius = numberIn(args.radiusKm, 50, 1, 300);
  const got = await odinJson<PlaceHistory>(`/api/intel/place-history?lat=${at.lat.toFixed(4)}&lon=${at.lon.toFixed(4)}&radius=${Math.round(radius)}`, 'Place history');
  const max = numberIn(args.limit, 20, 1, 60);
  const events = [...(got.events ?? [])].sort((a, b) => (a.year ?? 0) - (b.year ?? 0));
  return {
    result: {
      place: got.place?.main ? `${got.place.main.name}, ${got.place.main.country}` : at.name,
      ...(got.summaries?.town ? { town: { summary: got.summaries.town.extract, url: got.summaries.town.url } } : {}),
      ...(got.summaries?.country ? { country: { title: got.summaries.country.title, summary: got.summaries.country.extract, url: got.summaries.country.url } } : {}),
      events: events.slice(0, max).map((e) => ({ year: e.year, what: e.title, kind: e.kind, about: e.description, url: e.url })),
      source: 'Wikipedia and Wikidata',
    },
    summary: `History around ${at.name}`,
  };
}

// ---- The globe on the person's screen --------------------------------------------------------------------

type GlobeRunner = (name: string, args: Record<string, unknown>) => Promise<unknown>;

/** Odin's action runner, while Odin is open in this window. */
function globe(): GlobeRunner | null {
  const handle = (window as unknown as { __godsEyeView?: { voiceCommands?: { runAction?: GlobeRunner } } }).__godsEyeView;
  return handle?.voiceCommands?.runAction ?? null;
}

const GLOBE_CLOSED = 'Odin isn’t open on the person’s screen (in the LiferOS window this runs in). odin_open opens it; the globe takes a few seconds to load.';

/** What an action answered, as plain data (it's written for Odin's voice assistant). */
function plain(value: unknown): unknown {
  const seen = new WeakSet<object>();
  try {
    return JSON.parse(
      JSON.stringify(value, (_key, v: unknown) => {
        if (typeof v === 'function') return undefined;
        if (v && typeof v === 'object') {
          if (seen.has(v)) return undefined;
          seen.add(v);
        }
        return v;
      }),
    );
  } catch {
    return { ok: true };
  }
}

async function openOdin(): Promise<Answer> {
  if (globe()) return { result: { open: true, message: 'Odin is open.' }, summary: 'Odin was already open' };
  openWing('intelligence');
  return { result: { opening: true, message: 'Odin is opening on the person’s screen. The globe takes a few seconds to load; then the globe tools work.' }, summary: 'Opened Odin' };
}

async function globeAction(action: string, args: Args): Promise<Answer> {
  const run = globe();
  if (!run) throw new Refused(GLOBE_CLOSED);
  // A call has 8 seconds: the globe flies on by itself, and odin_get_current_view_state says where it got to.
  let given = action === 'fly_to_location' ? { ...args, waitForArrival: false } : args;
  // Marks by place name get their points from the geocoder first (globeActions.ts' withPoints).
  if (action === 'annotate_map' && Array.isArray(args.annotations)) given = { ...args, annotations: await withPoints(args.annotations as Args[]) };
  let answer: unknown;
  try {
    answer = await run(action, given);
  } catch (error) {
    throw new Refused(`The globe said: ${error instanceof Error ? error.message : String(error)}`);
  }
  const result = plain(answer) as { ok?: boolean; error?: string } | null;
  if (result && result.ok === false && result.error) throw new Refused(`The globe said: ${result.error}`);
  return { result, summary: `Globe: ${action.replace(/_/g, ' ')}` };
}

/** Who a call is from, for the scenes it makes ("The Odin Specialist"). */
const agentName = (job: ConnectorJob) => clean(job.agent?.name, 80) || 'an agent';

/** odin_show: several globe steps in one call, within the call's time (globeActions.ts). */
async function show(args: Args, by: string): Promise<Answer> {
  if (!globe()) throw new Refused(GLOBE_CLOSED);
  const steps = Array.isArray(args.steps) ? (args.steps as Args[]).filter((s) => s && typeof s === 'object').slice(0, 24) : [];
  if (!steps.length) throw new Refused('steps is empty: give the steps, each { "do": <step>, … }.');
  const results = await runSteps(steps, { by });
  const failed = results.filter((r) => !r.ok);
  return {
    result: { steps: results.map((r) => plain(r)), ...(failed.length ? { failed: failed.length } : {}) },
    summary: `Globe: ${results.map((r) => r.do.replace(/_/g, ' ')).join(', ')}${failed.length ? ` (${failed.length} didn’t work)` : ''}`,
  };
}

/** odin_find_places: places from clues (a kind within some distance of other things), through Odin's Overpass proxy. */
async function findPlacesTool(args: Args): Promise<Answer> {
  const at = (await pointOf(args))!;
  const clues = (Array.isArray(args.near) ? (args.near as Args[]) : []).slice(0, 4).map((n) => ({ what: clean(n?.what, 60), withinM: numberIn(n?.withinM, 200, 5, 2000) }));
  let found;
  try {
    found = await findPlaces({ lat: at.lat, lon: at.lon, radiusM: Math.round(numberIn(args.radiusKm, 5, 0.1, 25) * 1000), target: clean(args.target, 60), name: clean(args.name, 40) || undefined, clues }, at.name);
  } catch (error) {
    if (error instanceof FindProblem) throw new Refused(error.message);
    throw error;
  }
  const shown = found.places.slice(0, numberIn(args.limit, 25, 1, 40));
  return {
    result: {
      asked: found.asked,
      around: { name: at.name, latitude: round(at.lat, 5), longitude: round(at.lon, 5) },
      found: found.places.length,
      ...(found.more ? { more: 'More matched than the 100 found: use a smaller area or another clue.' } : {}),
      places: shown.map((p) => ({ ...(p.name ? { name: p.name } : {}), kind: p.kind, latitude: round(p.lat, 5), longitude: round(p.lon, 5), metresFromCentre: p.distanceM, openstreetmap: p.osmUrl })),
      source: 'OpenStreetMap contributors (ODbL), through Overpass',
    },
    summary: `Found ${found.places.length}${found.more ? '+' : ''} place${found.places.length === 1 ? '' : 's'}: ${found.asked}`,
  };
}

/** odin_dossier: a place or thing from public reference sources (Wikipedia, Wikidata, OpenStreetMap), with the globe closed. */
async function dossierTool(args: Args): Promise<Answer> {
  const query = clean(args.query, 200);
  const lat = Number(args.latitude);
  const lon = Number(args.longitude);
  const hasPoint = Number.isFinite(lat) && Number.isFinite(lon);
  if (!query && !hasPoint) throw new Refused('What place or thing? Give query, or latitude and longitude.');
  let d;
  try {
    d = await lookUp.dossier({ ...(query ? { q: query } : {}), ...(hasPoint ? { lat, lon } : {}) });
  } catch (error) {
    throw error instanceof LookupProblem ? new Refused(error.message) : error;
  }
  return {
    result: {
      subject: d.subject,
      ...(d.coordinates ? { coordinates: { latitude: round(d.coordinates.lat, 5), longitude: round(d.coordinates.lon, 5) } } : {}),
      ...(d.wikipedia ? { wikipedia: { title: d.wikipedia.title, summary: d.wikipedia.extract, url: d.wikipedia.url } } : {}),
      ...(d.wikidata ? { facts: { whatItIs: d.wikidata.instanceOf, country: d.wikidata.country, industry: d.wikidata.industry, headquarters: d.wikidata.headquarters, since: d.wikidata.inception || undefined, population: d.wikidata.population ?? undefined, employees: d.wikidata.employees ?? undefined, officialSite: d.wikidata.website || undefined, url: d.wikidata.url } } : {}),
      ...(d.osm ? { openstreetmap: { name: d.osm.name, kind: d.osm.kind, url: d.osm.osmUrl || undefined } } : {}),
      readMore: d.links,
      source: 'Wikipedia, Wikidata and OpenStreetMap — public, keyless',
    },
    summary: `Dossier on ${d.subject}${d.wikipedia ? '' : ' (no reference article matched)'}`,
  };
}

/** odin_media: pictures and news about something, for a story card. */
async function media(args: Args): Promise<Answer> {
  const query = clean(args.query, 160);
  if (!query) throw new Refused('What about? query is empty.');
  const days = numberIn(args.days, 3, 1, 30);
  const found = await findMedia(query, { days, ms: 6000 });
  return {
    result: { query, pictures: found.images, news: found.news, ...(found.late ? { note: 'The news search is slow right now; ask again in a moment for news.' } : {}), ...(found.newsProblem ? { newsProblem: found.newsProblem } : {}) },
    summary: `${found.images.length} pictures and ${found.news.length} news about “${query}”`,
  };
}

// ---- The tools, by name ---------------------------------------------------------------------------------

const HANDLERS: Record<string, (args: Args) => Promise<Answer>> = {
  odin_find_place: findPlace,
  odin_place_brief: placeBrief,
  odin_flights: flights,
  odin_ships: ships,
  odin_fires: fires,
  odin_world_events: worldEvents,
  odin_conflict_events: conflictEvents,
  odin_launches: launches,
  odin_satellites: satellites,
  odin_markets: markets,
  odin_market_chart: marketChart,
  odin_market_forecast: marketForecast,
  odin_economy: economy,
  odin_leaders: leaders,
  odin_company: company,
  odin_place_history: placeHistory,
  odin_open: () => openOdin(),
};

/** Runs one of Odin's tools (its rights are checked by the caller, mayUse). */
export async function runOdinTool(_personId: PersonId, _people: People, job: ConnectorJob): Promise<Answer> {
  const args = job.args ?? {};
  if (job.tool === 'odin_show') return show(args, agentName(job));
  if (job.tool === 'odin_media') return media(args);
  if (job.tool === 'odin_find_places') return findPlacesTool(args);
  if (job.tool === 'odin_dossier') return dossierTool(args);
  const handler = HANDLERS[job.tool];
  if (handler) return handler(args);
  const action = (TOOLS as { name: string; globeAction?: string }[]).find((t) => t.name === job.tool)?.globeAction;
  if (action) return globeAction(action, args);
  throw new Refused(`LiferOS doesn’t know ${job.tool}.`);
}
