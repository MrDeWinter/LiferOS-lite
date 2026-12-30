import type { SupabaseClient } from '@supabase/supabase-js';
import { cleanTrack, type Track } from './track';

/**
 * Activities' tracks (track.ts): the route and second-by-second numbers of each run, walk, hike
 * or ride, kept apart from its workout because a workout list never needs them. In this browser's IndexedDB, and with
 * the online account one private row each (temple_tracks: routes online, readable
 * only by their person), read when an activity's page opens and kept here after. A save goes here first, so it lasts
 * when the online save can't be made, and goes online with the next connection. Not live: a track never changes
 * after it's saved, and its workout (which is live) says it has one.
 */

interface Row {
  key: string;
  personId: string;
  data: Track;
  /** Not online yet. */
  pending?: boolean;
}

const DB_NAME = 'liferos-tracks';
let opening: Promise<IDBDatabase | null> | null = null;
function database(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  opening ??= new Promise((resolve) => {
    // Version 2 adds the heatmap's lines (heatStore.ts): each route simplified, kept so the map needn't read every track.
    const req = indexedDB.open(DB_NAME, 2);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains('tracks')) req.result.createObjectStore('tracks', { keyPath: 'key' }).createIndex('personId', 'personId');
      if (!req.result.objectStoreNames.contains('lines')) req.result.createObjectStore('lines', { keyPath: 'key' }).createIndex('personId', 'personId');
    };
    req.onsuccess = () => {
      req.result.onversionchange = () => {
        req.result.close();
        opening = null;
      };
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

async function readLocal(personId: string, id: string): Promise<Row | null> {
  const db = await database();
  if (!db) return null;
  return ((await asPromise(db.transaction('tracks', 'readonly').objectStore('tracks').get(keyOf(personId, id)))) as Row | undefined) ?? null;
}

async function pendingLocal(personId: string): Promise<Row[]> {
  const db = await database();
  if (!db) return [];
  const rows = (await asPromise(db.transaction('tracks', 'readonly').objectStore('tracks').index('personId').getAll(personId))) as Row[];
  return rows.filter((r) => r.pending);
}

async function writeLocal(personId: string, track: Track | null, id: string, pending = false): Promise<void> {
  const db = await database();
  if (!db) return;
  const tx = db.transaction('tracks', 'readwrite');
  if (track) tx.objectStore('tracks').put({ key: keyOf(personId, id), personId, data: track, ...(pending ? { pending: true } : {}) } satisfies Row);
  else tx.objectStore('tracks').delete(keyOf(personId, id));
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// ---- Online ---------------------------------------------------------------------------------------------------------

const missingTable = (error: { code?: string; message: string }) => error.code === '42P01' || error.code === 'PGRST205' || /does not exist|Could not find the table/i.test(error.message);

let client: SupabaseClient | null = null;
let personOf: string | null = null;
/** Online, the activities setup hasn't been run yet (its table is missing): tracks stay in this browser. */
let onlineMissing = false;
/** Tracks read in this window (a page opened again doesn't read it again). */
const read = new Map<string, Track>();

export const tracksOnlineMissing = () => onlineMissing;

async function putOnline(c: SupabaseClient, track: Track): Promise<'saved' | 'missing' | 'failed'> {
  const { error } = await c.from('temple_tracks').upsert({ id: track.id, started_at: track.start, data: track }, { onConflict: 'id' });
  if (!error) return 'saved';
  if (missingTable(error)) {
    onlineMissing = true;
    return 'missing';
  }
  return 'failed';
}

/** Connects the person's tracks in this window (with their workouts: TempleEverywhere's useTempleConnection). */
export async function connectTracks(personId: string, online: SupabaseClient | null): Promise<void> {
  if (personOf === personId && client === online) return;
  personOf = personId;
  client = online;
  onlineMissing = false;
  read.clear();
  await sendPendingTracks();
}

/** What was saved here while it couldn't go online, sent now. */
export async function sendPendingTracks(): Promise<void> {
  const personId = personOf;
  if (!personId || !client) return;
  for (const row of await pendingLocal(personId)) {
    const track = cleanTrack(row.data);
    if (!track) continue;
    const result = await putOnline(client, track);
    if (result === 'saved') await writeLocal(personId, track, track.id);
    else return;
  }
}

/** Saves a track: here at once, then online. Answers whether it reached the online account. */
export async function saveTrack(value: Track): Promise<'saved' | 'here-only'> {
  const personId = personOf;
  const track = cleanTrack(value);
  if (!personId) throw new Error('Your activities aren’t open in this window yet.');
  if (!track) throw new Error('That route didn’t come through whole.');
  read.set(track.id, track);
  const result = client && !onlineMissing ? await putOnline(client, track) : 'missing';
  await writeLocal(personId, track, track.id, client !== null && result !== 'saved');
  return result === 'saved' ? 'saved' : 'here-only';
}

/** An activity's track: from this window, this browser, or the online account (kept here after). Null: it has none. */
export async function loadTrack(id: string): Promise<Track | null> {
  const personId = personOf;
  if (!personId) return null;
  const known = read.get(id);
  if (known) return known;
  const local = await readLocal(personId, id);
  const here = local ? cleanTrack(local.data) : null;
  if (here) {
    read.set(id, here);
    return here;
  }
  if (!client || onlineMissing) return null;
  const { data, error } = await client.from('temple_tracks').select('data').eq('id', id).maybeSingle();
  if (error) {
    if (missingTable(error)) {
      onlineMissing = true;
      return null;
    }
    throw new Error(`The route couldn’t be read: ${error.message}`);
  }
  const there = data ? cleanTrack((data as { data: unknown }).data) : null;
  if (there) {
    read.set(id, there);
    await writeLocal(personId, there, id);
  }
  return there;
}

/** The person whose tracks this window has open. */
export const tracksPerson = () => personOf;

/**
 * Many activities' tracks at once (the heatmap): from this window, this browser, then the online account a few rows a
 * request. Online ones aren't kept whole here (only what reads them keeps what it needs). Missing ones are left out.
 */
export async function loadTracks(ids: readonly string[], onEach: (id: string, track: Track) => void | Promise<void>): Promise<void> {
  const personId = personOf;
  if (!personId) return;
  const away: string[] = [];
  for (const id of ids) {
    const known = read.get(id) ?? (await readLocal(personId, id).then((row) => (row ? cleanTrack(row.data) : null)));
    if (known) await onEach(id, known);
    else away.push(id);
  }
  if (!client || onlineMissing || personOf !== personId) return;
  for (let i = 0; i < away.length; i += 8) {
    const { data, error } = await client.from('temple_tracks').select('id, data').in('id', away.slice(i, i + 8));
    if (error) {
      if (missingTable(error)) onlineMissing = true;
      return;
    }
    for (const row of (data ?? []) as { id: string; data: unknown }[]) {
      const track = cleanTrack(row.data);
      if (track) await onEach(row.id, track);
    }
    if (personOf !== personId) return;
  }
}

/** A heatmap line as kept here: the route simplified (heatLine in history.ts), its sport and day. */
export interface KeptLine {
  id: string;
  sport: string;
  day: string;
  line: string;
}

export async function readLines(personId: string): Promise<KeptLine[]> {
  const db = await database();
  if (!db) return [];
  const rows = (await asPromise(db.transaction('lines', 'readonly').objectStore('lines').index('personId').getAll(personId))) as (KeptLine & { key: string; personId: string })[];
  return rows.map(({ id, sport, day, line }) => ({ id, sport, day, line }));
}

export async function writeLine(personId: string, kept: KeptLine | null, id: string): Promise<void> {
  const db = await database();
  if (!db) return;
  const tx = db.transaction('lines', 'readwrite');
  if (kept) tx.objectStore('lines').put({ key: keyOf(personId, id), personId, ...kept });
  else tx.objectStore('lines').delete(keyOf(personId, id));
  await new Promise<void>((resolve) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
    tx.onabort = () => resolve();
  });
}

export async function deleteTrack(id: string): Promise<void> {
  const personId = personOf;
  if (!personId) return;
  read.delete(id);
  await writeLocal(personId, null, id);
  await writeLine(personId, null, id);
  if (client && !onlineMissing) {
    const { error } = await client.from('temple_tracks').delete().eq('id', id);
    if (error && !missingTable(error)) throw new Error(`The route was taken off this device, but not online yet: ${error.message}`);
  }
}
