import { useSyncExternalStore } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { canEditWorld, canShareWorld, cleanCard, cleanWorld, newId, type Card, type World, type WorldMember } from './model';
import { cleanItem, isCanvas, isJourney, isLanguage, isSite, isCard, isChapter, isMap, isStory, isTimeline, isTree, type WorldItem } from './items';
import { cleanCanvas, type WorldCanvas } from './canvas';
import { cleanSite, type WorldSite } from './sites';
import { cleanLanguage, type Language } from './dictionary';
import { cleanJourney, type Journey } from './journeys';
import { cleanChapter, cleanStory, type Chapter, type Story } from './writing';
import { cleanTimeline, type Timeline } from './timelines';
import { cleanTree, type RelationTree } from './trees';
import { cleanMap, type WorldMap } from './maps';
import { starterTypes } from './starters';

/**
 * The person's worlds and their cards in this window (model.ts has what they are). Kept in this browser's IndexedDB
 * for every LiferOS tab here (each change told to the others at once) and, with the online account, as rows in
 * world_spaces and world_items (migration 20261123000000_liferos_worlds.sql), shared the way CRM spaces are, whose
 * live changes bring what others change. A save goes here first, so it lasts even when the online save can't be made;
 * it goes online again with the next connection. Live changes don't replay what was missed, so the store also asks
 * what changed when LiferOS comes back on screen and every 30 s while it's on screen.
 */

export interface WorldsState {
  personId: string | null;
  status: 'idle' | 'loading' | 'ready';
  /** The person's own worlds first, then those shared with them, each by name. */
  worlds: World[];
  /** Every world's items (cards and maps), newest change first. */
  items: WorldItem[];
  /** Online, the Worlds setup hasn't been run yet: worlds stay in this browser. */
  onlineMissing: boolean;
  /** Online at all (sharing needs it). */
  online: boolean;
  /** The last save that was refused, in words (shown in the frame), or null. */
  problem: string | null;
}

const EMPTY: WorldsState = { personId: null, status: 'idle', worlds: [], items: [], onlineMissing: false, online: false, problem: null };
let state: WorldsState = EMPTY;
const listeners = new Set<() => void>();
const set = (next: WorldsState) => {
  state = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const worldsState = () => state;
/** The online project, when worlds are kept there (publishing sites needs it). */
export const worldsClient = (): SupabaseClient | null => (state.onlineMissing ? null : client);
export const onWorldsChange = (listener: () => void) => subscribe(listener);
export function useWorlds<T>(select: (s: WorldsState) => T): T {
  return useSyncExternalStore(subscribe, () => select(state), () => select(state));
}

const byName = (personId: string | null) => (a: World, b: World) => Number(b.ownerId === personId) - Number(a.ownerId === personId) || a.name.localeCompare(b.name);
const newestFirst = (list: WorldItem[]) => [...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

function mergedWorlds(current: World[], incoming: World[], removed: string[] = []): World[] {
  const byId = new Map(current.map((w) => [w.id, w]));
  for (const w of incoming) {
    const here = byId.get(w.id);
    if (!here || here.updatedAt <= w.updatedAt) byId.set(w.id, w);
  }
  for (const id of removed) byId.delete(id);
  return [...byId.values()].sort(byName(state.personId));
}
function mergedItems(current: WorldItem[], incoming: WorldItem[], removed: string[] = []): WorldItem[] {
  const byId = new Map(current.map((c) => [c.id, c]));
  for (const c of incoming) {
    const here = byId.get(c.id);
    if (!here || here.updatedAt <= c.updatedAt) byId.set(c.id, c);
  }
  for (const id of removed) byId.delete(id);
  return newestFirst([...byId.values()]);
}
/** Items whose world is gone (deleted, or someone stopped sharing it) go too. */
const withinWorlds = (items: WorldItem[], worlds: World[]) => {
  const ids = new Set(worlds.map((w) => w.id));
  return items.filter((c) => ids.has(c.worldId));
};

// ---- This browser ---------------------------------------------------------------------------------------------------

const DB_NAME = 'liferos-worlds';
interface Row<T> {
  key: string;
  personId: string;
  data: T;
  pending?: boolean;
}

let opening: Promise<IDBDatabase | null> | null = null;
function database(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  opening ??= new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME, 2);
    req.onupgradeneeded = () => {
      // 2: the world's files (maps' pictures).
      for (const name of ['worlds', 'items', 'files']) if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name, { keyPath: 'key' }).createIndex('personId', 'personId');
    };
    req.onsuccess = () => {
      req.result.onversionchange = () => req.result.close();
      resolve(req.result);
    };
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
  return opening;
}

const keyOf = (personId: string, id: string) => `${personId}|${id}`;
const asPromise = <T,>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

async function readLocal<T>(store: 'worlds' | 'items' | 'files', personId: string): Promise<Row<T>[]> {
  const db = await database();
  if (!db) return [];
  return (await asPromise(db.transaction(store, 'readonly').objectStore(store).index('personId').getAll(personId))) as Row<T>[];
}

