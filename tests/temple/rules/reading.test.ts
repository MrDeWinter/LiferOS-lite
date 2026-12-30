import assert from 'node:assert/strict';
import { MAX_READING_MINUTES, manualInReach, readingEntry, readingMinutes, readingStretches, readingXp, type ReadingSession } from 'TEMPLE/reading';

// Reading sessions from the phone (LiferCompanion's Reading): on the phone, or on another device.
const min = 60_000;
const t0 = Date.parse('2026-12-08T20:00:00Z');
const session = (over: Partial<ReadingSession>): ReadingSession => ({ id: 'r1', title: '', where: 'phone', startedAt: t0, finishedAt: t0 + 60 * min, pausedMs: 0, spans: [], ...over });

// ---- Another device: on trust, from the timer, pauses left out ----
assert.equal(readingMinutes(session({ where: 'other' })), 60);
assert.equal(readingMinutes(session({ where: 'other', pausedMs: 15 * min })), 45, 'pauses don’t count');
assert.equal(readingMinutes(session({ where: 'other', finishedAt: t0 + 4 * min + 59_000 })), 0, 'under 5 minutes doesn’t count');
assert.equal(readingMinutes(session({ where: 'other', finishedAt: t0 + 20 * 60 * min })), MAX_READING_MINUTES, 'a timer left running overnight counts the most a session can');

// ---- On the phone: only stretches a reading app was in front ----
assert.equal(readingMinutes(session({ spans: [] })), 0, 'no reading app in front: nothing');
assert.equal(readingMinutes(session({ spans: [[t0, t0 + 30 * min]] })), 30);
// A quick look at a message (under 90 s) doesn't break a stretch, and isn't counted itself.
assert.deepEqual(readingStretches([[t0, t0 + 3 * min], [t0 + 4 * min, t0 + 7 * min]], t0, t0 + 60 * min), [6 * min]);
assert.equal(readingMinutes(session({ spans: [[t0, t0 + 3 * min], [t0 + 4 * min, t0 + 7 * min]] })), 6);
// A longer look away ends it: two stretches of 3 minutes each are too short to count.
assert.equal(readingMinutes(session({ spans: [[t0, t0 + 3 * min], [t0 + 10 * min, t0 + 13 * min]] })), 0);
// Only the stretches of 5 minutes or more count.
assert.equal(readingMinutes(session({ spans: [[t0, t0 + 3 * min], [t0 + 10 * min, t0 + 25 * min]] })), 15);
// Overlapping spans count once; spans outside the session are cut to it.
assert.equal(readingMinutes(session({ spans: [[t0 - 30 * min, t0 + 10 * min], [t0 + 5 * min, t0 + 12 * min]] })), 12);
// Never more than the session ran (pauses left out).
assert.equal(readingMinutes(session({ pausedMs: 40 * min, spans: [[t0, t0 + 60 * min]] })), 20);

// ---- XP and the entry ----
assert.equal(readingXp(45), 22, '1 XP per 2 minutes, as on the computer');
const e = readingEntry(session({ where: 'other', title: 'Dune' }), 45);
assert.equal(e.kind, 'reading-time');
assert.deepEqual(e.xp, { 'knowledge.reading': 22 });
assert.equal(e.amount, 45);
assert.equal(e.label, '45 min of reading on another device · Dune');
assert.equal(readingEntry(session({}), 70).label, '1 h 10 min of reading on your phone');

// ---- Added by hand (the timer was forgotten): on trust, the last 7 days only ----
assert.equal(readingMinutes(session({ manual: true, spans: [] })), 60, 'counted from its minutes, like another device');
const m = readingEntry(session({ manual: true, where: 'other', title: 'Dune' }), 40);
assert.equal(m.label, '40 min of reading · Dune (added by hand)');
assert.equal(m.ref, 'reading:manual');
const now = new Date(2026, 11, 8, 21, 0).getTime();
assert.ok(manualInReach(new Date(2026, 11, 8, 7, 0).getTime(), now), 'today');
assert.ok(manualInReach(new Date(2026, 11, 2, 0, 0).getTime(), now), 'the first of the last 7 days');
assert.ok(!manualInReach(new Date(2026, 11, 1, 23, 59).getTime(), now), 'a week ago is too far back');
assert.ok(!manualInReach(now + 60_000, now), 'never in the future');

console.log('reading sessions');
