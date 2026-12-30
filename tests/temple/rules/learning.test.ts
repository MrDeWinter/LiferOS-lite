import assert from 'node:assert/strict';
import { LEARNING_DAYS, MAX_LEARNING_MINUTES, learningDayInReach, learningEntry, learningMinutes, learningXp } from 'TEMPLE/learning';
import { entryTime } from 'TEMPLE/entryTime';

// Time in learning apps on the phone (Duolingo and others), noticed by LiferCompanion: a day of stretches.
const min = 60_000;
const day = '2026-12-08';
const at = (h: number, m = 0) => new Date(2026, 11, 8, h, m).getTime();

assert.equal(learningMinutes([], day), 0, 'nothing in a learning app');
assert.equal(learningMinutes([[at(8), at(8, 12)]], day), 12, 'a 12-minute lesson');
assert.equal(learningMinutes([[at(8), at(8, 4)]], day), 0, 'under 5 minutes in a day doesn’t count');
// Three short lessons through the day add up.
assert.equal(learningMinutes([[at(8), at(8, 3)], [at(13), at(13, 3)], [at(21), at(21, 3)]], day), 9);
// Opened for a reminder for 30 seconds: not counted.
assert.equal(learningMinutes([[at(8), at(8, 6)], [at(12), at(12, 0) + 30_000]], day), 6);
// A look at a message under 90 seconds joins a lesson; it isn't counted itself.
assert.equal(learningMinutes([[at(8), at(8, 3)], [at(8, 4), at(8, 7)]], day), 6);
// Only the day itself counts (a lesson over midnight is split between the days).
assert.equal(learningMinutes([[at(23, 50), at(23, 50) + 20 * min]], day), 10);
assert.equal(learningMinutes([[at(9), at(9) + 10 * 60 * min]], day), MAX_LEARNING_MINUTES, 'never more than a day can count');

// 1 XP for every 2 minutes, to Knowledge · Academy; a running total for the day.
const e = learningEntry(15, new Date(at(14, 32)).toISOString());
assert.equal(learningXp(15), 7);
assert.deepEqual(e.xp, { 'knowledge.academy': 7 });
assert.equal(e.kind, 'learning-time');
assert.equal(e.label, '15 min in learning apps on your phone');
assert.equal(entryTime(e, day), 'by 14:32');

// The phone may send the last week's days only, never tomorrow.
assert.equal(learningDayInReach(day, day), true);
assert.equal(learningDayInReach('2026-12-02', day), true, `the first of the last ${LEARNING_DAYS} days`);
assert.equal(learningDayInReach('2026-12-01', day), false);
assert.equal(learningDayInReach('2026-12-09', day), false);
assert.equal(learningDayInReach('yesterday', day), false);

console.log('learning apps ok');
