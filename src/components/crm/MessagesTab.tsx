import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileText, Image as ImageIcon, MapPin, Mic, Paperclip, PhoneIncoming, PhoneMissed, PhoneOutgoing, Video, X } from 'lucide-react';
import type { Contact, CrmActivity, CrmRecord, Lead, MessageChannel, TimelineCall } from '../../types/crm';
import { markNotificationsRead, removeCallFromTimeline, removeMessageFromTimeline, setCallNotes, setMessagesLogged, useCrmState } from '../../lib/crm/store';
import { conversationFor, formatPhone, logsMessages, phonesOf } from '../../lib/crm/phones';
import { sourcesOf, successorsOf } from '../../lib/crm/emails';
import { RECORD_TYPES, recordTitle } from '../../lib/crm/schema';
import { formatFullDate } from '../../lib/crm/format';
import { dateLocale } from '../../lib/region';
import { openSettings } from '../../lib/settings';
import { confirmAction } from '../../lib/confirm';
import { CAPTION_LIMIT, useWhatsApp } from '../../lib/whatsapp/client';
import { phoneCountry, sendWhatsAppFileTo, sendWhatsAppTo } from '../../lib/whatsapp/crmWhatsApp';
import { fileSize } from '../../lib/mail/display';
import { discardText, useRelay, refreshRelay, type RelayText } from '../../lib/relay/client';
import { asRelayText, retryTextTo, sendTextTo, sentTextId } from '../../lib/relay/crmRelay';
import { discardPhoneText, hasTextingPhone, usePhoneTexts } from '../../lib/relay/phoneTexts';
import { gifInText, gifOnScreen, isGifAddress, messageGif, type GifItem } from '../../lib/giphy';
import { insertAtCursor } from '../../lib/emoji';
import { SegmentedControl } from '../ui/SegmentedControl';
import { EmojiButton } from '../emoji/EmojiPicker';
import { GifPickerDialog } from '../gifs/GifPickerDialog';
import { MessageFile } from './MessageFile';
import { firstName, useCrm } from './CrmContext';
import '../files/files.css';
import './messages.css';

/**
 * Messages on CRM records: a record's Messages tab (Frappe's WhatsApp tab), the
 * conversation with its person (a deal's or company's people too): WhatsApp
 * messages, texts and calls, oldest at the top like a chat, with a box to write.
 * WhatsApp is linked on the computer LiferOS runs on; texts and calls come from
 * the person's phone through the Relay app.
 */

/** "Photo", "Voice message (0:12)", "Document: offer.pdf": what a message held besides words. */
export function MediaIcon({ media }: { media: string }) {
  const size = 13;
  if (media.startsWith('Photo') || media.startsWith('Sticker')) return <ImageIcon size={size} />;
  if (media.startsWith('Video') || media.startsWith('GIF')) return <Video size={size} />;
  if (media.startsWith('Voice') || media.startsWith('Audio')) return <Mic size={size} />;
  if (media.startsWith('Document')) return <FileText size={size} />;
  if (media.startsWith('Location') || media.startsWith('Live location')) return <MapPin size={size} />;
  return <Paperclip size={size} />;
}

const dayKey = (at: string) => new Date(at).toLocaleDateString('en-CA');

/** "Today", "Yesterday", or the date in the person's own order. */
function dayLabel(at: string): string {
  const key = dayKey(at);
  const today = new Date();
  if (key === dayKey(today.toISOString())) return 'Today';
  if (key === dayKey(new Date(today.getTime() - 86_400_000).toISOString())) return 'Yesterday';
  const date = new Date(at);
  return date.toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long', ...(date.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) });
}

export const timeOf = (at: string) => new Date(at).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' });

const CHANNEL_NAME: Record<MessageChannel, string> = { whatsapp: 'WhatsApp', sms: 'Text' };

