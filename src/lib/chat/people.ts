import { useEffect, useSyncExternalStore } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Chat between the people in this LiferOS (online only: it's in the online
 * account, chat_threads / chat_messages / chat_reads, supabase/migrations
 * 20261003010000_liferos_chat.sql). A chat is two to four people; only they
 * see it. A chat between two is found by its id (`directThreadId`), so both
 * end up in the same one. New messages arrive live; what was missed is
 * loaded again when the chat is opened or LiferOS comes back on screen.
 */

export interface ChatThread {
  id: string;
  memberIds: string[];
  name: string;
  lastMessageAt: string | null;
  lastAuthorId: string | null;
  lastPreview: string;
  /** When this person last read it. */
  readAt: string | null;
}

export interface ChatMessage {
  id: string;
  threadId: string;
  authorId: string;
  body: string;
  createdAt: string;
  /** Still on its way, or refused (and why). */
  sending?: boolean;
  failed?: string;
}

export const MESSAGE_LIMIT = 4000;
const PAGE = 60;

export const directThreadId = (a: string, b: string) => `dm-${[a, b].sort().join('-')}`;

type Row = Record<string, unknown>;
const threadOf = (r: Row, readAt: string | null): ChatThread => ({
  id: String(r.id),
  memberIds: (r.member_ids as string[]) ?? [],
  name: String(r.name ?? ''),
  lastMessageAt: (r.last_message_at as string | null) ?? null,
  lastAuthorId: (r.last_author_id as string | null) ?? null,
  lastPreview: String(r.last_preview ?? ''),
  readAt,
});
const messageOf = (r: Row): ChatMessage => ({ id: String(r.id), threadId: String(r.thread_id), authorId: String(r.author_id), body: String(r.body ?? ''), createdAt: String(r.created_at) });

function plain(error: { code?: string; message: string }): Error {
  if (error.code === '42P01' || error.code === 'PGRST205' || /does not exist|Could not find the table/i.test(error.message)) {
    return new Error('Chat isn’t set up online yet. The owner copies the setup again in Settings → Online setup and runs it in Supabase.');
  }
  if (/row-level security/i.test(error.message)) return new Error('You’re not in this chat.');
  if (/Failed to fetch|NetworkError/i.test(error.message)) return new Error('You’re offline: it’s sent when you’re back online.');
  if (/chat_messages_body/i.test(error.message)) return new Error(`A message can be at most ${MESSAGE_LIMIT.toLocaleString()} characters.`);
  return new Error(error.message);
}

// ---- The state, kept in memory while LiferOS is open -----------------------------

interface PeopleChatState {
  status: 'off' | 'loading' | 'ready' | 'error';
  problem: string | null;
  threads: ChatThread[];
  /** Loaded messages by chat, oldest first. */
  messages: Record<string, ChatMessage[]>;
  /** Chats with older messages still to load. */
  more: Record<string, boolean>;
}

const OFF: PeopleChatState = { status: 'off', problem: null, threads: [], messages: {}, more: {} };
let state: PeopleChatState = OFF;
const listeners = new Set<() => void>();
let connection: { client: SupabaseClient; me: string; stop: () => void } | null = null;

function set(patch: Partial<PeopleChatState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Sorted newest first; a chat with no messages yet goes by when it was made. */
const sortThreads = (threads: ChatThread[]) => [...threads].sort((a, b) => (b.lastMessageAt ?? '').localeCompare(a.lastMessageAt ?? ''));

async function loadThreads() {
  if (!connection) return;
  const { client, me } = connection;
  const [threads, reads] = await Promise.all([client.from('chat_threads').select('*'), client.from('chat_reads').select('thread_id, read_at').eq('person_id', me)]);
  if (threads.error) throw plain(threads.error);
  if (reads.error) throw plain(reads.error);
  const readAt = new Map((reads.data ?? []).map((r) => [String(r.thread_id), String(r.read_at)]));
  set({ threads: sortThreads((threads.data ?? []).map((r) => threadOf(r, readAt.get(String(r.id)) ?? null))), status: 'ready', problem: null });
}

function takeMessage(message: ChatMessage) {
  const list = state.messages[message.threadId];
  const threads = state.threads.map((t) =>
    t.id === message.threadId && (t.lastMessageAt ?? '') <= message.createdAt ? { ...t, lastMessageAt: message.createdAt, lastAuthorId: message.authorId, lastPreview: message.body.replace(/\s+/g, ' ').slice(0, 140) } : t,
  );
  set({
    threads: sortThreads(threads),
    messages: list ? { ...state.messages, [message.threadId]: [...list.filter((m) => m.id !== message.id), message].sort((a, b) => a.createdAt.localeCompare(b.createdAt)) } : state.messages,
  });
}

/** Starts (or stops, with no client) chat for the signed-in person: their chats, and live updates. */
export function connectPeopleChat(client: SupabaseClient | null, me: string | null): void {
  if (connection && (connection.client !== client || connection.me !== me)) {
    connection.stop();
    connection = null;
    state = OFF;
    listeners.forEach((l) => l());
  }
  if (!client || !me || connection) return;
  const channel = client
    .channel('liferos-chat')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, (payload) => takeMessage(messageOf(payload.new as Row)))
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'chat_messages' }, (payload) => {
      const id = (payload.old as Row).id;
      set({ messages: Object.fromEntries(Object.entries(state.messages).map(([t, list]) => [t, list.filter((m) => m.id !== id)])) });
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_threads' }, () => void loadThreads().catch(() => undefined))
    .subscribe();
  // What happened while the computer slept or was offline comes in when LiferOS is back.
  const onBack = () => {
    if (document.visibilityState !== 'visible') return;
    void loadThreads().catch(() => undefined);
    for (const threadId of Object.keys(state.messages)) void loadMessages(threadId).catch(() => undefined);
  };
  document.addEventListener('visibilitychange', onBack);
  window.addEventListener('online', onBack);
  connection = {
    client,
    me,
    stop: () => {
      void client.removeChannel(channel);
      document.removeEventListener('visibilitychange', onBack);
      window.removeEventListener('online', onBack);
    },
  };
  set({ status: 'loading' });
  loadThreads().catch((error: unknown) => set({ status: 'error', problem: error instanceof Error ? error.message : String(error) }));
}

