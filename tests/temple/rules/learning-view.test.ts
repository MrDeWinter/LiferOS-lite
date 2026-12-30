import assert from 'node:assert/strict';
import { countTop, learningBars, learningDay, learningDays, learningStreak, learningTotals, minutesTop } from 'TEMPLE/learningView';
import type { TempleDay, TempleEntry } from 'TEMPLE/record';

// The Academy's Learning view: what the Temple counted, by day and by week.
const entry = (kind: TempleEntry['kind'], amount: number | undefined, xp = 1): TempleEntry => ({ kind, label: kind, at: '2026-12-08T12:00:00.000Z', xp: { 'knowledge.reading': xp }, amount });
const day = (d: string, entries: Record<string, TempleEntry>): TempleDay => ({ day: d, entries });

const days: Record<string, TempleDay> = {
  '2026-12-07': day('2026-12-07', {
    'learning:phone-a': entry('learning-time', 20),
    'reading:phone-1': entry('reading-time', 30),
    'computer:reading:pc': entry('reading-time', 15),
    'computer:focus:pc': entry('focus-time', 90),
    'deep:s1': entry('deep-focus', 50),
    'cards:deck-1': entry('cards', 12),
    'cards:caught-up': entry('cards', undefined),
    'habit:x': entry('habit-done', 3),
  }),
  '2026-12-09': day('2026-12-09', { 'learning:phone-a': entry('learning-time', 10), 'learning:phone-b': entry('learning-time', 5) }),
  '2026-12-10': day('2026-12-10', { 'reading:phone-2': entry('reading-time', 25) }),
};

const one = learningDay('2026-12-07', days['2026-12-07']);
assert.deepEqual(one, { day: '2026-12-07', learning: 20, reading: 45, readingComputer: 15, focus: 90, deep: 1, cards: 12 }, 'a day: each kind by its amount, a Deep focus session as one (its time is already in focus)');
assert.deepEqual(learningDay('2026-12-08', undefined), { day: '2026-12-08', learning: 0, reading: 0, readingComputer: 0, focus: 0, deep: 0, cards: 0 }, 'a day with nothing');
assert.equal(learningDay('2026-12-09', days['2026-12-09']).learning, 15, 'two phones the same day add up');
assert.equal(learningDay('x', day('x', { a: entry('reading-time', -4), b: entry('reading-time', Number.NaN) })).reading, 0, 'nonsense amounts count nothing');

const list = learningDays(days, '2026-12-06', '2026-12-11');
assert.deepEqual(
  list.map((d) => d.day),
  ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'],
  'every day of the period, none missed',
);
const totals = learningTotals(list);
assert.equal(totals.learning, 35);
assert.equal(totals.reading, 70);
assert.equal(totals.focus, 90);
assert.equal(totals.cards, 12);
assert.equal(totals.activeDays, 3);
assert.equal(totals.days, 6);

// Weeks start on the person's day: Monday (1) puts Sunday the 6th in the week before; Sunday (0) starts a week on it.
const mondays = learningBars(list, 'week', 1);
assert.deepEqual(
  mondays.map((b) => [b.day, b.through, b.span, b.learning]),
  [
    ['2026-11-30', '2026-12-06', 1, 0],
    ['2026-12-07', '2026-12-11', 5, 35],
  ],
);
const sundays = learningBars(list, 'week', 0);
assert.deepEqual(
  sundays.map((b) => [b.day, b.span, b.reading]),
  [['2026-12-06', 6, 70]],
);
assert.equal(learningBars(list, 'day').length, 6, 'by day, a bar a day');

// Days in a row: today (the 11th) not done yet doesn't break it, a day without anything does.
assert.equal(learningStreak(list), 2, 'the 9th and 10th');
assert.equal(learningStreak(learningDays(days, '2026-12-06', '2026-12-10')), 2, 'up to today when today has some');
assert.equal(learningStreak([]), 0);

assert.equal(minutesTop(0), 15);
assert.equal(minutesTop(61), 90);
assert.equal(minutesTop(300), 360);
assert.equal(countTop(7), 10);
assert.equal(countTop(230), 300);

console.log('learning view ok');
