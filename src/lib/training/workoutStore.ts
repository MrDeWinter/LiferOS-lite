import { useSyncExternalStore } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cleanWorkout, type Workout } from './workout';
import { deleteTrack } from './trackStore';

/**
 * The person's finished workouts in this window (workout.ts has what one is): kept in this browser's IndexedDB for
 * every LiferOS tab here (each change told to the others at once) and, with the online account, one private row each
 * (temple_workouts), whose live changes bring a workout finished on another device. A save goes here first, so it
 * lasts even when the online save can't be made; it goes online again with the next connection.
 */

export interface WorkoutsState {
  personId: string | null;
  status: 'idle' | 'loading' | 'ready';
  /** Newest first. */
  workouts: Workout[];
  /** Online, the training setup hasn't been run yet (its table is missing): workouts stay in this browser. */
  onlineMissing: boolean;
}

const EMPTY: WorkoutsState = { personId: null, status: 'idle', workouts: [], onlineMissing: false };
let state: WorkoutsState = EMPTY;
const listeners = new Set<() => void>();
const set = (next: WorkoutsState) => {
  state = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const workoutsState = () => state;
export const onWorkoutsChange = (listener: () => void) => subscribe(listener);
export function useWorkouts<T>(select: (s: WorkoutsState) => T): T {
  return useSyncExternalStore(subscribe, () => select(state), () => select(state));
}

const newestFirst = (list: Workout[]) => [...list].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
/** Takes in workouts, a newer copy of one replacing an older (by when it was last changed). */
function merged(current: Workout[], incoming: Workout[], removed: string[] = []): Workout[] {
  const byId = new Map(current.map((w) => [w.id, w]));
  for (const w of incoming) {
    const here = byId.get(w.id);
    if (!here || here.updatedAt <= w.updatedAt) byId.set(w.id, w);
  }
  for (const id of removed) byId.delete(id);
  return newestFirst([...byId.values()]);
}

// ---- This browser ---------------------------------------------------------------------------------------------------

const DB_NAME = 'liferos-training';
interface Row {
  key: string;
  personId: string;
  data: Workout;
  /** Not online yet (saved while offline, or before the setup was run). */
  pending?: boolean;
}

let opening: Promise<IDBDatabase | null> | null = null;
function database(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  opening ??= new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains('workouts')) req.result.createObjectStore('workouts', { keyPath: 'key' }).createIndex('personId', 'personId');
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
  return (await asPromise(db.transaction('workouts', 'readonly').objectStore('workouts').index('personId').getAll(personId))) as Row[];
}

async function writeLocal(personId: string, rows: { workout: Workout; pending?: boolean }[], remove: string[] = []): Promise<void> {
  const db = await database();
  if (!db) return;
  const tx = db.transaction('workouts', 'readwrite');
  const store = tx.objectStore('workouts');
  for (const r of rows) store.put({ key: keyOf(personId, r.workout.id), personId, data: r.workout, ...(r.pending ? { pending: true } : {}) } satisfies Row);
  for (const id of remove) store.delete(keyOf(personId, id));
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// Every LiferOS tab in this browser shows a change at once.
const TAB = Math.random().toString(36).slice(2);
type TabMessage = { tab: string; personId: string; workouts?: Workout[]; removed?: string[] };
const tabs = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('liferos-training');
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
  const incoming = (m.workouts ?? []).map(cleanWorkout).filter((w): w is Workout => w !== null);
  set({ ...state, workouts: merged(state.workouts, incoming, m.removed) });
});

// ---- Online ---------------------------------------------------------------------------------------------------------

const missingTable = (error: { code?: string; message: string }) => error.code === '42P01' || error.code === 'PGRST205' || /does not exist|Could not find the table/i.test(error.message);

let client: SupabaseClient | null = null;
let stopLive: (() => void) | null = null;

async function readOnline(c: SupabaseClient): Promise<Workout[] | 'missing'> {
  const out: Workout[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await c.from('temple_workouts').select('data').order('day', { ascending: false }).range(from, from + 999);
    if (error) {
      if (missingTable(error)) return 'missing';
      throw new Error(error.message);
    }
    for (const row of (data ?? []) as { data: unknown }[]) {
      const w = cleanWorkout(row.data);
      if (w) out.push(w);
    }
    if (!data || data.length < 1000) return out;
  }
}

async function putOnline(c: SupabaseClient, workout: Workout): Promise<'saved' | 'missing' | 'failed'> {
  const { error } = await c.from('temple_workouts').upsert({ id: workout.id, day: workout.day, data: workout }, { onConflict: 'id' });
  if (!error) return 'saved';
  return missingTable(error) ? 'missing' : 'failed';
}

