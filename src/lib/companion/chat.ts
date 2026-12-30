import { useEffect, useRef } from 'react';
import type { PersonId } from '../../types';
import { agentAnswering, agentChatsSeen, agentMessages, businessAgents, checkWaitingAgentChats, openAgentChat, sendToAgent, startBusiness, updateAgentChatsSeen, type AgentMessage, type ChatAgent } from '../chat/agents';
import { directThread, directThreadId, isUnread, loadMessages, markRead, onPeopleChat, peopleChatState, sendMessage, MESSAGE_LIMIT, type ChatMessage } from '../chat/people';
import { spokenPart } from '../odin/voice';
import { gifInText, isGifAddress, messageGif, searchGifs, trendingGifs, type GifItem } from '../giphy';
import { gifLibrary } from '../gifLibrary';
import { getSettings } from '../settings';
import type { CompanionJob } from './answers';
import { isCompanionHost, tellPhoneHere } from './host';
import { pictureFor } from './temple';

/**
 * Chat on LiferCompanion, as the computer's chat panel has it (src/components/chat/ChatPanel.tsx): the people in this
 * LiferOS (online only, in the online account: lib/chat/people.ts) and the agents in The Business (lib/chat/agents.ts,
 * Paperclip's Agent Chat), side by side. What the person read is kept where the panel keeps it, so the phone and the
 * computer agree on what's new. Messages from the phone carry the phone's id for them (The Business's
 * clientRequestId, the people chat's message id), so one sent twice lands once.
 *
 * While the person's LiferOS window answers the phone, it also tells the phone when an agent answers or someone
 * writes (`useChatNotices`), so the phone can say so: anything still unread, and anything a chat panel left open on the
 * computer read by itself while nobody was using LiferOS there (`useActivityMark`).
 */

/** People in this LiferOS as the phone shows them. */
export type Everyone = Record<string, { name: string; avatar?: string; color?: string; colorDark?: string; picture?: string }>;

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const AGENT_TEXT_LIMIT = 20_000;

/** A message as the phone draws it: words, a GIF from GIPHY or Tenor, and where a spoken one came from. */
function bubble(id: string, mine: boolean, body: string, at: string, extra: { from?: string | null; failed?: string; sending?: boolean } = {}) {
  const gif = gifInText(body);
  return {
    id,
    mine,
    text: gif ? gif.text : body,
    at,
    ...(gif && isGifAddress(gif.gif) ? { gif: gif.gif } : {}),
    ...(extra.from ? { from: extra.from } : {}),
    ...(extra.failed ? { failed: extra.failed } : {}),
    ...(extra.sending ? { sending: true } : {}),
  };
}

const agentBubble = (m: AgentMessage) =>
  m.body === '/new'
    ? bubble(m.id, true, 'Started a new conversation.', m.createdAt)
    : m.fromAgent
      ? bubble(m.id, false, m.body, m.createdAt)
      : bubble(m.id, true, spokenPart(m.body).text, m.createdAt, { from: spokenPart(m.body).from });

const personBubble = (me: string) => (m: ChatMessage) => bubble(m.id, m.authorId === me, m.body, m.createdAt, { failed: m.failed, sending: m.sending });

const preview = (body: string) => {
  const gif = gifInText(body);
  const words = (gif ? gif.text : spokenPart(body).text).replace(/\s+/g, ' ').trim();
  return words || (gif ? 'GIF' : '');
};

// ---- The list ----------------------------------------------------------------------------------------

