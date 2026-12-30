import { useSyncExternalStore } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { localTempleBackend, mergeDay, type DayChange, type TempleBackend, type TempleChange } from './backend';
import { SupabaseTempleBackend } from './supabaseBackend';
import { DAYS_KEPT, NEW_TOTALS, cleanDay, fold, foldThrough, type JournalDay, type TempleCard, type TempleDay, type TempleItem, type TempleQuest, type TempleTotals } from './record';
import { addDays, dayKey } from './days';
import { periodStart, questProgress } from './quests';

/**
 * The person's Temple in this window: their days, quests, habits, things to
 * avoid and totals, from this browser or from their account online. Changes
 * show at once and are saved one after another, in order; one that couldn't
 * be saved goes again with the next change (or a minute later) and says why
 * meanwhile. Other windows and devices show each change as it's saved.
 */

export interface TempleState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  personId: string | null;
  source: 'local' | 'online' | null;
  /** False when the browser keeps nothing (the Temple lasts only for this tab). */
  persistent: boolean;
  days: Record<string, TempleDay>;
  items: TempleItem[];
  totals: TempleTotals;
  /** Journal days read so far (the recent ones, and older ones as they're opened). */
  journal: Record<string, JournalDay>;
  cards: TempleCard[];
  /** Why the last save didn't go through, in plain words (cleared when one does). */
  problem: string | null;
}

const EMPTY: TempleState = { status: 'idle', personId: null, source: null, persistent: true, days: {}, items: [], totals: NEW_TOTALS, journal: {}, cards: [], problem: null };

/** The journal's days read when the Temple opens; older ones are read when opened. */
const journalFrom = () => addDays(dayKey(), -DAYS_KEPT);

let state: TempleState = EMPTY;
const listeners = new Set<() => void>();

