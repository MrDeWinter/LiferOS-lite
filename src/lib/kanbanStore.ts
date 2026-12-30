import { useCallback, useEffect, useMemo, useState } from 'react';
import confetti from 'canvas-confetti';
import type { ActivityEvent, ArchivedCard, BoardMeta, ColumnConfig, ColumnId, KanbanBoardData, KanbanCard, Partner, PartnerRole, TagStyle } from '../types/kanban';
import { BOARD_COLUMNS, DEFAULT_TAGS, DEFAULT_TAG_CONFIGS } from '../data/kanbanConstants';
import { createDefaultBoards, createDemoBoardContent, migrateLegacyBoards } from '../data/defaultKanbanData';
import type { SupabaseClient } from '@supabase/supabase-js';
import { RESYNC_MS, SAVE_RETRY_MS, loadWsRows, loadWsRowsById, loadWsStamps, looksLikeLostSignIn, openingProblem, removeWs, reopenDelay, saveWs, watchWs } from './workspaceOnline';
import { resyncEvery } from './companion/native';

/**
 * Creative Flow Kanban store.
 *
 * Keeps every board on this device (localStorage) and applies the original
 * Intuitive Kanban's rules exactly — the ones its Express server and
 * useRealtimeBoard hook enforced:
 * - deleting a card moves it to a 7-day archive, which empties itself;
 * - restoring puts a card back at the bottom of its original column;
 * - moving resets "days in column"; clearing a due date clears its time and
 *   reminder too;
 * - every edit logs exactly what changed (activity log, 80 newest, with
 *   near-duplicates dropped).
 * All board access goes through this one module, so moving the Workspace to
 * a shared backend later only means changing load/persist here.
 */
const STORAGE_KEY = 'liferos_kanban_boards_v2';
const LEGACY_STORAGE_KEY = 'liferos_kanban_boards';
const ACTIVE_BOARD_KEY = 'liferos_kanban_active_board_id';
const CHANGE_EVENT = 'liferos:kanban:changed';
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_ACTIVITIES = 80;

const uid = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const nowIso = () => new Date().toISOString();

// ---- Helpers from the original (useRealtimeBoard.ts / server.ts) -----------

/** Cards are unique by id; the most recently moved copy wins. */
export function deduplicateCards(cards: KanbanCard[]): KanbanCard[] {
  const map = new Map<string, KanbanCard>();
  for (const c of cards) {
    if (!c || !c.id) continue;
    const existing = map.get(c.id);
    if (!existing) {
      map.set(c.id, c);
    } else {
      const existingTime = new Date(existing.movedToColumnAt || existing.createdAt || 0).getTime();
      const newTime = new Date(c.movedToColumnAt || c.createdAt || 0).getTime();
      if (newTime >= existingTime) map.set(c.id, c);
    }
  }
  return Array.from(map.values());
}

/** Newest first, unique by id, and the same change twice within 5 seconds counts once. */
export function deduplicateActivities(activities: ActivityEvent[]): ActivityEvent[] {
  if (!Array.isArray(activities)) return [];
  const seenIds = new Set<string>();
  const seenFingerprints = new Map<string, number>();
  const result: ActivityEvent[] = [];
  const sorted = [...activities].sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());
  for (const act of sorted) {
    if (!act) continue;
    const actId = act.id || `act-${act.timestamp}-${act.cardId}-${act.action}`;
    if (seenIds.has(actId)) continue;
    const actTime = new Date(act.timestamp || 0).getTime();
    const fpKey = `${act.cardId || ''}|${act.partnerId || ''}|${act.action || ''}|${act.details || ''}|${act.fromColumn || ''}|${act.toColumn || ''}`;
    const existingTime = seenFingerprints.get(fpKey);
    if (existingTime !== undefined && Math.abs(existingTime - actTime) < 5000) continue;
    seenIds.add(actId);
    seenFingerprints.set(fpKey, actTime);
    result.push(act);
  }
  return result;
}

function assigneeIdsOf(card: Partial<KanbanCard>): string[] {
  if (Array.isArray(card.assigneeIds)) return card.assigneeIds;
  return card.assigneeId ? [card.assigneeId] : [];
}