async function writeLocal<T extends { id: string }>(store: 'worlds' | 'items' | 'files', personId: string, rows: { value: T; pending?: boolean }[], remove: string[] = []): Promise<void> {
  const db = await database();
  if (!db) return;
  const tx = db.transaction(store, 'readwrite');
  const os = tx.objectStore(store);
  for (const r of rows) os.put({ key: keyOf(personId, r.value.id), personId, data: r.value, ...(r.pending ? { pending: true } : {}) } satisfies Row<T>);
  for (const id of remove) os.delete(keyOf(personId, id));
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// Every LiferOS tab in this browser shows a change at once.
const TAB = Math.random().toString(36).slice(2);
type TabMessage = { tab: string; personId: string; worlds?: World[]; items?: WorldItem[]; removedWorlds?: string[]; removedItems?: string[] };
const tabs = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('liferos-worlds');
(tabs as unknown as { unref?: () => void } | null)?.unref?.();
const tell = (message: Omit<TabMessage, 'tab'>) => {
  try {
    tabs?.postMessage({ ...message, tab: TAB } satisfies TabMessage);
  } catch {
    // the channel closed with the page
  }
};
tabs?.addEventListener('message', (event: MessageEvent<TabMessage>) => {
  const m = event.data;
  if (!m || m.tab === TAB || m.personId !== state.personId) return;
  const worlds = mergedWorlds(state.worlds, (m.worlds ?? []).map(cleanWorld).filter((w): w is World => w !== null), m.removedWorlds);
  const typesOf = (worldId: string) => worlds.find((w) => w.id === worldId)?.types ?? [];
  const items = (m.items ?? []).map((c) => cleanItem(c, typesOf((c as Card).worldId))).filter((c): c is WorldItem => c !== null);
  set({ ...state, worlds, items: withinWorlds(mergedItems(state.items, items, m.removedItems), worlds) });
});

// ---- Online ---------------------------------------------------------------------------------------------------------

const missingTable = (error: { code?: string; message: string }) => error.code === '42P01' || error.code === 'PGRST205' || /does not exist|Could not find the table/i.test(error.message);

let client: SupabaseClient | null = null;
let stopLive: (() => void) | null = null;
let stopCatchUp: (() => void) | null = null;

async function readOnlineWorlds(c: SupabaseClient): Promise<World[] | 'missing'> {
  const { data, error } = await c.from('world_spaces').select('data');
  if (error) {
    if (missingTable(error)) return 'missing';
    throw new Error(error.message);
  }
  return ((data ?? []) as { data: unknown }[]).map((r) => cleanWorld(r.data)).filter((w): w is World => w !== null);
}

async function readOnlineItems(c: SupabaseClient, worlds: World[], ids?: string[]): Promise<WorldItem[]> {
  const out: WorldItem[] = [];
  const worldIds = worlds.map((w) => w.id);
  if (!worldIds.length || (ids && !ids.length)) return out;
  for (let from = 0; ; from += 1000) {
    let q = c.from('world_items').select('data').in('world_id', worldIds);
    if (ids) q = q.in('id', ids);
    const { data, error } = await q.order('id').range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const row of (data ?? []) as { data: unknown }[]) {
      const raw = row.data as Card;
      const item = cleanItem(raw, worlds.find((w) => w.id === raw?.worldId)?.types ?? []);
      if (item) out.push(item);
    }
    if (!data || data.length < 1000) return out;
  }
}

/** Which items changed online (id and time only), so only those are read again. */
async function changedOnline(c: SupabaseClient, worlds: World[]): Promise<{ changed: string[]; gone: string[] }> {
  const worldIds = worlds.map((w) => w.id);
  const there = new Map<string, string>();
  for (let from = 0; worldIds.length; from += 1000) {
    const { data, error } = await c.from('world_items').select('id, updated_at').in('world_id', worldIds).order('id').range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const r of (data ?? []) as { id: string; updated_at: string }[]) there.set(r.id, r.updated_at);
    if (!data || data.length < 1000) break;
  }
  const here = new Map(state.items.map((c) => [c.id, c]));
  const changed = [...there.keys()].filter((id) => !here.has(id) || seenStamp.get(id) !== there.get(id));
  const gone = state.items.filter((c) => !there.has(c.id) && !pendingIds.has(c.id)).map((c) => c.id);
  for (const [id, at] of there) seenStamp.set(id, at);
  return { changed, gone };
}

/** The online stamp each item was last read or saved at (so a window doesn't read its own save back). */
const seenStamp = new Map<string, string>();
/** Items saved here that haven't reached the online account yet. */
const pendingIds = new Set<string>();

function plainProblem(message: string): string {
  if (/row-level security|permission/i.test(message)) return 'You can’t change this world: it’s shared with you to view only, or the owner stopped sharing it.';
  if (/Only the owner/i.test(message)) return 'Only the world’s owner and the people they let share can change who it’s shared with.';
  if (/_size/i.test(message)) return 'That’s too big to save online: a card’s text and picture together, or everything on one map, can be about half a megabyte.';
  if (/maximum allowed size|Payload too large|413/i.test(message)) return 'That picture is too big to keep online (15 MB at most).';
  if (/Failed to fetch|NetworkError|fetch/i.test(message)) return 'LiferOS couldn’t reach the online account. Your change is kept here and goes online when it’s back.';
  return `It couldn’t be saved online: ${message}`;
}

async function putWorldOnline(c: SupabaseClient, world: World): Promise<'saved' | 'missing' | string> {
  const row = { id: world.id, data: world };
  // A world someone else owns is changed with a plain update: an upsert would need the right to insert it.
  const { data, error } =
    world.ownerId === state.personId ? await c.from('world_spaces').upsert(row, { onConflict: 'id' }).select('id') : await c.from('world_spaces').update({ data: world }).eq('id', world.id).select('id');
  if (error) return missingTable(error) ? 'missing' : plainProblem(error.message);
  if (!data?.length) return plainProblem('row-level security');
  return 'saved';
}

async function putItemOnline(c: SupabaseClient, card: WorldItem): Promise<'saved' | 'missing' | string> {
  const { data, error } = await c.from('world_items').upsert({ id: card.id, world_id: card.worldId, kind: card.kind, data: card }, { onConflict: 'id' }).select('id, updated_at');
  if (error) return missingTable(error) ? 'missing' : plainProblem(error.message);
  const row = (data ?? [])[0] as { id: string; updated_at: string } | undefined;
  if (!row) return plainProblem('row-level security');
  seenStamp.set(row.id, row.updated_at);
  return 'saved';
}

