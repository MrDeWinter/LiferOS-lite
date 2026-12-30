import type { PersonId } from '../../types/crm';
import * as C from '../worlds/city';
import * as G from '../worlds/cityGeom';
import { newSeed } from '../worlds/cityGen';
import type * as M from '../worlds/maps';
import { assetNamed } from '../worlds/mapAssets';
import { canEditWorld, type World } from '../worlds/model';
import { newCityMap, planOf, saveCity } from '../worlds/citySave';
import { cardById, changeMap, mapById, mapsOf, worldById, worldsState } from '../worlds/store';
import { Refused, clean } from './shared';

/**
 * City maps for AI apps (area `worlds`, part `maps`; tools in tools/worlds.mjs; Stage 12): what a city holds (its
 * districts, named streets, walls and gates, water, landmarks and how many buildings), a new city map generated from
 * choices (never over an existing city: the author's hand work stays), entered from a pin on another map when asked,
 * and a city's districts and streets named, its landmarks placed or taken away and its look set. Each change draws the
 * map's picture again in the person's LiferOS, as Save does.
 */

type Args = Record<string, unknown>;
type Answer = { result: unknown; summary: string };

export const CITY_TOOLS = new Set(['worlds_get_city', 'worlds_generate_city', 'worlds_change_city']);

function ready() {
  if (worldsState().status !== 'ready') throw new Refused('Worlds are still opening in LiferOS. Try again in a moment.');
}

function cityMap(id: unknown, personId: PersonId, edit: boolean): { map: M.WorldMap; world: World } {
  ready();
  const map = mapById(clean(id, 80));
  if (!map) throw new Refused('There’s no map with that id here. worlds_list_maps lists a world’s maps.');
  if (!map.city) throw new Refused(`${map.name} isn’t a city map. worlds_generate_city makes one.`);
  const world = worldById(map.worldId);
  if (!world) throw new Refused('That map’s world isn’t here any more.');
  if (edit && !canEditWorld(world, personId)) throw new Refused(`${world.name} is shared with the person to view only, so its maps can’t be changed.`);
  return { map, world };
}

const queues = new Map<string, Promise<unknown>>();
function inTurn<T>(key: string, work: () => Promise<T>): Promise<T> {
  const before = queues.get(key) ?? Promise.resolve();
  const next = before.catch(() => undefined).then(work);
  queues.set(key, next);
  void next.finally(() => queues.get(key) === next && queues.delete(key)).catch(() => undefined);
  return next;
}
const ANSWER_MS = 4500;
async function inTime(work: Promise<Answer>, what: string): Promise<Answer> {
  const late = new Promise<Answer>((resolve) => window.setTimeout(() => resolve({ result: { saving: true, note: 'The city is still being drawn: it’s on the map in a moment. Further changes wait for it.' }, summary: what }), ANSWER_MS));
  return Promise.race([work, late]);
}

const round = (p: G.P2) => [Math.round(p[0]), Math.round(p[1])];

