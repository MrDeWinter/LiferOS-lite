import { useSyncExternalStore } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PersonId } from '../../types';
import type { CalEvent, CalendarInfo } from './types';

/**
 * The person's calendars and events, wherever they're kept: this browser (IndexedDB) for LiferOS on this computer,
 * or their own rows online (cal_calendars, cal_events). Every LiferOS window shows a change at once (a
 * BroadcastChannel); online, other devices' changes are asked for when LiferOS comes back on screen and every 30
 * seconds while it's on screen. Deletions are kept as markers for 30 days, so other devices and Google hear of them.
 */

export interface CalendarState {
  status: 'idle' | 'loading' | 'ready';
  personId: PersonId | null;
  source: 'local' | 'online' | null;
  calendars: CalendarInfo[];
  events: CalEvent[];
  /** Why the online calendar can't be used (its setup isn't run yet), in words. */
  problem: string | null;
}

interface Backend {
  load(personId: PersonId): Promise<{ calendars: CalendarInfo[]; events: CalEvent[] }>;
  /** Rows changed since a moment (online), to catch up with other devices. */
  changedSince?(personId: PersonId, since: string): Promise<{ calendars: CalendarInfo[]; events: CalEvent[] }>;
  putCalendars(list: CalendarInfo[]): Promise<void>;
  putEvents(list: CalEvent[]): Promise<void>;
  removeEvents(ids: string[]): Promise<void>;
}

const KEEP_DELETED_MS = 30 * 86_400_000;
const CHANNEL = 'liferos-calendar';

let state: CalendarState = { status: 'idle', personId: null, source: null, calendars: [], events: [], problem: null };
let backend: Backend | null = null;
let lastSeen = '';
const listeners = new Set<() => void>();
let channel: BroadcastChannel | null = null;

function emit() {
  for (const l of listeners) l();
}
function set(patch: Partial<CalendarState>) {
  state = { ...state, ...patch };
  emit();
}
function tellOthers(message: { personId: PersonId; calendars?: CalendarInfo[]; events?: CalEvent[]; removed?: string[] }) {
  try {
    channel?.postMessage(message);
  } catch {
    // no channel: other windows catch up when they're seen again
  }
}

export const calendarState = () => state;
export const useCalendarState = () => useSyncExternalStore(subscribe, calendarState, calendarState);
export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// ---- This browser ----------------------------------------------------------------------------------------------