function watchOnline(c: SupabaseClient, personId: string): () => void {
  const channel = c.channel(`liferos-worlds-${personId}`);
  channel.on('postgres_changes', { event: '*', schema: 'public', table: 'world_spaces' }, (payload) => {
    if (state.personId !== personId) return;
    if (payload.eventType === 'DELETE') {
      const id = (payload.old as { id?: string }).id;
      if (id) {
        const worlds = mergedWorlds(state.worlds, [], [id]);
        set({ ...state, worlds, items: withinWorlds(state.items, worlds) });
        void writeLocal('worlds', personId, [], [id]);
      }
      return;
    }
    const w = cleanWorld((payload.new as { data?: unknown }).data);
    if (!w) return;
    const known = state.worlds.some((x) => x.id === w.id);
    const worlds = mergedWorlds(state.worlds, [w]);
    set({ ...state, worlds });
    void writeLocal('worlds', personId, [{ value: w }]);
    // A world just shared with you: its cards come too.
    if (!known) void catchUp();
  });
  channel.on('postgres_changes', { event: '*', schema: 'public', table: 'world_items' }, (payload) => {
    if (state.personId !== personId) return;
    if (payload.eventType === 'DELETE') {
      const id = (payload.old as { id?: string }).id;
      if (id) {
        set({ ...state, items: mergedItems(state.items, [], [id]) });
        void writeLocal('items', personId, [], [id]);
      }
      return;
    }
    const row = payload.new as { id?: string; data?: unknown; updated_at?: string };
    const raw = row.data as Card | undefined;
    const card = cleanItem(raw, state.worlds.find((w) => w.id === raw?.worldId)?.types ?? []);
    if (!card) return;
    if (row.id && row.updated_at) seenStamp.set(row.id, row.updated_at);
    set({ ...state, items: mergedItems(state.items, [card]) });
    void writeLocal('items', personId, [{ value: card }]);
  });
  channel.subscribe();
  return () => {
    void c.removeChannel(channel);
  };
}

/** Catches up after being away: the worlds again (small), and only the items that changed. */
export async function catchUp(): Promise<void> {
  const personId = state.personId;
  const c = client;
  if (!personId || !c || state.onlineMissing) return;
  try {
    const worlds = await readOnlineWorlds(c);
    if (worlds === 'missing' || state.personId !== personId) return;
    // Worlds made here and not online yet stay.
    const kept = state.worlds.filter((w) => pendingIds.has(w.id) && !worlds.some((x) => x.id === w.id));
    const allWorlds = mergedWorlds([], [...worlds, ...kept]);
    const { changed, gone } = await changedOnline(c, worlds);
    const fresh = await readOnlineItems(c, worlds, changed);
    if (state.personId !== personId) return;
    const items = withinWorlds(mergedItems(state.items, fresh, gone), allWorlds);
    set({ ...state, worlds: allWorlds, items });
    await writeLocal('worlds', personId, worlds.map((value) => ({ value })), state.worlds.filter((w) => !allWorlds.some((x) => x.id === w.id)).map((w) => w.id));
    await writeLocal('items', personId, fresh.map((value) => ({ value })), gone);
  } catch {
    // still offline
  }
  void sendPending();
}

function startCatchingUp(): () => void {
  if (typeof window === 'undefined') return () => {};
  const onShow = () => {
    if (document.visibilityState === 'visible') void catchUp();
  };
  const timer = window.setInterval(() => {
    if (document.visibilityState === 'visible') void catchUp();
  }, 30_000);
  document.addEventListener('visibilitychange', onShow);
  window.addEventListener('online', onShow);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', onShow);
    window.removeEventListener('online', onShow);
  };
}

// Saves go out one at a time, in order.
let queue: Promise<unknown> = Promise.resolve();
const inOrder = <T,>(work: () => Promise<T>): Promise<T> => {
  const next = queue.then(work, work);
  queue = next.catch(() => {});
  return next;
};

/** What was saved here while it couldn't go online, sent now. */
async function sendPending(): Promise<void> {
  const personId = state.personId;
  const c = client;
  if (!personId || !c || state.onlineMissing) return;
  await inOrder(async () => {
    for (const row of await readLocal<World>('worlds', personId)) {
      if (!row.pending) continue;
      const w = cleanWorld(row.data);
      if (!w) continue;
      const result = await putWorldOnline(c, w);
      if (result !== 'saved') return;
      pendingIds.delete(w.id);
      await writeLocal('worlds', personId, [{ value: w }]);
    }
    for (const row of await readLocal<WorldItem>('items', personId)) {
      if (!row.pending) continue;
      const card = cleanItem(row.data);
      if (!card) continue;
      const result = await putItemOnline(c, card);
      if (result !== 'saved') return;
      pendingIds.delete(card.id);
      await writeLocal('items', personId, [{ value: card }]);
    }
    for (const row of await readLocal<FileRow>('files', personId)) {
      if (!row.pending) continue;
      const result = await putFileOnline(c, row.data);
      if (result !== 'saved') return;
      await writeLocal('files', personId, [{ value: row.data }]);
    }
  });
}

