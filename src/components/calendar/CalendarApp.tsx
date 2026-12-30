import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Flag, Plus, Rss, Settings } from 'lucide-react';
import type { CalEvent, Occurrence } from '../../lib/calendar/types';
import { calendarState, ensureDefaultCalendar, liveEvents, saveCalendar, saveEvent, useCalendarState, visibleCalendars } from '../../lib/calendar/store';
import { dayString, occurrencesBetween, timesOf } from '../../lib/calendar/recur';
import { changeCalendarPrefs, useCalendarPrefs, type CalendarPrefs } from '../../lib/calendar/prefs';
import { draftEvent, openMeeting } from '../../lib/calendar/meetings';
import { sendInvitation } from '../../lib/calendar/invites';
import { useCalendars, readCalendarDays, type CalendarEvent } from '../../lib/temple/calendar';
import { openFollowUps, useMailExtras } from '../../lib/mail/extras';
import { useMailStore } from '../../lib/mail/accounts';
import { usePeople } from '../../lib/people';
import { dateLocale, startOfWeek } from '../../lib/region';
import { openSettings } from '../../lib/settings';
import { confirmAction } from '../../lib/confirm';
import { SegmentedControl } from '../ui/SegmentedControl';
import { WeekGrid } from './WeekGrid';
import { AgendaList, MiniMonth, MonthGrid, monthDays } from './CalendarViews';
import { EventPeek } from './EventPeek';
import { onCalendarTarget, takeCalendarTarget } from './calendarNav';
import { dueWords } from '../mail/EmailMenus';
import { meetingFromDraggedEmail } from './dropEmail';
import '../crm/crm.css';
import './calendar.css';

/**
 * Workspace → Calendar: LiferOS's own calendar, in LiferOS's look. A sidebar with a small month, the person's
 * calendars (their own and the Google ones they connected, each in its colour, ticked to show), the calendars they
 * subscribed to by address (read-only), and Today: what's on, and flagged emails due. The day, working week, week,
 * month and agenda views; drag in the grid to make an event, drag one to move it, and drop an email from Mail on a
 * time to make a meeting of it.
 */

type View = CalendarPrefs['view'];

const VIEWS: { value: View; label: string }[] = [
  { value: 'day', label: 'Day' },
  { value: 'workweek', label: 'Work week' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'agenda', label: 'Agenda' },
];

/** The days a view shows around a day. */
function daysOf(view: View, anchor: Date, workDays: number[]): Date[] {
  if (view === 'day') return [new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate())];
  if (view === 'month') return monthDays(anchor);
  if (view === 'agenda') return Array.from({ length: 30 }, (_, i) => new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + i));
  const first = startOfWeek(anchor);
  const week = Array.from({ length: 7 }, (_, i) => new Date(first.getFullYear(), first.getMonth(), first.getDate() + i));
  return view === 'workweek' ? week.filter((d) => workDays.includes(d.getDay())) : week;
}

/** Feeds' events (iCal addresses) as occurrences, read-only. */
function feedOccurrences(events: CalendarEvent[]): Occurrence[] {
  return events.map((f, i) => {
    const allDay = f.allDay;
    const { start, end } = timesOf({ start: f.start, end: f.end, allDay });
    const event: CalEvent = {
      id: `feed-${i}-${f.start}`,
      calendarId: `feed:${f.calendar}`,
      ownerId: '',
      uid: '',
      sequence: 0,
      title: f.title,
      location: f.location,
      start: f.start,
      end: f.end,
      allDay,
      timeZone: '',
      attendees: [],
      isOrganizer: false,
      showAs: 'busy',
      reminders: [],
      status: 'confirmed',
      createdAt: '',
      updatedAt: '',
    };
    return { event, start, end, key: `feed|${f.calendar}|${f.start}|${i}`, feed: { calendar: f.calendar, title: f.title, location: f.location } };
  });
}

