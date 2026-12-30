import { mapPicture } from '../images';
import * as M from './maps';
import { SPACE_SPEEDS, type World } from './model';
import { canvasBlob } from './paintRender';
import * as S from './space';
import { renderSky } from './spaceRender';
import { changeMap, putWorldFile, removeWorldFile, saveMap, saveWorld, worldById } from './store';

/**
 * Keeping a space map: its sky drawn at full size as the map's picture (the old one taken away), its star
 * systems' pins and lanes, its bodies' pins placed on their orbits, and its scale: a galaxy's from its span (light-years
 * or parsecs), a star system's in astronomical units when it's drawn to scale (neatly spaced, it has none). The first
 * space map of a world gives it speeds for space (sublight, a jump drive) beside its others. Used by the sky editor,
 * New map, a pin's Leads into and agents' space tools (connector/worldSpace.ts).
 */

export const SPACE_W = 3600;
export const SPACE_H = 2700;

/** A space map's scale from its sky (or none for a neatly spaced system). */
export function skyScale(sky: S.Sky, width: number, height: number): M.MapScale | undefined {
  if (sky.kind === 'galaxy') {
    const span = sky.span ?? { across: 120_000, unit: 'ly' as const };
    return { kmPerPx: (span.across * M.unitOf(span.unit).km) / width, unit: span.unit };
  }
  if (!sky.system) return undefined;
  const { pxPerAu } = S.layoutSystem(sky.system, width, height);
  return pxPerAu ? { kmPerPx: M.unitOf('au').km / pxPerAu, unit: 'au' } : undefined;
}

/** The map as it will be with this sky (and, for a galaxy, these pins and lanes): pins placed, lanes kept, its scale. */
export function withSky(m: M.WorldMap, sky: S.Sky, pins?: M.MapPin[], lanes?: M.MapLane[]): M.WorldMap {
  let next: M.WorldMap = { ...m, sky, ...(pins ? { pins } : {}) };
  if (sky.kind === 'system' && sky.system) next = { ...next, pins: S.syncBodyPins(next, sky.system) };
  const ids = new Set(next.pins.map((p) => p.id));
  const kept = S.cleanLanes(lanes ?? next.lanes ?? [], ids);
  const scale = skyScale(sky, next.picture.width, next.picture.height);
  const { scale: _old, lanes: _l, ...rest } = next;
  return { ...rest, ...(kept.length ? { lanes: kept } : {}), ...(scale ? { scale } : {}) };
}

/** Draws the sky and keeps it as the map's picture, with its pins, lanes and scale. */
export async function saveSky(map: M.WorldMap, sky: S.Sky, pins?: M.MapPin[], lanes?: M.MapLane[], by?: string): Promise<M.WorldMap> {
  const clean = S.cleanSky(sky);
  if (!clean) throw new Error('That sky couldn’t be kept.');
  const pic = await mapPicture(await canvasBlob(renderSky(clean, map.picture.width, map.picture.height, 1), 'image/webp', 0.92), M.MAP_LIMITS.side, M.MAP_LIMITS.thumb);
  const pictureId = await putWorldFile(map.worldId, pic.blob);
  const oldPicture = map.picture.fileId;
  const saved = await changeMap(
    map.id,
    (m) => {
      const picture = { fileId: pictureId, width: pic.width, height: pic.height, type: pic.blob.type };
      const sized = m.picture.width === pic.width && m.picture.height === pic.height ? { ...m, picture } : M.rescaleTo(m, picture);
      return { ...withSky(sized, clean, pins, lanes), thumb: pic.thumb || m.thumb };
    },
    by ? { by } : undefined,
  );
  void removeWorldFile(map.worldId, oldPicture).catch(() => {});
  return saved;
}

/** Gives a world speeds for space beside its others, once. */
export async function withSpaceSpeeds(world: World): Promise<void> {
  const speeds = world.travel ?? [];
  if (speeds.some((s) => s.unit === 'ly' || s.unit === 'au')) return;
  const base = speeds.length ? speeds : (await import('./model')).DEFAULT_SPEEDS;
  await saveWorld({ ...world, travel: [...base, ...SPACE_SPEEDS.filter((s) => !base.some((b) => b.id === s.id))].slice(0, 12) });
}

/** A new galaxy or star system map. A galaxy can come with star systems scattered on it and joined by hyperlanes. */
export async function newSpaceMap(input: {
  worldId: string;
  name: string;
  kind: 'galaxy' | 'system';
  span?: S.SkySpan;
  galaxy?: Partial<S.Galaxy>;
  systems?: number;
  star?: S.StarKind;
  starName?: string;
  planets?: number;
  seed?: number;
  by: string;
}): Promise<M.WorldMap> {
  const seed = input.seed ?? Math.floor(Math.random() * 999_999) + 1;
  let sky = S.newSky(input.kind, seed, input.galaxy, input.span);
  if (input.kind === 'system') sky = { ...sky, system: S.generateSystem({ star: input.star ?? 'yellow', ...(input.starName ? { name: input.starName } : {}), ...(input.planets !== undefined ? { planets: input.planets } : {}), seed }) };
  const pic = await mapPicture(await canvasBlob(renderSky(sky, SPACE_W, SPACE_H, 1), 'image/webp', 0.92), M.MAP_LIMITS.side, M.MAP_LIMITS.thumb);
  const pictureId = await putWorldFile(input.worldId, pic.blob);
  const now = new Date().toISOString();
  let map: M.WorldMap = M.newMap({ id: M.mapId('map'), worldId: input.worldId, name: input.name, picture: { fileId: pictureId, width: pic.width, height: pic.height, type: pic.blob.type }, thumb: pic.thumb, by: input.by, at: now });
  // The picture may have been made smaller: the sky is drawn for its own size.
  let pins: M.MapPin[] | undefined;
  let lanes: M.MapLane[] | undefined;
  if (input.kind === 'galaxy' && input.systems) {
    pins = S.scatterSystems(sky, map.picture.width, map.picture.height, input.systems, seed, map.layers[0]!.id);
    lanes = S.joinSystems(pins, [], 0.4, seed);
  }
  map = withSky(map, sky, pins, lanes);
  const world = worldById(input.worldId);
  if (world) await withSpaceSpeeds(world).catch(() => {});
  return saveMap(map);
}
