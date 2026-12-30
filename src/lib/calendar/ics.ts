import ICAL from 'ical.js';
import type { Attendee, CalEvent, ResponseStatus } from './types';
import { timesOf } from './recur';

/**
 * Calendar invitations as mail apps send them (iCalendar, RFC 5545, and iTIP's REQUEST, REPLY and CANCEL): written
 * here for LiferOS's own invitations (sent from the person's mailbox, so Outlook, Gmail and Apple Mail show Accept,
 * Tentative and Decline), and read here from the invitations and answers that come in.
 *
 * A one-off timed event is written in UTC; a repeating one in its own time zone with that zone described
 * (VTIMEZONE), so "every Monday at 9" stays at 9 for everyone across the clock change.
 */

const PRODID = '-//LiferOS//Calendar//EN';

/** Text as iCalendar writes it: backslashes, commas, semicolons and line breaks escaped. */
const escapeText = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Lines longer than 75 bytes are folded (the rest on the next line, after a space). */
function fold(line: string): string {
  const bytes = new TextEncoder();
  if (bytes.encode(line).length <= 75) return line;
  const out: string[] = [];
  let current = '';
  for (const ch of line) {
    if (bytes.encode(current + ch).length > (out.length ? 74 : 75)) {
      out.push(current);
      current = ch;
    } else current += ch;
  }
  out.push(current);
  return out.join('\r\n ');
}

const pad = (n: number) => String(n).padStart(2, '0');
const utc = (d: Date) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
const dayValue = (s: string) => s.replace(/-/g, '');

/** A moment's wall time in a time zone (for DTSTART;TZID=…). */
function wallTime(d: Date, timeZone: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}${parts.month}${parts.day}T${parts.hour}${parts.minute}${parts.second}`;
}

/** Minutes a time zone is ahead of UTC at a moment. */
function offsetAt(d: Date, timeZone: string): number {
  const w = wallTime(d, timeZone);
  const asUtc = Date.UTC(+w.slice(0, 4), +w.slice(4, 6) - 1, +w.slice(6, 8), +w.slice(9, 11), +w.slice(11, 13), +w.slice(13, 15));
  return Math.round((asUtc - Math.floor(d.getTime() / 1000) * 1000) / 60_000);
}

const offsetText = (minutes: number) => `${minutes < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(minutes) / 60))}${pad(Math.abs(minutes) % 60)}`;

/**
 * A VTIMEZONE for a zone, found from the clock changes of one year (searched to the minute): its standard and
 * daylight times, each with the yearly rule it follows ("the last Sunday of March").
 */
export function vtimezone(timeZone: string, year: number): string[] {
  const changes: { at: Date; from: number; to: number }[] = [];
  let previous = offsetAt(new Date(Date.UTC(year, 0, 1)), timeZone);
  for (let day = 1; day <= 366; day += 1) {
    const at = new Date(Date.UTC(year, 0, 1) + day * 86_400_000);
    const now = offsetAt(at, timeZone);
    if (now !== previous) {
      let lo = at.getTime() - 86_400_000;
      let hi = at.getTime();
      while (hi - lo > 60_000) {
        const mid = Math.floor((lo + hi) / 2);
        if (offsetAt(new Date(mid), timeZone) === previous) lo = mid;
        else hi = mid;
      }
      changes.push({ at: new Date(hi), from: previous, to: now });
      previous = now;
    }
  }
  const lines = ['BEGIN:VTIMEZONE', `TZID:${timeZone}`];
  if (!changes.length) {
    lines.push('BEGIN:STANDARD', 'DTSTART:19700101T000000', `TZOFFSETFROM:${offsetText(previous)}`, `TZOFFSETTO:${offsetText(previous)}`, 'END:STANDARD', 'END:VTIMEZONE');
    return lines;
  }
  for (const c of changes) {
    // The local wall time just before the change, in the old offset (as iCalendar writes a transition).
    const local = new Date(c.at.getTime() + c.from * 60_000);
    const month = local.getUTCMonth() + 1;
    const date = local.getUTCDate();
    const daysInMonth = new Date(Date.UTC(local.getUTCFullYear(), month, 0)).getUTCDate();
    const nth = date + 7 > daysInMonth ? -1 : Math.ceil(date / 7);
    const weekday = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][local.getUTCDay()];
    const kind = c.to > c.from ? 'DAYLIGHT' : 'STANDARD';
    lines.push(
      `BEGIN:${kind}`,
      `DTSTART:1970${pad(month)}${pad(Math.min(date, 28))}T${pad(local.getUTCHours())}${pad(local.getUTCMinutes())}00`,
      `RRULE:FREQ=YEARLY;BYMONTH=${month};BYDAY=${nth}${weekday}`,
      `TZOFFSETFROM:${offsetText(c.from)}`,
      `TZOFFSETTO:${offsetText(c.to)}`,
      `END:${kind}`,
    );
  }
  lines.push('END:VTIMEZONE');
  return lines;
}

const PARTSTAT: Record<ResponseStatus, string> = { 'needs-action': 'NEEDS-ACTION', accepted: 'ACCEPTED', declined: 'DECLINED', tentative: 'TENTATIVE' };
const STATUS_OF: Record<string, ResponseStatus> = { 'NEEDS-ACTION': 'needs-action', ACCEPTED: 'accepted', DECLINED: 'declined', TENTATIVE: 'tentative' };

const cn = (name: string) => (name ? `;CN="${name.replace(/"/g, "'")}"` : '');