/** A chat's newest messages (or, with `older`, the ones before what's loaded). */
export async function loadMessages(threadId: string, older = false): Promise<void> {
  if (!connection) return;
  const loaded = state.messages[threadId] ?? [];
  let query = connection.client.from('chat_messages').select('*').eq('thread_id', threadId).order('created_at', { ascending: false }).limit(PAGE);
  if (older && loaded[0]) query = query.lt('created_at', loaded[0].createdAt);
  const { data, error } = await query;
  if (error) throw plain(error);
  const got = (data ?? []).map(messageOf).reverse();
  const keep = older ? loaded : loaded.filter((m) => m.sending || m.failed);
  const merged = [...got, ...keep.filter((m) => !got.some((g) => g.id === m.id))].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  set({ messages: { ...state.messages, [threadId]: older ? [...got, ...loaded] : merged }, more: { ...state.more, [threadId]: got.length === PAGE } });
}

/** The chat with one other person: made the first time, found after that. */
export async function directThread(other: string): Promise<string> {
  if (!connection) throw new Error('Chat with people needs LiferOS online.');
  const id = directThreadId(connection.me, other);
  if (!state.threads.some((t) => t.id === id)) {
    const { error } = await connection.client
      .from('chat_threads')
      .upsert({ id, member_ids: [connection.me, other].sort(), created_by: connection.me }, { onConflict: 'id', ignoreDuplicates: true });
    if (error) throw plain(error);
    await loadThreads();
  }
  return id;
}

/**
 * Sends a message; it shows at once, and says so if it couldn't be sent. `id`: one chosen elsewhere (the phone's),
 * so a message sent twice is one message (the second is already there). Answers whether it's there.
 */
export async function sendMessage(threadId: string, body: string, id?: string): Promise<boolean> {
  if (!connection) return false;
  const text = body.trim();
  if (!text) return false;
  const message: ChatMessage = {
    id: id || (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`),
    threadId,
    authorId: connection.me,
    body: text.slice(0, MESSAGE_LIMIT),
    createdAt: new Date().toISOString(),
    sending: true,
  };
  takeMessage(message);
  const { error: refused } = await connection.client.from('chat_messages').insert({ id: message.id, thread_id: threadId, author_id: message.authorId, body: message.body });
  // Sent before (its answer was lost): it's there already.
  const error = refused && refused.code !== '23505' ? refused : null;
  takeMessage(error ? { ...message, sending: false, failed: plain(error).message } : { ...message, sending: false });
  if (!error) void markRead(threadId);
  return !error;
}

/** Tries a message that couldn't be sent again. */
export async function resend(message: ChatMessage): Promise<void> {
  set({ messages: { ...state.messages, [message.threadId]: (state.messages[message.threadId] ?? []).filter((m) => m.id !== message.id) } });
  await sendMessage(message.threadId, message.body, message.id);
}

export async function markRead(threadId: string): Promise<void> {
  if (!connection) return;
  const at = new Date().toISOString();
  set({ threads: state.threads.map((t) => (t.id === threadId ? { ...t, readAt: at } : t)) });
  await connection.client.from('chat_reads').upsert({ thread_id: threadId, person_id: connection.me, read_at: at }, { onConflict: 'thread_id,person_id' });
}

/** Someone else wrote after this person last read the chat. */
export const isUnread = (thread: ChatThread, me: string) => Boolean(thread.lastMessageAt && thread.lastAuthorId !== me && (!thread.readAt || thread.readAt < thread.lastMessageAt));

/** The people chat as it is now (outside React: the phone's answers). */
export const peopleChatState = (): PeopleChatState => state;

/** Listens to the people chat's changes (outside React). */
export const onPeopleChat = subscribe;

export function usePeopleChat(): PeopleChatState {
  return useSyncExternalStore(subscribe, () => state, () => state);
}

/** Keeps chat connected for the signed-in person (online), from anywhere in LiferOS. */
export function usePeopleChatConnection(client: SupabaseClient | null, me: string | null): void {
  useEffect(() => {
    connectPeopleChat(client, me);
  }, [client, me]);
}