/** One message as a chat bubble: theirs on the left, yours on the right. */
export const MessageBubble: React.FC<{ entry: CrmActivity; who?: string; showChannel?: boolean; onRemove?: () => void }> = ({ entry, who, showChannel, onRemove }) => {
  const m = entry.message!;
  // A GIF: one sent from LiferOS, or a GIPHY link at the end of a text (how a GIF goes by text).
  const linked = !isGifAddress(m.gif) && m.text ? gifInText(m.text) : null;
  const gif = isGifAddress(m.gif) ? m.gif : linked?.gif;
  const text = linked ? linked.text : m.text;
  return (
    <div className="crm-msg" data-dir={m.direction}>
      <div className="crm-msg__bubble">
        {who && <span className="crm-msg__who">{who}</span>}
        {gif ? (
          <img className="crm-msg__gif" src={gifOnScreen(gif)} alt="GIF" loading="lazy" />
        ) : m.file ? (
          <MessageFile entry={entry} />
        ) : (
          m.media && (
            <span className="crm-msg__media">
              <MediaIcon media={m.media} /> {m.media}
            </span>
          )
        )}
        {text && <p className="crm-msg__text">{text}</p>}
        <span className="crm-msg__meta">
          {showChannel && <span>{CHANNEL_NAME[m.channel]}</span>}
          {m.edited && <span>Edited</span>}
          <time dateTime={entry.at} title={formatFullDate(entry.at)}>
            {timeOf(entry.at)}
          </time>
          {onRemove && (
            <button type="button" className="crm-msg__remove" onClick={onRemove} aria-label="Take this message off the timeline" title="Take off the timeline">
              <X size={11} />
            </button>
          )}
        </span>
      </div>
    </div>
  );
};