/** The words an invitation carries for people (its notes, the meeting link, where it is). */
function descriptionOf(e: CalEvent): string {
  const parts = [e.notes?.trim() ?? ''];
  if (e.online?.url) parts.push(`Join: ${e.online.url}`);
  if (e.place) parts.push(`Map: https://www.openstreetmap.org/?mlat=${e.place.lat}&mlon=${e.place.lon}#map=17/${e.place.lat}/${e.place.lon}`);
  return parts.filter(Boolean).join('\n\n');
}

/**
 * An event as an iCalendar invitation (REQUEST), cancellation (CANCEL), or the person's answer to one (REPLY, with
 * only them as attendee and their answer).
 */
export function writeInvite(e: CalEvent, method: 'REQUEST' | 'CANCEL' | 'REPLY', who: { name: string; email: string; status?: ResponseStatus; comment?: string }): string {
  const { start, end } = timesOf(e);
  const lines: string[] = ['BEGIN:VCALENDAR', `PRODID:${PRODID}`, 'VERSION:2.0', 'CALSCALE:GREGORIAN', `METHOD:${method}`];
  const zoned = Boolean(e.rrule) && !e.allDay && e.timeZone;
  if (zoned) lines.push(...vtimezone(e.timeZone, start.getFullYear()));
  lines.push('BEGIN:VEVENT', `UID:${e.uid}`, `DTSTAMP:${utc(new Date())}`, `SEQUENCE:${e.sequence}`);
  if (e.allDay) lines.push(`DTSTART;VALUE=DATE:${dayValue(e.start)}`, `DTEND;VALUE=DATE:${dayValue(e.end)}`);
  else if (zoned) lines.push(`DTSTART;TZID=${e.timeZone}:${wallTime(start, e.timeZone)}`, `DTEND;TZID=${e.timeZone}:${wallTime(end, e.timeZone)}`);
  else lines.push(`DTSTART:${utc(start)}`, `DTEND:${utc(end)}`);
  if (e.recurringId && e.originalStart) lines.push(e.allDay ? `RECURRENCE-ID;VALUE=DATE:${dayValue(e.originalStart)}` : `RECURRENCE-ID:${utc(new Date(e.originalStart))}`);
  if (e.rrule && method !== 'REPLY') lines.push(`RRULE:${e.rrule}`);
  if (e.exdates?.length && method !== 'REPLY') lines.push(e.allDay ? `EXDATE;VALUE=DATE:${e.exdates.map(dayValue).join(',')}` : `EXDATE:${e.exdates.map((x) => utc(new Date(x))).join(',')}`);
  lines.push(`SUMMARY:${escapeText(e.title || 'Meeting')}`);
  const description = descriptionOf(e);
  if (description && method !== 'REPLY') lines.push(`DESCRIPTION:${escapeText(description)}`);
  const location = e.online && !e.location ? e.online.url : e.location;
  if (location) lines.push(`LOCATION:${escapeText(location)}`);
  if (e.place) lines.push(`GEO:${e.place.lat};${e.place.lon}`);
  if (e.online?.url) lines.push(`URL:${e.online.url}`, ...(e.online.kind === 'meet' ? [`X-GOOGLE-CONFERENCE:${e.online.url}`] : []));
  const organizer = e.organizer ?? (method === 'REPLY' ? undefined : { name: who.name, email: who.email });
  if (organizer) lines.push(`ORGANIZER${cn(organizer.name)}:mailto:${organizer.email}`);
  if (method === 'REPLY') {
    lines.push(`ATTENDEE${cn(who.name)};PARTSTAT=${PARTSTAT[who.status ?? 'accepted']}:mailto:${who.email}`);
    if (who.comment) lines.push(`COMMENT:${escapeText(who.comment)}`);
  } else {
    for (const a of e.attendees) {
      lines.push(`ATTENDEE${cn(a.name)};ROLE=${a.optional ? 'OPT-PARTICIPANT' : 'REQ-PARTICIPANT'};PARTSTAT=${PARTSTAT[a.status]};RSVP=TRUE:mailto:${a.email}`);
    }
  }
  lines.push(`STATUS:${method === 'CANCEL' ? 'CANCELLED' : e.status === 'tentative' ? 'TENTATIVE' : 'CONFIRMED'}`);
  lines.push(`TRANSP:${e.showAs === 'free' ? 'TRANSPARENT' : 'OPAQUE'}`);
  if (e.private) lines.push('CLASS:PRIVATE');
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
}

