import { useSyncExternalStore } from 'react';
import type { GifItem } from './giphy';

/**
 * The LiferOS GIF library: GIFs someone saved (with their tags) and the ones
 * used recently in documents or covers. Kept in this browser; items record
 * who saved them so the library can move into the shared Workspace later.
 */
export interface SavedGif extends GifItem {
  tags: string[];
  savedAt: string;
  savedBy?: string;
}

interface LibraryState {
  saved: SavedGif[];
  /** Most recent first. */
  recent: GifItem[];
}

const STORAGE_KEY = 'liferos.gifs.v1';
const EVENT = 'liferos:gifs-changed';
const RECENT_MAX = 40;

let cache: LibraryState | null = null;

function read(): LibraryState {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<LibraryState>) : {};
    cache = { saved: parsed.saved ?? [], recent: parsed.recent ?? [] };
  } catch {
    cache = { saved: [], recent: [] };
  }
  return cache;
}

function write(next: LibraryState) {
  cache = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* storage full: the change lasts until reload */
  }
  window.dispatchEvent(new Event(EVENT));
}

export const normalizeTag = (t: string) => t.trim().toLowerCase().replace(/\s+/g, ' ');
const uniqTags = (tags: string[]) => [...new Set(tags.map(normalizeTag).filter(Boolean))];

export function isSaved(id: string) {
  return read().saved.some((g) => g.id === id);
}

export function saveGif(item: GifItem, tags: string[] = [], savedBy?: string) {
  const s = read();
  const existing = s.saved.find((g) => g.id === item.id);
  if (existing) {
    updateTags(item.id, [...existing.tags, ...tags]);
    return;
  }
  write({ ...s, saved: [{ ...item, tags: uniqTags(tags), savedAt: new Date().toISOString(), savedBy }, ...s.saved] });
}

export function removeGif(id: string) {
  const s = read();
  write({ ...s, saved: s.saved.filter((g) => g.id !== id) });
}

export function updateTags(id: string, tags: string[]) {
  const s = read();
  write({ ...s, saved: s.saved.map((g) => (g.id === id ? { ...g, tags: uniqTags(tags) } : g)) });
}

/** Remember a GIF that was just put into a document or cover. */
export function markUsed(item: GifItem) {
  const s = read();
  write({ ...s, recent: [item, ...s.recent.filter((g) => g.id !== item.id)].slice(0, RECENT_MAX) });
}

/** Every tag in the library with how many GIFs carry it, most used first. */
export function libraryTags(saved: SavedGif[]): { tag: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const g of saved) for (const t of g.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts.entries()].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/** A GIF from any link (e.g. one you saved elsewhere). */
export function gifFromLink(url: string, title?: string): GifItem {
  let hash = 0;
  for (const ch of url) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const name = title?.trim() || decodeURIComponent(url.split('/').pop() || 'GIF').replace(/\.(gif|webp|mp4)(\?.*)?$/i, '').replace(/[-_]+/g, ' ');
  return { id: `link:${hash.toString(36)}`, source: 'link', title: name || 'GIF', url, previewUrl: url, width: 480, height: 270, pageUrl: url };
}

function subscribe(onChange: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY) return;
    cache = null;
    onChange();
  };
  window.addEventListener(EVENT, onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener('storage', onStorage);
  };
}

/** The saved and recent GIFs as they are now (outside React: the phone's GIF picker). */
export const gifLibrary = (): LibraryState => read();

export function useGifLibrary(): LibraryState {
  return useSyncExternalStore(subscribe, read, read);
}
