import { useEffect, useSyncExternalStore } from 'react';
import DOMPurify from 'dompurify';
import { forgetOwnAsset, isOwnAssetId, MAX_OWN_ASSETS, onOwnAssets, ownAssetReady, ownAssetsVersion, registerOwnAsset, type OwnAsset } from './mapAssets';
import { cleanWorld, type World } from './model';
import type { WorldMap } from './maps';
import { changeMap, mapsOf, putWorldFile, removeWorldFile, saveWorld, worldById, worldFileBlob } from './store';

/**
 * A world's own map assets: pictures an author brings in (SVG, PNG, WebP or JPEG), kept as the world's
 * files and listed in `World.assets`, so they travel with the world (its members, its zip, its published sites).
 * As a world opens its assets are read once and made known to the drawing code (mapAssets.ts): a short blob:
 * address for the screen, and a data: copy for pictures (saved maps, the phone's). Browser only.
 */

const blobToDataUrl = (blob: Blob) =>
  new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => no(r.error);
    r.readAsDataURL(blob);
  });

const reading = new Set<string>();

/** Reads a world's own assets that aren't known yet; answers when every one is (or couldn't be read). */
export async function loadOwnAssets(world: Pick<World, 'id' | 'assets'>): Promise<void> {
  const todo = (world.assets ?? []).filter((a) => !ownAssetReady(a.id) && !reading.has(a.id));
  for (const a of world.assets ?? []) registerOwnAsset(a);
  await Promise.all(
    todo.map(async (a) => {
      reading.add(a.id);
      try {
        const blob = await worldFileBlob(world.id, a.fileId);
        if (!blob) return;
        const typed = blob.type === a.type ? blob : new Blob([blob], { type: a.type });
        registerOwnAsset(a, { live: URL.createObjectURL(typed), inline: await blobToDataUrl(typed) });
      } catch {
        // A file that can't be read draws as a question mark; the next opening tries again.
      } finally {
        reading.delete(a.id);
      }
    }),
  );
}

