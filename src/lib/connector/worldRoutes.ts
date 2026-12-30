import type { PersonId } from '../../types/crm';
import * as M from '../worlds/maps';
import { canEditWorld, type World } from '../worlds/model';
import * as R from '../worlds/routes';
import { cardById, changeMap, mapById, saveWorld, worldById, worldsState } from '../worlds/store';
import { Refused, clean } from './shared';

/**
 * Routes for AI apps (area `worlds`, part `maps`; tools in tools/worlds.mjs; Stage 14): a map's routes (roads,
 * railways, trade routes, flight paths, hyperlanes…) with their stops, kinds and lengths; routes added between pins by
 * name, through other pins and points they bend through, ending at a pin or in open country; changed; taken
 * away. Kinds are LiferOS's, by genre, or the world's own, which agents may make and change too.
 */

type Args = Record<string, unknown>;
type Answer = { result: unknown; summary: string };

export const ROUTE_TOOLS = new Set(['worlds_list_routes', 'worlds_add_route', 'worlds_change_route', 'worlds_remove_route', 'worlds_save_route_kind']);

function mapFor(id: unknown, personId: PersonId, edit: boolean): { map: M.WorldMap; world: World } {
  if (worldsState().status !== 'ready') throw new Refused('Worlds are still opening in LiferOS. Try again in a moment.');
  const map = mapById(clean(id, 80));
  if (!map) throw new Refused('There’s no map with that id here. worlds_list_maps lists a world’s maps.');
  const world = worldById(map.worldId);
  if (!world) throw new Refused('That map’s world isn’t here any more.');
  if (edit && !canEditWorld(world, personId)) throw new Refused(`${world.name} is shared with the person to view only, so its maps can’t be changed.`);
  return { map, world };
}

const pinName = (p: M.MapPin) => (p.cardId ? cardById(p.cardId)?.name : undefined) ?? p.name ?? '';
function pinNamed(map: M.WorldMap, given: unknown): M.MapPin {
  const g = clean(given, 120);
  const p = map.pins.find((x) => x.id === g) ?? map.pins.find((x) => pinName(x).toLowerCase() === g.toLowerCase());
  if (!p) throw new Refused(`${map.name} has no pin “${g}”. worlds_get_map lists its pins (a route goes from pin to pin).`);
  return p;
}
function kindNamed(world: World, given: unknown): string {
  const g = clean(given, 60).toLowerCase();
  const own = world.routeKinds ?? [];
  const k = [...own, ...R.ROUTE_KINDS].find((x) => x.id === g || x.name.toLowerCase() === g);
  if (!k) throw new Refused(`“${clean(given, 60)}” isn’t a kind of route. Kinds: ${[...own, ...R.ROUTE_KINDS].map((x) => x.name).join(', ')}.`);
  return k.id;
}

function describeRoute(map: M.WorldMap, world: World, r: M.MapLane) {
  const own = world.routeKinds ?? [];
  const pins = R.pinsById(map.pins);
  const byId = new Map(map.pins.map((p) => [p.id, p]));
  const kind = R.routeKindOf(r.kind, own);
  const px = R.lineLength(R.routeLine(r, pins, own));
  const km = map.scale ? px * map.scale.kmPerPx : null;
  return {
    id: r.id,
    ...(r.name ? { name: r.name } : {}),
    kind: kind.name,
    stops: R.routeStops(r, pins).filter((s) => s.pin).map((s) => pinName(byId.get(s.pin!)!)),
    ...(r.end && !r.to ? { endsInOpenCountryAt: [Math.round(r.end.x), Math.round(r.end.y)] } : {}),
    bends: (r.via ?? []).filter((p) => !('pin' in p)).length,
    smooth: R.smoothOf(r, kind),
    ...(map.scale ? { length: M.lengthInWords(px, map.scale) } : {}),
    ...(km !== null && kind.kmPerDay ? { takes: `${M.travelInWords(km, kind.kmPerDay)} by ${kind.name.toLowerCase()}` } : {}),
  };
}

