import { useEffect, useRef } from 'react';
import type { PersonId } from '../../types';
import type { MailAccount, MailMessage, OutgoingMail } from '../mail/types';
import type { Attendee, CalEvent, ResponseStatus } from './types';
import { readInvites, writeInvite, meetingLinkIn, type ReadInvite } from './ics';
import { calendarState, ensureDefaultCalendar, newEventId, saveEvent } from './store';
import { timesOf } from './recur';
import { mailAccountsOf } from '../mail/accounts';
import { newerMessages, openMessage, sendMail } from '../mail/relay';
import { escapeHtmlText, htmlToText, textToHtml } from '../mail/display';
import { logSentEmail } from '../mail/crmMail';
import { dateLocale } from '../region';
import { useLeader } from '../leader';
import { personStore } from '../mail/localStore';

/**
 * Invitations, the way mail apps do them: a meeting's invitation goes from the person's own mailbox to everyone on
 * it, carrying the meeting as iCalendar (REQUEST), so their calendars add it and show Accept, Tentative and Decline.
 * Their answers come back as emails (REPLY), which LiferOS reads to mark who's coming. Changing a meeting sends it
 * again (a higher SEQUENCE), cancelling sends CANCEL. An invitation that comes in shows as one in Mail, lands in the
 * calendar as "not answered yet", and the person's answer goes back the same way.
 */

export function eventWhenText(e: Pick<CalEvent, 'start' | 'end' | 'allDay' | 'timeZone'>): string {
  const { start, end } = timesOf(e);
  const locale = dateLocale();
  if (e.allDay) {
    const last = new Date(end.getTime() - 86_400_000);
    const day = (d: Date) => d.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    return last.toDateString() === start.toDateString() ? `${day(start)}, all day` : `${day(start)} – ${day(last)}, all day`;
  }
  const date = start.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const time = (d: Date) => d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const sameDay = start.toDateString() === end.toDateString();
  return `${date}, ${time(start)}–${sameDay ? time(end) : `${end.toLocaleDateString(locale, { day: 'numeric', month: 'short' })} ${time(end)}`}`;
}

/** The words an invitation's email carries (mail apps show the calendar part as the invitation above them). */
function invitationHtml(e: CalEvent, heading: string): string {
  const rows = [
    `<p style="font-size:16px;margin:0 0 8px"><strong>${escapeHtmlText(heading)}</strong></p>`,
    `<p style="margin:0 0 4px"><strong>When:</strong> ${escapeHtmlText(eventWhenText(e))}${e.timeZone ? ` (${escapeHtmlText(e.timeZone)})` : ''}</p>`,
  ];
  if (e.online?.url) rows.push(`<p style="margin:0 0 4px"><strong>Join:</strong> <a href="${escapeHtmlText(e.online.url)}">${escapeHtmlText(e.online.url)}</a></p>`);
  if (e.location) rows.push(`<p style="margin:0 0 4px"><strong>Where:</strong> ${escapeHtmlText(e.location)}</p>`);
  if (e.attendees.length) rows.push(`<p style="margin:0 0 4px"><strong>Who:</strong> ${escapeHtmlText([e.organizer?.name || e.organizer?.email, ...e.attendees.map((a) => a.name || a.email)].filter(Boolean).join(', '))}</p>`);
  if (e.notes?.trim()) rows.push(`<div style="margin-top:12px">${textToHtml(e.notes.trim())}</div>`);
  return rows.join('');
}

function mailboxFor(personId: PersonId, e: Pick<CalEvent, 'mailboxId'>, email?: string): MailAccount | null {
  const accounts = mailAccountsOf(personId);
  return accounts.find((a) => a.id === e.mailboxId) ?? (email ? accounts.find((a) => a.email.toLowerCase() === email.toLowerCase()) : undefined) ?? accounts[0] ?? null;
}

/**
 * Sends a meeting's invitation (or its cancellation) from the person's mailbox to everyone on it, and goes on the CRM
 * timelines of the CRM people it's to, as any email the person sends does. Answers who it went to.
 */
