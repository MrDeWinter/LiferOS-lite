import { mapPicture } from '../images';
import * as F from './floor';
import { generateFloor, newFloorSeed, stairsSpot, storeysOf } from './floorGen';
import { furnish } from './floorFurnish';
import * as M from './maps';
import { canvasBlob } from './paintRender';
import { renderFloorPlan } from './floorRender';
import { changeMap, mapsOf, putWorldFile, removeWorldFile, saveMap, worldFileBlob } from './store';

/**
 * Keeping floor plans: a plan as a world file (JSON) and its picture drawn at full size, the map's scale in
 * metres, and its place among its building's storeys (`WorldMap.floor`). A new building is a map per storey, each
 * with its stairs leading into the next (placed assets that lead into maps), and, when asked, furnished
 * (floorFurnish.ts). Used by the floor-plan editor, New map, Leads into, and agents (connector/worldFloor.ts).
 */

const planBlob = (plan: F.FloorPlan) => new Blob([JSON.stringify(plan)], { type: 'application/json' });
const scaleOf = (plan: F.FloorPlan, width: number): M.MapScale => ({ kmPerPx: (1 / F.PX_PER_M / 1000) * (plan.width / width), unit: 'km' });

async function pictureOf(plan: F.FloorPlan) {
  return mapPicture(await canvasBlob(renderFloorPlan(plan, 1)), M.MAP_LIMITS.side, M.MAP_LIMITS.thumb);
}

/**
 * The map's labels for its rooms, when the plan's names are labels: each room's label follows its name (and stays where
 * it was put), a new room gets one at its middle, and a room taken away takes its label.
 */
export function withRoomLabels(map: M.WorldMap, plan: F.FloorPlan, k = map.picture.width / plan.width): M.WorldMap {
  const others = map.labels.filter((l) => !l.room);
  if (plan.names !== 'labels') return others.length === map.labels.length ? map : { ...map, labels: others };
  const mine = new Map(map.labels.filter((l) => l.room).map((l) => [l.room!, l]));
  const layerId = map.layers[map.layers.length - 1]!.id;
  const rooms = plan.rooms.map((r): M.MapLabel => {
    const text = F.roomName(r);
    const was = mine.get(r.id);
    if (was) return { ...was, text };
    const c = F.roomCentre(r.points);
    const xs = r.points.map((p) => p.x);
    const ys = r.points.map((p) => p.y);
    const w = Math.max(...xs) - Math.min(...xs);
    const h = Math.max(...ys) - Math.min(...ys);
    const size = Math.round(Math.max(11, Math.min(0.5 * F.PX_PER_M, w / (text.length * 0.6), h / 3)) * k);
    return { id: M.mapId('label'), layerId, x: Math.round(c.x * k), y: Math.round(c.y * k), text, room: r.id, style: { font: 'serif', size, color: '#2b2320', outline: '#f5efe2', outlineWidth: 3, rotation: 0, bold: true, ...(r.kind === 'corridor' ? { italic: true } : {}) } };
  });
  return { ...map, labels: [...others, ...rooms] };
}

/** Draws the plan and keeps it as the map's picture and plan. Placed assets stay where they are. */
export async function saveFloor(map: M.WorldMap, plan: F.FloorPlan, options: { freshLabels?: boolean } = {}): Promise<M.WorldMap> {
  const clean = F.cleanFloorPlan(plan);
  if (!clean) throw new Error('That floor plan couldn’t be kept.');
  const pic = await pictureOf(clean);
  const pictureId = await putWorldFile(map.worldId, pic.blob);
  const planId = await putWorldFile(map.worldId, planBlob(clean));
  const oldPicture = map.picture.fileId;
  const oldPlan = map.floor?.planFile;
  const building = map.floor?.building ?? F.floorId('building');
  const saved = await changeMap(map.id, (m) => {
    const picture = { fileId: pictureId, width: pic.width, height: pic.height, type: pic.blob.type };
    const sized = m.picture.width === pic.width && m.picture.height === pic.height ? { ...m, picture } : M.rescaleTo(m, picture);
    // Generated again, its rooms are new: their labels start afresh.
    const labels = options.freshLabels ? sized.labels.filter((l) => !l.room) : sized.labels;
    return withRoomLabels({ ...sized, labels, thumb: pic.thumb || m.thumb, scale: scaleOf(clean, pic.width), floor: F.mapFloorOf(clean, planId, building) }, clean, pic.width / clean.width);
  });
  void removeWorldFile(map.worldId, oldPicture).catch(() => {});
  if (oldPlan && oldPlan !== planId) void removeWorldFile(map.worldId, oldPlan).catch(() => {});
  return saved;
}

