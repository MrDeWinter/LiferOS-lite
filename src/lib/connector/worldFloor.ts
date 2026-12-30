import type { PersonId } from '../../types/crm';
import * as F from '../worlds/floor';
import { generateFloor, newFloorSeed } from '../worlds/floorGen';
import { addStorey, floorPlanOf, newBuilding, regenerateStorey, saveFloor } from '../worlds/floorSave';
import { assetById } from '../worlds/mapAssets';
import * as M from '../worlds/maps';
import { canEditWorld, type World } from '../worlds/model';
import { cardById, mapById, mapsOf, worldById, worldsState } from '../worlds/store';
import { Refused, clean } from './shared';

/**
 * Buildings and their floor plans for AI apps (area `worlds`, part `maps`; tools in tools/worlds.mjs; Stage 19): a
 * building made (generated for a theme, a kind, a class and a size, furnished, a map per storey joined by stairs, or
 * empty), a floor plan read (its rooms with their kinds, floors and areas, what's in each, its doors and windows, its
 * storeys), a room renamed or given another kind or floor, a storey generated again, a storey added above or below;
 * and, since Stage 22, rooms of any shape drawn by their corners, walls drawn, and doors and windows put in, in metres
 * from the plan's top-left corner, snapped to half a metre as the person's are.
 */

type Args = Record<string, unknown>;
type Answer = { result: unknown; summary: string };

export const FLOOR_TOOLS = new Set(['worlds_make_building', 'worlds_get_floor_plan', 'worlds_change_room', 'worlds_generate_storey', 'worlds_add_storey', 'worlds_draw_room', 'worlds_draw_walls', 'worlds_add_opening']);

/** Points from an agent, [x, y] in metres from the plan's top-left, as the plan's pixels snapped to half a metre. */
function metresFrom(raw: unknown, plan: F.FloorPlan, least: number, what: string): M.XY[] {
  const out: M.XY[] = [];
  for (const p of Array.isArray(raw) ? raw.slice(0, 200) : []) {
    if (!Array.isArray(p) || typeof p[0] !== 'number' || typeof p[1] !== 'number' || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) throw new Refused(`${what} are points, [x, y] in metres from the plan’s top-left corner.`);
    const q = F.snapXY({ x: Math.min(plan.width, Math.max(0, p[0] * F.PX_PER_M)), y: Math.min(plan.height, Math.max(0, p[1] * F.PX_PER_M)) });
    const last = out[out.length - 1];
    if (!last || last.x !== q.x || last.y !== q.y) out.push(q);
  }
  if (out.length < least) throw new Refused(`Give ${least} ${what.toLowerCase()} at least.`);
  return out;
}
const toMetres = (p: M.XY): [number, number] => [Math.round((p.x / F.PX_PER_M) * 10) / 10, Math.round((p.y / F.PX_PER_M) * 10) / 10];
/** Walls from point to point, each where there isn't one already along it. */
function withWalls(plan: F.FloorPlan, pts: M.XY[], thick: boolean, material: F.WallMaterial): { plan: F.FloorPlan; added: number } {
  let next = plan;
  let added = 0;
  for (let i = 0; i + 1 < pts.length; i += 1) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    if (F.wallNear(next, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, 2)) continue;
    next = { ...next, walls: [...next.walls, { id: F.floorId('wall'), a, b, thick, material }].slice(0, F.FLOOR_LIMITS.walls) };
    added += 1;
  }
  return { plan: next, added };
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
  const late = new Promise<Answer>((resolve) => window.setTimeout(() => resolve({ result: { saving: true, note: 'The plans are still being drawn: they’re on the maps in a moment. worlds_list_maps shows them once they are.' }, summary: what }), ANSWER_MS));
  return Promise.race([work, late]);
}

