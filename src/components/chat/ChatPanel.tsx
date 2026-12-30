import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Bot, ChevronLeft, ChevronRight, MessageCircle, Play, RotateCcw, SendHorizontal, X } from 'lucide-react';
import { usePeople, type Person } from '../../lib/people';
import { useAnimatedPresence } from '../../lib/motion';
import { confirmAction } from '../../lib/confirm';
import { chatWith, closeChat, toggleChat, useChatPanel, type ChatTarget } from '../../lib/chat/panel';
import { spokenPart } from '../../lib/odin/voice';
import {
  directThread,
  directThreadId,
  isUnread,
  loadMessages,
  markRead,
  MESSAGE_LIMIT,
  resend,
  sendMessage,
  usePeopleChat,
  usePeopleChatConnection,
  type ChatMessage,
} from '../../lib/chat/people';
import {
  agentAnswering,
  agentChatsSeen,
  agentMessages,
  businessAgents,
  checkWaitingAgentChats,
  openAgentChat,
  sendToAgent,
  startBusiness,
  unreadAgentChats,
  updateAgentChatsSeen,
  useAgentChatsSeen,
  type AgentMessage,
  type BusinessAgents,
  type ChatAgent,
} from '../../lib/chat/agents';
import { openSettings } from '../../lib/settings';
import { gifInText, gifOnScreen, messageGif, type GifItem } from '../../lib/giphy';
import { insertAtCursor } from '../../lib/emoji';
import { EmojiButton } from '../emoji/EmojiPicker';
import { GifPickerDialog } from '../gifs/GifPickerDialog';
import { ChatMarkdown } from './ChatMarkdown';
import { DesktopOnlyNote } from '../download/DesktopOnly';
import { Spot } from '../illustrations/Spot';
import './chat.css';

/**
 * The chat that pops open from anywhere in LiferOS (the toolbar's chat
 * button): conversations with the other people in this LiferOS (online, in
 * the online account: lib/chat/people.ts) and with the agents in The
 * Business (desktop: lib/chat/agents.ts), side by side.
 */

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const dayOf = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 864e5);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
};

