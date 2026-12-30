import type { PersonId } from '../../types/crm';
import * as M from '../worlds/maps';
import { canEditWorld, type World } from '../worlds/model';
import * as S from '../worlds/space';
import { newSpaceMap, saveSky } from '../worlds/spaceSave';
import { cardById, cardsOf, changeMap, mapById, mapsOf, worldById, worldsState } from '../worlds/store';
import { Refused, clean } from './shared';

/**
 * Space maps for AI apps (area `worlds`, part `maps`; tools in tools/worlds.mjs; Stage 13): what a galaxy map holds
 * (its star systems as pins, their lanes, its span) and a star system map (its bodies on their orbits); a new galaxy or
 * system map, entered from a pin when asked; star systems, lanes and bodies added by name; and a space map changed
 * (its spacing or span, a body's orbit or look, bodies and lanes taken away). Star systems and lanes are the map's own
 * pins and lanes; a change to a system's bodies draws its picture again, as the person's Save does.
 */

type Args = Record<string, unknown>;
type Answer = { result: unknown; summary: string };

export const SPACE_TOOLS = new Set(['worlds_get_space', 'worlds_make_space_map', 'worlds_add_star_systems', 'worlds_add_lanes', 'worlds_add_bodies', 'worlds_change_space']);

function ready() {
  if (worldsState().status !== 'ready') throw new Refused('Worlds are still opening in LiferOS. Try again in a moment.');
}
function spaceMap(id: unknown, personId: PersonId, edit: boolean): { map: M.WorldMap; world: World; sky: S.Sky } {
  ready();
  const map = mapById(clean(id, 80));
  if (!map) throw new Refused('There’s no map with that id here. worlds_list_maps lists a world’s maps.');
  if (!map.sky) throw new Refused(`${map.name} isn’t a space map. worlds_make_space_map makes a galaxy or a star system.`);
  const world = worldById(map.worldId);
  if (!world) throw new Refused('That map’s world isn’t here any more.');
  if (edit && !canEditWorld(world, personId)) throw new Refused(`${world.name} is shared with the person to view only, so its maps can’t be changed.`);
  return { map, world, sky: map.sky };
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
  const late = new Promise<Answer>((resolve) => window.setTimeout(() => resolve({ result: { saving: true, note: 'The sky is still being drawn: it’s on the map in a moment. Further changes wait for it.' }, summary: what }), ANSWER_MS));
  return Promise.race([work, late]);
}

const kindFrom = <T extends { id: string; name: string }>(list: readonly T[], given: unknown, what: string): T['id'] => {
  const g = clean(given, 60).toLowerCase();
  const k = list.find((x) => x.id === g || x.name.toLowerCase() === g);
  if (!k) throw new Refused(`“${clean(given, 60)}” isn’t a kind of ${what}. Kinds: ${list.map((x) => x.name).join(', ')}.`);
  return k.id;
};
const pinName = (p: M.MapPin) => (p.cardId ? cardById(p.cardId)?.name : undefined) ?? p.name ?? '';
function systemNamed(map: M.WorldMap, given: unknown): M.MapPin {
  const g = clean(given, 120);
  const p = map.pins.find((x) => x.id === g) ?? map.pins.find((x) => pinName(x).toLowerCase() === g.toLowerCase());
  if (!p) throw new Refused(`${map.name} has no star system “${g}”. worlds_get_space lists them.`);
  return p;
}
function bodyNamed(sky: S.Sky, given: unknown): S.SystemBody {
  const g = clean(given, 120);
  const b = sky.system?.bodies.find((x) => x.id === g) ?? sky.system?.bodies.find((x) => x.name.toLowerCase() === g.toLowerCase());
  if (!b) throw new Refused(`This system has no body “${g}”. worlds_get_space lists them.`);
  return b;
}
const lengthOf = (map: M.WorldMap, a: { x: number; y: number }, b: { x: number; y: number }) => (map.scale ? M.lengthInWords(Math.hypot(a.x - b.x, a.y - b.y), map.scale) : null);