function set(next: TempleState) {
  state = next;
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const templeState = (): TempleState => state;

export function useTemple<T>(select: (s: TempleState) => T): T {
  return useSyncExternalStore(subscribe, () => select(state), () => select(state));
}

/** Calls back whenever the Temple changes (for work outside React). */
export const onTempleChange = (listener: () => void) => subscribe(listener);

// ---- Connecting -----------------------------------------------------------------------------

type Source = { kind: 'local' } | { kind: 'online'; client: SupabaseClient };

let backend: TempleBackend | null = null;
let stopRemote: (() => void) | null = null;
let connecting: { personId: string; source: Source } | null = null;
let loadedAt = 0;
/** A load that failed, opened again by itself (connectTemple). */
let retry: { personId: string; source: Source; tries: number } | null = null;

const sameSource = (a: Source, b: Source) => a.kind === b.kind && (a.kind === 'local' || a.client === (b as { client: SupabaseClient }).client);

/** Loads the person's Temple from where it lives (App keeps it connected to whoever uses LiferOS). */
export async function connectTemple(personId: string, source: Source): Promise<void> {
  if (connecting && connecting.personId === personId && sameSource(connecting.source, source) && state.status !== 'error') return;
  connecting = { personId, source };
  stopRemote?.();
  stopRemote = null;
  unconfirmed = [];
  set({ ...EMPTY, status: 'loading', personId, source: source.kind });
  try {
    const next = source.kind === 'online' ? new SupabaseTempleBackend(source.client) : await localTempleBackend();
    const data = await next.load(personId, journalFrom());
    if (connecting?.personId !== personId || !sameSource(connecting.source, source)) return;
    backend = next;
    loadedAt = Date.now();
    retry = null;
    set({
      status: 'ready',
      personId,
      source: source.kind,
      persistent: next.persistent,
      days: Object.fromEntries(data.days.map((d) => [d.day, d])),
      items: data.items,
      totals: data.totals,
      journal: Object.fromEntries(data.journal.map((j) => [j.day, j])),
      cards: data.cards,
      problem: null,
    });
    stopRemote = next.subscribe?.(personId, applyRemote) ?? null;
  } catch (error) {
    if (connecting?.personId !== personId || !sameSource(connecting.source, source)) return;
    set({ ...state, status: 'error', problem: error instanceof Error ? error.message : String(error) });
    // Not signed in yet, offline, the database busy: opened again by itself, sooner first, then once a minute, for as
    // long as this person and source are still the ones wanted (nothing else asks again while the window stays open).
    const tries = (retry?.personId === personId && sameSource(retry.source, source) ? retry.tries : 0) + 1;
    retry = { personId, source, tries };
    setTimeout(() => {
      if (connecting?.personId !== personId || !sameSource(connecting.source, source) || state.status !== 'error') return;
      void connectTemple(personId, source);
    }, Math.min(60_000, 5_000 * 2 ** (tries - 1)));
  }
}

/** Online: live changes don't replay what was missed while away, so coming back reads it all again. */
export async function refreshTemple(minAgeMs = 30_000): Promise<void> {
  if (!backend || state.status !== 'ready' || state.source !== 'online' || Date.now() - loadedAt < minAgeMs) return;
  const personId = state.personId!;
  try {
    const data = await backend.load(personId, journalFrom());
    if (state.personId !== personId) return;
    // Days are never deleted except by folding, which leaves the totals: a read answering none of several known days
    // is a sign-in that didn't come through, not a Temple emptied (as the Workspace's lists judge it).
    if (!data.days.length && Object.keys(state.days).length > 1) return;
    loadedAt = Date.now();
    const days = Object.fromEntries(data.days.map((d) => [d.day, reapply(d)]));
    const journal = { ...state.journal };
    for (const j of data.journal) if (!journal[j.day] || j.updatedAt >= journal[j.day].updatedAt) journal[j.day] = j;
    set({ ...state, days, items: data.items, totals: data.totals.version >= state.totals.version ? data.totals : state.totals, journal, cards: data.cards });
  } catch {
    // Offline: the next change or return tries again.
  }
}

function applyRemote(change: TempleChange) {
  if (state.status !== 'ready') return;
  switch (change.type) {
    case 'day':
      set({ ...state, days: { ...state.days, [change.day.day]: reapply(change.day) } });
      break;
    case 'day-removed': {
      const days = { ...state.days };
      delete days[change.day];
      set({ ...state, days });
      break;
    }
    case 'item':
      set({ ...state, items: [...state.items.filter((i) => i.id !== change.item.id), change.item] });
      break;
    case 'item-removed':
      set({ ...state, items: state.items.filter((i) => i.id !== change.id) });
      break;
    case 'totals':
      if (change.totals.version >= state.totals.version) set({ ...state, totals: change.totals });
      break;
    case 'journal': {
      // A newer write here (still being saved) wins over an older one arriving.
      const now = state.journal[change.day.day];
      if (!now || change.day.updatedAt >= now.updatedAt) set({ ...state, journal: { ...state.journal, [change.day.day]: change.day } });
      break;
    }
    case 'card':
      set({ ...state, cards: [...state.cards.filter((c) => c.id !== change.card.id), change.card] });
      break;
    case 'card-removed':
      set({ ...state, cards: state.cards.filter((c) => c.id !== change.id) });
      break;
  }
}

// ---- Saving, in order -------------------------------------------------------------------------

/** Day changes shown here but not yet confirmed by the store (re-applied over anything that arrives meanwhile). */
let unconfirmed: DayChange[] = [];
let queue: Promise<void> = Promise.resolve();
/** Work that failed, tried again with the next change or a minute later. */
let failed: (() => Promise<void>)[] = [];
let retryTimer: ReturnType<typeof setTimeout> | null = null;

function reapply(day: TempleDay): TempleDay {
  let entries = day.entries;
  for (const change of unconfirmed) if (change.day === day.day) entries = mergeDay(entries, change);
  return entries === day.entries ? day : { day: day.day, entries };
}

function persist(work: () => Promise<void>) {
  const personId = state.personId;
  const run = async () => {
    if (state.personId !== personId) return;
    try {
      await work();
      if (state.problem && state.status === 'ready') set({ ...state, problem: null });
    } catch (error) {
      failed.push(work);
      if (state.personId === personId) set({ ...state, problem: error instanceof Error ? error.message : String(error) });
      retryTimer ??= setTimeout(() => {
        retryTimer = null;
        retryFailed();
      }, 60_000);
    }
  };
  queue = queue.then(() => {
    const earlier = failed;
    failed = [];
    return earlier.reduce((p, w) => p.then(() => persistNow(w)), Promise.resolve()).then(run);
  });
}

/** Runs one earlier failed piece of work (failing again puts it back). */
async function persistNow(work: () => Promise<void>) {
  try {
    await work();
  } catch {
    failed.push(work);
  }
}

function retryFailed() {
  if (failed.length) persist(async () => undefined);
}

if (typeof window !== 'undefined') window.addEventListener('online', retryFailed);

/** Adds, replaces or removes entries in days (shown at once, then saved). */
export function record(changes: DayChange | DayChange[]): void {
  const list = (Array.isArray(changes) ? changes : [changes]).filter((c) => Object.keys(c.add ?? {}).length || Object.keys(c.replace ?? {}).length || c.remove?.length);
  if (!list.length || state.status !== 'ready' || !backend) return;
  const days = { ...state.days };
  for (const change of list) {
    unconfirmed.push(change);
    days[change.day] = { day: change.day, entries: mergeDay(days[change.day]?.entries ?? {}, change) };
  }
  set({ ...state, days });
  const store = backend;
  const personId = state.personId!;
  for (const change of list) {
    persist(async () => {
      const saved = await store.record(personId, change);
      unconfirmed = unconfirmed.filter((c) => c !== change);
      if (state.personId === personId) set({ ...state, days: { ...state.days, [saved.day]: reapply(saved) } });
    });
  }
}

export function saveItem(item: TempleItem): void {
  if (state.status !== 'ready' || !backend) return;
  set({ ...state, items: [...state.items.filter((i) => i.id !== item.id), item] });
  const store = backend;
  const personId = state.personId!;
  persist(() => store.putItem(personId, item));
}

export function deleteItem(id: string): void {
  if (state.status !== 'ready' || !backend) return;
  set({ ...state, items: state.items.filter((i) => i.id !== id) });
  const store = backend;
  const personId = state.personId!;
  persist(() => store.removeItem(personId, id));
}

/** Saves a journal day (its text and reviews). */
export function saveJournalDay(journal: JournalDay): void {
  if (state.status !== 'ready' || !backend) return;
  set({ ...state, journal: { ...state.journal, [journal.day]: journal } });
  const store = backend;
  const personId = state.personId!;
  persist(() => store.saveJournal(personId, journal));
}

/** Reads an older journal day the Temple didn't load at first. */
export async function fetchJournalDay(day: string): Promise<void> {
  if (state.status !== 'ready' || !backend || state.journal[day]) return;
  const personId = state.personId!;
  const found = await backend.loadJournalDay(personId, day).catch(() => null);
  if (found && state.personId === personId && !state.journal[day]) set({ ...state, journal: { ...state.journal, [day]: found } });
}

export function saveCards(cards: TempleCard[]): void {
  if (state.status !== 'ready' || !backend || !cards.length) return;
  const ids = new Set(cards.map((c) => c.id));
  set({ ...state, cards: [...state.cards.filter((c) => !ids.has(c.id)), ...cards] });
  const store = backend;
  const personId = state.personId!;
  persist(() => store.putCards(personId, cards));
}

export function deleteCards(ids: string[]): void {
  if (state.status !== 'ready' || !backend || !ids.length) return;
  const gone = new Set(ids);
  set({ ...state, cards: state.cards.filter((c) => !gone.has(c.id)) });
  const store = backend;
  const personId = state.personId!;
  persist(() => store.removeCards(personId, ids));
}

/** Saves new totals unless another device changed them first (then reads theirs). Answers whether it saved. */
async function saveTotals(next: TempleTotals): Promise<boolean> {
  if (!backend || state.status !== 'ready') return false;
  const personId = state.personId!;
  const saved = await backend.saveTotals(personId, next, state.totals.version);
  if (state.personId !== personId) return false;
  if (saved) set({ ...state, totals: next });
  else await refreshTemple();
  return saved;
}

/** Marks earlier progress as carried in. */
export const markCarried = () => saveTotals({ ...state.totals, carried: true, version: state.totals.version + 1 });

/**
 * Days older than the record keeps leave it: their XP joins the totals (one-off quests keep
 * what those days counted for them), and the days are removed. One window does this (the leader).
 */
export async function foldOldDays(today = dayKey()): Promise<void> {
  if (!backend || state.status !== 'ready') return;
  const result = fold(state.totals, state.days, foldThrough(today));
  if (!result) return;
  const leaving = result.remove.map((d) => state.days[d]).filter(Boolean);
  const quests = state.items.filter((i): i is TempleQuest => i.kind === 'quest' && i.repeat === 'none' && !i.doneAt);
  try {
    if (!(await saveTotals(result.totals))) return;
  } catch {
    return; // tried again on the next load
  }
  // One-off quests still open keep what the folded days counted for them.
  for (const quest of quests) {
    const past = Object.fromEntries(leaving.map((d) => [d.day, d]));
    const extra = questProgress({ ...quest, carried: 0 }, past, foldThrough(today)).count;
    if (extra > 0 && periodStart(quest, today) <= foldThrough(today)) saveItem({ ...quest, carried: (quest.carried ?? 0) + extra });
  }
  const store = backend;
  const personId = state.personId!;
  const days = { ...state.days };
  for (const d of result.remove) delete days[d];
  set({ ...state, days });
  persist(() => store.removeDays(personId, result.remove));
}

/** A day as the store has it now (or an empty one). */
export const dayOf = (day: string): TempleDay => state.days[day] ?? cleanDay(day, {});
