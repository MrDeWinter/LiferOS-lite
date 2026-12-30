import assert from 'node:assert/strict';
import { Rating } from 'ts-fsrs';
import { deckToday, inWords, newCard, parseCards, reviewXp } from 'TEMPLE/cards';
import { countWords } from 'TEMPLE/journal';
import { goalProgress } from 'TEMPLE/goals';
import { elapsedMs, remainingMs, type RunningRitual } from 'TEMPLE/ritual';
import { questProgress } from 'TEMPLE/quests';
import { cleanCard, cleanItem, cleanJournalDay, type TempleDay, type TempleDeck, type TempleGoal, type TempleQuest } from 'TEMPLE/record';

const today = '2026-10-12';
const now = new Date('2026-10-12T12:00:00');

// ---- Flashcards: what's due today, new ones a few a day ----
const deck: TempleDeck = { kind: 'deck', id: 'd', title: 'Spanish', newPerDay: 3, createdAt: '2026-10-01T00:00:00Z' };
const fresh = Array.from({ length: 5 }, (_, i) => ({ ...newCard('d', `w${i}`, `m${i}`, new Date(now.getTime() - 1000 * (5 - i))) }));
let t = deckToday(deck, fresh, now, today);
assert.equal(t.fresh, 3, 'three new a day');
assert.deepEqual(t.queue.map((c) => c.front), ['w0', 'w1', 'w2'], 'oldest first');
const learned = { ...fresh[0], state: 2 as const, due: '2026-10-11T09:00:00.000Z', introduced: '2026-10-11' };
const introducedToday = { ...fresh[1], state: 1 as const, due: '2026-10-13T09:00:00.000Z', introduced: today };
const later = { ...fresh[2], state: 2 as const, due: '2026-10-20T09:00:00.000Z', introduced: '2026-10-01' };
t = deckToday(deck, [learned, introducedToday, later, fresh[3], fresh[4]], now, today);
assert.equal(t.due, 1, 'one due');
assert.equal(t.fresh, 2, 'one new already introduced today leaves two');
assert.equal(t.queue[0].front, 'w0', 'due cards come first');
assert.equal(t.total, 5);
assert.equal(deckToday({ ...deck, newPerDay: 0 }, fresh, now, today).fresh, 0, '0 pauses new cards');
assert.equal(deckToday(deck, fresh.map((c) => ({ ...c, deckId: 'other' })), now, today).total, 0, 'only its own cards');

assert.equal(reviewXp(Rating.Again), 0);
assert.equal(reviewXp(Rating.Hard), 1);
assert.equal(reviewXp(Rating.Good), 2);
assert.equal(reviewXp(Rating.Easy), 2);
assert.equal(inWords(60_000), '1 min');
assert.equal(inWords(10 * 60_000), '10 min');
assert.equal(inWords(3 * 3_600_000), '3 h');
assert.equal(inWords(86_400_000), '1 day');
assert.equal(inWords(4 * 86_400_000), '4 days');
assert.equal(inWords(90 * 86_400_000), '3 mo');

const pasted = parseCards('hola ; hello\ngracias\tthank you\nperro | dog\n  \nno back here\ngato ::  cat\n ; empty front');
assert.deepEqual(pasted.cards, [
  { front: 'hola', back: 'hello' },
  { front: 'gracias', back: 'thank you' },
  { front: 'perro', back: 'dog' },
  { front: 'gato', back: 'cat' },
]);
assert.equal(pasted.skipped, 2);
assert.equal(cleanCard({ id: 'x', deckId: 'd', front: 'a', back: 'b', state: 7 })?.state, 0);
assert.equal(cleanCard({ id: 'x' }), null);

// ---- The journal ----
assert.equal(countWords('Hello, world!'), 2);
assert.equal(countWords("It's a well-known fact — 3 times."), 6);
assert.equal(countWords('Hej, hur mår du? Ça va très bien. 東京'), 9);
assert.equal(countWords('   '), 0);
const jd = cleanJournalDay(today, { text: 'x'.repeat(30_000), morning: { focus: 'Ship', tasks: ['a', 'b', 'c', 'd'], feel: 'calm' }, evening: { done: [1, 0], mood: 9 } });
assert.equal(jd.text.length, 20_000);
assert.deepEqual(jd.morning?.tasks, ['a', 'b', 'c']);
assert.deepEqual(jd.evening?.done, [true, false]);
assert.equal(jd.evening?.mood, 5);

