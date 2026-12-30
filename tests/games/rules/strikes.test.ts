// What hurts you (src/lib/games/strikeRules.ts) and what fights for you (powers.ts): the life rules' misses with
// their reasons and moments, presets, cleaning, Powers' hits and a person's pace.
import assert from 'node:assert/strict';
import { PRESETS, cleanRules, lifeMisses, presetOf, sinceFor, type StrikeRules } from 'LIB/games/strikeRules';
import { cleanPower, dayShare, hitOf, paceOf, powerName, startingPace } from 'LIB/games/powers';
import type { TempleGoal, TempleQuest, TempleVice } from 'LIB/temple/record';
import { MON, dayOf, newWorld, record } from './world';

const calm = PRESETS[0].rules;
const withRules = (life: Partial<StrikeRules['life']>): StrikeRules => cleanRules({ ...calm, life: { ...calm.life, ...life } });

// ---- Body rules: judged at the day's end, sleep at noon; a day without data never strikes ----
{
  const world = newWorld({
    health: { [dayOf(MON('12:00'))]: { steps: 3200, asleepMin: 350 }, [dayOf(MON('12:00', 1))]: { steps: 9000 } },
    water: { [dayOf(MON('12:00'))]: { ml: 1200, goal: 2500 }, [dayOf(MON('12:00', 1))]: { goal: 2500 } },
    food: { [dayOf(MON('12:00'))]: { kcal: 2600, logged: true, target: 2200 }, [dayOf(MON('12:00', 1))]: { kcal: 3500, logged: false, target: 2200 } },
  });
  const rules = withRules({ steps: { on: true, size: 'normal', least: 6000 }, sleep: { on: true, size: 'normal', hours: 7 }, water: { on: true, size: 'light' }, calories: { on: true, size: 'normal', over: 10 } });
  const since = sinceFor(rules, MON('00:30'));
  const misses = lifeMisses(rules, world, since, MON('10:00', 2));
  const keys = misses.map((m) => m.key).sort();
  assert.deepEqual(keys, ['calories:2026-11-23', 'sleep:2026-11-23', 'steps:2026-11-23', 'water:2026-11-23']);
  const steps = misses.find((m) => m.rule === 'steps')!;
  assert.equal(steps.at, MON('00:00', 1), 'judged when the day ends');
  assert.match(steps.reason, /3,200 of your 6,000 steps on Monday/);
  assert.equal(misses.find((m) => m.rule === 'sleep')!.at, MON('12:00'));
  assert.match(misses.find((m) => m.rule === 'calories')!.reason, /2,600 kcal against your 2,200/);
  assert.equal(misses.find((m) => m.rule === 'water')!.size, 'light');
  // Before the day ends nothing is judged.
  assert.equal(lifeMisses(rules, world, since, MON('23:00')).filter((m) => m.rule === 'steps').length, 0);
}

// ---- Quests, goals and slips ----
{
  const quest: TempleQuest = { kind: 'quest', id: 'q', title: 'Ship the site', sub: 'dexterity.output', xp: 25, target: 1, repeat: 'none', track: 'claim', due: dayOf(MON('12:00')), createdAt: '2026-11-01T00:00:00.000Z' };
  const lateDone: TempleQuest = { ...quest, id: 'q2', doneAt: new Date(MON('10:00', 1)).toISOString() };
  const onTime: TempleQuest = { ...quest, id: 'q3', doneAt: new Date(MON('10:00')).toISOString() };
  const suggested: TempleQuest = { ...quest, id: 'q4', suggested: { by: 'Gamemaster', at: '2026-11-01T00:00:00.000Z' } };
  const goal: TempleGoal = { kind: 'goal', id: 'g', title: 'Run 10 km', why: '', by: dayOf(MON('12:00')), sub: 'vitality.conditioning', steps: [], status: 'active', createdAt: '2026-11-01T00:00:00.000Z' };
  const vice: TempleVice = { kind: 'vice', id: 'v', title: 'Doomscrolling', createdAt: '2026-11-01T00:00:00.000Z', log: { from: dayOf(MON('12:00')), days: 'cs' }, best: 0 };
  const world = newWorld({ items: [quest, lateDone, onTime, suggested, goal, vice] });
  const rules = withRules({ quest: { on: true, size: 'heavy' }, goal: { on: true, size: 'heavy' }, slip: { on: true, size: 'normal' } });
  const misses = lifeMisses(rules, world, sinceFor(rules, MON('08:00')), MON('15:00', 1));
  assert.deepEqual(misses.map((m) => m.key).sort(), ['goal:g', 'quest:q', 'quest:q2', 'slip:v:2026-11-24']);
  assert.equal(misses.find((m) => m.key === 'slip:v:2026-11-24')!.at, MON('15:00', 1), 'today’s slip strikes when seen');
}

