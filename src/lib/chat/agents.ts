import { useSyncExternalStore } from 'react';
import type { PersonId } from '../../types';
import { businessStatus } from '../business';

/**
 * Chat with the agents in The Business (Paperclip, desktop only), through
 * Paperclip's own Agent Chat: a chat is a conversation task assigned to the
 * agent (POST /api/companies/:id/chats/:agent), your messages and its
 * answers are the task's comments, and the task says whether the agent is
 * answering ("active") or waiting for you. LiferOS switches Agent Chat on in
 * The Business the first time it's used (an experimental setting there).
 * What this person last saw of each chat is kept on this device.
 */

export interface ChatAgent {
  id: string;
  name: string;
  title: string;
  companyId: string;
  companyName: string;
  /** The organization's logo in The Business (its address there), when it has one. */
  companyLogo?: string | null;
  /** The organization's task prefix (ACQA in ACQA-29), so its messages link task numbers. */
  companyPrefix?: string;
  status: string;
  /** It leads its organization (its CEO, or the agent nobody reports to): the one the person talks to. */
  lead?: boolean;
}

export interface AgentMessage {
  id: string;
  fromAgent: boolean;
  body: string;
  createdAt: string;
  sending?: boolean;
  failed?: string;
}

export type BusinessAgents = { kind: 'none' } | { kind: 'stopped' } | { kind: 'ready'; agents: ChatAgent[] };

/** Starts The Business (it takes about half a minute the first time). */
export async function startBusiness(): Promise<void> {
  await fetch('/api/liferos/paperclip/status').catch(() => undefined);
}

async function json<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error((body as { error?: string } | null)?.error ?? `The Business answered ${response.status}.`);
  return body as T;
}

interface PaperclipAgent {
  id: string;
  name: string;
  title?: string | null;
  status: string;
  role?: string | null;
  reportsTo?: string | null;
  metadata?: { liferos?: string } | null;
}

/**
 * The agents of every active organization, or why there are none to chat with (never starts The Business). Each
 * organization's lead comes first: its CEO, or else the agent nobody reports to (LiferOS's own agents never lead).
 */
export async function businessAgents(): Promise<BusinessAgents> {
  const status = await businessStatus();
  if (!status) return { kind: 'none' };
  if (!status.running) return { kind: 'stopped' };
  const companies = (await json<{ id: string; name: string; status: string; logoUrl?: string | null; issuePrefix?: string }[]>(await fetch('/api/companies'))).filter((c) => c.status !== 'archived');
  const agents: ChatAgent[] = [];
  for (const company of companies) {
    const list = (await json<PaperclipAgent[]>(await fetch(`/api/companies/${company.id}/agents`)).catch(() => [])).filter((a) => a.status !== 'terminated' && a.status !== 'pending_approval');
    const own = list.filter((a) => !a.metadata?.liferos);
    const lead = own.find((a) => a.role === 'ceo') ?? own.find((a) => !a.reportsTo);
    for (const a of [...list.filter((x) => x === lead), ...list.filter((x) => x !== lead)]) {
      agents.push({ id: a.id, name: a.name, title: a.title ?? '', companyId: company.id, companyName: company.name, companyLogo: company.logoUrl ?? null, companyPrefix: company.issuePrefix, status: a.status, lead: a === lead });
    }
  }
  return { kind: 'ready', agents };
}

/** Agent Chat is an experimental setting in The Business: switched on here when it's off. */
async function ensureAgentChat(): Promise<void> {
  const settings = await json<{ enableAgentChat?: boolean }>(await fetch('/api/instance/settings/experimental'));
  if (settings.enableAgentChat) return;
  await json(await fetch('/api/instance/settings/experimental', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ enableAgentChat: true }) }));
}

/** The chat with an agent (made the first time). Answers the conversation task's id. */
export async function openAgentChat(agent: Pick<ChatAgent, 'id' | 'companyId'>): Promise<string> {
  await ensureAgentChat();
  const issue = await json<{ id: string } | null>(await fetch(`/api/companies/${agent.companyId}/chats/${agent.id}`, { method: 'POST' }));
  if (!issue?.id) throw new Error('The Business didn’t open the chat.');
  return issue.id;
}

type Comment = { id: string; body: string; authorType?: string; authorAgentId?: string | null; createdAt: string; deletedAt?: string | null };

