import assert from 'node:assert/strict';
import { classify, pageTitleOf, siteOf, steadyInput, summarizeDay } from 'TEMPLE/computerKinds.mjs';
import { computerEntries, deepBonus, deepEntry, duration, finishedSomething, focusMinutes, keptClear, readingMinutes, UNFINISHED_FOCUS_XP, type DaySummary, type SessionRecord } from 'TEMPLE/computer';

const MIN = 60_000;

// ---- What a window is ----
assert.equal(pageTitleOf('How to X - Stack Overflow - Google Chrome'), 'How to X - Stack Overflow');
assert.equal(pageTitleOf(`Q - Stack Overflow and 2 more pages - Personal - Microsoft${String.fromCharCode(0x200b)} Edge`), 'Q - Stack Overflow - Personal', 'Edge: tab groups and the invisible character');
assert.equal(siteOf('Q - Stack Overflow - Personal'), 'Stack Overflow', 'a known site beats the profile name after it');
assert.equal(siteOf('(12) Funny cats - YouTube'), 'YouTube');
assert.equal(siteOf('Home / X'), 'X');
assert.equal(siteOf('YouTube'), 'YouTube', 'a title that is only the site');

const kind = (exe: string, title: string, labels = {}) => classify({ exe, app: exe, title }, labels).kind;
assert.equal(kind('chrome', '(12) Funny cats - YouTube - Google Chrome'), 'distraction');
assert.equal(kind('chrome', 'CRM · LiferOS - Google Chrome'), 'work', 'LiferOS’s work wings are work');
assert.equal(kind('chrome', 'The Temple · LiferOS - Google Chrome'), 'other', 'the Temple itself isn’t');
assert.equal(kind('chrome', 'The Academy · LiferOS - Google Chrome'), 'reading');
assert.equal(kind('chrome', 'report.pdf - Google Chrome'), 'reading', 'a PDF reads as reading');
assert.equal(kind('chrome', 'Some blog - Google Chrome'), 'other', 'unknown pages aren’t counted');
assert.equal(kind('Code', 'app.ts - Visual Studio Code'), 'work');
assert.equal(kind('SumatraPDF', 'book.pdf'), 'reading');
assert.equal(kind('steam', 'Steam'), 'distraction');
assert.equal(kind('Spotify', 'Spotify'), 'other');
assert.equal(kind('chrome', 'Some blog - Google Chrome', { sites: { 'some blog': 'reading' } }), 'reading', 'the person’s label wins');
assert.equal(kind('chrome', '(1) Talk - YouTube - Google Chrome', { sites: { youtube: 'reading' } }), 'reading', 'even over a known site');
assert.equal(kind('Code', 'x', { apps: { code: 'other' } }), 'other', 'and for apps');
assert.equal(classify({ exe: 'Code', app: 'Visual Studio Code', title: '' }).guessed, true);
assert.equal(classify({ exe: 'Code', app: 'Visual Studio Code', title: '' }, { apps: { code: 'work' } }).guessed, false);

// ---- A mouse jiggler: an even beat ----
const beat = Array.from({ length: 10 }, (_, i) => i * 30_000);
assert.equal(steadyInput(beat), true, 'every 30 s exactly');
assert.equal(steadyInput(beat.map((t, i) => t + (i % 3) * 4000)), false, 'people are uneven');
assert.equal(steadyInput(Array.from({ length: 10 }, (_, i) => i * 5000)), false, 'continuous typing (every sample) isn’t a beat');
assert.equal(steadyInput(beat.slice(0, 6)), false, 'too few to tell');

