import { useCallback, useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PersonId } from '../types';
import { resyncEvery } from './companion/native';

/**
 * The Workspace online: pages (ws_documents), notebooks (ws_notebooks) and
 * boards (ws_boards), one row per item holding its JSON, private until shared
 * (supabase/migrations/…_liferos_workspace.sql). Without an online account the
 * Workspace stays in this browser as before.
 */

export type WsTable = 'ws_documents' | 'ws_notebooks' | 'ws_boards';
export interface WsItem {
  id: string;
  ownerId?: PersonId;
}

const PAGE = 500;
/** How often a window that's on screen asks what changed, in case the live connection missed it. */
export const RESYNC_MS = 30_000;

/** How long a save the database refused waits before it goes again by itself. */
export const SAVE_RETRY_MS = 15_000;

/** What a failed request carries: the database's refusal, and the answer's HTTP status (0 when nothing came back). */
interface Refusal {
  message?: string;
  code?: string;
}

/**
 * The database itself isn't answering (down, restarting, overloaded: PostgREST's PGRST002 "Could not query the
 * database for the schema cache", or any 5xx from the gateway). Nothing about the data, so it's tried again.
 */
export function isUnavailable(error: Refusal, status?: number): boolean {
  return error.code === 'PGRST002' || /Could not query the database|upstream connect|connection refused|timed? ?out/i.test(error.message ?? '') || (status !== undefined && status >= 500);
}

/** Plain words for what the database refuses. */
function plain(error: Refusal, status?: number): Error {
  const message = error.message ?? '';
  // Before the setup check: PGRST002 also mentions the schema cache, but it means the database isn't answering.
  if (isUnavailable(error, status)) return new Error('The online database isn’t answering right now (Supabase may be restarting or overloaded). Nothing is lost: LiferOS keeps trying.');
  if (error.code === 'PGRST205' || error.code === 'PGRST202' || /Could not find the (table|function)|relation .* does not exist/i.test(message)) return new Error('The online database needs the latest LiferOS setup. The owner can run it from Settings → Online setup.');
  if (/ws_documents_size|ws_boards_size/i.test(message)) return new Error('This is too big to save online (over 4 MB). Make big pictures smaller, or remove some.');
  if (/row-level security|Only the owner|owner and admins/i.test(message)) return new Error('You can’t change this: it was shared with you to view only, or it isn’t yours.');
  if (/JWT expired|not authenticated/i.test(message)) return new Error('Your sign-in has expired. Sign in again.');
  if (status === 0 || /Failed to fetch|NetworkError/i.test(message)) return new Error('The online database can’t be reached (you may be offline). LiferOS keeps trying.');
  return new Error(message || 'The online database refused this without saying why.');
}

const WHAT: Record<WsTable, string> = { ws_documents: 'pages', ws_notebooks: 'notebooks', ws_boards: 'boards' };

/** What a list shows in its own place when it couldn't be opened: never an empty list as if there were nothing. */
export function openingProblem(table: WsTable, error: unknown): string {
  return `Your ${WHAT[table]} couldn’t be opened from your account. ${error instanceof Error ? error.message : String(error)}`;
}

/** How long a list that couldn't be opened waits before it asks again: 5 s, doubling, a minute at most. */
export const reopenDelay = (attempt: number) => Math.min(60_000, 5_000 * 2 ** Math.max(0, attempt - 1));

/**
 * A quick ask that would take every row out of a list that had several is far more likely a sign-in that lapsed
 * (row-level security then answers with no rows) than everything deleted elsewhere, which arrives live, row by row.
 */
export const looksLikeLostSignIn = (known: number, gone: number) => known > 1 && gone === known;

/** A row as the database keeps it: the item, and when it last changed there (its stamp). */
export interface WsRow<T> {
  id: string;
  updated_at: string;
  data: T;
}

