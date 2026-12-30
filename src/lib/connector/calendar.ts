import type { AgentRef, PersonId } from '../../types/crm';
import type { Attendee, CalEvent, ShowAs } from '../calendar/types';
import { calendarState, deleteEvent, ensureDefaultCalendar, liveEvents, saveEvent, visibleCalendars } from '../calendar/store';
import { dayString, occurrencesBetween, timesOf } from '../calendar/recur';
import { calendarPrefsOf } from '../calendar/prefs';
import { busyOf, freeTimes } from '../calendar/busy';
import { draftEvent } from '../calendar/meetings';
import { sendInvitation } from '../calendar/invites';
import { logMeetingOnTimelines } from '../calendar/crmMeetings';
import { googleReady, newMeetLink } from '../google/account';
import { mailAccountsOf } from '../mail/accounts';
import { parseAddresses } from '../mail/display';
import { crmState, isPrivateSpace, requestApproval } from '../crm/store';
import { currentOnlinePeople, supabaseClient } from '../supabase';
import { allows } from './areas.mjs';
import { Refused, clean, type ConnectorJob, type People } from './shared';

/**
 * The calendar for AI apps (Settings → AI connections, area `calendar`; tools/calendar.mjs): the person's own calendar
 * in LiferOS, through the same store and steps as Workspace → Calendar. An agent's events and changes are marked as
 * its own in their notes' history; invitations go from the person's mailbox only as they allowed (never, ask first,
 * allowed). Other people's busy times come back as busy blocks only. Google's sign-in never leaves LiferOS.
 */

type Args = Record<string, unknown>;
type Answer = { result: unknown; summary: string };
const MAX_DAYS = 62;

class CalendarWork {
  constructor(
    readonly personId: PersonId,
    readonly people: People,
    readonly job: ConnectorJob,
  ) {}
  get c() {
    return this.job.connection;
  }
  get agent(): AgentRef {
    return { name: this.job.agent.name, ...(this.job.agent.via ? { via: this.job.agent.via } : {}), connectionId: this.c.id };
  }
  allows(need: string) {
    return allows(this.c.access, 'calendar', need);
  }
}

function ready(personId: PersonId) {
  const s = calendarState();
  if (s.status !== 'ready' || s.personId !== personId) throw new Refused('LiferOS is still opening the calendar. Try again in a moment.');
  return s;
}

