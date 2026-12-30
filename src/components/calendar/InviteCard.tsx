import React, { useEffect, useMemo, useState } from 'react';
import { CalendarCheck, CalendarClock, CalendarX, Check, HelpCircle, MapPin, Video, X } from 'lucide-react';
import type { MailAccount, MailMessage } from '../../lib/mail/types';
import { readInvites } from '../../lib/calendar/ics';
import { answerInvitation, eventWhenText, handleInviteEmail } from '../../lib/calendar/invites';
import { calendarState, deleteEvent, liveEvents, useCalendarState } from '../../lib/calendar/store';
import { occurrencesBetween, timesOf } from '../../lib/calendar/recur';
import { usePeople } from '../../lib/people';
import { dateLocale } from '../../lib/region';
import type { ResponseStatus } from '../../lib/calendar/types';
import { openCalendarAt } from './calendarNav';

/**
 * An invitation in an email, shown as one: what, when, where, who sent it, what else is in the person's calendar
 * then, and Accept, Tentative and Decline (the answer goes to the organiser from this mailbox, and the calendar
 * keeps it). An answer to one of the person's own invitations says who's coming; a cancellation takes it out.
 */
export const InviteCard: React.FC<{ account: MailAccount; message: MailMessage; folder: string; onNotice: (text: string) => void }> = ({ account, message, onNotice }) => {
  const { me } = usePeople();
  const cal = useCalendarState();
  const [busy, setBusy] = useState<ResponseStatus | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const read = useMemo(() => (message.calendar ? (readInvites(message.calendar.ics, message.calendar.method) ?? []) : []), [message.calendar]);
  const invite = read[0];

  // Opening it puts it in the calendar (or brings it up to date), as the Inbox watch would have.
  useEffect(() => {
    if (cal.status === 'ready' && message.calendar) handleInviteEmail(me.id, account, message);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cal.status, message.messageId]);

  if (!invite) return null;
  const event = cal.events.find((e) => e.uid === invite.uid && !e.deleted && (invite.recurrenceId ? e.originalStart === invite.recurrenceId : !e.recurringId));
  const { start, end } = timesOf(invite);
  const clashes = occurrencesBetween(liveEvents(cal).filter((e) => e.uid !== invite.uid && e.showAs !== 'free'), start, end);
  const whenText = eventWhenText(invite);
  const fromMe = invite.organizer?.email === account.email.toLowerCase();

  const answer = async (status: ResponseStatus) => {
    const now = calendarState().events.find((e) => e.uid === invite.uid && !e.deleted);
    if (!now) return setProblem('It isn’t in your calendar yet. Try again in a moment.');
    setBusy(status);
    setProblem(null);
    try {
      await answerInvitation(me.id, account, now, status, note.trim() || undefined);
      onNotice(status === 'accepted' ? 'Accepted: it’s in your calendar.' : status === 'declined' ? 'Declined: they’ve been told.' : 'Tentative: they’ve been told.');
      setNote('');
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };

  if (invite.method === 'REPLY' || invite.method === 'COUNTER') {
    const who = invite.attendees[0];
    const word = who?.status === 'accepted' ? 'is coming' : who?.status === 'declined' ? 'isn’t coming' : who?.status === 'tentative' ? 'might come' : 'answered';
    return (
      <div className="cal-invite" data-kind="reply">
        <CalendarCheck size={16} />
        <div className="cal-invite__body">
          <strong>
            {who?.name || who?.email || 'Someone'} {word}
          </strong>
          <span>
            {invite.title} · {whenText}
          </span>
          {invite.method === 'COUNTER' && <span>They proposed {new Date(invite.start).toLocaleString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} instead.</span>}
          {invite.comment && <span>“{invite.comment}”</span>}
        </div>
        {event && (
          <button type="button" className="btn-modern-ghost" onClick={() => openCalendarAt(event.id)}>
            In the calendar
          </button>
        )}
      </div>
    );
  }

  if (invite.method === 'CANCEL' || invite.status === 'cancelled') {
    return (
      <div className="cal-invite" data-kind="cancel">
        <CalendarX size={16} />
        <div className="cal-invite__body">
          <strong>Cancelled: {invite.title}</strong>
          <span>{whenText}</span>
        </div>
        {event && (
          <button
            type="button"
            className="btn-modern-ghost"
            onClick={() => {
              deleteEvent(event.id);
              onNotice('Taken out of your calendar.');
            }}
          >
            Take It Out
          </button>
        )}
      </div>
    );
  }

  const mine = event?.myStatus;
  return (
    <div className="cal-invite" data-kind="request">
      <CalendarClock size={16} />
      <div className="cal-invite__body">
        <strong>{invite.title}</strong>
        <span>
          {whenText}
          {invite.rrule ? ' · repeats' : ''}
        </span>
        {invite.location && (
          <span>
            <MapPin size={11} /> {invite.location}
          </span>
        )}
        {event?.online?.url && (
          <a href={event.online.url} target="_blank" rel="noreferrer" className="cal-link">
            <Video size={11} /> Join online
          </a>
        )}
        <span className="cal-note">
          From {invite.organizer?.name || invite.organizer?.email || 'someone'} · {invite.attendees.length} {invite.attendees.length === 1 ? 'person' : 'people'} invited
        </span>
        {clashes.length > 0 ? (
          <span className="cal-invite__clash">
            Clashes with {clashes
              .slice(0, 2)
              .map((c) => c.event.title || 'an event')
              .join(' and ')}
            {clashes.length > 2 ? ` and ${clashes.length - 2} more` : ''}
          </span>
        ) : (
          <span className="cal-invite__free">Nothing else in your calendar then.</span>
        )}
        {problem && <span className="cal-invite__problem">{problem}</span>}
      </div>
      {!fromMe && (
        <div className="cal-invite__answer">
          {mine && mine !== 'needs-action' && <span className="cal-status" data-status={mine}>{mine === 'accepted' ? 'You’re going' : mine === 'declined' ? 'You declined' : 'You said maybe'}</span>}
          <input className="crm-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="A note with your answer (optional)" aria-label="A note with your answer" />
          <div className="cal-invite__buttons">
            <button type="button" className="btn-modern-primary" onClick={() => void answer('accepted')} disabled={busy !== null}>
              <Check size={13} /> {busy === 'accepted' ? 'Sending…' : 'Accept'}
            </button>
            <button type="button" className="btn-modern-secondary" onClick={() => void answer('tentative')} disabled={busy !== null}>
              <HelpCircle size={13} /> Tentative
            </button>
            <button type="button" className="btn-modern-secondary" onClick={() => void answer('declined')} disabled={busy !== null}>
              <X size={13} /> Decline
            </button>
          </div>
        </div>
      )}
      {event && (
        <button type="button" className="btn-modern-ghost cal-invite__open" onClick={() => openCalendarAt(event.id)}>
          In the calendar
        </button>
      )}
    </div>
  );
};