/** A floor plan map's plan, read from its file. */
export async function floorPlanOf(map: M.WorldMap): Promise<F.FloorPlan> {
  if (!map.floor) throw new Error('That map isn’t a floor plan.');
  const blob = await worldFileBlob(map.worldId, map.floor.planFile);
  if (!blob) throw new Error('The floor plan couldn’t be had here: it may still be on its way from another device.');
  const plan = F.cleanFloorPlan(JSON.parse(await blob.text()));
  if (!plan) throw new Error('The floor plan couldn’t be read.');
  return plan;
}

/** One storey's map, made from its plan (its furniture as placed assets when asked). */
async function storeyMap(input: { worldId: string; name: string; plan: F.FloorPlan; building: string; by: string; decorations?: M.MapDecoration[] }): Promise<M.WorldMap> {
  const pic = await pictureOf(input.plan);
  const pictureId = await putWorldFile(input.worldId, pic.blob);
  const planId = await putWorldFile(input.worldId, planBlob(input.plan));
  const now = new Date().toISOString();
  const base = M.newMap({ id: M.mapId('map'), worldId: input.worldId, name: input.name, picture: { fileId: pictureId, width: pic.width, height: pic.height, type: pic.blob.type }, thumb: pic.thumb, by: input.by, at: now });
  const k = pic.width / input.plan.width;
  return withRoomLabels({
    ...base,
    scale: scaleOf(input.plan, pic.width),
    floor: F.mapFloorOf(input.plan, planId, input.building),
    ...(input.decorations?.length ? { decorations: input.decorations.map((d) => ({ ...d, layerId: base.layers[0]!.id, x: d.x * k, y: d.y * k, size: d.size * k })) } : {}),
  }, input.plan, k);
}

/** The stairs that join one storey to the next (placed assets that lead into each other's maps). */
function stairsBetween(lower: M.WorldMap, upper: M.WorldMap, lowerPlan: F.FloorPlan, upperPlan: F.FloorPlan, theme: F.FloorTheme): { lower: M.MapDecoration; upper: M.MapDecoration } | null {
  const a = stairsSpot(lowerPlan);
  const b = stairsSpot(upperPlan);
  if (!a || !b) return null;
  const kL = lower.picture.width / lowerPlan.width;
  const kU = upper.picture.width / upperPlan.width;
  const asset = theme === 'scifi' ? 'lift' : 'stairs';
  const size = 2.6 * F.PX_PER_M;
  const one = (at: { x: number; y: number }, k: number, to: M.WorldMap, up: boolean): M.MapDecoration => ({
    id: M.mapId('deco'),
    layerId: (up ? lower : upper).layers[0]!.id,
    asset: asset === 'lift' ? 'lift' : up ? 'stairs' : 'stairs',
    x: Math.round(at.x * k),
    y: Math.round(at.y * k),
    size: Math.round(size * k),
    rotation: up ? 0 : 180,
    opacity: 1,
    name: `${up ? 'Up to' : 'Down to'} ${F.storeyName(F.cleanMapFloor(to.floor)?.storey ?? 0).toLowerCase()}`,
    mapId: to.id,
  });
  return { lower: one(a, kL, upper, true), upper: one(b, kU, lower, false) };
}

/**
 * A new building: a map for each storey (its cellar, its ground floor, the floors above), generated from choices or
 * empty to draw by hand, their stairs leading into each other, furnished when asked. Answers its ground floor.
 */
