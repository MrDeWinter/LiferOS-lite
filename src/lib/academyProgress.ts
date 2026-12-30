import type { SupabaseClient } from '@supabase/supabase-js';
import { stableJson } from './jsonText';

/**
 * The Academy's row of progress: the games keep their runs there (`games`). It also still holds the puzzles solved
 * before they were taken out (2026-12-10), merged as before so no copy drops them. Online it's your own row
 * (ws_progress), the same on every device; on this computer, each profile's
 * own in this browser.
 *
 * The row holds other parts of the Academy too (the games keep their runs
 * there, `games`): each save writes the whole row as this window has it, and
 * a change from another window or device is merged in as it arrives (solved
 * puzzles together; each other part by its own merge), so no part writes over
 * another.
 */

const keyFor = (personId: string) => `liferos.academy.progress.v2.${personId}`;
/** Before progress was per profile, this browser kept one for everyone. */
const SHARED_KEY = 'liferos.academy.progress.v1';
/** The first profile on this computer keeps this browser's earlier data (see people.ts). */
const FIRST_LOCAL_ID = 'author';
const CHANGED = 'liferos:academy-progress';

let localPerson = FIRST_LOCAL_ID;

/** On this computer: whose progress the Academy shows and saves (App sets it as it draws). */
export function setLocalAcademyPerson(personId: string): void {
  localPerson = personId;
}

/** Whose Academy this window shows (the online account's id, or this computer's profile). */
export const academyPerson = (): string => online?.userId ?? localPerson;

export interface AcademyProgress {
  solvedIds: string[];
}

const clean = (raw: unknown): AcademyProgress => {
  const ids = (raw as { solvedIds?: unknown } | null)?.solvedIds;
  return { solvedIds: Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : [] };
};

export function loadLocalAcademyProgress(personId: string = localPerson): AcademyProgress {
  try {
    const raw = localStorage.getItem(keyFor(personId)) ?? (personId === FIRST_LOCAL_ID ? localStorage.getItem(SHARED_KEY) : null);
    return raw ? clean(JSON.parse(raw)) : { solvedIds: [] };
  } catch {
    return { solvedIds: [] };
  }
}

type Row = Record<string, unknown>;

let online: { client: SupabaseClient; userId: string; data: Row; stop: (() => void) | null } | null = null;

/** Parts of the row other than the solved puzzles, each with how two copies of it come together. */
const mergers = new Map<string, (mine: unknown, theirs: unknown) => unknown>();

/** A part of the row (the games' `games`) says how a copy from elsewhere is merged with this window's. */
export function registerProgressPart(key: string, merge: (mine: unknown, theirs: unknown) => unknown): void {
  mergers.set(key, merge);
}

function merged(mine: Row, theirs: Row): Row {
  const out: Row = { ...theirs };
  // In one order, so every window and device comes to the same list.
  const solved = new Set([...clean(mine).solvedIds, ...clean(theirs).solvedIds]);
  out.solvedIds = [...solved].sort();
  for (const [key, merge] of mergers) {
    if (key in mine || key in theirs) out[key] = mine[key] === undefined ? theirs[key] : theirs[key] === undefined ? mine[key] : merge(mine[key], theirs[key]);
  }
  for (const key of Object.keys(mine)) if (!(key in out)) out[key] = mine[key];
  return out;
}

/** What the row holds as far as this window knows (its last save, or the last copy read), as stableJson: the same again isn't sent. */
let lastKnown = '';

export async function saveOnlineAcademyProgress(client: SupabaseClient, userId: string, data: Row): Promise<void> {
  const said = stableJson(data);
  if (said === lastKnown) return;
  lastKnown = said;
  const { error } = await client.from('ws_progress').upsert({ person_id: userId, data }, { onConflict: 'person_id' });
  if (error) {
    lastKnown = '';
    console.warn('[academy] progress not saved online:', error.message);
  }
}

/**
 * Saves made because a copy came from elsewhere go at most this often (the last one wins): each one comes back to
 * every window as another copy, so they must never follow each other at the speed of the connection.
 */
const ANSWER_EVERY_MS = 5_000;
let answerAt = 0;
let answerTimer: ReturnType<typeof setTimeout> | null = null;

function answerLater(): void {
  if (answerTimer) return;
  answerTimer = setTimeout(() => {
    answerTimer = null;
    answerAt = Date.now();
    if (online) void saveOnlineAcademyProgress(online.client, online.userId, online.data);
  }, Math.max(0, answerAt + ANSWER_EVERY_MS - Date.now()));
}

/**
 * Moving this browser's Academy into the account (workspaceMove.ts): the solved puzzles join the account's, and each
 * other part (`parts`, the games) is brought only where the account has none, so nothing online is written over.
 */