function describe(map: M.WorldMap) {
  const sky = map.sky!;
  const mapName = (id?: string) => (id ? mapById(id)?.name : undefined);
  if (sky.kind === 'galaxy') {
    const byId = new Map(map.pins.map((p) => [p.id, p]));
    return {
      id: map.id,
      name: map.name,
      kind: 'galaxy',
      size: { width: map.picture.width, height: map.picture.height, note: 'Positions are the picture’s pixels, x right and y down from the top-left.' },
      spans: sky.span ? `${sky.span.across.toLocaleString('en-GB')} ${sky.span.unit === 'pc' ? 'parsecs' : 'light-years'} across` : null,
      galaxy: sky.galaxy ? { shape: sky.galaxy.shape, arms: sky.galaxy.arms } : null,
      nebulae: sky.nebulae.length,
      systems: map.pins.filter((p) => p.star).slice(0, 400).map((p) => ({ id: p.id, name: pinName(p), star: S.starKindOf(p.star).name, at: [Math.round(p.x), Math.round(p.y)], ...(p.cardId ? { card: cardById(p.cardId)?.name } : {}), ...(p.mapId ? { leadsInto: mapName(p.mapId) } : {}) })),
      otherPins: map.pins.filter((p) => !p.star).length,
      lanes: (map.lanes ?? []).slice(0, 600).map((l) => {
        const a = byId.get(l.from);
        const b = byId.get(l.to);
        return { id: l.id, from: a ? pinName(a) : l.from, to: b ? pinName(b) : l.to, kind: S.laneKindOf(l.kind).name, ...(a && b && lengthOf(map, a, b) ? { length: lengthOf(map, a, b) } : {}) };
      }),
      kinds: { stars: S.STAR_KINDS.map((k) => k.name), lanes: S.LANE_KINDS.map((k) => k.name) },
    };
  }
  const sys = sky.system!;
  const byId = new Map(sys.bodies.map((b) => [b.id, b]));
  const pinOf = new Map(map.pins.filter((p) => p.body).map((p) => [p.body!, p]));
  return {
    id: map.id,
    name: map.name,
    kind: 'star system',
    spacing: sys.spacing === 'scale' ? 'to scale' : 'neatly spaced (distances aren’t to scale)',
    scale: map.scale ? `about ${M.lengthInWords(map.picture.width, map.scale)} across` : null,
    bodies: sys.bodies.map((b) => ({
      id: b.id,
      name: b.name,
      kind: S.bodyKindOf(b.kind).name,
      ...(b.star ? { star: S.starKindOf(b.star).name } : {}),
      ...(b.look ? { looks: S.PLANET_LOOKS.find((l) => l.id === b.look)?.name } : {}),
      ...(b.around ? { goesRound: byId.get(b.around)?.name } : {}),
      ...(b.kind !== 'star' ? (b.around ? { thousandKmOut: b.au } : { auOut: b.au }) : {}),
      angle: b.angle,
      ...(b.ecc ? { stretched: b.ecc, farEndAngle: b.turn ?? 0 } : {}),
      ...(pinOf.get(b.id)?.cardId ? { card: cardById(pinOf.get(b.id)!.cardId!)?.name } : {}),
      ...(pinOf.get(b.id)?.mapId ? { leadsInto: mapName(pinOf.get(b.id)!.mapId) } : {}),
    })),
    kinds: { bodies: S.BODY_KINDS.map((k) => k.name), stars: S.STAR_KINDS.map((k) => k.name), planets: S.PLANET_LOOKS.map((k) => k.name) },
  };
}

function cardFor(worldId: string, given: unknown): string | undefined {
  if (given === undefined || given === null || given === '') return undefined;
  const g = clean(given, 120);
  const c = cardById(g) ?? cardsOf(worldId).find((x) => x.name.toLowerCase() === g.toLowerCase());
  if (!c) throw new Refused(`This world has no card “${g}”.`);
  return c.id;
}