function describe(map: M.WorldMap, p: C.CityPlan) {
  const counts = C.cityCounts(p);
  const districtOf = (at: G.P2) => C.districtAt(p, at)?.name;
  const named = p.streets.filter((s) => s.name);
  return {
    id: map.id,
    name: map.name,
    size: { width: p.width, height: p.height, metresAcross: Math.round(p.width * p.metresPerPx), note: 'Positions are the picture’s pixels, x right and y down from the top-left; lengths in the city are metres.' },
    ...(p.choices ? { generatedFrom: { ...p.choices, seed: p.seed } } : { generatedFrom: null }),
    look: p.style,
    shows: { districtNames: p.showDistrictNames, streetNames: p.showStreetNames },
    counts,
    districts: p.districts.map((d) => ({ id: d.id, name: d.name, kind: C.districtKindOf(d.kind).name, middle: round(G.centroid(d.points)), buildings: p.buildings.filter((b) => G.pointInPolygon(G.centroid(b.points), d.points)).length })),
    streets: {
      named: named.slice(0, 80).map((s) => ({ id: s.id, name: s.name, kind: C.streetKindOf(s.kind).name, metres: Math.round(C.lineMetres(s.points, p)), from: round(s.points[0]!), to: round(s.points[s.points.length - 1]!) })),
      unnamedMainStreets: p.streets.filter((s) => !s.name && s.kind === 'main').slice(0, 40).map((s) => ({ id: s.id, metres: Math.round(C.lineMetres(s.points, p)), from: round(s.points[0]!), to: round(s.points[s.points.length - 1]!), district: districtOf(s.points[Math.floor(s.points.length / 2)]!) })),
      byKind: Object.fromEntries(C.STREET_KINDS.map((k) => [k.name, p.streets.filter((s) => s.kind === k.id).length])),
    },
    walls: p.walls.map((w) => ({ id: w.id, metres: Math.round(C.lineMetres(w.closed ? [...w.points, w.points[0]!] : w.points, p)), allRound: w.closed, towers: w.towers, gates: w.gates.map(round) })),
    water: p.water.map((w) => ({ id: w.id, kind: w.kind, ...(w.name ? { name: w.name } : {}), ...(w.width ? { metresWide: Math.round(C.metres(w.width, p)) } : {}) })),
    squaresAndParks: p.areas.filter((a) => a.kind === 'square' || a.kind === 'park' || a.kind === 'graveyard').map((a) => ({ id: a.id, kind: a.kind, ...(a.name ? { name: a.name } : {}), middle: round(G.centroid(a.points)) })),
    landmarks: p.landmarks.map((l) => ({ id: l.id, asset: l.asset, ...(l.name ? { name: l.name } : {}), at: [Math.round(l.x), Math.round(l.y)], metres: Math.round(C.metres(l.size, p)), district: districtOf([l.x, l.y]) })),
    kinds: { districts: C.DISTRICT_KINDS.map((d) => d.name), streets: C.STREET_KINDS.map((s) => s.name), looks: C.CITY_STYLES.map((s) => s.id) },
  };
}

function districtNamed(p: C.CityPlan, given: unknown): C.CityDistrict {
  const g = clean(given, 120);
  const d = p.districts.find((x) => x.id === g) ?? p.districts.find((x) => x.name.toLowerCase() === g.toLowerCase());
  if (!d) throw new Refused(`This city has no district “${g}”. Its districts: ${p.districts.map((x) => x.name).join(', ') || 'none yet'}.`);
  return d;
}
function streetNamed(p: C.CityPlan, given: unknown): C.CityStreet {
  const g = clean(given, 120);
  const s = p.streets.find((x) => x.id === g) ?? p.streets.find((x) => x.name?.toLowerCase() === g.toLowerCase());
  if (!s) throw new Refused(`This city has no street “${g}”: give a street’s id or name, as worlds_get_city lists them.`);
  return s;
}
const kindFrom = <T extends { id: string; name: string }>(list: readonly T[], given: unknown, what: string): T['id'] => {
  const g = clean(given, 60).toLowerCase();
  const k = list.find((x) => x.id === g || x.name.toLowerCase() === g);
  if (!k) throw new Refused(`“${g}” isn’t a kind of ${what}. Kinds: ${list.map((x) => x.name).join(', ')}.`);
  return k.id;
};

function choicesFrom(args: Args): Partial<C.CityChoices> {
  const out: Partial<C.CityChoices> = {};
  if (args.size !== undefined) out.size = kindFrom(C.CITY_SIZES, args.size, 'city size') as C.CitySize;
  if (args.water !== undefined) out.water = kindFrom(C.CITY_WATERS.map((w) => ({ ...w, name: w.id })), args.water, 'water') as C.CityWaterChoice;
  if (args.seaSide !== undefined) {
    const s = clean(args.seaSide, 10).toLowerCase();
    if (!(C.SIDES as readonly string[]).includes(s)) throw new Refused('seaSide is north, east, south or west.');
    out.side = s as C.Side;
  }
  if (args.shape !== undefined) out.shape = kindFrom(C.CITY_SHAPES.map((x) => ({ ...x, name: x.id })), args.shape, 'shape') as C.CityShape;
  if (args.streets !== undefined) out.layout = kindFrom(C.CITY_LAYOUTS.map((x) => ({ ...x, name: x.id })), args.streets, 'street layout') as C.CityLayout;
  for (const k of ['walls', 'citadel', 'temple', 'harbour', 'fields'] as const) if (typeof args[k] === 'boolean') out[k] = args[k] as boolean;
  if (args.era !== undefined) out.era = kindFrom(C.CITY_ERAS, args.era === 'contemporary' ? 'modern' : args.era === 'science fiction' ? 'scifi' : args.era === 'world wars' ? 'wartime' : args.era, 'age') as C.CityEra;
  return out;
}

