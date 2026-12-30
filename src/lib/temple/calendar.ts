import { useEffect, useState, useSyncExternalStore } from 'react';
import type { PersonId } from '../../types';
import { dateLocale } from '../region';
import { signedInHeaders } from '../supabase';
import { addDays, dateOf, dayKey } from './days';
import { calendarState as ownCalendarState, liveEvents, subscribe as subscribeOwnCalendar } from '../calendar/store';
import { occurrencesBetween } from '../calendar/recur';

/**
 * The person's calendars in the Temple (Settings → The Temple → Calendar): their own iCal addresses (Google's secret
 * address in iCal format, Outlook's published ICS link…), kept on this device per person like a key, because anyone
 * with the address can read the calendar. They're read through LiferOS's server (vite-plugins/calendar.mjs, or the
 * website's function: calendar servers don't let a page read them itself), which keeps nothing. What's on shows
 * in the morning preview and evening review, and an agent the person lets read their calendar (the Temple area's
 * private calendar part) sees it through `temple_calendar`.
 */

export interface CalendarLink {
  id: string;
  name: string;
  url: string;
}

export interface CalendarEvent {
  calendar: string;
  title: string;
  /** All-day: a day (YYYY-MM-DD); floating: local wall time without a zone; otherwise UTC (ISO). */
  start: string;
  end: string;
  allDay: boolean;
  location?: string;
}

export interface CalendarRead {
  events: CalendarEvent[];
  problems: { calendar: string; problem: string }[];
}

const keyFor = (personId: PersonId) => `liferos.temple.calendars.v1.${personId}`;
const EVENT = 'liferos:temple-calendars';
const NONE: CalendarLink[] = [];
const cache = new Map<string, { raw: string | null; value: CalendarLink[] }>();

export function calendarsOf(personId: PersonId): CalendarLink[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(keyFor(personId));
  } catch {
    return NONE;
  }
  const kept = cache.get(personId);
  if (kept && kept.raw === raw) return kept.value;
  let value = NONE;
  try {
    const list = raw ? (JSON.parse(raw) as unknown) : null;
    if (Array.isArray(list)) {
      value = list
        .filter((c): c is CalendarLink => Boolean(c) && typeof c.id === 'string' && typeof c.url === 'string')
        .map((c) => ({ id: c.id, name: String(c.name || 'Calendar').slice(0, 60), url: c.url.slice(0, 2000) }))
        .slice(0, 10);
    }
  } catch {
    value = NONE;
  }
  cache.set(personId, { raw, value });
  return value;
}

export function setCalendars(personId: PersonId, list: CalendarLink[]): void {
  try {
    localStorage.setItem(keyFor(personId), JSON.stringify(list.slice(0, 10)));
  } catch {
    // Storage full or blocked: they stay as they were.
  }
  read.clear();
  window.dispatchEvent(new Event(EVENT));
}

export function useCalendars(personId: PersonId): CalendarLink[] {
  return useSyncExternalStore(
    (onChange) => {
      const fromElsewhere = (e: StorageEvent) => {
        if (e.key === keyFor(personId)) onChange();
      };
      window.addEventListener(EVENT, onChange);
      window.addEventListener('storage', fromElsewhere);
      return () => {
        window.removeEventListener(EVENT, onChange);
        window.removeEventListener('storage', fromElsewhere);
      };
    },
    () => calendarsOf(personId),
    () => NONE,
  );
}

/** Reads already asked for, by calendars and days, for five minutes (a dialog opened twice doesn't read twice). */
const read = new Map<string, { at: number; done: Promise<CalendarRead> }>();
const KEEP_MS = 5 * 60_000;

