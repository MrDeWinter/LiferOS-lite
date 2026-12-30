import { DocumentNote, Notebook } from '../types';

const STORAGE_KEY = 'liferos.workspace.v1';

export interface PersistedWorkspaceState {
  documents: DocumentNote[];
  notebooks: Notebook[];
  /**
   * Pages and notebooks a window deleted, by id, with when (kept 30 days). Another window takes a page out only when
   * it's here: one that's just missing was made after that window last listened (a tab Chrome froze in the
   * background), and its save would otherwise wipe what was made since.
   */
  removed?: Record<string, number>;
}

const REMOVED_KEPT_MS = 30 * 864e5;

/** The ids deleted since `before` was saved (gone from `now`), added to `removed`; older than 30 days forgotten. */
export function removedSince(removed: Record<string, number> | undefined, before: Iterable<string>, now: { id: string }[], at = Date.now()): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, when] of Object.entries(removed ?? {})) if (at - when < REMOVED_KEPT_MS) out[id] = when;
  const here = new Set(now.map((item) => item.id));
  for (const id of before) if (!here.has(id)) out[id] = at;
  for (const id of here) delete out[id];
  return out;
}

/** Best-effort restore — a missing/corrupt/quota-blocked entry just falls back to the caller's defaults. */
export function loadWorkspaceState(): PersistedWorkspaceState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.documents) || !Array.isArray(parsed.notebooks)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveWorkspaceState(state: PersistedWorkspaceState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Quota exceeded or storage disabled (private mode) — autosave is best-effort, never fatal.
  }
}

/** Calls back with the pages and notebooks another window on this computer just saved. */
export function onWorkspaceStored(listener: (state: PersistedWorkspaceState) => void): () => void {
  const handler = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY || !e.newValue) return;
    try {
      const parsed = JSON.parse(e.newValue);
      if (parsed && Array.isArray(parsed.documents) && Array.isArray(parsed.notebooks)) listener(parsed);
    } catch {
      // Half-written or not ours: the next save brings it.
    }
  };
  window.addEventListener('storage', handler);
  return () => window.removeEventListener('storage', handler);
}
