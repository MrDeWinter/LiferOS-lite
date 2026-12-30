import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Lock, Repeat, Video } from 'lucide-react';
import type { CalendarInfo, Occurrence } from '../../lib/calendar/types';
import { layoutDay, onDay } from '../../lib/calendar/recur';
import { dateLocale } from '../../lib/region';
import { EMAIL_DRAG_TYPE, draggedEmail, type DraggedEmail } from '../mail/MessageList';

/**
 * Days side by side with their hours (a day, a working week or a week), as calendars draw them: all-day events on
 * top, timed ones placed by their times, side by side where they overlap, and a line at the time it is now. Dragging
 * across empty time makes an event; an event is dragged to another time or day, and its bottom edge changes how long
 * it is. An email dropped on a time becomes a meeting there. Nothing moves by itself.
 */

const SNAP = 15;
const minutesOfDay = (d: Date) => d.getHours() * 60 + d.getMinutes();

export interface GridProps {
  days: Date[];
  occurrences: Occurrence[];
  calendars: CalendarInfo[];
  /** May this occurrence be moved here (own events, writable calendars, not someone else's invitation)? */
  editable: (o: Occurrence) => boolean;
  onCreate: (start: Date, end: Date, allDay: boolean) => void;
  onOpen: (o: Occurrence, at: { x: number; y: number }) => void;
  onMove: (o: Occurrence, start: Date, end: Date) => void;
  onDropEmail?: (email: DraggedEmail, start: Date) => void;
  hourHeight?: number;
  /** Narrow (Mail's day rail): fewer labels. */
  compact?: boolean;
  /** Scroll to this hour when it opens. */
  firstHour?: number;
  /** Working hours, shaded outside. */
  working?: { start: number; end: number; days: number[] };
}

interface Drag {
  kind: 'create' | 'move' | 'resize';
  dayIndex: number;
  startMin: number;
  endMin: number;
  occurrence?: Occurrence;
  /** move: where in the event it was taken (minutes from its start). */
  grabMin?: number;
  originDay?: number;
  moved: boolean;
  x: number;
  y: number;
  /** An event that can't be moved (a click still opens it). */
  readonly?: boolean;
}

const colorOf = (calendars: CalendarInfo[], o: Occurrence) => (o.feed ? 'gray' : (calendars.find((c) => c.id === o.event.calendarId)?.color ?? 'blue'));