// ---- Goals ----
const goal: TempleGoal = {
  kind: 'goal', id: 'g', title: 'Half marathon', why: 'Energy', by: '2026-10-22', sub: 'vitality.conditioning', status: 'active', createdAt: '2026-10-01T00:00:00Z',
  steps: [{ id: 's1', text: '5 km', doneAt: '2026-10-05T09:00:00Z' }, { id: 's2', text: '10 km' }],
};
const quest = (over: Partial<TempleQuest>): TempleQuest => ({ kind: 'quest', id: 'q', title: 'Q', sub: 'vitality.conditioning', xp: 25, target: 1, repeat: 'none', track: 'claim', createdAt: '2026-10-01T00:00:00Z', goalId: 'g', ...over });
const days: Record<string, TempleDay> = { [today]: { day: today, entries: { 'quest:q1:once': { kind: 'quest-done', label: '', at: '2026-10-12T09:00:00Z', xp: {}, ref: 'q1' } } } };
const p = goalProgress(goal, [quest({ id: 'q1' }), quest({ id: 'q2' }), quest({ id: 'q3', repeat: 'week' }), quest({ id: 'q4', goalId: 'other' })], days, today);
assert.equal(p.stepsDone, 1);
assert.equal(p.quests.length, 3, 'its own quests only');
assert.equal(p.share, 2 / 4, 'one of two steps and one of two one-off quests');
assert.equal(p.daysLeft, 10);
assert.equal(goalProgress({ ...goal, by: '2026-10-10' }, [], {}, today).daysLeft, -2);
assert.equal((cleanItem({ kind: 'goal', id: 'g', title: 'G', sub: 'vitality.fuel', steps: [{ id: 'a', text: 'A' }, { bad: 1 }], status: 'weird' }) as TempleGoal).status, 'active');
assert.equal((cleanItem({ kind: 'goal', id: 'g', title: 'G', sub: 'vitality.fuel', steps: [{ id: 'a', text: 'A' }, { bad: 1 }] }) as TempleGoal).steps.length, 1);

// ---- The ritual's clock: pauses don't count ----
const r: RunningRitual = { id: 'r', title: '', style: 'breathwork', minutes: 10, pattern: 'box', sound: false, startedAt: 0, pausedMs: 0 };
assert.equal(elapsedMs(r, 60_000), 60_000);
assert.equal(remainingMs(r, 60_000), 540_000);
assert.equal(elapsedMs({ ...r, pausedAt: 120_000 }, 300_000), 120_000, 'paused: time stands still');
assert.equal(elapsedMs({ ...r, pausedMs: 60_000 }, 300_000), 240_000);
assert.equal(remainingMs(r, 900_000), 0);
assert.equal((cleanItem({ kind: 'ritual', id: 'x', title: 'X', link: 'javascript:alert(1)' }) as { link?: string }).link, undefined, 'only web links');

// ---- Quests count the new kinds ----
const qd: Record<string, TempleDay> = {
  [today]: {
    day: today,
    entries: {
      r1: { kind: 'ritual', label: '', at: '2026-10-12T08:00:00Z', xp: {}, amount: 20 },
      j1: { kind: 'journal-words', label: '', at: '2026-10-12T08:00:00Z', xp: {}, amount: 340 },
      m: { kind: 'review', label: '', at: '2026-10-12T08:00:00Z', xp: {}, ref: 'morning' },
      e: { kind: 'review', label: '', at: '2026-10-12T20:00:00Z', xp: {}, ref: 'evening' },
      c1: { kind: 'cards', label: '', at: '2026-10-12T08:00:00Z', xp: {}, amount: 30 },
    },
  },
};
const tracked = (track: TempleQuest['track'], target = 1) => questProgress(quest({ track, target, repeat: 'week' }), qd, today).count;
assert.equal(tracked('ritual'), 20, 'minutes');
assert.equal(tracked('journal-words'), 340, 'words');
assert.equal(tracked('review'), 2, 'previews and reviews');
assert.equal(tracked('cards'), 30, 'cards');

console.log('Stage 2: all checks passed');