async function home(me: PersonId, everyone: Everyone) {
  const chat = peopleChatState();
  const others = Object.entries(everyone).filter(([id]) => id !== me);
  const people =
    chat.status === 'off'
      ? { online: false, note: 'Chat with people works once LiferOS is online (Settings → Online setup on your computer).', list: [] }
      : chat.status === 'error'
        ? { online: true, note: chat.problem ?? 'Chat couldn’t be loaded.', list: [] }
        : {
            online: true,
            ...(others.length ? {} : { note: 'Nobody else is here yet. Invite people in Settings → People on your computer.' }),
            list: others
              .map(([id, p]) => {
                const thread = chat.threads.find((t) => t.id === directThreadId(me, id));
                return {
                  id,
                  name: p.name,
                  avatar: p.avatar ?? '',
                  color: p.color ?? '',
                  colorDark: p.colorDark ?? '',
                  // Their photo's fingerprint: the phone asks for a photo it doesn't have (today/picture).
                  pictureId: pictureFor(p.picture, null).pictureId,
                  preview: thread?.lastPreview ? `${thread.lastAuthorId === me ? 'You: ' : ''}${preview(thread.lastPreview)}` : '',
                  at: thread?.lastMessageAt ?? '',
                  unread: thread ? isUnread(thread, me) : false,
                };
              })
              .sort((a, b) => b.at.localeCompare(a.at)),
          };
  const seen = agentChatsSeen(me).chats;
  const found = await businessAgents().catch(() => ({ kind: 'none' }) as const);
  const business =
    found.kind !== 'ready'
      ? { state: found.kind }
      : {
          state: 'ready',
          agents: found.agents.map((a: ChatAgent) => {
            const mine = seen[a.id];
            return {
              id: a.id,
              name: a.name,
              title: a.title,
              companyId: a.companyId,
              companyName: a.companyName,
              // Its organization's lead (listed first).
              lead: Boolean(a.lead),
              waiting: Boolean(mine?.waiting),
              unread: Boolean(mine?.answeredAt && mine.answeredAt > mine.seenAt),
              at: mine?.answeredAt ?? mine?.seenAt ?? '',
            };
          }),
        };
  return { people, business, gifs: Boolean(getSettings().giphyApiKey?.trim()) };
}

// ---- An agent ----------------------------------------------------------------------------------------

/** The chat with an agent (made the first time), read now: its messages, and whether the agent is answering. */
async function agentChat(me: PersonId, a: Record<string, unknown>) {
  const agentId = text(a.agent, 120);
  const companyId = text(a.companyId, 120);
  if (!agentId || !companyId) throw new Error('Which agent wasn’t said.');
  let issueId = agentChatsSeen(me).chats[agentId]?.issueId;
  if (!issueId) issueId = await openAgentChat({ id: agentId, companyId });
  const [messages, answering] = await Promise.all([agentMessages(issueId, 100), agentAnswering(issueId)]);
  // On screen on the phone: read, and no longer waiting once it's answered (as the panel does).
  updateAgentChatsSeen(me, (s) => ({ chats: { ...s.chats, [agentId]: { ...s.chats[agentId], issueId: issueId!, companyId, seenAt: new Date().toISOString(), waiting: answering ? (s.chats[agentId]?.waiting ?? false) : false } } }));
  return { issueId, answering, messages: messages.map(agentBubble) };
}

async function sendAgent(me: PersonId, a: Record<string, unknown>) {
  const agentId = text(a.agent, 120);
  const companyId = text(a.companyId, 120);
  const words = text(a.text, AGENT_TEXT_LIMIT).trim();
  if (!words) throw new Error('The message is empty.');
  let issueId = agentChatsSeen(me).chats[agentId]?.issueId;
  if (!issueId) issueId = await openAgentChat({ id: agentId, companyId });
  // The phone's id for it is The Business's own retry id (a UUID, as it requires): sent twice, it's one message.
  await sendToAgent(issueId, words, await uuidFor(text(a.opId, 80) || `${Date.now()}`));
  updateAgentChatsSeen(me, (s) => ({ chats: { ...s.chats, [agentId]: { ...s.chats[agentId], issueId: issueId!, companyId, seenAt: new Date().toISOString(), waiting: true } } }));
  const messages = await agentMessages(issueId, 100);
  return { issueId, answering: true, messages: messages.map(agentBubble) };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The same UUID for the same id from the phone (a UUID stays as it is). */
export async function uuidFor(seed: string): Promise<string> {
  if (UUID.test(seed)) return seed.toLowerCase();
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`liferos-phone:${seed}`))).slice(0, 16);
  hash[6] = (hash[6]! & 0x0f) | 0x40;
  hash[8] = (hash[8]! & 0x3f) | 0x80;
  const hex = [...hash].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