function bodyFrom(raw: unknown, sky: S.Sky, made: S.SystemBody[]): S.SystemBody {
  const o = (raw ?? {}) as Args;
  const name = clean(o.name, S.SKY_LIMITS.name);
  if (!name) throw new Refused('Each body needs a name.');
  const kind = kindFrom(S.BODY_KINDS, o.kind ?? 'planet', 'body') as S.BodyKind;
  const all = [...(sky.system?.bodies ?? []), ...made];
  const aroundGiven = clean(o.around, 120);
  const around = aroundGiven ? all.find((b) => b.id === aroundGiven || b.name.toLowerCase() === aroundGiven.toLowerCase()) : undefined;
  if (aroundGiven && !around) throw new Refused(`“${aroundGiven}” isn’t a body of this system, so nothing can go round it.`);
  const worlds = all.filter((b) => !b.around && b.kind !== 'star');
  const au = typeof o.au === 'number' && o.au >= 0 ? o.au : around ? 300 : Math.round(Math.max(0.3, ...worlds.map((b) => b.au)) * 1.5 * 100) / 100;
  return S.cleanBody({
    id: S.spaceId('b'),
    kind,
    name,
    ...(kind === 'star' ? { star: o.star !== undefined ? kindFrom(S.STAR_KINDS, o.star, 'star') : 'yellow' } : {}),
    ...(kind === 'planet' ? { look: o.looks !== undefined ? kindFrom(S.PLANET_LOOKS, o.looks, 'planet') : 'rocky-planet' } : {}),
    ...(around && around.kind !== 'star' ? { around: around.id } : {}),
    au: kind === 'star' ? 0 : au,
    angle: typeof o.angle === 'number' ? o.angle : Math.round(Math.random() * 360),
    ...(typeof o.stretched === 'number' ? { ecc: o.stretched, turn: typeof o.farEndAngle === 'number' ? o.farEndAngle : 0 } : kind === 'comet' ? { ecc: 0.7, turn: Math.round(Math.random() * 360) } : {}),
  })!;
}