const URL_PATTERN = /(https?:\/\/[^\s<>"')\]]+)/g;

/** A message's text: line breaks kept, web addresses as links, **bold** and `code` as they read; a GIPHY GIF's link at the end shows as the GIF. */
const RichText: React.FC<{ text: string }> = ({ text: body }) => {
  const gif = gifInText(body);
  const text = gif ? gif.text : body;
  const parts = text.split(URL_PATTERN);
  return (
    <>
      {gif && <img className="chat-bubble__gif" src={gifOnScreen(gif.gif)} alt="GIF" loading="lazy" />}
      {parts.map((part, i) => {
        if (i % 2 === 1) {
          return (
            <a key={i} href={part} target="_blank" rel="noreferrer noopener">
              {part}
            </a>
          );
        }
        return part.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g).map((bit, j) => {
          if (/^\*\*[^*]+\*\*$/.test(bit)) return <strong key={`${i}-${j}`}>{bit.slice(2, -2)}</strong>;
          if (/^`[^`]+`$/.test(bit)) return <code key={`${i}-${j}`}>{bit.slice(1, -1)}</code>;
          return <React.Fragment key={`${i}-${j}`}>{bit.replace(/^#{1,6}\s+/gm, '')}</React.Fragment>;
        });
      })}
    </>
  );
};

type Bubble = {
  id: string;
  mine: boolean;
  body: string;
  createdAt: string;
  sending?: boolean;
  failed?: string;
  onRetry?: () => void;
  from?: 'odin' | 'journal' | null;
  /** Drawn as Markdown, as The Company draws it (agent chats), with these organizations' task numbers linked. */
  markdown?: { prefixes: string[] };
};

/** The messages, oldest at the top, with a line for each day; kept scrolled to the newest. */
const Messages: React.FC<{ bubbles: Bubble[]; empty: string; typing?: string | null; onOlder?: () => void }> = ({ bubbles, empty, typing, onOlder }) => {
  const end = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [bubbles.length, typing]);
  if (bubbles.length === 0 && !typing) return <p className="chat-empty">{empty}</p>;
  let lastDay = '';
  return (
    <div className="chat-messages" role="log" aria-live="polite">
      {onOlder && (
        <button type="button" className="chat-older" onClick={onOlder}>
          Earlier messages
        </button>
      )}
      {bubbles.map((b) => {
        const day = dayOf(b.createdAt);
        const showDay = day !== lastDay;
        lastDay = day;
        return (
          <React.Fragment key={b.id}>
            {showDay && <div className="chat-day">{day}</div>}
            <div className="chat-bubble" data-mine={b.mine ? '' : undefined} data-failed={b.failed ? '' : undefined} data-md={b.markdown ? '' : undefined}>
              <div className="chat-bubble__text">{b.markdown ? <ChatMarkdown text={b.body} prefixes={b.markdown.prefixes} /> : <RichText text={b.body} />}</div>
              <span className="chat-bubble__time">
                {b.sending ? 'Sending…' : b.failed ? (
                  <>
                    Not sent: {b.failed}{' '}
                    {b.onRetry && (
                      <button type="button" className="chat-retry" onClick={b.onRetry}>
                        Try again
                      </button>
                    )}
                  </>
                ) : (
                  `${timeOf(b.createdAt)}${b.from === 'odin' ? ' · Said in Odin' : b.from === 'journal' ? ' · In your journal' : ''}`
                )}
              </span>
            </div>
          </React.Fragment>
        );
      })}
      {typing && (
        <div className="chat-bubble chat-bubble--typing" aria-label={`${typing} is answering`}>
          <span className="chat-typing" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
          <span className="chat-bubble__time">{typing} is answering…</span>
        </div>
      )}
      <div ref={end} />
    </div>
  );
};

/** Where you write: Enter sends, Shift+Enter starts a new line. With `gifs`, a GIF goes along as its link. */
const Composer: React.FC<{ onSend: (text: string) => void; disabled?: string | null; placeholder: string; gifs?: boolean; personId?: string }> = ({
  onSend,
  disabled,
  placeholder,
  gifs,
  personId,
}) => {
  const [text, setText] = useState('');
  const [gif, setGif] = useState<GifItem | null>(null);
  const [pickingGif, setPickingGif] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(140, el.scrollHeight)}px`;
  }, [text]);
  const send = () => {
    if ((!text.trim() && !gif) || disabled) return;
    onSend(gif ? [text.trim(), messageGif(gif).link].filter(Boolean).join('\n') : text);
    setText('');
    setGif(null);
  };
  const addEmoji = (emoji: string) => {
    const next = insertAtCursor(box.current, text, emoji);
    setText(next.value);
    requestAnimationFrame(() => box.current?.setSelectionRange(next.caret, next.caret));
  };
  return (
    <form
      className="chat-composer"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      {gif && (
        <div className="chat-composer__gif">
          <img src={gif.previewUrl} alt={gif.title} />
          <button type="button" className="crm-icon-btn" onClick={() => setGif(null)} aria-label="Remove the GIF" title="Remove the GIF">
            <X size={14} />
          </button>
        </div>
      )}
      <EmojiButton className="chat-composer__extra" onPick={addEmoji} returnFocus={box} disabled={Boolean(disabled)} />
      {gifs && (
        <button type="button" className="chat-composer__extra chat-composer__gif-btn" onClick={() => setPickingGif(true)} disabled={Boolean(disabled)} aria-label="GIF" title="GIF">
          GIF
        </button>
      )}
      <textarea
        ref={box}
        className="chat-composer__input"
        rows={1}
        value={text}
        maxLength={MESSAGE_LIMIT}
        placeholder={disabled ?? placeholder}
        disabled={Boolean(disabled)}
        aria-label="Message"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            send();
          }
        }}
      />
      <button type="submit" className="chat-composer__send" disabled={(!text.trim() && !gif) || Boolean(disabled)} aria-label="Send" title="Send (Enter)">
        <SendHorizontal size={15} />
      </button>
      {gifs && (
        <GifPickerDialog
          open={pickingGif}
          onClose={() => {
            setPickingGif(false);
            requestAnimationFrame(() => box.current?.focus());
          }}
          onPick={setGif}
          purpose="message"
          currentUserId={personId}
        />
      )}
    </form>
  );
};

/** Each organization's own colour (in the order The Business lists them), for its badge when it has no logo. */
const ORG_TONES = ['blue', 'emerald', 'amber', 'rose', 'cyan', 'purple'];
const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '·';

/** An organization's badge: its logo from The Business, or its initials in its own colour. */
const OrgBadge: React.FC<{ name: string; logo?: string | null; tone: string; small?: boolean }> = ({ name, logo, tone, small }) => {
  const [broken, setBroken] = useState(false);
  return (
    <span className="chat-avatar chat-org" data-tone={tone} data-small={small ? '' : undefined} aria-hidden="true">
      {logo && !broken ? <img src={logo} alt="" onError={() => setBroken(true)} /> : initialsOf(name)}
    </span>
  );
};

const Avatar: React.FC<{ person?: Person; agent?: ChatAgent | true; tone?: string }> = ({ person, agent, tone }) =>
  agent && agent !== true && agent.lead ? (
    // An organization's lead wears its organization's badge, so it's easy to find.
    <OrgBadge name={agent.companyName} logo={agent.companyLogo} tone={tone ?? ORG_TONES[0]!} />
  ) : agent ? (
    <span className="chat-avatar chat-avatar--agent" aria-hidden="true">
      <Bot size={14} />
    </span>
  ) : (
    <span className="person-avatar chat-avatar" data-person={person?.id} aria-hidden="true">
      {person?.avatar}
    </span>
  );

/** Which organizations this person keeps open in the chat list (on this device); the rest show only their lead. */
const openKey = (personId: string) => `liferos.chat.organizations.v1.${personId}`;
function readOpen(personId: string): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(openKey(personId)) ?? '[]') as unknown;
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
function writeOpen(personId: string, ids: string[]) {
  try {
    localStorage.setItem(openKey(personId), JSON.stringify(ids));
  } catch {
    // no storage: open for this visit only
  }
}

// ---- A chat with a person -----------------------------------------------------------

const PersonChat: React.FC<{ person: Person }> = ({ person }) => {
  const { me } = usePeople();
  const chat = usePeopleChat();
  const threadId = directThreadId(me.id, person.id);
  const [problem, setProblem] = useState<string | null>(null);
  const messages = chat.messages[threadId];

  useEffect(() => {
    let alive = true;
    setProblem(null);
    directThread(person.id)
      .then((id) => loadMessages(id))
      .then(() => markRead(threadId))
      .catch((error: unknown) => alive && setProblem(error instanceof Error ? error.message : String(error)));
    return () => {
      alive = false;
    };
  }, [person.id, threadId]);

  // New messages while it's open are read.
  const last = messages?.[messages.length - 1];
  useEffect(() => {
    if (last && last.authorId !== me.id) void markRead(threadId);
  }, [last?.id, last, me.id, threadId]);

  const bubbles: Bubble[] = (messages ?? []).map((m: ChatMessage) => ({
    id: m.id,
    mine: m.authorId === me.id,
    body: m.body,
    createdAt: m.createdAt,
    sending: m.sending,
    failed: m.failed,
    onRetry: m.failed ? () => void resend(m) : undefined,
  }));

  return (
    <>
      <header className="chat-main__head">
        <Avatar person={person} />
        <div className="chat-main__who">
          <strong>{person.name}</strong>
          <span>{[person.role, person.title].filter(Boolean).join(' · ') || 'In this LiferOS'}</span>
        </div>
      </header>
      {problem && (
        <p className="chat-problem" role="alert">
          <AlertTriangle size={13} /> {problem}
        </p>
      )}
      {messages === undefined && !problem ? (
        <p className="chat-empty">Opening the chat…</p>
      ) : (
        <Messages bubbles={bubbles} empty={`No messages yet. Say hi to ${person.name.split(' ')[0]}.`} onOlder={chat.more[threadId] ? () => void loadMessages(threadId, true) : undefined} />
      )}
      <Composer
        onSend={(text) => void sendMessage(threadId, text)}
        disabled={problem && !messages ? 'The chat couldn’t be opened.' : null}
        placeholder={`Message ${person.name.split(' ')[0]}`}
        gifs
        personId={me.id}
      />
    </>
  );
};

// ---- A chat with an agent -------------------------------------------------------------

const AgentChat: React.FC<{ agent: ChatAgent; tone?: string }> = ({ agent, tone }) => {
  const { me } = usePeople();
  const [issueId, setIssueId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AgentMessage[] | null>(null);
  const [answering, setAnswering] = useState(false);
  const [pending, setPending] = useState<AgentMessage[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  // What's on screen, for telling a new answer from one already seen.
  const shown = useRef<AgentMessage[] | null>(null);
  shown.current = messages;

  const seen = () =>
    updateAgentChatsSeen(me.id, (s) => ({ chats: { ...s.chats, [agent.id]: { ...s.chats[agent.id], issueId: issueId ?? s.chats[agent.id]?.issueId ?? '', companyId: agent.companyId, seenAt: new Date().toISOString() } } }));

  useEffect(() => {
    let alive = true;
    setIssueId(null);
    setMessages(null);
    setProblem(null);
    openAgentChat(agent)
      .then(async (id) => {
        if (!alive) return;
        setIssueId(id);
        updateAgentChatsSeen(me.id, (s) => ({ chats: { ...s.chats, [agent.id]: { ...s.chats[agent.id], issueId: id, companyId: agent.companyId, seenAt: new Date().toISOString() } } }));
        const [list, busy] = await Promise.all([agentMessages(id), agentAnswering(id)]);
        if (!alive) return;
        setMessages(list);
        setAnswering(busy);
      })
      .catch((error: unknown) => alive && setProblem(error instanceof Error ? error.message : String(error)));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agent.id, agent.companyId, me.id]);

  // While it's on screen, the answer is looked for every few seconds.
  useEffect(() => {
    if (!issueId) return;
    let alive = true;
    const poll = async () => {
      try {
        const [list, busy] = await Promise.all([agentMessages(issueId), agentAnswering(issueId)]);
        if (!alive) return;
        const before = shown.current;
        if (before && list.length > before.length && list[list.length - 1]?.fromAgent) seen();
        setMessages(list);
        setAnswering(busy);
        // Answered while it's on screen: it's read, and no longer waiting.
        if (!busy && agentChatsSeen(me.id).chats[agent.id]?.waiting) {
          updateAgentChatsSeen(me.id, (s) => ({ chats: { ...s.chats, [agent.id]: { ...s.chats[agent.id]!, waiting: false, seenAt: new Date().toISOString() } } }));
        }
        setPending((p) => p.filter((m) => m.failed || !list.some((l) => !l.fromAgent && l.body.trim() === m.body.trim())));
      } catch {
        // The Business is busy or closed for a moment: tried again shortly
      }
    };
    const timer = window.setInterval(() => void poll(), answering ? 2500 : 6000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [issueId, answering]);

  const send = async (text: string) => {
    if (!issueId) return;
    const draft: AgentMessage = { id: `pending-${Date.now()}`, fromAgent: false, body: text.trim(), createdAt: new Date().toISOString(), sending: true };
    setPending((p) => [...p, draft]);
    try {
      await sendToAgent(issueId, draft.body);
      setAnswering(true);
      updateAgentChatsSeen(me.id, (s) => ({ chats: { ...s.chats, [agent.id]: { ...s.chats[agent.id]!, issueId, companyId: agent.companyId, seenAt: new Date().toISOString(), waiting: true } } }));
      const list = await agentMessages(issueId);
      setMessages(list);
      setPending((p) => p.filter((m) => m.id !== draft.id));
    } catch (error) {
      setPending((p) => p.map((m) => (m.id === draft.id ? { ...m, sending: false, failed: error instanceof Error ? error.message : String(error) } : m)));
    }
  };

  const fresh = async () => {
    if (!issueId) return;
    if (
      await confirmAction({
        title: `Start a new conversation with ${agent.name}?`,
        description: 'The messages so far stay here, but the agent starts afresh, without remembering this conversation.',
        confirmLabel: 'Start Afresh',
      })
    ) {
      void send('/new');
    }
  };

  const bubbles: Bubble[] = [...(messages ?? []), ...pending].map((m) => ({
    id: m.id,
    mine: !m.fromAgent,
    // Spoken in Odin: what was said, without the brief Odin added for the agent.
    body: m.body === '/new' ? 'Started a new conversation.' : m.fromAgent ? m.body : spokenPart(m.body).text,
    from: m.fromAgent ? null : spokenPart(m.body).from,
    markdown: { prefixes: agent.companyPrefix ? [agent.companyPrefix] : [] },
    createdAt: m.createdAt,
    sending: m.sending,
    failed: m.failed,
    onRetry: m.failed
      ? () => {
          setPending((p) => p.filter((x) => x.id !== m.id));
          void send(m.body);
        }
      : undefined,
  }));

  return (
    <>
      <header className="chat-main__head">
        <Avatar agent={agent} tone={tone} />
        <div className="chat-main__who">
          <strong>{agent.name}</strong>
          <span>{[agent.title || (agent.lead ? 'Leads the team' : ''), agent.companyName].filter(Boolean).join(' · ')}</span>
        </div>
        <button type="button" className="icon-btn" onClick={() => void fresh()} disabled={!issueId} title="Start a new conversation" aria-label="Start a new conversation">
          <RotateCcw size={14} />
        </button>
      </header>
      {problem && (
        <p className="chat-problem" role="alert">
          <AlertTriangle size={13} /> {problem}
        </p>
      )}
      {messages === null && !problem ? (
        <p className="chat-empty">Opening the chat in The Business…</p>
      ) : (
        <Messages bubbles={bubbles} empty={`Ask ${agent.name} anything. The answer comes from The Business, usually within a minute.`} typing={answering ? agent.name : null} />
      )}
      <Composer onSend={(text) => void send(text)} disabled={!issueId ? (problem ? 'The chat couldn’t be opened.' : 'Opening…') : null} placeholder={`Message ${agent.name}`} />
    </>
  );
};

// ---- The panel --------------------------------------------------------------------------

const ChatPanel: React.FC<{ panelRef: React.RefObject<HTMLDivElement> }> = ({ panelRef }) => {
  const { me, people, mode } = usePeople();
  const chat = usePeopleChat();
  const seen = useAgentChatsSeen(me.id);
  const { target } = useChatPanel();
  const [agents, setAgents] = useState<BusinessAgents | null>(null);
  const [starting, setStarting] = useState(false);
  const others = people.filter((p) => p.id !== me.id);

  const loadAgents = () => {
    businessAgents()
      .then(setAgents)
      .catch(() => setAgents({ kind: 'none' }));
  };
  useEffect(loadAgents, []);

  const start = async () => {
    setStarting(true);
    await startBusiness();
    // It takes about half a minute; look again until it's there.
    for (let i = 0; i < 20; i += 1) {
      await new Promise((r) => setTimeout(r, 3000));
      const next = await businessAgents().catch(() => ({ kind: 'none' }) as BusinessAgents);
      if (next.kind === 'ready') {
        setAgents(next);
        break;
      }
    }
    setStarting(false);
  };

  const threadWith = (person: Person) => chat.threads.find((t) => t.id === directThreadId(me.id, person.id));
  // Each organization with its own colour, its lead (listed first by businessAgents) and the rest of its team.
  const companies = useMemo(() => {
    if (agents?.kind !== 'ready') return [];
    const by = new Map<string, ChatAgent[]>();
    agents.agents.forEach((a) => by.set(a.companyId, [...(by.get(a.companyId) ?? []), a]));
    return [...by.entries()].map(([id, list], i) => ({
      id,
      name: list[0]!.companyName,
      logo: list[0]!.companyLogo ?? null,
      tone: ORG_TONES[i % ORG_TONES.length]!,
      lead: list.find((a) => a.lead) ?? null,
      team: list.filter((a) => !a.lead),
    }));
  }, [agents]);
  const toneOf = (companyId: string) => companies.find((c) => c.id === companyId)?.tone;
  // Organizations start folded to their lead: the one the person talks to.
  const [open, setOpen] = useState<string[]>(() => readOpen(me.id));
  useEffect(() => setOpen(readOpen(me.id)), [me.id]);
  const toggleOrganization = (id: string) =>
    setOpen((now) => {
      const next = now.includes(id) ? now.filter((x) => x !== id) : [...now, id];
      writeOpen(me.id, next);
      return next;
    });
  const agentRow = (agent: ChatAgent) => {
    const t: ChatTarget = { kind: 'agent', agent };
    const mine = seen.chats[agent.id];
    const unread = Boolean(mine?.answeredAt && mine.answeredAt > mine.seenAt);
    return (
      <button key={agent.id} type="button" className="chat-item" data-lead={agent.lead ? '' : undefined} data-active={isActive(t) ? '' : undefined} onClick={() => chatWith(t)}>
        <Avatar agent={agent} tone={toneOf(agent.companyId)} />
        <span className="chat-item__text">
          <span className="chat-item__name">{agent.name}</span>
          <span className="chat-item__sub">{mine?.waiting ? 'Answering…' : (agent.title !== agent.name && agent.title) || (agent.lead ? 'Leads the team' : 'Agent')}</span>
        </span>
        {unread && <span className="chat-item__dot" aria-label="Unread" />}
      </button>
    );
  };
  const isActive = (t: ChatTarget) =>
    target !== null && t.kind === target.kind && (t.kind === 'person' ? target.kind === 'person' && target.personId === t.personId : target.kind === 'agent' && target.agent.id === t.agent.id);

  return (
    <div ref={panelRef} className="chat-panel" role="dialog" aria-label="Chat" data-open-chat={target ? '' : undefined}>
      <aside className="chat-list" aria-label="Conversations">
        <header className="chat-list__head">
          <strong>Chat</strong>
          <button type="button" className="icon-btn" onClick={closeChat} aria-label="Close chat" title="Close (Esc)">
            <X size={15} />
          </button>
        </header>
        <div className="chat-list__scroll">
          <section aria-label="People">
            <h3 className="chat-list__title">People</h3>
            {mode !== 'online' ? (
              <p className="chat-note">
                Chat with people works once LiferOS is online.{' '}
                <button type="button" className="chat-link" onClick={() => openSettings('online')}>
                  Online setup
                </button>
              </p>
            ) : others.length === 0 ? (
              <p className="chat-note">Nobody else is here yet. Invite people in Settings → People.</p>
            ) : (
              <>
                {chat.status === 'error' && <p className="chat-note" data-tone="error">{chat.problem}</p>}
                {others.map((person) => {
                  const thread = threadWith(person);
                  const unread = thread ? isUnread(thread, me.id) : false;
                  const t: ChatTarget = { kind: 'person', personId: person.id };
                  return (
                    <button key={person.id} type="button" className="chat-item" data-active={isActive(t) ? '' : undefined} onClick={() => chatWith(t)}>
                      <Avatar person={person} />
                      <span className="chat-item__text">
                        <span className="chat-item__name">{person.name}</span>
                        <span className="chat-item__sub">{thread?.lastPreview ? `${thread.lastAuthorId === me.id ? 'You: ' : ''}${thread.lastPreview}` : [person.role, person.title].filter(Boolean).join(' · ')}</span>
                      </span>
                      {unread && <span className="chat-item__dot" aria-label="Unread" />}
                    </button>
                  );
                })}
              </>
            )}
          </section>
          <section aria-label="Agents">
            <h3 className="chat-list__title">Agents</h3>
            {agents === null ? (
              <p className="chat-note">Looking for The Business…</p>
            ) : agents.kind === 'none' ? (
              <p className="chat-note">
                <DesktopOnlyNote>Chat with agents works in the LiferOS desktop app, where The Business runs.</DesktopOnlyNote>
              </p>
            ) : agents.kind === 'stopped' ? (
              <p className="chat-note">
                The Business isn’t running.{' '}
                <button type="button" className="chat-link" onClick={() => void start()} disabled={starting}>
                  {starting ? (
                    'Starting it…'
                  ) : (
                    <>
                      <Play size={11} /> Start it
                    </>
                  )}
                </button>
              </p>
            ) : companies.length === 0 ? (
              <p className="chat-note">The Business has no agents yet.</p>
            ) : (
              companies.map((company) => {
                // Folded, an organization shows its lead (and a chat that's open); the team is a click away.
                const expanded = open.includes(company.id) || !company.lead;
                const shown = expanded ? company.team : company.team.filter((a) => isActive({ kind: 'agent', agent: a }));
                const hiddenNews = !expanded && company.team.some((a) => {
                  const mine = seen.chats[a.id];
                  return Boolean(mine?.waiting || (mine?.answeredAt && mine.answeredAt > mine.seenAt));
                });
                return (
                  <div key={company.id} className="chat-org-group">
                    <button
                      type="button"
                      className="chat-org-group__head"
                      onClick={() => toggleOrganization(company.id)}
                      aria-expanded={expanded}
                      aria-controls={`chat-team-${company.id}`}
                      disabled={!company.lead}
                    >
                      <ChevronRight size={13} className="chat-org-group__chevron" aria-hidden="true" />
                      <span className="chat-org-group__name">{company.name}</span>
                      {company.team.length > 0 && (
                        <span className="chat-org-group__count">
                          {expanded ? '' : `${company.team.length} more`}
                          {hiddenNews && <span className="chat-item__dot" aria-label="News in the team" />}
                        </span>
                      )}
                    </button>
                    {company.lead && agentRow(company.lead)}
                    {shown.length > 0 && (
                      <div id={`chat-team-${company.id}`} className="chat-org-group__team">
                        {shown.map(agentRow)}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </section>
        </div>
      </aside>
      <div className="chat-main">
        {target && (
          <button type="button" className="chat-back" onClick={() => chatWith(null)} aria-label="Back to conversations">
            <ChevronLeft size={15} /> Conversations
          </button>
        )}
        {target?.kind === 'person' ? (
          others.find((p) => p.id === target.personId) ? (
            <PersonChat key={target.personId} person={others.find((p) => p.id === target.personId)!} />
          ) : (
            <p className="chat-empty">That person isn’t in this LiferOS any more.</p>
          )
        ) : target?.kind === 'agent' ? (
          <AgentChat key={target.agent.id} agent={(agents?.kind === 'ready' && agents.agents.find((a) => a.id === target.agent.id)) || target.agent} tone={toneOf(target.agent.companyId)} />
        ) : (
          <div className="chat-welcome">
            <Spot kind="chat" />
            <p>Pick someone to chat with: a person in this LiferOS, or an agent in The Business.</p>
          </div>
        )}
      </div>
    </div>
  );
};

/** The chat, from anywhere: its connection, the panel, and Escape to close it. Mounted once, in App. */
export const ChatHost: React.FC = () => {
  const { me, mode, client } = usePeople();
  const { open } = useChatPanel();
  const { mounted, ref } = useAnimatedPresence<HTMLDivElement>(open, { origin: 'bottom right', from: { y: 8 } });
  usePeopleChatConnection(mode === 'online' ? client : null, mode === 'online' ? me.id : null);

  // Agent chats waiting for an answer are checked while LiferOS is open.
  useEffect(() => {
    const timer = window.setInterval(() => document.visibilityState === 'visible' && void checkWaitingAgentChats(me.id), 15_000);
    return () => window.clearInterval(timer);
  }, [me.id]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      // Escape in something open over the chat (a confirmation, the emoji) closes that first.
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('.confirm-dialog')) return;
      if ((e.target as Element | null)?.closest?.('[data-slot="popover-content"]')) return;
      closeChat();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return mounted ? <ChatPanel panelRef={ref} /> : null;
};

/** The toolbar's chat button, with how many conversations have something unread. */
export const ChatButton: React.FC = () => {
  const { me } = usePeople();
  const chat = usePeopleChat();
  const seen = useAgentChatsSeen(me.id);
  const unread = chat.threads.filter((t) => isUnread(t, me.id)).length + unreadAgentChats(seen);
  return (
    <button type="button" className="icon-btn chat-button" onClick={toggleChat} title="Chat" aria-label={unread ? `Chat (${unread} unread)` : 'Chat'}>
      <MessageCircle size={17} />
      {unread > 0 && <span className="chat-button__badge">{unread > 9 ? '9+' : unread}</span>}
    </button>
  );
};
