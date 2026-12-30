import assert from 'node:assert/strict';
import { goalProgress } from 'TEMPLE/goals';
import { questProgress } from 'TEMPLE/quests';
import { cleanEntry, cleanItem, type TempleDay, type TempleGoal, type TempleQuest } from 'TEMPLE/record';
// Plain JavaScript, shared with the server.
import { accessFromLevels, clampAccess, levelOf, normalizeAccess, presetArea, withNewParts, areaOf } from '../../../src/lib/connector/areas.mjs';
import { toolsFor } from '../../../src/lib/connector/tools.mjs';

const today = '2026-10-22';
const quest = (over: Partial<TempleQuest>): TempleQuest => ({ kind: 'quest', id: 'q', title: 'Q', sub: 'vitality.conditioning', xp: 25, target: 1, repeat: 'week', track: 'claim', createdAt: '2026-10-19T00:00:00Z', ...over });
const at = '2026-10-21T10:00:00Z';

// ---- A suggestion counts nothing until it's accepted ----
const step = { kind: 'quest-step' as const, label: '', at, xp: {}, ref: 'q' };
const days: Record<string, TempleDay> = { '2026-10-21': { day: '2026-10-21', entries: { 'quest-step:q:x': step } } };
const suggested = quest({ suggested: { by: 'Gamemaster', why: 'Because', at } });
assert.deepEqual(questProgress(suggested, days, today), { count: 0, target: 1, done: false, ready: false, late: false }, 'a suggestion counts nothing');
assert.equal(questProgress(quest({}), days, today).count, 1, 'the same quest, accepted, counts its claim');
assert.equal(questProgress(quest({ track: 'ritual', suggested: { by: 'G', at } }), { [today]: { day: today, entries: { r: { kind: 'ritual', label: '', at, xp: {}, amount: 30 } } } }, today).ready, false, 'never ready while suggested');

// Kept as saved: who suggested it and why; entries keep who recorded them.
const kept = cleanItem({ ...suggested, suggested: { by: 'G'.repeat(200), why: 'w', at } }) as TempleQuest;
assert.equal(kept.suggested?.by.length, 80);
assert.equal(kept.suggested?.why, 'w');
assert.equal((cleanItem(quest({})) as TempleQuest).suggested, undefined);
assert.equal(cleanEntry({ ...step, by: 'Gamemaster' })?.by, 'Gamemaster');
assert.equal(cleanEntry(step)?.by, undefined);

// A goal leaves out quests still suggested.
const goal: TempleGoal = { kind: 'goal', id: 'g', title: 'G', why: 'w', sub: 'vitality.conditioning', steps: [], status: 'active', createdAt: '2026-10-01T00:00:00Z' };
assert.equal(goalProgress(goal, [quest({ id: 'a', goalId: 'g' }), quest({ id: 'b', goalId: 'g', suggested: { by: 'G', at } })], {}, today).quests.length, 1);

// ---- Quests counted from the phone's health data ----
const health: Record<string, TempleDay> = {
  '2026-10-20': {
    day: '2026-10-20',
    entries: {
      'health:steps': { kind: 'steps', label: '', at, xp: {}, amount: 9000 },
      'health:steps-normal': { kind: 'steps', label: '', at, xp: {}, amount: 9000 },
      'health:workout:w1': { kind: 'workout', label: '', at, xp: {}, amount: 35 },
      'health:workout:w2': { kind: 'workout', label: '', at, xp: {}, amount: 20 },
      'health:workout-week:2026-10-19': { kind: 'workout', label: '', at, xp: {}, amount: 55 },
      'health:sleep': { kind: 'sleep', label: '', at, xp: {}, amount: 450 },
      'health:bedtime': { kind: 'sleep', label: '', at, xp: {} },
    },
  },
  '2026-10-21': { day: '2026-10-21', entries: { 'health:steps': { kind: 'steps', label: '', at, xp: {}, amount: 4000 }, 'health:sleep': { kind: 'sleep', label: '', at, xp: {}, amount: 400 } } },
};
const counted = (track: TempleQuest['track']) => questProgress(quest({ track, target: 100_000, createdAt: '2026-10-19T00:00:00Z' }), health, today).count;
assert.equal(counted('steps'), 13_000, 'steps add up, beating the normal doesn’t count twice');
assert.equal(counted('workouts'), 2, 'each workout once, not the week’s bonus');
assert.equal(counted('workout-time'), 55, 'workout minutes');
assert.equal(counted('sleep-nights'), 2, 'nights, not bedtimes');
assert.equal(questProgress(quest({ track: 'steps', target: 1, createdAt: '2026-10-22T00:00:00Z' }), health, today).count, 0, 'only from when it was made');
assert.equal((cleanItem(quest({ track: 'sleep-nights' })) as TempleQuest).track, 'sleep-nights');

