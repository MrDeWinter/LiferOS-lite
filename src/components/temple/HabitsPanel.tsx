import React from 'react';
import { Ban, Check, Pencil, Plus, RotateCcw } from 'lucide-react';
import { attributeColor, attributeOfSub, subOf } from '../../lib/temple/attributes';
import { addDays, dateOf } from '../../lib/temple/days';
import { currentCleanRun, currentHabitStreak, isDone, isDue, logAt } from '../../lib/temple/habits';
import type { TempleHabit, TempleVice } from '../../lib/temple/record';
import { markVice, toggleHabit } from '../../lib/temple/actions';
import { weekdayNames } from '../../lib/region';
import { AttributeIcon } from './AttributeIcon';
import { longDate, plural } from './format';

/**
 * Habits (things to do on set days) and things to stay away from, for this
 * week at a glance. Today and yesterday can be ticked; earlier days are as
 * they were.
 */
export const HabitsPanel: React.FC<{
  habits: TempleHabit[];
  vices: TempleVice[];
  today: string;
  thisWeek: string;
  onNew: (kind: 'habit' | 'vice') => void;
  onEdit: (item: TempleHabit | TempleVice) => void;
}> = ({ habits, vices, today, thisWeek, onNew, onEdit }) => {
  const yesterday = addDays(today, -1);
  const names = weekdayNames('narrow');
  const week = Array.from({ length: 7 }, (_, i) => addDays(thisWeek, i));

  return (
    <section className="temple-glass temple-panel temple-habits" aria-labelledby="temple-habits-title">
      <header className="temple-panel__head">
        <div>
          <h3 id="temple-habits-title" className="temple-panel__title">
            Habits
          </h3>
          <p className="temple-panel__sub">Each day in a row is worth more. Tick today or yesterday.</p>
        </div>
        <div className="temple-panel__controls">
          <button type="button" className="btn-modern-secondary temple-small-btn" onClick={() => onNew('vice')}>
            <Ban size={13} /> Something to avoid
          </button>
          <button type="button" className="btn-modern-secondary temple-small-btn" onClick={() => onNew('habit')}>
            <Plus size={13} /> New habit
          </button>
        </div>
      </header>

      {habits.length === 0 && vices.length === 0 ? (
        <p className="temple-empty">Add the habits you never want to skip, like getting up on time or drinking water, and anything you’re staying away from.</p>
      ) : (
        <ul className="temple-habit-list">
          {habits.map((habit) => {
            const attribute = attributeOfSub(habit.sub);
            const streak = currentHabitStreak(habit, today);
            const doneToday = isDone(habit, today);
            return (
              <li key={habit.id} className="temple-habit" style={{ '--attr': attributeColor(attribute) } as React.CSSProperties}>
                <span className="temple-habit__icon">
                  <AttributeIcon attribute={attribute} size={16} />
                </span>
                <div className="temple-habit__text">
                  <span className="temple-habit__title">{habit.title}</span>
                  <span className="temple-habit__line">
                    {subOf(habit.sub).label} · {streak > 0 ? `${plural(streak, 'day', 'days')} in a row` : 'No run yet'}
                    {habit.best > streak ? ` (best ${habit.best})` : ''}
                  </span>
                </div>
                <div className="temple-week" role="group" aria-label={`${habit.title} this week`}>
                  {week.map((day, i) => {
                    const due = isDue(habit, day);
                    const done = isDone(habit, day);
                    const future = day > today;
                    const state = done ? 'done' : future ? 'future' : !due ? 'rest' : day === today ? 'today' : 'missed';
                    const tickable = day === today || day === yesterday;
                    const words = `${longDate(dateOf(day))}: ${done ? 'done' : future ? 'to come' : !due ? 'not due' : day === today ? 'not yet' : 'missed'}`;
                    return tickable ? (
                      <button
                        key={day}
                        type="button"
                        className="temple-week__day"
                        data-state={state}
                        aria-pressed={done}
                        aria-label={`${words}. ${done ? 'Untick' : 'Tick'} it.`}
                        title={words}
                        onClick={() => toggleHabit(habit, day)}
                      >
                        <span aria-hidden="true">{names[i]}</span>
                      </button>
                    ) : (
                      <span key={day} className="temple-week__day" data-state={state} title={words} aria-label={words} role="img">
                        <span aria-hidden="true">{names[i]}</span>
                      </span>
                    );
                  })}
                </div>
                <button type="button" className="temple-tick" aria-pressed={doneToday} onClick={() => toggleHabit(habit, today)}>
                  <Check size={14} /> {doneToday ? 'Done today' : 'Mark done'}
                </button>
                <button type="button" className="icon-btn temple-habit__edit" onClick={() => onEdit(habit)} aria-label={`Edit ${habit.title}`} title="Edit">
                  <Pencil size={13} />
                </button>
              </li>
            );
          })}
          {vices.map((vice) => {
            const run = currentCleanRun(vice, today);
            const mark = logAt(vice.log, today);
            const markYesterday = logAt(vice.log, yesterday);
            const askYesterday = !markYesterday || markYesterday === '.';
            const madeBefore = vice.createdAt.slice(0, 10) <= yesterday;
            return (
              <li key={vice.id} className="temple-habit temple-habit--vice" style={{ '--attr': attributeColor('endurance') } as React.CSSProperties}>
                <span className="temple-habit__icon">
                  <Ban size={16} color="var(--attr-endurance)" aria-hidden="true" />
                </span>
                <div className="temple-habit__text">
                  <span className="temple-habit__title">Staying away from {vice.title}</span>
                  <span className="temple-habit__line">
                    {run > 0 ? `${plural(run, 'clean day', 'clean days')} in a row` : 'No clean days in a row yet'}
                    {vice.best > run ? ` (best ${vice.best})` : ''}
                  </span>
                </div>
                {askYesterday && madeBefore ? (
                  <div className="temple-vice__ask" role="group" aria-label="Yesterday">
                    <span>Yesterday?</span>
                    <button type="button" className="btn-modern-ghost temple-small-btn" onClick={() => markVice(vice, yesterday, 'c')}>
                      Clean
                    </button>
                    <button type="button" className="btn-modern-ghost temple-small-btn" onClick={() => markVice(vice, yesterday, 's')}>
                      Slipped
                    </button>
                  </div>
                ) : (
                  <span />
                )}
                {mark === 'c' || mark === 's' ? (
                  <button type="button" className="temple-tick" aria-pressed={mark === 'c'} data-slipped={mark === 's' ? '' : undefined} onClick={() => markVice(vice, today, '.')} title="Undo">
                    {mark === 'c' ? <Check size={14} /> : <RotateCcw size={13} />} {mark === 'c' ? 'Clean today' : 'Slipped today'}
                  </button>
                ) : (
                  <span className="temple-vice__today">
                    <button type="button" className="temple-tick" onClick={() => markVice(vice, today, 'c')}>
                      <Check size={14} /> Clean today
                    </button>
                    <button type="button" className="btn-modern-ghost temple-small-btn" onClick={() => markVice(vice, today, 's')}>
                      I slipped
                    </button>
                  </span>
                )}
                <button type="button" className="icon-btn temple-habit__edit" onClick={() => onEdit(vice)} aria-label={`Edit ${vice.title}`} title="Edit">
                  <Pencil size={13} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