/** Connects the person's worlds in this window (again when the person or the account changes). */
export async function connectWorlds(personId: string, online: SupabaseClient | null): Promise<void> {
  if (state.personId === personId && client === online && state.status !== 'idle') return;
  stopLive?.();
  stopCatchUp?.();
  stopLive = null;
  stopCatchUp = null;
  client = online;
  seenStamp.clear();
  pendingIds.clear();
  set({ ...EMPTY, personId, status: 'loading', online: online !== null });
  const localWorlds = (await readLocal<World>('worlds', personId)).flatMap((r) => {
    if (r.pending) pendingIds.add(r.data.id);
    const w = cleanWorld(r.data);
    return w ? [w] : [];
  });
  const localItems = (await readLocal<WorldItem>('items', personId)).flatMap((r) => {
    if (r.pending) pendingIds.add(r.data.id);
    const c = cleanItem(r.data, localWorlds.find((w) => w.id === r.data.worldId)?.types ?? []);
    return c ? [c] : [];
  });
  if (state.personId !== personId) return;
  let worlds = mergedWorlds([], localWorlds);
  let items = newestFirst(localItems);
  let onlineMissing = false;
  if (online) {
    try {
      const there = await readOnlineWorlds(online);
      if (there === 'missing') onlineMissing = true;
      else {
        const kept = worlds.filter((w) => pendingIds.has(w.id) && !there.some((x) => x.id === w.id));
        worlds = mergedWorlds([], [...there, ...kept]);
        const thereItems = await readOnlineItems(online, there);
        const keptItems = items.filter((c) => pendingIds.has(c.id));
        items = withinWorlds(mergedItems(thereItems, keptItems), worlds);
        await writeLocal('worlds', personId, there.map((value) => ({ value })), localWorlds.filter((w) => !worlds.some((x) => x.id === w.id)).map((w) => w.id));
        await writeLocal('items', personId, thereItems.map((value) => ({ value })), localItems.filter((c) => !items.some((x) => x.id === c.id)).map((c) => c.id));
        // The stamps, so the first catch-up doesn't read everything again.
        void changedOnline(online, there).catch(() => {});
      }
    } catch {
      // offline: what this browser has, and the online copy follows when it's back
    }
  }
  if (state.personId !== personId) return;
  set({ personId, status: 'ready', worlds, items, onlineMissing, online: online !== null, problem: null });
  if (online && !onlineMissing) {
    stopLive = watchOnline(online, personId);
    stopCatchUp = startCatchingUp();
    void sendPending();
  }
}

export const clearWorldsProblem = () => set({ ...state, problem: null });

// ---- Changing things ------------------------------------------------------------------------------------------------

function me(): string {
  if (!state.personId) throw new Error('Your worlds aren’t open in this window yet.');
  return state.personId;
}

async function storeWorld(world: World): Promise<void> {
  const personId = me();
  set({ ...state, worlds: mergedWorlds(state.worlds, [world]) });
  tell({ personId, worlds: [world] });
  const c = client;
  const goesOnline = c !== null && !state.onlineMissing;
  pendingIds.add(world.id);
  await writeLocal('worlds', personId, [{ value: world, pending: c !== null }]);
  if (!goesOnline) {
    if (!c) pendingIds.delete(world.id);
    return;
  }
  const result = await inOrder(() => putWorldOnline(c, world));
  if (result === 'saved') {
    pendingIds.delete(world.id);
    await writeLocal('worlds', personId, [{ value: world }]);
  } else if (result === 'missing') set({ ...state, onlineMissing: true });
  else set({ ...state, problem: result });
}

async function storeItem(card: WorldItem): Promise<void> {
  const personId = me();
  set({ ...state, items: mergedItems(state.items, [card]) });
  tell({ personId, items: [card] });
  const c = client;
  const goesOnline = c !== null && !state.onlineMissing;
  pendingIds.add(card.id);
  await writeLocal('items', personId, [{ value: card, pending: c !== null }]);
  if (!goesOnline) {
    if (!c) pendingIds.delete(card.id);
    return;
  }
  const result = await inOrder(() => putItemOnline(c, card));
  if (result === 'saved') {
    pendingIds.delete(card.id);
    await writeLocal('items', personId, [{ value: card }]);
  } else if (result === 'missing') set({ ...state, onlineMissing: true });
  else set({ ...state, problem: result });
}

export const worldById = (id: string | null | undefined) => state.worlds.find((w) => w.id === id);
export const cardById = (id: string | null | undefined): Card | undefined => {
  const item = state.items.find((c) => c.id === id);
  return isCard(item) ? item : undefined;
};
export const cardsOf = (worldId: string): Card[] => state.items.filter((c): c is Card => isCard(c) && c.worldId === worldId);
export const mapById = (id: string | null | undefined): WorldMap | undefined => {
  const item = state.items.find((c) => c.id === id);
  return isMap(item) ? item : undefined;
};
export const mapsOf = (worldId: string): WorldMap[] => state.items.filter((c): c is WorldMap => isMap(c) && c.worldId === worldId);

export async function createWorld(input: { name: string; genre: string; description?: string; hue?: number }): Promise<World> {
  const personId = me();
  const now = new Date().toISOString();
  const world = cleanWorld({ id: newId('world'), name: input.name, genre: input.genre, description: input.description ?? '', hue: input.hue ?? Math.floor(Math.random() * 360), ownerId: personId, members: [], types: starterTypes(input.genre), createdAt: now, updatedAt: now });
  if (!world) throw new Error('A world needs a name.');
  await storeWorld(world);
  return world;
}