/** A route's stops and bends from an agent: pins by name, points as [x, y]. */
function viaFrom(map: M.WorldMap, raw: unknown): R.RoutePoint[] {
  const out: R.RoutePoint[] = [];
  for (const p of Array.isArray(raw) ? raw.slice(0, 200) : []) {
    if (Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number') out.push({ x: Math.round(Math.min(map.picture.width, Math.max(0, p[0]))), y: Math.round(Math.min(map.picture.height, Math.max(0, p[1]))) });
    else out.push({ pin: pinNamed(map, p).id });
  }
  return out;
}

/** A point in the picture from an agent, [x, y], kept on the picture. */
function pointFrom(map: M.WorldMap, raw: unknown): { x: number; y: number } {
  if (!Array.isArray(raw) || typeof raw[0] !== 'number' || typeof raw[1] !== 'number' || !Number.isFinite(raw[0]) || !Number.isFinite(raw[1])) throw new Refused('endsAt is a point, [x, y] in the picture’s pixels.');
  return { x: Math.round(Math.min(map.picture.width, Math.max(0, raw[0]))), y: Math.round(Math.min(map.picture.height, Math.max(0, raw[1]))) };
}

/** The world's own kind of route, made or changed by name. */
async function saveRouteKind(personId: PersonId, args: Args, by: string): Promise<Answer> {
  if (worldsState().status !== 'ready') throw new Refused('Worlds are still opening in LiferOS. Try again in a moment.');
  const world = worldById(clean(args.worldId, 80));
  if (!world) throw new Refused('There’s no world with that id here. worlds_list lists them.');
  if (!canEditWorld(world, personId)) throw new Refused(`${world.name} is shared with the person to view only.`);
  const name = clean(args.name, 40);
  if (!name) throw new Refused('A kind of route needs a name.');
  if (R.ROUTE_KINDS.some((k) => k.name.toLowerCase() === name.toLowerCase())) throw new Refused(`“${name}” is one of LiferOS’s own kinds already; it can be used as it is.`);
  const own = world.routeKinds ?? [];
  const was = own.find((k) => k.name.toLowerCase() === name.toLowerCase() || k.id === clean(args.kind, 60));
  if (!was && own.length >= 30) throw new Refused(`${world.name} has 30 kinds of its own, the most it keeps.`);
  const style = args.style === undefined ? was?.style ?? 'solid' : R.ROUTE_STYLES.find((s) => s.id === clean(args.style, 20) || s.name.toLowerCase() === clean(args.style, 40).toLowerCase())?.id;
  if (!style) throw new Refused(`The style is one of ${R.ROUTE_STYLES.map((s) => s.id).join(', ')}.`);
  const color = args.color === undefined ? was?.color ?? '#808080' : /^#[0-9a-f]{6}$/i.test(clean(args.color, 7)) ? clean(args.color, 7).toLowerCase() : null;
  if (!color) throw new Refused('The colour is a hex colour such as #8a5a32.');
  const kind: R.RouteKind = {
    id: was?.id ?? R.ownKindId(),
    name,
    sets: ['old'],
    color,
    style,
    width: typeof args.width === 'number' ? args.width : was?.width ?? 1,
    ...(typeof args.kmPerDay === 'number' && args.kmPerDay > 0 ? { kmPerDay: args.kmPerDay } : was?.kmPerDay && args.kmPerDay !== 0 ? { kmPerDay: was.kmPerDay } : {}),
    ...((typeof args.smooth === 'boolean' ? args.smooth : was?.smooth) ? { smooth: true } : {}),
  };
  const routeKinds = R.cleanRouteKinds(was ? own.map((k) => (k.id === was.id ? kind : k)) : [...own, kind]);
  void by;
  await saveWorld({ ...world, routeKinds });
  return { result: { kind: kind.name, id: kind.id, style: kind.style, color: kind.color, ...(kind.kmPerDay ? { kmPerDay: kind.kmPerDay } : {}), made: !was }, summary: `${was ? 'Changed' : 'Made'} the route kind ${kind.name} in ${world.name}` };
}

export async function runRouteTool(personId: PersonId, tool: string, args: Args, by: string): Promise<Answer> {
  if (tool === 'worlds_save_route_kind') return saveRouteKind(personId, args, by);
  const edit = tool !== 'worlds_list_routes';
  const { map, world } = mapFor(args.mapId, personId, edit);
  switch (tool) {
    case 'worlds_list_routes': {
      const own = world.routeKinds ?? [];
      return {
        result: {
          map: map.name,
          routes: (map.lanes ?? []).slice(0, 500).map((r) => describeRoute(map, world, r)),
          kinds: R.routeKindsFor(world.genre, own).map((g) => ({ group: g.name, kinds: g.kinds.map((k) => (k.kmPerDay ? `${k.name} (${Math.round(k.kmPerDay).toLocaleString('en-GB')} km a day)` : k.name)) })),
          note: 'Positions are the picture’s pixels. A route goes from a pin to a pin (or to a point in open country), through pins it stops at and points it bends through.',
        },
        summary: `Read the routes of ${map.name}`,
      };
    }
    case 'worlds_add_route': {
      const from = pinNamed(map, args.from);
      const end = args.to === undefined && args.endsAt !== undefined ? pointFrom(map, args.endsAt) : null;
      if (!end && args.to === undefined) throw new Refused('Give to (the pin it ends at) or endsAt (a point in open country, [x, y]).');
      const to = end ? null : pinNamed(map, args.to);
      const via = viaFrom(map, args.through);
      if (to && from.id === to.id && !via.length) throw new Refused('A route goes from one pin to another.');
      const kind = args.kind !== undefined ? kindNamed(world, args.kind) : map.sky ? 'hyperlane' : (R.routeKindsFor(world.genre, world.routeKinds ?? [])[0]?.kinds[0]?.id ?? 'road');
      const name = clean(args.name, 80);
      const route: M.MapLane = { id: M.mapId('route'), from: from.id, to: to?.id ?? '', ...(end ? { end } : {}), kind, ...(via.length ? { via } : {}), ...(name ? { name } : {}), ...(typeof args.smooth === 'boolean' ? { smooth: args.smooth } : {}) };
      const saved = await changeMap(map.id, (m) => ({ ...m, lanes: [...(m.lanes ?? []), route] }), { by });
      const kept = (saved.lanes ?? []).find((l) => l.id === route.id);
      if (!kept) throw new Refused('That route is already on the map (the same two pins, straight, of the same kind).');
      return { result: describeRoute(saved, world, kept), summary: `Added a route to ${map.name}` };
    }
    case 'worlds_change_route': {
      const g = clean(args.route, 120);
      const r = (map.lanes ?? []).find((l) => l.id === g) ?? (map.lanes ?? []).find((l) => (l.name ?? '').toLowerCase() === g.toLowerCase());
      if (!r) throw new Refused(`${map.name} has no route “${g}”. worlds_list_routes lists them.`);
      const patch: Partial<M.MapLane> = {};
      if (args.name !== undefined) patch.name = clean(args.name, 80) || undefined;
      if (args.kind !== undefined) patch.kind = kindNamed(world, args.kind);
      if (args.from !== undefined) patch.from = pinNamed(map, args.from).id;
      if (args.to !== undefined) {
        patch.to = pinNamed(map, args.to).id;
        patch.end = undefined;
      } else if (args.endsAt !== undefined) {
        patch.to = '';
        patch.end = pointFrom(map, args.endsAt);
      }
      if (args.through !== undefined) patch.via = viaFrom(map, args.through);
      if (typeof args.smooth === 'boolean') patch.smooth = args.smooth;
      const saved = await changeMap(map.id, (m) => ({ ...m, lanes: (m.lanes ?? []).map((l) => (l.id === r.id ? ({ ...l, ...patch } as M.MapLane) : l)) }), { by });
      const kept = (saved.lanes ?? []).find((l) => l.id === r.id);
      return { result: kept ? describeRoute(saved, world, kept) : { gone: true }, summary: `Changed a route on ${map.name}` };
    }
    case 'worlds_remove_route': {
      const g = clean(args.route, 120);
      const r = (map.lanes ?? []).find((l) => l.id === g) ?? (map.lanes ?? []).find((l) => (l.name ?? '').toLowerCase() === g.toLowerCase());
      if (!r) throw new Refused(`${map.name} has no route “${g}”.`);
      await changeMap(map.id, (m) => ({ ...m, lanes: (m.lanes ?? []).filter((l) => l.id !== r.id) }), { by });
      return { result: { removed: r.id }, summary: `Took a route off ${map.name}` };
    }
  }
  throw new Refused(`Unknown tool ${tool}.`);
}
