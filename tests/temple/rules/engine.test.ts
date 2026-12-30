import assert from 'node:assert/strict';
import { levelOf, characterLevelOf, attributeLevelNeed, attributeTotals } from 'TEMPLE/attributes';
import { addDays } from 'TEMPLE/days';
import { DAY_FULL_XP, DAY_LIMIT_XP, NEW_TOTALS, dayXp, fold, foldThrough, lifetimeXp, limitDay, cleanItem, type TempleDay, type TempleEntry, type TempleHabit, type TempleQuest, type TempleVice } from 'TEMPLE/record';
import { comebackAverage, currentCleanRun, currentHabitStreak, habitXp, missedBefore, streakWith, withLog, logAt, cleanRunWith } from 'TEMPLE/habits';
import { finishKey, periodStart, questProgress } from 'TEMPLE/quests';
import { mergeDay } from 'TEMPLE/backend';

// ---- Levels: 100 × level^1.5 per attribute, five times that for the character ----
assert.equal(attributeLevelNeed(1), 100);
assert.equal(attributeLevelNeed(4), 800);
assert.deepEqual(levelOf(0), { level: 1, into: 0, need: 100, share: 0 });
assert.equal(levelOf(99).level, 1);
assert.equal(levelOf(100).level, 2);
assert.equal(levelOf(100 + 283).level, 3);
assert.equal(characterLevelOf(499).level, 1);
assert.equal(characterLevelOf(500).level, 2);
let total = 0;
for (let l = 1; l < 10; l++) total += attributeLevelNeed(l);
assert.equal(levelOf(total).level, 10, 'level 10 after the first nine levels');
assert.ok(total > 11_000 && total < 11_200, `${total}`);

// ---- A day's limits: full to 150, half after, 300 at most ----
assert.equal(limitDay(100), 100);
assert.equal(limitDay(DAY_FULL_XP), 150);
assert.equal(limitDay(250), 200);
assert.equal(limitDay(10_000), DAY_LIMIT_XP);
const e = (xp: Record<string, number>, kind = 'card-done') => ({ kind, label: '', at: '2026-10-12T10:00:00Z', xp }) as TempleDay['entries'][string];
const busy: TempleDay = { day: '2026-10-12', entries: { a: e({ 'dexterity.milestones': 120 }), b: e({ 'dexterity.milestones': 130 }), c: e({ 'vitality.fuel': 10 }) } };
assert.deepEqual(dayXp(busy), { 'dexterity.milestones': 200, 'vitality.fuel': 10 });
assert.deepEqual(attributeTotals(dayXp(busy)), { vitality: 10, knowledge: 0, spirit: 0, dexterity: 200, endurance: 0 });

assert.deepEqual(dayXp({ day: 'x', entries: { a: e({ 'spirit.planning': 180 }, 'carried'), b: e({ 'spirit.planning': 200 }) } }), { 'spirit.planning': 175 + 180 }, 'earlier progress isn’t limited');

// ---- Merging: added entries never replace, replaced ones do, removed go ----
const merged = mergeDay({ a: e({ 'vitality.fuel': 1 }) }, { day: 'x', add: { a: e({ 'vitality.fuel': 9 }), b: e({}) }, replace: { c: e({}) }, remove: ['b'] });
assert.deepEqual(Object.keys(merged).sort(), ['a', 'c']);
assert.equal(merged.a.xp['vitality.fuel'], 1);