// ---- A person ----------------------------------------------------------------------------------------

function peopleReady() {
  const chat = peopleChatState();
  if (chat.status === 'off') throw new Error('Chat with people works once LiferOS is online.');
  if (chat.status === 'error') throw new Error(chat.problem ?? 'Chat couldn’t be loaded.');
}

async function personChat(me: PersonId, a: Record<string, unknown>) {
  peopleReady();
  const other = text(a.person, 120);
  if (!other || other === me) throw new Error('Who to chat with wasn’t said.');
  const threadId = await directThread(other);
  await loadMessages(threadId, a.older === true);
  await markRead(threadId);
  const chat = peopleChatState();
  return { threadId, more: Boolean(chat.more[threadId]), messages: (chat.messages[threadId] ?? []).map(personBubble(me)) };
}

async function sendPerson(me: PersonId, a: Record<string, unknown>) {
  peopleReady();
  const other = text(a.person, 120);
  const words = text(a.text, MESSAGE_LIMIT + 400).trim();
  if (!words) throw new Error('The message is empty.');
  if (words.length > MESSAGE_LIMIT) throw new Error(`A message can be at most ${MESSAGE_LIMIT.toLocaleString()} characters.`);
  const threadId = await directThread(other);
  const id = `phone-${text(a.opId, 80) || Date.now().toString(36)}`;
  const sent = await sendMessage(threadId, words, id);
  const chat = peopleChatState();
  const failed = (chat.messages[threadId] ?? []).find((m) => m.id === id)?.failed;
  if (!sent) throw new Error(failed ?? 'The message couldn’t be sent.');
  await loadMessages(threadId).catch(() => undefined);
  return { threadId, messages: (peopleChatState().messages[threadId] ?? []).map(personBubble(me)) };
}

// ---- GIFs (people chats) -----------------------------------------------------------------------------

const gifLine = (g: GifItem) => {
  const m = messageGif(g);
  return { id: g.id, title: g.title, shown: m.shown, link: m.link };
};

/** GIFs for the phone: the person's library (saved, then recent) and GIPHY's trending, or a search (people chats, Crew's comments). */
export async function gifs(a: Record<string, unknown>) {
  const query = text(a.query, 100).trim();
  const keyed = Boolean(getSettings().giphyApiKey?.trim());
  if (query) {
    if (!keyed) return { noKey: true, items: [] };
    const page = await searchGifs(query);
    return { giphy: true, items: page.items.map(gifLine) };
  }
  // Nothing typed: the person's own library first (saved, then recent), then what's trending on GIPHY.
  const library = gifLibrary();
  const mine = [...library.saved, ...library.recent.filter((r) => !library.saved.some((s) => s.id === r.id))].slice(0, 24).map(gifLine);
  const trending = keyed ? (await trendingGifs().catch(() => ({ items: [] as GifItem[] }))).items.map(gifLine) : [];
  return { giphy: trending.length > 0, noKey: !keyed, items: [...mine, ...trending.filter((t) => !mine.some((m) => m.id === t.id))].slice(0, 48) };
}

/** One of chat's questions or changes from the phone (undefined: not one of these). */
export async function answerChat(job: CompanionJob, me: PersonId, everyone: Everyone): Promise<unknown> {
  const a = job.args;
  switch (job.op) {
    case 'home':
      return home(me, everyone);
    case 'agent':
      return agentChat(me, a);
    case 'agent-send':
      return sendAgent(me, a);
    case 'business-start':
      await startBusiness();
      return { starting: true };
    case 'person':
      return personChat(me, a);
    case 'person-send':
      return sendPerson(me, a);
    case 'gifs':
      return gifs(a);
    default:
      return undefined;
  }
}