function ready(): void {
  if (worldsState().status !== 'ready') throw new Refused('Worlds are still opening in LiferOS. Try again in a moment.');
}
function floorMap(id: unknown, personId: PersonId, edit: boolean): { map: M.WorldMap; world: World } {
  ready();
  const map = mapById(clean(id, 80));
  if (!map) throw new Refused('There’s no map with that id here. worlds_list_maps lists a world’s maps.');
  if (!map.floor) throw new Refused(`${map.name} isn’t a floor plan. worlds_make_building makes a building.`);
  const world = worldById(map.worldId);
  if (!world) throw new Refused('That map’s world isn’t here any more.');
  if (edit && !canEditWorld(world, personId)) throw new Refused(`${world.name} is shared with the person to view only.`);
  return { map, world };
}
const named = <T extends { id: string; name: string }>(list: readonly T[], given: unknown, what: string): T => {
  const g = clean(given, 60).toLowerCase();
  const hit = list.find((x) => x.id === g || x.name.toLowerCase() === g || x.name.toLowerCase().includes(g));
  if (!hit) throw new Refused(`“${clean(given, 60)}” isn’t ${what}. They are: ${list.map((x) => x.name).join(', ')}.`);
  return hit;
};
function choicesFrom(args: Args, base: Partial<F.FloorChoices> = {}): Partial<F.FloorChoices> {
  const out: Partial<F.FloorChoices> = { ...base };
  if (args.theme !== undefined) out.theme = named(F.FLOOR_THEMES, args.theme, 'a theme').id;
  if (args.kind !== undefined) out.kind = named(F.BUILDING_KINDS, args.kind, 'a kind of building').id;
  if (args.class !== undefined) out.class = named(F.SOCIAL_CLASSES.map((c) => ({ ...c, name: `${c.name} ${c.id}` })), args.class, 'a class').id;
  if (args.size !== undefined) out.size = named(F.BUILDING_SIZES, args.size, 'a size').id;
  if (typeof args.storeysAbove === 'number') out.upper = Math.max(0, Math.min(3, Math.round(args.storeysAbove)));
  if (typeof args.cellar === 'boolean') out.cellar = args.cellar;
  if (typeof args.furnish === 'boolean') out.furnish = args.furnish;
  if (typeof args.people === 'boolean') out.people = args.people;
  if (out.theme && out.kind && !(F.buildingKindOf(out.kind).themes as readonly string[]).includes(out.theme)) throw new Refused(`${F.buildingKindOf(out.kind).name} isn’t one of ${F.FLOOR_THEMES.find((t) => t.id === out.theme)!.name}’s kinds of building.`);
  return out;
}

/** What a floor plan is, for an agent. */
function describe(map: M.WorldMap, plan: F.FloorPlan) {
  const storeys = mapsOf(map.worldId).filter((m) => m.floor?.building === map.floor!.building).sort((a, b) => a.floor!.storey - b.floor!.storey);
  const k = map.picture.width / plan.width;
  return {
    id: map.id,
    name: map.name,
    storey: F.storeyName(plan.storey),
    theme: F.FLOOR_THEMES.find((t) => t.id === plan.choices.theme)!.name,
    kind: F.buildingKindOf(plan.choices.kind).name,
    class: F.SOCIAL_CLASSES.find((c) => c.id === plan.choices.class)!.name,
    storeys: storeys.map((m) => ({ id: m.id, storey: F.storeyName(m.floor!.storey) })),
    size: `${toMetres({ x: plan.width, y: plan.height }).join(' × ')} m`,
    rooms: plan.rooms.map((r) => {
      const inside = (map.decorations ?? []).filter((d) => F.roomAt({ rooms: [r] }, { x: d.x / k, y: d.y / k }));
      return {
        id: r.id,
        name: F.roomName(r),
        kind: F.roomKindOf(r.kind).name,
        floor: F.floorKindOf(r.floor).name,
        area: `${Math.round(F.roomAreaM2(r.points))} m²`,
        cornersInMetres: r.points.map(toMetres),
        furniture: inside.slice(0, 60).map((d) => ({ id: d.id, what: d.name || (d.cardId && cardById(d.cardId)?.name) || assetById(d.asset)?.name || d.asset, ...(assetById(d.asset)?.indoor?.storage ? { storage: true } : {}), ...(d.mapId ? { leadsInto: mapById(d.mapId)?.name ?? d.mapId } : {}) })),
      };
    }),
    doors: plan.openings.filter((o) => o.kind !== 'window').length,
    windows: plan.openings.filter((o) => o.kind === 'window').length,
    walls: plan.walls.length,
    note: 'Furniture is the map’s placed assets: worlds_add_decorations, worlds_change_decorations and worlds_get_map change them (positions in the picture’s pixels). Rooms, walls, doors and windows are in metres from the plan’s top-left corner: worlds_draw_room, worlds_draw_walls and worlds_add_opening add them.',
  };
}

