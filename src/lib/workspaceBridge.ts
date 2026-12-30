import type { DocumentNote, Notebook, PersonId, UserProfile } from '../types';

/**
 * Pages and notebooks live in LiferOS's own state (App.tsx), on this computer or in the online account. What works
 * on them from outside the Workspace's screens (AI apps through the connector, src/lib/connector/pages.ts) does it
 * through this bridge, which App registers in every window: a change goes through the same steps as the person's
 * own buttons, so it's saved, shared and shown in their other windows the same way.
 */
export interface WorkspaceBridge {
  personId: PersonId;
  mode: 'online' | 'local';
  /** The people in this LiferOS (to share with, and to name owners). */
  people: UserProfile[];
  documents: () => DocumentNote[];
  notebooks: () => Notebook[];
  addDoc: (doc: DocumentNote) => void;
  updateDoc: (docId: string, patch: Partial<DocumentNote>) => void;
  /** Your own page is deleted; one shared with you leaves your list (its owner keeps it). */
  deleteDoc: (docId: string) => void;
  addNotebook: (notebook: Notebook) => void;
  updateNotebook: (notebookId: string, patch: Partial<Omit<Notebook, 'id'>>) => void;
  /** Its pages move to Unfiled. */
  deleteNotebook: (notebookId: string) => void;
  /** Opens a page in the Workspace. */
  openPage: (docId: string) => void;
}

let current: WorkspaceBridge | null = null;

/** App registers the Workspace; the answer takes it away again. */
export function registerWorkspace(bridge: WorkspaceBridge): () => void {
  current = bridge;
  return () => {
    if (current === bridge) current = null;
  };
}

/** The Workspace of this window, once LiferOS has opened it. */
export function workspaceBridge(): WorkspaceBridge | null {
  return current;
}

/**
 * Another window's pages or notebooks (on this computer), taken into this one's. What this window changed and hasn't
 * saved yet stays (it's saved shortly); the rest follows the other window: its changes come in, what it deleted
 * (`removed`) goes, what it added arrives (on top for pages, at the end for notebooks). One that's only missing from
 * the other window's save stays, and the answer is a new list so this window saves it again: that window never saw
 * it (a tab Chrome froze in the background, saving once it woke), and on 2026-10-18 such a save wiped a page an agent
 * had just made. `saved` is what this window last saved, by id; `takenIn` remembers what came from elsewhere since.
 * Pure apart from `takenIn`, so it can run in a state update.
 */
export function takeInFromElsewhere<T extends { id: string }>(current: T[], incoming: T[], saved: ReadonlyMap<string, T>, takenIn: WeakSet<object>, place: 'top' | 'end', removed: Record<string, number> = {}): T[] {
  const coming = new Map(incoming.map((item) => [item.id, item]));
  const next: T[] = [];
  let changed = false;
  for (const item of current) {
    const asSaved = takenIn.has(item) || saved.get(item.id) === item;
    const other = coming.get(item.id);
    if (!asSaved || (other && JSON.stringify(other) === JSON.stringify(item))) {
      next.push(item);
    } else if (other) {
      takenIn.add(other);
      next.push(other);
      changed = true;
    } else if (removed[item.id] === undefined) {
      next.push(item); // not seen there: kept, and saved again
      changed = true;
    } else {
      changed = true; // deleted in the other window
    }
  }
  const here = new Set(current.map((item) => item.id));
  const added = incoming.filter((item) => !here.has(item.id) && !saved.has(item.id) && removed[item.id] === undefined);
  added.forEach((item) => takenIn.add(item));
  if (!changed && added.length === 0) return current;
  return place === 'top' ? [...added, ...next] : [...next, ...added];
}