/** Saves a world's name, description, look, types or members (members only by its owner and sharers). */
export async function saveWorld(next: World): Promise<World> {
  const personId = me();
  const was = worldById(next.id);
  if (!was) throw new Error('That world isn’t here any more.');
  if (!canEditWorld(was, personId) && !canShareWorld(was, personId)) throw new Error('This world is shared with you to view only.');
  const membersChanged = JSON.stringify(was.members) !== JSON.stringify(next.members);
  if (membersChanged && !canShareWorld(was, personId)) throw new Error('Only the world’s owner and the people they let share can change who it’s shared with.');
  if (!membersChanged && !canEditWorld(was, personId)) throw new Error('This world is shared with you to view only.');
  const world = cleanWorld({ ...next, ownerId: was.ownerId, createdAt: was.createdAt, updatedAt: new Date().toISOString() });
  if (!world) throw new Error('A world needs a name.');
  await storeWorld(world);
  return world;
}

export async function shareWorld(worldId: string, members: WorldMember[]): Promise<void> {
  const w = worldById(worldId);
  if (!w) throw new Error('That world isn’t here any more.');
  if (!state.online) throw new Error('Sharing a world needs LiferOS online (Settings → Online setup).');
  await saveWorld({ ...w, members });
}

export async function deleteWorld(worldId: string): Promise<void> {
  const personId = me();
  const w = worldById(worldId);
  if (!w) return;
  if (w.ownerId !== personId) throw new Error('Only the world’s owner can delete it. You can leave it instead.');
  const items = state.items.filter((c) => c.worldId === worldId).map((c) => c.id);
  const worlds = mergedWorlds(state.worlds, [], [worldId]);
  set({ ...state, worlds, items: withinWorlds(state.items, worlds) });
  tell({ personId, removedWorlds: [worldId], removedItems: items });
  await writeLocal('worlds', personId, [], [worldId]);
  await writeLocal('items', personId, [], items);
  await forgetFilesOf(personId, worldId);
  if (client && !state.onlineMissing) {
    // The world's files first (Storage keeps them otherwise), then the world with its items.
    await inOrder(() => removeFolderOnline(client!, worldId));
    const { error } = await inOrder(async () => client!.from('world_spaces').delete().eq('id', worldId));
    if (error && !missingTable(error)) set({ ...state, problem: `The world was taken off this device, but not deleted online yet: ${error.message}` });
  }
}

/** Takes yourself off a world someone shared with you. */
export async function leaveWorld(worldId: string): Promise<void> {
  const personId = me();
  const w = worldById(worldId);
  if (!w || w.ownerId === personId) return;
  if (client) {
    const { error } = await client.rpc('world_leave', { wid: worldId });
    if (error) throw new Error(plainProblem(error.message));
  }
  const items = state.items.filter((c) => c.worldId === worldId).map((c) => c.id);
  const worlds = mergedWorlds(state.worlds, [], [worldId]);
  set({ ...state, worlds, items: withinWorlds(state.items, worlds) });
  tell({ personId, removedWorlds: [worldId], removedItems: items });
  await writeLocal('worlds', personId, [], [worldId]);
  await writeLocal('items', personId, [], items);
  await forgetFilesOf(personId, worldId);
}

/** A new card, or a change to one. `by` is an agent's name when an agent made the change. */
export async function saveCard(next: Partial<Card> & Pick<Card, 'worldId' | 'name' | 'typeId'>, options: { by?: string } = {}): Promise<Card> {
  const personId = me();
  const world = worldById(next.worldId);
  if (!world) throw new Error('That world isn’t here any more.');
  if (!canEditWorld(world, personId)) throw new Error('This world is shared with you to view only.');
  if (!world.types.some((t) => t.id === next.typeId)) throw new Error('That card type isn’t in this world.');
  const was = next.id ? cardById(next.id) : undefined;
  if (next.id && !was && state.items.some((c) => c.id === next.id)) throw new Error('That id is taken by something else in this world.');
  if (was && was.worldId !== next.worldId) throw new Error('A card can’t move to another world.');
  const now = new Date().toISOString();
  const card = cleanCard(
    {
      ...(was ?? {}),
      ...next,
      id: was?.id ?? next.id ?? newId('card'),
      kind: 'card',
      createdAt: was?.createdAt ?? now,
      createdBy: was?.createdBy ?? personId,
      updatedAt: now,
      updatedBy: personId,
      by: options.by,
    },
    world.types,
  );
  if (!card) throw new Error('A card needs a name.');
  if (card.parentId) {
    // A card can't be part of a card inside it.
    let p: string | undefined = card.parentId;
    const path = new Set([card.id]);
    while (p) {
      if (path.has(p)) throw new Error('A card can’t be part of a card that’s part of it.');
      path.add(p);
      p = cardById(p)?.parentId;
    }
  }
  await storeItem(card);
  return card;
}

export const archiveCard = (id: string, archived = true, options: { by?: string } = {}) => {
  const c = cardById(id);
  if (!c) throw new Error('That card isn’t here any more.');
  return saveCard({ ...c, archived }, options);
};

export async function deleteCardForever(id: string): Promise<void> {
  const personId = me();
  const c = cardById(id);
  if (!c) return;
  const world = worldById(c.worldId);
  if (!world || !canEditWorld(world, personId)) throw new Error('This world is shared with you to view only.');
  set({ ...state, items: mergedItems(state.items, [], [id]) });
  tell({ personId, removedItems: [id] });
  await writeLocal('items', personId, [], [id]);
  if (client && !state.onlineMissing) {
    const { error } = await inOrder(async () => client!.from('world_items').delete().eq('id', id));
    if (error && !missingTable(error)) set({ ...state, problem: `The card was taken off this device, but not deleted online yet: ${error.message}` });
  }
}

// ---- Maps -----------------------------------------------------------------------------------------------------------

function canEditMap(worldId: string): World {
  const personId = me();
  const world = worldById(worldId);
  if (!world) throw new Error('That world isn’t here any more.');
  if (!canEditWorld(world, personId)) throw new Error('This world is shared with you to view only.');
  return world;
}

