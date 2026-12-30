import React, { useMemo, useState } from 'react';
import { CalendarClock, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import type { PersonId } from '../../types';
import { dateLocale, weekdayNames } from '../../lib/region';
import { changePost, useSocialData, useSocialDevice } from '../../lib/social/store';
import { calendarMoment, dayKey, freeSlotsOn, headline, moveToDay, monthWeeks, partsOfMoment, postsByDay, weekOf } from '../../lib/social/rules';
import type { SocialPost } from '../../lib/social/types';
import { SegmentedControl } from '../ui/SegmentedControl';
import { AccountAvatar, STATUS } from './parts';
import { SlotsDialog } from './SlotsDialog';

/** Social → Calendar: posts on the days they go out (or went out). Drag a post to another day to move it. */

type Mode = 'month' | 'week';

const MOVABLE: SocialPost['status'][] = ['draft', 'scheduled', 'missed'];

export const CalendarView: React.FC<{ personId: PersonId; onCompose: (post?: SocialPost) => void; onNew: (day: string, time?: string) => void }> = ({ personId, onCompose, onNew }) => {
  const { posts } = useSocialData(personId);
  const { accounts, prefs } = useSocialDevice(personId);
  const [slotsOpen, setSlotsOpen] = useState(false);
  const [mode, setMode] = useState<Mode>('month');
  const [cursor, setCursor] = useState(() => new Date());
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const days = useMemo(() => postsByDay(posts), [posts]);
  const weeks = useMemo(() => (mode === 'month' ? monthWeeks(cursor.getFullYear(), cursor.getMonth()) : [weekOf(cursor)]), [mode, cursor]);
  const today = dayKey(new Date());
  const names = weekdayNames('short');

  const step = (by: number) =>
    setCursor((c) => (mode === 'month' ? new Date(c.getFullYear(), c.getMonth() + by, 1) : new Date(c.getFullYear(), c.getMonth(), c.getDate() + by * 7)));

  const title =
    mode === 'month'
      ? cursor.toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric' })
      : `${weeks[0]![0]!.toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' })} – ${weeks[0]![6]!.toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' })}`;

  const drop = (day: string) => {
    const post = posts.find((p) => p.id === dragging);
    setDragging(null);
    setOver(null);
    if (!post?.scheduledAt || !MOVABLE.includes(post.status)) return;
    const moved = moveToDay(post.scheduledAt, day);
    if (!moved) return;
    if (post.status !== 'draft' && Date.parse(moved) <= Date.now()) {
      setNote('That time has passed. Drop it on a later day, or open the post and use Post now.');
      return;
    }
    setNote(null);
    void changePost(personId, post.id, (p) => ({ ...p, scheduledAt: moved, status: p.status === 'missed' ? 'scheduled' : p.status, updatedAt: new Date().toISOString() }));
  };

  return (
    <div className="crm-view">
      <header className="crm-page-header">
        <nav className="crm-breadcrumbs" aria-label="Breadcrumb">
          <span className="crm-breadcrumbs__current">Calendar</span>
        </nav>
        <div className="crm-page-header__actions">
          <SegmentedControl ariaLabel="Month or week" size="small" value={mode} onChange={setMode} options={[{ value: 'month', label: 'Month' }, { value: 'week', label: 'Week' }]} />
          <button type="button" className="btn-modern-ghost" onClick={() => setSlotsOpen(true)}>
            <CalendarClock size={13} /> Slots
          </button>
          <button type="button" className="btn-modern-ghost" onClick={() => setCursor(new Date())}>
            Today
          </button>
          <button type="button" className="crm-icon-btn" onClick={() => step(-1)} aria-label={mode === 'month' ? 'Previous month' : 'Previous week'}>
            <ChevronLeft size={15} />
          </button>
          <strong className="social-cal__title" aria-live="polite">
            {title}
          </strong>
          <button type="button" className="crm-icon-btn" onClick={() => step(1)} aria-label={mode === 'month' ? 'Next month' : 'Next week'}>
            <ChevronRight size={15} />
          </button>
        </div>
      </header>
      {note && (
        <p className="crm-banner" role="status">
          {note}
        </p>
      )}
      <div className="social-cal" data-mode={mode} role="grid" aria-label={title}>
        <div className="social-cal__head" role="row">
          {names.map((n) => (
            <span key={n} role="columnheader">
              {n}
            </span>
          ))}
        </div>
        <div className="social-cal__weeks">
          {weeks.map((week) => (
            <div key={dayKey(week[0]!)} className="social-cal__week" role="row">
              {week.map((date) => {
                const key = dayKey(date);
                const list = days.get(key) ?? [];
                const limit = mode === 'month' ? 3 : 99;
                // Posting slots nothing is scheduled at yet, in the room the posts leave.
                const free = freeSlotsOn(prefs.slots, posts, date, Date.now()).slice(0, Math.max(0, limit - Math.min(list.length, limit)));
                return (
                  <div
                    key={key}
                    className="social-cal__day"
                    role="gridcell"
                    data-today={key === today ? '' : undefined}
                    data-outside={mode === 'month' && date.getMonth() !== cursor.getMonth() ? '' : undefined}
                    data-over={over === key ? '' : undefined}
                    onDragOver={(e) => {
                      if (!dragging) return;
                      e.preventDefault();
                      setOver(key);
                    }}
                    onDragLeave={() => setOver((o) => (o === key ? null : o))}
                    onDrop={(e) => {
                      e.preventDefault();
                      drop(key);
                    }}
                  >
                    <div className="social-cal__daynum">
                      <span>{date.getDate()}</span>
                      <button type="button" className="social-cal__add" onClick={() => onNew(key)} aria-label={`New post on ${date.toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long' })}`}>
                        <Plus size={12} />
                      </button>
                    </div>
                    {list.slice(0, limit).map((post) => (
                      <button
                        key={post.id}
                        type="button"
                        className="social-cal__post"
                        data-status={post.status}
                        draggable={MOVABLE.includes(post.status) && Boolean(post.scheduledAt)}
                        onDragStart={() => setDragging(post.id)}
                        onDragEnd={() => (setDragging(null), setOver(null))}
                        onClick={() => onCompose(post)}
                        title={`${STATUS[post.status].label}: ${headline(post, 200)}`}
                      >
                        <span className="social-cal__time">{new Date(calendarMoment(post)!).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })}</span>
                        <span className="social-cal__text">{headline(post, 60)}</span>
                        {mode === 'week' && (
                          <span className="social-cal__who">
                            {post.accountIds.slice(0, 4).map((id) => {
                              const a = accounts.find((x) => x.id === id);
                              return a ? <AccountAvatar key={id} account={a} size={16} /> : null;
                            })}
                          </span>
                        )}
                      </button>
                    ))}
                    {free.map((iso) => (
                      <button key={iso} type="button" className="social-cal__slot" onClick={() => onNew(key, partsOfMoment(iso).time)} title="A free posting slot: start a post for it">
                        <span className="social-cal__time">{partsOfMoment(iso).time}</span>
                        <span className="social-cal__text">Free slot</span>
                      </button>
                    ))}
                    {list.length > limit && (
                      <button type="button" className="social-cal__more" onClick={() => (setMode('week'), setCursor(date))}>
                        +{list.length - limit} more
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      {slotsOpen && <SlotsDialog personId={personId} onClose={() => setSlotsOpen(false)} />}
    </div>
  );
};