// ---- The Temple area: private parts only by the person's own tick ----
const temple = areaOf('temple');
assert.ok(temple.ready, 'the Temple is open to AI apps');
for (const level of ['read', 'change', 'full']) {
  const preset = presetArea(temple, level);
  assert.equal(preset.rights.journal.read, false, `${level} never gives the journal`);
  assert.equal(preset.rights.body.read, false, `${level} never gives the body`);
}
let access = normalizeAccess({ temple: { level: 'read' } }, null);
assert.equal(access.temple.level, 'read');
access = normalizeAccess({ temple: { rights: { journal: { read: true } } } }, access);
assert.equal(access.temple.rights.journal.read, true, 'ticked');
assert.equal(access.temple.level, 'read', 'a private tick doesn’t make it Custom');
access = normalizeAccess({ temple: { level: 'change' } }, access);
assert.equal(access.temple.rights.journal.read, true, 'a quick setting keeps the private part');
assert.equal(access.temple.rights.quests.create, true);
assert.equal(levelOf(temple, access.temple), 'change');
access = normalizeAccess({ temple: { level: 'off' } }, access);
assert.equal(access.temple.rights.journal.read, false, 'off takes the private parts with it');
assert.equal(normalizeAccess({ temple: { rights: { body: { read: true } } } }, null).temple.rights.body.read, false, 'never alone, with nothing else of the area');

// Within an organization: an agent gets a private part only where the limit has it too.
const limit = normalizeAccess({ temple: { level: 'change', rights: { journal: { read: true } } } }, null);
const wanted = normalizeAccess({ temple: { level: 'change', rights: { journal: { read: true }, body: { read: true } } } }, null);
const agent = clampAccess(wanted, limit);
assert.equal(agent.temple.rights.journal.read, true);
assert.equal(agent.temple.rights.body.read, false, 'not beyond the limit');
// A lead agent's quick levels keep what the person ticked, and can't tick it themselves.
const relevelled = accessFromLevels({ temple: 'read' }, agent, limit);
assert.equal(relevelled.temple.rights.journal.read, true);
assert.equal(relevelled.temple.rights.quests.create, false);
assert.equal(accessFromLevels({ temple: 'full' }, null, normalizeAccess({ temple: { level: 'full' } }, null)).temple.rights.journal.read, false);

// Connections from before the Temple was open stay off there.
const before = normalizeAccess({ crm: { level: 'change' } }, null);
delete (before as Record<string, unknown>).temple;
assert.equal(normalizeAccess({}, withNewParts(before)).temple.level, 'off');

// ---- Which tools a connection gets ----
const names = (a: object) => toolsFor({ access: a }).map((t: { name: string }) => t.name).filter((n: string) => n.startsWith('temple_'));
assert.deepEqual(names(normalizeAccess({ temple: { level: 'read' } }, null)).sort(), ['temple_activity', 'temple_list_goals', 'temple_list_habits', 'temple_list_quests', 'temple_overview', 'temple_remove_quest', 'temple_training', 'temple_list_workouts', 'temple_training_progress', 'temple_activity_history', 'temple_find_exercises', 'temple_remove_routine', 'temple_games'].sort(), 'reading (training and the Academy’s games are ordinary parts)');
assert.ok(!names(normalizeAccess({ temple: { level: 'full' } }, null)).includes('temple_activity_route'), 'where runs went is a private part: no quick setting gives it');
assert.ok(names(normalizeAccess({ temple: { level: 'read', rights: { routes: { read: true } } } }, null)).includes('temple_activity_route'), 'only the person’s own tick does');
const changing = names(normalizeAccess({ temple: { level: 'change' } }, null));
assert.ok(changing.includes('temple_suggest_quest') && changing.includes('temple_claim_quest') && changing.includes('temple_mark_habit'));
assert.ok(changing.includes('temple_suggest_game_rules'), 'Change may suggest what hurts the person in the games (the Gamemaster’s level)');
assert.ok(!changing.includes('temple_read_journal') && !changing.includes('temple_body'), 'no private tools without the tick');
const all = names(normalizeAccess({ temple: { level: 'change', rights: { journal: { read: true }, body: { read: true } } } }, null));
assert.ok(all.includes('temple_read_journal') && all.includes('temple_body'));

console.log('suggestions, agent marks, health quests and private parts');
