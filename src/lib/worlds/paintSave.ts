import { mapPicture } from '../images';
import * as M from './maps';
import * as P from './paint';
import { canvasBlob, gridToPng, pngToGrid, renderPainted, type PaintScene } from './paintRender';
import { changeMap, putWorldFile, removeWorldFile, saveMap, worldFileUrl } from './store';
import { generateLand, type LandChoices } from './paintGen';

/**
 * Keeping a painted map (Stage 8; round two, Stage 9): its picture rendered at full size and its grid (terrain and
 * heights) as world files, the old ones taken away; a painting read back for drawing; a new painted map. Used by the
 * painting screen and by agents' painting tools (connector/worldPaint.ts).
 */

const paintedOf = (scene: PaintScene, gridFile: string): P.PaintedMap => ({
  gridFile,
  cols: scene.cols,
  rows: scene.rows,
  around: scene.around,
  lines: scene.lines,
  seed: scene.seed,
  roughness: scene.roughness,
  relief: scene.relief,
  contours: scene.contours,
  peaks: scene.peaks,
  ...(scene.ripples ? { ripples: true } : {}),
  ...(scene.ownColor ? { ownColor: scene.ownColor } : {}),
  ...(scene.wrap ? { wrap: true } : {}),
});

/** Renders the painting and keeps it as the map's picture and grid. */
export async function savePainting(map: M.WorldMap, scene: PaintScene): Promise<M.WorldMap> {
  const canvas = renderPainted(scene, 1);
  const pic = await mapPicture(await canvasBlob(canvas), M.MAP_LIMITS.side, M.MAP_LIMITS.thumb);
  const pictureId = await putWorldFile(map.worldId, pic.blob);
  const gridId = await putWorldFile(map.worldId, await gridToPng(scene.grid, scene.heights, scene.cols, scene.rows));
  const oldPicture = map.picture.fileId;
  const oldGrid = map.painted?.gridFile;
  const saved = await changeMap(map.id, (m) => {
    const picture = { fileId: pictureId, width: pic.width, height: pic.height, type: pic.blob.type };
    const sized = m.picture.width === pic.width && m.picture.height === pic.height ? { ...m, picture } : M.rescaleTo(m, picture);
    return { ...sized, thumb: pic.thumb || m.thumb, painted: paintedOf(scene, gridId) };
  });
  void removeWorldFile(map.worldId, oldPicture).catch(() => {});
  if (oldGrid && oldGrid !== gridId) void removeWorldFile(map.worldId, oldGrid).catch(() => {});
  return saved;
}

/** A painting as it's kept, read back for drawing (its cells and heights from their file). */
export async function sceneOf(map: M.WorldMap): Promise<PaintScene> {
  const p = map.painted;
  if (!p) throw new Error('That map isn’t a painted one.');
  const url = await worldFileUrl(map.worldId, p.gridFile);
  const { grid, heights } = url ? await pngToGrid(url, p.cols, p.rows) : { grid: P.blankGrid(p.cols, p.rows), heights: P.blankHeights(p.cols, p.rows) };
  return { grid, heights, cols: p.cols, rows: p.rows, lines: p.lines, seed: p.seed, around: p.around, roughness: p.roughness, relief: p.relief, contours: p.contours, peaks: p.peaks, ...(p.ripples ? { ripples: true } : {}), ...(p.ownColor ? { ownColor: p.ownColor } : {}), ...(p.wrap ? { wrap: true } : {}) };
}

/** A new painted map: all surroundings, at one of the sizes, with its scale set. */
export async function newPaintedMap(input: { worldId: string; name: string; size: P.PaintSizeId; around?: string; by: string; land?: Partial<LandChoices> | null; roundKm?: number }): Promise<M.WorldMap> {
  const size = P.PAINT_SIZES.find((s) => s.id === input.size) ?? P.PAINT_SIZES[0];
  const cols = size.width / P.CELL;
  const rows = size.height / P.CELL;
  const seed = Math.floor(Math.random() * 999_999) + 1;
  const scene: PaintScene = { grid: P.blankGrid(cols, rows), heights: P.blankHeights(cols, rows), cols, rows, lines: [], seed, around: P.aroundOf(input.around).id, roughness: 'natural', relief: true, contours: false, peaks: false, ...(size.wrap ? { wrap: true } : {}) };
  // Generated land to start with.
  if (input.land) {
    const g = generateLand(cols, rows, size.wrap, { seed, ...input.land });
    scene.grid = g.grid;
    scene.heights = g.heights;
    scene.lines = g.rivers;
  }
  const canvas = renderPainted(scene, 1);
  const pic = await mapPicture(await canvasBlob(canvas), M.MAP_LIMITS.side, M.MAP_LIMITS.thumb);
  const pictureId = await putWorldFile(input.worldId, pic.blob);
  const gridId = await putWorldFile(input.worldId, await gridToPng(scene.grid, scene.heights, cols, rows));
  const now = new Date().toISOString();
  const map: M.WorldMap = {
    ...M.newMap({ id: M.mapId('map'), worldId: input.worldId, name: input.name, picture: { fileId: pictureId, width: pic.width, height: pic.height, type: pic.blob.type }, thumb: pic.thumb, by: input.by, at: now }),
    scale: { kmPerPx: (size.wrap && input.roundKm ? input.roundKm / size.width : size.kmPerPx) * (size.width / pic.width), unit: 'km' },
    painted: paintedOf(scene, gridId),
  };
  return saveMap(map);
}
