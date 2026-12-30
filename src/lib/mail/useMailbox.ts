import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FolderRole, MailAccount, MailFilters, MailFolder, MailMessage, MailSummary } from './types';
import { deleteForever as relayDeleteForever, listFolders, listMessages, moveMessages, openMessage, searchMessages, setFlags, warmMailbox } from './relay';
import { sortFolders } from './display';
import { conversationsOf } from './threads';
import { rememberWhere } from './whereabouts';

/** Mail is checked this often while it's open and on screen. */
export const MAIL_REFRESH_MS = 60_000;
/** Emails kept ready in the folder you're in (fetched ahead, or already read). */
const KEEP_READY = 30;
/** Resting the pointer on an email this long fetches it ahead. */
const HOVER_MS = 120;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * One mailbox, as Mail shows it: its folders, the folder you're in (or a
 * search) with its emails grouped into conversations, the email you're
 * reading, and what you can do with emails. Answers
 * that arrive after you've moved on (another folder, another mailbox) are
 * ignored; moves happen on screen at once and come back if the server refuses.
 */
export function useMailbox(account: MailAccount, startFolder: string, onFolderOpened: (path: string) => void, openWhenListed?: string | null) {
  const [folders, setFolders] = useState<MailFolder[] | null>(null);
  const [folder, setFolder] = useState(startFolder || 'INBOX');
  const [filters, setFilters] = useState<MailFilters | null>(null);
  // Whether the folder keeps LiferOS's labels on the mail server.
  const [keywordsOk, setKeywordsOk] = useState(false);
  // An email to open once the list has it (the unified inbox opening an email in its own mailbox).
  const wanted = useRef(openWhenListed ?? null);
  const [messages, setMessages] = useState<MailSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [more, setMore] = useState(false);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState<string | null>(null);
  const [selectedUid, setSelectedUid] = useState<number | null>(null);
  const [opened, setOpened] = useState<MailMessage | null>(null);
  const [opening, setOpening] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Which folder or search the screen is showing; answers for anything else are dropped.
  const view = useRef(0);
  const opener = useRef(0);
  // Emails ready to show in this folder (fetched ahead or already opened), and ones on their way.
  const ready = useRef(new Map<number, MailMessage>());
  const coming = useRef(new Map<number, Promise<MailMessage>>());
  const hoverTimer = useRef<number | null>(null);

  const roleFolder = useCallback((role: FolderRole) => folders?.find((f) => f.role === role)?.path ?? null, [folders]);
  const conversations = useMemo(() => conversationsOf(messages, account.email), [messages, account.email]);
  /** The emails (uids) of the conversation an email is in, in this folder. */
  const conversationUids = useCallback((uid: number) => conversations.find((c) => c.emails.some((e) => e.uid === uid))?.emails.map((e) => e.uid) ?? [uid], [conversations]);

  const loadFolders = useCallback(async () => {
    try {
      const { folders: found } = await listFolders(account);
      setFolders(sortFolders(found));
    } catch (error) {
      setProblem(message(error));
    }
  }, [account]);

  const loadList = useCallback(
    async (nextPage: number, opts: { quiet?: boolean } = {}) => {
      const ticket = view.current;
      if (!opts.quiet) setLoading(nextPage === 0);
      try {
        const result: { messages: MailSummary[]; total: number; more: boolean; keywords?: boolean } =
          query || filters ? { ...(await searchMessages(account, folder, query ?? '', filters ?? undefined)), total: 0, more: false } : await listMessages(account, folder, nextPage);
        if (ticket !== view.current) return;
        if (result.keywords !== undefined) setKeywordsOk(result.keywords);
        setMessages((current) => {
          if (nextPage === 0) return result.messages;
          const known = new Set(current.map((m) => m.uid));
          return [...current, ...result.messages.filter((m) => !known.has(m.uid))];
        });
        setTotal(result.total || result.messages.length);
        setMore(result.more);
        setPage(nextPage);
        setProblem(null);
      } catch (error) {
        if (ticket === view.current) setProblem(message(error));
      } finally {
        if (ticket === view.current) setLoading(false);
      }
    },
    [account, folder, query, filters],
  );

  // A new mailbox, folder or search: start that view fresh.
  useEffect(() => {
    view.current += 1;
    ready.current = new Map();
    coming.current = new Map();
    setMessages([]);
    setSelectedUid(null);
    setOpened(null);
    setMore(false);
    void loadList(0);
  }, [loadList]);

  useEffect(() => {
    setFolders(null);
    void loadFolders();
    // Sign in for reading now, so the first email you open doesn't wait for it.
    warmMailbox(account).catch(() => {});
  }, [loadFolders, account]);

  useEffect(() => {
    if (!query && !filters) onFolderOpened(folder);
  }, [folder, query, filters, onFolderOpened]);

  // If the folder Mail last showed has gone, show the Inbox.
  useEffect(() => {
    if (folders && !folders.some((f) => f.path === folder)) setFolder(folders.find((f) => f.role === 'inbox')?.path ?? 'INBOX');
  }, [folders, folder]);

  /** Checks for new mail now (quietly, keeping your place). */
  const refresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([loadFolders(), loadList(0, { quiet: true })]);
    setRefreshing(false);
  }, [loadFolders, loadList]);

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    const timer = window.setInterval(tick, MAIL_REFRESH_MS);
    window.addEventListener('focus', tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', tick);
    };
  }, [refresh]);

  const patchSummary = (uids: number[], patch: Partial<MailSummary>) => {
    setMessages((current) => current.map((m) => (uids.includes(m.uid) ? { ...m, ...patch } : m)));
    setOpened((current) => (current && uids.includes(current.uid) ? { ...current, ...patch } : current));
  };

  const changeUnread = (path: string, by: number) => setFolders((current) => current?.map((f) => (f.path === path && f.unread !== null ? { ...f, unread: Math.max(0, f.unread + by) } : f)) ?? null);

  /** An email, from what's ready or fetched now (and kept ready). Fetching never marks it read. */
  const fetchEmail = useCallback(
    (uid: number, ahead = false): Promise<MailMessage> => {
      const have = ready.current.get(uid);
      if (have) return Promise.resolve(have);
      const already = coming.current.get(uid);
      if (already) return already;
      const keep = ready.current;
      const pending = coming.current;
      const request = openMessage(account, folder, uid, ahead)
        .then((full) => {
          keep.set(uid, full);
          if (keep.size > KEEP_READY) keep.delete(keep.keys().next().value!);
          return full;
        })
        .finally(() => pending.delete(uid));
      pending.set(uid, request);
      return request;
    },
    [account, folder],
  );

  /** Fetches an email ahead, quietly (it then opens at once). */
  const fetchAhead = useCallback((uid: number) => void fetchEmail(uid, true).catch(() => {}), [fetchEmail]);

  /** Resting on an email in the list fetches it ahead; moving off before then doesn't. */
  const hover = useCallback(
    (uid: number | null) => {
      if (hoverTimer.current !== null) window.clearTimeout(hoverTimer.current);
      hoverTimer.current = uid === null ? null : window.setTimeout(() => fetchAhead(uid), HOVER_MS);
    },
    [fetchAhead],
  );

  // When a folder's list arrives, its newest emails are fetched ahead (most likely opened next).
  useEffect(() => {
    if (query || filters) return;
    messages.slice(0, 2).forEach((m) => fetchAhead(m.uid));
  }, [messages, query, filters, fetchAhead]);

  /**
   * Opens an email: at once if it's ready, otherwise its subject and sender show while it comes.
   * Once it's on screen it's marked read (in the background), and the next one is fetched ahead.
   */
  const open = useCallback(
    async (uid: number) => {
      const ticket = ++opener.current;
      setSelectedUid(uid);
      const summary = messages.find((m) => m.uid === uid);
      const now = ready.current.get(uid);
      // The list holds the latest read/star state; a copy fetched earlier may be older.
      const current = (full: MailMessage): MailMessage => (summary ? { ...full, seen: summary.seen, flagged: summary.flagged, answered: summary.answered } : full);
      if (now) {
        setOpened(current(now));
        setOpening(false);
      } else {
        setOpened(null);
        setOpening(true);
      }
      try {
        const full = now ?? (await fetchEmail(uid));
        if (ticket !== opener.current) return;
        if (!now) setOpened(current(full));
        if (full.messageId) rememberWhere(account.id, full.messageId, folder, uid);
        // Opening a conversation reads all of it: its unread emails here are marked read too.
        const conversation = conversationsOf(messages, account.email).find((c) => c.emails.some((e) => e.uid === uid));
        const unread = (conversation?.emails ?? (summary ? [summary] : [])).filter((e) => !e.seen).map((e) => e.uid);
        if (unread.length) {
          patchSummary(unread, { seen: true });
          changeUnread(folder, -unread.length);
          setFlags(account, folder, unread, { add: ['\\Seen'] }).catch((error: unknown) => {
            patchSummary(unread, { seen: false });
            changeUnread(folder, +unread.length);
            setProblem(message(error));
          });
        }
        const next = messages[messages.findIndex((m) => m.uid === uid) + 1];
        if (next) fetchAhead(next.uid);
      } catch (error) {
        if (ticket === opener.current) setProblem(message(error));
      } finally {
        if (ticket === opener.current) setOpening(false);
      }
    },
    [account, folder, messages, fetchEmail, fetchAhead],
  );

  // The email asked for (by Message-ID) opens once the list has it.
  useEffect(() => {
    const id = wanted.current?.trim().toLowerCase().replace(/^<|>$/g, '');
    if (!id || !messages.length) return;
    const found = messages.find((m) => (m.messageId ?? '').trim().toLowerCase().replace(/^<|>$/g, '') === id);
    wanted.current = null;
    if (found) void open(found.uid);
  }, [messages, open]);

  const flag = async (uids: number[], change: { add?: string[]; remove?: string[] }, patch: Partial<MailSummary>, undo: Partial<MailSummary>) => {
    patchSummary(uids, patch);
    try {
      await setFlags(account, folder, uids, change);
    } catch (error) {
      patchSummary(uids, undo);
      setProblem(message(error));
    }
  };

  const markUnread = (uid: number) => {
    changeUnread(folder, +1);
    void flag([uid], { remove: ['\\Seen'] }, { seen: false }, { seen: true });
  };
  const markRead = (uid: number) => {
    changeUnread(folder, -1);
    void flag([uid], { add: ['\\Seen'] }, { seen: true }, { seen: false });
  };
  const toggleStar = (uid: number) => {
    const starred = messages.find((m) => m.uid === uid)?.flagged ?? opened?.flagged ?? false;
    void flag([uid], starred ? { remove: ['\\Flagged'] } : { add: ['\\Flagged'] }, { flagged: !starred }, { flagged: starred });
  };

  /** Takes emails out of this list at once and opens the next one; puts them back if the server refuses. */
  const takeOut = async (uids: number[], run: () => Promise<unknown>) => {
    const before = messages;
    const index = messages.findIndex((m) => uids.includes(m.uid));
    const rest = messages.filter((m) => !uids.includes(m.uid));
    setMessages(rest);
    setTotal((t) => Math.max(0, t - uids.length));
    const unread = before.filter((m) => uids.includes(m.uid) && !m.seen).length;
    if (unread) changeUnread(folder, -unread);
    if (selectedUid !== null && uids.includes(selectedUid)) {
      const next = rest[Math.min(index, rest.length - 1)];
      setOpened(null);
      setSelectedUid(null);
      if (next) void open(next.uid);
    }
    try {
      await run();
      void loadFolders();
    } catch (error) {
      setMessages(before);
      setProblem(message(error));
    }
  };

  const moveTo = (uids: number[], to: string) => takeOut(uids, () => moveMessages(account, folder, uids, to));
  /** Removes for good: only from Trash (or a mailbox without one), after the screen asks. */
  const deleteForever = (uids: number[]) => takeOut(uids, () => relayDeleteForever(account, folder, uids));

  return {
    folders,
    folder,
    currentFolder: folders?.find((f) => f.path === folder) ?? null,
    roleFolder,
    openFolder: (path: string) => {
      setQuery(null);
      setFilters(null);
      setFolder(path);
    },
    /** A saved search: its folder, words and filters at once. */
    openSearch: (path: string, q: string, f?: MailFilters) => {
      setFolder(path);
      setQuery(q.trim() || null);
      setFilters(f && Object.values(f).some(Boolean) ? f : null);
    },
    filters,
    setFilters: (f: MailFilters | null) => setFilters(f && Object.values(f).some(Boolean) ? f : null),
    keywordsOk,
    /** Changes what the list shows for these emails at once (the server is told separately). */
    patch: patchSummary,
    /** Takes emails out of the list at once while `run` moves them; puts them back if it fails. */
    takeOut,
    messages,
    conversations,
    conversationUids,
    total,
    more,
    loadMore: () => loadList(page + 1, { quiet: true }),
    loading,
    refreshing,
    refresh,
    query,
    search: (q: string) => setQuery(q.trim() || null),
    selectedUid,
    /** What the list knows about the email being opened (shown while it comes). */
    selectedSummary: messages.find((m) => m.uid === selectedUid) ?? null,
    opened,
    opening,
    open,
    hover,
    close: () => {
      opener.current += 1;
      setSelectedUid(null);
      setOpened(null);
    },
    markRead,
    markUnread,
    toggleStar,
    moveTo,
    deleteForever,
    problem,
    dismissProblem: () => setProblem(null),
  };
}

export type Mailbox = ReturnType<typeof useMailbox>;
