import { useEffect, useRef } from 'react';
import type { PersonId } from '../../types';
import type { Attendee, CalEvent, CalendarColor, CalendarInfo, ResponseStatus } from '../calendar/types';
import { calendarState, deleteEvent, forgetEvents, newEventId, saveCalendar, saveEvent, subscribe } from '../calendar/store';
import { googleCall, googleOf, GoogleProblem } from './account';
import { useLeader } from '../leader';
import { meetingLinkIn } from '../calendar/ics';

/**
 * Google Calendar and LiferOS's calendar, kept in step both ways, for the Google calendars the person picked: what
 * changes in Google comes in (Google's sync tokens, so only what changed), and what the person changes in LiferOS
 * goes to Google (each change is marked `pending` until Google has it). When both changed the same event, the newer
 * change wins. Events from before 180 days ago aren't brought in. LiferOS sends its own invitations from the
 * person's mailbox, so Google is told never to send any (sendUpdates=none).
 */

const SYNC_EVERY_MS = 2 * 60_000;
const PUSH_AFTER_MS = 2500;
const LOOK_BACK_DAYS = 180;

interface GoogleTime {
  date?: string;
  dateTime?: string;
  timeZone?: string;
}

interface GoogleEvent {
  id: string;
  status?: string;
  updated?: string;
  etag?: string;
  iCalUID?: string;
  sequence?: number;
  summary?: string;
  description?: string;
  location?: string;
  start?: GoogleTime;
  end?: GoogleTime;
  recurrence?: string[];
  recurringEventId?: string;
  originalStartTime?: GoogleTime;
  transparency?: string;
  visibility?: string;
  hangoutLink?: string;
  conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] };
  attendees?: { email?: string; displayName?: string; responseStatus?: string; optional?: boolean; self?: boolean; organizer?: boolean; comment?: string }[];
  organizer?: { email?: string; displayName?: string; self?: boolean };
  reminders?: { useDefault?: boolean; overrides?: { method?: string; minutes?: number }[] };
}

const STATUS: Record<string, ResponseStatus> = { needsAction: 'needs-action', accepted: 'accepted', declined: 'declined', tentative: 'tentative' };
const TO_GOOGLE: Record<ResponseStatus, string> = { 'needs-action': 'needsAction', accepted: 'accepted', declined: 'declined', tentative: 'tentative' };

/** A Google colour (#rrggbb) as the nearest of LiferOS's calendar colours. */
export function colorFrom(hex: string | undefined): CalendarColor {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex ?? '');
  if (!m) return 'blue';
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => parseInt(x!, 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max - min < 0.12) return 'gray';
  let h = 0;
  if (max === r) h = ((g - b) / (max - min)) % 6;
  else if (max === g) h = (b - r) / (max - min) + 2;
  else h = (r - g) / (max - min) + 4;
  const deg = (h * 60 + 360) % 360;
  if (deg < 15 || deg >= 340) return 'red';
  if (deg < 45) return 'orange';
  if (deg < 70) return 'yellow';
  if (deg < 160) return 'green';
  if (deg < 200) return 'teal';
  if (deg < 260) return 'blue';
  return 'purple';
}

/** A time Google writes as a day, or a moment (as an instant). */
const timeOf = (t: GoogleTime | undefined): { value: string; allDay: boolean } => (t?.date ? { value: t.date, allDay: true } : { value: new Date(t?.dateTime ?? Date.now()).toISOString(), allDay: false });

/** The wall time "20261105T090000" in a zone, as an instant. */
function zonedToInstant(wall: string, timeZone: string): Date {
  const y = +wall.slice(0, 4);
  const mo = +wall.slice(4, 6) - 1;
  const d = +wall.slice(6, 8);
  const h = +wall.slice(9, 11) || 0;
  const mi = +wall.slice(11, 13) || 0;
  const guess = Date.UTC(y, mo, d, h, mi);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(guess)).map((p) => [p.type, p.value]));
  const asIfUtc = Date.UTC(+parts.year!, +parts.month! - 1, +parts.day!, +parts.hour!, +parts.minute!);
  return new Date(guess - (asIfUtc - guess));
}

/** The repeat rule and the left-out times from Google's recurrence lines. */
function recurrenceOf(lines: string[] | undefined, allDay: boolean): { rrule?: string; exdates?: string[] } {
  if (!lines?.length) return {};
  const rrule = lines.find((l) => l.startsWith('RRULE:'))?.slice(6);
  const exdates: string[] = [];
  for (const line of lines.filter((l) => l.startsWith('EXDATE'))) {
    const [head, values] = [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1)];
    const tz = /TZID=([^;:]+)/.exec(head)?.[1];
    for (const v of values.split(',')) {
      if (/^\d{8}$/.test(v)) exdates.push(`${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`);
      else if (/Z$/.test(v)) exdates.push(new Date(`${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}T${v.slice(9, 11)}:${v.slice(11, 13)}:${v.slice(13, 15)}Z`).toISOString());
      else if (tz) exdates.push(zonedToInstant(v, tz).toISOString());
    }
  }
  return { rrule, exdates: exdates.length ? exdates : allDay ? undefined : undefined };
}