// ---- Folding old days into the totals ----
const today = '2026-10-12';
const old = addDays(today, -120);
const days: Record<string, TempleDay> = {
  [old]: { day: old, entries: { 'academy:p1': e({ 'knowledge.academy': 20 }, 'puzzle-solved'), x: e({ 'dexterity.output': 400 }) } },
  [today]: busy,
};
const before = lifetimeXp(NEW_TOTALS, days);
const folded = fold(NEW_TOTALS, days, foldThrough(today))!;
assert.deepEqual(folded.remove, [old]);
assert.equal(folded.totals.closed['dexterity.output'], 275, 'the folded day keeps its limit (150 + 250 ÷ 2)');
assert.ok(folded.totals.once.includes('academy:p1'), 'puzzles are remembered once their day goes');
assert.equal(folded.totals.version, 1);
assert.equal(folded.totals.months['2026-06']?.knowledge, 20);
const remaining = { [today]: busy };
assert.deepEqual(lifetimeXp(folded.totals, remaining), before, 'folding never changes the lifetime XP');
assert.equal(fold(folded.totals, remaining, foldThrough(today)), null, 'nothing more to fold');
// A removal that didn't go through: the day is still there, but its XP isn't counted twice.
assert.deepEqual(lifetimeXp(folded.totals, days), before);

// ---- Habits: streaks, comebacks, logs ----
const habit = (log: string, from: string, days = [0, 1, 2, 3, 4, 5, 6]): TempleHabit => ({ kind: 'habit', id: 'h', title: 'Water', sub: 'vitality.fuel', xp: 10, days, createdAt: `${from}T08:00:00`, log: { from, days: log }, best: 0 });
// Done the 8th–11th, the 12th not yet: the streak stands at 4 today.
const h1 = habit('1111', '2026-10-08');
assert.equal(currentHabitStreak(h1, today), 4);
assert.equal(streakWith(h1, today), 5);
assert.deepEqual(habitXp(h1, today).xp, { 'vitality.fuel': 14, 'endurance.streaks': 10 }, 'day 5: 1.4× its XP, 10 streak XP');
// Missed the 10th and 11th: coming back on the 12th.
const h2 = habit('1100', '2026-10-08');
assert.equal(missedBefore(h2, today), 2);
assert.equal(currentHabitStreak(h2, today), 0);
assert.deepEqual(habitXp(h2, today).xp, { 'vitality.fuel': 10, 'endurance.streaks': 2, 'endurance.comebacks': 10 });
assert.equal(habitXp(habit('1110', '2026-10-08'), today).xp['endurance.comebacks'], 20, 'back the day after a miss');
// Weekdays only: weekends don't break it (10/10 Sat, 10/11 Sun; due Mon–Fri).
const weekdays = habit('11100', '2026-10-07', [1, 2, 3, 4, 5]);
assert.equal(streakWith(weekdays, today), 4, 'Wed, Thu, Fri and Monday');
assert.equal(missedBefore(weekdays, today), 0);
assert.equal(comebackAverage(habit('1001011', '2026-10-05'), today), 1.5);
// Logs fill gaps and stay bounded.
let log = withLog({ from: '', days: '' }, '2026-10-10', '1', '0');
log = withLog(log, '2026-10-12', '1', '0');
assert.deepEqual(log, { from: '2026-10-10', days: '101' });
log = withLog(log, '2026-10-08', '1', '0');
assert.deepEqual(log, { from: '2026-10-08', days: '10101' });
assert.equal(logAt(log, '2026-10-09'), '0');
let long = { from: '', days: '' };
for (let d = 0; d < 450; d++) long = withLog(long, addDays('2025-01-01', d), '1', '0');
assert.equal(long.days.length, 400);

// ---- Things to avoid: clean runs ----
const vice = (days: string, from: string): TempleVice => ({ kind: 'vice', id: 'v', title: 'Scrolling', createdAt: `${from}T08:00:00`, log: { from, days }, best: 0 });
assert.equal(currentCleanRun(vice('ccc', '2026-10-09'), today), 3, 'today not said yet keeps the run');
assert.equal(currentCleanRun(vice('cc.', '2026-10-09'), today), 0, 'a day not said breaks it');
assert.equal(currentCleanRun(vice('ccs', '2026-10-10'), today), 0);
assert.equal(cleanRunWith(vice('ccc', '2026-10-09'), today), 4);