// ---- Presets and cleaning ----
{
  for (const p of PRESETS) assert.equal(presetOf(p.rules), p.id);
  const own = withRules({ habit: { on: true, size: 'light' } });
  assert.equal(presetOf(own), null);
  const cleaned = cleanRules({ life: { steps: { on: true, size: 'huge', least: 99 } } });
  assert.deepEqual(Object.keys(cleaned), ['life'], 'nothing but the life rules is kept');
  assert.equal(cleaned.life.steps.size, 'normal');
  assert.equal(cleaned.life.steps.least, 500);
  // Changing one rule only moves that rule's start.
  const before = sinceFor(own, 1000);
  const both = withRules({ habit: { on: true, size: 'light' }, morning: { on: true, size: 'normal', by: '08:00' } });
  const after = sinceFor(both, 5000, before, own);
  assert.deepEqual(after, { habit: 1000, morning: 5000 });
}

// ---- Powers and pace ----
{
  const world = newWorld();
  const entry = { kind: 'card-done' as const, label: 'Finished', at: '2026-11-23T10:00:00.000Z', xp: { 'dexterity.output': 20, 'dexterity.focus': 5 } };
  assert.equal(hitOf('board:b1:c1', entry, { kind: 'everything' }), 25);
  assert.equal(hitOf('board:b1:c1', entry, { kind: 'board', boardId: 'b1' }), 25);
  assert.equal(hitOf('board:b2:c1', entry, { kind: 'board', boardId: 'b1' }), 0);
  assert.equal(hitOf('board:b1:c1', entry, { kind: 'attribute', subs: ['dexterity.focus'] }), 5);
  assert.equal(hitOf('x', { ...entry, kind: 'carried' }, { kind: 'everything' }), 0, 'earlier progress never hits');
  assert.equal(hitOf('x', { ...entry, kind: 'habit-done' }, { kind: 'habits' }), 25);
  assert.equal(powerName({ kind: 'attribute', subs: ['vitality.conditioning', 'vitality.strength', 'vitality.recovery', 'vitality.fuel'] }), 'Vitality');
  assert.deepEqual(cleanPower({ kind: 'mix', kinds: ['carried', 'steps', 'nope'] }), { kind: 'mix', kinds: ['steps'] });
  assert.deepEqual(cleanPower({ kind: 'board', boardId: '' }), { kind: 'board', boardId: null });
  // Pace: with a fortnight of 60 a day, the usual day is 60; with no history, the starting pace.
  for (let i = 1; i <= 14; i++) record(world, MON('12:00', -i), `d${i}`, 60);
  assert.equal(paceOf(world.days, { kind: 'everything' }, dayOf(MON('12:00'))), 60);
  assert.equal(paceOf({}, { kind: 'focus' }, dayOf(MON('12:00'))), startingPace({ kind: 'focus' }));
  assert.equal(dayShare(30, 60), 'about half a usual day');
  // Quiet days count too: 10 days of 140 in the fortnight is 100 a day.
  const quiet = newWorld();
  for (let i = 1; i <= 10; i++) record(quiet, MON('12:00', -i), `q${i}`, 140);
  assert.equal(paceOf(quiet.days, { kind: 'everything' }, dayOf(MON('12:00'))), 100, 'calendar days');
}

console.log('life rules, presets, Powers and pace');
