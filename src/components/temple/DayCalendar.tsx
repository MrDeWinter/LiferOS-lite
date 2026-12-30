import React from 'react';
import { CalendarDays } from 'lucide-react';
import { usePeople } from '../../lib/people';
import { eventWhen, useDayEvents } from '../../lib/temple/calendar';

/**
 * What's on a day in the person's calendars (Settings → The Temple → Calendar), for the morning preview and the
 * evening review. Nothing while they have no calendar there.
 */
export const DayCalendar: React.FC<{ day: string | null; label: string }> = ({ day, label }) => {
  const { me } = usePeople();
  const { events, problems, loading, has } = useDayEvents(me.id, day);
  if (!has) return null;
  return (
    <div className="crm-form__field" data-wide="">
      <span className="crm-form__label">
        <CalendarDays size={12} aria-hidden="true" /> {label}
      </span>
      {loading && !events.length ? (
        <span className="temple-calendar__note">Reading your calendar…</span>
      ) : events.length ? (
        <ul className="temple-calendar">
          {events.map((e, i) => (
            <li key={`${e.start}-${i}`} className="temple-calendar__event">
              <span className="temple-calendar__when tabular">{eventWhen(e)}</span>
              <span className="temple-calendar__title">{e.title}</span>
            </li>
          ))}
        </ul>
      ) : (
        <span className="temple-calendar__note">{problems.length ? problems.map((p) => (p.calendar ? `${p.calendar}: ${p.problem}` : p.problem)).join(' ') : 'Nothing in your calendar.'}</span>
      )}
    </div>
  );
};
