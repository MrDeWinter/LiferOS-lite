import { useSyncExternalStore } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cleanMeal, type Meal } from './meal';

/**
 * The person's meals in this window (meal.ts has what one is): kept in this browser's IndexedDB for every LiferOS tab
 * here (each change told to the others at once) and, with the online account, one private row each (temple_meals),
 * whose live changes bring a meal logged on another device. A save goes here first, so it lasts even when the online
 * save can't be made; it goes online again with the next connection. (The same as training's workoutStore.ts.)
 */

export interface MealsState {
  personId: string | null;
  status: 'idle' | 'loading' | 'ready';
  /** Newest first. */
  meals: Meal[];
  /** Online, the food setup hasn't been run yet (its table is missing): meals stay in this browser. */
  onlineMissing: boolean;
}

const EMPTY: MealsState = { personId: null, status: 'idle', meals: [], onlineMissing: false };
let state: MealsState = EMPTY;
const listeners = new Set<() => void>();
const set = (next: MealsState) => {
  state = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const mealsState = () => state;
export const onMealsChange = (listener: () => void) => subscribe(listener);
export function useMeals<T>(select: (s: MealsState) => T): T {
  return useSyncExternalStore(subscribe, () => select(state), () => select(state));
}

const newestFirst = (list: Meal[]) => [...list].sort((a, b) => b.at.localeCompare(a.at));
/** Takes in meals, a newer copy of one replacing an older (by when it was last changed). */
function merged(current: Meal[], incoming: Meal[], removed: string[] = []): Meal[] {
  const byId = new Map(current.map((w) => [w.id, w]));
  for (const w of incoming) {
    const here = byId.get(w.id);
    if (!here || here.updatedAt <= w.updatedAt) byId.set(w.id, w);
  }
  for (const id of removed) byId.delete(id);
  return newestFirst([...byId.values()]);
}

// ---- This browser ---------------------------------------------------------------------------------------------------

const DB_NAME = 'liferos-food';
interface Row {
  key: string;
  personId: string;
  data: Meal;
  /** Not online yet (saved while offline, or before the setup was run). */
  pending?: boolean;
}

let opening: Promise<IDBDatabase | null> | null = null;
function database(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  opening ??= new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains('meals')) req.result.createObjectStore('meals', { keyPath: 'key' }).createIndex('personId', 'personId');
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

async function readLocal(personId: string): Promise<Row[]> {
  const db = await database();
  if (!db) return [];
  return (await asPromise(db.transaction('meals', 'readonly').objectStore('meals').index('personId').getAll(personId))) as Row[];
}

async function writeLocal(personId: string, rows: { meal: Meal; pending?: boolean }[], remove: string[] = []): Promise<void> {
  const db = await database();
  if (!db) return;
  const tx = db.transaction('meals', 'readwrite');
  const store = tx.objectStore('meals');
  for (const r of rows) store.put({ key: keyOf(personId, r.meal.id), personId, data: r.meal, ...(r.pending ? { pending: true } : {}) } satisfies Row);
  for (const id of remove) store.delete(keyOf(personId, id));
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// Every LiferOS tab in this browser shows a change at once.
const TAB = Math.random().toString(36).slice(2);
type TabMessage = { tab: string; personId: string; meals?: Meal[]; removed?: string[] };
const tabs = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('liferos-food');
// In Node (the rules tests) an open channel would keep the process running; browsers have no unref.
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
  const incoming = (m.meals ?? []).map(cleanMeal).filter((w): w is Meal => w !== null);
  set({ ...state, meals: merged(state.meals, incoming, m.removed) });
});

// ---- Online ---------------------------------------------------------------------------------------------------------

const missingTable = (error: { code?: string; message: string }) => error.code === '42P01' || error.code === 'PGRST205' || /does not exist|Could not find the table/i.test(error.message);

let client: SupabaseClient | null = null;
let stopLive: (() => void) | null = null;

async function readOnline(c: SupabaseClient): Promise<Meal[] | 'missing'> {
  const out: Meal[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await c.from('temple_meals').select('data').order('day', { ascending: false }).range(from, from + 999);
    if (error) {
      if (missingTable(error)) return 'missing';
      throw new Error(error.message);
    }
    for (const row of (data ?? []) as { data: unknown }[]) {
      const w = cleanMeal(row.data);
      if (w) out.push(w);
    }
    if (!data || data.length < 1000) return out;
  }
}

async function putOnline(c: SupabaseClient, meal: Meal): Promise<'saved' | 'missing' | 'failed'> {
  const { error } = await c.from('temple_meals').upsert({ id: meal.id, day: meal.day, data: meal }, { onConflict: 'id' });
  if (!error) return 'saved';
  return missingTable(error) ? 'missing' : 'failed';
}

function watchOnline(c: SupabaseClient, personId: string): () => void {
  const channel = c.channel(`liferos-food-${personId}`);
  channel.on('postgres_changes', { event: '*', schema: 'public', table: 'temple_meals' }, (payload) => {
    if (state.personId !== personId) return;
    if (payload.eventType === 'DELETE') {
      const id = (payload.old as { id?: string }).id;
      if (id) {
        set({ ...state, meals: merged(state.meals, [], [id]) });
        void writeLocal(personId, [], [id]);
      }
      return;
    }
    const w = cleanMeal((payload.new as { data?: unknown }).data);
    if (!w) return;
    set({ ...state, meals: merged(state.meals, [w]) });
    void writeLocal(personId, [{ meal: w }]);
  });
  channel.subscribe();
  return () => {
    void c.removeChannel(channel);
  };
}

