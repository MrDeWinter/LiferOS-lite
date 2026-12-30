import assert from 'node:assert/strict';
import { entryTime, hasNoTime, isRunningTotal } from 'TEMPLE/entryTime';
import { cleanEntry, type TempleEntry } from 'TEMPLE/record';
import { readingEntry } from 'TEMPLE/reading';

// The time an XP entry shows beside its day (Latest XP on the computer and the phone).
const local = (h: number, m: number, day = 8) => new Date(2026, 11, day, h, m).toISOString();
const entry = (over: Partial<TempleEntry>): TempleEntry => ({ kind: 'card-done', label: 'Finished a card', at: local(14, 32), xp: { 'dexterity.output': 10 }, ...over });

// ---- Something that happened at a time: that time ----
assert.equal(entryTime(entry({}), '2026-12-08'), '14:32');
assert.equal(entryTime(entry({ kind: 'workout', at: local(7, 5) }), '2026-12-08'), '07:05');
// A reading session from the phone is one session (its own time), reading on the computer the day's total.
const phoneReading = readingEntry({ id: 'r', title: '', where: 'phone', startedAt: Date.parse(local(20, 0)), finishedAt: Date.parse(local(20, 40)), pausedMs: 0 }, 40);
assert.equal(isRunningTotal(phoneReading), false);
assert.equal(entryTime(phoneReading, '2026-12-08'), '20:40');
assert.equal(isRunningTotal(entry({ kind: 'reading-time', ref: 'machine-1' })), true);

// ---- A day's running total: when it was last counted, that day only ----
assert.equal(entryTime(entry({ kind: 'steps', at: local(16, 10) }), '2026-12-08'), 'by 16:10');
assert.equal(entryTime(entry({ kind: 'words', at: local(11, 0) }), '2026-12-08'), 'by 11:00');
assert.equal(entryTime(entry({ kind: 'steps', at: local(8, 10, 9) }), '2026-12-08'), '', 'a whole day’s steps read the next morning: no time');
assert.equal(isRunningTotal(entry({ kind: 'cards', amount: 12 })), true, 'flashcards reviewed so far');
assert.equal(isRunningTotal(entry({ kind: 'cards' })), false, 'all reviewed: a moment');

// ---- No real time: nothing shown ----
assert.equal(entryTime(entry({ timeless: true }), '2026-12-08'), '');
assert.equal(hasNoTime(entry({ kind: 'habit-done', at: '2026-12-07T21:00:00' })), true, 'a habit ticked for yesterday before the mark existed');
assert.equal(entryTime(entry({ at: 'not a time' }), '2026-12-08'), '');

// The mark is kept when an entry is read back, and only when it's true.
assert.equal(cleanEntry({ ...entry({}), timeless: true })?.timeless, true);
assert.equal('timeless' in (cleanEntry({ ...entry({}), timeless: 'yes' }) ?? {}), false);

console.log('entry times ok');
