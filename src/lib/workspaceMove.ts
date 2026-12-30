import type { SupabaseClient } from '@supabase/supabase-js';
import type { DocumentNote, Notebook, PersonId } from '../types';
import type { KanbanBoardData } from '../types/kanban';
import { loadWorkspaceState } from './persistence';
import { localBoardsFor } from './kanbanStore';
import { isDemoBoard } from '../data/defaultKanbanData';
import { loadLocalAcademyProgress, moveProgressOnline } from './academyProgress';
import { localGames } from './games/store';
import { saveWs } from './workspaceOnline';

/**
 * Bringing the Workspace kept in this browser (pages, notebooks, boards,
 * Academy progress) into the signed-in account, once and on request. The copy
 * in this browser stays as it is.
 */

const MOVED_KEY = 'liferos.workspace.movedOnline.';

export interface LocalWorkspaceSummary {
  pages: number;
  notebooks: number;
  boards: number;
}

export function wasWorkspaceMoved(localPersonId: PersonId): boolean {
  try {
    return Boolean(localStorage.getItem(MOVED_KEY + localPersonId));
  } catch {
    return true;
  }
}

/** Boards worth moving: this profile's own, with something on them (the demo comes fresh online). */
const boardsToMove = (localPersonId: PersonId) => localBoardsFor(localPersonId).filter((b) => !isDemoBoard(b.id) && (b.cards.length > 0 || b.archivedCards.length > 0));

const freshId = (prefix: string) => `${prefix}-${typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)}`;

export function localWorkspaceSummary(localPersonId: PersonId): LocalWorkspaceSummary | null {
  const saved = loadWorkspaceState();
  const boards = boardsToMove(localPersonId);
  const summary = { pages: saved?.documents.length ?? 0, notebooks: saved?.notebooks.length ?? 0, boards: boards.length };
  return summary.pages + summary.notebooks + summary.boards > 0 ? summary : null;
}

export async function moveWorkspaceOnline(localPersonId: PersonId, userId: PersonId, client: SupabaseClient): Promise<LocalWorkspaceSummary> {
  const saved = loadWorkspaceState();
  // Fresh ids online: pages made on different computers (or LiferOS's own starter pages) can share an id here.
  const notebookIds = new Map((saved?.notebooks ?? []).map((n) => [n.id, freshId('nb')]));
  const local = boardsToMove(localPersonId);
  const boardIds = new Map(local.map((b) => [b.id, freshId('board')]));
  const notebooks: Notebook[] = (saved?.notebooks ?? []).map((n) => ({ ...n, id: notebookIds.get(n.id)!, ownerId: userId, sharedWith: [] }));
  const documents: DocumentNote[] = (saved?.documents ?? []).map((d) => ({
    ...d,
    id: freshId('doc'),
    notebookId: d.notebookId ? notebookIds.get(d.notebookId) : undefined,
    kanbanBoardId: d.kanbanBoardId ? (boardIds.get(d.kanbanBoardId) ?? d.kanbanBoardId) : undefined,
    ownerId: userId,
    sharedWith: [],
  }));
  // Boards: this profile's own become this account's; others on them were profiles on this computer, not online people.
  const me = (id: string) => (id === localPersonId ? userId : id);
  const boards: KanbanBoardData[] = local.map((b) => ({
    ...b,
    id: boardIds.get(b.id)!,
    ownerId: userId,
    collaborators: b.collaborators.filter((c) => c.id === localPersonId).map((c) => ({ ...c, id: userId, username: userId })),
    isShared: false,
    cards: b.cards.map((c) => ({ ...c, assigneeId: c.assigneeId ? me(c.assigneeId) : c.assigneeId, assigneeIds: (c.assigneeIds ?? []).map(me) })),
    activities: b.activities.map((a) => ({ ...a, partnerId: me(a.partnerId) })),
  }));

  await saveWs(client, 'ws_notebooks', userId, notebooks);
  for (const doc of documents) await saveWs(client, 'ws_documents', userId, [doc]);
  for (const board of boards) await saveWs(client, 'ws_boards', userId, [board]);
  const progress = loadLocalAcademyProgress(localPersonId);
  const games = localGames(localPersonId);
  if (progress.solvedIds.length || games) await moveProgressOnline(client, userId, progress, games ? { games } : {});

  try {
    localStorage.setItem(MOVED_KEY + localPersonId, userId);
  } catch {
    // the banner may ask again next time
  }
  return { pages: documents.length, notebooks: notebooks.length, boards: boards.length };
}