/** The chat's messages, oldest first: its newest `limit` (a long chat's latest part). */
export async function agentMessages(issueId: string, limit = 200): Promise<AgentMessage[]> {
  const comments = await json<Comment[]>(await fetch(`/api/issues/${issueId}/comments?order=desc&limit=${limit}`));
  return comments
    .slice()
    .reverse()
    .filter((c) => !c.deletedAt && c.body?.trim())
    .map((c) => ({ id: c.id, fromAgent: c.authorType === 'agent' || Boolean(c.authorAgentId), body: c.body, createdAt: c.createdAt }));
}

/** Whether the agent is answering now. */
export async function agentAnswering(issueId: string): Promise<boolean> {
  const issue = await json<{ conversationState?: string | null; status?: string }>(await fetch(`/api/issues/${issueId}`));
  return issue.conversationState === 'active';
}

/** `clientRequestId`: the same id for the same message (the phone's), so a message sent twice lands once. */
export async function sendToAgent(issueId: string, body: string, requestId?: string): Promise<void> {
  const clientRequestId = requestId || (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);
  await json(await fetch(`/api/issues/${issueId}/comments`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ body, clientRequestId }) }));
}

// ---- What this person last saw, and chats waiting for an answer (on this device) ----

interface Seen {
  /** By agent: its chat, and when this person last read it. */
  chats: Record<string, { issueId: string; companyId: string; seenAt: string; waiting?: boolean; answeredAt?: string }>;
}

const keyFor = (personId: PersonId) => `liferos.chat.agents.v1.${personId}`;
const EVENT = 'liferos:agent-chats';
const cache = new Map<string, Seen>();

export function agentChatsSeen(personId: PersonId): Seen {
  const hit = cache.get(personId);
  if (hit) return hit;
  let seen: Seen = { chats: {} };
  try {
    seen = { chats: {}, ...(JSON.parse(localStorage.getItem(keyFor(personId)) || '{}') as Partial<Seen>) };
  } catch {
    // not readable: start empty
  }
  cache.set(personId, seen);
  return seen;
}

export function updateAgentChatsSeen(personId: PersonId, change: (seen: Seen) => Seen): void {
  const next = change(agentChatsSeen(personId));
  cache.set(personId, next);
  try {
    localStorage.setItem(keyFor(personId), JSON.stringify(next));
  } catch {
    // kept until the page closes
  }
  window.dispatchEvent(new Event(EVENT));
}

// Another window read a chat or heard an answer: this one's copy is read again, and its screens hear about it.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (!e.key?.startsWith('liferos.chat.agents.v1.')) return;
    cache.delete(e.key.slice('liferos.chat.agents.v1.'.length));
    window.dispatchEvent(new Event(EVENT));
  });
}

export function useAgentChatsSeen(personId: PersonId): Seen {
  return useSyncExternalStore(
    (l) => {
      window.addEventListener(EVENT, l);
      return () => window.removeEventListener(EVENT, l);
    },
    () => agentChatsSeen(personId),
    () => agentChatsSeen(personId),
  );
}

/** Agent chats with an answer this person hasn't read. */
export const unreadAgentChats = (seen: Seen) => Object.values(seen.chats).filter((c) => c.answeredAt && c.answeredAt > c.seenAt).length;

/**
 * Chats waiting for an agent's answer, checked every 15 seconds while LiferOS
 * is open (the chat itself checks more often while it's on screen): an answer
 * that arrives is counted as unread.
 */
export async function checkWaitingAgentChats(personId: PersonId): Promise<void> {
  const waiting = Object.entries(agentChatsSeen(personId).chats).filter(([, c]) => c.waiting);
  for (const [agentId, chat] of waiting) {
    try {
      const [messages, answering] = await Promise.all([agentMessages(chat.issueId), agentAnswering(chat.issueId)]);
      const answer = [...messages].reverse().find((m) => m.fromAgent);
      if (!answering && answer && answer.createdAt > chat.seenAt) {
        updateAgentChatsSeen(personId, (s) => ({ chats: { ...s.chats, [agentId]: { ...s.chats[agentId]!, waiting: false, answeredAt: answer.createdAt } } }));
      }
    } catch {
      // The Business is closed: tried again later
    }
  }
}
