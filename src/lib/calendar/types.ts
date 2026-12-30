import type { PersonId } from '../../types';

/**
 * LiferOS's own calendar (Workspace → Calendar): the person's calendars and their events. Events are LiferOS data:
 * in this browser (IndexedDB) on this computer, or rows of theirs online (`cal_calendars`, `cal_events`, private to
 * them; other LiferOS people see only when they're busy, never what it is). A Google calendar the person connects is
 * one of their calendars too, kept in step both ways (lib/google/sync.ts). Their iCal addresses (Settings → The
 * Temple → Calendar) show alongside, read-only.
 *
 * Times: a timed event's start and end are instants (ISO, UTC); an all-day event's are days (YYYY-MM-DD, the end
 * the day after the last). `timeZone` is where it was planned, for repeats and for invitations.
 */

export type CalendarColor = 'blue' | 'green' | 'orange' | 'purple' | 'red' | 'teal' | 'yellow' | 'gray';
export const CALENDAR_COLORS: CalendarColor[] = ['blue', 'green', 'orange', 'purple', 'red', 'teal', 'yellow', 'gray'];

export interface CalendarInfo {
  id: string;
  ownerId: PersonId;
  name: string;
  color: CalendarColor;
  kind: 'own' | 'google';
  /** A Google calendar kept in step with this one. */
  google?: { calendarId: string; account: string; writable: boolean; syncToken?: string; syncedAt?: string };
  /** New events go here unless another is picked. */
  isDefault?: boolean;
  /** Not shown (the person unticked it). */
  hidden?: boolean;
  createdAt: string;
  updatedAt: string;
  deleted?: boolean;
}

export type ResponseStatus = 'needs-action' | 'accepted' | 'declined' | 'tentative';

export interface Attendee {
  name: string;
  email: string;
  status: ResponseStatus;
  optional?: boolean;
  /** What they wrote with their answer, or the time they proposed. */
  comment?: string;
  proposedStart?: string;
  proposedEnd?: string;
  respondedAt?: string;
}

export type ShowAs = 'busy' | 'free' | 'tentative' | 'away';

export interface CalEvent {
  id: string;
  calendarId: string;
  ownerId: PersonId;
  /** The iCalendar UID: the same in every calendar that has it (invitations, Google). */
  uid: string;
  /** Raised each time an invitation's details change, so calendars take the newest. */
  sequence: number;
  title: string;
  notes?: string;
  location?: string;
  /** Where it is, found with Odin's place search. */
  place?: { name: string; lat: number; lon: number };
  /** An online meeting: its link. */
  online?: { kind: 'meet' | 'link'; url: string; code?: string };
  start: string;
  end: string;
  allDay: boolean;
  timeZone: string;
  /** Repeats: an iCalendar RRULE ("FREQ=WEEKLY;BYDAY=MO,WE"). */
  rrule?: string;
  /** Repeats left out (their starts, as start is written). */
  exdates?: string[];
  /** One occurrence of a repeating event, changed: the series' id and which occurrence (its original start). */
  recurringId?: string;
  originalStart?: string;
  attendees: Attendee[];
  organizer?: { name: string; email: string };
  /** The person organises it (their invitations go from `mailboxId`). */
  isOrganizer: boolean;
  /** The mailbox invitations and answers go from. */
  mailboxId?: string;
  /** Someone else's invitation: the person's own answer. */
  myStatus?: ResponseStatus;
  showAs: ShowAs;
  private?: boolean;
  /** Reminders, minutes before it starts. */
  reminders: number[];
  status: 'confirmed' | 'tentative' | 'cancelled';
  /** What it came from or belongs with: an email, a page of notes, CRM records. */
  links?: { email?: { accountId: string; messageId: string; subject: string }; pageId?: string; recordIds?: string[] };
  /** Kept in step with Google: its id there, and a change waiting to go there. */
  google?: { calendarId: string; eventId?: string; etag?: string; pending?: 'save' | 'delete'; updated?: string };
  /** Invitations: when they last went, and to whom. */
  invitedAt?: string;
  createdAt: string;
  updatedAt: string;
  /** Taken out (kept a while so other devices and Google hear of it). */
  deleted?: boolean;
}

/** One time an event happens (a repeating event happens many times). */
export interface Occurrence {
  event: CalEvent;
  start: Date;
  end: Date;
  /** The event and this occurrence's start. */
  key: string;
  /** From a calendar the person subscribed to by address (read-only). */
  feed?: { calendar: string; title: string; location?: string };
}
