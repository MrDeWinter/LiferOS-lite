// The person's calendars read from their own iCal addresses (Google's "secret address in iCal format", Outlook's
// published ICS link, …), for the Temple: what's on, for the morning preview and evening review, and for the
// Gamemaster when the person lets it read their calendar. Shared by the desktop app (vite-plugins/calendar.mjs) and the
// website (netlify/functions/calendar.mjs). The addresses travel with each request and nothing is stored: a calendar's
// text is kept in memory ten minutes, so a page opened twice doesn't fetch it twice. Only https on the internet (a
// webcal:// address is read as https://), never this computer or a private network, 10 MB at most.

import dns from 'node:dns/promises';
import net from 'node:net';
import ICAL from 'ical.js';

export const CALENDAR_PATH = '/api/liferos/calendar/events';
const MAX_BYTES = 10 * 1024 * 1024;
const TIMEOUT_MS = 15_000;
const KEEP_MS = 10 * 60_000;
/** At most this many events come back, and this many days are read at once. */
const MAX_EVENTS = 500;
const MAX_DAYS = 62;

export class CalendarError extends Error {}

function isPrivateAddress(address) {
  if (net.isIPv4(address)) {
    const [a, b] = address.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  const v6 = address.toLowerCase();
  if (v6.startsWith('::ffff:')) return isPrivateAddress(v6.slice(7));
  return v6 === '::1' || v6 === '::' || v6.startsWith('fc') || v6.startsWith('fd') || v6.startsWith('fe80');
}

/** The address to read, checked: https on the internet only. */
async function checkedUrl(raw) {
  let url;
  try {
    url = new URL(String(raw ?? '').trim().replace(/^webcals?:\/\//i, 'https://'));
  } catch {
    throw new CalendarError('That isn’t a calendar address.');
  }
  if (url.protocol !== 'https:') throw new CalendarError('A calendar address starts with https:// (or webcal://).');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  let addresses;
  try {
    addresses = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  } catch {
    throw new CalendarError(`“${host}” can’t be found.`);
  }
  if (addresses.some((a) => isPrivateAddress(a.address))) throw new CalendarError(`“${host}” is on a private network, which LiferOS doesn’t read calendars from.`);
  return url;
}

const kept = new Map();

/** A calendar's text, from memory when it was read in the last ten minutes. */
async function calendarText(raw) {
  const url = await checkedUrl(raw);
  const key = url.href;
  const hit = kept.get(key);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.text;
  let response;
  try {
    response = await fetch(url, { headers: { accept: 'text/calendar, */*', 'user-agent': 'LiferOS (the Temple calendar)' }, redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new CalendarError('The calendar didn’t answer. Is the address right, and is this computer online?');
  }
  if (response.status === 401 || response.status === 403 || response.status === 404) throw new CalendarError('The calendar refused the address. Copy it again: secret addresses change when they’re reset.');
  if (!response.ok) throw new CalendarError(`The calendar answered ${response.status}.`);
  const size = Number(response.headers.get('content-length')) || 0;
  if (size > MAX_BYTES) throw new CalendarError('That calendar is too big to read (10 MB at most).');
  const text = await response.text();
  if (text.length > MAX_BYTES) throw new CalendarError('That calendar is too big to read (10 MB at most).');
  if (!/BEGIN:VCALENDAR/i.test(text)) throw new CalendarError('That address doesn’t give a calendar (no iCal in it). Use the iCal / ICS address, not the calendar’s web page.');
  kept.set(key, { text, at: Date.now() });
  if (kept.size > 20) kept.delete(kept.keys().next().value);
  return text;
}

const pad = (n) => String(n).padStart(2, '0');
/** A time as the page reads it: a day for all-day events, local wall time for floating ones, else UTC. */
function timeOut(t) {
  if (t.isDate) return `${t.year}-${pad(t.month)}-${pad(t.day)}`;
  if (t.zone === ICAL.Timezone.localTimezone) return `${t.year}-${pad(t.month)}-${pad(t.day)}T${pad(t.hour)}:${pad(t.minute)}:00`;
  return t.toJSDate().toISOString();
}

/** One calendar's events between two moments, repeating ones expanded. */
export function eventsOf(text, name, from, to) {
  let root;
  try {
    root = new ICAL.Component(ICAL.parse(text));
  } catch {
    throw new CalendarError('That calendar couldn’t be read.');
  }
  // Its own time zones, so "09:00 Europe/Malta" means what it says.
  for (const tz of root.getAllSubcomponents('vtimezone')) {
    try {
      ICAL.TimezoneService.register(tz);
    } catch {
      // a zone it can't read: its times fall back to UTC
    }
  }
  const out = [];
  const fromTime = ICAL.Time.fromJSDate(from, true);
  const toTime = ICAL.Time.fromJSDate(to, true);
  const vevents = root.getAllSubcomponents('vevent');
  // Changed occurrences of a repeating event (RECURRENCE-ID) replace theirs.
  const exceptions = vevents.filter((v) => v.hasProperty('recurrence-id'));
  for (const vevent of vevents) {
    if (vevent.hasProperty('recurrence-id')) continue;
    const event = new ICAL.Event(vevent);
    for (const ex of exceptions) if (ex.getFirstPropertyValue('uid') === event.uid) event.relateException(ex);
    if (String(vevent.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED') continue;
    const add = (start, end, details) => {
      if (end.compare(fromTime) <= 0 || start.compare(toTime) >= 0) return;
      out.push({
        calendar: name,
        title: String(details.item.summary ?? '').slice(0, 200) || 'Busy',
        start: timeOut(start),
        end: timeOut(end),
        allDay: start.isDate,
        ...(details.item.location ? { location: String(details.item.location).slice(0, 200) } : {}),
      });
    };
    if (!event.isRecurring()) {
      add(event.startDate, event.endDate ?? event.startDate, { item: event });
      continue;
    }
    const it = event.iterator();
    let next;
    let guard = 0;
    while ((next = it.next()) && guard++ < 5000) {
      if (next.compare(toTime) >= 0) break;
      const details = event.getOccurrenceDetails(next);
      if (String(details.item.component.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED') continue;
      add(details.startDate, details.endDate, details);
      if (out.length > MAX_EVENTS) break;
    }
  }
  return out;
}

/**
 * The events of these calendars ([{ name, url }]) from `from` to `to` (ISO), in time order, with what went wrong per
 * calendar said in words. Answers { events, problems }.
 */
export async function readCalendars(calendars, fromIso, toIso) {
  const from = new Date(fromIso);
  const to = new Date(toIso);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) throw new CalendarError('Which days to read wasn’t said.');
  if (to - from > MAX_DAYS * 86_400_000) throw new CalendarError(`At most ${MAX_DAYS} days at a time.`);
  const list = (Array.isArray(calendars) ? calendars : []).slice(0, 10).map((c) => ({ name: String(c?.name ?? 'Calendar').slice(0, 60) || 'Calendar', url: String(c?.url ?? '') }));
  const results = await Promise.all(
    list.map(async (c) => {
      try {
        return { events: eventsOf(await calendarText(c.url), c.name, from, to) };
      } catch (error) {
        return { problem: { calendar: c.name, problem: error instanceof CalendarError ? error.message : 'That calendar couldn’t be read.' } };
      }
    }),
  );
  const events = results
    .flatMap((r) => r.events ?? [])
    .sort((a, b) => a.start.localeCompare(b.start))
    .slice(0, MAX_EVENTS);
  return { events, problems: results.map((r) => r.problem).filter(Boolean) };
}
