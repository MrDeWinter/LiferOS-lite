import React from 'react';
import { ChevronLeft, ChevronRight, MapPin, Video } from 'lucide-react';
import type { CalendarInfo, Occurrence } from '../../lib/calendar/types';
import { onDay } from '../../lib/calendar/recur';
import { dateLocale, startOfWeek, weekdayNames } from '../../lib/region';
import { EMAIL_DRAG_TYPE, draggedEmail, type DraggedEmail } from '../mail/MessageList';
import { Spot } from '../illustrations/Spot';

/** The month, the agenda and the small month of the calendar's sidebar. */

const colorOf = (calendars: CalendarInfo[], o: Occurrence) => (o.feed ? 'gray' : (calendars.find((c) => c.id === o.event.calendarId)?.color ?? 'blue'));
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const titleOf = (o: Occurrence) => o.feed?.title ?? (o.event.title || '(no title)');

/** Six weeks from the week the month starts in. */
export function monthDays(anchor: Date): Date[] {
  const first = startOfWeek(new Date(anchor.getFullYear(), anchor.getMonth(), 1));
  return Array.from({ length: 42 }, (_, i) => new Date(first.getFullYear(), first.getMonth(), first.getDate() + i));
}

export const MonthGrid: React.FC<{
  anchor: Date;
  occurrences: Occurrence[];
  calendars: CalendarInfo[];
  onDay: (day: Date) => void;
  onCreate: (day: Date) => void;
  onOpen: (o: Occurrence, at: { x: number; y: number }) => void;
  onDropEmail?: (email: DraggedEmail, day: Date) => void;
}> = ({ anchor, occurrences, calendars, onDay: openDay, onCreate, onOpen, onDropEmail }) => {
  const days = monthDays(anchor);
  const today = new Date();
  const locale = dateLocale();
  return (
    <div className="cal-month">
      <div className="cal-month__head">
        {weekdayNames('short').map((n) => (
          <span key={n}>{n}</span>
        ))}
      </div>
      <div className="cal-month__grid">
        {days.map((d) => {
          const list = onDay(occurrences, d);
          const inMonth = d.getMonth() === anchor.getMonth();
          return (
            <div
              key={d.toISOString()}
              className="cal-month__cell"
              data-out={inMonth ? undefined : ''}
              data-today={sameDay(d, today) ? '' : undefined}
              onDoubleClick={() => onCreate(d)}
              onDragOver={(e) => {
                if (onDropEmail && e.dataTransfer.types.includes(EMAIL_DRAG_TYPE)) {
                  e.preventDefault();
                  e.currentTarget.setAttribute('data-drop', '');
                }
              }}
              onDragLeave={(e) => e.currentTarget.removeAttribute('data-drop')}
              onDrop={(e) => {
                e.currentTarget.removeAttribute('data-drop');
                const email = draggedEmail(e);
                if (!email || !onDropEmail) return;
                e.preventDefault();
                onDropEmail(email, d);
              }}
            >
              <button type="button" className="cal-month__date" onClick={() => openDay(d)} aria-label={d.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}>
                {d.getDate()}
              </button>
              {list.slice(0, 3).map((o) => (
                <button key={o.key} type="button" className="cal-chip-event" data-color={colorOf(calendars, o)} data-allday={o.event.allDay ? '' : undefined} onClick={(e) => onOpen(o, { x: e.clientX, y: e.clientY })}>
                  {!o.event.allDay && <span className="cal-chip-event__time">{o.start.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}</span>}
                  {titleOf(o)}
                </button>
              ))}
              {list.length > 3 && (
                <button type="button" className="cal-month__more" onClick={() => openDay(d)}>
                  {list.length - 3} more
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const AgendaList: React.FC<{ from: Date; days: number; occurrences: Occurrence[]; calendars: CalendarInfo[]; onOpen: (o: Occurrence, at: { x: number; y: number }) => void }> = ({ from, days, occurrences, calendars, onOpen }) => {
  const locale = dateLocale();
  const list = Array.from({ length: days }, (_, i) => new Date(from.getFullYear(), from.getMonth(), from.getDate() + i))
    .map((d) => ({ d, items: onDay(occurrences, d) }))
    .filter((x) => x.items.length);
  return (
    <div className="cal-agenda">
      {list.length === 0 && <p className="cal-empty"><Spot kind="calendar" size="small" />Nothing in the next {days} days.</p>}
      {list.map(({ d, items }) => (
        <section key={d.toISOString()} className="cal-agenda__day">
          <h3 className="cal-agenda__date" data-today={sameDay(d, new Date()) ? '' : undefined}>
            {d.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}
          </h3>
          {items.map((o) => (
            <button key={o.key} type="button" className="cal-agenda__item" onClick={(e) => onOpen(o, { x: e.clientX, y: e.clientY })}>
              <span className="cal-agenda__swatch" data-color={colorOf(calendars, o)} />
              <span className="cal-agenda__time">{o.event.allDay ? 'All day' : `${o.start.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}–${o.end.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}`}</span>
              <span className="cal-agenda__title">{titleOf(o)}</span>
              {(o.feed?.location ?? o.event.location) && (
                <span className="cal-agenda__where">
                  <MapPin size={11} /> {o.feed?.location ?? o.event.location}
                </span>
              )}
              {o.event.online && <Video size={12} aria-label="Online" />}
            </button>
          ))}
        </section>
      ))}
    </div>
  );
};

export const MiniMonth: React.FC<{ month: Date; selected: Date; marked: (day: Date) => boolean; onPick: (day: Date) => void; onMonth: (month: Date) => void }> = ({ month, selected, marked, onPick, onMonth }) => {
  const days = monthDays(month);
  const locale = dateLocale();
  return (
    <div className="cal-mini">
      <div className="cal-mini__head">
        <span className="cal-mini__title">{month.toLocaleDateString(locale, { month: 'long', year: 'numeric' })}</span>
        <button type="button" className="icon-btn" data-size="small" aria-label="The month before" onClick={() => onMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>
          <ChevronLeft size={13} />
        </button>
        <button type="button" className="icon-btn" data-size="small" aria-label="The month after" onClick={() => onMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>
          <ChevronRight size={13} />
        </button>
      </div>
      <div className="cal-mini__grid">
        {weekdayNames('narrow').map((n, i) => (
          <span key={`${n}${i}`} className="cal-mini__weekday">
            {n}
          </span>
        ))}
        {days.map((d) => (
          <button
            key={d.toISOString()}
            type="button"
            className="cal-mini__day"
            data-out={d.getMonth() === month.getMonth() ? undefined : ''}
            data-today={sameDay(d, new Date()) ? '' : undefined}
            data-selected={sameDay(d, selected) ? '' : undefined}
            data-marked={marked(d) ? '' : undefined}
            onClick={() => onPick(d)}
          >
            {d.getDate()}
          </button>
        ))}
      </div>
    </div>
  );
};