// ---- A day: blocks, away, steady ----
const at = (m: number) => Date.UTC(2026, 9, 13, 8, 0) + m * MIN;
const span = (from: number, to: number, exe: string, title: string, on = true, steady = false) => ({ s: at(from), e: at(to), exe, app: exe, title, on, steady });
const day = summarizeDay([
  span(0, 25, 'Code', 'a.ts'), // 25 min of work
  span(25, 26, 'chrome', 'Chat - Slack - Google Chrome'), // 1 min: a short break keeps the block going? Slack in a browser is unknown: other
  span(26, 40, 'Code', 'b.ts'), // 14 more: one block of 39 min
  span(40, 45, 'Code', 'b.ts', false), // nobody there: not counted
  span(50, 56, 'Code', 'c.ts'), // after a 10 min gap: a block of 6 min (too short for Focus)
  span(60, 72, 'SumatraPDF', 'book.pdf'), // 12 min of reading
  span(72, 75, 'chrome', 'x - YouTube - Google Chrome'), // 3 min distraction
  span(75, 100, 'chrome', 'y - YouTube - Google Chrome', false), // 25 min unattended: counts 10
  span(100, 130, 'Code', 'd.ts', true, true), // an even beat: not counted
]);
assert.equal(day.ms.work, 45 * MIN);
assert.equal(day.ms.reading, 12 * MIN);
assert.equal(day.ms.distraction, 13 * MIN, 'a distraction left in front counts 10 minutes at most');
assert.deepEqual(day.blocks.work.map((ms) => ms / MIN), [39, 6], 'a short break keeps a block going; a long one ends it');
assert.deepEqual(day.blocks.reading.map((ms) => ms / MIN), [12]);
assert.equal(day.steadyMs, 30 * MIN);
assert.equal(day.top[0].name, 'Code');

const summary = (work: number[], reading: number[] = []): DaySummary => ({ day: '2026-10-13', ms: { work: 0, reading: 0, distraction: 0, other: 0 }, blocks: { work: work.map((m) => m * MIN), reading: reading.map((m) => m * MIN) }, top: [], steadyMs: 0, first: null, last: null });
assert.equal(focusMinutes(summary([39, 6])), 39, 'blocks under 10 minutes don’t count toward Focus');
assert.equal(readingMinutes(summary([], [12, 4])), 12, 'reading blocks from 5 minutes');

// ---- XP, and the balance rule ----
let e = computerEntries(summary([60, 30]), 'pc', {});
assert.equal(e.focus?.xp['dexterity.focus'], 45, '90 minutes: 45 XP');
assert.equal(e.held, false);
e = computerEntries(summary([180, 60]), 'pc', {});
assert.equal(e.focus?.xp['dexterity.focus'], UNFINISHED_FOCUS_XP, 'four hours with nothing finished: held');
assert.equal(e.held, true);
assert.match(e.focus!.label, /held at 60 XP/);
const finished = { 'board:b:c1': { kind: 'card-done' as const, label: 'Finished “X”', at: '', xp: { 'dexterity.milestones': 10 } } };
e = computerEntries(summary([180, 60]), 'pc', finished);
assert.equal(e.focus?.xp['dexterity.focus'], 120, 'a card done lifts it');
assert.equal(finishedSomething({ 'computer:focus:pc': { kind: 'focus-time', label: '', at: '', xp: { 'dexterity.focus': 50 } } }), false, 'its own entries don’t count as finished');
e = computerEntries(summary([], [30]), 'pc', {});
assert.equal(e.focus, null);
assert.equal(e.reading?.xp['knowledge.reading'], 15);
assert.equal(e.reading?.kind, 'reading-time');
assert.equal(duration(45), '45 min');
assert.equal(duration(125), '2 h 05 min');
assert.equal(duration(120), '2 h');

// ---- Deep focus kept clear ----
const session = (extra: Partial<SessionRecord>): SessionRecord => ({ id: 's', kind: 'deep', startedAt: 0, endedAt: 50 * MIN, minutes: 50, completed: true, activeMs: 50 * MIN, ms: { work: 45 * MIN, reading: 0, distraction: MIN, other: 4 * MIN }, blocks: { work: [], reading: [] }, top: [], steadyMs: 0, ...extra });
assert.equal(keptClear(session({})), true, 'run to the end, little distraction, mostly work');
assert.equal(keptClear(session({ completed: false })), false, 'ended early');
assert.equal(keptClear(session({ ms: { work: 40 * MIN, reading: 0, distraction: 5 * MIN, other: 5 * MIN } })), false, 'five minutes of distraction');
assert.equal(keptClear(session({ ms: { work: 20 * MIN, reading: 0, distraction: 0, other: 30 * MIN } })), false, 'too little work in it');
assert.equal(keptClear(session({ kind: 'work' })), false, 'Work sessions have no bonus');
assert.equal(deepBonus(50), 10);
assert.equal(deepBonus(25), 5);
const entry = deepEntry(session({}));
assert.equal(entry.kind, 'deep-focus');
assert.equal(entry.xp['dexterity.focus'], 10);
assert.match(entry.label, /Deep focus, 50 min, kept clear/);

console.log('time on the computer: all passed');