export async function runSpaceTool(personId: PersonId, tool: string, args: Args, by: string): Promise<Answer> {
  switch (tool) {
    case 'worlds_get_space': {
      const { map } = spaceMap(args.mapId, personId, false);
      return { result: describe(map), summary: `Read the space map ${map.name}` };
    }
    case 'worlds_make_space_map': {
      ready();
      const world = worldById(clean(args.worldId, 80));
      if (!world) throw new Refused('There’s no world with that id here. worlds_list lists them.');
      if (!canEditWorld(world, personId)) throw new Refused(`${world.name} is shared with the person to view only.`);
      const name = clean(args.name, 120);
      if (!name) throw new Refused('A space map needs a name.');
      const kind = args.kind === 'system' || args.kind === 'star system' ? 'system' : 'galaxy';
      let from: { map: M.WorldMap; pin: M.MapPin } | null = null;
      if (args.fromMap !== undefined || args.pin !== undefined) {
        const m = mapById(clean(args.fromMap, 80)) ?? mapsOf(world.id).find((x) => x.name.toLowerCase() === clean(args.fromMap, 120).toLowerCase());
        if (!m || m.worldId !== world.id) throw new Refused('fromMap names a map in this world (its id or name) that the new map is entered from.');
        const pin = systemNamed(m, args.pin);
        if (pin.mapId) throw new Refused('That pin already leads into another map. A pin leads into one map.');
        from = { map: m, pin };
      }
      const span = args.spans !== undefined ? (kindFrom(S.SKY_SPANS, args.spans, 'span') as S.SkySpan) : undefined;
      const shape = args.shape !== undefined ? (kindFrom(S.GALAXY_SHAPES, args.shape, 'galaxy') as S.GalaxyShape) : undefined;
      const star = args.star !== undefined ? (kindFrom(S.STAR_KINDS, args.star, 'star') as S.StarKind) : from?.pin.star;
      const seed = typeof args.seed === 'number' && args.seed >= 1 ? Math.round(args.seed) : undefined;
      const work = (async (): Promise<Answer> => {
        const made = await newSpaceMap({
          worldId: world.id,
          name,
          kind,
          ...(span ? { span } : {}),
          ...(shape ? { galaxy: { shape } } : {}),
          ...(kind === 'galaxy' && typeof args.systems === 'number' ? { systems: Math.max(0, Math.min(300, Math.round(args.systems))) } : {}),
          ...(star ? { star } : {}),
          ...(kind === 'system' ? { starName: clean(args.starName, 80) || (from ? pinName(from.pin) : name) } : {}),
          ...(typeof args.planets === 'number' ? { planets: Math.max(0, Math.min(12, Math.round(args.planets))) } : {}),
          ...(seed ? { seed } : {}),
          by: personId,
        });
        if (from) await changeMap(from.map.id, (m) => ({ ...m, pins: m.pins.map((p) => (p.id === from!.pin.id ? { ...p, mapId: made.id } : p)) }), { by });
        return { result: { ...describe(mapById(made.id) ?? made), ...(from ? { enteredFrom: { map: from.map.name, pin: pinName(from.pin) } } : {}) }, summary: `Made the space map ${name}` };
      })();
      return inTime(work, `Making ${name}`);
    }
    case 'worlds_add_star_systems': {
      const { map, sky } = spaceMap(args.mapId, personId, true);
      if (sky.kind !== 'galaxy') throw new Refused(`${map.name} is a star system map: its bodies are added with worlds_add_bodies.`);
      return inTurn(map.id, async () => {
        const fresh = mapById(map.id)!;
        const layerId = fresh.layers[0]?.id ?? 'layer-1';
        const names = S.starNamer(Math.random, fresh.pins.map(pinName));
        const added: M.MapPin[] = [];
        for (const raw of Array.isArray(args.systems) ? args.systems.slice(0, 200) : []) {
          const o = (raw ?? {}) as Args;
          let at: { x: number; y: number };
          if (typeof o.x === 'number' && typeof o.y === 'number') at = { x: o.x, y: o.y };
          else if (o.near !== undefined) {
            const n = systemNamed({ ...fresh, pins: [...fresh.pins, ...added] }, o.near);
            const a = Math.random() * Math.PI * 2;
            const d = Math.min(fresh.picture.width, fresh.picture.height) * (0.03 + Math.random() * 0.04);
            at = { x: n.x + Math.cos(a) * d, y: n.y + Math.sin(a) * d };
          } else {
            const p = S.scatterSystems(sky, fresh.picture.width, fresh.picture.height, 1, Math.floor(Math.random() * 1e6) + 1, layerId, [...fresh.pins, ...added])[0];
            if (!p) throw new Refused('There’s no room left to scatter another system: give x and y.');
            at = p;
          }
          const name = clean(o.name, 120) || names();
          const cardId = cardFor(fresh.worldId, o.card);
          added.push({ id: M.mapId('pin'), layerId, x: Math.round(Math.min(fresh.picture.width, Math.max(0, at.x))), y: Math.round(Math.min(fresh.picture.height, Math.max(0, at.y))), ...(cardId ? { cardId } : { name }), size: 's', star: o.star !== undefined ? (kindFrom(S.STAR_KINDS, o.star, 'star') as S.StarKind) : S.randomStar(Math.random) });
        }
        const scatter = typeof args.scatter === 'number' ? Math.max(0, Math.min(300, Math.round(args.scatter))) : 0;
        if (scatter) added.push(...S.scatterSystems(sky, fresh.picture.width, fresh.picture.height, scatter, Math.floor(Math.random() * 1e6) + 1, layerId, [...fresh.pins, ...added]));
        if (!added.length) throw new Refused('Give systems (each a name, and x and y, near, or neither to scatter it) or scatter: a number.');
        await changeMap(map.id, (m) => ({ ...m, pins: [...m.pins, ...added].slice(0, M.MAP_LIMITS.pins) }), { by });
        return { result: { added: added.map((p) => ({ id: p.id, name: pinName(p), star: S.starKindOf(p.star).name, at: [p.x, p.y] })) }, summary: `Added ${added.length} star system${added.length === 1 ? '' : 's'} to ${map.name}` };
      });
    }
    case 'worlds_add_lanes': {
      const { map } = spaceMap(args.mapId, personId, true);
      return inTurn(map.id, async () => {
        const fresh = mapById(map.id)!;
        const lanes: M.MapLane[] = [];
        for (const raw of Array.isArray(args.lanes) ? args.lanes.slice(0, 300) : []) {
          const o = (raw ?? {}) as Args;
          const a = systemNamed(fresh, o.from);
          const b = systemNamed(fresh, o.to);
          if (a.id === b.id) throw new Refused('A lane goes from one system to another.');
          lanes.push({ id: M.mapId('lane'), from: a.id, to: b.id, kind: o.kind !== undefined ? (kindFrom(S.LANE_KINDS, o.kind, 'lane') as S.LaneKind) : 'hyperlane' });
        }
        if (args.joinAll === true) lanes.push(...S.joinSystems(fresh.pins, [...(fresh.lanes ?? []), ...lanes], 0.4, Math.floor(Math.random() * 1e6)));
        if (!lanes.length) throw new Refused('Give lanes (from and to, as star systems’ names) or joinAll: true.');
        const saved = await changeMap(map.id, (m) => ({ ...m, lanes: [...(m.lanes ?? []), ...lanes] }), { by });
        const kept = new Set((saved.lanes ?? []).map((l) => l.id));
        const byId = new Map(saved.pins.map((p) => [p.id, p]));
        return { result: { added: lanes.filter((l) => kept.has(l.id)).map((l) => ({ id: l.id, from: pinName(byId.get(l.from)!), to: pinName(byId.get(l.to)!), kind: S.laneKindOf(l.kind).name, ...(lengthOf(saved, byId.get(l.from)!, byId.get(l.to)!) ? { length: lengthOf(saved, byId.get(l.from)!, byId.get(l.to)!) } : {}) })), skipped: lanes.length - lanes.filter((l) => kept.has(l.id)).length || undefined }, summary: `Added lanes to ${map.name}` };
      });
    }
    case 'worlds_add_bodies':
    case 'worlds_change_space': {
      const { map } = spaceMap(args.mapId, personId, true);
      return inTime(
        inTurn(map.id, async () => {
          const fresh = mapById(map.id)!;
          let sky = fresh.sky!;
          let lanes = fresh.lanes ?? [];
          const did: string[] = [];
          if (tool === 'worlds_add_bodies') {
            if (sky.kind !== 'system') throw new Refused(`${fresh.name} is a galaxy: star systems are added with worlds_add_star_systems.`);
            const made: S.SystemBody[] = [];
            for (const raw of Array.isArray(args.bodies) ? args.bodies.slice(0, 60) : []) made.push(bodyFrom(raw, sky, made));
            if (!made.length) throw new Refused('Give bodies: each a name and a kind (planet, moon, belt, station, gate, comet or star).');
            sky = { ...sky, system: { ...sky.system!, bodies: [...sky.system!.bodies, ...made].slice(0, S.SKY_LIMITS.bodies) } };
            did.push(...made.map((b) => `${S.bodyKindOf(b.kind).name.toLowerCase()} ${b.name}`));
          } else {
            if (args.spacing !== undefined) {
              if (sky.kind !== 'system') throw new Refused('Only a star system map is spaced to scale or neatly.');
              sky = { ...sky, system: { ...sky.system!, spacing: args.spacing === 'scale' || args.spacing === 'to scale' ? 'scale' : 'neat' } };
              did.push(`spaced ${sky.system!.spacing === 'scale' ? 'to scale' : 'neatly'}`);
            }
            if (args.across !== undefined) {
              if (sky.kind !== 'galaxy' || typeof args.across !== 'number' || !(args.across > 0)) throw new Refused('across is a galaxy map’s width, a number of light-years (or parsecs with unit: pc).');
              sky = { ...sky, span: { across: args.across, unit: args.unit === 'pc' ? 'pc' : 'ly' } };
              did.push('its span');
            }
            if (args.shape !== undefined) {
              if (sky.kind !== 'galaxy') throw new Refused('Only a galaxy map has a shape.');
              sky = { ...sky, galaxy: S.cleanGalaxy({ ...sky.galaxy, shape: kindFrom(S.GALAXY_SHAPES, args.shape, 'galaxy') }) };
              did.push('its shape');
            }
            for (const raw of Array.isArray(args.changeBodies) ? args.changeBodies.slice(0, 60) : []) {
              const o = (raw ?? {}) as Args;
              const b = bodyNamed(sky, o.body);
              const patch: Partial<S.SystemBody> = {};
              if (o.name !== undefined && clean(o.name, 80)) patch.name = clean(o.name, 80);
              if (typeof o.au === 'number' && o.au >= 0) patch.au = o.au;
              if (typeof o.angle === 'number') patch.angle = o.angle;
              if (typeof o.stretched === 'number') patch.ecc = o.stretched;
              if (typeof o.farEndAngle === 'number') patch.turn = o.farEndAngle;
              if (o.looks !== undefined) patch.look = kindFrom(S.PLANET_LOOKS, o.looks, 'planet') as S.PlanetLook;
              if (o.star !== undefined) patch.star = kindFrom(S.STAR_KINDS, o.star, 'star') as S.StarKind;
              sky = { ...sky, system: { ...sky.system!, bodies: sky.system!.bodies.map((x) => (x.id === b.id ? S.cleanBody({ ...x, ...patch })! : x)) } };
              did.push(`changed ${patch.name ?? b.name}`);
            }
            const goneBodies = new Set((Array.isArray(args.removeBodies) ? args.removeBodies.slice(0, 60) : []).map((x) => bodyNamed(sky, x).id));
            if (goneBodies.size) {
              sky = { ...sky, system: { ...sky.system!, bodies: sky.system!.bodies.filter((b) => !goneBodies.has(b.id)).map((b) => (b.around && goneBodies.has(b.around) ? { ...b, around: undefined } : b)) } };
              did.push(`${goneBodies.size} taken away`);
            }
            const goneLanes = new Set<string>();
            for (const raw of Array.isArray(args.removeLanes) ? args.removeLanes.slice(0, 300) : []) {
              if (typeof raw === 'string') {
                if (!lanes.some((l) => l.id === raw)) throw new Refused(`There’s no lane “${raw}”: give its id, or from and to.`);
                goneLanes.add(raw);
              } else {
                const o = (raw ?? {}) as Args;
                const a = systemNamed(fresh, o.from).id;
                const b = systemNamed(fresh, o.to).id;
                const l = lanes.find((x) => (x.from === a && x.to === b) || (x.from === b && x.to === a));
                if (!l) throw new Refused('Those two systems have no lane between them.');
                goneLanes.add(l.id);
              }
            }
            if (goneLanes.size) {
              lanes = lanes.filter((l) => !goneLanes.has(l.id));
              did.push(`${goneLanes.size} lane${goneLanes.size === 1 ? '' : 's'} taken away`);
            }
            if (!did.length) throw new Refused('Nothing to change: give spacing, across, shape, changeBodies, removeBodies or removeLanes.');
          }
          await saveSky(fresh, sky, undefined, lanes, by);
          return { result: { done: did, map: describe(mapById(map.id)!) }, summary: `Changed ${fresh.name}` };
        }),
        `Changing ${map.name}`,
      );
    }
  }
  throw new Refused(`Unknown tool ${tool}.`);
}
