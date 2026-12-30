import assert from 'node:assert/strict';
import { allQuestsDone, gamemasterBrief } from 'TEMPLE/gamemaster';
import type { TempleDay, TempleQuest } from 'TEMPLE/record';

const today = '2026-10-22';
const quest = (over: Partial<TempleQuest>): TempleQuest => ({ kind: 'quest', id: 'q', title: 'Q', sub: 'vitality.conditioning', xp: 25, target: 1, repeat: 'week', track: 'claim', createdAt: '2026-10-19T00:00:00Z', ...over });
const finished = (id: string, at: string): TempleDay => ({ day: today, entries: { [`quest:${id}:2026-10-19`]: { kind: 'quest-done', label: '', at, xp: {}, ref: id }, [`quest-step:${id}:x`]: { kind: 'quest-step', label: '', at, xp: {}, ref: id } } });

// ---- "When you've done all your quests" ----
const days = { [today]: finished('a', '2026-10-22T09:00:00Z') };
assert.equal(allQuestsDone([quest({ id: 'a' })], days, today, ''), true, 'every quest done, one finished since the last ask');
assert.equal(allQuestsDone([quest({ id: 'a' })], days, today, '2026-10-22T10:00:00Z'), false, 'nothing finished since the last ask: no asking again');
assert.equal(allQuestsDone([quest({ id: 'a' }), quest({ id: 'b' })], days, today, ''), false, 'one still open');
assert.equal(allQuestsDone([quest({ id: 'a' }), quest({ id: 's', suggested: { by: 'G', at: '' } })], days, today, ''), false, 'a suggestion still waiting');
assert.equal(allQuestsDone([], {}, today, ''), false, 'no quests at all: nothing to follow up');

// ---- What each task says ----
const now = new Date('2026-10-22T08:00:00');
const morning = gamemasterBrief('morning', 'Sam', now);
assert.match(morning.description, /morning preview/);
assert.match(morning.description, /Two at most/);
assert.match(morning.description, /Never claim anything/);
assert.match(gamemasterBrief('evening', 'Sam', now).description, /One at most/);
assert.match(gamemasterBrief('done', 'Sam', now).title, /More quests/);
assert.match(gamemasterBrief('week', 'Sam', now).title, /This week’s quests/);

console.log('when the Gamemaster is asked, and what it’s told');
