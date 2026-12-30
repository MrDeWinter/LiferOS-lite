import assert from 'node:assert/strict';
import { cleanItem, fold, NEW_TOTALS, type TempleDay, type TempleQuest } from 'TEMPLE/record';
import { questProgress, TRACKS, WRITING_QUESTS } from 'TEMPLE/quests';

// Writers' quests (Worlds, Stage 8): words written in Worlds' chapters and cards, and chapters that reached 500 words.
const today = '2026-11-24';
const entry = (kind: string, at: string, amount?: number) => ({ kind, label: '', at, xp: {}, ...(amount !== undefined ? { amount } : {}) }) as TempleDay['entries'][string];
const days: Record<string, TempleDay> = {
  '2026-11-23': {
    day: '2026-11-23',
    entries: {
      'pages:chapter:ch-1:dev-a': entry('words', '2026-11-23T10:00:00Z', 1200),
      'pages:worldcard:card-1:dev-a': entry('words', '2026-11-23T11:00:00Z', 300),
      // Words written in an ordinary page don't count toward writing in Worlds.
      'pages:doc-1:dev-a': entry('words', '2026-11-23T12:00:00Z', 5000),
      'worlds:chapter:ch-1': entry('chapter', '2026-11-23T10:00:00Z'),
    },
  },
  '2026-11-24': {
    day: '2026-11-24',
    entries: {
      'pages:chapter:ch-2:dev-b': entry('words', '2026-11-24T09:00:00Z', 700),
      'worlds:chapter:ch-2': entry('chapter', '2026-11-24T09:30:00Z'),
    },
  },
};
const q = (over: Partial<TempleQuest>): TempleQuest => ({ kind: 'quest', id: 'q', title: 'Q', sub: 'dexterity.output', xp: 50, target: 1, repeat: 'none', track: 'chapters', createdAt: '2026-11-20T08:00:00Z', ...over });
assert.equal(questProgress(q({ track: 'world-words', target: 3000 }), days, today).count, 2200, 'words in Worlds’ chapters and cards, not other pages');
assert.equal(questProgress(q({ track: 'chapters', target: 2 }), days, today).count, 2, 'each chapter that reached 500 words');
assert.equal(questProgress(q({ track: 'chapters', target: 2 }), days, today).ready, true);
assert.equal(questProgress(q({ track: 'chapters', createdAt: '2026-11-24T00:00:00Z' }), days, today).count, 1, 'only since the quest was made');
assert.ok(TRACKS.some((t) => t.value === 'world-words') && TRACKS.some((t) => t.value === 'chapters'), 'both tracks are offered');
for (const idea of WRITING_QUESTS) assert.ok(cleanItem({ ...idea, kind: 'quest', id: 'x', createdAt: '2026-11-24T08:00:00Z' }), `“${idea.title}” is a quest the Temple keeps`);
// A chapter written stays counted once its day folds into the totals (it can't be earned again).
const old: Record<string, TempleDay> = { '2026-01-01': { day: '2026-01-01', entries: { 'worlds:chapter:ch-9': { ...entry('chapter', '2026-01-01T10:00:00Z'), xp: { 'dexterity.output': 15 } } } } };
const folded = fold(NEW_TOTALS, old, '2026-11-24');
assert.ok(JSON.stringify(folded).includes('worlds:chapter:ch-9'), 'a chapter’s key is kept after its day folds');
console.log('writers’ quests');