// ---- Quests ----
const q = (over: Partial<TempleQuest>): TempleQuest => ({ kind: 'quest', id: 'q', title: 'Q', sub: 'dexterity.milestones', xp: 50, target: 3, repeat: 'none', track: 'card-done', createdAt: '2026-10-05T08:00:00Z', ...over });
const qdays: Record<string, TempleDay> = {
  '2026-10-04': { day: '2026-10-04', entries: { a: { ...e({}), at: '2026-10-04T10:00:00Z' } } },
  '2026-10-06': { day: '2026-10-06', entries: { b: { ...e({}), at: '2026-10-06T10:00:00Z' } } },
  '2026-10-12': { day: '2026-10-12', entries: { c: e({}), w: { kind: 'words', label: '', at: '2026-10-12T10:00:00Z', xp: {}, amount: 1500 } } },
};
const once = questProgress(q({}), qdays, today);
assert.equal(once.count, 2, 'counts since it was made');
assert.equal(once.ready, false);
assert.equal(questProgress(q({ target: 2 }), qdays, today).ready, true);
assert.equal(questProgress(q({ carried: 1 }), qdays, today).ready, true, 'counts carried from folded days');
const weekly = q({ repeat: 'week', target: 1 });
assert.equal(periodStart(weekly, today), '2026-10-12', 'weeks start on Monday here');
assert.equal(questProgress(weekly, qdays, today).count, 1, 'only this week');
assert.equal(finishKey(weekly, today), 'quest:q:2026-10-12');
assert.equal(periodStart(q({ repeat: 'month' }), today), '2026-10-01');
assert.equal(questProgress(q({ track: 'words', target: 2000 }), qdays, today).count, 1500);
const withFinish = { ...qdays, '2026-10-12': { day: '2026-10-12', entries: { ...qdays['2026-10-12'].entries, 'quest:q:once': e({}, 'quest-done') } } };
assert.equal(questProgress(q({ target: 2 }), withFinish, today).done, true);
const claims: Record<string, TempleDay> = { [today]: { day: today, entries: { s1: { kind: 'quest-step', label: '', at: '2026-10-12T09:00:00Z', xp: {}, ref: 'q' }, s2: { kind: 'quest-step', label: '', at: '2026-10-12T09:00:00Z', xp: {}, ref: 'other' } } } };
assert.equal(questProgress(q({ track: 'claim' }), claims, today).count, 1, 'only its own claims');
assert.equal(questProgress(q({ due: '2026-10-10' }), qdays, today).late, true);
// Workouts of every kind count, each once: a recorded walk, a gym session (its sets, session and cardio), a watch's run.
const wk = (key: string, kind: TempleEntry['kind'], amount?: number): [string, TempleEntry] => [key, { kind, label: '', at: '2026-10-12T09:00:00Z', xp: {}, ...(amount !== undefined ? { amount } : {}) }];
const trained: Record<string, TempleDay> = { [today]: { day: today, entries: Object.fromEntries([
  wk('training:walk-1:cardio', 'workout', 82), wk('training:walk-1:moved', 'workout', 8050),
  wk('training:gym-1', 'training', 12), wk('training:gym-1:session', 'training', 50), wk('training:gym-1:cardio', 'workout', 12), wk('training:record:gym-1:bench', 'record', 100),
  wk('health:workout:hc-1', 'workout', 30), wk('health:workout-week:2026-10-12', 'workout', 160), wk('training:distance-week:2026-10-12', 'training-week', 25),
]) } };
assert.equal(questProgress(q({ track: 'workouts', target: 5 }), trained, today).count, 3, 'the walk, the gym session and the watch’s run');
assert.equal(questProgress(q({ track: 'workout-time', target: 500 }), trained, today).count, 82 + 50 + 30, 'each workout’s minutes once');

// ---- Saved data read defensively ----
assert.equal(cleanItem({ kind: 'quest', id: 'x', title: 'X', sub: 'nope' }), null);
assert.equal((cleanItem({ kind: 'habit', id: 'x', title: 'X', sub: 'vitality.fuel', days: [9, 1, 1] }) as TempleHabit).days.join(), '1');

console.log('Temple engine: all checks passed');
