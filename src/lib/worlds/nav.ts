import { useSyncExternalStore } from 'react';

/**
 * Where the person is in Pages' tabs and in Worlds (kept per person on this device), shared by the Pages wing and
 * LiferOS's sidebar, which shows the open world's cards in place of the notebooks while Worlds is open. What's open
 * beside the work (the side panel) is a short history, not kept.
 */

export type PagesTab = 'doc' | 'kanban' | 'worlds';
export type WorldView = 'home' | 'stories' | 'story' | 'book' | 'cards' | 'card' | 'maps' | 'map' | 'timelines' | 'timeline' | 'trees' | 'tree' | 'canvases' | 'canvas' | 'sites' | 'site' | 'languages' | 'language';
const VIEWS: WorldView[] = ['home', 'stories', 'story', 'book', 'cards', 'card', 'maps', 'map', 'timelines', 'timeline', 'trees', 'tree', 'canvases', 'canvas', 'sites', 'site', 'languages', 'language'];

export interface WorldsNav {
  tab: PagesTab;
  worldId: string | null;
  view: WorldView;
  cardId: string | null;
  /** The Cards view's type filter ('' = every type) and its look. */
  typeFilter: string;
  cardsLook: 'gallery' | 'table';
  /** The open map, and the maps it was reached through (a city's map from the coast's), top first. */
  mapId: string | null;
  mapTrail: string[];
  /** A pin or region to show when the map opens (from a card's "On maps"). Not kept. */
  mapFocus: string | null;
  /** The open timeline and tree (and the tree's version). */
  timelineId: string | null;
  treeId: string | null;
  versionId: string | null;
  /** An event, age or person to show when a timeline or tree opens (from a card). Not kept. */
  focusId: string | null;
  /** The open story and chapter. */
  storyId: string | null;
  chapterId: string | null;
  /** The open canvas. */
  canvasId: string | null;
  /** The published site being set up. */
  siteId: string | null;
  /** The era the world is seen in, by world; none means the world as it always is. */
  eras: Record<string, string>;
  /** The open language. */
  languageId: string | null;
  /** Cards opened beside the work, the last one showing; "spot:<name>" is a name that isn't a card yet. */
  side: string[];
  /** Something another part of LiferOS asked the Worlds tab to open (the sidebar's New card). Not kept. */
  ask: 'new-card' | null;
}

const DEFAULT: WorldsNav = { tab: 'doc', worldId: null, view: 'home', cardId: null, typeFilter: '', cardsLook: 'gallery', mapId: null, mapTrail: [], mapFocus: null, timelineId: null, treeId: null, versionId: null, focusId: null, storyId: null, chapterId: null, canvasId: null, siteId: null, eras: {}, languageId: null, side: [], ask: null };
const KEY = (personId: string) => `liferos.worlds.nav.v1.${personId}`;

let personId: string | null = null;
let nav: WorldsNav = DEFAULT;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

function read(id: string): WorldsNav {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY(id)) ?? 'null') as Partial<WorldsNav> | null;
    if (!raw) return DEFAULT;
    return {
      tab: raw.tab === 'kanban' || raw.tab === 'worlds' ? raw.tab : 'doc',
      worldId: typeof raw.worldId === 'string' ? raw.worldId : null,
      view: VIEWS.includes(raw.view as WorldView) ? (raw.view as WorldView) : 'home',
      cardId: typeof raw.cardId === 'string' ? raw.cardId : null,
      typeFilter: typeof raw.typeFilter === 'string' ? raw.typeFilter : '',
      cardsLook: raw.cardsLook === 'table' ? 'table' : 'gallery',
      mapId: typeof raw.mapId === 'string' ? raw.mapId : null,
      mapTrail: Array.isArray(raw.mapTrail) ? raw.mapTrail.filter((x): x is string => typeof x === 'string').slice(-8) : [],
      mapFocus: null,
      timelineId: typeof raw.timelineId === 'string' ? raw.timelineId : null,
      treeId: typeof raw.treeId === 'string' ? raw.treeId : null,
      versionId: typeof raw.versionId === 'string' ? raw.versionId : null,
      focusId: null,
      storyId: typeof raw.storyId === 'string' ? raw.storyId : null,
      chapterId: typeof raw.chapterId === 'string' ? raw.chapterId : null,
      canvasId: typeof raw.canvasId === 'string' ? raw.canvasId : null,
      siteId: typeof raw.siteId === 'string' ? raw.siteId : null,
      eras: raw.eras && typeof raw.eras === 'object' ? Object.fromEntries(Object.entries(raw.eras).filter(([k, v]) => typeof k === 'string' && typeof v === 'string')) : {},
      languageId: typeof raw.languageId === 'string' ? raw.languageId : null,
      side: [],
      ask: null,
    };
  } catch {
    return DEFAULT;
  }
}

