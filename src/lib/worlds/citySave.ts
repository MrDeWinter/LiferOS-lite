import { mapPicture } from '../images';
import * as C from './city';
import { generateCity, newSeed } from './cityGen';
import * as M from './maps';
import { canvasBlob } from './paintRender';
import { renderCity } from './cityRender';
import { changeMap, putWorldFile, removeWorldFile, saveMap, worldFileBlob } from './store';

/**
 * Keeping a city map: its plan as a world file (JSON), its picture drawn at full size, the old ones taken
 * away, and the map's scale in metres. A plan is read back from its file for the editor and agents. Used by the city
 * editor, New map, a pin's Leads into, and agents' city tools (connector/worldCity.ts).
 */

const planBlob = (plan: C.CityPlan) => new Blob([JSON.stringify(plan)], { type: 'application/json' });
const scaleOf = (plan: C.CityPlan, width: number): M.MapScale => ({ kmPerPx: (plan.metresPerPx * (plan.width / width)) / 1000, unit: 'km' });

/** Draws the plan and keeps it as the map's picture and plan. */
export async function saveCity(map: M.WorldMap, plan: C.CityPlan): Promise<M.WorldMap> {
  const clean = C.cleanCityPlan(plan);
  if (!clean) throw new Error('That city plan couldn’t be kept.');
  const pic = await mapPicture(await canvasBlob(await renderCity(clean, 1)), M.MAP_LIMITS.side, M.MAP_LIMITS.thumb);
  const pictureId = await putWorldFile(map.worldId, pic.blob);
  const planId = await putWorldFile(map.worldId, planBlob(clean));
  const oldPicture = map.picture.fileId;
  const oldPlan = map.city?.planFile;
  const saved = await changeMap(map.id, (m) => {
    const picture = { fileId: pictureId, width: pic.width, height: pic.height, type: pic.blob.type };
    const sized = m.picture.width === pic.width && m.picture.height === pic.height ? { ...m, picture } : M.rescaleTo(m, picture);
    return { ...sized, thumb: pic.thumb || m.thumb, scale: scaleOf(clean, pic.width), city: C.mapCityOf(clean, planId) };
  });
  void removeWorldFile(map.worldId, oldPicture).catch(() => {});
  if (oldPlan && oldPlan !== planId) void removeWorldFile(map.worldId, oldPlan).catch(() => {});
  return saved;
}

/** A city map's plan, read from its file. */
export async function planOf(map: M.WorldMap): Promise<C.CityPlan> {
  if (!map.city) throw new Error('That map isn’t a city map.');
  const blob = await worldFileBlob(map.worldId, map.city.planFile);
  if (!blob) throw new Error('The city’s plan couldn’t be had here: it may still be on its way from another device.');
  const plan = C.cleanCityPlan(JSON.parse(await blob.text()));
  if (!plan) throw new Error('The city’s plan couldn’t be read.');
  return plan;
}

/** A new city map: generated from choices, or empty to build by hand. */
export async function newCityMap(input: { worldId: string; name: string; choices?: Partial<C.CityChoices> | null; size?: C.CitySize; seed?: number; by: string }): Promise<M.WorldMap> {
  const plan = input.choices ? generateCity({ ...input.choices, ...(input.size ? { size: input.size } : {}) }, input.seed ?? newSeed()) : C.emptyPlan(input.size ?? 'town', input.seed ?? newSeed());
  const pic = await mapPicture(await canvasBlob(await renderCity(plan, 1)), M.MAP_LIMITS.side, M.MAP_LIMITS.thumb);
  const pictureId = await putWorldFile(input.worldId, pic.blob);
  const planId = await putWorldFile(input.worldId, planBlob(plan));
  const now = new Date().toISOString();
  const map: M.WorldMap = {
    ...M.newMap({ id: M.mapId('map'), worldId: input.worldId, name: input.name, picture: { fileId: pictureId, width: pic.width, height: pic.height, type: pic.blob.type }, thumb: pic.thumb, by: input.by, at: now }),
    scale: scaleOf(plan, pic.width),
    city: C.mapCityOf(plan, planId),
  };
  return saveMap(map);
}