/** A Google event as LiferOS's (keeping LiferOS's own extras when it was already here). */
function fromGoogle(g: GoogleEvent, calendar: CalendarInfo, have: CalEvent | undefined, masterId: string | undefined, defaultReminder: number): CalEvent {
  const start = timeOf(g.start);
  const end = timeOf(g.end);
  const self = g.attendees?.find((a) => a.self);
  const organizerEmail = (g.organizer?.email ?? '').toLowerCase();
  const attendees: Attendee[] = (g.attendees ?? [])
    .filter((a) => a.email && a.email.toLowerCase() !== organizerEmail)
    .map((a) => ({ name: a.displayName ?? '', email: a.email!.toLowerCase(), status: STATUS[a.responseStatus ?? 'needsAction'] ?? 'needs-action', optional: a.optional || undefined, comment: a.comment }));
  const video = g.hangoutLink ?? g.conferenceData?.entryPoints?.find((p) => p.entryPointType === 'video')?.uri ?? meetingLinkIn(g.location, g.description);
  const overrides = g.reminders?.overrides?.filter((o) => typeof o.minutes === 'number').map((o) => o.minutes!) ?? [];
  return {
    ...(have ?? {}),
    id: have?.id ?? newEventId(),
    calendarId: calendar.id,
    ownerId: calendar.ownerId,
    uid: g.iCalUID ?? have?.uid ?? `${g.id}@google.com`,
    sequence: g.sequence ?? have?.sequence ?? 0,
    title: g.summary ?? '(no title)',
    notes: g.description,
    location: g.location,
    online: video ? { kind: /meet\.google\.com/.test(video) ? 'meet' : 'link', url: video } : undefined,
    start: start.value,
    end: end.value,
    allDay: start.allDay,
    timeZone: g.start?.timeZone ?? have?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    ...recurrenceOf(g.recurrence, start.allDay),
    recurringId: masterId,
    originalStart: g.originalStartTime ? timeOf(g.originalStartTime).value : undefined,
    attendees,
    organizer: g.organizer?.email ? { name: g.organizer.displayName ?? '', email: g.organizer.email.toLowerCase() } : undefined,
    isOrganizer: g.organizer?.self ?? true,
    myStatus: self ? STATUS[self.responseStatus ?? 'needsAction'] : have?.myStatus,
    showAs: g.transparency === 'transparent' ? 'free' : self?.responseStatus === 'tentative' ? 'tentative' : 'busy',
    private: g.visibility === 'private' || g.visibility === 'confidential' || undefined,
    reminders: g.reminders?.useDefault ? [defaultReminder] : overrides,
    status: g.status === 'cancelled' ? 'cancelled' : g.status === 'tentative' ? 'tentative' : 'confirmed',
    google: { calendarId: calendar.google!.calendarId, eventId: g.id, etag: g.etag, updated: g.updated },
    createdAt: have?.createdAt ?? new Date().toISOString(),
    updatedAt: g.updated ?? new Date().toISOString(),
  };
}

const dayOnly = (s: string) => s.slice(0, 10);

/** LiferOS's event as Google takes it. */
function toGoogle(e: CalEvent, masterEventId?: string): Record<string, unknown> {
  const time = (v: string): GoogleTime => (e.allDay ? { date: dayOnly(v) } : { dateTime: new Date(v).toISOString(), timeZone: e.timeZone || undefined });
  const recurrence = e.rrule ? [`RRULE:${e.rrule}`, ...(e.exdates?.length ? [e.allDay ? `EXDATE;VALUE=DATE:${e.exdates.map((x) => x.replace(/-/g, '').slice(0, 8)).join(',')}` : `EXDATE:${e.exdates.map((x) => new Date(x).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')).join(',')}`] : [])] : undefined;
  const description = [e.notes?.trim(), e.online?.url && !(e.notes ?? '').includes(e.online.url) ? `Join: ${e.online.url}` : ''].filter(Boolean).join('\n\n') || undefined;
  return {
    summary: e.title,
    description,
    location: e.location ?? (e.online?.url || undefined),
    start: time(e.start),
    end: time(e.end),
    ...(recurrence ? { recurrence } : {}),
    attendees: e.attendees.map((a) => ({ email: a.email, displayName: a.name || undefined, responseStatus: TO_GOOGLE[a.status], optional: a.optional || undefined })),
    reminders: { useDefault: false, overrides: e.reminders.slice(0, 5).map((minutes) => ({ method: 'popup', minutes })) },
    transparency: e.showAs === 'free' ? 'transparent' : 'opaque',
    visibility: e.private ? 'private' : 'default',
    status: e.status === 'cancelled' ? 'cancelled' : e.status,
    iCalUID: e.uid,
    ...(masterEventId && e.originalStart ? { recurringEventId: masterEventId, originalStartTime: time(e.originalStart) } : {}),
  };
}