function moment(value: unknown, what: string): Date {
  const s = clean(value, 60);
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00`) : new Date(s);
  if (!s || Number.isNaN(d.getTime())) throw new Refused(`${what} is a moment in ISO 8601 ("2026-11-05T09:00:00+01:00") or a day ("2026-11-05").`);
  return d;
}

/** An event as an agent sees it (a private one only as its times). */
function eventLine(e: CalEvent, start?: Date, end?: Date) {
  const t = start && end ? { start, end } : timesOf(e);
  const calendar = calendarState().calendars.find((c) => c.id === e.calendarId);
  if (e.private) return { id: e.id, title: 'Private', start: t.start.toISOString(), end: t.end.toISOString(), allDay: e.allDay, calendar: calendar?.name };
  return {
    id: e.id,
    title: e.title,
    start: e.allDay ? dayString(t.start) : t.start.toISOString(),
    end: e.allDay ? dayString(t.end) : t.end.toISOString(),
    allDay: e.allDay,
    timeZone: e.timeZone,
    calendar: calendar?.name,
    ...(e.location ? { location: e.location } : {}),
    ...(e.online ? { online: e.online.url } : {}),
    ...(e.rrule ? { repeats: e.rrule } : {}),
    organizer: e.organizer?.email,
    youOrganise: e.isOrganizer,
    ...(e.isOrganizer ? {} : { yourAnswer: e.myStatus ?? 'needs-action' }),
    attendees: e.attendees.map((a) => ({ name: a.name || undefined, email: a.email, answer: a.status })),
    showAs: e.showAs,
    invitationsSent: Boolean(e.invitedAt),
  };
}

function eventOf(work: CalendarWork, id: unknown): CalEvent {
  const s = ready(work.personId);
  const e = s.events.find((x) => x.id === clean(id, 120) && !x.deleted);
  if (!e) throw new Refused('There’s no event with that id. calendar_list_events gives them.');
  return e;
}

function attendeesFrom(personId: PersonId, value: unknown, before: Attendee[] = []): Attendee[] {
  if (value === undefined) return before;
  if (!Array.isArray(value)) throw new Refused('attendees is a list of email addresses.');
  const parsed = parseAddresses(value.map((v) => clean(v, 300)).join(', '));
  if (parsed.invalid.length) throw new Refused(`These aren’t email addresses: ${parsed.invalid.join(', ')}.`);
  const me = new Set(mailAccountsOf(personId).map((a) => a.email.toLowerCase()));
  return parsed.valid.filter((a) => !me.has(a.address)).map((a) => before.find((b) => b.email === a.address) ?? { name: a.name, email: a.address, status: 'needs-action' as const });
}

/** The fields an agent gave, onto an event. */
async function applyFields(work: CalendarWork, e: CalEvent, args: Args): Promise<CalEvent> {
  const next: CalEvent = { ...e };
  if (args.title !== undefined) next.title = clean(args.title, 300) || next.title;
  if (args.allDay !== undefined) next.allDay = Boolean(args.allDay);
  if (args.start !== undefined || args.end !== undefined) {
    const start = moment(args.start ?? e.start, 'start');
    const end = moment(args.end ?? e.end, 'end');
    if (end <= start) throw new Refused('It has to end after it starts.');
    next.start = next.allDay ? dayString(start) : start.toISOString();
    next.end = next.allDay ? dayString(end) : end.toISOString();
  }
  if (args.timeZone !== undefined) next.timeZone = clean(args.timeZone, 80) || next.timeZone;
  if (args.location !== undefined) next.location = clean(args.location, 300) || undefined;
  if (args.notes !== undefined) next.notes = clean(args.notes, 8000) || undefined;
  if (args.attendees !== undefined) next.attendees = attendeesFrom(work.personId, args.attendees, e.attendees);
  if (args.calendarId !== undefined) {
    const calendar = visibleCalendars(calendarState()).find((c) => c.id === clean(args.calendarId, 120));
    if (!calendar) throw new Refused('There’s no calendar with that id. calendar_list_calendars gives them.');
    if (calendar.kind === 'google' && !calendar.google?.writable) throw new Refused(`“${calendar.name}” can only be read.`);
    next.calendarId = calendar.id;
  }
  if (args.repeats !== undefined) next.rrule = clean(args.repeats, 300) === 'none' ? undefined : clean(args.repeats, 300).replace(/^RRULE:/i, '') || undefined;
  if (args.reminderMinutes !== undefined) next.reminders = [Math.max(0, Math.min(10080, Number(args.reminderMinutes) || 0))];
  if (args.showAs !== undefined) next.showAs = (['busy', 'free', 'tentative', 'away'].includes(String(args.showAs)) ? args.showAs : next.showAs) as ShowAs;
  if (args.private !== undefined) next.private = Boolean(args.private) || undefined;
  if (args.online === 'none') next.online = undefined;
  if (args.online === 'meet' && !next.online) {
    if (!googleReady(work.personId)) throw new Refused('A Google Meet link needs the person’s Google connection (Settings → Calendar), which isn’t there.');
    const link = await newMeetLink(work.personId);
    next.online = { kind: 'meet', url: link.url, code: link.code };
  }
  const changed = e.start !== next.start || e.end !== next.end || e.title !== next.title || e.location !== next.location || e.online?.url !== next.online?.url || (e.rrule ?? '') !== (next.rrule ?? '');
  if (changed && e.invitedAt) next.sequence = e.sequence + 1;
  return next;
}

const HANDLERS: Record<string, (work: CalendarWork, args: Args) => Promise<Answer> | Answer> = {
  calendar_list_calendars(work) {
    const s = ready(work.personId);
    const calendars = visibleCalendars(s).map((c) => ({ id: c.id, name: c.name, kind: c.kind, default: Boolean(c.isDefault), ...(c.kind === 'google' ? { google: true, readOnly: !c.google?.writable } : {}) }));
    return { result: { calendars }, summary: `Listed ${calendars.length} calendar${calendars.length === 1 ? '' : 's'}` };
  },
  calendar_list_events(work, args) {
    const s = ready(work.personId);
    const from = moment(args.from, 'from');
    const to = moment(args.to, 'to');
    if (to <= from) throw new Refused('to comes after from.');
    if (to.getTime() - from.getTime() > MAX_DAYS * 86_400_000) throw new Refused(`At most ${MAX_DAYS} days at a time.`);
    const only = clean(args.calendarId, 120);
    const list = occurrencesBetween(
      liveEvents(s).filter((e) => !only || e.calendarId === only),
      from,
      to,
    ).slice(0, 400);
    return { result: { events: list.map((o) => eventLine(o.event, o.start, o.end)) }, summary: `Listed ${list.length} event${list.length === 1 ? '' : 's'}` };
  },
  calendar_get_event(work, args) {
    const e = eventOf(work, args.id);
    const s = crmState();
    const records = (e.links?.recordIds ?? []).map((id) => s.records.find((r) => r.id === id)).filter(Boolean).map((r) => ({ id: r!.id, type: r!.type }));
    return { result: { event: { ...eventLine(e), ...(e.private ? {} : { notes: e.notes, exdates: e.exdates, email: e.links?.email ? { subject: e.links.email.subject, messageId: e.links.email.messageId } : undefined, crmRecords: records, notesPageId: e.links?.pageId }) } }, summary: `Read “${e.private ? 'Private' : e.title}”` };
  },
  async calendar_find_time(work, args) {
    ready(work.personId);
    const minutes = Math.max(15, Math.min(480, Number(args.minutes) || 30));
    const from = args.from ? moment(args.from, 'from') : new Date();
    const days = Math.max(1, Math.min(21, Number(args.days) || 10));
    const emails = Array.isArray(args.attendees) ? parseAddresses(args.attendees.map((v) => clean(v, 300)).join(', ')).valid.map((a) => a.address) : [];
    // LiferOS people by their account's address (online; profiles on one computer have no address of their own).
    const others = currentOnlinePeople()
      .filter((p) => p.id !== work.personId && p.email && emails.includes(p.email.toLowerCase()))
      .map((p) => p.id);
    const to = new Date(from.getTime() + days * 86_400_000);
    const mine = occurrencesBetween(liveEvents(calendarState()).filter((e) => e.showAs !== 'free' && e.myStatus !== 'declined'), from, to).map((o) => ({ start: o.start, end: o.end }));
    const theirs = await busyOf(others, from, to, supabaseClient());
    const found = freeTimes([...mine, ...theirs.blocks], minutes, from, calendarPrefsOf(work.personId).workingHours, days, 8);
    const unknown = emails.length - others.length;
    return {
      result: { times: found.map((t) => ({ start: t.start.toISOString(), end: t.end.toISOString() })), checked: `the person’s calendar${others.length ? ` and ${others.length} LiferOS ${others.length === 1 ? 'person' : 'people'}` : ''}`, ...(unknown > 0 ? { notChecked: `${unknown} of the people aren’t in LiferOS, so their times aren’t known` } : {}), ...(theirs.problem ? { problem: theirs.problem } : {}) },
      summary: `Found ${found.length} free time${found.length === 1 ? '' : 's'}`,
    };
  },
  async calendar_create_event(work, args) {
    ready(work.personId);
    const accounts = mailAccountsOf(work.personId);
    ensureDefaultCalendar(work.personId);
    const start = moment(args.start, 'start');
    const end = moment(args.end, 'end');
    const draft = draftEvent(work.personId, { start, end, allDay: Boolean(args.allDay), title: clean(args.title, 300) }, accounts);
    const event = await applyFields(work, draft, args);
    if (!event.title.trim()) throw new Refused('An event needs a title.');
    const saved = saveEvent({ ...event, notes: [event.notes, `(Added by ${work.agent.name})`].filter(Boolean).join('\n\n') });
    logMeetingOnTimelines(work.personId, saved);
    return { result: { created: true, event: eventLine(saved), ...(saved.attendees.length ? { note: 'Nobody is invited yet: calendar_send_invitations sends the invitation.' } : {}) }, summary: `Added “${saved.title}”` };
  },
  async calendar_update_event(work, args) {
    const e = eventOf(work, args.id);
    if (!e.isOrganizer) throw new Refused('That’s someone else’s invitation: only the person answers it, in LiferOS.');
    const next = await applyFields(work, e, args);
    const saved = saveEvent(next);
    logMeetingOnTimelines(work.personId, saved);
    return { result: { changed: true, event: eventLine(saved), ...(saved.invitedAt && saved.sequence !== e.sequence ? { note: 'The people on it haven’t been told: calendar_send_invitations sends the change.' } : {}) }, summary: `Changed “${saved.title}”` };
  },
  calendar_delete_event(work, args) {
    const e = eventOf(work, args.id);
    if (!e.isOrganizer) throw new Refused('That’s someone else’s invitation: only the person answers it, in LiferOS.');
    if (e.invitedAt && e.attendees.length) throw new Refused('People were invited to it: send them the cancellation first (calendar_send_invitations with cancel), which also takes it out.');
    deleteEvent(e.id);
    return { result: { deleted: true }, summary: `Deleted “${e.title}”` };
  },
  async calendar_send_invitations(work, args) {
    const how = work.c.access.calendar?.outward?.inviting ?? 'never';
    if (how === 'never') throw new Refused('This connection doesn’t send invitations.');
    const e = eventOf(work, args.id);
    if (!e.isOrganizer) throw new Refused('Only invitations to the person’s own meetings can be sent.');
    if (!e.attendees.length) throw new Refused('Nobody is on it yet: add attendees first.');
    if (!mailAccountsOf(work.personId).length) throw new Refused('There’s no mailbox on this computer to send invitations from.');
    const cancel = Boolean(args.cancel);
    if (how === 'ask') {
      const s = crmState();
      const own = s.spaces.find((sp) => sp.ownerId === work.personId && isPrivateSpace(sp)) ?? s.spaces.find((sp) => sp.ownerId === work.personId);
      if (!own) throw new Refused('LiferOS couldn’t ask the person right now: their CRM, where approvals are shown, isn’t open yet. Try again in a moment.');
      const asked = requestApproval(
        work.personId,
        { spaceId: own.id },
        work.agent,
        { connectionId: work.c.id, action: 'send_invite', to: e.attendees.map((a) => a.name || a.email).join(', '), channel: 'email', subject: `${cancel ? 'Cancelled' : 'Invitation'}: ${e.title}`, text: `${eventLine(e).start} – ${eventLine(e).end}${e.location ? ` · ${e.location}` : ''}`, details: { eventId: e.id, cancel: cancel ? '1' : '' } },
        `wants to send ${cancel ? 'the cancellation of' : 'the invitation to'} “${e.title}”`,
      );
      return { result: { done: false, waitingForApproval: true, requestId: asked.id, message: 'The person was asked to approve it in LiferOS (CRM → Notifications). It goes when they do; get_request tells what became of it. Don’t ask again.' }, summary: `Asked to send the invitation to “${e.title}”` };
    }
    const sentTo = await sendInvitesNow(work.personId, { eventId: e.id, cancel: cancel ? '1' : '' });
    return { result: { sent: true, to: sentTo }, summary: `Sent the ${cancel ? 'cancellation' : 'invitation'} for “${e.title}” to ${sentTo.length}` };
  },
};

/** Sends a meeting's invitation or cancellation (an agent's, now or once the person approved it). */
export async function sendInvitesNow(personId: PersonId, details: Record<string, string>): Promise<string[]> {
  const e = calendarState().events.find((x) => x.id === details.eventId && !x.deleted);
  if (!e) throw new Error('The meeting isn’t in the calendar any more.');
  if (details.cancel) {
    const sent = await sendInvitation(personId, { ...e, sequence: e.sequence + 1 }, 'CANCEL');
    deleteEvent(e.id);
    return sent;
  }
  const sent = await sendInvitation(personId, e, 'REQUEST');
  saveEvent({ ...e, invitedAt: new Date().toISOString() });
  return sent;
}

export async function runCalendarTool(personId: PersonId, people: People, job: ConnectorJob): Promise<Answer> {
  const handler = HANDLERS[job.tool];
  if (!handler) throw new Refused(`LiferOS doesn’t know ${job.tool}.`);
  return handler(new CalendarWork(personId, people, job), job.args ?? {});
}