export async function newBuilding(input: { worldId: string; name: string; choices?: Partial<F.FloorChoices> | null; seed?: number; by: string }): Promise<M.WorldMap> {
  const seed = input.seed ?? newFloorSeed();
  const building = F.floorId('building');
  const choices = F.cleanFloorChoices(input.choices ?? {});
  const storeys = input.choices ? storeysOf(choices) : [0];
  const plans = storeys.map((s) => (input.choices ? generateFloor(choices, seed, s) : { ...F.emptyFloor(24, 18, seed, choices), storey: s }));
  const named = (s: number) => (storeys.length > 1 ? `${input.name}: ${F.storeyName(s)}` : input.name);
  const maps: M.WorldMap[] = [];
  for (let i = 0; i < plans.length; i += 1) {
    const plan = plans[i]!;
    maps.push(await storeyMap({ worldId: input.worldId, name: named(plan.storey), plan, building, by: input.by, decorations: input.choices && choices.furnish ? furnish(plan, seed, { people: choices.people }) : [] }));
  }
  // Stairs between each storey and the next.
  for (let i = 0; i + 1 < maps.length; i += 1) {
    const st = stairsBetween(maps[i]!, maps[i + 1]!, plans[i]!, plans[i + 1]!, choices.theme);
    if (!st) continue;
    maps[i] = { ...maps[i]!, decorations: [...(maps[i]!.decorations ?? []), st.lower] };
    maps[i + 1] = { ...maps[i + 1]!, decorations: [...(maps[i + 1]!.decorations ?? []), st.upper] };
  }
  const saved: M.WorldMap[] = [];
  for (const m of maps) saved.push(await saveMap(m));
  return saved.find((m) => m.floor?.storey === 0) ?? saved[0]!;
}

/** A building's storeys, lowest first. */
export const storeysOfBuilding = (worldId: string, building: string) => mapsOf(worldId).filter((m) => m.floor?.building === building).sort((a, b) => a.floor!.storey - b.floor!.storey);

/** A storey added above the top one or below the lowest, with stairs to it: generated like the others, or empty with the same outside walls. */
export async function addStorey(map: M.WorldMap, where: 'up' | 'down', by: string): Promise<M.WorldMap> {
  if (!map.floor) throw new Error('That map isn’t a floor plan.');
  const storeys = storeysOfBuilding(map.worldId, map.floor.building);
  const edge = where === 'up' ? storeys[storeys.length - 1]! : storeys[0]!;
  const edgePlan = await floorPlanOf(edge);
  const storey = edge.floor!.storey + (where === 'up' ? 1 : -1);
  if (storey < -3 || storey > 9) throw new Error('A building has three cellars and nine floors above at most.');
  const generated = edgePlan.rooms.length > 0 && edgePlan.choices && edgePlan.walls.some((w) => w.id.startsWith('wall-'));
  const plan: F.FloorPlan = generated ? generateFloor(edgePlan.choices, edgePlan.seed, storey) : { ...edgePlan, storey, rooms: [], openings: [], walls: edgePlan.walls.filter((w) => w.thick) };
  const base = edge.name.replace(/:\s[^:]*$/, '');
  const made = await storeyMap({ worldId: map.worldId, name: `${base}: ${F.storeyName(storey)}`, plan, building: map.floor.building, by, decorations: generated && plan.choices.furnish ? furnish(plan, plan.seed, { people: plan.choices.people }) : [] });
  const [lower, upper, lowerPlan, upperPlan] = where === 'up' ? [edge, made, edgePlan, plan] : [made, edge, plan, edgePlan];
  const st = stairsBetween(lower, upper, lowerPlan, upperPlan, plan.choices.theme);
  const withStairs = st ? { ...made, decorations: [...(made.decorations ?? []), where === 'up' ? st.upper : st.lower] } : made;
  const saved = await saveMap(withStairs);
  if (st) await changeMap(edge.id, (m) => ({ ...m, decorations: [...(m.decorations ?? []), where === 'up' ? st.lower : st.upper] }), { by });
  return saved;
}

/** A plan generated again for a storey: its furniture (placed by LiferOS) put in again, the rest kept. */
export async function regenerateStorey(map: M.WorldMap, plan: F.FloorPlan): Promise<M.WorldMap> {
  const saved = await saveFloor(map, plan, { freshLabels: true });
  const k = saved.picture.width / plan.width;
  const furniture = plan.choices.furnish ? furnish(plan, plan.seed, { people: plan.choices.people }).map((d: M.MapDecoration) => ({ ...d, layerId: saved.layers[0]!.id, x: d.x * k, y: d.y * k, size: d.size * k })) : [];
  return changeMap(saved.id, (m) => ({ ...m, decorations: [...(m.decorations ?? []).filter((d) => !d.fromPlan), ...furniture] }));
}
