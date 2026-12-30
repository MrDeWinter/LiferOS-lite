// Plain JavaScript, shared with the AI-app tool.
import { PLACE_KINDS } from './placeKinds.mjs';

/**
 * Find a place from clues: "a church within 150 m of a river and 300 m of a railway, near Aarhus". The clues become an
 * Overpass query (OpenStreetMap's own search) that goes through Odin's Overpass proxy, which refuses anything not
 * bounded in space, so every statement here carries its bound. Only the kinds in placeKinds.mjs (or one `key=value`
 * tag, checked) can be asked for, so nothing the person or an AI app writes ever reaches the query unchecked.
 */

export interface PlaceKind {
  id: string;
  label: string;
  filter: string;
  /** The section the picker lists it under. */
  group?: string;
  /** Extra words the picker's search matches, beyond the label and the tag. */
  keywords?: string;
}
export const KINDS = PLACE_KINDS as PlaceKind[];

export interface Clue {
  /** A kind (placeKinds.mjs) or one OpenStreetMap tag, `key=value`. */
  what: string;
  /** How close it has to be, in metres. */
  withinM: number;
}

export interface FindSpec {
  lat: number;
  lon: number;
  radiusM: number;
  /** What to find: a kind or `key=value`. */
  target: string;
  /** Part of its name, if known. */
  name?: string;
  clues?: Clue[];
}

export interface Place {
  id: string;
  lat: number;
  lon: number;
  name: string;
  /** What OpenStreetMap calls it (its main tag). */
  kind: string;
  /** Metres from the middle of the search. */
  distanceM: number;
  osmUrl: string;
  tags: Record<string, string>;
}

export interface FoundPlaces {
  query: string;
  places: Place[];
  /** More matched than are listed. */
  more: boolean;
  fetchedAt: string;
  spec: FindSpec;
  /** The words for what was asked, for a page or a log. */
  asked: string;
}

export const MAX_RADIUS_M = 25_000;
export const MAX_CLUES = 4;
export const MAX_WITHIN_M = 2_000;
const LIMIT = 100;

export class FindProblem extends Error {}

/** A kind or a `key=value` tag as an Overpass filter; the words for it. */
function filterOf(what: string): { filter: string; label: string } {
  const kind = KINDS.find((k) => k.id === what);
  if (kind) return { filter: kind.filter, label: kind.label };
  const tag = /^([a-z][a-z0-9_:]{0,29})=([A-Za-z0-9_:+-]{1,40})$/.exec(what.trim());
  if (!tag) throw new FindProblem(`“${what.slice(0, 40)}” isn’t something to look for. Pick one from the list, or write one OpenStreetMap tag like amenity=bench.`);
  return { filter: `["${tag[1]}"="${tag[2]}"]`, label: `anything tagged ${tag[1]}=${tag[2]}` };
}

const namePart = (name: string): string => {
  const clean = name.trim();
  if (!clean) return '';
  if (!/^[\p{L}\p{N} .'’-]{1,40}$/u.test(clean)) throw new FindProblem('A name can have letters, numbers, spaces and . \' - only.');
  return `["name"~"${clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}",i]`;
};

const num = (n: number, digits: number) => n.toFixed(digits);

/** The Overpass query for a search. Throws FindProblem, in plain words, for anything it won't ask. */
export function buildQuery(spec: FindSpec): string {
  if (!Number.isFinite(spec.lat) || !Number.isFinite(spec.lon) || Math.abs(spec.lat) > 90 || Math.abs(spec.lon) > 180) throw new FindProblem('Where? Give a place, or a latitude and longitude.');
  const radius = Math.round(spec.radiusM);
  if (!(radius >= 100 && radius <= MAX_RADIUS_M)) throw new FindProblem(`Search within 100 m to ${MAX_RADIUS_M / 1000} km of the place.`);
  const clues = spec.clues ?? [];
  if (clues.length > MAX_CLUES) throw new FindProblem(`At most ${MAX_CLUES} clues.`);
  const here = `${num(spec.lat, 5)},${num(spec.lon, 5)}`;
  const target = filterOf(spec.target);
  const lines = ['[out:json][timeout:25];', `nwr${target.filter}${namePart(spec.name ?? '')}(around:${radius},${here})->.t0;`];
  clues.forEach((clue, i) => {
    const within = Math.round(clue.withinM);
    if (!(within >= 5 && within <= MAX_WITHIN_M)) throw new FindProblem(`A clue is within 5 m to ${MAX_WITHIN_M} m.`);
    const f = filterOf(clue.what);
    // The things to be near only matter within reach of the search area.
    lines.push(`nwr${f.filter}(around:${radius + within},${here})->.c${i + 1};`, `nwr.t${i}(around.c${i + 1}:${within})->.t${i + 1};`);
  });
  lines.push(`.t${clues.length} out center ${LIMIT + 1};`);
  return lines.join('\n');
}

/** What was asked, in words: "a church within 150 m of a river, within 5 km of Aarhus". */
export function askedWords(spec: FindSpec, where = 'the place'): string {
  const target = filterOf(spec.target).label;
  const clues = (spec.clues ?? []).map((c) => `within ${c.withinM} m of ${filterOf(c.what).label}`);
  const name = spec.name?.trim() ? ` named like “${spec.name.trim()}”` : '';
  const around = spec.radiusM >= 1000 ? `${+(spec.radiusM / 1000).toFixed(1)} km` : `${spec.radiusM} m`;
  return `${target}${name}${clues.length ? ` ${clues.join(' and ')}` : ''}, within ${around} of ${where}`;
}

const metres = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
};

