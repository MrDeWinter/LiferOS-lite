import type { PersonId } from '../../types';
import type { MailAccount, MailAddress } from '../mail/types';
import type { Attendee, CalEvent } from './types';
import { calendarState, ensureDefaultCalendar, newEventId, newUid, saveEvent } from './store';
import { calendarPrefsOf } from './prefs';
import { workspaceBridge } from '../workspaceBridge';
import { createNewDocument } from '../documents';
import { escapeHtmlText } from '../mail/display';
import { eventWhenText } from './invites';
import { crmState } from '../crm/store';
import { crmPeopleFor } from '../crm/emails';

/**
 * Meetings across LiferOS: one made from an email (dragged onto the calendar, or "A meeting…" in the reader) starts
 * with the email's people, its subject and a link back to it; a meeting's notes are a page in Pages (a Meetings
 * notebook, a chapter a month), linked both ways; meetings with CRM people are on their timelines. The meeting form
 * opens from anywhere (`openMeeting`), drawn by CalendarEverywhere.
 */

export interface MeetingRequest {
  /** An event to change, or a new one with these to start from. */
  event?: CalEvent;
  start?: Date;
  end?: Date;
  allDay?: boolean;
  title?: string;
  attendees?: MailAddress[];
  /** Made from this email. */
  fromEmail?: { accountId: string; messageId: string | null; subject: string; text?: string };
  /** Made from a CRM record (Book a meeting): it's linked, and its people are on it. */
  recordId?: string;
  /** Opens on "Find a time". */
  findTime?: boolean;
}

const EVENT = 'liferos:meeting';

export function openMeeting(request: MeetingRequest): void {
  window.dispatchEvent(new CustomEvent<MeetingRequest>(EVENT, { detail: request }));
}

export function onMeetingRequest(listener: (r: MeetingRequest) => void): () => void {
  const handler = (e: Event) => listener((e as CustomEvent<MeetingRequest>).detail);
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}

const roundUp = (d: Date, minutes = 30) => {
  const out = new Date(d);
  out.setSeconds(0, 0);
  out.setMinutes(Math.ceil(out.getMinutes() / minutes) * minutes);
  return out;
};

/** A new event as the form starts it (not saved yet). */
export function draftEvent(personId: PersonId, request: MeetingRequest, accounts: MailAccount[]): CalEvent {
  const prefs = calendarPrefsOf(personId);
  const calendar = ensureDefaultCalendar(personId);
  const start = request.start ?? roundUp(new Date(Date.now() + 15 * 60_000));
  const end = request.end ?? new Date(start.getTime() + prefs.defaultDuration * 60_000);
  const mailbox = accounts.find((a) => a.id === prefs.mailboxId) ?? accounts.find((a) => a.id === request.fromEmail?.accountId) ?? accounts[0];
  const mine = new Set(accounts.map((a) => a.email.toLowerCase()));
  const seen = new Set<string>();
  const attendees: Attendee[] = (request.attendees ?? [])
    .filter((a) => a.address && !mine.has(a.address.toLowerCase()) && !seen.has(a.address.toLowerCase()) && seen.add(a.address.toLowerCase()))
    .map((a) => ({ name: a.name, email: a.address.toLowerCase(), status: 'needs-action' as const }));
  const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const records = request.recordId ? [request.recordId] : crmLinksFor(personId, attendees.map((a) => a.email));
  return {
    id: newEventId(),
    calendarId: calendar.id,
    ownerId: personId,
    uid: newUid(),
    sequence: 0,
    title: request.title ?? '',
    notes: request.fromEmail?.text ? request.fromEmail.text.slice(0, 2000) : undefined,
    start: request.allDay ? day(start) : start.toISOString(),
    end: request.allDay ? day(new Date(start.getTime() + 86_400_000)) : end.toISOString(),
    allDay: Boolean(request.allDay),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    attendees,
    organizer: mailbox ? { name: mailbox.name, email: mailbox.email } : undefined,
    isOrganizer: true,
    mailboxId: mailbox?.id,
    showAs: 'busy',
    reminders: [prefs.defaultReminder],
    status: 'confirmed',
    links: {
      ...(request.fromEmail?.messageId ? { email: { accountId: request.fromEmail.accountId, messageId: request.fromEmail.messageId, subject: request.fromEmail.subject } } : {}),
      ...(records.length ? { recordIds: records } : {}),
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

/** The CRM people a meeting is with (their records), by the attendees' addresses. */
export function crmLinksFor(personId: PersonId, emails: string[]): string[] {
  const s = crmState();
  if (s.status !== 'ready' || !emails.length) return [];
  return [...new Set(crmPeopleFor(s, personId, emails).map((m) => m.record.id))];
}

/**
 * A page for a meeting's notes in Pages (a "Meetings" notebook, a chapter for the month), started with when, who and
 * what it's about, and linked both ways. Answers the page's id (opened in the Workspace by the caller).
 */
export function meetingNotesPage(personId: PersonId, event: CalEvent): string {
  const ws = workspaceBridge();
  if (!ws || ws.personId !== personId) throw new Error('Pages aren’t open in this window yet. Open the Workspace once, then try again.');
  if (event.links?.pageId && ws.documents().some((d) => d.id === event.links!.pageId)) return event.links.pageId;
  let notebook = ws.notebooks().find((n) => n.name === 'Meetings');
  if (!notebook) {
    notebook = { id: `nb-meetings-${Date.now().toString(36)}`, name: 'Meetings', icon: '🗓️', chapters: [] };
    ws.addNotebook(notebook);
  }
  const start = new Date(event.allDay ? `${event.start}T12:00:00` : event.start);
  const month = start.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  let chapter = (notebook.chapters ?? []).find((c) => c.name === month);
  if (!chapter) {
    chapter = { id: `ch-${start.getFullYear()}-${start.getMonth() + 1}-${Math.random().toString(36).slice(2, 5)}`, name: month };
    ws.updateNotebook(notebook.id, { chapters: [...(notebook.chapters ?? []), chapter] });
  }
  const doc = createNewDocument('doc', notebook.id, chapter.id);
  doc.id = `doc-meeting-${Date.now().toString(36)}`;
  doc.title = `${event.title || 'Meeting'} — ${start.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
  doc.icon = '🗓️';
  doc.tags = ['Meeting'];
  const who = [event.organizer?.name || event.organizer?.email, ...event.attendees.map((a) => a.name || a.email)].filter(Boolean).map((n) => escapeHtmlText(n!));
  doc.content = [
    `<p><strong>When:</strong> ${escapeHtmlText(eventWhenText(event))}</p>`,
    who.length ? `<p><strong>Who:</strong> ${who.join(', ')}</p>` : '',
    event.location ? `<p><strong>Where:</strong> ${escapeHtmlText(event.location)}</p>` : '',
    event.online?.url ? `<p><strong>Join:</strong> <a href="${escapeHtmlText(event.online.url)}">${escapeHtmlText(event.online.url)}</a></p>` : '',
    '<h2>Agenda</h2>',
    event.notes?.trim() ? `<p>${escapeHtmlText(event.notes.trim()).replace(/\n/g, '<br>')}</p>` : '<ul><li><p></p></li></ul>',
    '<h2>Notes</h2><p></p>',
    '<h2>Actions</h2><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p></p></li></ul>',
  ].join('');
  ws.addDoc(doc);
  const latest = calendarState().events.find((e) => e.id === event.id) ?? event;
  saveEvent({ ...latest, links: { ...(latest.links ?? {}), pageId: doc.id } });
  return doc.id;
}