export const CHAT_OPS = new Set(['home', 'agent', 'agent-send', 'business-start', 'person', 'person-send', 'gifs']);

// ---- Telling the phone ---------------------------------------------------------------------------------

interface Notice {
  /** One notification per conversation on the phone. */
  key: string;
  kind: 'agent' | 'person';
  /** The agent's or the person's id (with the agent's organization). */
  id: string;
  companyId?: string;
  title: string;
  text: string;
  at: string;
}

async function tellPhone(personId: string, notes: Notice[]) {
  if (!notes.length) return;
  // Inside LiferCompanion (its own LiferOS, with the computer off): straight to the phone.
  if (tellPhoneHere(notes)) return;
  await fetch('/api/liferos/relay/companion-notify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ person: personId, notes }) }).catch(() => undefined);
}

// ---- Someone at the computer ----------------------------------------------------------------------------

const ACTIVE_KEY = 'liferos.activeAt';
/** Someone who used LiferOS on the computer this recently is there, reading what comes in. */
const AWAY_AFTER_MS = 2 * 60_000;

/** When someone last used LiferOS on this computer (typed, clicked, moved the pointer, scrolled), in any window. */
function lastActive(): number {
  try {
    return Number(localStorage.getItem(ACTIVE_KEY)) || 0;
  } catch {
    return 0;
  }
}

const atComputer = () => Date.now() - lastActive() < AWAY_AFTER_MS;

/** On the phone's own LiferOS, news waiting when it opens is told back this far (older unread isn't news any more). */
export const FIRST_LOOK_MS = 3 * 24 * 3_600_000;

/**
 * In every window: notes when the person uses LiferOS (at most every 20 s), so the window that tells the phone knows
 * whether a chat left open on the computer was read by someone there or only on screen while they were away.
 */
export function useActivityMark(on: boolean): void {
  useEffect(() => {
    if (!on) return;
    let marked = 0;
    const mark = () => {
      if (document.visibilityState !== 'visible' || Date.now() - marked < 20_000) return;
      marked = Date.now();
      try {
        localStorage.setItem(ACTIVE_KEY, String(marked));
      } catch {
        // without storage, the phone is told about everything
      }
    };
    const events = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const;
    events.forEach((e) => window.addEventListener(e, mark, { passive: true }));
    return () => events.forEach((e) => window.removeEventListener(e, mark));
  }, [on]);
}

/**
 * In the window that answers the phone: what's new in chat goes to the phone as it arrives. An agent's answer to a
 * chat that was waiting for one, and a message from someone, are news unless they were read on the computer by
 * someone using LiferOS there (a chat panel left open reads them by itself; that doesn't count while nobody's
 * there). A conversation open on the phone isn't announced there (the phone knows). Agent chats waiting for an
 * answer are checked every 20 s here even while LiferOS is hidden (the panel checks only while it's on screen).
 */
export function useChatNotices(me: PersonId, everyone: Everyone, on: boolean): void {
  const everyoneRef = useRef(everyone);
  everyoneRef.current = everyone;

  useEffect(() => {
    if (!on) return;
    let stopped = false;
    let names = new Map<string, string>();
    let namesAt = 0;
    const agentName = async (agentId: string) => {
      if (Date.now() - namesAt > 10 * 60_000 || !names.has(agentId)) {
        const found = await businessAgents().catch(() => null);
        if (found?.kind === 'ready') names = new Map(found.agents.map((x) => [x.id, x.name]));
        namesAt = Date.now();
      }
      return names.get(agentId) ?? 'An agent in The Business';
    };

    // Agents: a chat that was waiting and isn't any more was answered (heard by the background check, the panel, or
    // the phone); so is one whose answer came in unread.
    type Was = { waiting: boolean; answeredAt: string; seenAt: string };
    const snapshot = () => new Map<string, Was>(Object.entries(agentChatsSeen(me).chats).map(([id, c]) => [id, { waiting: Boolean(c.waiting), answeredAt: c.answeredAt ?? '', seenAt: c.seenAt ?? '' }]));
    let before = snapshot();
    const told = new Set<string>();
    const onAgents = async () => {
      const chats = agentChatsSeen(me).chats;
      const was = before;
      before = snapshot();
      const notes: Notice[] = [];
      for (const [agentId, c] of Object.entries(chats)) {
        const p = was.get(agentId);
        if (!p) continue;
        const answered = (p.waiting && !c.waiting) || Boolean(c.answeredAt && c.answeredAt > p.answeredAt);
        if (!answered) continue;
        const unread = Boolean(c.answeredAt && c.answeredAt > c.seenAt);
        // Read on the computer by someone there: not news for the phone.
        if (!unread && atComputer()) continue;
        const last = await agentMessages(c.issueId, 5).catch(() => [] as AgentMessage[]);
        const answer = [...last].reverse().find((m) => m.fromAgent);
        // Only an answer that came after the question (a run that ended without one isn't news).
        if (!answer || answer.createdAt <= p.seenAt || told.has(answer.id)) continue;
        told.add(answer.id);
        notes.push({ key: `agent:${agentId}`, kind: 'agent', id: agentId, companyId: c.companyId, title: await agentName(agentId), text: preview(answer.body).slice(0, 300), at: answer.createdAt });
      }
      if (!stopped) await tellPhone(me, notes);
    };
    const agentsChanged = () => void onAgents();
    window.addEventListener('liferos:agent-chats', agentsChanged);
    const timer = window.setInterval(() => document.visibilityState !== 'visible' && void checkWaitingAgentChats(me), 20_000);

    // People: a new message from someone else, still unread a moment later (the panel open on it reads it).
    // LiferCompanion's own LiferOS opens now and then to tell what came while nothing was open (NewsJob.kt), so there
    // a chat seen for the first time is news when it's unread and recent; the phone shows each message once.
    const here = isCompanionHost();
    const lastAt = new Map(here ? [] : peopleChatState().threads.map((t) => [t.id, t.lastMessageAt ?? '']));
    const pending = new Map<string, number>();
    const tellsUnread = () => {
      for (const t of peopleChatState().threads) {
        const was = lastAt.get(t.id);
        lastAt.set(t.id, t.lastMessageAt ?? '');
        if (!t.lastMessageAt || t.lastAuthorId === me) continue;
        if (was === undefined) {
          // A chat seen for the first time isn't news (it was loaded, not written), except as said above.
          if (!here || !isUnread(t, me) || Date.now() - Date.parse(t.lastMessageAt) > FIRST_LOOK_MS) continue;
        } else if (t.lastMessageAt <= was) continue;
        window.clearTimeout(pending.get(t.id));
        pending.set(
          t.id,
          window.setTimeout(() => {
            const now = peopleChatState().threads.find((x) => x.id === t.id);
            // Still unread, or read by a chat panel left open while nobody was at the computer (on the phone's own
            // LiferOS, read anywhere is read).
            if (!now || now.lastAuthorId === me || stopped || (!isUnread(now, me) && (here || atComputer()))) return;
            const author = now.lastAuthorId ?? '';
            void tellPhone(me, [{ key: `person:${t.id}`, kind: 'person', id: author, title: everyoneRef.current[author]?.name ?? 'Someone', text: preview(now.lastPreview).slice(0, 300), at: now.lastMessageAt ?? new Date().toISOString() }]);
          }, 3000),
        );
      }
    };
    const offPeople = onPeopleChat(tellsUnread);
    if (here) tellsUnread();
    return () => {
      stopped = true;
      window.removeEventListener('liferos:agent-chats', agentsChanged);
      window.clearInterval(timer);
      offPeople();
      pending.forEach((t) => window.clearTimeout(t));
    };
  }, [me, on]);
}