export async function runFloorTool(personId: PersonId, tool: string, args: Args, by: string): Promise<Answer> {
  void by;
  switch (tool) {
    case 'worlds_make_building': {
      ready();
      const world = worldById(clean(args.worldId, 80));
      if (!world) throw new Refused('There’s no world with that id here. worlds_list lists them.');
      if (!canEditWorld(world, personId)) throw new Refused(`${world.name} is shared with the person to view only.`);
      const name = clean(args.name, 100);
      if (!name) throw new Refused('A building needs a name.');
      const empty = args.empty === true;
      const choices = empty ? null : { ...F.DEFAULT_FLOOR_CHOICES, theme: F.floorThemeOfGenre(world.genre), ...choicesFrom(args) };
      const seed = typeof args.seed === 'number' ? Math.max(1, Math.round(args.seed)) : newFloorSeed();
      const work = (async (): Promise<Answer> => {
        const ground = await newBuilding({ worldId: world.id, name, choices, seed, by: personId });
        const storeys = mapsOf(world.id).filter((m) => m.floor?.building === ground.floor!.building).sort((a, b) => a.floor!.storey - b.floor!.storey);
        return { result: { building: name, storeys: storeys.map((m) => ({ id: m.id, name: m.name, storey: F.storeyName(m.floor!.storey), rooms: m.floor!.rooms, furniture: (m.decorations ?? []).length })), seed }, summary: `Made the building ${name}` };
      })();
      return inTime(work, `Making ${name}`);
    }
    case 'worlds_get_floor_plan': {
      const { map } = floorMap(args.mapId, personId, false);
      return { result: describe(map, await floorPlanOf(map)), summary: `Read the floor plan of ${map.name}` };
    }
    case 'worlds_change_room': {
      const { map } = floorMap(args.mapId, personId, true);
      return inTurn(map.id, async () => {
        const plan = await floorPlanOf(map);
        const g = clean(args.room, 80).toLowerCase();
        const room = plan.rooms.find((r) => r.id === g || F.roomName(r).toLowerCase() === g) ?? plan.rooms.find((r) => F.roomName(r).toLowerCase().includes(g));
        if (!room) throw new Refused(`${map.name} has no room “${clean(args.room, 80)}”. worlds_get_floor_plan lists its rooms.`);
        const next = { ...room };
        if (args.name !== undefined) {
          const n = clean(args.name, 80);
          if (n) next.name = n;
          else delete next.name;
        }
        if (args.kind !== undefined) next.kind = named(F.ROOM_KINDS, args.kind, 'a kind of room').id;
        if (args.floor !== undefined) next.floor = named(F.FLOOR_KINDS, args.floor, 'a floor').id;
        const saved = await saveFloor(mapById(map.id)!, { ...plan, rooms: plan.rooms.map((r) => (r.id === room.id ? next : r)) });
        return { result: { room: F.roomName(next), kind: F.roomKindOf(next.kind).name, floor: F.floorKindOf(next.floor).name, map: saved.name }, summary: `Changed ${F.roomName(next)} in ${map.name}` };
      });
    }
    case 'worlds_generate_storey': {
      const { map } = floorMap(args.mapId, personId, true);
      const work = inTurn(map.id, async (): Promise<Answer> => {
        const plan = await floorPlanOf(map);
        const choices = { ...plan.choices, ...choicesFrom(args, plan.choices) };
        const seed = typeof args.seed === 'number' ? Math.max(1, Math.round(args.seed)) : newFloorSeed();
        const next = { ...generateFloor(choices, seed, plan.storey), style: plan.style };
        const saved = await regenerateStorey(mapById(map.id)!, next);
        return { result: { map: saved.name, rooms: next.rooms.map((r) => F.roomName(r)), furniture: (saved.decorations ?? []).filter((d) => d.fromPlan).length, seed }, summary: `Generated ${map.name} again` };
      });
      return inTime(work, `Generating ${map.name}`);
    }
    case 'worlds_add_storey': {
      const { map } = floorMap(args.mapId, personId, true);
      const where = args.where === 'down' || args.where === 'below' ? 'down' : 'up';
      const work = inTurn(map.floor!.building, async (): Promise<Answer> => {
        const made = await addStorey(map, where, personId);
        return { result: { id: made.id, name: made.name, storey: F.storeyName(made.floor!.storey) }, summary: `Added ${made.name}` };
      });
      return inTime(work, `Adding a storey to ${map.name}`);
    }
    case 'worlds_draw_room': {
      const { map } = floorMap(args.mapId, personId, true);
      return inTurn(map.id, async () => {
        const plan = await floorPlanOf(map);
        const corners = metresFrom(args.corners, plan, 3, 'Corners');
        if (F.roomArea(corners) < F.PX_PER_M * F.PX_PER_M) throw new Refused('That room has less than a square metre of floor.');
        const kind = args.kind !== undefined ? named(F.ROOM_KINDS, args.kind, 'a kind of room').id : 'living';
        const floor = args.floor !== undefined ? named(F.FLOOR_KINDS, args.floor, 'a floor').id : (plan.rooms[0]?.floor ?? 'planks');
        const name = clean(args.name, 80);
        const room: F.FloorRoom = { id: F.floorId('room'), kind, points: corners, floor, ...(name ? { name } : {}) };
        const material = plan.walls.find((w) => !w.thick)?.material ?? 'plaster';
        const walled = withWalls({ ...plan, rooms: [...plan.rooms, room].slice(0, F.FLOOR_LIMITS.rooms) }, [...corners, corners[0]!], args.thick === true, material);
        await saveFloor(mapById(map.id)!, walled.plan);
        return { result: { room: F.roomName(room), id: room.id, area: `${Math.round(F.roomAreaM2(corners))} m²`, wallsAdded: walled.added }, summary: `Drew ${F.roomName(room)} in ${map.name}` };
      });
    }
    case 'worlds_draw_walls': {
      const { map } = floorMap(args.mapId, personId, true);
      return inTurn(map.id, async () => {
        const plan = await floorPlanOf(map);
        const pts = metresFrom(args.points, plan, 2, 'Points');
        const material = args.material !== undefined ? named(F.WALL_MATERIALS, args.material, 'a wall’s material').id : (plan.walls.find((w) => !w.thick)?.material ?? 'plaster');
        const walled = withWalls(plan, args.closed === true ? [...pts, pts[0]!] : pts, args.thick === true, material);
        if (!walled.added) throw new Refused('There are walls along all of that already.');
        await saveFloor(mapById(map.id)!, walled.plan);
        return { result: { wallsAdded: walled.added, material: F.WALL_MATERIALS.find((w) => w.id === material)?.name }, summary: `Drew walls in ${map.name}` };
      });
    }
    case 'worlds_add_opening': {
      const { map } = floorMap(args.mapId, personId, true);
      return inTurn(map.id, async () => {
        const plan = await floorPlanOf(map);
        const [at] = metresFrom([args.at], plan, 1, 'Where it goes');
        const kind = F.openingKindOf(args.kind !== undefined ? named(F.OPENING_KINDS, args.kind, 'a door or window').id : 'door');
        const hit = F.wallNear(plan, at!, F.PX_PER_M * 0.6);
        if (!hit) throw new Refused('There’s no wall within 60 cm of that point. worlds_get_floor_plan gives the rooms’ corners in metres.');
        const len = F.wallLength(hit.wall) / F.PX_PER_M;
        if (len < kind.width + 0.2) throw new Refused(`That wall is ${len.toFixed(1)} m: too short for a ${kind.name.toLowerCase()} of ${kind.width} m.`);
        const half = kind.width / 2 / len;
        const opening: F.FloorOpening = { id: F.floorId('opening'), wallId: hit.wall.id, t: Math.max(half, Math.min(1 - half, hit.t)), width: kind.width, kind: kind.id };
        await saveFloor(mapById(map.id)!, { ...plan, openings: [...plan.openings, opening].slice(0, F.FLOOR_LIMITS.openings) });
        return { result: { added: kind.name, wallLength: `${len.toFixed(1)} m` }, summary: `Put a ${kind.name.toLowerCase()} in ${map.name}` };
      });
    }
    default:
      throw new Refused(`LiferOS doesn’t know ${tool}.`);
  }
}
