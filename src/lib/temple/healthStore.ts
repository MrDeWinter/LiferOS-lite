import { useSyncExternalStore } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { startOfWeek } from '../region';
import { dateOf, dayKey } from './days';
import { bodyFactsFrom, cleanHealthDay, healthEntries, healthKeptFrom, healthTotals, healthXpDays, isHealthKey, type HealthDay, type HealthEffort } from './health';
import { effortOf, maxHeartRate } from './bodyStats';
import type { DayChange } from './backend';
import { cleanItem, type TempleBody, type TempleEntry } from './record';
import { record, saveItem, templeState } from './store';
import { workoutsState } from '../training/workoutStore';
import { recordedHere, stepsInRecorded } from '../training/xp';
import { stableJson } from '../jsonText';

/**
 * The person's health data in this window (health.ts has what it is and its rules): the days their phone sent
 * (LiferCompanion reads Health Connect and sends them to the LiferOS window answering it), kept in this browser's
 * IndexedDB for every LiferOS tab here (each change told to the others at once), and online as daily totals only
 * (temple_health), so another device shows the Body tab too, without the hour by hour. The XP the days earn goes on
 * the Temple's record under "health:" keys (syncHealthXp).
 */

/** The phone that sends health data, and what it may read. */
export interface HealthPhone {
  device: string;
  name: string;
  /** When it last sent (ISO). */
  at: string;
  /** Which kinds Health Connect lets it read (health.ts HEALTH_KINDS keys). */
  granted: string[];
  /** It may read in the background too, so health comes in without opening it. */
  background: boolean;
}

export interface HealthState {
  personId: string | null;
  status: 'idle' | 'loading' | 'ready';
  days: Record<string, HealthDay>;
  phone: HealthPhone | null;
  /** Online, the health setup hasn't been run yet (its table is missing): health stays on this computer. */
  onlineMissing: boolean;
}

const EMPTY: HealthState = { personId: null, status: 'idle', days: {}, phone: null, onlineMissing: false };
let state: HealthState = EMPTY;
const listeners = new Set<() => void>();
const set = (next: HealthState) => {
  state = next;
  listeners.forEach((l) => l());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const healthState = (): HealthState => state;
export function useHealth<T>(select: (s: HealthState) => T): T {
  return useSyncExternalStore(subscribe, () => select(state), () => select(state));
}
export const onHealthChange = (listener: () => void) => subscribe(listener);

// ---- This browser ---------------------------------------------------------------------------------------------------

const DB_NAME = 'liferos-health';
interface DayRow {
  key: string;
  personId: string;
  day: string;
  data: HealthDay;
}
interface PhoneRow {
  personId: string;
  phone: HealthPhone | null;
}

let opening: Promise<IDBDatabase | null> | null = null;
function database(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  opening ??= new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('days')) db.createObjectStore('days', { keyPath: 'key' }).createIndex('personId', 'personId');
      if (!db.objectStoreNames.contains('phone')) db.createObjectStore('phone', { keyPath: 'personId' });
    };
    req.onsuccess = () => {
      req.result.onversionchange = () => req.result.close();
      resolve(req.result);
    };
    // No storage here (a private window): health lasts for this tab.
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
  return opening;
}

const asPromise = <T,>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
const finished = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });

async function readLocal(personId: string): Promise<{ days: HealthDay[]; phone: HealthPhone | null }> {
  const db = await database();
  if (!db) return { days: [], phone: null };
  const tx = db.transaction(['days', 'phone'], 'readonly');
  const rows = (await asPromise(tx.objectStore('days').index('personId').getAll(personId))) as DayRow[];
  const phone = ((await asPromise(tx.objectStore('phone').get(personId))) as PhoneRow | undefined)?.phone ?? null;
  return { days: rows.map((r) => cleanHealthDay(r.data)).filter((d): d is HealthDay => d !== null), phone };
}

async function writeLocal(personId: string, days: HealthDay[], phone: HealthPhone | null | undefined, remove: string[] = []): Promise<void> {
  const db = await database();
  if (!db) return;
  const tx = db.transaction(['days', 'phone'], 'readwrite');
  const store = tx.objectStore('days');
  for (const d of days) store.put({ key: `${personId}|${d.day}`, personId, day: d.day, data: d } satisfies DayRow);
  for (const day of remove) store.delete(`${personId}|${day}`);
  if (phone !== undefined) tx.objectStore('phone').put({ personId, phone } satisfies PhoneRow);
  await finished(tx);
}

async function forgetLocal(personId: string): Promise<void> {
  const db = await database();
  if (!db) return;
  const tx = db.transaction(['days', 'phone'], 'readwrite');
  const keys = (await asPromise(tx.objectStore('days').index('personId').getAllKeys(personId))) as string[];
  for (const key of keys) tx.objectStore('days').delete(key);
  tx.objectStore('phone').delete(personId);
  await finished(tx);
}

