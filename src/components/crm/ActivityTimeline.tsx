import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRightLeft, Bot, CalendarDays, CheckSquare, ChevronDown, Mail, Megaphone, MessageCircle, MessageSquare, Paperclip, PenLine, Phone, Sparkles, StickyNote } from 'lucide-react';
import type { AgentRef, CampaignDelivery, CampaignRecipient, CampaignStep, CrmActivity, CrmCampaign, CrmNote, CrmRecord, CrmTask, DeliveryStatus } from '../../types/crm';
import { RECORD_TYPES, recordTitle } from '../../lib/crm/schema';
import { addComment, canViewSpace, deleteComment, editComment, useCrmState } from '../../lib/crm/store';
import { confirmAction } from '../../lib/confirm';
import { successorsOf } from '../../lib/crm/emails';
import { openCrmFile } from './FilesTab';
import { EmailCard } from './EmailsTab';
import { CallNotes, MessageBubble, callSentence } from './MessagesTab';
import { formatFullDate, formatRelative } from '../../lib/crm/format';
import { firstName, useCrm } from './CrmContext';
import { ChatMarkdown } from '../chat/ChatMarkdown';

/**
 * A record's timeline (Frappe's Activity tab): oldest at the top, newest next
 * to the comment box. Field changes, comments (with @mentions), notes, tasks,
 * files, emails and conversions all land here.
 */
interface ActivityTimelineProps {
  record: CrmRecord;
  onOpenNote: (note: CrmNote) => void;
  onOpenTask: (task: CrmTask) => void;
}

const ICON: Record<CrmActivity['kind'], React.ReactNode> = {
  created: <Sparkles size={13} />,
  changed: <PenLine size={13} />,
  comment: <MessageSquare size={13} />,
  note: <StickyNote size={13} />,
  task: <CheckSquare size={13} />,
  converted: <ArrowRightLeft size={13} />,
  file: <Paperclip size={13} />,
  email: <Mail size={13} />,
  message: <MessageCircle size={13} />,
  call: <Phone size={13} />,
  meeting: <CalendarDays size={13} />,
};

/** How many of a day's messages a timeline card shows (the Messages tab has them all). */
const CHAT_SHOWN = 3;
const sameDay = (a: string, b: string) => new Date(a).toDateString() === new Date(b).toDateString();

function Change({ field, label, from, to, added, removed }: { field: string; label: string; from: string; to: string; added?: string[]; removed?: string[] }) {
  if (field === 'assignedTo' && (added || removed)) {
    const a = added?.length ? <>assigned <strong>{added.join(', ')}</strong></> : null;
    const r = removed?.length ? <>unassigned <span className="crm-timeline__old">{removed.join(', ')}</span></> : null;
    return a && r ? <>{a} and {r}</> : (a ?? r);
  }
  if (added || removed) {
    const a = added?.length ? <>added <strong>{added.join(', ')}</strong></> : null;
    const r = removed?.length ? <>removed <span className="crm-timeline__old">{removed.join(', ')}</span></> : null;
    if (a && r) return <>{a} and {r} in <strong>{label}</strong></>;
    return a ? <>{a} to <strong>{label}</strong></> : <>{r} from <strong>{label}</strong></>;
  }
  if (!from) return <>set <strong>{label}</strong> to <strong>{to}</strong></>;
  if (!to) return <>cleared <strong>{label}</strong> (was {from})</>;
  return <>changed <strong>{label}</strong> from <span className="crm-timeline__old">{from}</span> to <strong>{to}</strong></>;
}

/** What happened to a campaign email, as the timeline says it. */
export const DELIVERY_TEXT: Record<DeliveryStatus, string> = {
  sent: 'sent',
  opened: 'opened',
  clicked: 'opened, and clicked a link',
  bounced: 'bounced (not delivered)',
  spam: 'reported as spam',
  unsubscribed: 'unsubscribed',
  blocked: 'blocked by Mailjet',
  failed: 'couldn’t be sent',
};

type CampaignItem = { id: string; at: string; campaign: CrmCampaign; step: CampaignStep; index: number; delivery: CampaignDelivery; recipient: CampaignRecipient };