/** Links a Google calendar to LiferOS's calendar (a calendar of its own here) and brings its events in. */
export async function linkGoogleCalendar(personId: PersonId, google: { id: string; name: string; color: string; writable: boolean; primary?: boolean }): Promise<CalendarInfo> {
  const account = googleOf(personId).account;
  if (!account) throw new GoogleProblem('Google isn’t connected.', 'sign-in');
  const have = calendarState().calendars.find((c) => c.kind === 'google' && c.google?.calendarId === google.id && !c.deleted);
  const calendar =
    have ??
    saveCalendar({
      id: `cal-g-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
      ownerId: personId,
      name: google.name || 'Google',
      color: colorFrom(google.color),
      kind: 'google',
      google: { calendarId: google.id, account: account.email, writable: google.writable },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  await pullCalendar(personId, calendar);
  return calendar;
}

/** Stops keeping a Google calendar here: its events leave LiferOS (they stay in Google). */
export function unlinkGoogleCalendar(calendarId: string): void {
  const s = calendarState();
  const calendar = s.calendars.find((c) => c.id === calendarId);
  if (!calendar) return;
  forgetEvents(s.events.filter((e) => e.calendarId === calendarId).map((e) => e.id));
  saveCalendar({ ...calendar, deleted: true });
}

/** Brings in what changed in one Google calendar. */
export async function pullCalendar(personId: PersonId, calendar: CalendarInfo, defaultReminder = 15): Promise<number> {
  if (!calendar.google) return 0;
  let token = calendar.google.syncToken;
  let answer = await googleCall<{ items: GoogleEvent[]; nextSyncToken?: string; fullResync?: boolean }>(personId, 'events', { calendarId: calendar.google.calendarId, ...(token ? { syncToken: token } : { timeMin: new Date(Date.now() - LOOK_BACK_DAYS * 86_400_000).toISOString() }) });
  if (answer.fullResync) {
    token = undefined;
    answer = await googleCall(personId, 'events', { calendarId: calendar.google.calendarId, timeMin: new Date(Date.now() - LOOK_BACK_DAYS * 86_400_000).toISOString() });
  }
  const byGoogleId = () => new Map(calendarState().events.filter((e) => e.calendarId === calendar.id && e.google?.eventId).map((e) => [e.google!.eventId!, e]));
  // Series first, so their changed occurrences find them.
  const items = [...answer.items].sort((a, b) => Number(Boolean(a.recurringEventId)) - Number(Boolean(b.recurringEventId)));
  let changed = 0;
  for (const g of items) {
    const known = byGoogleId();
    const have = known.get(g.id);
    if (g.status === 'cancelled') {
      // One occurrence of a series cancelled in Google: that time is left out of the series here.
      if (g.recurringEventId && g.originalStartTime && !have) {
        const master = known.get(g.recurringEventId);
        if (master) {
          const at = timeOf(g.originalStartTime).value;
          if (!(master.exdates ?? []).includes(at)) {
            saveEvent({ ...master, exdates: [...(master.exdates ?? []), at] }, { fromGoogle: true });
            changed += 1;
          }
        }
        continue;
      }
      if (have && !have.deleted) {
        deleteEvent(have.id, { fromGoogle: true });
        changed += 1;
      }
      continue;
    }
    // A change made here that hasn't reached Google yet, and is newer than Google's: it goes there next.
    if (have?.google?.pending && g.updated && have.updatedAt > g.updated) continue;
    const masterId = g.recurringEventId ? known.get(g.recurringEventId)?.id : undefined;
    saveEvent(fromGoogle(g, calendar, have, masterId, defaultReminder), { fromGoogle: true });
    changed += 1;
  }
  const latest = calendarState().calendars.find((c) => c.id === calendar.id) ?? calendar;
  saveCalendar({ ...latest, google: { ...latest.google!, syncToken: answer.nextSyncToken ?? token, syncedAt: new Date().toISOString() } });
  return changed;
}

/** Sends LiferOS's changes to Google: new and changed events, and ones taken out. */
export async function pushPending(personId: PersonId): Promise<{ sent: number; problems: string[] }> {
  const s = calendarState();
  const calendars = new Map(s.calendars.filter((c) => c.kind === 'google' && c.google).map((c) => [c.id, c]));
  const pending = s.events.filter((e) => e.google?.pending && calendars.has(e.calendarId));
  // Series before their changed occurrences (an occurrence needs its series' id in Google).
  pending.sort((a, b) => Number(Boolean(a.recurringId)) - Number(Boolean(b.recurringId)));
  const problems: string[] = [];
  let sent = 0;
  for (const e of pending) {
    const calendar = calendars.get(e.calendarId)!;
    if (!calendar.google!.writable) {
      problems.push(`“${calendar.name}” can only be read in Google, so “${e.title}” stays in LiferOS.`);
      continue;
    }
    try {
      if (e.google!.pending === 'delete' || e.deleted) {
        if (e.google!.eventId) await googleCall(personId, 'delete', { calendarId: calendar.google!.calendarId, eventId: e.google!.eventId });
        forgetEvents([e.id]);
      } else {
        const master = e.recurringId ? calendarState().events.find((x) => x.id === e.recurringId)?.google?.eventId : undefined;
        const body = toGoogle(e, master);
        const answer = e.google!.eventId
          ? await googleCall<{ event?: GoogleEvent; gone?: boolean }>(personId, 'patch', { calendarId: calendar.google!.calendarId, eventId: e.google!.eventId, event: body })
          : await googleCall<{ event?: GoogleEvent }>(personId, 'insert', { calendarId: calendar.google!.calendarId, event: body });
        if ('gone' in answer && answer.gone) {
          // Taken out in Google meanwhile: it's made again there (the person changed it here, so they still want it).
          const again = await googleCall<{ event?: GoogleEvent }>(personId, 'insert', { calendarId: calendar.google!.calendarId, event: body });
          if (again.event) saveEvent({ ...e, google: { calendarId: calendar.google!.calendarId, eventId: again.event.id, etag: again.event.etag, updated: again.event.updated } }, { fromGoogle: true });
        } else if (answer.event) {
          const latest = calendarState().events.find((x) => x.id === e.id) ?? e;
          const stillPending = latest.updatedAt > e.updatedAt;
          saveEvent({ ...latest, google: { calendarId: calendar.google!.calendarId, eventId: answer.event.id, etag: answer.event.etag, updated: answer.event.updated, ...(stillPending ? { pending: 'save' as const } : {}) } }, { fromGoogle: true });
        }
      }
      sent += 1;
    } catch (error) {
      problems.push(`“${e.title}”: ${error instanceof Error ? error.message : String(error)}`);
      if (error instanceof GoogleProblem && error.kind === 'sign-in') break;
    }
  }
  return { sent, problems };
}

let lastProblems: string[] = [];
export const googleSyncProblems = () => lastProblems;

/** Keeps the Google calendars in step while LiferOS is open (one window per person). */
export function useGoogleSync(personId: PersonId, ready: boolean, defaultReminder: number): void {
  const leader = useLeader(`liferos-google-sync-${personId}`);
  const reminder = useRef(defaultReminder);
  reminder.current = defaultReminder;
  useEffect(() => {
    if (!leader || !ready) return;
    let running = false;
    let again = false;
    const run = async () => {
      if (running) {
        again = true;
        return;
      }
      const account = googleOf(personId).account;
      if (!account || account.needsSignIn) return;
      running = true;
      try {
        const pushed = await pushPending(personId);
        const problems = [...pushed.problems];
        for (const calendar of calendarState().calendars.filter((c) => c.kind === 'google' && !c.deleted && c.ownerId === personId)) {
          await pullCalendar(personId, calendar, reminder.current).catch((error: unknown) => problems.push(`${calendar.name}: ${error instanceof Error ? error.message : String(error)}`));
        }
        lastProblems = problems;
      } finally {
        running = false;
        if (again) {
          again = false;
          void run();
        }
      }
    };
    void run();
    const timer = window.setInterval(() => void run(), SYNC_EVERY_MS);
    // A change made here goes to Google a moment later.
    let pushTimer: number | null = null;
    const stop = subscribe(() => {
      if (!calendarState().events.some((e) => e.google?.pending)) return;
      if (pushTimer !== null) window.clearTimeout(pushTimer);
      pushTimer = window.setTimeout(() => void pushPending(personId).then((r) => (lastProblems = r.problems)).catch(() => undefined), PUSH_AFTER_MS);
    });
    const onFocus = () => void run();
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      if (pushTimer !== null) window.clearTimeout(pushTimer);
      stop();
      window.removeEventListener('focus', onFocus);
    };
  }, [leader, ready, personId]);
}