// ---- Reading what comes in ------------------------------------------------------------------------------------

export interface ReadInvite {
  method: string;
  uid: string;
  sequence: number;
  title: string;
  notes?: string;
  location?: string;
  url?: string;
  start: string;
  end: string;
  allDay: boolean;
  timeZone: string;
  rrule?: string;
  recurrenceId?: string;
  organizer?: { name: string; email: string };
  attendees: Attendee[];
  status: 'confirmed' | 'tentative' | 'cancelled';
  comment?: string;
}

const mailto = (v: unknown) =>
  String(v ?? '')
    .replace(/^mailto:/i, '')
    .trim()
    .toLowerCase();

/** The events in an invitation, an answer or a cancellation (null when it isn't one LiferOS can read). */
export function readInvites(ics: string, fallbackMethod = 'PUBLISH'): ReadInvite[] | null {
  let root: ICAL.Component;
  try {
    root = new ICAL.Component(ICAL.parse(ics));
  } catch {
    return null;
  }
  for (const tz of root.getAllSubcomponents('vtimezone')) {
    try {
      ICAL.TimezoneService.register(tz);
    } catch {
      // a zone it can't read: its times are read as given
    }
  }
  const method = String(root.getFirstPropertyValue('method') ?? fallbackMethod).toUpperCase();
  const out: ReadInvite[] = [];
  for (const vevent of root.getAllSubcomponents('vevent')) {
    const event = new ICAL.Event(vevent);
    if (!event.uid || !event.startDate) continue;
    const allDay = event.startDate.isDate;
    const startDate = event.startDate.toJSDate();
    const endDate = event.endDate ? event.endDate.toJSDate() : new Date(startDate.getTime() + (allDay ? 86_400_000 : 3_600_000));
    const day = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const organizerProp = vevent.getFirstProperty('organizer');
    const attendees: Attendee[] = vevent.getAllProperties('attendee').map((p) => ({
      name: String(p.getParameter('cn') ?? ''),
      email: mailto(p.getFirstValue()),
      status: STATUS_OF[String(p.getParameter('partstat') ?? 'NEEDS-ACTION').toUpperCase()] ?? 'needs-action',
      optional: String(p.getParameter('role') ?? '').toUpperCase() === 'OPT-PARTICIPANT' || undefined,
    }));
    const rrule = vevent.getFirstPropertyValue('rrule');
    const recurrence = vevent.getFirstPropertyValue('recurrence-id') as ICAL.Time | null;
    const status = String(vevent.getFirstPropertyValue('status') ?? '').toUpperCase();
    const zone = event.startDate.zone?.tzid && event.startDate.zone.tzid !== 'floating' && event.startDate.zone.tzid !== 'UTC' ? event.startDate.zone.tzid : Intl.DateTimeFormat().resolvedOptions().timeZone;
    out.push({
      method,
      uid: event.uid,
      sequence: Number(vevent.getFirstPropertyValue('sequence') ?? 0) || 0,
      title: event.summary || '(no title)',
      notes: event.description || undefined,
      location: event.location || undefined,
      url: String(vevent.getFirstPropertyValue('url') ?? vevent.getFirstPropertyValue('x-google-conference') ?? '') || undefined,
      start: allDay ? day(startDate) : startDate.toISOString(),
      end: allDay ? day(endDate) : endDate.toISOString(),
      allDay,
      timeZone: zone,
      rrule: rrule ? String(rrule) : undefined,
      recurrenceId: recurrence ? (recurrence.isDate ? day(recurrence.toJSDate()) : recurrence.toJSDate().toISOString()) : undefined,
      organizer: organizerProp ? { name: String(organizerProp.getParameter('cn') ?? ''), email: mailto(organizerProp.getFirstValue()) } : undefined,
      attendees,
      status: method === 'CANCEL' || status === 'CANCELLED' ? 'cancelled' : status === 'TENTATIVE' ? 'tentative' : 'confirmed',
      comment: String(vevent.getFirstPropertyValue('comment') ?? '') || undefined,
    });
  }
  return out;
}

/** A meeting link in an invitation's words (Google Meet, Zoom, Teams, Whereby…), for Join. */
export function meetingLinkIn(...texts: (string | undefined)[]): string | undefined {
  const all = texts.filter(Boolean).join('\n');
  const m = /(https:\/\/(?:meet\.google\.com|[a-z0-9-]+\.zoom\.us|zoom\.us|teams\.microsoft\.com|teams\.live\.com|whereby\.com|meet\.jit\.si)\/[^\s<>"')]+)/i.exec(all);
  return m?.[1];
}
