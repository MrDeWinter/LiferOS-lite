import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { DocumentNote, Notebook } from '../types';
import { INITIAL_DOCUMENTS, INITIAL_NOTEBOOKS } from '../data/mockData';
import { loadWorkspaceState, onWorkspaceStored, removedSince, saveWorkspaceState } from './persistence';
import { registerWorkspace, takeInFromElsewhere } from './workspaceBridge';
import { useOnlineList, type SyncStatus } from './workspaceOnline';
import { pageAccess } from './pageAccess';
import type { PeopleState } from './people';

const PERSISTED_WORKSPACE = loadWorkspaceState();

export interface WorkspaceData {
  documents: DocumentNote[];
  setDocuments: React.Dispatch<React.SetStateAction<DocumentNote[]>>;
  notebooks: Notebook[];
  setNotebooks: React.Dispatch<React.SetStateAction<Notebook[]>>;
  pagesStatus: SyncStatus;
  /** Why pages or notebooks couldn't be opened from the account, while LiferOS keeps trying; otherwise null. */
  pagesProblem: string | null;
  /** Asks the account for pages and notebooks again at once. */
  retryPages: () => void;
  workspaceError: string | null;
  setWorkspaceError: React.Dispatch<React.SetStateAction<string | null>>;
}

/**
 * The person's pages and notebooks: from the online account (useOnlineList), or kept in this browser and followed
 * across its windows; and the Workspace bridge (workspaceBridge.ts) that AI apps and LiferCompanion change them
 * through, with the same steps as the buttons. Used by LiferOS itself (App.tsx) and by LiferCompanion's own LiferOS
 * (CompanionApp.tsx), where `openPage` does nothing.
 */
export function useWorkspaceData(people: PeopleState, openPage: (docId: string) => void): WorkspaceData {
  const { me, mode, client } = people;
  const online = mode === 'online' && client !== null;

  // Online, pages and notebooks come from the account (below); here, from this browser.
  const [documents, setDocuments] = useState<DocumentNote[]>(() => (online ? [] : (PERSISTED_WORKSPACE?.documents ?? INITIAL_DOCUMENTS)));
  const [notebooks, setNotebooks] = useState<Notebook[]>(() => (online ? [] : (PERSISTED_WORKSPACE?.notebooks ?? INITIAL_NOTEBOOKS)));
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const onlineClient = online ? client : null;
  // A refused save's banner comes down once a later save went through, unless something else is said by then.
  const errorOver = useCallback((message: string) => setWorkspaceError((current) => (current === message ? null : current)), []);
  const pages = useOnlineList({ client: onlineClient, userId: me.id, table: 'ws_documents', items: documents, setItems: setDocuments, onError: setWorkspaceError, onErrorOver: errorOver });
  const notebookList = useOnlineList({ client: onlineClient, userId: me.id, table: 'ws_notebooks', items: notebooks, setItems: setNotebooks, onError: setWorkspaceError, onErrorOver: errorOver });
  const pagesStatus = pages.status;
  const pagesProblem = pages.problem ?? notebookList.problem;
  const retryPages = useCallback(() => {
    pages.retry();
    notebookList.retry();
  }, [pages.retry, notebookList.retry]); // eslint-disable-line react-hooks/exhaustive-deps

  // On this computer: what this window last saved, so pages and notebooks changed in another window show here
  // without undoing a change made here that's still waiting to be saved.
  const [savedHere] = useState(() => ({
    documents: new Map(documents.map((d) => [d.id, d])) as ReadonlyMap<string, DocumentNote>,
    notebooks: new Map(notebooks.map((n) => [n.id, n])) as ReadonlyMap<string, Notebook>,
    takenIn: new WeakSet<object>(),
    // What any window deleted (by id): saved along, so the others take it out and nothing else.
    removed: (PERSISTED_WORKSPACE?.removed ?? {}) as Record<string, number>,
  }));

  // Debounced autosave — every Workspace edit (typing, formatting, sheet cells) lands here;
  // a page refresh restores from this instead of resetting to the seed data.
  // (Online, useOnlineList saves to the account instead.)
  useEffect(() => {
    if (online) return;
    const handle = setTimeout(() => {
      const removed = removedSince(removedSince(savedHere.removed, savedHere.documents.keys(), documents), savedHere.notebooks.keys(), notebooks);
      saveWorkspaceState({ documents, notebooks, removed });
      savedHere.removed = removed;
      savedHere.documents = new Map(documents.map((d) => [d.id, d]));
      savedHere.notebooks = new Map(notebooks.map((n) => [n.id, n]));
    }, 400);
    return () => clearTimeout(handle);
  }, [documents, notebooks, online, savedHere]);

  // Another window on this computer saved: its changes show here too. (Online, the account's live changes do it.)
  useEffect(() => {
    if (online) return;
    return onWorkspaceStored((stored) => {
      const { documents: docsSaved, notebooks: notebooksSaved, takenIn } = savedHere;
      const removed = stored.removed ?? {};
      savedHere.removed = { ...savedHere.removed, ...removed };
      setDocuments((current) => takeInFromElsewhere(current, stored.documents, docsSaved, takenIn, 'top', removed));
      setNotebooks((current) => takeInFromElsewhere(current, stored.notebooks, notebooksSaved, takenIn, 'end', removed));
    });
  }, [online, savedHere]);

  // What works on pages from outside the Workspace's screens (AI apps, through the connector) goes through here
  // (workspaceBridge), with the same steps as the buttons. The lists are this window's latest, including
  // changes made through the bridge that haven't been drawn yet.
  const docsNow = useRef(documents);
  docsNow.current = documents;
  const notebooksNow = useRef(notebooks);
  notebooksNow.current = notebooks;
  const openPageNow = useRef(openPage);
  openPageNow.current = openPage;
  useEffect(() => {
    const change = <T,>(ref: React.MutableRefObject<T[]>, set: React.Dispatch<React.SetStateAction<T[]>>, update: (list: T[]) => T[]) => {
      ref.current = update(ref.current);
      set(update);
    };
    const mine = <T extends { ownerId?: string }>(item: T): T => (online && !item.ownerId ? { ...item, ownerId: me.id } : item);
    return registerWorkspace({
      personId: me.id,
      mode,
      people: people.people,
      documents: () => docsNow.current,
      notebooks: () => notebooksNow.current,
      addDoc: (doc) => change(docsNow, setDocuments, (list) => [mine(doc), ...list]),
      updateDoc: (docId, patch) => change(docsNow, setDocuments, (list) => list.map((d) => (d.id === docId && pageAccess(d, me.id, mode) !== 'viewer' ? { ...d, ...patch } : d))),
      deleteDoc: (docId) => change(docsNow, setDocuments, (list) => list.filter((d) => d.id !== docId)),
      addNotebook: (notebook) => change(notebooksNow, setNotebooks, (list) => [...list, mine(notebook)]),
      updateNotebook: (notebookId, patch) => change(notebooksNow, setNotebooks, (list) => list.map((n) => (n.id === notebookId ? { ...n, ...patch } : n))),
      deleteNotebook: (notebookId) => {
        change(notebooksNow, setNotebooks, (list) => list.filter((n) => n.id !== notebookId));
        change(docsNow, setDocuments, (list) => list.map((d) => (d.notebookId === notebookId ? { ...d, notebookId: undefined, chapterId: undefined } : d)));
      },
      openPage: (docId) => openPageNow.current(docId),
    });
  }, [me.id, mode, online, people.people]);

  return { documents, setDocuments, notebooks, setNotebooks, pagesStatus, pagesProblem, retryPages, workspaceError, setWorkspaceError };
}