export async function runCityTool(personId: PersonId, tool: string, args: Args, by: string): Promise<Answer> {
  if (tool === 'worlds_get_city') {
    const { map } = cityMap(args.mapId, personId, false);
    const p = await inTurn(map.id, () => planOf(map));
    return { result: describe(map, p), summary: `Read the city ${map.name}` };
  }
  if (tool === 'worlds_generate_city') {
    ready();
    const world = worldById(clean(args.worldId, 80));
    if (!world) throw new Refused('There’s no world with that id here. worlds_list lists them.');
    if (!canEditWorld(world, personId)) throw new Refused(`${world.name} is shared with the person to view only.`);
    const name = clean(args.name, 120);
    if (!name) throw new Refused('A city map needs a name.');
    const choices = { ...C.choicesForGenre(world.genre), ...choicesFrom(args) };
    if (choices.water === 'none') choices.harbour = false;
    // Entered from a pin on another map, when asked.
    let pinTarget: { map: M.WorldMap; pinId: string } | null = null;
    if (args.fromMap !== undefined || args.pin !== undefined) {
      const from = mapById(clean(args.fromMap, 80)) ?? mapsOf(world.id).find((m) => m.name.toLowerCase() === clean(args.fromMap, 120).toLowerCase());
      if (!from || from.worldId !== world.id) throw new Refused('fromMap names a map in this world (its id or name) that the city is entered from.');
      const g = clean(args.pin, 120).toLowerCase();
      const pin = from.pins.find((x) => x.id === g) ?? from.pins.find((x) => (x.name ?? '').toLowerCase() === g) ?? from.pins.find((x) => !!x.cardId && cardById(x.cardId)?.name.toLowerCase() === g);
      if (!pin) throw new Refused(`${from.name} has no pin “${clean(args.pin, 120)}”. worlds_get_map lists its pins.`);
      if (pin.mapId) throw new Refused(`That pin already leads into another map. A pin leads into one map.`);
      pinTarget = { map: from, pinId: pin.id };
    }
    const seed = typeof args.seed === 'number' && args.seed >= 1 ? Math.round(args.seed) : newSeed();
    const work = (async (): Promise<Answer> => {
      const made = await newCityMap({ worldId: world.id, name, choices, seed, by: personId });
      if (pinTarget) await changeMap(pinTarget.map.id, (m) => ({ ...m, pins: m.pins.map((x) => (x.id === pinTarget!.pinId ? { ...x, mapId: made.id } : x)) }), { by });
      const plan = await planOf(made);
      const d = describe(made, plan);
      return { result: { id: made.id, name: made.name, seed, choices, counts: d.counts, districts: d.districts.map((x) => ({ id: x.id, name: x.name, kind: x.kind })), namedStreets: d.streets.named.map((s) => ({ id: s.id, name: s.name })), ...(pinTarget ? { enteredFrom: { map: pinTarget.map.name, pin: pinTarget.pinId } } : {}) }, summary: `Generated the city ${made.name}` };
    })();
    return inTime(work, `Generating ${name}`);
  }
  // worlds_change_city
  const { map } = cityMap(args.mapId, personId, true);
  return inTime(
    inTurn(map.id, async () => {
      const fresh = mapById(map.id)!;
      let p = await planOf(fresh);
      const did: string[] = [];
      if (args.look !== undefined) {
        p = { ...p, style: kindFrom(C.CITY_STYLES.map((s) => ({ ...s, name: s.id })), args.look, 'look') as C.CityStyle };
        did.push(`the look is ${p.style}`);
      }
      if (typeof args.showDistrictNames === 'boolean') p = { ...p, showDistrictNames: args.showDistrictNames };
      if (typeof args.showStreetNames === 'boolean') p = { ...p, showStreetNames: args.showStreetNames };
      for (const raw of Array.isArray(args.districts) ? args.districts.slice(0, 60) : []) {
        const o = (raw ?? {}) as Args;
        const d = districtNamed(p, o.district);
        const patch: Partial<C.CityDistrict> = {};
        if (o.name !== undefined && clean(o.name, C.CITY_LIMITS.name)) patch.name = clean(o.name, C.CITY_LIMITS.name);
        if (o.kind !== undefined) patch.kind = kindFrom(C.DISTRICT_KINDS, o.kind, 'district') as C.DistrictKind;
        p = C.withPart(p, { in: 'districts', id: d.id }, ((x: C.CityDistrict) => ({ ...x, ...patch })) as never);
        did.push(`district ${patch.name ?? d.name}`);
      }
      for (const raw of Array.isArray(args.streets) ? args.streets.slice(0, 200) : []) {
        const o = (raw ?? {}) as Args;
        const s = streetNamed(p, o.street);
        const nm = clean(o.name, C.CITY_LIMITS.name);
        const patch: Partial<C.CityStreet> = {};
        if (o.name !== undefined) patch.name = nm || undefined;
        if (o.kind !== undefined) patch.kind = kindFrom(C.STREET_KINDS, o.kind, 'street') as C.StreetKind;
        p = C.withPart(p, { in: 'streets', id: s.id }, ((x: C.CityStreet) => ({ ...x, ...patch })) as never);
        did.push(nm ? `named ${nm}` : `street ${s.id}`);
      }
      for (const raw of Array.isArray(args.water) ? args.water.slice(0, 20) : []) {
        const o = (raw ?? {}) as Args;
        const g = clean(o.water, 120);
        const w = p.water.find((x) => x.id === g) ?? p.water.find((x) => x.name?.toLowerCase() === g.toLowerCase()) ?? p.water.find((x) => x.kind === g.toLowerCase());
        if (!w) throw new Refused(`This city has no water “${g}”: give its id, name, or river, canal, lake or sea.`);
        p = C.withPart(p, { in: 'water', id: w.id }, ((x: C.CityWater) => ({ ...x, name: clean(o.name, C.CITY_LIMITS.name) || undefined })) as never);
        did.push(`water ${clean(o.name, 80)}`);
      }
      const gone = new Set<string>();
      for (const raw of Array.isArray(args.removeLandmarks) ? args.removeLandmarks.slice(0, 200) : []) {
        const g = clean(raw, 120).toLowerCase();
        const l = p.landmarks.find((x) => x.id === g) ?? p.landmarks.find((x) => x.name?.toLowerCase() === g);
        if (!l) throw new Refused(`This city has no landmark “${clean(raw, 120)}”: give its id or name, as worlds_get_city lists them.`);
        gone.add(l.id);
      }
      if (gone.size) {
        p = { ...p, landmarks: p.landmarks.filter((l) => !gone.has(l.id)) };
        did.push(`${gone.size} landmark${gone.size === 1 ? '' : 's'} taken away`);
      }
      const added: string[] = [];
      for (const raw of Array.isArray(args.addLandmarks) ? args.addLandmarks.slice(0, 100) : []) {
        const o = (raw ?? {}) as Args;
        const a = assetNamed(clean(o.asset, 60));
        if (!a) throw new Refused(`“${clean(o.asset, 60)}” isn’t one of LiferOS’s assets. worlds_list_assets lists them (castle, temple, cathedral, market stalls, well, fountain, palace, guildhall, windmill…).`);
        let at: G.P2;
        if (typeof o.x === 'number' && typeof o.y === 'number') at = [o.x, o.y];
        else if (o.district !== undefined) at = G.centroid(districtNamed(p, o.district).points);
        else if (o.street !== undefined) {
          const s = streetNamed(p, o.street);
          at = G.alongPolyline(s.points, G.polylineLength(s.points) / 2).at;
        } else throw new Refused('A landmark goes at x and y (the picture’s pixels), or in a district, or by a street (their names).');
        const size = typeof o.metres === 'number' && o.metres > 0 ? C.pixels(Math.min(400, o.metres), p) : C.pixels(30, p);
        const name = clean(o.name, C.CITY_LIMITS.name);
        const l: C.CityLandmark = { id: C.cityPartId('l'), asset: a.id, x: G.r1(Math.min(p.width, Math.max(0, at[0]))), y: G.r1(Math.min(p.height, Math.max(0, at[1]))), size: G.r1(Math.max(8, size)), ...(name ? { name } : {}) };
        p = { ...p, landmarks: [...p.landmarks, l].slice(0, C.CITY_LIMITS.landmarks) };
        added.push(l.id);
      }
      if (added.length) did.push(`${added.length} landmark${added.length === 1 ? '' : 's'} put down`);
      await saveCity(fresh, p);
      return { result: { done: did, ...(added.length ? { landmarksAdded: added } : {}) }, summary: `Changed the city ${fresh.name}` };
    }),
    `Changing ${map.name}`,
  );
}