export async function sendInvitation(personId: PersonId, event: CalEvent, method: 'REQUEST' | 'CANCEL', onlyTo?: string[]): Promise<string[]> {
  const account = mailboxFor(personId, event);
  if (!account) throw new Error('There’s no mailbox on this device to send the invitation from. Add yours in Mail.');
  const me = account.email.toLowerCase();
  const to = event.attendees.filter((a) => a.email.toLowerCase() !== me && (!onlyTo || onlyTo.includes(a.email.toLowerCase())));
  if (!to.length) return [];
  const organizer = event.organizer ?? { name: account.name, email: account.email };
  const withMe: CalEvent = { ...event, organizer, mailboxId: account.id };
  const ics = writeInvite(withMe, method, { name: account.name, email: account.email });
  const heading = method === 'CANCEL' ? `Cancelled: ${event.title}` : event.invitedAt ? `Changed: ${event.title}` : `Invitation: ${event.title}`;
  const html = invitationHtml(withMe, heading);
  const mail: OutgoingMail = {
    to: to.map((a) => ({ name: a.name, address: a.email })),
    cc: [],
    bcc: [],
    subject: `${heading} @ ${eventWhenText(event)}`,
    html,
    text: htmlToText(html),
    files: [],
    icalEvent: { method, content: ics },
  };
  const result = await sendMail(account, mail);
  logSentEmail(personId, account, { mail, text: mail.text, messageId: result.messageId, date: new Date().toISOString() }, event.links?.recordIds?.[0]);
  return to.map((a) => a.email);
}

/** The person's answer to an invitation: it goes to the organiser, and the calendar keeps it. */
export async function answerInvitation(personId: PersonId, account: MailAccount, event: CalEvent, status: ResponseStatus, comment?: string): Promise<void> {
  if (!event.organizer?.email) throw new Error('The invitation doesn’t say who sent it, so there’s nobody to answer.');
  const me = { name: account.name, email: account.email, status, comment };
  const ics = writeInvite(event, 'REPLY', me);
  const word = status === 'accepted' ? 'Accepted' : status === 'declined' ? 'Declined' : 'Tentative';
  const text = `${account.name || account.email} ${status === 'accepted' ? 'accepted' : status === 'declined' ? 'declined' : 'tentatively accepted'} this invitation.${comment ? `\n\n${comment}` : ''}`;
  await sendMail(account, {
    to: [{ name: event.organizer.name, address: event.organizer.email }],
    cc: [],
    bcc: [],
    subject: `${word}: ${event.title} @ ${eventWhenText(event)}`,
    html: textToHtml(text),
    text,
    files: [],
    icalEvent: { method: 'REPLY', content: ics },
  });
  const mine = account.email.toLowerCase();
  saveEvent({
    ...event,
    myStatus: status,
    showAs: status === 'declined' ? 'free' : status === 'tentative' ? 'tentative' : 'busy',
    attendees: event.attendees.map((a) => (a.email.toLowerCase() === mine ? { ...a, status, respondedAt: new Date().toISOString() } : a)),
  });
}

// ---- What comes in -------------------------------------------------------------------------------------------------

/** An invitation in the calendar: the one already there (by UID and occurrence), or a new one. */
function existing(personId: PersonId, uid: string, recurrenceId?: string): CalEvent | undefined {
  const s = calendarState();
  return s.events.find((e) => e.ownerId === personId && e.uid === uid && !e.deleted && (recurrenceId ? e.originalStart === recurrenceId : !e.recurringId));
}