/** How long a call lasted, in plain words: "45 s", "4 min", "1 h 5 min". */
export function callLength(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`;
}

/**
 * What a call was, as a sentence: "Anna called · 4 min", "You called Anna (no
 * answer)", "Missed call from Anna". `caller`: whose phone it was on ("You", or their name).
 */
export function callSentence(call: TimelineCall, who: string, caller = 'You'): string {
  switch (call.direction) {
    case 'in':
      return `${who} called${caller === 'You' ? '' : ` ${caller}`} · ${callLength(call.seconds)}`;
    case 'out':
      return call.seconds > 0 ? `${caller} called ${who} · ${callLength(call.seconds)}` : `${caller} called ${who} (no answer)`;
    case 'missed':
      return `Missed call from ${who}${caller === 'You' ? '' : ` to ${caller}`}`;
    case 'declined':
      return `${caller} declined a call from ${who}`;
  }
}

export const CallIcon: React.FC<{ call: TimelineCall }> = ({ call }) =>
  call.direction === 'missed' || call.direction === 'declined' ? <PhoneMissed size={13} /> : call.direction === 'out' ? <PhoneOutgoing size={13} /> : <PhoneIncoming size={13} />;

/**
 * A call's notes (typed on the phone after the call, or here), and writing or
 * changing them: only on your own calls, as online an entry belongs to whoever put it there.
 */
export const CallNotes: React.FC<{ entry: CrmActivity }> = ({ entry }) => {
  const { personId, canEdit, ctx } = useCrm();
  const crm = useCrmState();
  const [editing, setEditing] = useState<string | null>(null);
  const call = entry.call!;
  const mine = entry.actorId === personId && canEdit;
  const record = ctx.lookup.get(entry.recordId) ?? crm.records.find((r) => r.id === entry.recordId);

  if (editing !== null && record) {
    return (
      <div className="crm-call__edit">
        <textarea
          className="crm-input crm-textarea"
          rows={3}
          autoFocus
          value={editing}
          onChange={(e) => setEditing(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setEditing(null);
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              setCallNotes(personId, record, call.callId, editing);
              setEditing(null);
            }
          }}
          placeholder="What was said, what happens next…"
          aria-label="Notes on the call"
        />
        <div className="crm-call__edit-actions">
          <button type="button" className="btn-modern-ghost" onClick={() => setEditing(null)}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-modern-primary"
            onClick={() => {
              setCallNotes(personId, record, call.callId, editing);
              setEditing(null);
            }}
          >
            Save
          </button>
        </div>
      </div>
    );
  }
  return (
    <>
      {call.notes && <p className="crm-call__notes">{call.notes}</p>}
      {mine && (
        <button type="button" className="crm-timeline__link crm-call__note-link" onClick={() => setEditing(call.notes ?? '')}>
          {call.notes ? 'Change the notes' : 'Add notes'}
        </button>
      )}
    </>
  );
};

/** A call in the conversation: a line in the middle, with its notes. */
const CallLine: React.FC<{ entry: CrmActivity; who: string; onRemove?: () => void }> = ({ entry, who, onRemove }) => {
  const { personId, people } = useCrm();
  const call = entry.call!;
  const caller = entry.actorId === personId ? 'You' : firstName(people[entry.actorId]?.name ?? 'Someone');
  return (
    <div className="crm-call" data-dir={call.direction}>
      <div className="crm-call__line">
        <CallIcon call={call} />
        <span>{callSentence(call, who, caller)}</span>
        <time dateTime={entry.at} title={formatFullDate(entry.at)}>
          {timeOf(entry.at)}
        </time>
        {onRemove && (
          <button type="button" className="crm-msg__remove" onClick={onRemove} aria-label="Take this call off the timeline" title="Take off the timeline">
            <X size={11} />
          </button>
        )}
      </div>
      <CallNotes entry={entry} />
    </div>
  );
};

/** A text written here that the phone hasn't sent yet (or couldn't: then it can go again, or go). */
const PendingText: React.FC<{ text: RelayText; onRetry?: () => void; onRemove?: () => void; busy?: boolean }> = ({ text, onRetry, onRemove, busy }) => {
  const stuck = text.status === 'failed' || text.status === 'unknown';
  return (
    <div className="crm-msg" data-dir="out" data-pending={stuck ? 'problem' : ''}>
      <div className="crm-msg__bubble">
        <p className="crm-msg__text">{text.text}</p>
        <span className="crm-msg__meta">
          <span>Text</span>
          <span>
            {text.status === 'failed'
              ? 'Not sent'
              : text.status === 'unknown'
                ? 'The phone didn’t say whether it went'
                : text.status === 'sent'
                  ? 'Sent from your phone'
                  : text.status === 'sending'
                    ? 'Sending from your phone…'
                    : 'Waiting for your phone…'}
          </span>
        </span>
        {text.status === 'failed' && <span className="crm-msg__why">{text.error ?? 'The phone couldn’t send it.'}</span>}
        {stuck && (onRetry || onRemove) && (
          <span className="crm-msg__actions">
            {onRetry && (
              <button type="button" className="crm-timeline__link" onClick={onRetry} disabled={busy}>
                {text.status === 'unknown' ? 'Send again' : 'Try again'}
              </button>
            )}
            {onRemove && (
              <button type="button" className="crm-timeline__link" onClick={onRemove} disabled={busy}>
                Remove
              </button>
            )}
          </span>
        )}
      </div>
    </div>
  );
};

/** The most a file sent through LiferOS may be (the connector's limit too). */
const FILE_LIMIT = 100 * 1024 * 1024;

/** A file waiting in the box: a small picture for photos, its name for anything else. */
const AttachedFile: React.FC<{ file: File; onRemove?: () => void }> = ({ file, onRemove }) => {
  const [picture, setPicture] = useState<string | null>(null);
  useEffect(() => {
    if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) return;
    const url = URL.createObjectURL(file);
    setPicture(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return (
    <span className="file-chip crm-chat-composer__file">
      {picture ? <img src={picture} alt="" /> : file.type.startsWith('video/') ? <Video size={13} /> : file.type.startsWith('audio/') ? <Mic size={13} /> : <FileText size={13} />}
      <span className="file-chip__name">{file.name}</span>
      <span className="file-chip__size">{fileSize(file.size)}</span>
      {onRemove && (
        <button type="button" className="file-chip__remove" onClick={onRemove} aria-label={`Remove “${file.name}”`}>
          <X size={12} />
        </button>
      )}
    </span>
  );
};

/** A record's Messages tab: its WhatsApp messages, texts and calls, and writing to them. */
export const MessagesTab: React.FC<{ record: CrmRecord }> = ({ record }) => {
  const { personId, people: everyone, space, canEdit, ctx, navigate } = useCrm();
  const crm = useCrmState();
  const wa = useWhatsApp(personId);
  const relay = useRelay(personId);
  // Online, texts wait in the account for the person's phone (relay/phoneTexts.ts), so they can be written with the
  // computer off, on the website too.
  const onlineTexts = usePhoneTexts();
  const textsOnline = onlineTexts.status === 'ready';
  const country = phoneCountry(wa.status?.me?.number);
  const entries = useMemo(() => conversationFor(crm, record), [crm, record]);
  // A lead that became a contact: its messages go to the contact from then on, and show here too.
  const successors = useMemo(() => (record.type === 'lead' ? successorsOf(crm, record) : []), [crm, record]);
  const choices = useMemo(() => {
    // One way to write to each number: a converted lead's number is its contact's now.
    const byNumber = new Map<string, { person: Lead | Contact; number: string; key: string }>();
    for (const p of phonesOf(crm, record, country)) {
      for (const number of p.numbers) {
        const had = byNumber.get(number);
        if (!had || (had.person.type === 'lead' && had.person.convertedDealId)) byNumber.set(number, { person: p.person, number, key: `${p.person.id}:${number}` });
      }
    }
    return [...byNumber.values()];
  }, [crm, record, country]);
  const [chosen, setChosen] = useState<string | null>(null);
  const target = choices.find((c) => c.key === chosen) ?? choices[0] ?? null;
  const [draft, setDraft] = useState('');
  const [gif, setGif] = useState<GifItem | null>(null);
  // Files to send by WhatsApp (each its own message), and how far sending them has got.
  const [files, setFiles] = useState<File[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [dropping, setDropping] = useState(false);
  const pickRef = useRef<HTMLInputElement>(null);
  const [pickingGif, setPickingGif] = useState(false);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // The text that didn't go which is being sent again or let go of.
  const [handling, setHandling] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);

  // Which ways there are to write: WhatsApp when it's connected here, texts when a phone is set up with
  // LiferCompanion (paired with this computer, or signed in to the online account).
  const waReady = wa.available === true && wa.status?.state === 'open';
  const relayReady = (relay.available === true && (relay.snapshot?.devices.length ?? 0) > 0) || (textsOnline && hasTextingPhone(onlineTexts));
  const ways: MessageChannel[] = [...(waReady ? (['whatsapp'] as const) : []), ...(relayReady ? (['sms'] as const) : [])];
  const [way, setWay] = useState<MessageChannel | null>(null);
  const channel: MessageChannel | null = way && ways.includes(way) ? way : ways[0] ?? null;

  // Texts written here that the phone hasn't sent yet, or couldn't (a sent one is on the timeline under its own id).
  const pending = useMemo(() => {
    const numbers = new Set(choices.map((c) => c.number));
    const fresh = Date.now() - 2 * 60_000;
    const onTimeline = new Set(entries.flatMap((e) => (e.message?.channel === 'sms' ? [e.message.messageId] : [])));
    // Online, the account's texts are the ones shown (one the relay passed on is the same text).
    const texts = textsOnline ? onlineTexts.texts.filter((t) => t.status !== 'discarded').map(asRelayText) : (relay.snapshot?.outbox ?? []);
    return texts.filter((t) => {
      if (!numbers.has(t.number)) return false;
      if (t.status === 'sent') return !onTimeline.has(sentTextId(t.id)) && Date.parse(t.at ?? t.createdAt) > fresh;
      return true;
    });
  }, [relay.snapshot?.outbox, onlineTexts, textsOnline, choices, entries]);

  // The newest in view, as in a chat (also when a waiting text changes, e.g. to say why it didn't go).
  const pendingKey = pending.map((t) => `${t.id}:${t.status}`).join('|');
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [entries.length, pendingKey]);

  // A GIF loads after the conversation has scrolled to its end, and would push the end out of
  // view: while the end is in view, it's brought back each time one loads.
  const listRef = useRef<HTMLOListElement>(null);
  const shown = entries.length > 0 || pending.length > 0;
  useEffect(() => {
    const list = listRef.current;
    const end = endRef.current;
    if (!list || !end) return;
    let atEnd = true;
    const seen = new IntersectionObserver(([e]) => {
      atEnd = e?.isIntersecting ?? atEnd;
    });
    seen.observe(end);
    const loaded = (event: Event) => {
      if (event.target instanceof HTMLImageElement && atEnd) end.scrollIntoView({ block: 'end' });
    };
    list.addEventListener('load', loaded, true);
    return () => {
      seen.disconnect();
      list.removeEventListener('load', loaded, true);
    };
  }, [shown]);

  // Seen: the notifications about this conversation are read now.
  const unread = useMemo(() => {
    const sources = new Set(sourcesOf(crm, record));
    return crm.notifications.filter((n) => n.personId === personId && (n.kind === 'message' || n.kind === 'call') && !n.readAt && n.recordId !== undefined && sources.has(n.recordId)).map((n) => n.id);
  }, [crm, record, personId]);
  useEffect(() => {
    if (unread.length) markNotificationsRead(personId, unread);
  }, [unread, personId]);

  const days = useMemo(() => {
    const groups: { key: string; label: string; entries: CrmActivity[] }[] = [];
    for (const entry of entries) {
      const key = dayKey(entry.at);
      const last = groups[groups.length - 1];
      if (last?.key === key) last.entries.push(entry);
      else groups.push({ key, label: dayLabel(entry.at), entries: [entry] });
    }
    return groups;
  }, [entries]);
  const mixed = new Set(entries.flatMap((e) => (e.message ? [e.message.channel] : []))).size > 1;

  const label = RECORD_TYPES[record.type].label.toLowerCase();
  const who = target ? recordTitle(target.person) : recordTitle(record);
  const own = space.ownerId === personId;
  const logged = target ? logsMessages(target.person, space, personId) : own;
  const owner = firstName(everyone[space.ownerId]?.name ?? 'someone else');
  const nameOf = (entry: CrmActivity) => {
    const holder = ctx.lookup.get(entry.recordId);
    return holder ? recordTitle(holder) : who;
  };
  // A deal's or company's messages are with its people: each one they wrote says whose it is.
  const holderName = (entry: CrmActivity) => (entry.recordId === record.id || entry.message?.direction !== 'in' ? undefined : nameOf(entry));

  const remove = async (entry: CrmActivity) => {
    const what = entry.call ? 'call' : 'message';
    const ok = await confirmAction({
      title: `Take this ${what} off the timeline?`,
      description: `It’s taken off the timeline for everyone in this space, and isn’t put back. It stays on your phone.`,
      confirmLabel: entry.call ? 'Remove Call' : 'Remove Message',
    });
    if (!ok) return;
    if (entry.call) removeCallFromTimeline(personId, entry.id);
    else removeMessageFromTimeline(personId, entry.id);
  };

  // A text that didn't go: again (as a new text), or let go of.
  const handleStuck = async (text: RelayText, how: 'retry' | 'remove') => {
    setHandling(text.id);
    setProblem(null);
    try {
      if (how === 'retry') await retryTextTo(personId, text.id, country);
      else if (text.id.startsWith('ptext-')) await discardPhoneText(text.id);
      else await discardText(personId, text.id);
      if (!text.id.startsWith('ptext-')) await refreshRelay(personId);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setHandling(null);
    }
  };

  // An emoji goes where the cursor is (the picker stays open for more).
  const addEmoji = (emoji: string) => {
    const box = boxRef.current;
    const next = insertAtCursor(box, draft, emoji);
    setDraft(next.value);
    requestAnimationFrame(() => box?.setSelectionRange(next.caret, next.caret));
  };

  // A GIF from GIPHY plays as a GIF in WhatsApp; a text, or a GIF from elsewhere, carries its link.
  const gifGoes = gif ? messageGif(gif) : null;
  const gifAsLink = gifGoes !== null && (channel === 'sms' || !gifGoes.mp4);

  // Files go by WhatsApp (texts can't carry them), at most 100 MB each, ten at a time.
  const addFiles = (list: FileList | File[] | null) => {
    const added = [...(list ?? [])];
    if (added.length === 0) return;
    if (channel !== 'whatsapp') {
      setProblem(waReady ? 'Texts can’t carry files: switch to WhatsApp to send them.' : 'Files go by WhatsApp: link it in Settings → Phone to send them.');
      return;
    }
    const tooBig = added.filter((f) => f.size > FILE_LIMIT);
    setProblem(tooBig.length ? `${tooBig.map((f) => `“${f.name}”`).join(', ')} ${tooBig.length === 1 ? 'is' : 'are'} too big to send through LiferOS (100 MB at most). Send ${tooBig.length === 1 ? 'it' : 'them'} with WhatsApp on your phone.` : null);
    setFiles((now) => [...now, ...added.filter((f) => f.size <= FILE_LIMIT)].slice(0, 10));
    requestAnimationFrame(() => boxRef.current?.focus());
  };

  const send = async () => {
    const text = draft.trim();
    if ((!text && !gif && files.length === 0) || !target || !channel || sending) return;
    setSending(true);
    setProblem(null);
    try {
      if (channel === 'sms' || files.length === 0) {
        const words = gifGoes && gifAsLink ? [text, gifGoes.link].filter(Boolean).join('\n') : text;
        if (channel === 'sms') {
          await sendTextTo(personId, target.number, words, country);
          if (!textsOnline) await refreshRelay(personId);
        } else await sendWhatsAppTo(personId, target.number, words, country, gifGoes?.mp4 && !gifAsLink ? { mp4: gifGoes.mp4, url: gifGoes.shown } : undefined);
        setDraft('');
        setGif(null);
        return;
      }
      // Each file is its own WhatsApp message, the words going with the first (as WhatsApp does);
      // what went is taken out of the box at once, so a failure leaves only what's still to go.
      let words = text;
      if (gifGoes) {
        await sendWhatsAppTo(personId, target.number, gifAsLink ? [words, gifGoes.link].filter(Boolean).join('\n') : words, country, gifGoes.mp4 && !gifAsLink ? { mp4: gifGoes.mp4, url: gifGoes.shown } : undefined);
        words = '';
        setDraft('');
        setGif(null);
      }
      const queue = [...files];
      for (let i = 0; i < queue.length; i++) {
        setProgress({ done: i, total: queue.length });
        const caption = words.length <= CAPTION_LIMIT ? words : '';
        await sendWhatsAppFileTo(personId, target.number, queue[i]!, caption, country);
        setFiles((now) => now.filter((f) => f !== queue[i]));
        if (caption) {
          words = '';
          setDraft('');
        }
      }
      // Words too long to go with a file go after the files, as their own message.
      if (words) {
        await sendWhatsAppTo(personId, target.number, words, country);
        setDraft('');
      }
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setSending(false);
      setProgress(null);
    }
  };

  // Why there's no box to write in, when there isn't.
  let cannot: React.ReactNode = null;
  if (wa.available === null && relay.available === null && !textsOnline) cannot = '';
  else if (!canEdit) cannot = 'You can only view this space, so you can’t write from here.';
  else if (!target) cannot = record.type === 'lead' || record.type === 'contact' ? `Add a phone number to this ${label} to message them.` : `None of this ${label}’s people have a phone number yet.`;
  else if (!logged) cannot = `To write to ${firstName(who)} from here, put your messages with them on this timeline (above).`;
  else if (ways.length === 0) {
    if (wa.available === false && relay.available === false)
      cannot = textsOnline
        ? 'Texts go from your phone: sign in to LiferCompanion on it (its page, With your computer off). WhatsApp messages are written from LiferOS on your computer, where WhatsApp is linked.'
        : 'Write WhatsApp messages and texts from LiferOS on your computer, where WhatsApp and LiferCompanion are set up.';
    else if (wa.status?.state === 'unlinked' && !relayReady)
      cannot = (
        <>
          Link your WhatsApp, or set up your phone with LiferCompanion for texts, to write from here.{' '}
          <button type="button" className="crm-timeline__link" onClick={() => openSettings('phone')}>
            Settings → Phone
          </button>
        </>
      );
    else cannot = wa.status?.state === 'qr' ? 'Finish linking WhatsApp in Settings → Phone to write from here.' : wa.status?.problem ?? 'WhatsApp is connecting…';
  }

  const empty =
    choices.length === 0
      ? record.type === 'lead' || record.type === 'contact'
        ? `No phone number on this ${label} yet. Add one to see your WhatsApp messages, texts and calls with them here.`
        : `None of this ${label}’s people have a phone number yet.`
      : !logged
        ? `This space is ${owner}’s, so your messages and calls with ${who} only come here when you put them here.`
        : `Nothing with ${who} yet. WhatsApp messages, texts and calls show up here while LiferOS is open on the computer they’re set up on.`;

  // Files dropped on the conversation go in the box (by WhatsApp).
  const canDrop = cannot === null && channel === 'whatsapp';
  const hasFiles = (e: React.DragEvent) => [...e.dataTransfer.types].includes('Files');

  return (
    <div
      className="crm-messages-tab"
      data-dropping={dropping || undefined}
      onDragOver={(e) => {
        if (!canDrop || !hasFiles(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setDropping(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false);
      }}
      onDrop={(e) => {
        if (!canDrop || !hasFiles(e)) return;
        e.preventDefault();
        setDropping(false);
        addFiles(e.dataTransfer.files);
      }}
    >
      {dropping && <div className="crm-messages-tab__drop">Drop to send by WhatsApp to {firstName(who)}</div>}
      {successors.length > 0 && (
        <div className="crm-emails__bar">
          <span>
            This lead became{' '}
            {successors.map((c, i) => (
              <React.Fragment key={c.id}>
                {i > 0 && ', '}
                <button type="button" className="crm-timeline__link" onClick={() => navigate({ page: 'record', type: 'contact', id: c.id, tab: 'messages' })}>
                  {recordTitle(c)}
                </button>
              </React.Fragment>
            ))}
            , a contact: new messages and calls go on {successors.length > 1 ? 'their' : 'the contact’s'} timeline, and show here too.
          </span>
        </div>
      )}
      {!own && target && canEdit && (
        <div className="crm-emails__bar">
          <label className="crm-messages__log">
            <input type="checkbox" checked={logged} onChange={(e) => setMessagesLogged(personId, target.person, e.target.checked)} />
            Put my WhatsApp, texts and calls with {who} on this timeline
          </label>
          <span>Everyone in {owner}’s space sees what goes on it.</span>
        </div>
      )}
      {entries.length === 0 && pending.length === 0 ? (
        <p className="crm-empty-inline">{empty}</p>
      ) : (
        <ol ref={listRef} className="crm-chat" aria-label={`Messages and calls with ${who}`}>
          {days.map((day) => (
            <li key={day.key} className="crm-chat__day">
              <span className="crm-chat__date">{day.label}</span>
              {day.entries.map((entry) =>
                entry.call ? (
                  <CallLine key={entry.id} entry={entry} who={nameOf(entry)} onRemove={canEdit ? () => void remove(entry) : undefined} />
                ) : (
                  <MessageBubble key={entry.id} entry={entry} who={holderName(entry)} showChannel={mixed} onRemove={canEdit ? () => void remove(entry) : undefined} />
                ),
              )}
            </li>
          ))}
          {pending.length > 0 && (
            <li className="crm-chat__day">
              {pending.map((text) => (
                <PendingText
                  key={text.id}
                  text={text}
                  busy={handling === text.id}
                  onRetry={canEdit ? () => void handleStuck(text, 'retry') : undefined}
                  onRemove={canEdit ? () => void handleStuck(text, 'remove') : undefined}
                />
              ))}
            </li>
          )}
        </ol>
      )}
      {cannot !== null ? (
        cannot && <p className="crm-chat__cannot">{cannot}</p>
      ) : (
        <form
          className="crm-chat-composer"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          {(choices.length > 1 || ways.length > 1) && (
            <div className="crm-chat-composer__options">
              {ways.length > 1 && channel && (
                <SegmentedControl
                  ariaLabel="Send as"
                  value={channel}
                  onChange={(v) => setWay(v as MessageChannel)}
                  options={[
                    { value: 'whatsapp', label: 'WhatsApp' },
                    { value: 'sms', label: 'Text' },
                  ]}
                />
              )}
              {choices.length > 1 && (
                <select className="crm-input crm-select crm-chat-composer__to" value={target?.key ?? ''} onChange={(e) => setChosen(e.target.value)} aria-label="Write to">
                  {choices.map((c) => (
                    <option key={c.key} value={c.key}>
                      {recordTitle(c.person)} · {formatPhone(c.number)}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
          {gif && (
            <div className="crm-chat-composer__gif">
              <img src={gif.previewUrl} alt={gif.title} />
              <span>{gifAsLink ? 'Goes as a link to the GIF' : 'Plays as a GIF in WhatsApp'}</span>
              <button type="button" className="crm-icon-btn" onClick={() => setGif(null)} aria-label="Remove the GIF" title="Remove the GIF">
                <X size={14} />
              </button>
            </div>
          )}
          {files.length > 0 && (
            <div className="file-list crm-chat-composer__files" aria-label="Files to send">
              {files.map((f, i) => (
                <AttachedFile key={`${f.name}-${f.size}-${i}`} file={f} onRemove={sending ? undefined : () => setFiles((now) => now.filter((x) => x !== f))} />
              ))}
            </div>
          )}
          <div className="crm-chat-composer__row">
            <div className="crm-chat-composer__extras">
              <EmojiButton onPick={addEmoji} returnFocus={boxRef} />
              <button type="button" className="crm-icon-btn crm-chat-composer__gif-btn" onClick={() => setPickingGif(true)} aria-label="GIF" title="GIF">
                GIF
              </button>
              <button
                type="button"
                className="crm-icon-btn"
                onClick={() => pickRef.current?.click()}
                disabled={channel !== 'whatsapp' || sending}
                aria-label="Add files"
                title={channel === 'whatsapp' ? 'Add photos, videos or documents' : 'Texts can’t carry files: switch to WhatsApp'}
              >
                <Paperclip size={15} />
              </button>
              <input
                ref={pickRef}
                type="file"
                multiple
                hidden
                onChange={(e) => {
                  addFiles(e.target.files);
                  e.target.value = '';
                }}
              />
            </div>
            <textarea
              ref={boxRef}
              className="crm-input crm-textarea"
              rows={2}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send();
                }
              }}
              onPaste={(e) => {
                // A picture pasted (a screenshot…) goes along as a file.
                if (channel !== 'whatsapp' || e.clipboardData.files.length === 0) return;
                e.preventDefault();
                addFiles(e.clipboardData.files);
              }}
              placeholder={channel === 'sms' ? `Text ${firstName(who)}…` : files.length ? 'Add words to go with it…' : `WhatsApp ${firstName(who)}…`}
              aria-label={`${channel === 'sms' ? 'Text' : 'WhatsApp message'} to ${who}`}
            />
            <button type="submit" className="btn-modern-primary" disabled={(!draft.trim() && !gif && files.length === 0) || sending}>
              {progress && progress.total > 1 ? `Sending ${progress.done + 1} of ${progress.total}…` : sending ? 'Sending…' : 'Send'}
            </button>
          </div>
          <span className="t-footnote">
            Enter sends, Shift+Enter starts a new line · {channel === 'sms' ? 'A text from your phone' : 'WhatsApp'} to {target ? formatPhone(target.number) : ''}
          </span>
          {problem && (
            <span className="crm-chat-composer__problem" role="alert">
              {problem}
              {(draft.trim() || gif || files.length > 0) && !sending && (
                <>
                  {' '}
                  <button type="button" className="crm-timeline__link" onClick={() => void send()}>
                    Try again
                  </button>
                </>
              )}
            </span>
          )}
          <GifPickerDialog
            open={pickingGif}
            onClose={() => {
              setPickingGif(false);
              requestAnimationFrame(() => boxRef.current?.focus());
            }}
            onPick={setGif}
            purpose="message"
            currentUserId={personId}
          />
        </form>
      )}
      {/* The end is below the box to write in, which stays at the bottom of the screen: scrolled here, the newest message shows above the box, not under it. */}
      <div ref={endRef} />
    </div>
  );
};