/** "Sam", "Sam & Alex", "Unassigned" — for activity text. */
export function describeAssignees(ids: string[], partners: Partner[]): string {
  if (ids.length === 0) return 'Unassigned';
  const names = ids.map((id) => partners.find((p) => p.id === id)?.name || 'someone');
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`;
}

function isDueDateCleared(updates: Partial<KanbanCard> & { clearDueDate?: boolean }): boolean {
  return (
    updates.clearDueDate === true ||
    ('dueDate' in updates && (!updates.dueDate || updates.dueDate === 'null' || updates.dueDate === 'undefined' || (typeof updates.dueDate === 'string' && !updates.dueDate.trim())))
  );
}

/** Human-readable activity events for everything an edit changed (from the original). */
export function createActivitiesFromCardDelta(
  existingCard: KanbanCard,
  updatedCard: KanbanCard,
  updates: Partial<KanbanCard> & { clearDueDate?: boolean },
  currentPartner: Partner,
  partners: Partner[],
): ActivityEvent[] {
  const events: ActivityEvent[] = [];
  const base = { partnerId: currentPartner.id, partnerName: currentPartner.name, cardId: existingCard.id, cardTitle: updatedCard.title || existingCard.title, timestamp: nowIso() };
  const push = (action: string, details: string) => events.push({ ...base, id: uid('act'), action, details });

  // 1. Deadlines & timings
  if (isDueDateCleared(updates) && existingCard.dueDate) {
    push('deadline', `Removed deadline (was ${existingCard.dueDate}${existingCard.dueTime ? ' at ' + existingCard.dueTime : ''})`);
  } else if (updatedCard.dueDate && (!existingCard.dueDate || existingCard.dueDate !== updatedCard.dueDate || existingCard.dueTime !== updatedCard.dueTime)) {
    push('deadline', `${existingCard.dueDate ? 'Updated' : 'Set'} deadline to ${updatedCard.dueDate}${updatedCard.dueTime ? ' at ' + updatedCard.dueTime : ''}`);
  }

  // 2. Subtasks
  if (updates.subtasks) {
    const prev = existingCard.subtasks || [];
    const next = updatedCard.subtasks || [];
    for (const s of next.filter((s) => !prev.some((p) => p.id === s.id))) push('subtask', `Added subtask "${s.text}"`);
    for (const s of prev.filter((p) => !next.some((s) => s.id === p.id))) push('subtask', `Removed subtask "${s.text}"`);
    for (const s of next) {
      const p = prev.find((x) => x.id === s.id);
      if (!p) continue;
      if (!p.completed && s.completed) push('subtask', `Completed subtask "${s.text}"`);
      else if (p.completed && !s.completed) push('subtask', `Reopened subtask "${s.text}"`);
      else if (p.text !== s.text) push('subtask', `Renamed subtask to "${s.text}"`);
    }
  }

  // 3. Comments
  if (updates.comments) {
    const prev = existingCard.comments || [];
    const next = updatedCard.comments || [];
    const preview = (t: string) => (t.length > 50 ? t.slice(0, 50) + '...' : t);
    for (const c of next.filter((c) => !prev.some((p) => p.id === c.id))) push('comment', `Added comment: "${preview(c.text)}"`);
    for (const _c of prev.filter((p) => !next.some((c) => c.id === p.id))) push('comment', 'Deleted a comment');
    for (const c of next) {
      const p = prev.find((x) => x.id === c.id);
      if (!p) continue;
      if (p.text !== c.text) push('comment', `Edited comment: "${preview(c.text)}"`);
      else if (JSON.stringify(p.reactions || []) !== JSON.stringify(c.reactions || [])) push('comment', 'Reacted to comment');
    }
  }

  // 4. Reference links
  if (updates.referenceLinks) {
    const prev = existingCard.referenceLinks || [];
    const next = updatedCard.referenceLinks || [];
    for (const l of next.filter((l) => !prev.some((p) => p.id === l.id || p.url === l.url))) push('link', `Added reference link "${l.title || l.url}"`);
    for (const l of prev.filter((p) => !next.some((l) => l.id === p.id || l.url === p.url))) push('link', `Removed reference link "${l.title || l.url}"`);
  }

  // 5. Cover image
  if (updates.coverImage !== undefined && updates.coverImage !== existingCard.coverImage) {
    if (updates.coverImage && !existingCard.coverImage) push('attachment', 'Added cover image / visual attachment');
    else if (!updates.coverImage && existingCard.coverImage) push('attachment', 'Removed cover image / visual attachment');
    else push('attachment', 'Updated cover image / visual attachment');
  }

  // 6. Definition of Ready
  if (updates.definitionOfReady) {
    const prev = existingCard.definitionOfReady || [];
    for (const item of updatedCard.definitionOfReady || []) {
      const p = prev.find((x) => x.id === item.id);
      if (p && p.completed !== item.completed) push('vetting', `${item.completed ? 'Completed' : 'Reopened'} vetting check: "${item.text}"`);
    }
  }

  // 7. Title
  if (updates.title && updates.title.trim() !== existingCard.title.trim()) {
    push('update', `Renamed project card from "${existingCard.title}" to "${updates.title.trim()}"`);
  }

  // 8. Assignees
  const prevIds = assigneeIdsOf(existingCard);
  const nextIds = assigneeIdsOf(updatedCard);
  if (('assigneeIds' in updates || 'assigneeId' in updates) && [...prevIds].sort().join(',') !== [...nextIds].sort().join(',')) {
    push('assignee', nextIds.length === 0 ? 'Unassigned everyone from card' : `Assigned card to ${describeAssignees(nextIds, partners)}`);
  }

  // 9. Energy
  if (updates.energy && updates.energy !== existingCard.energy) push('update', `Adjusted energy requirement to "${updates.energy}"`);

  // 10. Tags
  if (updates.categoryTags && JSON.stringify(updates.categoryTags) !== JSON.stringify(existingCard.categoryTags || [])) {
    push('update', `Updated category tags: ${updates.categoryTags.map((t) => '#' + t).join(', ')}`);
  }

  // 11. Notes
  if (updates.notes !== undefined && updates.notes !== existingCard.notes && !events.some((e) => e.action === 'update')) {
    push('update', 'Updated project brief and notes');
  }

  return events;
}

// ---- Persistence -----------------------------------------------------------

function purgeExpiredArchive(board: KanbanBoardData): KanbanBoardData {
  const now = Date.now();
  const kept = (board.archivedCards || []).filter((c) => {
    const t = new Date(c.archivedAt).getTime();
    return !Number.isNaN(t) && now - t < SEVEN_DAYS_MS;
  });
  return kept.length === (board.archivedCards || []).length ? board : { ...board, archivedCards: kept };
}

function normalizeBoard(b: KanbanBoardData): KanbanBoardData {
  return purgeExpiredArchive(
    {
      ...b,
      subtitle: b.subtitle ?? '',
      columns: b.columns?.length ? b.columns : structuredClone(BOARD_COLUMNS),
      cards: deduplicateCards(b.cards || []),
      archivedCards: b.archivedCards || [],
      activities: b.activities || [],
      collaborators: b.collaborators || [],
      availableTags: b.availableTags?.length ? b.availableTags : [...DEFAULT_TAGS],
      tagStyles: { ...DEFAULT_TAG_CONFIGS, ...(b.tagStyles || {}) },
    },
  );
}

let cache: KanbanBoardData[] | null = null;

function readStorage(): KanbanBoardData[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length) return parsed.map(normalizeBoard);
    }
    // Boards saved by the first LiferOS version of the board convert once.
    const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacy) {
      const migrated = migrateLegacyBoards(JSON.parse(legacy)).map(normalizeBoard);
      if (migrated.length) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
        return migrated;
      }
    }
  } catch (err) {
    console.warn('[kanban] could not read saved boards, starting from the demo:', err);
  }
  // Nothing saved yet: each person gets their starting boards when they first open the Kanban (useKanbanBoards).
  return [];
}

export function getBoards(): KanbanBoardData[] {
  if (online) return online.ready ? (cache ?? []) : [];
  if (!cache) cache = readStorage();
  return cache;
}

// ---- Online (the signed-in account's boards, and boards shared with them) ----------------

let online: {
  client: SupabaseClient;
  userId: string;
  ready: boolean;
  /** What the database has, by id: the very objects last saved or received. */
  saved: Map<string, KanbanBoardData>;
  /** When each of those last changed in the database. */
  stamps: Map<string, string>;
  stop: () => void;
  timer?: ReturnType<typeof setTimeout>;
  /** Why the boards couldn't be opened, while it keeps trying; otherwise null. */
  problem: string | null;
  /** Asks for the boards again at once (while they couldn't be opened). */
  open: () => void;
  /** A refused save said in the banner, taken down once a later save goes through. */
  saveProblem?: string;
  retryTimer?: ReturnType<typeof setTimeout>;
} | null = null;

const changed = () => window.dispatchEvent(new CustomEvent(CHANGE_EVENT));

/** False until the account's boards have arrived (so nobody gets a second set of starter boards). */
export const boardsReady = () => !online || online.ready;

/** Why the account's boards couldn't be opened (LiferOS keeps trying), or null. */
export const boardsProblem = (): string | null => (online && !online.ready ? online.problem : null);

/** Asks the account for its boards again at once. */
export const retryBoards = () => online?.open();

/** Boards come from (and go to) the signed-in account until disconnected. */
export function connectBoardsOnline(client: SupabaseClient, userId: string): void {
  if (online && online.client === client && online.userId === userId) return;
  disconnectBoardsOnline();
  // Something that changed elsewhere: shown here, unless it was changed here and isn't saved yet.
  const takeIn = (item: KanbanBoardData, stamp?: string) => {
    if (!online || !online.ready || !cache) return;
    const known = online.saved;
    const incoming = normalizeBoard(item);
    if (stamp) online.stamps.set(incoming.id, stamp);
    const here = cache.find((b) => b.id === incoming.id);
    if (here && known.get(here.id) !== here) return; // changed here and not saved yet: this version goes up shortly
    known.set(incoming.id, incoming);
    cache = here ? cache.map((b) => (b.id === incoming.id ? incoming : b)) : [incoming, ...cache];
    changed();
  };
  const takeOut = (id: string) => {
    if (!online || !online.ready || !cache) return;
    online.saved.delete(id);
    online.stamps.delete(id);
    cache = cache.filter((b) => b.id !== id);
    changed();
  };
  // The live connection doesn't replay what it missed (a sleeping laptop, a dropped network): ask what changed when
  // it comes back, when the window is seen again, and every half minute while it's on screen.
  let resyncing = false;
  const resync = async () => {
    const session = online;
    if (!session || !session.ready || resyncing) return;
    resyncing = true;
    try {
      const remote = await loadWsStamps(client, 'ws_boards');
      if (online !== session) return;
      const stale = [...remote].filter(([id, at]) => session.stamps.get(id) !== at).map(([id]) => id);
      if (stale.length) {
        for (const row of await loadWsRowsById<KanbanBoardData>(client, 'ws_boards', stale)) {
          if (online !== session) return;
          takeIn(row.data, row.updated_at);
        }
      }
      const gone = [...session.saved.keys()].filter((id) => !remote.has(id));
      if (!looksLikeLostSignIn(session.saved.size, gone.length)) gone.forEach(takeOut);
    } catch {
      // Offline for a moment: the next ask will do.
    } finally {
      resyncing = false;
    }
  };
  const whenSeen = () => {
    if (document.visibilityState !== 'visible') return;
    if (online?.ready) void resync();
    else online?.open();
  };
  const stopWatching = watchWs<KanbanBoardData>(
    client,
    'ws_boards',
    (change) => ('deletedId' in change ? takeOut(change.deletedId) : takeIn(change.item, change.stamp)),
    () => void resync(),
  );
  document.addEventListener('visibilitychange', whenSeen);
  window.addEventListener('focus', whenSeen);
  window.addEventListener('online', whenSeen);
  const ticker = setInterval(whenSeen, resyncEvery(RESYNC_MS));
  // Open the boards; if that fails, the board screen says why (never an endless "Loading") and asks again later.
  let opening = false;
  let attempt = 0;
  let reopenTimer: ReturnType<typeof setTimeout> | undefined;
  const open = () => {
    clearTimeout(reopenTimer);
    if (online !== session || session.ready || opening) return;
    opening = true;
    loadWsRows<KanbanBoardData>(client, 'ws_boards')
      .then((rows) => {
        if (online !== session) return;
        const arrived = rows.map((r) => normalizeBoard(r.data));
        const ids = new Set(arrived.map((b) => b.id));
        // Made here while the boards were opening: kept, and saved below.
        const madeHere = (cache ?? []).filter((b) => !ids.has(b.id));
        cache = [...madeHere, ...arrived];
        arrived.forEach((b) => session.saved.set(b.id, b));
        rows.forEach((r) => session.stamps.set(r.id, r.updated_at));
        session.ready = true;
        session.problem = null;
        changed();
        if (madeHere.length) syncOnline();
      })
      .catch((error: unknown) => {
        if (online !== session) return;
        attempt += 1;
        session.problem = openingProblem('ws_boards', error);
        changed();
        reopenTimer = setTimeout(open, reopenDelay(attempt));
      })
      .finally(() => {
        opening = false;
      });
  };
  const stop = () => {
    stopWatching();
    clearInterval(ticker);
    clearTimeout(reopenTimer);
    document.removeEventListener('visibilitychange', whenSeen);
    window.removeEventListener('focus', whenSeen);
    window.removeEventListener('online', whenSeen);
  };
  const session: NonNullable<typeof online> = { client, userId, ready: false, saved: new Map<string, KanbanBoardData>(), stamps: new Map<string, string>(), stop, problem: null, open };
  online = session;
  cache = [];
  changed();
  open();
}

const BOARDS_PROBLEM = 'liferos:boards-problem';
const BOARDS_PROBLEM_OVER = 'liferos:boards-problem-over';

/** Tells the person (through the app's banner) when a board couldn't be saved online; answers what it said. */
function reportBoardsProblem(what: string, error: unknown): string {
  const reason = error instanceof Error ? error.message : String(error);
  const message = `${what}: ${reason}`;
  window.dispatchEvent(new CustomEvent(BOARDS_PROBLEM, { detail: message }));
  return message;
}

/**
 * Calls back with a plain message whenever a board couldn't be saved online, and (`onOver`) with that message once
 * a later save went through. Boards that couldn't be opened say so on the board screen itself (`boardsProblem`).
 */
export function onBoardsProblem(listener: (message: string) => void, onOver?: (message: string) => void): () => void {
  const handler = (e: Event) => listener((e as CustomEvent<string>).detail);
  const over = (e: Event) => onOver?.((e as CustomEvent<string>).detail);
  window.addEventListener(BOARDS_PROBLEM, handler);
  window.addEventListener(BOARDS_PROBLEM_OVER, over);
  return () => {
    window.removeEventListener(BOARDS_PROBLEM, handler);
    window.removeEventListener(BOARDS_PROBLEM_OVER, over);
  };
}

export function disconnectBoardsOnline(): void {
  if (!online) return;
  clearTimeout(online.timer);
  clearTimeout(online.retryTimer);
  online.stop();
  online = null;
  cache = null;
  changed();
}

/** Saves what changed online, a moment after the last edit. */
function syncOnline() {
  const session = online;
  if (!session || !session.ready) return;
  clearTimeout(session.timer);
  session.timer = setTimeout(() => {
    const boards = cache ?? [];
    const edited = boards.filter((b) => session.saved.get(b.id) !== b);
    const present = new Set(boards.map((b) => b.id));
    const removed = [...session.saved.values()].filter((b) => !present.has(b.id));
    const before = new Map([...edited, ...removed].map((b) => [b.id, session.saved.get(b.id)]));
    edited.forEach((b) => session.saved.set(b.id, b));
    removed.forEach((b) => {
      session.saved.delete(b.id);
      session.stamps.delete(b.id);
    });
    // A board shared with you is left rather than deleted (removeWs).
    void Promise.all([saveWs(session.client, 'ws_boards', session.userId, edited), removeWs(session.client, 'ws_boards', session.userId, removed)])
      .then(([got]) => {
        // What the database stamped them with, so asking what changed doesn't read our own saves again.
        if (online === session) got.forEach((at, id) => session.stamps.set(id, at));
        // A refusal said earlier is over.
        if (session.saveProblem) {
          window.dispatchEvent(new CustomEvent(BOARDS_PROBLEM_OVER, { detail: session.saveProblem }));
          session.saveProblem = undefined;
        }
      })
      .catch((error: unknown) => {
        // Not saved: these go again shortly (and with the next change), and the person is told why.
        if (online !== session) return;
        before.forEach((b, id) => (b ? session.saved.set(id, b) : session.saved.delete(id)));
        session.saveProblem = reportBoardsProblem('A board wasn’t saved online', error);
        clearTimeout(session.retryTimer);
        session.retryTimer = setTimeout(() => {
          if (online === session) syncOnline();
        }, SAVE_RETRY_MS);
      });
  }, 700);
}

/** The boards a profile on this computer owns (for moving them online). */
export function localBoardsFor(personId: string): KanbanBoardData[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(raw) ? (raw as KanbanBoardData[]).map(normalizeBoard).filter((b) => b.ownerId === personId) : [];
  } catch {
    return [];
  }
}

function persist(boards: KanbanBoardData[]) {
  cache = boards;
  if (online) {
    syncOnline();
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
    return;
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(boards));
  } catch (err) {
    console.warn('[kanban] could not save boards (storage full or blocked):', err);
  }
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
}

/** Edit one board: `edit` receives a copy and returns the new version. */
function mutateBoard(boardId: string, edit: (board: KanbanBoardData) => KanbanBoardData) {
  const boards = getBoards();
  const index = boards.findIndex((b) => b.id === boardId);
  if (index === -1) return;
  const next = edit(structuredClone(boards[index]));
  next.updatedAt = nowIso();
  next.activities = deduplicateActivities(next.activities).slice(0, MAX_ACTIVITIES);
  const copy = [...boards];
  copy[index] = next;
  persist(copy);
}

function useStoreVersion() {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const bump = () => setVersion((v) => v + 1);
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) {
        cache = null; // another window changed the boards
        bump();
      }
    };
    window.addEventListener(CHANGE_EVENT, bump);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(CHANGE_EVENT, bump);
      window.removeEventListener('storage', onStorage);
    };
  }, []);
  return version;
}

// ---- Boards (LiferOS) ------------------------------------------------------

export function canSeeBoard(board: KanbanBoardData, userId: string): boolean {
  return board.ownerId === userId || (board.isShared && board.collaborators.some((c) => c.id === userId));
}

export function getActiveBoardId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_BOARD_KEY);
  } catch {
    return null;
  }
}

function setActiveBoardId(id: string) {
  try {
    localStorage.setItem(ACTIVE_BOARD_KEY, id);
  } catch {
    /* ignore */
  }
}

/** The boards `me` can see (owned, or shared with them), and board-level actions. */
export function useKanbanBoards(me: Partner) {
  const version = useStoreVersion();
  const boards = useMemo(() => getBoards().filter((b) => canSeeBoard(b, me.id)), [version, me.id]);

  // Someone opening the Kanban for the first time starts with the demo and a board of their own.
  const hasBoards = boards.length > 0;
  const ready = boardsReady();
  useEffect(() => {
    if (hasBoards || !ready) return;
    const existing = new Set(getBoards().map((b) => b.id));
    const starters = createDefaultBoards(me)
      .filter((b) => !existing.has(b.id))
      .map(normalizeBoard);
    if (starters.length) persist([...starters, ...getBoards()]);
  }, [hasBoards, ready, me]);
  const [activeId, setActiveId] = useState<string | null>(() => getActiveBoardId());
  const activeBoardId = boards.some((b) => b.id === activeId) ? activeId! : (boards[0]?.id ?? null);

  const selectBoard = useCallback((id: string) => {
    setActiveBoardId(id);
    setActiveId(id);
  }, []);

  const createBoard = useCallback(
    (title: string, subtitle = '', isShared = false) => {
      const board: KanbanBoardData = normalizeBoard({
        id: uid('board'),
        title: title.trim() || 'Untitled board',
        subtitle: subtitle.trim(),
        badgeText: isShared ? 'Shared' : 'Personal',
        ownerId: me.id,
        isShared,
        collaborators: [{ ...me, role: 'admin' }],
        columns: structuredClone(BOARD_COLUMNS),
        cards: [],
        archivedCards: [],
        activities: [
          { id: uid('act'), cardId: '', cardTitle: '', partnerId: me.id, partnerName: me.name, action: 'create', timestamp: nowIso(), details: `Created board "${title.trim() || 'Untitled board'}"` },
        ],
        availableTags: [...DEFAULT_TAGS],
        tagStyles: { ...DEFAULT_TAG_CONFIGS },
        createdAt: nowIso(),
        updatedAt: nowIso(),
      });
      persist([board, ...getBoards()]);
      selectBoard(board.id);
      return board;
    },
    [me, selectBoard],
  );

  const duplicateBoard = useCallback(
    (boardId: string) => {
      const source = getBoards().find((b) => b.id === boardId);
      if (!source) return null;
      const idMap = new Map(source.cards.map((c) => [c.id, uid('card')]));
      const copy: KanbanBoardData = {
        ...structuredClone(source),
        id: uid('board'),
        title: `${source.title} (Copy)`,
        ownerId: me.id,
        isShared: false,
        collaborators: [{ ...me, role: 'admin' }],
        cards: source.cards.map((c) => ({ ...structuredClone(c), id: idMap.get(c.id)! })),
        archivedCards: [],
        activities: [{ id: uid('act'), cardId: '', cardTitle: '', partnerId: me.id, partnerName: me.name, action: 'create', timestamp: nowIso(), details: `Duplicated board from "${source.title}"` }],
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      persist([copy, ...getBoards()]);
      selectBoard(copy.id);
      return copy;
    },
    [me, selectBoard],
  );

  const deleteBoard = useCallback(
    (boardId: string) => {
      let remaining = getBoards().filter((b) => b.id !== boardId);
      if (!remaining.some((b) => canSeeBoard(b, me.id))) {
        // Never leave someone without a board: start them a fresh one.
        const fresh = normalizeBoard({ ...createDefaultBoards(me)[1], id: uid('board') });
        remaining = [fresh, ...remaining];
      }
      persist(remaining);
      const next = remaining.find((b) => canSeeBoard(b, me.id));
      if (next) selectBoard(next.id);
    },
    [me, selectBoard],
  );

  return { boards, activeBoardId, selectBoard, createBoard, duplicateBoard, deleteBoard };
}

// ---- Boards worked on from elsewhere (AI apps working for someone, through the connector) ------

/** Who did something on a board, as its activity shows them. */
export type BoardActor = Pick<Partner, 'id' | 'name'>;

/** The boards someone can see, as they are now. */
export function boardsFor(personId: string): KanbanBoardData[] {
  return getBoards().filter((b) => canSeeBoard(b, personId));
}

/**
 * Changes one board with the board's own rules: `edit` gets a copy and `log` for what it did, which the board's
 * activity shows as done by `actor`. Answers the board as saved, or null when it isn't there.
 */
export function changeBoard(
  boardId: string,
  actor: BoardActor,
  edit: (board: KanbanBoardData, log: (entry: Omit<ActivityEvent, 'id' | 'timestamp' | 'partnerId' | 'partnerName'>) => void) => KanbanBoardData,
): KanbanBoardData | null {
  let saved: KanbanBoardData | null = null;
  mutateBoard(boardId, (board) => {
    const events: ActivityEvent[] = [];
    const next = edit(board, (entry) => events.push({ id: uid('act'), timestamp: nowIso(), partnerId: actor.id, partnerName: actor.name, ...entry }));
    next.activities = [...events, ...(next.activities ?? [])];
    saved = next;
    return next;
  });
  return saved as KanbanBoardData | null;
}

/** A new board of `owner`'s, as New board makes it, without opening it on their screen (`id`: one chosen elsewhere, e.g. by the phone). */
export function addBoard(owner: Partner, actor: BoardActor, input: { title: string; subtitle?: string; columns?: ColumnConfig[]; id?: string }): KanbanBoardData {
  const title = input.title.trim() || 'Untitled board';
  const board = normalizeBoard({
    id: input.id ?? uid('board'),
    title,
    subtitle: input.subtitle?.trim() ?? '',
    badgeText: 'Personal',
    ownerId: owner.id,
    isShared: false,
    collaborators: [{ ...owner, role: 'admin' }],
    columns: input.columns?.length ? input.columns : structuredClone(BOARD_COLUMNS),
    cards: [],
    archivedCards: [],
    activities: [{ id: uid('act'), cardId: '', cardTitle: '', partnerId: actor.id, partnerName: actor.name, action: 'create', timestamp: nowIso(), details: `Created board "${title}"` }],
    availableTags: [...DEFAULT_TAGS],
    tagStyles: { ...DEFAULT_TAG_CONFIGS },
    createdAt: nowIso(),
    updatedAt: nowIso(),
  });
  persist([board, ...getBoards()]);
  return board;
}

/** Takes a board out of `me`'s boards as Delete board does (online, one shared with them is left), never leaving them without one. */
export function removeBoard(me: Partner, boardId: string): void {
  let remaining = getBoards().filter((b) => b.id !== boardId);
  if (!remaining.some((b) => canSeeBoard(b, me.id))) remaining = [normalizeBoard({ ...createDefaultBoards(me)[1], id: uid('board') }), ...remaining];
  persist(remaining);
}

/** A card id that's new on its board. */
export const newCardId = () => uid('card');

// Another window on this computer changed the boards: read them again when next asked, also in a window where no
// board is on screen (whatever changes a board there would otherwise save over the other window's change).
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY && !online) cache = null;
  });
}

// ---- One board (the original useRealtimeBoard API) -------------------------

export interface NewColumnInput {
  title: string;
  emoji?: string;
  description?: string;
  wipLimit?: number;
  requiresReadyCheck?: boolean;
}

/**
 * Everything the original board component used from useRealtimeBoard, for
 * one LiferOS board, acting as `me` (the LiferOS user signed in).
 */
export function useKanbanBoard(boardId: string | null, me: Partner, people: Partner[]) {
  const version = useStoreVersion();
  const board = useMemo(() => (boardId ? (getBoards().find((b) => b.id === boardId) ?? null) : null), [version, boardId]);

  // The board's people, with names and badges kept in step with LiferOS's users.
  const partners: Partner[] = useMemo(() => {
    if (!board) return [me];
    return board.collaborators.map((c) => {
      const live = people.find((p) => p.id === c.id);
      return live ? { ...live, role: c.role } : c;
    });
  }, [board, people, me]);

  const currentPartner: Partner = useMemo(() => {
    const onBoard = partners.find((p) => p.id === me.id);
    return onBoard ? { ...me, role: onBoard.role } : { ...me, role: 'editor' };
  }, [partners, me]);

  const id = board?.id ?? '';
  const withBoard = useCallback((edit: (b: KanbanBoardData) => KanbanBoardData) => id && mutateBoard(id, edit), [id]);
  const log = (b: KanbanBoardData, ...events: ActivityEvent[]) => {
    b.activities = [...events, ...b.activities];
  };
  const act = (partial: Omit<ActivityEvent, 'id' | 'timestamp' | 'partnerId' | 'partnerName'>): ActivityEvent => ({
    id: uid('act'),
    timestamp: nowIso(),
    partnerId: currentPartner.id,
    partnerName: currentPartner.name,
    ...partial,
  });

  // -- Board title, subtitle, badge
  const boardMeta: BoardMeta = { title: board?.title ?? '', subtitle: board?.subtitle ?? '', badgeText: board?.badgeText };
  const updateBoardMeta = useCallback((updates: Partial<BoardMeta>) => withBoard((b) => ({ ...b, ...updates })), [withBoard]);

  // -- Columns
  const columns = board?.columns ?? BOARD_COLUMNS;
  const updateColumn = useCallback(
    (columnId: ColumnId, updates: Partial<ColumnConfig>) => withBoard((b) => ({ ...b, columns: b.columns.map((c) => (c.id === columnId ? { ...c, ...updates, id: c.id } : c)) })),
    [withBoard],
  );
  const resetColumns = useCallback(
    () =>
      withBoard((b) => {
        // Standard columns back to their original names and limits; custom ones stay.
        const standard = new Map(BOARD_COLUMNS.map((c) => [c.id, c]));
        return { ...b, columns: b.columns.map((c) => standard.get(c.id) ?? c) };
      }),
    [withBoard],
  );
  const addColumn = useCallback(
    (input: NewColumnInput) => {
      const slug =
        input.title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '') || 'column';
      const column: ColumnConfig = {
        id: `${slug}-${Date.now().toString(36)}`,
        title: input.title.trim(),
        emoji: input.emoji || '📌',
        description: input.description?.trim() || '',
        wipLimit: input.wipLimit,
        requiresReadyCheck: input.requiresReadyCheck,
      };
      withBoard((b) => {
        log(b, act({ cardId: '', cardTitle: '', action: 'column', details: `Added column "${column.title}"` }));
        return { ...b, columns: [...b.columns, column] };
      });
      return column;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [withBoard, currentPartner],
  );
  const deleteColumn = useCallback(
    (columnId: ColumnId, moveCardsTo?: ColumnId) =>
      withBoard((b) => {
        const col = b.columns.find((c) => c.id === columnId);
        const remaining = b.columns.filter((c) => c.id !== columnId);
        if (!col || remaining.length === 0) return b;
        const dest = moveCardsTo && remaining.some((c) => c.id === moveCardsTo) ? moveCardsTo : remaining[0].id;
        let moved = 0;
        const base = b.cards.filter((c) => c.columnId === dest).length;
        const cards = b.cards.map((c) => (c.columnId === columnId ? { ...c, columnId: dest, order: base + moved++, movedToColumnAt: nowIso() } : c));
        const destTitle = remaining.find((c) => c.id === dest)?.title ?? dest;
        log(b, act({ cardId: '', cardTitle: '', action: 'column', details: `Deleted column "${col.title}"${moved ? ` (moved ${moved} card${moved === 1 ? '' : 's'} to "${destTitle}")` : ''}` }));
        return { ...b, columns: remaining, cards };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [withBoard, currentPartner],
  );
  const moveColumn = useCallback(
    (columnId: ColumnId, direction: 'left' | 'right') =>
      withBoard((b) => {
        const i = b.columns.findIndex((c) => c.id === columnId);
        const j = direction === 'left' ? i - 1 : i + 1;
        if (i === -1 || j < 0 || j >= b.columns.length) return b;
        const cols = [...b.columns];
        [cols[i], cols[j]] = [cols[j], cols[i]];
        return { ...b, columns: cols };
      }),
    [withBoard],
  );

  // -- Tags
  const availableTags = board?.availableTags ?? DEFAULT_TAGS;
  const tagStyles: Record<string, TagStyle> = board?.tagStyles ?? DEFAULT_TAG_CONFIGS;
  const updateTagStyle = useCallback((tag: string, style: TagStyle) => withBoard((b) => ({ ...b, tagStyles: { ...b.tagStyles, [tag]: { ...(b.tagStyles[tag] || {}), ...style } } })), [withBoard]);
  const addTag = useCallback(
    (newTag: string, initialStyle?: TagStyle) => {
      const trimmed = newTag.trim();
      if (!trimmed) return;
      withBoard((b) => ({
        ...b,
        availableTags: b.availableTags.includes(trimmed) ? b.availableTags : [...b.availableTags, trimmed],
        tagStyles: initialStyle ? { ...b.tagStyles, [trimmed]: { ...(b.tagStyles[trimmed] || {}), ...initialStyle } } : b.tagStyles,
      }));
    },
    [withBoard],
  );
  const editTag = useCallback(
    (oldTag: string, newTag: string) => {
      const trimmed = newTag.trim();
      if (!trimmed || trimmed === oldTag) return;
      withBoard((b) => {
        const styles = { ...b.tagStyles };
        if (styles[oldTag]) {
          styles[trimmed] = styles[oldTag];
          delete styles[oldTag];
        }
        const rename = (tags: string[]) => tags.map((t) => (t === oldTag ? trimmed : t));
        return { ...b, availableTags: rename(b.availableTags), tagStyles: styles, cards: b.cards.map((c) => (c.categoryTags?.includes(oldTag) ? { ...c, categoryTags: rename(c.categoryTags) } : c)) };
      });
    },
    [withBoard],
  );
  const deleteTag = useCallback(
    (tag: string) =>
      withBoard((b) => {
        const styles = { ...b.tagStyles };
        delete styles[tag];
        return {
          ...b,
          availableTags: b.availableTags.filter((t) => t !== tag),
          tagStyles: styles,
          cards: b.cards.map((c) => (c.categoryTags?.includes(tag) ? { ...c, categoryTags: c.categoryTags.filter((t) => t !== tag) } : c)),
        };
      }),
    [withBoard],
  );

  // -- Cards
  const cards = board?.cards ?? [];
  const archivedCards = board?.archivedCards ?? [];

  const createCard = useCallback(
    (cardData: Partial<KanbanCard>) => {
      const now = nowIso();
      const columnId = cardData.columnId || columns[0]?.id || 'idea';
      const ids = assigneeIdsOf(cardData);
      const card: KanbanCard = {
        id: uid('card'),
        title: cardData.title || 'Untitled Project',
        columnId,
        order: cardData.order ?? cards.filter((c) => c.columnId === columnId).length,
        energy: cardData.energy || 'coffee',
        categoryTags: cardData.categoryTags || [],
        subtasks: cardData.subtasks || [],
        definitionOfReady: cardData.definitionOfReady || [],
        referenceLinks: cardData.referenceLinks || [],
        notes: cardData.notes || '',
        createdAt: now,
        movedToColumnAt: now,
        priorityLabel: cardData.priorityLabel || 'medium',
        ...cardData,
        assigneeId: ids[0] || undefined,
        assigneeIds: ids,
      };
      if (!card.dueDate || !card.dueDate.trim()) {
        delete card.dueDate;
        delete card.dueTime;
        delete card.reminder;
      }
      withBoard((b) => {
        const events = [act({ cardId: card.id, cardTitle: card.title, action: 'create', toColumn: card.columnId, details: `Created card "${card.title}" (${describeAssignees(ids, partners)})` })];
        if (ids.length) events.push(act({ cardId: card.id, cardTitle: card.title, action: 'assignee', details: `Assigned card to ${describeAssignees(ids, partners)}` }));
        log(b, ...events);
        return { ...b, cards: deduplicateCards([...b.cards.filter((c) => c.id !== card.id), card]) };
      });
      return card;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [withBoard, cards, columns, partners, currentPartner],
  );

  const celebrateIfDone = (from: ColumnId, to: ColumnId) => {
    if (to === 'done' && from !== 'done') {
      try {
        confetti({ particleCount: 80, spread: 70, origin: { y: 0.6 } });
      } catch {
        /* no canvas */
      }
    }
  };

  const updateCard = useCallback(
    (cardId: string, updates: Partial<KanbanCard> & { clearDueDate?: boolean }) => {
      const existing = cards.find((c) => c.id === cardId);
      if (!existing) return undefined;
      const now = nowIso();
      const updated: KanbanCard = { ...existing, ...updates, id: existing.id };
      if ('assigneeIds' in updates && Array.isArray(updates.assigneeIds)) {
        updated.assigneeIds = updates.assigneeIds;
        updated.assigneeId = updates.assigneeIds[0] || undefined;
        if (updates.assigneeIds.length === 0) delete updated.assigneeId;
      }
      if (isDueDateCleared(updates)) {
        delete updated.dueDate;
        delete updated.dueTime;
        delete updated.reminder;
      }
      delete (updated as KanbanCard & { clearDueDate?: boolean }).clearDueDate;
      const columnChanged = Boolean(updates.columnId && updates.columnId !== existing.columnId);
      if (columnChanged) {
        updated.movedToColumnAt = now;
        if (updates.order === undefined) updated.order = cards.filter((c) => c.columnId === updates.columnId).length;
      }
      const events = createActivitiesFromCardDelta(existing, updated, updates, currentPartner, partners);
      if (columnChanged) {
        events.push(
          act({
            cardId,
            cardTitle: updated.title,
            action: 'move',
            fromColumn: existing.columnId,
            toColumn: updated.columnId,
            details: `Moved card from "${existing.columnId}" to "${updated.columnId}"`,
          }),
        );
        celebrateIfDone(existing.columnId, updated.columnId);
      }
      withBoard((b) => {
        log(b, ...events);
        return { ...b, cards: b.cards.map((c) => (c.id === cardId ? updated : c)) };
      });
      return updated;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [withBoard, cards, partners, currentPartner],
  );

  const moveCard = useCallback(
    (cardId: string, toColumnId: ColumnId, newOrder?: number) => {
      const target = cards.find((c) => c.id === cardId);
      if (!target) return;
      const now = nowIso();
      const moved: KanbanCard = { ...target, columnId: toColumnId, movedToColumnAt: now, order: newOrder ?? cards.filter((c) => c.columnId === toColumnId).length };
      celebrateIfDone(target.columnId, toColumnId);
      withBoard((b) => {
        log(b, act({ cardId, cardTitle: moved.title, action: 'move', fromColumn: target.columnId, toColumn: toColumnId }));
        return { ...b, cards: deduplicateCards([...b.cards.filter((c) => c.id !== cardId), moved]) };
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [withBoard, cards, currentPartner],
  );

  const archiveCard = useCallback(
    (cardId: string) =>
      withBoard((b) => {
        const target = b.cards.find((c) => c.id === cardId);
        if (!target) return b;
        const archived: ArchivedCard = { ...target, archivedAt: nowIso(), archivedBy: currentPartner.id, originalColumnId: target.columnId };
        log(b, act({ cardId, cardTitle: target.title, action: 'archive', fromColumn: target.columnId, details: `Archived project card "${target.title}" to 7-day recycle bin` }));
        return { ...b, cards: b.cards.filter((c) => c.id !== cardId), archivedCards: [archived, ...b.archivedCards.filter((c) => c.id !== cardId)] };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [withBoard, currentPartner],
  );

  // Deleting always goes to the 7-day archive first (as in the original).
  const deleteCard = archiveCard;

  const restoreCard = useCallback(
    (cardId: string, toColumnId?: ColumnId) =>
      withBoard((b) => {
        const archived = b.archivedCards.find((c) => c.id === cardId);
        if (!archived) return b;
        const wanted = toColumnId || archived.originalColumnId;
        // The original column may have been deleted since; fall back to the first.
        const dest = b.columns.some((c) => c.id === wanted) ? wanted : b.columns[0]?.id || 'idea';
        const { archivedAt: _a, archivedBy: _b, originalColumnId: _o, ...rest } = archived;
        const restored: KanbanCard = { ...rest, columnId: dest, order: b.cards.filter((c) => c.columnId === dest).length, movedToColumnAt: nowIso() };
        log(b, act({ cardId, cardTitle: restored.title, action: 'restore', toColumn: dest, details: `Re-generated project card "${restored.title}" back to ${dest}` }));
        return { ...b, cards: deduplicateCards([...b.cards.filter((c) => c.id !== cardId), restored]), archivedCards: b.archivedCards.filter((c) => c.id !== cardId) };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [withBoard, currentPartner],
  );

  const permanentlyDeleteCard = useCallback((cardId: string) => withBoard((b) => ({ ...b, archivedCards: b.archivedCards.filter((c) => c.id !== cardId) })), [withBoard]);

  const emptyArchive = useCallback(() => withBoard((b) => ({ ...b, archivedCards: [] })), [withBoard]);

  const reorderCards = useCallback(
    (columnId: ColumnId, cardIds: string[]) =>
      withBoard((b) => {
        const now = nowIso();
        const moving = cardIds
          .map((cid, index) => {
            const found = b.cards.find((c) => c.id === cid);
            if (!found) return null;
            if (found.columnId !== columnId) celebrateIfDone(found.columnId, columnId);
            return { ...found, columnId, order: index, movedToColumnAt: found.columnId !== columnId ? now : found.movedToColumnAt };
          })
          .filter(Boolean) as KanbanCard[];
        const movedAcross = moving.filter((c) => b.cards.find((x) => x.id === c.id)?.columnId !== columnId);
        for (const c of movedAcross) {
          const from = b.cards.find((x) => x.id === c.id)!.columnId;
          log(b, act({ cardId: c.id, cardTitle: c.title, action: 'move', fromColumn: from, toColumn: columnId }));
        }
        return { ...b, cards: deduplicateCards([...b.cards.filter((c) => !cardIds.includes(c.id)), ...moving]) };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [withBoard, currentPartner],
  );

  /** Put the demo content back (the original's "Reset demo"); only offered on the demo board. */
  const resetBoard = useCallback(
    () =>
      withBoard((b) => {
        const demo = createDemoBoardContent(currentPartner);
        return {
          ...b,
          cards: demo.cards,
          activities: demo.activities,
          archivedCards: [],
          columns: structuredClone(BOARD_COLUMNS),
          availableTags: [...DEFAULT_TAGS],
          tagStyles: { ...DEFAULT_TAG_CONFIGS },
        };
      }),
    [withBoard],
  );

  /** A note for whoever picks the work up next (Handover drawer). */
  const addHandoverNote = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      withBoard((b) => {
        log(b, act({ cardId: '', cardTitle: 'Handover note', action: 'handover', details: trimmed }));
        return b;
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [withBoard, currentPartner],
  );

  // -- Sharing (LiferOS): who's on the board and their role
  const updateSharing = useCallback(
    (updates: { isShared?: boolean; collaborators?: Partner[] }) =>
      withBoard((b) => {
        const collaborators = updates.collaborators
          ? // The owner always stays on their board, as admin.
            [...updates.collaborators.filter((c) => c.id !== b.ownerId), { ...(b.collaborators.find((c) => c.id === b.ownerId) || currentPartner), role: 'admin' as PartnerRole }].sort((x, y) =>
              x.id === b.ownerId ? -1 : y.id === b.ownerId ? 1 : 0,
            )
          : b.collaborators;
        return { ...b, ...updates, collaborators };
      }),
    [withBoard, currentPartner],
  );

  return {
    board,
    cards,
    archivedCards,
    partners,
    activities: board?.activities ?? [],
    currentPartner,
    // Everyone uses LiferOS on their own device for now; "online" means you.
    onlinePartnerIds: [me.id],
    isLoading: false,
    boardMeta,
    updateBoardMeta,
    columns,
    updateColumn,
    resetColumns,
    addColumn,
    deleteColumn,
    moveColumn,
    createCard,
    updateCard,
    moveCard,
    deleteCard,
    archiveCard,
    restoreCard,
    permanentlyDeleteCard,
    emptyArchive,
    reorderCards,
    resetBoard,
    availableTags,
    addTag,
    editTag,
    deleteTag,
    tagStyles,
    updateTagStyle,
    addHandoverNote,
    updateSharing,
  };
}

export type KanbanBoardApi = ReturnType<typeof useKanbanBoard>;