// Every LiferOS tab in this browser shows a change at once.
const TAB = Math.random().toString(36).slice(2);
type TabMessage = { tab: string; personId: string; days?: HealthDay[]; phone?: HealthPhone | null; forgot?: boolean };
const tabs = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('liferos-health');
const tell = (message: Omit<TabMessage, 'tab'>) => {
  try {
    tabs?.postMessage({ tab: TAB, ...message } satisfies TabMessage);
  } catch {
    // The other tabs read it when they open.
  }
};
tabs?.addEventListener('message', (event: MessageEvent<TabMessage>) => {
  const m = event.data;
  if (!m || m.tab === TAB || m.personId !== state.personId) return;
  if (m.forgot) return set({ ...state, days: {}, phone: null });
  const days = { ...state.days };
  for (const d of m.days ?? []) {
    const clean = cleanHealthDay(d);
    if (clean) days[clean.day] = clean;
  }
  set({ ...state, days, ...(m.phone !== undefined ? { phone: m.phone } : {}) });
});

// ---- Online (daily totals only) ---------------------------------------------------------------------------------------

const missingTable = (error: { code?: string; message?: string }) => error.code === '42P01' || error.code === 'PGRST205' || /temple_health/.test(error.message ?? '');

/** A day back from its online totals (no hour by hour; the night's times rebuilt from its clock times). */
function fromTotals(day: string, data: unknown): HealthDay | null {
  const raw = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const sleep = raw.sleep as { bedtime?: number; wake?: number; asleepMin?: number } | undefined;
  if (sleep && typeof sleep.bedtime === 'number' && typeof sleep.wake === 'number') {
    const end = dateOf(day);
    end.setHours(Math.floor(sleep.wake / 60), sleep.wake % 60);
    const start = dateOf(day);
    start.setHours(Math.floor(sleep.bedtime / 60), sleep.bedtime % 60);
    // Bed before midnight was the evening before.
    if (start > end) start.setDate(start.getDate() - 1);
    raw.sleep = { ...sleep, start: start.toISOString(), end: end.toISOString() };
  }
  return cleanHealthDay({ ...raw, day });
}

let online: SupabaseClient | null = null;

async function readOnline(client: SupabaseClient): Promise<HealthDay[] | 'missing'> {
  const { data, error } = await client.from('temple_health').select('day, data').gte('day', healthKeptFrom());
  if (error) {
    if (missingTable(error)) return 'missing';
    throw new Error(error.message);
  }
  return ((data ?? []) as { day: string; data: unknown }[]).map((r) => fromTotals(r.day, r.data)).filter((d): d is HealthDay => d !== null);
}

async function writeOnline(client: SupabaseClient, days: HealthDay[]): Promise<void> {
  if (!days.length || state.onlineMissing) return;
  const { error } = await client.from('temple_health').upsert(days.map((d) => ({ day: d.day, data: healthTotals(d) })), { onConflict: 'person_id,day' });
  if (error && missingTable(error)) set({ ...state, onlineMissing: true });
  else if (error) throw new Error(error.message);
}

// ---- Connecting, saving, forgetting -------------------------------------------------------------------------------------

/** Loads the person's health data here (TempleEverywhere keeps it connected to whoever uses LiferOS). */
export async function connectHealth(personId: string, client: SupabaseClient | null): Promise<void> {
  if (state.personId === personId && online === client && state.status !== 'idle') return;
  online = client;
  set({ ...EMPTY, personId, status: 'loading' });
  const local = await readLocal(personId).catch(() => ({ days: [] as HealthDay[], phone: null }));
  const days: Record<string, HealthDay> = Object.fromEntries(local.days.map((d) => [d.day, d]));
  let onlineMissing = false;
  if (client) {
    const remote = await readOnline(client).catch(() => [] as HealthDay[]);
    if (remote === 'missing') onlineMissing = true;
    // A day this browser has whole (with its hours) stays, unless the account has a newer reading.
    else for (const d of remote) if (!days[d.day] || d.readAt > days[d.day]!.readAt) days[d.day] = d;
  }
  if (state.personId !== personId) return;
  set({ personId, status: 'ready', days, phone: local.phone, onlineMissing });
}

/**
 * Days the person's phone sent: kept here (and online as totals), shown in every tab, and their XP put on the record.
 * A day the phone read earlier than the one kept stays as it is. Answers the days kept.
 */