/** The events of these calendars from `from` to `to` (local days, `to` included). */
export function readCalendarDays(calendars: CalendarLink[], from: string, to: string): Promise<CalendarRead> {
  if (!calendars.length) return Promise.resolve({ events: [], problems: [] });
  const key = `${calendars.map((c) => c.url).join('|')}:${from}:${to}`;
  const hit = read.get(key);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.done;
  const done = (async (): Promise<CalendarRead> => {
    let response: Response;
    try {
      response = await fetch('/api/liferos/calendar/events', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(await signedInHeaders()) },
        body: JSON.stringify({ calendars: calendars.map((c) => ({ name: c.name, url: c.url })), from: dateOf(from).toISOString(), to: dateOf(addDays(to, 1)).toISOString() }),
      });
    } catch {
      return { events: [], problems: [{ calendar: '', problem: 'LiferOS couldn’t reach your calendars. Is it still running?' }] };
    }
    const body = (await response.json().catch(() => null)) as (CalendarRead & { error?: string }) | null;
    if (!response.ok || !body) return { events: [], problems: [{ calendar: '', problem: body?.error ?? 'Your calendars couldn’t be read here.' }] };
    return { events: body.events ?? [], problems: body.problems ?? [] };
  })();
  read.set(key, { at: Date.now(), done });
  done.then((r) => {
    if (r.problems.length) read.delete(key);
  });
  return done;
}

/** When an event starts and ends, as this computer's clock reads it. */
export function eventTimes(e: CalendarEvent): { start: Date; end: Date } {
  const at = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? dateOf(s) : new Date(s));
  return { start: at(e.start), end: at(e.end) };
}

/** The events on one day (all-day ones that cover it, and timed ones that touch it), in order. */
export function eventsOnDay(events: CalendarEvent[], day: string): CalendarEvent[] {
  const from = dateOf(day).getTime();
  const to = dateOf(addDays(day, 1)).getTime();
  return events.filter((e) => {
    if (e.allDay) return e.start <= day && (e.end > day || e.end === e.start);
    const { start, end } = eventTimes(e);
    return start.getTime() < to && Math.max(end.getTime(), start.getTime() + 1) > from;
  });
}

/** "09:30–10:00", or "All day". */
export function eventWhen(e: CalendarEvent): string {
  if (e.allDay) return 'All day';
  const { start, end } = eventTimes(e);
  const t = (d: Date) => d.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' });
  return `${t(start)}–${t(end)}`;
}

/** LiferOS's own calendar's events on a day (Workspace → Calendar), as the Temple shows calendar events. */
export function ownEventsOnDay(day: string): CalendarEvent[] {
  const s = ownCalendarState();
  if (s.status !== 'ready') return [];
  const from = dateOf(day);
  const to = dateOf(addDays(day, 1));
  const names = new Map(s.calendars.map((c) => [c.id, c.name]));
  return occurrencesBetween(liveEvents(s), from, to)
    .filter((o) => o.event.myStatus !== 'declined')
    .map((o) => ({
      calendar: names.get(o.event.calendarId) ?? 'Calendar',
      title: o.event.private ? 'Private' : o.event.title || '(no title)',
      start: o.event.allDay ? o.event.start : o.start.toISOString(),
      end: o.event.allDay ? o.event.end : o.end.toISOString(),
      allDay: o.event.allDay,
      ...(o.event.location && !o.event.private ? { location: o.event.location } : {}),
    }));
}

/** A day's events from the person's calendars (LiferOS's own and their addresses), for a screen. */
export function useDayEvents(personId: PersonId, day: string | null): { events: CalendarEvent[]; problems: CalendarRead['problems']; loading: boolean; has: boolean } {
  const calendars = useCalendars(personId);
  const own = useSyncExternalStore(subscribeOwnCalendar, ownCalendarState, ownCalendarState);
  const [state, setState] = useState<{ events: CalendarEvent[]; problems: CalendarRead['problems']; loading: boolean }>({ events: [], problems: [], loading: false });
  useEffect(() => {
    if (!day || !calendars.length) {
      setState({ events: [], problems: [], loading: false });
      return;
    }
    let gone = false;
    setState((s) => ({ ...s, loading: true }));
    void readCalendarDays(calendars, day, day).then((r) => {
      if (!gone) setState({ events: eventsOnDay(r.events, day), problems: r.problems, loading: false });
    });
    return () => {
      gone = true;
    };
  }, [calendars, day]);
  const mine = day && own.status === 'ready' ? ownEventsOnDay(day) : [];
  const events = [...mine, ...state.events].sort((a, b) => Number(b.allDay) - Number(a.allDay) || eventTimes(a).start.getTime() - eventTimes(b).start.getTime());
  return { ...state, events, has: calendars.length > 0 || own.events.some((e) => !e.deleted) };
}

/** The days around today an agent reads: the last two and the next fourteen. */
export const agentCalendarDays = (today = dayKey()) => ({ from: addDays(today, -2), to: addDays(today, 14) });