/** A new map, or a whole map saved again. `by` is an agent's name when an agent made the change. */
export async function saveMap(next: WorldMap, options: { by?: string } = {}): Promise<WorldMap> {
  const personId = me();
  canEditMap(next.worldId);
  const was = mapById(next.id);
  if (was && was.worldId !== next.worldId) throw new Error('A map can’t move to another world.');
  const now = new Date().toISOString();
  const map = cleanMap({ ...next, createdAt: was?.createdAt ?? next.createdAt ?? now, createdBy: was?.createdBy ?? next.createdBy ?? personId, updatedAt: now, updatedBy: personId, by: options.by });
  if (!map) throw new Error('A map needs a name and its picture.');
  await storeItem(map);
  return map;
}

/**
 * Changes a map from what's stored right now (other windows' and people's changes included), so a change made here
 * doesn't undo one that arrived a moment ago.
 */
export async function changeMap(id: string, change: (map: WorldMap) => WorldMap, options: { by?: string } = {}): Promise<WorldMap> {
  const was = mapById(id);
  if (!was) throw new Error('That map isn’t here any more.');
  return saveMap(change(was), options);
}

/** Deletes a map for everyone in its world, and its picture. Pins and regions that led into it stop leading anywhere. */
export async function deleteMap(id: string): Promise<void> {
  const personId = me();
  const map = mapById(id);
  if (!map) return;
  canEditMap(map.worldId);
  set({ ...state, items: mergedItems(state.items, [], [id]) });
  tell({ personId, removedItems: [id] });
  await writeLocal('items', personId, [], [id]);
  for (const other of mapsOf(map.worldId)) {
    if (!other.pins.some((p) => p.mapId === id) && !other.regions.some((g) => g.mapId === id)) continue;
    const unlead = <T extends { mapId?: string }>(x: T): T => {
      if (x.mapId !== id) return x;
      const { mapId: _gone, ...rest } = x;
      return rest as T;
    };
    await saveMap({ ...other, pins: other.pins.map(unlead), regions: other.regions.map(unlead) }).catch(() => {});
  }
  await removeWorldFile(map.worldId, map.picture.fileId);
  // A painted map's cells and a city map's plan go with it.
  for (const file of [map.painted?.gridFile, map.city?.planFile]) if (file) await removeWorldFile(map.worldId, file).catch(() => {});
  if (client && !state.onlineMissing) {
    const { error } = await inOrder(async () => client!.from('world_items').delete().eq('id', id));
    if (error && !missingTable(error)) set({ ...state, problem: `The map was taken off this device, but not deleted online yet: ${error.message}` });
  }
}

// ---- Timelines and relation trees ----------------------------------------------------------------------------------

export const timelineById = (id: string | null | undefined): Timeline | undefined => {
  const item = state.items.find((c) => c.id === id);
  return isTimeline(item) ? item : undefined;
};
export const timelinesOf = (worldId: string): Timeline[] => state.items.filter((c): c is Timeline => isTimeline(c) && c.worldId === worldId);
export const treeById = (id: string | null | undefined): RelationTree | undefined => {
  const item = state.items.find((c) => c.id === id);
  return isTree(item) ? item : undefined;
};
export const treesOf = (worldId: string): RelationTree[] => state.items.filter((c): c is RelationTree => isTree(c) && c.worldId === worldId);

async function saveKinded<T extends Timeline | RelationTree | Story | Chapter | WorldCanvas | WorldSite | Language | Journey>(next: T, clean: (raw: unknown) => T | null, options: { by?: string }): Promise<T> {
  const personId = me();
  canEditMap(next.worldId);
  const was = state.items.find((c) => c.id === next.id);
  if (was && (was.kind !== next.kind || was.worldId !== next.worldId)) throw new Error('That id is taken by something else in this world.');
  const now = new Date().toISOString();
  const item = clean({ ...next, createdAt: was?.createdAt ?? next.createdAt ?? now, createdBy: (was as T | undefined)?.createdBy ?? next.createdBy ?? personId, updatedAt: now, updatedBy: personId, by: options.by });
  if (!item) throw new Error('It needs a name.');
  await storeItem(item);
  return item;
}

export const saveTimeline = (next: Timeline, options: { by?: string } = {}) => saveKinded(next, cleanTimeline, options);
export const saveTree = (next: RelationTree, options: { by?: string } = {}) => saveKinded(next, cleanTree, options);

/** Changes a timeline from what's stored right now (as changeMap does). */
export async function changeTimeline(id: string, change: (t: Timeline) => Timeline, options: { by?: string } = {}): Promise<Timeline> {
  const was = timelineById(id);
  if (!was) throw new Error('That timeline isn’t here any more.');
  return saveTimeline(change(was), options);
}
export async function changeTree(id: string, change: (t: RelationTree) => RelationTree, options: { by?: string } = {}): Promise<RelationTree> {
  const was = treeById(id);
  if (!was) throw new Error('That tree isn’t here any more.');
  return saveTree(change(was), options);
}

export const storyById = (id: string | null | undefined): Story | undefined => {
  const item = state.items.find((c) => c.id === id);
  return isStory(item) ? item : undefined;
};
export const storiesOf = (worldId: string): Story[] => state.items.filter((c): c is Story => isStory(c) && c.worldId === worldId);
export const chapterById = (id: string | null | undefined): Chapter | undefined => {
  const item = state.items.find((c) => c.id === id);
  return isChapter(item) ? item : undefined;
};
export const chaptersOfStory = (storyId: string): Chapter[] => state.items.filter((c): c is Chapter => isChapter(c) && c.storyId === storyId);