/** Whose navigation this is (App sets it when the person changes). */
export function setNavPerson(id: string): void {
  if (personId === id) return;
  personId = id;
  nav = typeof localStorage === 'undefined' ? DEFAULT : read(id);
  listeners.forEach((l) => l());
}

export const worldsNav = () => nav;
export function useWorldsNav(): WorldsNav {
  return useSyncExternalStore(subscribe, () => nav, () => nav);
}

export function setWorldsNav(patch: Partial<WorldsNav>): void {
  nav = { ...nav, ...patch };
  if (personId && typeof localStorage !== 'undefined') {
    try {
      const { side: _side, ask: _ask, mapFocus: _focus, focusId: _focusId, ...kept } = nav;
      localStorage.setItem(KEY(personId), JSON.stringify(kept));
    } catch {
      // full storage: the place is simply not remembered
    }
  }
  listeners.forEach((l) => l());
}

export const openWorldsTab = (tab: PagesTab) => setWorldsNav({ tab });
export const openWorld = (worldId: string) => setWorldsNav({ tab: 'worlds', worldId, view: 'home', cardId: null, mapId: null, mapTrail: [], side: [] });
export const openCardPage = (cardId: string) => setWorldsNav({ tab: 'worlds', view: 'card', cardId, side: [] });
export const openView = (view: WorldView) => setWorldsNav({ view, side: [] });

/** Opens a map on the stage: from the list (a fresh trail), or into one from a pin or region on the open map. */
export const openMap = (mapId: string, options: { from?: string; focus?: string } = {}) =>
  setWorldsNav({
    tab: 'worlds',
    view: 'map',
    mapId,
    mapTrail: options.from ? [...nav.mapTrail.filter((m) => m !== mapId && m !== options.from), options.from].slice(-8) : [],
    mapFocus: options.focus ?? null,
  });
/** Opens a story at a chapter (its last open one, else its first). */
export const openStory = (storyId: string, chapterId?: string | null) =>
  setWorldsNav({ tab: 'worlds', view: 'story', storyId, chapterId: chapterId ?? (nav.storyId === storyId ? nav.chapterId : null) });
/** Opens the book designer for a story. */
export const openBook = (storyId: string) => setWorldsNav({ tab: 'worlds', view: 'book', storyId, side: [] });
export const openTimeline = (timelineId: string, focus?: string) => setWorldsNav({ tab: 'worlds', view: 'timeline', timelineId, focusId: focus ?? null });
export const openTree = (treeId: string, options: { versionId?: string; focus?: string } = {}) =>
  setWorldsNav({ tab: 'worlds', view: 'tree', treeId, versionId: options.versionId ?? (nav.treeId === treeId ? nav.versionId : null), focusId: options.focus ?? null });

/** Opens a canvas; `focus` is something on it to show (from a card's "On canvases"). */
export const openCanvas = (canvasId: string, focus?: string) => setWorldsNav({ tab: 'worlds', view: 'canvas', canvasId, focusId: focus ?? null });

/** The world's published sites, or one of them to set up. */
export const openSite = (siteId: string) => setWorldsNav({ tab: 'worlds', view: 'site', siteId, side: [] });

/** Sees a world in one of its eras (null: as it always is). */
export const openEra = (worldId: string, eraId: string | null) => {
  const { [worldId]: _was, ...rest } = nav.eras;
  setWorldsNav({ eras: eraId ? { ...rest, [worldId]: eraId } : rest });
};
export const openLanguage = (languageId: string) => setWorldsNav({ tab: 'worlds', view: 'language', languageId, side: [] });

/** Back up the trail to a map that led here. */
export const openMapUp = (mapId: string) => {
  const i = nav.mapTrail.indexOf(mapId);
  setWorldsNav({ view: 'map', mapId, mapTrail: i >= 0 ? nav.mapTrail.slice(0, i) : [], mapFocus: null });
};

/** Opens a card (or a spotted name) beside the work; the same one again does nothing. */
export function openBeside(id: string): void {
  if (nav.side[nav.side.length - 1] === id) return;
  setWorldsNav({ side: [...nav.side, id].slice(-8) });
}
export const backBeside = () => setWorldsNav({ side: nav.side.slice(0, -1) });
export const closeBeside = () => setWorldsNav({ side: [] });