export const CalendarApp: React.FC = () => {
  const { me } = usePeople();
  const cal = useCalendarState();
  const prefs = useCalendarPrefs(me.id);
  const mail = useMailStore(me.id);
  const extras = useMailExtras(me.id);
  const feeds = useCalendars(me.id);
  const [anchor, setAnchor] = useState(() => new Date());
  const [miniMonth, setMiniMonth] = useState(() => new Date());
  const [peek, setPeek] = useState<{ o: Occurrence; at: { x: number; y: number } } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [feedEvents, setFeedEvents] = useState<CalendarEvent[]>([]);
  const [hiddenFeeds, setHiddenFeeds] = useState<string[]>([]);
  const view = prefs.view;

  useEffect(() => {
    if (cal.status === 'ready' && !calendarState().calendars.some((c) => !c.deleted)) ensureDefaultCalendar(me.id);
  }, [cal.status, me.id]);

  // Opened at an event or a day from elsewhere (an invitation in Mail, the Temple).
  const goTo = useCallback(
    (target: { eventId?: string; day?: string }) => {
      if (target.eventId) {
        const e = calendarState().events.find((x) => x.id === target.eventId);
        if (e) {
          setAnchor(timesOf(e).start);
          const { start, end } = timesOf(e);
          setPeek({ o: { event: e, start, end, key: `${e.id}|${start.toISOString()}` }, at: { x: window.innerWidth / 2 - 160, y: window.innerHeight / 3 } });
        }
      } else if (target.day) setAnchor(new Date(`${target.day}T12:00:00`));
    },
    [],
  );
  useEffect(() => {
    const first = takeCalendarTarget();
    if (first && cal.status === 'ready') goTo(first);
    return onCalendarTarget(goTo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cal.status]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const days = useMemo(() => daysOf(view, anchor, prefs.workingHours.days), [view, anchor, prefs.workingHours.days]);
  const from = days[0]!;
  const to = new Date(days[days.length - 1]!.getFullYear(), days[days.length - 1]!.getMonth(), days[days.length - 1]!.getDate() + 1);

  // The subscribed calendars (iCal addresses) for the days on screen.
  useEffect(() => {
    if (!feeds.length) {
      setFeedEvents([]);
      return;
    }
    let alive = true;
    void readCalendarDays(feeds, dayString(from), dayString(new Date(to.getTime() - 1))).then((r) => alive && setFeedEvents(r.events));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feeds, from.getTime(), to.getTime()]);

  const calendars = visibleCalendars(cal);
  const occurrences = useMemo(() => {
    const own = occurrencesBetween(liveEvents(cal), from, to);
    const fromFeeds = feedOccurrences(feedEvents.filter((f) => !hiddenFeeds.includes(f.calendar))).filter((o) => o.start < to && o.end > from);
    return [...own, ...fromFeeds].sort((a, b) => a.start.getTime() - b.start.getTime());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cal, feedEvents, hiddenFeeds, from.getTime(), to.getTime()]);

  const markedDays = useMemo(() => {
    const m = new Date(miniMonth.getFullYear(), miniMonth.getMonth(), 1);
    const set = new Set(occurrencesBetween(liveEvents(cal), new Date(m.getFullYear(), m.getMonth() - 1, 20), new Date(m.getFullYear(), m.getMonth() + 1, 14)).map((o) => o.start.toDateString()));
    return set;
  }, [cal, miniMonth]);

  const editable = (o: Occurrence) => {
    if (o.feed) return false;
    const c = cal.calendars.find((x) => x.id === o.event.calendarId);
    if (c?.kind === 'google' && !c.google?.writable) return false;
    return o.event.isOrganizer;
  };

  const step = (by: number) => {
    const d = new Date(anchor);
    if (view === 'day') d.setDate(d.getDate() + by);
    else if (view === 'month') d.setMonth(d.getMonth() + by);
    else if (view === 'agenda') d.setDate(d.getDate() + 30 * by);
    else d.setDate(d.getDate() + 7 * by);
    setAnchor(d);
    setMiniMonth(d);
  };

  const title = (() => {
    const locale = dateLocale();
    if (view === 'day') return anchor.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    if (view === 'month') return anchor.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
    const a = days[0]!;
    const b = days[days.length - 1]!;
    return a.getMonth() === b.getMonth() ? `${a.getDate()}–${b.getDate()} ${b.toLocaleDateString(locale, { month: 'long', year: 'numeric' })}` : `${a.toLocaleDateString(locale, { day: 'numeric', month: 'short' })} – ${b.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  })();

  const create = (start: Date, end: Date, allDay: boolean) => openMeeting({ start, end, allDay });

  /** A drag in the grid: the event moves (an invitation asks whether to tell the people on it). */
  const move = async (o: Occurrence, start: Date, end: Date) => {
    const e = o.event;
    if (e.rrule) {
      // A repeating event: this time only becomes a change of its own.
      const exception: CalEvent = {
        ...draftEvent(me.id, { start, end }, mail.accounts),
        ...e,
        id: `${e.id}-x-${o.start.getTime().toString(36)}`,
        rrule: undefined,
        exdates: undefined,
        recurringId: e.id,
        originalStart: e.allDay ? dayString(o.start) : o.start.toISOString(),
        start: start.toISOString(),
        end: end.toISOString(),
        google: e.google ? { calendarId: e.google.calendarId } : undefined,
      };
      saveEvent(exception);
      setNotice('Only this time moved.');
      return;
    }
    const moved = saveEvent({ ...e, start: e.allDay ? dayString(start) : start.toISOString(), end: e.allDay ? dayString(end) : end.toISOString(), sequence: e.attendees.length ? e.sequence + 1 : e.sequence });
    if (e.isOrganizer && e.attendees.length && e.invitedAt) {
      if (await confirmAction({ title: 'Tell the people on it?', description: `“${e.title}” moved. Send everyone on it the new time from your mailbox?`, confirmLabel: 'Send the Change' })) {
        try {
          await sendInvitation(me.id, moved, 'REQUEST');
          setNotice('The new time went to everyone on it.');
        } catch (error) {
          setNotice(`Moved, but the change couldn’t be sent: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
  };

  const dropEmail = (email: Parameters<typeof meetingFromDraggedEmail>[1], start: Date) => void meetingFromDraggedEmail(me.id, email, start, mail.accounts).catch((error: unknown) => setNotice(error instanceof Error ? error.message : String(error)));

  const today = new Date();
  const todayList = occurrencesBetween(liveEvents(cal), new Date(today.getFullYear(), today.getMonth(), today.getDate()), new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1));
  const dueFlags = openFollowUps(extras).filter((f) => f.due && f.due <= dayString(today));
  const feedNames = [...new Set(feeds.map((f) => f.name))];
  const minutes = (hhmm: string) => Number(hhmm.split(':')[0]) * 60 + Number(hhmm.split(':')[1] ?? 0);

  return (
    <div className="crm-shell">
      <div className="crm-app hud-panel cal-app">
        <aside className="crm-sidebar cal-sidebar" aria-label="Calendars">
          <button type="button" className="btn-modern-primary cal-sidebar__new" onClick={() => openMeeting({})}>
            <Plus size={15} /> New event
          </button>
          <MiniMonth
            month={miniMonth}
            selected={anchor}
            marked={(d) => markedDays.has(d.toDateString())}
            onPick={(d) => {
              setAnchor(d);
              if (view === 'month' && d.getMonth() !== anchor.getMonth()) setMiniMonth(d);
            }}
            onMonth={setMiniMonth}
          />
          <nav className="crm-sidebar__nav" aria-label="Your calendars">
            <span className="crm-sidebar__heading">Your calendars</span>
            {calendars.map((c) => (
              <label key={c.id} className="cal-sidebar__calendar">
                <input type="checkbox" checked={!c.hidden} onChange={(e) => saveCalendar({ ...c, hidden: !e.target.checked || undefined })} />
                <span className="cal-swatch" data-color={c.color} aria-hidden="true" />
                <span className="cal-sidebar__name">{c.name}</span>
                {c.kind === 'google' && <span className="cal-sidebar__tag">Google</span>}
              </label>
            ))}
            {feedNames.length > 0 && <span className="crm-sidebar__heading">Subscribed</span>}
            {feedNames.map((name) => (
              <label key={name} className="cal-sidebar__calendar">
                <input type="checkbox" checked={!hiddenFeeds.includes(name)} onChange={(e) => setHiddenFeeds((h) => (e.target.checked ? h.filter((x) => x !== name) : [...h, name]))} />
                <Rss size={12} aria-hidden="true" />
                <span className="cal-sidebar__name">{name}</span>
              </label>
            ))}
            <button type="button" className="crm-sidebar__item" onClick={() => openSettings('calendar')}>
              <span className="crm-sidebar__icon">
                <Settings size={15} />
              </span>
              <span className="crm-sidebar__label">Calendar settings, Google…</span>
            </button>
          </nav>
          <section className="cal-today" aria-label="Today">
            <span className="crm-sidebar__heading">Today</span>
            {todayList.length === 0 && dueFlags.length === 0 && <p className="cal-note">Nothing on today.</p>}
            {todayList.map((o) => (
              <button key={o.key} type="button" className="cal-today__item" onClick={(e) => setPeek({ o, at: { x: e.clientX, y: e.clientY } })}>
                <span className="cal-swatch" data-color={cal.calendars.find((c) => c.id === o.event.calendarId)?.color ?? 'blue'} />
                <span className="cal-today__time">{o.event.allDay ? 'All day' : o.start.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })}</span>
                <span className="cal-today__title">{o.event.title || '(no title)'}</span>
              </button>
            ))}
            {dueFlags.map((f) => (
              <span key={f.key} className="cal-today__item" title={`Flagged email from ${f.from}`}>
                <Flag size={12} className="mail-flag-on" />
                <span className="cal-today__time">{dueWords(f.due)?.text}</span>
                <span className="cal-today__title">{f.subject || '(no subject)'}</span>
              </span>
            ))}
          </section>
        </aside>
        <main className="crm-main cal-main">
          {cal.problem && (
            <div className="crm-banner" data-tone="error" role="alert">
              <AlertTriangle size={14} /> {cal.problem}
            </div>
          )}
          {notice && (
            <div className="crm-banner" role="status">
              <CheckCircle2 size={14} /> {notice}
            </div>
          )}
          <header className="cal-head">
            <button
              type="button"
              className="btn-modern-secondary"
              onClick={() => {
                setAnchor(new Date());
                setMiniMonth(new Date());
              }}
            >
              Today
            </button>
            <button type="button" className="icon-btn" aria-label="Back" onClick={() => step(-1)}>
              <ChevronLeft size={16} />
            </button>
            <button type="button" className="icon-btn" aria-label="Forward" onClick={() => step(1)}>
              <ChevronRight size={16} />
            </button>
            <h1 className="t-title3 cal-head__title">
              <CalendarDays size={18} aria-hidden="true" /> {title}
            </h1>
            <SegmentedControl ariaLabel="View" size="small" value={view} onChange={(v) => changeCalendarPrefs(me.id, { view: v })} options={VIEWS} />
          </header>
          {cal.status !== 'ready' ? (
            <p className="cal-empty">Opening your calendar…</p>
          ) : view === 'month' ? (
            <MonthGrid
              anchor={anchor}
              occurrences={occurrences}
              calendars={cal.calendars}
              onDay={(d) => {
                setAnchor(d);
                changeCalendarPrefs(me.id, { view: 'day' });
              }}
              onCreate={(d) => create(new Date(d.getFullYear(), d.getMonth(), d.getDate(), 9), new Date(d.getFullYear(), d.getMonth(), d.getDate(), 9, prefs.defaultDuration), false)}
              onOpen={(o, at) => setPeek({ o, at })}
              onDropEmail={(email, d) => dropEmail(email, new Date(d.getFullYear(), d.getMonth(), d.getDate(), 9))}
            />
          ) : view === 'agenda' ? (
            <AgendaList from={days[0]!} days={30} occurrences={occurrences} calendars={cal.calendars} onOpen={(o, at) => setPeek({ o, at })} />
          ) : (
            <WeekGrid
              days={days}
              occurrences={occurrences}
              calendars={cal.calendars}
              editable={editable}
              onCreate={create}
              onOpen={(o, at) => setPeek({ o, at })}
              onMove={(o, s, e) => void move(o, s, e)}
              onDropEmail={dropEmail}
              working={{ start: minutes(prefs.workingHours.start), end: minutes(prefs.workingHours.end), days: prefs.workingHours.days }}
              firstHour={Math.max(0, Math.floor(minutes(prefs.workingHours.start) / 60))}
            />
          )}
        </main>
        {peek && (
          <EventPeek
            occurrence={peek.o}
            at={peek.at}
            accounts={mail.accounts}
            onClose={() => setPeek(null)}
            onEdit={() => {
              const latest = calendarState().events.find((e) => e.id === peek.o.event.id) ?? peek.o.event;
              setPeek(null);
              openMeeting({ event: latest });
            }}
            onNotice={setNotice}
          />
        )}
      </div>
    </div>
  );
};