export const saveStory = (next: Story, options: { by?: string } = {}) => saveKinded(next, cleanStory, options);
export const saveChapter = (next: Chapter, options: { by?: string } = {}) => saveKinded(next, cleanChapter, options);
export async function changeStory(id: string, change: (s: Story) => Story, options: { by?: string } = {}): Promise<Story> {
  const was = storyById(id);
  if (!was) throw new Error('That story isn’t here any more.');
  return saveStory(change(was), options);
}
/** Changes a chapter from what's stored right now (its text from a live room included). */
export async function changeChapter(id: string, change: (c: Chapter) => Chapter, options: { by?: string } = {}): Promise<Chapter> {
  const was = chapterById(id);
  if (!was) throw new Error('That chapter isn’t here any more.');
  return saveChapter(change(was), options);
}

export const canvasById = (id: string | null | undefined): WorldCanvas | undefined => {
  const item = state.items.find((c) => c.id === id);
  return isCanvas(item) ? item : undefined;
};
export const canvasesOf = (worldId: string): WorldCanvas[] => state.items.filter((c): c is WorldCanvas => isCanvas(c) && c.worldId === worldId);
/** What a canvas row may take: the database allows 512 KB a row. */
export const CANVAS_MAX_CHARS = 480_000;
export async function saveCanvas(next: WorldCanvas, options: { by?: string } = {}): Promise<WorldCanvas> {
  if (JSON.stringify(next).length > CANVAS_MAX_CHARS) throw new Error('This canvas is full: take some pen strokes or things off it, or start another canvas.');
  return saveKinded(next, cleanCanvas, options);
}
/** Changes a canvas from what's stored right now (as changeMap does). */
export async function changeCanvas(id: string, change: (c: WorldCanvas) => WorldCanvas, options: { by?: string } = {}): Promise<WorldCanvas> {
  const was = canvasById(id);
  if (!was) throw new Error('That canvas isn’t here any more.');
  return saveCanvas(change(was), options);
}
/** Deletes a canvas and the pictures put on it (what's placed on it from the world stays). */
export async function deleteCanvas(id: string): Promise<void> {
  const c = canvasById(id);
  if (!c) return;
  await deleteWorldItem(id);
  for (const o of c.objects) if (o.kind === 'image') await removeWorldFile(c.worldId, o.fileId).catch(() => {});
}

export const languageById = (id: string | null | undefined): Language | undefined => {
  const item = state.items.find((c) => c.id === id);
  return isLanguage(item) ? item : undefined;
};
export const languagesOf = (worldId: string): Language[] => state.items.filter((c): c is Language => isLanguage(c) && c.worldId === worldId);
export const saveLanguage = (next: Language, options: { by?: string } = {}) => saveKinded(next, cleanLanguage, options);
export async function changeLanguage(id: string, change: (l: Language) => Language, options: { by?: string } = {}): Promise<Language> {
  const was = languageById(id);
  if (!was) throw new Error('That language isn’t here any more.');
  return saveLanguage(change(was), options);
}
/** Deletes a language and its script's font file. */
export async function deleteLanguage(id: string): Promise<void> {
  const l = languageById(id);
  if (!l) return;
  await deleteWorldItem(id);
  if (l.script?.fontFileId) await removeWorldFile(l.worldId, l.script.fontFileId).catch(() => {});
}

export const journeyById = (id: string | null | undefined): Journey | undefined => {
  const item = state.items.find((c) => c.id === id);
  return isJourney(item) ? item : undefined;
};
export const journeysOfWorld = (worldId: string): Journey[] => state.items.filter((c): c is Journey => isJourney(c) && c.worldId === worldId);
export const saveJourney = (next: Journey, options: { by?: string } = {}) => saveKinded(next, cleanJourney, options);
/** Changes a journey from what's stored now. */
export async function changeJourney(id: string, change: (j: Journey) => Journey, options: { by?: string } = {}): Promise<Journey> {
  const was = journeyById(id);
  if (!was) throw new Error('That journey isn’t here any more.');
  return saveJourney(change(was), options);
}
export const deleteJourney = (id: string) => deleteWorldItem(id);

/**
 * Puts many items into a world at once (an import, Stage 8): each cleaned as its kind is, then written here and online
 * in turn. An id another world already uses is skipped. Answers how many went in.
 */
export async function putWorldItems(worldId: string, raw: unknown[], onEach?: (done: number) => void): Promise<number> {
  const personId = me();
  canEditMap(worldId);
  const types = worldById(worldId)?.types ?? [];
  const now = new Date().toISOString();
  let n = 0;
  for (const r of raw) {
    const item = cleanItem({ ...(r as object), worldId, createdAt: (r as { createdAt?: string }).createdAt ?? now, createdBy: personId, updatedAt: now, updatedBy: personId }, types);
    if (!item || state.items.some((i) => i.id === item.id && i.worldId !== worldId)) continue;
    await storeItem(item);
    n += 1;
    onEach?.(n);
  }
  return n;
}

export const siteById = (id: string | null | undefined): WorldSite | undefined => {
  const item = state.items.find((c) => c.id === id);
  return isSite(item) ? item : undefined;
};
export const sitesOf = (worldId: string): WorldSite[] => state.items.filter((c): c is WorldSite => isSite(c) && c.worldId === worldId);
/** A site's settings (what's in it and how it looks); publishing it is sitePublish.ts. */
export const saveSite = (next: WorldSite, options: { by?: string } = {}) => saveKinded(next, cleanSite, options);
export async function changeSite(id: string, change: (s: WorldSite) => WorldSite, options: { by?: string } = {}): Promise<WorldSite> {
  const was = siteById(id);
  if (!was) throw new Error('That site isn’t here any more.');
  return saveSite(change(was), options);
}