interface Element {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

const MAIN_TAGS = ['amenity', 'shop', 'tourism', 'historic', 'man_made', 'leisure', 'railway', 'waterway', 'natural', 'landuse', 'power', 'highway', 'aeroway'];

/** Overpass's answer as places: named ones first, then the nearest. */
export function placesFrom(json: { elements?: Element[] }, spec: FindSpec): { places: Place[]; more: boolean } {
  const middle = { lat: spec.lat, lon: spec.lon };
  const all: Place[] = [];
  for (const e of json.elements ?? []) {
    const at = e.center ?? (e.lat !== undefined && e.lon !== undefined ? { lat: e.lat, lon: e.lon } : null);
    if (!at) continue;
    const tags = e.tags ?? {};
    const main = MAIN_TAGS.find((k) => tags[k]);
    all.push({
      id: `${e.type}/${e.id}`,
      lat: at.lat,
      lon: at.lon,
      name: tags.name ?? tags['name:en'] ?? '',
      kind: main ? `${main}=${tags[main]}` : '',
      distanceM: Math.round(metres(middle, at)),
      osmUrl: `https://www.openstreetmap.org/${e.type}/${e.id}`,
      tags,
    });
  }
  all.sort((a, b) => Number(Boolean(b.name)) - Number(Boolean(a.name)) || a.distanceM - b.distanceM);
  return { places: all.slice(0, LIMIT), more: all.length > LIMIT };
}

/** Asks Odin's Overpass proxy (/api/overpass: cached, and it refuses anything not bounded in space). */
export async function findPlaces(spec: FindSpec, where?: string): Promise<FoundPlaces> {
  const query = buildQuery(spec);
  let response: Response;
  try {
    // Longer than the proxy's own deadline for point queries (28 s plus one mirror's 9 s), so the proxy's answer
    // — data, or "every server is busy" — arrives before this gives up.
    response = await fetch('/api/overpass', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `data=${encodeURIComponent(query)}`, signal: AbortSignal.timeout(45_000) });
  } catch {
    throw new FindProblem('OpenStreetMap’s search couldn’t be reached just now. Check the connection and try again.');
  }
  if (response.status === 429) throw new FindProblem('OpenStreetMap’s search is busy. Wait a few seconds and try again.');
  // 400 is the proxy refusing the query itself (buildQuery is checked against its rules, so it shouldn't happen);
  // anything else is the public servers: busy, timing out, or (overpass-api.de, 406) refusing Odin by name.
  if (response.status === 400) throw new FindProblem('LiferOS made a search the map wouldn’t take. Try fewer clues or a smaller area.');
  if (!response.ok) throw new FindProblem('OpenStreetMap’s public search servers are busy or not answering right now. It isn’t your search: try again in a few minutes. A search that worked once is kept, so asking it again later is quick.');
  let json: { elements?: Element[]; remark?: string };
  try {
    json = await response.json();
  } catch {
    throw new FindProblem('OpenStreetMap’s search sent something LiferOS couldn’t read. Try again.');
  }
  if (json.remark && !json.elements?.length) throw new FindProblem('The search took too long for OpenStreetMap. Try a smaller area or fewer clues.');
  const { places, more } = placesFrom(json, spec);
  return { query, places, more, fetchedAt: new Date().toISOString(), spec, asked: askedWords(spec, where) };
}