export const WeekGrid: React.FC<GridProps> = ({ days, occurrences, calendars, editable, onCreate, onOpen, onMove, onDropEmail, hourHeight = 48, compact, firstHour = 8, working }) => {
  const scroller = useRef<HTMLDivElement>(null);
  const columns = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  // The drag as it is now, for the pointer's release (which acts once, outside React's state updates).
  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;
  const [dropAt, setDropAt] = useState<{ dayIndex: number; minute: number } | null>(null);
  const [now, setNow] = useState(() => new Date());
  const locale = dateLocale();

  // The time line moves once a minute (only while the grid is on screen).
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = Math.max(0, (firstHour - 0.5) * hourHeight);
    // Only when it opens or the hour size changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hourHeight]);

  const perDay = useMemo(() => days.map((d) => onDay(occurrences, d)), [days, occurrences]);
  const layouts = useMemo(() => perDay.map((list) => layoutDay(list)), [perDay]);

  /** The day and minute under a point in the columns. */
  const at = (clientX: number, clientY: number): { dayIndex: number; minute: number } | null => {
    const box = columns.current?.getBoundingClientRect();
    if (!box) return null;
    const dayIndex = Math.min(days.length - 1, Math.max(0, Math.floor(((clientX - box.left) / box.width) * days.length)));
    const y = clientY - box.top;
    const minute = Math.max(0, Math.min(24 * 60 - SNAP, Math.round(((y / hourHeight) * 60) / SNAP) * SNAP));
    return { dayIndex, minute };
  };

  const dateAt = (dayIndex: number, minute: number) => {
    const d = days[dayIndex]!;
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, minute);
  };

  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      const spot = at(e.clientX, e.clientY);
      if (!spot) return;
      setDrag((d) => {
        if (!d) return d;
        const moved = d.moved || Math.abs(e.clientX - d.x) > 4 || Math.abs(e.clientY - d.y) > 4;
        if (d.kind === 'create') return { ...d, endMin: Math.max(spot.minute, d.startMin + SNAP), moved };
        if (d.kind === 'resize') return { ...d, endMin: Math.max(d.startMin + SNAP, spot.minute), moved };
        const length = d.endMin - d.startMin;
        const startMin = Math.max(0, Math.min(24 * 60 - length, spot.minute - (d.grabMin ?? 0)));
        return { ...d, dayIndex: spot.dayIndex, startMin, endMin: startMin + length, moved };
      });
    };
    const up = () => {
      const d = dragRef.current;
      setDrag(null);
      if (!d) return;
      if (d.readonly) {
        if (!d.moved && d.occurrence) onOpen(d.occurrence, { x: d.x, y: d.y });
        return;
      }
      if (d.kind === 'create') {
        const start = dateAt(d.dayIndex, d.startMin);
        const end = d.moved ? dateAt(d.dayIndex, d.endMin) : new Date(start.getTime() + 30 * 60_000);
        onCreate(start, end, false);
      } else if (d.occurrence) {
        if (!d.moved) onOpen(d.occurrence, { x: d.x, y: d.y });
        else {
          const o = d.occurrence;
          if (d.kind === 'move') {
            const start = dateAt(d.dayIndex, d.startMin);
            onMove(o, start, new Date(start.getTime() + (o.end.getTime() - o.start.getTime())));
          } else onMove(o, o.start, dateAt(d.originDay ?? d.dayIndex, d.endMin));
        }
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up, { once: true });
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    // The drag's own state drives it; the handlers read the latest through setDrag.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag?.kind, drag?.occurrence?.key]);

  const startCreate = (e: React.PointerEvent, dayIndex: number) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('.cal-block')) return;
    const spot = at(e.clientX, e.clientY);
    if (!spot) return;
    e.preventDefault();
    setDrag({ kind: 'create', dayIndex, startMin: spot.minute, endMin: spot.minute + 30, moved: false, x: e.clientX, y: e.clientY });
  };

  const startMove = (e: React.PointerEvent, o: Occurrence, dayIndex: number, resize: boolean) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const spot = at(e.clientX, e.clientY);
    const startMin = minutesOfDay(o.start);
    const endMin = o.end.toDateString() === o.start.toDateString() ? minutesOfDay(o.end) : 24 * 60;
    if (!editable(o)) {
      // Can't be moved: a click opens it.
      setDrag({ kind: 'move', dayIndex, startMin, endMin, occurrence: o, grabMin: 0, moved: false, x: e.clientX, y: e.clientY, readonly: true });
      return;
    }
    setDrag({ kind: resize ? 'resize' : 'move', dayIndex, originDay: dayIndex, startMin, endMin, occurrence: o, grabMin: spot ? spot.minute - startMin : 0, moved: false, x: e.clientX, y: e.clientY });
  };

  const allDayRows = days.map((d) => onDay(occurrences, d).filter((o) => o.event.allDay || o.end.getTime() - o.start.getTime() >= 86_400_000));
  const hours = Array.from({ length: 24 }, (_, h) => h);
  const nowMin = minutesOfDay(now);
  const fmtHour = (h: number) => new Date(2000, 0, 1, h).toLocaleTimeString(locale, { hour: 'numeric' });

  const block = (o: Occurrence, dayIndex: number) => {
    const day = days[dayIndex]!;
    const dayStart = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
    const top = Math.max(0, (o.start.getTime() - dayStart) / 60_000);
    const bottom = Math.min(24 * 60, (o.end.getTime() - dayStart) / 60_000);
    const place = layouts[dayIndex]!.get(o.key) ?? { column: 0, columns: 1 };
    const dragging = drag?.occurrence?.key === o.key && drag.moved && !drag.readonly;
    const width = 100 / place.columns;
    const ro = !editable(o);
    const e = o.event;
    return (
      <div
        key={o.key}
        className="cal-block"
        data-color={colorOf(calendars, o)}
        data-status={e.myStatus === 'needs-action' ? 'unanswered' : e.showAs === 'tentative' || e.myStatus === 'tentative' ? 'tentative' : e.showAs === 'free' ? 'free' : undefined}
        data-dragging={dragging ? '' : undefined}
        data-readonly={ro ? '' : undefined}
        style={{ top: (top / 60) * hourHeight, height: Math.max(18, ((bottom - top) / 60) * hourHeight - 2), left: `calc(${place.column * width}% + 2px)`, width: `calc(${width}% - 4px)` }}
        onPointerDown={(ev) => startMove(ev, o, dayIndex, false)}
        role="button"
        tabIndex={0}
        aria-label={`${o.feed?.title ?? e.title}, ${o.start.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}`}
        onKeyDown={(ev) => {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            const r = (ev.currentTarget as HTMLElement).getBoundingClientRect();
            onOpen(o, { x: r.right, y: r.top });
          }
        }}
      >
        <span className="cal-block__title">
          {e.private && <Lock size={10} />} {o.feed?.title ?? (e.title || '(no title)')}
        </span>
        {bottom - top >= 40 && (
          <span className="cal-block__time">
            {o.start.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}–{o.end.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}
            {e.online ? <Video size={10} /> : null}
            {e.rrule || e.recurringId ? <Repeat size={10} /> : null}
          </span>
        )}
        {bottom - top >= 60 && (o.feed?.location ?? e.location) && <span className="cal-block__where">{o.feed?.location ?? e.location}</span>}
        {!ro && <span className="cal-block__resize" onPointerDown={(ev) => startMove(ev, o, dayIndex, true)} aria-hidden="true" />}
      </div>
    );
  };

  return (
    <div className="cal-grid" data-compact={compact ? '' : undefined} style={{ '--cal-hour': `${hourHeight}px`, '--cal-days': days.length } as React.CSSProperties}>
      <div className="cal-grid__head">
        <span className="cal-grid__gutter" />
        {days.map((d) => {
          const today = d.toDateString() === now.toDateString();
          return (
            <div key={d.toISOString()} className="cal-grid__day" data-today={today ? '' : undefined}>
              <span className="cal-grid__weekday">{d.toLocaleDateString(locale, { weekday: compact ? 'short' : 'short' })}</span>
              <span className="cal-grid__date">{d.getDate()}</span>
            </div>
          );
        })}
      </div>
      {allDayRows.some((r) => r.length) && (
        <div className="cal-grid__allday">
          <span className="cal-grid__gutter cal-grid__label">{compact ? '' : 'All day'}</span>
          {allDayRows.map((list, i) => (
            <div
              key={i}
              className="cal-grid__allday-cell"
              onDoubleClick={() => {
                const d = days[i]!;
                onCreate(d, new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1), true);
              }}
            >
              {list.map((o) => (
                <button key={o.key} type="button" className="cal-chip-event" data-color={colorOf(calendars, o)} onClick={(ev) => onOpen(o, { x: ev.clientX, y: ev.clientY })}>
                  {o.feed?.title ?? (o.event.title || '(no title)')}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
      <div className="cal-grid__scroll" ref={scroller}>
        <div className="cal-grid__body" style={{ height: 24 * hourHeight }}>
          <div className="cal-grid__hours">
            {hours.map((h) => (
              <span key={h} className="cal-grid__hour" style={{ top: h * hourHeight }}>
                {h === 0 ? '' : fmtHour(h)}
              </span>
            ))}
          </div>
          <div className="cal-grid__columns" ref={columns}>
            {days.map((d, i) => {
              const today = d.toDateString() === now.toDateString();
              const off = working && !working.days.includes(d.getDay());
              return (
                <div
                  key={d.toISOString()}
                  className="cal-grid__column"
                  data-off={off ? '' : undefined}
                  onPointerDown={(e) => startCreate(e, i)}
                  onDragOver={(e) => {
                    if (!onDropEmail || !e.dataTransfer.types.includes(EMAIL_DRAG_TYPE)) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'copy';
                    const spot = at(e.clientX, e.clientY);
                    if (spot) setDropAt({ dayIndex: i, minute: spot.minute });
                  }}
                  onDragLeave={() => setDropAt(null)}
                  onDrop={(e) => {
                    const email = draggedEmail(e);
                    const spot = at(e.clientX, e.clientY);
                    setDropAt(null);
                    if (!email || !spot || !onDropEmail) return;
                    e.preventDefault();
                    onDropEmail(email, dateAt(i, spot.minute));
                  }}
                >
                  {working && !off && (
                    <>
                      <span className="cal-grid__closed" style={{ top: 0, height: (working.start / 60) * hourHeight }} />
                      <span className="cal-grid__closed" style={{ top: (working.end / 60) * hourHeight, height: ((24 * 60 - working.end) / 60) * hourHeight }} />
                    </>
                  )}
                  {hours.map((h) => (
                    <span key={h} className="cal-grid__line" style={{ top: h * hourHeight }} />
                  ))}
                  {perDay[i]!.filter((o) => !o.event.allDay && o.end.getTime() - o.start.getTime() < 86_400_000).map((o) => block(o, i))}
                  {drag && drag.dayIndex === i && drag.moved && !drag.readonly && (
                    <span className="cal-grid__ghost" style={{ top: (drag.startMin / 60) * hourHeight, height: ((drag.endMin - drag.startMin) / 60) * hourHeight }}>
                      {dateAt(i, drag.startMin).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}–{dateAt(i, drag.endMin).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  )}
                  {dropAt && dropAt.dayIndex === i && (
                    <span className="cal-grid__ghost" data-drop="" style={{ top: (dropAt.minute / 60) * hourHeight, height: hourHeight / 2 }}>
                      Meeting at {dateAt(i, dropAt.minute).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  )}
                  {today && <span className="cal-grid__now" style={{ top: (nowMin / 60) * hourHeight }} aria-hidden="true" />}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