/** Deletes a story and its chapters for everyone in its world (its cards stay). */
export async function deleteStory(id: string): Promise<void> {
  for (const c of chaptersOfStory(id)) await deleteWorldItem(c.id);
  await deleteWorldItem(id);
}

/** Deletes a timeline, a tree, a story, a chapter or a canvas for everyone in its world (its cards stay). */
export async function deleteWorldItem(id: string): Promise<void> {
  const personId = me();
  const item = state.items.find((c) => c.id === id);
  if (!item || item.kind === 'card' || item.kind === 'map') return;
  canEditMap(item.worldId);
  set({ ...state, items: mergedItems(state.items, [], [id]) });
  tell({ personId, removedItems: [id] });
  await writeLocal('items', personId, [], [id]);
  if (client && !state.onlineMissing) {
    const { error } = await inOrder(async () => client!.from('world_items').delete().eq('id', id));
    if (error && !missingTable(error)) set({ ...state, problem: `It was taken off this device, but not deleted online yet: ${error.message}` });
  }
}

// ---- The world's files (maps' pictures) -----------------------------------------------------------------------------
// In this browser as IndexedDB blobs; online in the private world-files bucket at <world id>/<file id>, which only the
// world's members read and its editors add to (migration 20261124000000_liferos_world_files.sql).

interface FileRow {
  id: string;
  worldId: string;
  type: string;
  blob: Blob;
}

const BUCKET = 'world-files';
export const MAX_FILE_BYTES = 15 * 1024 * 1024;
const urls = new Map<string, Promise<string | null>>();
const fileKey = (worldId: string, fileId: string) => `${worldId}/${fileId}`;

async function putFileOnline(c: SupabaseClient, row: FileRow): Promise<'saved' | 'missing' | string> {
  const { error } = await c.storage.from(BUCKET).upload(fileKey(row.worldId, row.id), row.blob, { upsert: true, contentType: row.type });
  if (!error) return 'saved';
  if (/Bucket not found/i.test(error.message)) return 'missing';
  if (/already exists|Duplicate/i.test(error.message)) return 'saved';
  return plainProblem(error.message);
}

async function removeFolderOnline(c: SupabaseClient, worldId: string): Promise<void> {
  try {
    const { data } = await c.storage.from(BUCKET).list(worldId, { limit: 1000 });
    const names = (data ?? []).map((f) => `${worldId}/${f.name}`);
    if (names.length) await c.storage.from(BUCKET).remove(names);
  } catch {
    // the files go when Storage is next emptied
  }
}

async function forgetFilesOf(personId: string, worldId: string): Promise<void> {
  const rows = (await readLocal<FileRow>('files', personId)).filter((r) => r.data.worldId === worldId);
  await writeLocal('files', personId, [], rows.map((r) => r.data.id));
}

/** Keeps a picture as one of a world's files (here at once, online when it can) and answers its id. */
export async function putWorldFile(worldId: string, blob: Blob): Promise<string> {
  const personId = me();
  canEditMap(worldId);
  if (blob.size > MAX_FILE_BYTES) throw new Error('That picture is too big to keep (15 MB at most, after it’s made smaller).');
  const row: FileRow = { id: newId('file'), worldId, type: blob.type || 'image/webp', blob };
  const c = client;
  const goesOnline = c !== null && !state.onlineMissing;
  await writeLocal('files', personId, [{ value: row, pending: goesOnline }]);
  urls.set(row.id, Promise.resolve(URL.createObjectURL(blob)));
  if (goesOnline) {
    const result = await inOrder(() => putFileOnline(c, row));
    if (result === 'saved') await writeLocal('files', personId, [{ value: row }]);
    else if (result !== 'missing') set({ ...state, problem: result });
  }
  return row.id;
}

export async function removeWorldFile(worldId: string, fileId: string): Promise<void> {
  const personId = me();
  await writeLocal('files', personId, [], [fileId]);
  const url = urls.get(fileId);
  urls.delete(fileId);
  void url?.then((u) => u && URL.revokeObjectURL(u));
  if (client && !state.onlineMissing) {
    await inOrder(async () => {
      try {
        await client!.storage.from(BUCKET).remove([fileKey(worldId, fileId)]);
      } catch {
        // gone when Storage is emptied
      }
    });
  }
}

/** A world file's address for this page (kept while the page is open), from this browser or else the online account. */
export function worldFileUrl(worldId: string, fileId: string): Promise<string | null> {
  const known = urls.get(fileId);
  if (known) return known;
  const personId = state.personId;
  const work = (async () => {
    if (!personId) return null;
    const db = await database();
    if (db) {
      const row = (await asPromise(db.transaction('files', 'readonly').objectStore('files').get(keyOf(personId, fileId)))) as Row<FileRow> | undefined;
      if (row?.data?.blob) return URL.createObjectURL(row.data.blob);
    }
    const c = client;
    if (!c) return null;
    const { data, error } = await c.storage.from(BUCKET).download(fileKey(worldId, fileId));
    if (error || !data) return null;
    // Kept here too, so the map opens without the network next time.
    await writeLocal('files', personId, [{ value: { id: fileId, worldId, type: data.type || 'image/webp', blob: data } satisfies FileRow }]).catch(() => {});
    return URL.createObjectURL(data);
  })();
  urls.set(fileId, work);
  // A picture that couldn't be had is asked for again next time.
  void work.then((u) => {
    if (!u && urls.get(fileId) === work) urls.delete(fileId);
  });
  return work;
}

/** A world file as a Blob (for saving a map as a picture). */
export async function worldFileBlob(worldId: string, fileId: string): Promise<Blob | null> {
  const url = await worldFileUrl(worldId, fileId);
  if (!url) return null;
  return (await fetch(url)).blob();
}