let localDb: Promise<IDBDatabase> | null = null;
function openLocal(): Promise<IDBDatabase> {
  localDb ??= new Promise((resolve, reject) => {
    const open = indexedDB.open('liferos-calendar', 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore('calendars', { keyPath: 'id' });
      open.result.createObjectStore('events', { keyPath: 'id' });
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  return localDb;
}

const all = <T,>(db: IDBDatabase, store: string) =>
  new Promise<T[]>((resolve, reject) => {
    const r = db.transaction(store, 'readonly').objectStore(store).getAll();
    r.onsuccess = () => resolve(r.result as T[]);
    r.onerror = () => reject(r.error);
  });

function write(db: IDBDatabase, store: string, run: (s: IDBObjectStore) => void) {
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    run(tx.objectStore(store));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

const localBackend: Backend = {
  async load(personId) {
    const db = await openLocal();
    const [calendars, events] = await Promise.all([all<CalendarInfo>(db, 'calendars'), all<CalEvent>(db, 'events')]);
    return { calendars: calendars.filter((c) => c.ownerId === personId), events: events.filter((e) => e.ownerId === personId) };
  },
  async putCalendars(list) {
    const db = await openLocal();
    await write(db, 'calendars', (s) => list.forEach((c) => s.put(c)));
  },
  async putEvents(list) {
    const db = await openLocal();
    await write(db, 'events', (s) => list.forEach((e) => s.put(e)));
  },
  async removeEvents(ids) {
    const db = await openLocal();
    await write(db, 'events', (s) => ids.forEach((id) => s.delete(id)));
  },
};

/** Everyone's events on this computer (for busy times between profiles here), never their details on screen. */
export async function localEventsOf(personId: PersonId): Promise<CalEvent[]> {
  return (await localBackend.load(personId)).events;
}

// ---- Online -----------------------------------------------------------------------------------------------------

function onlineBackend(client: SupabaseClient): Backend {
  const missing = (message: string) => /cal_events|cal_calendars|does not exist|schema cache/i.test(message);
  const eventRow = (e: CalEvent) => ({
    id: e.id,
    person_id: e.ownerId,
    calendar_id: e.calendarId,
    starts_at: new Date(/^\d{4}-\d{2}-\d{2}$/.test(e.start) ? `${e.start}T00:00:00Z` : e.start).toISOString(),
    ends_at: new Date(/^\d{4}-\d{2}-\d{2}$/.test(e.end) ? `${e.end}T00:00:00Z` : e.end).toISOString(),
    recurring: Boolean(e.rrule),
    show_as: e.showAs,
    deleted: Boolean(e.deleted),
    data: e,
  });
  return {
    async load(personId) {
      const [cals, evs] = await Promise.all([client.from('cal_calendars').select('data').eq('person_id', personId), client.from('cal_events').select('data').eq('person_id', personId)]);
      const error = cals.error ?? evs.error;
      if (error) throw Object.assign(new Error(error.message), { missing: missing(error.message) });
      return { calendars: (cals.data ?? []).map((r) => r.data as CalendarInfo), events: (evs.data ?? []).map((r) => r.data as CalEvent) };
    },
    async changedSince(personId, since) {
      const [cals, evs] = await Promise.all([
        client.from('cal_calendars').select('data').eq('person_id', personId).gt('updated_at', since),
        client.from('cal_events').select('data').eq('person_id', personId).gt('updated_at', since),
      ]);
      if (cals.error || evs.error) return { calendars: [], events: [] };
      return { calendars: (cals.data ?? []).map((r) => r.data as CalendarInfo), events: (evs.data ?? []).map((r) => r.data as CalEvent) };
    },
    async putCalendars(list) {
      if (!list.length) return;
      const { error } = await client.from('cal_calendars').upsert(list.map((c) => ({ id: c.id, person_id: c.ownerId, data: c })));
      if (error) throw new Error(error.message);
    },
    async putEvents(list) {
      if (!list.length) return;
      const { error } = await client.from('cal_events').upsert(list.map(eventRow));
      if (error) throw new Error(error.message);
    },
    async removeEvents(ids) {
      if (!ids.length) return;
      const { error } = await client.from('cal_events').delete().in('id', ids);
      if (error) throw new Error(error.message);
    },
  };
}

// ---- Opening a person's calendar ----------------------------------------------------------------------------------

let connected: { personId: PersonId; client: SupabaseClient | null } | null = null;

/** Opens the person's calendar from where it's kept (online with a client, otherwise this browser). */
export async function connectCalendar(personId: PersonId, client: SupabaseClient | null): Promise<void> {
  if (connected && connected.personId === personId && connected.client === client && state.status !== 'idle') return;
  connected = { personId, client };
  backend = client ? onlineBackend(client) : localBackend;
  set({ status: 'loading', personId, source: client ? 'online' : 'local', calendars: [], events: [], problem: null });
  try {
    channel?.close();
    channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = (m: MessageEvent<{ personId: PersonId; calendars?: CalendarInfo[]; events?: CalEvent[]; removed?: string[] }>) => {
      if (m.data?.personId !== state.personId) return;
      takeIn(m.data.calendars ?? [], m.data.events ?? [], m.data.removed ?? []);
    };
  } catch {
    channel = null;
  }
  try {
    const loaded = await backend.load(personId);
    if (connected?.personId !== personId) return;
    lastSeen = new Date().toISOString();
    const cutoff = new Date(Date.now() - KEEP_DELETED_MS).toISOString();
    const stale = loaded.events.filter((e) => e.deleted && e.updatedAt < cutoff && !e.google?.pending).map((e) => e.id);
    if (stale.length) void backend.removeEvents(stale).catch(() => undefined);
    set({ status: 'ready', calendars: loaded.calendars, events: loaded.events.filter((e) => !stale.includes(e.id)) });
  } catch (error) {
    const missing = (error as { missing?: boolean }).missing;
    // Online without the calendar's setup yet: the calendar works in this browser until it's run.
    if (missing && client) {
      backend = localBackend;
      const loaded = await localBackend.load(personId).catch(() => ({ calendars: [], events: [] }));
      set({ status: 'ready', source: 'local', calendars: loaded.calendars, events: loaded.events, problem: 'The online calendar isn’t set up yet, so your calendar is kept in this browser for now. The owner runs LiferOS’s latest setup (Settings → Online setup).' });
      return;
    }
    set({ status: 'ready', problem: error instanceof Error ? error.message : String(error) });
  }
}

/** Other devices' changes (online): asked for when LiferOS is seen again and every half minute on screen. */
export async function catchUp(): Promise<void> {
  if (!backend?.changedSince || !state.personId || state.status !== 'ready') return;
  const since = lastSeen;
  lastSeen = new Date().toISOString();
  const changed = await backend.changedSince(state.personId, since);
  takeIn(changed.calendars, changed.events, []);
}

/** Changes from elsewhere, newest kept (a change made here and not yet saved there is never undone). */
function takeIn(calendars: CalendarInfo[], events: CalEvent[], removed: string[]) {
  if (!calendars.length && !events.length && !removed.length) return;
  const byId = <T extends { id: string; updatedAt: string }>(now: T[], incoming: T[]) => {
    const map = new Map(now.map((x) => [x.id, x]));
    for (const x of incoming) {
      const have = map.get(x.id);
      if (!have || have.updatedAt <= x.updatedAt) map.set(x.id, x);
    }
    return [...map.values()];
  };
  set({ calendars: byId(state.calendars, calendars), events: byId(state.events, events).filter((e) => !removed.includes(e.id)) });
}

// ---- Changing things -------------------------------------------------------------------------------------------

const now = () => new Date().toISOString();

async function persist(run: () => Promise<void>) {
  try {
    await run();
  } catch (error) {
    set({ problem: `A change to your calendar couldn’t be saved: ${error instanceof Error ? error.message : String(error)}. It’s tried again with your next change.` });
    return;
  }
  if (state.problem?.startsWith('A change to your calendar')) set({ problem: null });
}

export function saveCalendar(calendar: CalendarInfo): CalendarInfo {
  const next = { ...calendar, updatedAt: now() };
  let calendars = state.calendars.some((c) => c.id === next.id) ? state.calendars.map((c) => (c.id === next.id ? next : c)) : [...state.calendars, next];
  // One default at a time.
  if (next.isDefault) calendars = calendars.map((c) => (c.id !== next.id && c.isDefault ? { ...c, isDefault: false, updatedAt: now() } : c));
  const changed = calendars.filter((c) => c.id === next.id || (next.isDefault && state.calendars.find((o) => o.id === c.id)?.isDefault !== c.isDefault));
  set({ calendars });
  tellOthers({ personId: next.ownerId, calendars: changed });
  void persist(() => backend!.putCalendars(changed));
  return next;
}

/** Saves events (new or changed); events in a Google calendar are marked to go to Google too. */
export function saveEvents(list: CalEvent[], options: { fromGoogle?: boolean } = {}): CalEvent[] {
  if (!list.length) return [];
  const calendars = new Map(state.calendars.map((c) => [c.id, c]));
  const saved = list.map((e) => {
    const calendar = calendars.get(e.calendarId);
    const google = calendar?.kind === 'google' && calendar.google ? { calendarId: calendar.google.calendarId, ...(e.google ?? {}), ...(options.fromGoogle ? {} : { pending: e.deleted ? ('delete' as const) : ('save' as const) }) } : e.google;
    return { ...e, updatedAt: now(), ...(google ? { google } : {}) };
  });
  const ids = new Set(saved.map((e) => e.id));
  set({ events: [...state.events.filter((e) => !ids.has(e.id)), ...saved] });
  tellOthers({ personId: saved[0]!.ownerId, events: saved });
  void persist(() => backend!.putEvents(saved));
  return saved;
}

export const saveEvent = (event: CalEvent, options?: { fromGoogle?: boolean }) => saveEvents([event], options)[0]!;

/** Takes an event out: kept as a marker (other devices and Google hear of it), and gone from every view. */
export function deleteEvent(id: string, options: { fromGoogle?: boolean } = {}): void {
  const event = state.events.find((e) => e.id === id);
  if (!event) return;
  // Its own changed occurrences go with a repeating event.
  const going = [event, ...state.events.filter((e) => e.recurringId === id)];
  saveEvents(
    going.map((e) => ({ ...e, deleted: true })),
    options,
  );
}

/** Forgets markers once they've gone where they had to (Google sync calls this). */
export function forgetEvents(ids: string[]): void {
  if (!ids.length) return;
  set({ events: state.events.filter((e) => !ids.includes(e.id)) });
  tellOthers({ personId: state.personId!, removed: ids });
  void persist(() => backend!.removeEvents(ids));
}

/** The person's own calendar, made the first time it's needed. */
export function ensureDefaultCalendar(personId: PersonId): CalendarInfo {
  const existing = state.calendars.find((c) => c.isDefault && !c.deleted) ?? state.calendars.find((c) => c.kind === 'own' && !c.deleted);
  if (existing) return existing;
  return saveCalendar({ id: `cal-${personId.slice(0, 8)}-${Date.now().toString(36)}`, ownerId: personId, name: 'Calendar', color: 'blue', kind: 'own', isDefault: true, createdAt: now(), updatedAt: now() });
}

export const visibleCalendars = (s: CalendarState) => s.calendars.filter((c) => !c.deleted);
export const liveEvents = (s: CalendarState) => {
  const hidden = new Set(s.calendars.filter((c) => c.hidden || c.deleted).map((c) => c.id));
  return s.events.filter((e) => !e.deleted && !hidden.has(e.calendarId));
};

export const newEventId = () => `ev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
/** A UID other calendars know the event by (kept for its whole life). */
export const newUid = () => `${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}@liferos`;