export async function moveProgressOnline(client: SupabaseClient, userId: string, progress: AcademyProgress, parts: Row = {}): Promise<void> {
  const { data } = await client.from('ws_progress').select('data').eq('person_id', userId).maybeSingle();
  const there = ((data as { data?: unknown } | null)?.data ?? {}) as Row;
  const next: Row = { ...parts, ...there, solvedIds: [...new Set([...clean(there).solvedIds, ...progress.solvedIds])] };
  await saveOnlineAcademyProgress(client, userId, next);
}

/**
 * A copy of the row from elsewhere: merged with this window's, and saved again only if this window had something the
 * copy hasn't. The copy is compared as this window would merge it with itself (each part cleaned its own way), and by
 * stableJson, since the database hands objects back with their keys in its own order.
 */
function takeIn(theirs: Row) {
  if (!online) return;
  const next = merged(online.data, theirs);
  const before = stableJson(online.data);
  online.data = next;
  // The row now holds their copy: a save of anything else is a change.
  lastKnown = stableJson(theirs);
  if (stableJson(next) !== stableJson(merged(theirs, theirs))) answerLater();
  if (stableJson(next) !== before) window.dispatchEvent(new Event(CHANGED));
}

async function readOnline() {
  if (!online) return;
  const { client, userId } = online;
  const { data } = await client.from('ws_progress').select('data').eq('person_id', userId).maybeSingle();
  if (online?.userId !== userId) return;
  const row = (data as { data?: unknown } | null)?.data;
  takeIn(row && typeof row === 'object' ? (row as Row) : {});
}

const onSeen = () => {
  if (document.visibilityState === 'visible') void readOnline();
};

/** Online: reads your progress from your account (App calls this after signing in), and follows it live. */
export async function connectAcademyOnline(client: SupabaseClient, userId: string): Promise<void> {
  online?.stop?.();
  online = { client, userId, data: {}, stop: null };
  lastKnown = '';
  const channel = client.channel(`liferos-ws_progress-${userId}`);
  channel.on('postgres_changes', { event: '*', schema: 'public', table: 'ws_progress', filter: `person_id=eq.${userId}` }, (payload) => {
    const row = (payload.new as { data?: unknown } | null)?.data;
    if (online?.userId === userId && row && typeof row === 'object') takeIn(row as Row);
  });
  // What happened while the connection was down isn't replayed: read it again.
  channel.subscribe((status) => {
    if (status === 'SUBSCRIBED') void readOnline();
  });
  document.addEventListener('visibilitychange', onSeen);
  online.stop = () => {
    void client.removeChannel(channel);
    document.removeEventListener('visibilitychange', onSeen);
  };
  await readOnline();
}

export function disconnectAcademyOnline(): void {
  if (!online) return;
  online.stop?.();
  online = null;
  window.dispatchEvent(new Event(CHANGED));
}

export const isAcademyOnline = () => online !== null;

export function loadAcademyProgress(): AcademyProgress {
  return online ? clean(online.data) : loadLocalAcademyProgress();
}

/** Online only: a part of the row (undefined when there's none, or LiferOS isn't online). */
export const progressPart = (key: string): unknown => online?.data[key];

/** Online only: saves a part of the row with the rest as this window has it. */
export function saveProgressPart(key: string, value: unknown): void {
  if (!online) return;
  online.data = { ...online.data, [key]: value };
  void saveOnlineAcademyProgress(online.client, online.userId, online.data);
  window.dispatchEvent(new Event(CHANGED));
}

export function saveAcademyProgress(progress: AcademyProgress): void {
  if (online) {
    online.data = { ...online.data, solvedIds: progress.solvedIds };
    void saveOnlineAcademyProgress(online.client, online.userId, online.data);
  } else {
    try {
      localStorage.setItem(keyFor(localPerson), JSON.stringify(progress));
    } catch {
      // localStorage unavailable (private mode, etc.) — progress just won't persist across reloads.
    }
  }
  // The Academy, if it's open, shows it at once (a puzzle solved through an AI app, too).
  window.dispatchEvent(new Event(CHANGED));
}

/**
 * Calls back when progress changes: arriving from the account (or going back to this browser's), saved here, or
 * saved by another window on this computer.
 */
export function onAcademyProgressChange(callback: () => void): () => void {
  const fromElsewhere = (e: StorageEvent) => {
    if (!online && e.key === keyFor(localPerson)) callback();
  };
  window.addEventListener(CHANGED, callback);
  window.addEventListener('storage', fromElsewhere);
  return () => {
    window.removeEventListener(CHANGED, callback);
    window.removeEventListener('storage', fromElsewhere);
  };
}