/** Keeps a world's own assets known while it's open, and redraws when one is read. Answers a number that changes. */
export function useOwnAssets(world: Pick<World, 'id' | 'assets'> | null): number {
  const version = useSyncExternalStore(onOwnAssets, ownAssetsVersion, ownAssetsVersion);
  const key = world ? `${world.id}:${(world.assets ?? []).map((a) => `${a.id}/${a.fileId}/${a.name}`).join(',')}` : '';
  useEffect(() => {
    if (world) void loadOwnAssets(world);
    // Read again only when the list itself changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return version;
}

// ---- Bringing assets in ----

export const OWN_ASSET_FILES = '.svg,.png,.webp,.jpg,.jpeg,image/svg+xml,image/png,image/webp,image/jpeg';
const MAX_SVG_BYTES = 400_000;
const MAX_PICTURE_SIDE = 512;

const newOwnId = () => `own-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const nameFromFile = (name: string) =>
  name
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^./, (c) => c.toUpperCase())
    .slice(0, 60) || 'My asset';

/** An SVG made safe to keep and draw: no scripts, no event handlers, no outside addresses; with a size. */
export function cleanSvgAsset(text: string): { svg: string; width: number; height: number } {
  if (new Blob([text]).size > MAX_SVG_BYTES) throw new Error('That SVG is larger than 400 KB. Simplify it (fewer points) or save it as a PNG.');
  const clean = DOMPurify.sanitize(text, { USE_PROFILES: { svg: true, svgFilters: true }, FORBID_TAGS: ['script', 'foreignObject', 'a'], FORBID_ATTR: ['onload', 'onclick', 'onerror'] });
  const doc = new DOMParser().parseFromString(clean, 'image/svg+xml');
  const root = doc.documentElement;
  if (!root || root.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) throw new Error('That file isn’t an SVG LiferOS can read.');
  // Nothing from outside: an asset draws from what's in it.
  for (const el of Array.from(root.querySelectorAll('*'))) {
    for (const attr of ['href', 'xlink:href']) {
      const v = el.getAttribute(attr);
      if (v && !v.startsWith('#') && !v.startsWith('data:image/')) el.removeAttribute(attr);
    }
  }
  root.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const vb = (root.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number);
  const num = (v: string | null) => (v && /^[\d.]+(px)?$/.test(v) ? parseFloat(v) : 0);
  let width = vb.length === 4 && vb[2]! > 0 ? vb[2]! : num(root.getAttribute('width'));
  let height = vb.length === 4 && vb[3]! > 0 ? vb[3]! : num(root.getAttribute('height'));
  if (!width || !height) {
    width = 100;
    height = 100;
  }
  if (!root.getAttribute('viewBox')) root.setAttribute('viewBox', `0 0 ${width} ${height}`);
  // Drawn at the box it's given.
  root.removeAttribute('width');
  root.removeAttribute('height');
  return { svg: new XMLSerializer().serializeToString(root), width, height };
}

/** A picture made small enough to keep (512 px on its longer side), its see-through parts kept. */
async function shrinkPicture(file: Blob): Promise<{ blob: Blob; width: number; height: number }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, no) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => no(new Error('That picture couldn’t be opened here. Try a PNG.'));
      i.src = url;
    });
    const k = Math.min(1, MAX_PICTURE_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const width = Math.max(1, Math.round(img.naturalWidth * k));
    const height = Math.max(1, Math.round(img.naturalHeight * k));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d')!.drawImage(img, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/webp', 0.9));
    if (!blob) throw new Error('That picture couldn’t be made smaller here.');
    return { blob, width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Brings files in as the world's own assets. Answers what came in and, in words, what didn't. */
export async function importOwnAssets(worldId: string, files: File[]): Promise<{ added: OwnAsset[]; refused: string[] }> {
  const world = worldById(worldId);
  if (!world) throw new Error('That world isn’t here any more.');
  const room = MAX_OWN_ASSETS - (world.assets?.length ?? 0);
  const added: OwnAsset[] = [];
  const refused: string[] = [];
  for (const file of files) {
    if (added.length >= room) {
      refused.push(`${file.name}: a world keeps ${MAX_OWN_ASSETS} of its own assets at most.`);
      continue;
    }
    try {
      const isSvg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
      let blob: Blob;
      let width: number;
      let height: number;
      if (isSvg) {
        const svg = cleanSvgAsset(await file.text());
        blob = new Blob([svg.svg], { type: 'image/svg+xml' });
        ({ width, height } = svg);
      } else if (/^image\/(png|webp|jpeg)$/.test(file.type) || /\.(png|webp|jpe?g)$/i.test(file.name)) {
        ({ blob, width, height } = await shrinkPicture(file));
      } else {
        refused.push(`${file.name}: bring in an SVG, PNG, WebP or JPEG.`);
        continue;
      }
      const fileId = await putWorldFile(worldId, blob);
      const asset: OwnAsset = { id: newOwnId(), name: nameFromFile(file.name), group: 'own', fileId, type: blob.type, width: Math.round(width), height: Math.round(height) };
      added.push(asset);
      // Known at once, so it can be stamped before the world is saved and read again.
      registerOwnAsset(asset, { live: URL.createObjectURL(blob), inline: await blobToDataUrl(blob) });
    } catch (e) {
      refused.push(`${file.name}: ${(e as Error).message}`);
    }
  }
  if (added.length) {
    const now = worldById(worldId)!;
    await saveWorld({ ...now, assets: [...(now.assets ?? []), ...added] });
  }
  return { added, refused };
}

/**
 * An SVG an agent wrote, brought in as one of the world's own assets, cleaned exactly as the person's files
 * are (no scripts, no event handlers, nothing from outside). Answers the asset.
 */
export async function addOwnSvg(worldId: string, input: { name: string; svg: string; group?: OwnAsset['group']; words?: string }): Promise<OwnAsset> {
  const world = worldById(worldId);
  if (!world) throw new Error('That world isn’t here any more.');
  if ((world.assets?.length ?? 0) >= MAX_OWN_ASSETS) throw new Error(`A world keeps ${MAX_OWN_ASSETS} of its own assets at most.`);
  const svg = cleanSvgAsset(input.svg);
  if (!/<(path|rect|circle|ellipse|polygon|polyline|line|text|image|use|g)\b/i.test(svg.svg)) throw new Error('That SVG draws nothing (no shapes were left once it was made safe).');
  const blob = new Blob([svg.svg], { type: 'image/svg+xml' });
  const fileId = await putWorldFile(worldId, blob);
  const words = input.words?.trim().slice(0, 200);
  const asset: OwnAsset = { id: newOwnId(), name: input.name.trim().slice(0, 60) || 'An asset', group: input.group && input.group !== 'furniture' ? input.group : 'own', fileId, type: 'image/svg+xml', width: Math.round(svg.width), height: Math.round(svg.height), ...(words ? { words } : {}) };
  registerOwnAsset(asset, { live: URL.createObjectURL(blob), inline: await blobToDataUrl(blob) });
  const now = worldById(worldId)!;
  await saveWorld({ ...now, assets: [...(now.assets ?? []), asset] });
  return asset;
}

/** Renames one of the world's own assets (and its search words). */
export async function renameOwnAsset(worldId: string, id: string, name: string): Promise<void> {
  const world = worldById(worldId);
  const n = name.trim().slice(0, 60);
  if (!world || !n || !isOwnAssetId(id)) return;
  const assets = (world.assets ?? []).map((a) => (a.id === id ? { ...a, name: n } : a));
  const saved = await saveWorld({ ...world, assets });
  const a = cleanWorld(saved)?.assets?.find((x) => x.id === id);
  if (a) registerOwnAsset(a);
}

/** How many times an own asset is on the world's maps (placed, or a pin's look). */
export const ownAssetUse = (maps: WorldMap[], id: string) => maps.reduce((n, m) => n + (m.decorations ?? []).filter((d) => d.asset === id).length + m.pins.filter((p) => p.asset === id).length, 0);

/** Takes one of the world's own assets away: off the maps it's on (pins keep their place, with their own face), out of the list, and its file. */
export async function removeOwnAsset(worldId: string, id: string): Promise<void> {
  const world = worldById(worldId);
  const asset = world?.assets?.find((a) => a.id === id);
  if (!world || !asset) return;
  for (const m of mapsOf(worldId)) {
    if (!ownAssetUse([m], id)) continue;
    await changeMap(m.id, (x) => ({
      ...x,
      ...(x.decorations ? { decorations: x.decorations.filter((d) => d.asset !== id) } : {}),
      pins: x.pins.map((p) => {
        if (p.asset !== id) return p;
        const { asset: _a, ...rest } = p;
        return rest;
      }),
    }));
  }
  await saveWorld({ ...world, assets: (world.assets ?? []).filter((a) => a.id !== id) });
  await removeWorldFile(worldId, asset.fileId).catch(() => undefined);
  forgetOwnAsset(id);
}