function watchOnline(c: SupabaseClient, personId: string): () => void {
  const channel = c.channel(`liferos-training-${personId}`);
  channel.on('postgres_changes', { event: '*', schema: 'public', table: 'temple_workouts' }, (payload) => {
    if (state.personId !== personId) return;
    if (payload.eventType === 'DELETE') {
      const id = (payload.old as { id?: string }).id;
      if (id) {
        set({ ...state, workouts: merged(state.workouts, [], [id]) });
        void writeLocal(personId, [], [id]);
      }
      return;
    }
    const w = cleanWorkout((payload.new as { data?: unknown }).data);
    if (!w) return;
    set({ ...state, workouts: merged(state.workouts, [w]) });
    void writeLocal(personId, [{ workout: w }]);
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
    const w = cleanWorkout(row.data);
    if (!w) continue;
    const result = await putOnline(client, w);
    if (result === 'saved') await writeLocal(personId, [{ workout: w }]);
    else return;
  }
}

/** Connects the person's workouts in this window (again when the person or the account changes). */
export async function connectWorkouts(personId: string, online: SupabaseClient | null): Promise<void> {
  if (state.personId === personId && client === online && state.status !== 'idle') return;
  stopLive?.();
  stopLive = null;
  client = online;
  set({ ...EMPTY, personId, status: 'loading' });
  const local = (await readLocal(personId)).map((r) => cleanWorkout(r.data)).filter((w): w is Workout => w !== null);
  if (state.personId !== personId) return;
  let workouts = newestFirst(local);
  let onlineMissing = false;
  if (online) {
    try {
      const there = await readOnline(online);
      if (there === 'missing') onlineMissing = true;
      else {
        workouts = merged(workouts, there);
        await writeLocal(personId, there.map((workout) => ({ workout })));
      }
    } catch {
      // offline: what this browser has, and the online copy follows when it's back
    }
  }
  if (state.personId !== personId) return;
  set({ personId, status: 'ready', workouts, onlineMissing });
  if (online && !onlineMissing) {
    stopLive = watchOnline(online, personId);
    void sendPending(personId);
  }
}

/** Catches up after being away (live changes don't replay what was missed). */
export async function refreshWorkouts(): Promise<void> {
  const personId = state.personId;
  if (!personId || !client || state.onlineMissing) return;
  try {
    const there = await readOnline(client);
    if (there !== 'missing' && state.personId === personId) set({ ...state, workouts: merged(state.workouts, there) });
  } catch {
    // still offline
  }
  void sendPending(personId);
}

/** Saves a workout (new or changed): here at once, then online. Answers whether it reached the online account. */
export async function saveWorkout(value: Workout): Promise<'saved' | 'here-only'> {
  const personId = state.personId;
  const workout = cleanWorkout({ ...value, updatedAt: new Date().toISOString() });
  if (!personId) throw new Error('Your workouts aren’t open in this window yet.');
  if (!workout) throw new Error('That workout can’t be saved: its day or start time is missing.');
  set({ ...state, workouts: merged(state.workouts, [workout]) });
  tell({ personId, workouts: [workout] });
  const result = client && !state.onlineMissing ? await putOnline(client, workout) : 'missing';
  await writeLocal(personId, [{ workout, pending: client !== null && result !== 'saved' }]);
  return result === 'saved' ? 'saved' : 'here-only';
}

/**
 * Saves many workouts at once (an import): here first in one go, then online 200 rows a request. Answers how many
 * reached the online account (the rest go with the next connection, as one saved offline does).
 */
export async function saveWorkouts(values: readonly Workout[]): Promise<{ online: number; here: number; account: boolean }> {
  const personId = state.personId;
  if (!personId) throw new Error('Your workouts aren’t open in this window yet.');
  const at = new Date().toISOString();
  const workouts = values.map((v) => cleanWorkout({ ...v, updatedAt: at })).filter((w): w is Workout => w !== null);
  const account = client !== null;
  if (!workouts.length) return { online: 0, here: 0, account };
  set({ ...state, workouts: merged(state.workouts, workouts) });
  tell({ personId, workouts });
  const online = new Set<string>();
  if (client && !state.onlineMissing) {
    for (let i = 0; i < workouts.length; i += 200) {
      const chunk = workouts.slice(i, i + 200);
      const { error } = await client.from('temple_workouts').upsert(chunk.map((w) => ({ id: w.id, day: w.day, data: w })), { onConflict: 'id' });
      if (error) break;
      for (const w of chunk) online.add(w.id);
    }
  }
  await writeLocal(personId, workouts.map((workout) => ({ workout, pending: client !== null && !online.has(workout.id) })));
  return { online: online.size, here: workouts.length, account };
}

/** Deletes many workouts at once (an import taken back), with their routes. */
export async function deleteWorkouts(ids: readonly string[]): Promise<void> {
  const personId = state.personId;
  if (!personId || !ids.length) return;
  const routes = state.workouts.filter((w) => ids.includes(w.id) && w.activity?.track).map((w) => w.id);
  set({ ...state, workouts: merged(state.workouts, [], [...ids]) });
  tell({ personId, removed: [...ids] });
  await writeLocal(personId, [], [...ids]);
  if (client && !state.onlineMissing) {
    for (let i = 0; i < ids.length; i += 200) {
      const { error } = await client.from('temple_workouts').delete().in('id', ids.slice(i, i + 200));
      if (error && !missingTable(error)) throw new Error(`The workouts were taken off this device, but not online yet: ${error.message}`);
    }
  }
  for (const id of routes) await deleteTrack(id).catch(() => undefined);
}

/** Deletes a workout, and its route when it's an activity's. */
export async function deleteWorkout(id: string): Promise<void> {
  const personId = state.personId;
  if (!personId) return;
  const route = state.workouts.some((w) => w.id === id && w.activity?.track);
  set({ ...state, workouts: merged(state.workouts, [], [id]) });
  tell({ personId, removed: [id] });
  await writeLocal(personId, [], [id]);
  if (client && !state.onlineMissing) {
    const { error } = await client.from('temple_workouts').delete().eq('id', id);
    if (error && !missingTable(error)) throw new Error(`The workout was taken off this device, but not online yet: ${error.message}`);
  }
  if (route) await deleteTrack(id);
}