/** Puts an invitation someone sent into the calendar, as not answered yet (or updates it to its newest version). */
export function takeInInvitation(personId: PersonId, account: MailAccount, read: ReadInvite, email?: { messageId: string | null; subject: string }): CalEvent | null {
  const have = existing(personId, read.uid, read.recurrenceId);
  if (have && have.sequence > read.sequence) return have;
  if (read.method === 'CANCEL') {
    if (!have) return null;
    return saveEvent({ ...have, status: 'cancelled', sequence: read.sequence });
  }
  const calendar = ensureDefaultCalendar(personId);
  const mine = account.email.toLowerCase();
  const myAnswer = have?.myStatus ?? read.attendees.find((a) => a.email === mine)?.status ?? 'needs-action';
  const master = read.recurrenceId ? existing(personId, read.uid) : undefined;
  const link = meetingLinkIn(read.url, read.location, read.notes);
  const event: CalEvent = {
    id: have?.id ?? newEventId(),
    calendarId: have?.calendarId ?? calendar.id,
    ownerId: personId,
    uid: read.uid,
    sequence: read.sequence,
    title: read.title,
    notes: read.notes,
    location: read.location,
    online: link ? { kind: /meet\.google\.com/.test(link) ? 'meet' : 'link', url: link } : have?.online,
    start: read.start,
    end: read.end,
    allDay: read.allDay,
    timeZone: read.timeZone,
    rrule: read.rrule,
    recurringId: master?.id,
    originalStart: read.recurrenceId,
    attendees: read.attendees,
    organizer: read.organizer,
    isOrganizer: false,
    mailboxId: account.id,
    myStatus: myAnswer,
    showAs: myAnswer === 'declined' ? 'free' : myAnswer === 'accepted' ? 'busy' : 'tentative',
    reminders: have?.reminders ?? [15],
    status: read.status,
    links: { ...(have?.links ?? {}), ...(email?.messageId ? { email: { accountId: account.id, messageId: email.messageId, subject: email.subject } } : {}) },
    createdAt: have?.createdAt ?? new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  return saveEvent(event);
}

/** An answer to one of the person's invitations: who said yes, no or maybe, or proposed another time. */
export function takeInAnswer(personId: PersonId, read: ReadInvite): CalEvent | null {
  const have = existing(personId, read.uid, read.recurrenceId) ?? existing(personId, read.uid);
  if (!have || !have.isOrganizer) return null;
  let changed = false;
  const attendees: Attendee[] = have.attendees.map((a) => {
    const answer = read.attendees.find((r) => r.email === a.email.toLowerCase());
    if (!answer || answer.status === a.status) return a;
    changed = true;
    return { ...a, status: answer.status, comment: read.comment ?? a.comment, respondedAt: new Date().toISOString(), ...(read.method === 'COUNTER' ? { proposedStart: read.start, proposedEnd: read.end } : {}) };
  });
  // Someone forwarded it on and answered: they're on it now.
  for (const r of read.attendees) {
    if (!attendees.some((a) => a.email.toLowerCase() === r.email)) {
      attendees.push({ ...r, respondedAt: new Date().toISOString() });
      changed = true;
    }
  }
  return changed ? saveEvent({ ...have, attendees }) : have;
}

/** Reads an email's invitation part and does what it says (for the reader, and the watch below). */
export function handleInviteEmail(personId: PersonId, account: MailAccount, message: Pick<MailMessage, 'calendar' | 'messageId' | 'subject'>): ReadInvite[] {
  if (!message.calendar) return [];
  const reads = readInvites(message.calendar.ics, message.calendar.method) ?? [];
  for (const read of reads) {
    if (read.method === 'REPLY' || read.method === 'COUNTER') takeInAnswer(personId, read);
    else if (read.method === 'REQUEST' || read.method === 'CANCEL' || read.method === 'PUBLISH') takeInInvitation(personId, account, read, message);
  }
  return reads;
}

// ---- Watching the Inbox for invitations and answers --------------------------------------------------------------

const watchStore = personStore<{ upTo: Record<string, number> }>('liferos.calendar.invites.v1', { upTo: {} });
const WATCH_EVERY_MS = 2 * 60_000;

/**
 * While LiferOS is open (one window per person): new emails in each mailbox's Inbox that carry a calendar part are
 * read, so invitations land in the calendar and answers mark who's coming, without the person opening each one.
 */
export function useInviteWatch(personId: PersonId, accounts: MailAccount[], ready: boolean): void {
  const leader = useLeader(`liferos-calendar-invites-${personId}`);
  const latest = useRef(accounts);
  latest.current = accounts;
  useEffect(() => {
    if (!leader || !ready) return;
    let running = false;
    const tick = async () => {
      if (running) return;
      running = true;
      try {
        for (const account of latest.current) {
          const upTo = watchStore.read(personId).upTo[account.id] ?? 0;
          const { messages } = await newerMessages(account, 'INBOX', upTo).catch(() => ({ messages: [] }));
          if (!messages.length) continue;
          const newest = Math.max(...messages.map((m) => m.uid));
          // The first look only notes where the Inbox is (invitations already there are read when opened).
          if (upTo === 0) {
            watchStore.update(personId, (s) => ({ upTo: { ...s.upTo, [account.id]: newest } }));
            continue;
          }
          for (const m of messages.filter((x) => x.invite).sort((a, b) => a.uid - b.uid)) {
            try {
              const full = await openMessage(account, 'INBOX', m.uid, true);
              handleInviteEmail(personId, account, full);
            } catch {
              // the next one still goes
            }
          }
          watchStore.update(personId, (s) => ({ upTo: { ...s.upTo, [account.id]: Math.max(s.upTo[account.id] ?? 0, newest) } }));
        }
      } finally {
        running = false;
      }
    };
    const first = window.setTimeout(() => void tick(), 8000);
    const timer = window.setInterval(() => void tick(), WATCH_EVERY_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [leader, ready, personId]);
}