export const ActivityTimeline: React.FC<ActivityTimelineProps> = ({ record, onOpenNote, onOpenTask }) => {
  const { personId, people, space, navigate } = useCrm();
  const crm = useCrmState();
  const [comment, setComment] = useState('');
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [mention, setMention] = useState<{ query: string; index: number } | null>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const endRef = useRef<HTMLDivElement>(null);
  const def = RECORD_TYPES[record.type];

  // A lead that became a contact: emails, messages and calls with them go on the contact's timeline from then on, and show here too.
  const successors = useMemo(() => (record.type === 'lead' ? successorsOf(crm, record).map((c) => c.id) : []), [crm, record]);
  // An email, message or call taken off the timeline leaves a marker (so it isn't put back) that isn't shown.
  const entries = useMemo(() => {
    const seen = new Set<string>();
    return crm.activities
      .filter((a) => {
        const own = a.recordId === record.id;
        if (!own && !(successors.includes(a.recordId) && (a.kind === 'email' || a.kind === 'message' || a.kind === 'call' || a.kind === 'meeting'))) return false;
        if (a.email?.removed || a.message?.removed || a.call?.removed || a.meeting?.removed) return false;
        // The same email on both (written to the lead and its contact) shows once.
        const key = a.email ? `email:${a.email.messageId}` : a.message ? `message:${a.message.channel}:${a.message.messageId}` : a.id;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((a, b) => a.at.localeCompare(b.at));
  }, [crm.activities, record.id, successors]);
  // Campaign emails this person got: what happened to each is kept with the campaign, and shown here.
  const items = useMemo(() => {
    const fromCampaigns: CampaignItem[] = crm.campaigns.flatMap((campaign) => {
      const recipient = campaign.recipients.find((r) => r.recordId === record.id);
      if (!recipient) return [];
      return campaign.steps.flatMap((step, index) => {
        const delivery = recipient.deliveries[step.id];
        return delivery ? [{ id: `campaign-${campaign.id}-${step.id}`, at: delivery.at, campaign, step, index, delivery, recipient }] : [];
      });
    });
    const sorted = [...entries.map((entry) => ({ at: entry.at, entry, campaign: undefined })), ...fromCampaigns.map((c) => ({ at: c.at, entry: undefined, campaign: c }))].sort((a, b) =>
      a.at.localeCompare(b.at),
    );
    // Messages in a row on one day are one conversation on the timeline (a chat is many messages).
    const rows: ((typeof sorted)[number] | { at: string; chat: CrmActivity[] })[] = [];
    for (const item of sorted) {
      const previous = rows[rows.length - 1];
      if (item.entry?.kind === 'message') {
        if (previous && 'chat' in previous && sameDay(previous.at, item.at)) {
          previous.chat.push(item.entry);
          previous.at = item.at;
        } else rows.push({ at: item.at, chat: [item.entry] });
        continue;
      }
      rows.push(item);
    }
    return rows;
  }, [entries, crm.campaigns, record.id]);
  const mentionNames = useMemo(() => Object.values(people).map((p) => firstName(p.name)), [people]);
  // Only people who can see this space can be mentioned (and so notified).
  const mentionable = useMemo(() => Object.entries(people).filter(([id]) => id !== personId && canViewSpace(space, id)), [people, personId, space]);
  const mentionOptions = mention ? mentionable.filter(([, p]) => firstName(p.name).toLowerCase().startsWith(mention.query.toLowerCase())) : [];

  // "@Ma" just before the caret opens the list of people to mention.
  const updateMention = (value: string, caret: number) => {
    const match = /(^|\s)@([\p{L}]*)$/u.exec(value.slice(0, caret));
    setMention(match ? { query: match[2], index: 0 } : null);
  };
  const pickMention = (name: string) => {
    const box = composerRef.current;
    const caret = box?.selectionStart ?? comment.length;
    const before = comment.slice(0, caret).replace(/@[\p{L}]*$/u, `@${name} `);
    const next = before + comment.slice(caret);
    setComment(next);
    setMention(null);
    requestAnimationFrame(() => {
      box?.focus();
      box?.setSelectionRange(before.length, before.length);
    });
  };

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [entries.length]);

  const post = () => {
    const text = comment.trim();
    if (!text) return;
    const mentions = Object.entries(people)
      .filter(([, p]) => text.includes(`@${firstName(p.name)}`))
      .map(([id]) => id);
    addComment(personId, record, text, mentions);
    setComment('');
  };

  const actor = (id: string) => (people[id] ? firstName(people[id].name) : 'Someone');
  /** Who did it: the person, or their agent (Settings → AI connections), named, with where it works. */
  const doneBy = (entry: { actorId: string; by?: AgentRef }) =>
    entry.by ? (
      <strong className="crm-agent" title={`${entry.by.name}${entry.by.via ? ` in ${entry.by.via}` : ''}, working for ${actor(entry.actorId)}`}>
        <Bot size={12} aria-hidden="true" />
        {entry.by.name}
        {entry.by.via && <span className="crm-agent__via">{entry.by.via}</span>}
      </strong>
    ) : (
      <strong>{actor(entry.actorId)}</strong>
    );

  return (
    <div className="crm-timeline-wrap">
      <ol className="crm-timeline">
        {items.map((item) => {
          if ('chat' in item) {
            const first = item.chat[0]!;
            const last = item.chat[item.chat.length - 1]!;
            const shown = item.chat.slice(-CHAT_SHOWN);
            const earlier = item.chat.length - shown.length;
            const incoming = item.chat.filter((e) => e.message?.direction === 'in').length;
            // WhatsApp messages and texts on one day are one card that says which is which.
            const texts = item.chat.filter((e) => e.message?.channel === 'sms').length;
            const whatsapp = item.chat.length - texts;
            const mixed = texts > 0 && whatsapp > 0;
            const textsWord = texts === 1 ? 'a text' : `${texts} texts`;
            const whatsappWord = whatsapp === 1 ? 'a WhatsApp message' : `${whatsapp} WhatsApp messages`;
            const what = mixed ? `${whatsappWord} and ${textsWord}` : texts ? textsWord : whatsappWord;
            return (
              <li key={`chat-${first.id}`} className="crm-timeline__item" data-kind="message">
                <span className="crm-timeline__icon" aria-hidden="true">
                  {ICON.message}
                </span>
                <div className="crm-timeline__body">
                  <div className="crm-timeline__line">
                    <span>
                      {incoming === item.chat.length ? (
                        <>
                          <strong>{recordTitle(record)}</strong> sent {what}
                        </>
                      ) : incoming === 0 ? (
                        <>
                          <strong>{actor(first.actorId)}</strong> sent {what}
                        </>
                      ) : (
                        <>
                          {mixed ? 'Messages' : texts ? 'Texts' : 'WhatsApp'} with <strong>{recordTitle(record)}</strong>: {mixed ? what : `${item.chat.length} messages`}
                        </>
                      )}
                    </span>
                    <time className="crm-timeline__time" dateTime={last.at} title={formatFullDate(last.at)}>
                      {formatRelative(last.at)}
                    </time>
                  </div>
                  <div className="crm-timeline__chat">
                    {shown.map((entry) => (
                      <MessageBubble key={entry.id} entry={entry} showChannel={mixed} />
                    ))}
                    <div className="crm-timeline__chat-foot">
                      <span>{earlier > 0 ? `${earlier} earlier that day` : ''}</span>
                      <button type="button" className="crm-timeline__link" onClick={() => navigate({ page: 'record', type: record.type, id: record.id, tab: 'messages' })}>
                        Open the conversation
                      </button>
                    </div>
                  </div>
                </div>
              </li>
            );
          }
          if (item.campaign) {
            const c = item.campaign;
            const last = c.index === c.campaign.steps.length - 1;
            return (
              <li key={c.id} className="crm-timeline__item" data-kind="campaign">
                <span className="crm-timeline__icon" aria-hidden="true">
                  <Megaphone size={13} />
                </span>
                <div className="crm-timeline__body">
                  <div className="crm-timeline__line">
                    <span>
                      Campaign{' '}
                      <button type="button" className="crm-timeline__link" onClick={() => navigate({ page: 'campaign', id: c.campaign.id })}>
                        {c.campaign.name}
                      </button>
                      {c.campaign.steps.length > 1 ? ` (email ${c.index + 1} of ${c.campaign.steps.length})` : ''}: {DELIVERY_TEXT[c.delivery.status]}
                      {c.delivery.why ? ` (${c.delivery.why})` : ''}
                      {last && c.recipient.repliedAt ? '; they replied' : ''}
                    </span>
                    <time className="crm-timeline__time" dateTime={c.at} title={formatFullDate(c.at)}>
                      {formatRelative(c.at)}
                    </time>
                  </div>
                </div>
              </li>
            );
          }
          const entry = item.entry!;
          const time = (
            <time className="crm-timeline__time" dateTime={entry.at} title={formatFullDate(entry.at)}>
              {formatRelative(entry.at)}
            </time>
          );
          const who = doneBy(entry);
          let body: React.ReactNode;
          // Shown under the line, the full width of the timeline (an email).
          let below: React.ReactNode = null;
          switch (entry.kind) {
            case 'created':
              body = <>{who} created this {def.label.toLowerCase()}</>;
              break;
            case 'changed': {
              const changes = entry.changes ?? [];
              const open = expanded.has(entry.id);
              body = (
                <>
                  {who} <Change {...changes[0]} />
                  {changes.length > 1 && (
                    <>
                      <button
                        type="button"
                        className="crm-timeline__more"
                        onClick={() => setExpanded((s) => new Set(open ? [...s].filter((id) => id !== entry.id) : [...s, entry.id]))}
                        aria-expanded={open}
                      >
                        {open ? 'Hide' : `Show all ${changes.length} changes`} <ChevronDown size={12} />
                      </button>
                      {open && (
                        <ul className="crm-timeline__changes">
                          {changes.slice(1).map((c) => (
                            <li key={c.field}>
                              <Change {...c} />
                            </li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}
                </>
              );
              break;
            }
            case 'comment': {
              const mine = entry.actorId === personId;
              const isEditing = editing?.id === entry.id;
              body = (
                <>
                  {who} commented{entry.editedAt && <span className="crm-timeline__edited"> (edited)</span>}
                  {isEditing ? (
                    <div className="crm-timeline__edit">
                      <textarea
                        className="crm-input crm-textarea"
                        rows={3}
                        autoFocus
                        value={editing.text}
                        onChange={(e) => setEditing({ id: entry.id, text: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') setEditing(null);
                          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                            e.preventDefault();
                            editComment(personId, entry.id, editing.text);
                            setEditing(null);
                          }
                        }}
                        aria-label="Edit your comment"
                      />
                      <div className="crm-timeline__edit-actions">
                        <button type="button" className="btn-modern-ghost" onClick={() => setEditing(null)}>
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="btn-modern-primary"
                          disabled={!editing.text.trim()}
                          onClick={() => {
                            editComment(personId, entry.id, editing.text);
                            setEditing(null);
                          }}
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="crm-timeline__comment">
                      <ChatMarkdown text={entry.text ?? ''} mentions={mentionNames} className="crm-md" />
                    </div>
                  )}
                  {mine && !isEditing && (
                    <span className="crm-timeline__own">
                      <button type="button" className="crm-timeline__link" onClick={() => setEditing({ id: entry.id, text: entry.text ?? '' })}>
                        Edit
                      </button>
                      <button
                        type="button"
                        className="crm-timeline__link"
                        onClick={async () => {
                          if (await confirmAction({ title: 'Delete your comment?', description: 'It’s removed from the timeline for everyone.', confirmLabel: 'Delete Comment' })) deleteComment(personId, entry.id);
                        }}
                      >
                        Delete
                      </button>
                    </span>
                  )}
                </>
              );
              break;
            }
            case 'file': {
              const file = crm.files.find((f) => f.id === entry.refId);
              body = (
                <>
                  {who} added the file{' '}
                  {file ? (
                    <button type="button" className="crm-timeline__link" onClick={() => openCrmFile(file)}>
                      {file.name}
                    </button>
                  ) : (
                    <span className="crm-timeline__old">{entry.text} (deleted)</span>
                  )}
                </>
              );
              break;
            }
            case 'note': {
              const note = crm.notes.find((n) => n.id === entry.refId);
              body = (
                <>
                  {who} added a note{' '}
                  {note ? (
                    <button type="button" className="crm-timeline__link" onClick={() => onOpenNote(note)}>
                      {note.title}
                    </button>
                  ) : (
                    <span className="crm-timeline__old">{entry.text} (deleted)</span>
                  )}
                </>
              );
              break;
            }
            case 'task': {
              const task = crm.tasks.find((t) => t.id === entry.refId);
              body = (
                <>
                  {who} added a task{' '}
                  {task ? (
                    <button type="button" className="crm-timeline__link" onClick={() => onOpenTask(task)}>
                      {task.title}
                    </button>
                  ) : (
                    <span className="crm-timeline__old">{entry.text} (deleted)</span>
                  )}
                </>
              );
              break;
            }
            case 'email': {
              const e = entry.email;
              if (!e) return null;
              body = (
                <>
                  <strong>{e.from.name || e.from.address}</strong> {e.direction === 'in' ? 'emailed' : 'sent an email'}
                </>
              );
              below = (
                <div className="crm-timeline__email">
                  <EmailCard entry={entry} record={record} showWhen={false} />
                </div>
              );
              break;
            }
            case 'call': {
              const c = entry.call;
              if (!c) return null;
              body = <>{callSentence(c, recordTitle(record), entry.actorId === personId ? 'You' : actor(entry.actorId))}</>;
              below = (
                <div className="crm-timeline__call">
                  <CallNotes entry={entry} />
                </div>
              );
              break;
            }
            case 'meeting': {
              const m = entry.meeting;
              if (!m) return null;
              const when = m.allDay
                ? new Date(`${m.start}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
                : `${new Date(m.start).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}–${new Date(m.end).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
              const coming = !m.cancelled && new Date(m.allDay ? `${m.start}T23:59:00` : m.end).getTime() > Date.now();
              body = (
                <>
                  {entry.actorId === personId ? 'You' : actor(entry.actorId)} {m.cancelled ? 'cancelled the meeting' : coming ? 'have a meeting' : 'had a meeting'} <strong>{m.title || 'Meeting'}</strong>
                </>
              );
              below = (
                <div className="crm-timeline__meeting">
                  <span>{when}</span>
                  {m.repeats && <span>{m.repeats}</span>}
                  {m.where && <span>{m.where}</span>}
                  {m.online && <span>Online</span>}
                  {m.people.length > 0 && <span>With {m.people.map((p) => p.name || p.address).join(', ')}</span>}
                </div>
              );
              break;
            }
            case 'converted': {
              const other = crm.records.find((r) => r.id === entry.refId);
              body = (
                <>
                  {who} {record.type === 'lead' ? 'converted this lead to the deal' : 'created this deal from the lead'}{' '}
                  {other ? (
                    <button type="button" className="crm-timeline__link" onClick={() => navigate({ page: 'record', type: other.type, id: other.id })}>
                      {entry.text}
                    </button>
                  ) : (
                    <strong>{entry.text}</strong>
                  )}
                </>
              );
              break;
            }
          }
          return (
            <li key={entry.id} className="crm-timeline__item" data-kind={entry.kind}>
              <span className="crm-timeline__icon" aria-hidden="true">
                {ICON[entry.kind]}
              </span>
              <div className="crm-timeline__body">
                <div className="crm-timeline__line">
                  <span>{body}</span>
                  {time}
                </div>
                {below}
              </div>
            </li>
          );
        })}
        <div ref={endRef} />
      </ol>

      <form
        className="crm-composer"
        onSubmit={(e) => {
          e.preventDefault();
          post();
        }}
      >
        <div className="crm-composer__box">
          <textarea
            ref={composerRef}
            className="crm-input crm-textarea"
            rows={2}
            value={comment}
            onChange={(e) => {
              setComment(e.target.value);
              updateMention(e.target.value, e.target.selectionStart);
            }}
            onKeyDown={(e) => {
              if (mention && mentionOptions.length) {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  const step = e.key === 'ArrowDown' ? 1 : -1;
                  setMention({ ...mention, index: (mention.index + step + mentionOptions.length) % mentionOptions.length });
                  return;
                }
                if (e.key === 'Enter' || e.key === 'Tab') {
                  e.preventDefault();
                  pickMention(firstName(mentionOptions[mention.index][1].name));
                  return;
                }
                if (e.key === 'Escape') {
                  setMention(null);
                  return;
                }
              }
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                post();
              }
            }}
            onBlur={() => window.setTimeout(() => setMention(null), 150)}
            placeholder={mentionable.length ? 'Add a comment… type @ to mention someone who can see this space' : 'Add a comment…'}
            aria-label="Comment"
            role={mentionable.length ? 'combobox' : undefined}
            aria-expanded={mentionable.length ? Boolean(mention && mentionOptions.length) : undefined}
          />
          {mention && mentionOptions.length > 0 && (
            <ul className="crm-mention-list" role="listbox" aria-label="People to mention">
              {mentionOptions.map(([id, p], i) => (
                <li
                  key={id}
                  role="option"
                  aria-selected={i === mention.index}
                  data-active={i === mention.index ? '' : undefined}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pickMention(firstName(p.name));
                  }}
                >
                  <span className="person-avatar" data-person={id} aria-hidden="true">
                    {p.avatar}
                  </span>
                  {firstName(p.name)}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="crm-composer__actions">
          <span className="t-footnote">Ctrl+Enter to post</span>
          <button type="submit" className="btn-modern-primary" disabled={!comment.trim()}>
            Comment
          </button>
        </div>
      </form>
    </div>
  );
};