export async function loadWsRows<T>(client: SupabaseClient, table: WsTable): Promise<WsRow<T>[]> {
  const rows: WsRow<T>[] = [];
  for (let from = 0; ; from += PAGE) {
    // Ordered, or a page boundary could skip or repeat a row.
    const { data, error, status } = await client.from(table).select('id, updated_at, data').order('id').range(from, from + PAGE - 1);
    if (error) throw plain(error, status);
    rows.push(...((data ?? []) as WsRow<T>[]));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

export async function loadWs<T>(client: SupabaseClient, table: WsTable): Promise<T[]> {
  return (await loadWsRows<T>(client, table)).map((r) => r.data);
}

/** Which rows exist and when each last changed, without their contents: small enough to ask every half minute. */
export async function loadWsStamps(client: SupabaseClient, table: WsTable): Promise<Map<string, string>> {
  const stamps = new Map<string, string>();
  for (let from = 0; ; from += PAGE) {
    const { data, error, status } = await client.from(table).select('id, updated_at').order('id').range(from, from + PAGE - 1);
    if (error) throw plain(error, status);
    for (const row of (data ?? []) as { id: string; updated_at: string }[]) stamps.set(row.id, row.updated_at);
    if (!data || data.length < PAGE) break;
  }
  return stamps;
}

/** Some rows whole, a few at a time (a page can be 4 MB). */
export async function loadWsRowsById<T>(client: SupabaseClient, table: WsTable, ids: string[]): Promise<WsRow<T>[]> {
  const rows: WsRow<T>[] = [];
  for (let i = 0; i < ids.length; i += 10) {
    const { data, error, status } = await client.from(table).select('id, updated_at, data').in('id', ids.slice(i, i + 10));
    if (error) throw plain(error, status);
    rows.push(...((data ?? []) as WsRow<T>[]));
  }
  return rows;
}

/**
 * Saves items: your own with insert-or-update, someone else's (shared with you
 * to edit) with an update, since insert-or-update also needs the insert rule.
 * Answers the stamp the database gave each one, so a window knows its own save
 * from someone else's change.
 */
export async function saveWs(client: SupabaseClient, table: WsTable, userId: PersonId, items: WsItem[]): Promise<Map<string, string>> {
  const stamps = new Map<string, string>();
  if (items.length === 0) return stamps;
  const own = items.filter((i) => !i.ownerId || i.ownerId === userId).map((i) => ({ ...i, ownerId: i.ownerId ?? userId }));
  const others = items.filter((i) => i.ownerId && i.ownerId !== userId);
  if (own.length) {
    const { data, error, status } = await client.from(table).upsert(own.map((i) => ({ id: i.id, data: i })), { onConflict: 'id' }).select('id, updated_at');
    if (error) throw plain(error, status);
    for (const row of (data ?? []) as { id: string; updated_at: string }[]) stamps.set(row.id, row.updated_at);
  }
  for (const item of others) {
    const { data, error, status } = await client.from(table).update({ data: item }).eq('id', item.id).select('id, updated_at');
    if (error) throw plain(error, status);
    // The database leaves a row it won't let you change as it is, without an error: say so, or the change would
    // look saved here and never reach anyone.
    if (!data || data.length === 0) throw new Error('You can’t change this: it was shared with you to view only, it isn’t yours, or it was taken away.');
    for (const row of data as { id: string; updated_at: string }[]) stamps.set(row.id, row.updated_at);
  }
  return stamps;
}

/**
 * Takes items out of your list: your own are deleted; something shared with
 * you is left instead (you come off its sharing, and its owner keeps it).
 */
export async function removeWs(client: SupabaseClient, table: WsTable, userId: PersonId, items: WsItem[]): Promise<void> {
  const own = items.filter((i) => !i.ownerId || i.ownerId === userId).map((i) => i.id);
  if (own.length) {
    const { error, status } = await client.from(table).delete().in('id', own);
    if (error) throw plain(error, status);
  }
  for (const item of items.filter((i) => i.ownerId && i.ownerId !== userId)) {
    const { error, status } = await client.rpc('ws_leave', { tbl: table, item_id: item.id });
    if (error) throw plain(error, status);
  }
}

export type WsChange<T> = { item: T; stamp?: string } | { deletedId: string };

/**
 * Live changes from the others (only rows this person may see arrive). `onSubscribed` is called each time the
 * connection is up, the first time and after every time it dropped and came back: what happened in between
 * isn't replayed, so the caller asks what it missed.
 */
export function watchWs<T>(client: SupabaseClient, table: WsTable, onChange: (change: WsChange<T>) => void, onSubscribed?: () => void): () => void {
  const channel = client.channel(`liferos-${table}`);
  channel.on('postgres_changes', { event: '*', schema: 'public', table }, (payload) => {
    if (payload.eventType === 'DELETE') {
      const id = (payload.old as { id?: string }).id;
      if (id) onChange({ deletedId: id });
    } else {
      const row = payload.new as { data?: T; updated_at?: string };
      if (row.data) onChange({ item: row.data, stamp: row.updated_at });
    }
  });
  channel.subscribe((status) => {
    if (status === 'SUBSCRIBED') onSubscribed?.();
  });
  return () => {
    void client.removeChannel(channel);
  };
}

export type SyncStatus = 'off' | 'loading' | 'ready' | 'error';

export interface OnlineListState {
  status: SyncStatus;
  /** Why the list couldn't be opened, in plain words, while it keeps trying ('error'); otherwise null. */
  problem: string | null;
  /** Asks again at once instead of waiting for the next try. */
  retry: () => void;
}

/**
 * Keeps one list held in React state (pages or notebooks) in step with its
 * table: loads it once signed in, saves what changed a moment after each edit,
 * and takes in the others' changes. A change still waiting to be saved here
 * wins over one arriving from elsewhere.
 *
 * The live connection doesn't replay what it missed (a sleeping laptop, a
 * dropped network, a tab the browser froze), so the list also asks what
 * changed when the window comes back on screen, when the connection comes
 * back, and every half minute while it's on screen: only the rows whose stamp
 * differs are read again.
 *
 * A list that couldn't be opened (the database down, offline) says why and
 * keeps asking, never showing an empty list as if there were nothing; what was
 * made here meanwhile is kept and saved once it opens. A refused save goes
 * again by itself.
 */
export function useOnlineList<T extends WsItem>(options: {
  client: SupabaseClient | null;
  userId: PersonId;
  table: WsTable;
  items: T[];
  setItems: (update: (current: T[]) => T[]) => void;
  /** Called with a plain message when a save is refused. */
  onError: (message: string) => void;
  /** Called with that message once a later save went through, so it can be taken down. */
  onErrorOver?: (message: string) => void;
}): OnlineListState {
  const { client, userId, table, items, setItems, onError, onErrorOver } = options;
  const [status, setStatus] = useState<SyncStatus>(client ? 'loading' : 'off');
  const [problem, setProblem] = useState<string | null>(null);
  // What the database has, by id: the very objects last saved or received.
  const saved = useRef<Map<string, T> | null>(null);
  // When each of those last changed in the database.
  const stamps = useRef<Map<string, string>>(new Map());
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const onErrorOverRef = useRef(onErrorOver);
  onErrorOverRef.current = onErrorOver;
  const itemsNow = useRef(items);
  itemsNow.current = items;
  const retryNow = useRef<() => void>(() => {});
  // Bumped to send refused saves again.
  const [saveTry, setSaveTry] = useState(0);
  const saveProblem = useRef<string | null>(null);

  // Load, then follow live changes.
  useEffect(() => {
    if (!client) {
      saved.current = null;
      setStatus('off');
      setProblem(null);
      return;
    }
    let alive = true;
    let resyncing = false;
    let opening = false;
    let attempt = 0;
    let reopenTimer: ReturnType<typeof setTimeout> | undefined;
    setStatus('loading');
    setProblem(null);
    saved.current = null;
    stamps.current = new Map();
    // What the list held before this account's rows were asked for (another account's, after a switch): replaced.
    // Anything added after this is new here and stays.
    const heldBefore = new Set(itemsNow.current.map((i) => i.id));

    // Something that changed elsewhere: shown here, unless it was edited here and isn't saved yet (that goes up shortly).
    const takeIn = (incoming: T, stamp?: string) => {
      const known = saved.current;
      if (!known) return;
      if (stamp) stamps.current.set(incoming.id, stamp);
      setItems((current) => {
        const here = current.find((i) => i.id === incoming.id);
        if (here && known.get(incoming.id) !== here) return current;
        known.set(incoming.id, incoming);
        if (here && JSON.stringify(here) === JSON.stringify(incoming)) {
          known.set(incoming.id, here);
          return current;
        }
        return here ? current.map((i) => (i.id === incoming.id ? incoming : i)) : [incoming, ...current];
      });
    };
    const takeOut = (id: string) => {
      saved.current?.delete(id);
      stamps.current.delete(id);
      setItems((current) => current.filter((i) => i.id !== id));
    };

    // Ask what changed while nobody was listening.
    const resync = async () => {
      const known = saved.current;
      if (!alive || !known || resyncing) return;
      resyncing = true;
      try {
        const remote = await loadWsStamps(client, table);
        if (!alive || saved.current !== known) return;
        const changed = [...remote].filter(([id, at]) => stamps.current.get(id) !== at).map(([id]) => id);
        if (changed.length) {
          for (const row of await loadWsRowsById<T>(client, table, changed)) {
            if (!alive || saved.current !== known) return;
            takeIn(row.data, row.updated_at);
          }
        }
        const gone = [...known.keys()].filter((id) => !remote.has(id));
        if (!looksLikeLostSignIn(known.size, gone.length)) gone.forEach(takeOut);
      } catch {
        // Offline or signed out for a moment: the next ask will do.
      } finally {
        resyncing = false;
      }
    };

    // Open the list; if that fails, say why where the list would be and ask again a little later.
    const open = () => {
      clearTimeout(reopenTimer);
      if (!alive || saved.current || opening) return;
      opening = true;
      loadWsRows<T>(client, table)
        .then((rows) => {
          if (!alive) return;
          saved.current = new Map(rows.map((r) => [r.id, r.data]));
          stamps.current = new Map(rows.map((r) => [r.id, r.updated_at]));
          const arrived = new Set(rows.map((r) => r.id));
          // Made here while the list was opening: kept, and saved (the database doesn't know it yet).
          setItems((current) => [...current.filter((i) => !arrived.has(i.id) && !heldBefore.has(i.id)), ...rows.map((r) => r.data)]);
          setProblem(null);
          setStatus('ready');
        })
        .catch((error: unknown) => {
          if (!alive) return;
          attempt += 1;
          setProblem(openingProblem(table, error));
          setStatus('error');
          reopenTimer = setTimeout(open, reopenDelay(attempt));
        })
        .finally(() => {
          opening = false;
        });
    };
    retryNow.current = open;
    open();

    const whenSeen = () => {
      if (document.visibilityState !== 'visible') return;
      if (saved.current) void resync();
      else open();
    };
    const stop = watchWs<T>(
      client,
      table,
      (change) => {
        if (!saved.current) return;
        if ('deletedId' in change) takeOut(change.deletedId);
        else takeIn(change.item, change.stamp);
      },
      () => void resync(),
    );
    document.addEventListener('visibilitychange', whenSeen);
    window.addEventListener('focus', whenSeen);
    window.addEventListener('online', whenSeen);
    const timer = setInterval(whenSeen, resyncEvery(RESYNC_MS));
    return () => {
      alive = false;
      retryNow.current = () => {};
      clearTimeout(reopenTimer);
      stop();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', whenSeen);
      window.removeEventListener('focus', whenSeen);
      window.removeEventListener('online', whenSeen);
    };
  }, [client, table]); // eslint-disable-line react-hooks/exhaustive-deps

  // Save what changed, a moment after the last edit.
  useEffect(() => {
    const known = saved.current;
    if (!client || status !== 'ready' || !known) return;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(() => {
      const changed = items.filter((i) => known.get(i.id) !== i);
      const present = new Set(items.map((i) => i.id));
      const removed = [...known.values()].filter((i) => !present.has(i.id));
      if (changed.length === 0 && removed.length === 0) return;
      const before = new Map([...changed, ...removed].map((i) => [i.id, known.get(i.id)]));
      changed.forEach((i) => known.set(i.id, i));
      removed.forEach((i) => {
        known.delete(i.id);
        stamps.current.delete(i.id);
      });
      // Only an owner deletes; something shared with you is left instead.
      void Promise.all([saveWs(client, table, userId, changed), removeWs(client, table, userId, removed)])
        .then(([got]) => {
          // What the database stamped these with, so asking what changed doesn't read our own saves again.
          if (saved.current === known) got.forEach((at, id) => stamps.current.set(id, at));
          // A refusal said earlier is over.
          if (saveProblem.current) {
            onErrorOverRef.current?.(saveProblem.current);
            saveProblem.current = null;
          }
        })
        .catch((error: unknown) => {
          // Not saved: these go again shortly (and with the next change), and the person is told why.
          if (saved.current === known) before.forEach((item, id) => (item ? known.set(id, item) : known.delete(id)));
          const message = error instanceof Error ? error.message : String(error);
          saveProblem.current = message;
          onErrorRef.current(message);
          retryTimer = setTimeout(() => setSaveTry((n) => n + 1), SAVE_RETRY_MS);
        });
    }, 700);
    return () => {
      clearTimeout(timer);
      clearTimeout(retryTimer);
    };
  }, [items, client, status, table, userId, saveTry]);

  const retry = useCallback(() => retryNow.current(), []);
  return { status, problem, retry };
}