/** What was saved here while it couldn't go online, sent now. */
async function sendPending(personId: string): Promise<void> {
  if (!client) return;
  for (const row of await readLocal(personId)) {
    if (!row.pending) continue;
    const w = cleanMeal(row.data);
    if (!w) continue;
    const result = await putOnline(client, w);
    if (result === 'saved') await writeLocal(personId, [{ meal: w }]);
    else return;
  }
}

/** Connects the person's meals in this window (again when the person or the account changes). */
export async function connectMeals(personId: string, online: SupabaseClient | null): Promise<void> {
  if (state.personId === personId && client === online && state.status !== 'idle') return;
  stopLive?.();
  stopLive = null;
  client = online;
  set({ ...EMPTY, personId, status: 'loading' });
  const local = (await readLocal(personId)).map((r) => cleanMeal(r.data)).filter((w): w is Meal => w !== null);
  if (state.personId !== personId) return;
  let meals = newestFirst(local);
  let onlineMissing = false;
  if (online) {
    try {
      const there = await readOnline(online);
      if (there === 'missing') onlineMissing = true;
      else {
        meals = merged(meals, there);
        await writeLocal(personId, there.map((meal) => ({ meal })));
      }
    } catch {
      // offline: what this browser has, and the online copy follows when it's back
    }
  }
  if (state.personId !== personId) return;
  set({ personId, status: 'ready', meals, onlineMissing });
  if (online && !onlineMissing) {
    stopLive = watchOnline(online, personId);
    void sendPending(personId);
  }
}

/** Catches up after being away (live changes don't replay what was missed). */
export async function refreshMeals(): Promise<void> {
  const personId = state.personId;
  if (!personId || !client || state.onlineMissing) return;
  try {
    const there = await readOnline(client);
    if (there !== 'missing' && state.personId === personId) set({ ...state, meals: merged(state.meals, there) });
  } catch {
    // still offline
  }
  void sendPending(personId);
}

/** Saves a meal (new or changed): here at once, then online. Answers whether it reached the online account. */
export async function saveMeal(value: Meal): Promise<'saved' | 'here-only'> {
  const personId = state.personId;
  const meal = cleanMeal({ ...value, updatedAt: new Date().toISOString() });
  if (!personId) throw new Error('Your meals aren’t open in this window yet.');
  if (!meal) throw new Error('That meal can’t be saved: its day, time or food is missing.');
  set({ ...state, meals: merged(state.meals, [meal]) });
  tell({ personId, meals: [meal] });
  const result = client && !state.onlineMissing ? await putOnline(client, meal) : 'missing';
  await writeLocal(personId, [{ meal, pending: client !== null && result !== 'saved' }]);
  return result === 'saved' ? 'saved' : 'here-only';
}

/**
 * Saves many meals at once (an import): here first in one go, then online 200 rows a request. Answers how many
 * reached the online account (the rest go with the next connection, as one saved offline does).
 */
export async function saveMeals(values: readonly Meal[]): Promise<{ online: number; here: number; account: boolean }> {
  const personId = state.personId;
  if (!personId) throw new Error('Your meals aren’t open in this window yet.');
  const at = new Date().toISOString();
  const meals = values.map((v) => cleanMeal({ ...v, updatedAt: at })).filter((w): w is Meal => w !== null);
  const account = client !== null;
  if (!meals.length) return { online: 0, here: 0, account };
  set({ ...state, meals: merged(state.meals, meals) });
  tell({ personId, meals });
  const online = new Set<string>();
  if (client && !state.onlineMissing) {
    for (let i = 0; i < meals.length; i += 200) {
      const chunk = meals.slice(i, i + 200);
      const { error } = await client.from('temple_meals').upsert(chunk.map((w) => ({ id: w.id, day: w.day, data: w })), { onConflict: 'id' });
      if (error) break;
      for (const w of chunk) online.add(w.id);
    }
  }
  await writeLocal(personId, meals.map((meal) => ({ meal, pending: client !== null && !online.has(meal.id) })));
  return { online: online.size, here: meals.length, account };
}

/** Deletes many meals at once (an import taken back). */
export async function deleteMeals(ids: readonly string[]): Promise<void> {
  const personId = state.personId;
  if (!personId || !ids.length) return;
  set({ ...state, meals: merged(state.meals, [], [...ids]) });
  tell({ personId, removed: [...ids] });
  await writeLocal(personId, [], [...ids]);
  if (client && !state.onlineMissing) {
    for (let i = 0; i < ids.length; i += 200) {
      const { error } = await client.from('temple_meals').delete().in('id', ids.slice(i, i + 200));
      if (error && !missingTable(error)) throw new Error(`The meals were taken off this device, but not online yet: ${error.message}`);
    }
  }
}

export async function deleteMeal(id: string): Promise<void> {
  const personId = state.personId;
  if (!personId) return;
  set({ ...state, meals: merged(state.meals, [], [id]) });
  tell({ personId, removed: [id] });
  await writeLocal(personId, [], [id]);
  if (client && !state.onlineMissing) {
    const { error } = await client.from('temple_meals').delete().eq('id', id);
    if (error && !missingTable(error)) throw new Error(`The meal was taken off this device, but not online yet: ${error.message}`);
  }
}
