import React, { useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { Occurrence } from '../../lib/calendar/types';
import type { MailAccount } from '../../lib/mail/types';
import { liveEvents, useCalendarState, calendarState } from '../../lib/calendar/store';
import { occurrencesBetween } from '../../lib/calendar/recur';
import { useCalendarPrefs } from '../../lib/calendar/prefs';
import { openMeeting } from '../../lib/calendar/meetings';
import { usePeople } from '../../lib/people';
import { dateLocale } from '../../lib/region';
import { WeekGrid } from './WeekGrid';
import { EventPeek } from './EventPeek';
import { meetingFromDraggedEmail } from './dropEmail';
import { openCalendarAt } from './calendarNav';

/**
 * Mail's day rail: a day of the person's calendar beside their email (folding), so an email can be dragged onto a
 * time to make a meeting of it, as Outlook's My Day does. Events open their card; the whole calendar is a click away.
 */
export const DayRail: React.FC<{ accounts: MailAccount[]; onClose: () => void; dragging: boolean }> = ({ accounts, onClose, dragging }) => {
  const { me } = usePeople();
  const cal = useCalendarState();
  const prefs = useCalendarPrefs(me.id);
  const [day, setDay] = useState(() => new Date());
  const [peek, setPeek] = useState<{ o: Occurrence; at: { x: number; y: number } } | null>(null);
  const from = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  const to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 1);
  const occurrences = useMemo(() => occurrencesBetween(liveEvents(cal), from, to), [cal, from.getTime()]); // eslint-disable-line react-hooks/exhaustive-deps
  const minutes = (hhmm: string) => Number(hhmm.split(':')[0]) * 60 + Number(hhmm.split(':')[1] ?? 0);
  const shift = (by: number) => setDay((d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + by));
  const isToday = from.toDateString() === new Date().toDateString();

  return (
    <aside className="cal-rail" aria-label="Your day" data-dragging={dragging ? '' : undefined}>
      <header className="cal-rail__head">
        <button type="button" className="icon-btn" data-size="small" aria-label="The day before" onClick={() => shift(-1)}>
          <ChevronLeft size={13} />
        </button>
        <button type="button" className="cal-rail__day" onClick={() => setDay(new Date())} title="Today">
          {isToday ? 'Today' : day.toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short' })}
        </button>
        <button type="button" className="icon-btn" data-size="small" aria-label="The day after" onClick={() => shift(1)}>
          <ChevronRight size={13} />
        </button>
        <span className="cal-rail__gap" />
        <button type="button" className="icon-btn" data-size="small" aria-label="Open the calendar" title="Open the calendar" onClick={() => openCalendarAt(undefined, `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, '0')}-${String(from.getDate()).padStart(2, '0')}`)}>
          <CalendarDays size={13} />
        </button>
        <button type="button" className="icon-btn" data-size="small" aria-label="Fold the day away" onClick={onClose}>
          <X size={13} />
        </button>
      </header>
      {dragging && <p className="cal-rail__hint">Drop the email on a time to make a meeting of it.</p>}
      <WeekGrid
        days={[from]}
        occurrences={occurrences}
        calendars={cal.calendars}
        editable={() => false}
        onCreate={(start, end, allDay) => openMeeting({ start, end, allDay })}
        onOpen={(o, at) => setPeek({ o, at })}
        onMove={() => undefined}
        onDropEmail={(email, start) => void meetingFromDraggedEmail(me.id, email, start, accounts)}
        hourHeight={40}
        compact
        firstHour={Math.max(0, Math.floor(minutes(prefs.workingHours.start) / 60))}
      />
      {peek && (
        <EventPeek
          occurrence={peek.o}
          at={peek.at}
          accounts={accounts}
          onClose={() => setPeek(null)}
          onEdit={() => {
            const latest = calendarState().events.find((e) => e.id === peek.o.event.id) ?? peek.o.event;
            setPeek(null);
            openMeeting({ event: latest });
          }}
          onNotice={() => undefined}
        />
      )}
    </aside>
  );
};