export async function saveHealthDays(personId: string, incoming: unknown[], phone: HealthPhone): Promise<HealthDay[]> {
  if (state.personId !== personId) await connectHealth(personId, online);
  const kept: HealthDay[] = [];
  const days = { ...state.days };
  for (const raw of incoming.slice(0, 60)) {
    const d = cleanHealthDay(raw);
    if (!d || (days[d.day] && days[d.day]!.readAt > d.readAt)) continue;
    days[d.day] = d;
    kept.push(d);
  }
  // Older than the Body tab keeps: gone here.
  const from = healthKeptFrom();
  const old = Object.keys(days).filter((day) => day < from);
  for (const day of old) delete days[day];
  set({ ...state, days, phone });
  tell({ personId, days: kept, phone });
  await writeLocal(personId, kept, phone, old);
  if (online) await writeOnline(online, kept).catch(() => undefined);
  syncHealthXp(personId);
  return kept;
}

/** Forgets the health data kept here and online. The XP it gave stays (as Forget does for focus sessions). */
export async function forgetHealth(personId: string): Promise<void> {
  if (state.personId === personId) set({ ...state, days: {}, phone: null });
  tell({ personId, forgot: true });
  await forgetLocal(personId);
  if (online && !state.onlineMissing) await online.from('temple_health').delete().gte('day', '1900-01-01');
}

// ---- XP ------------------------------------------------------------------------------------------------------------------

const weekStartOf = (day: string) => dayKey(startOfWeek(dateOf(day)));
const sameEntry = (a: TempleEntry | undefined, b: TempleEntry) => Boolean(a) && a!.label === b.label && a!.amount === b.amount && stableJson(a!.xp) === stableJson(b.xp);

/**
 * Puts the last week's health XP on the Temple's record (only what changed): steps, beating the person's normal,
 * workouts and the week's bonus, sleep and bedtime, water. A day the phone sent nothing for keeps what it gave.
 */
export function syncHealthXp(personId: string, today = dayKey()): void {
  const temple = templeState();
  if (temple.status !== 'ready' || temple.personId !== personId || state.personId !== personId) return;
  const effort = effortFor(personId);
  const changes: DayChange[] = [];
  for (const day of healthXpDays(today)) {
    if (!state.days[day]) continue;
    // A workout recorded with LiferCompanion counts as itself, not again as Health Connect's.
    const recorded = workoutsState().personId === personId ? workoutsState().workouts : [];
    // And steps taken in a recorded walk or run count with it, not again as the day's steps.
    const want = healthEntries(state.days, day, weekStartOf, effort, (w) => recordedHere(w.start, w.end, recorded), stepsInRecorded(recorded, day));
    const have = temple.days[day]?.entries ?? {};
    const replace: Record<string, TempleEntry> = {};
    for (const [key, entry] of Object.entries(want)) if (!sameEntry(have[key], entry)) replace[key] = entry;
    const remove = Object.keys(have).filter((key) => isHealthKey(key) && !want[key]);
    if (Object.keys(replace).length || remove.length) changes.push({ day, ...(Object.keys(replace).length ? { replace } : {}), ...(remove.length ? { remove } : {}) });
  }
  if (changes.length) record(changes);
}

// ---- The person's body (height, weight, sex, birth year) ---------------------------------------------------------------

export const bodyItemId = (personId: string) => `body-${personId}`;

/** What the person gave of their body (a private Temple item), if anything. */
export function bodyItem(personId: string): TempleBody | undefined {
  return templeState().items.find((i): i is TempleBody => i.kind === 'body' && i.id === bodyItemId(personId));
}

/** The person's body as the formulas take it: what they gave, with a newer weight from Health Connect. */
export const bodyFacts = (personId: string) => bodyFactsFrom(bodyItem(personId), state.personId === personId ? state.days : {});

/** The effort bonus for the person (1 when they haven't given their body). */
export function effortFor(personId: string, now = new Date()): HealthEffort {
  const facts = bodyFacts(personId);
  return { effort: effortOf(facts, now), maxHr: maxHeartRate(facts, now) };
}

export type BodyPatch = Partial<Pick<TempleBody, 'heightCm' | 'weightKg' | 'sex' | 'birthYear'>>;

/** Saves what the person gave of their body (a weight given now counts from today), and their health XP follows it. */
export function saveBody(personId: string, patch: BodyPatch): TempleBody | null {
  const before = bodyItem(personId);
  const next = cleanItem({
    kind: 'body',
    id: bodyItemId(personId),
    title: 'Body',
    createdAt: before?.createdAt ?? new Date().toISOString(),
    ...before,
    ...patch,
    ...(patch.weightKg !== undefined && patch.weightKg !== before?.weightKg ? { weightAt: new Date().toISOString() } : {}),
  });
  if (!next || next.kind !== 'body') return null;
  saveItem(next);
  syncHealthXp(personId);
  return next;
}
