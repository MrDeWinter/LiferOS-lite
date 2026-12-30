import { createEmptyCard, fsrs, generatorParameters, Rating, type Card, type Grade } from 'ts-fsrs';
import { dayKey } from './days';
import { newTempleId } from './actions';
import type { TempleCard, TempleDeck, TempleEntry } from './record';
import { deviceId } from './sources';
import { deleteCards, deleteItem, record, saveCards, saveItem, templeState } from './store';

/**
 * Flashcards with spaced repetition: each card comes back just before it
 * would be forgotten, scheduled by FSRS (ts-fsrs, MIT: the method Anki uses
 * today). New cards are introduced a few a day per deck, so learning never
 * piles up. Reviews earn Knowledge · Remembering: more for cards remembered,
 * and a little extra for clearing the day's reviews.
 */

const scheduler = fsrs(generatorParameters({ enable_fuzz: true }));

export const GRADES: { grade: Grade; label: string; key: string }[] = [
  { grade: Rating.Again, label: 'Again', key: '1' },
  { grade: Rating.Hard, label: 'Hard', key: '2' },
  { grade: Rating.Good, label: 'Good', key: '3' },
  { grade: Rating.Easy, label: 'Easy', key: '4' },
];

/** XP for a review: remembered (Good, Easy) 2, with effort (Hard) 1, forgotten (Again) none. */
export const reviewXp = (grade: Grade) => (grade >= Rating.Good ? 2 : grade === Rating.Hard ? 1 : 0);
/** Extra for clearing every card due today. */
export const CAUGHT_UP_XP = 10;
export const DEFAULT_NEW_PER_DAY = 20;

const toFsrs = (c: TempleCard): Card => ({
  due: new Date(c.due),
  stability: c.stability,
  difficulty: c.difficulty,
  elapsed_days: c.elapsed,
  scheduled_days: c.scheduled,
  reps: c.reps,
  lapses: c.lapses,
  learning_steps: c.steps,
  state: c.state,
  ...(c.last ? { last_review: new Date(c.last) } : {}),
});

function withSchedule(card: TempleCard, next: Card): TempleCard {
  return {
    ...card,
    due: next.due.toISOString(),
    stability: next.stability,
    difficulty: next.difficulty,
    elapsed: next.elapsed_days,
    scheduled: next.scheduled_days,
    reps: next.reps,
    lapses: next.lapses,
    steps: next.learning_steps,
    state: next.state as TempleCard['state'],
    ...(next.last_review ? { last: next.last_review.toISOString() } : {}),
  };
}

export function newCard(deckId: string, front: string, back: string, now = new Date()): TempleCard {
  const empty = createEmptyCard(now);
  return withSchedule({ id: newTempleId('card'), deckId, front: front.trim(), back: back.trim(), createdAt: now.toISOString() } as TempleCard, empty);
}

export interface DeckToday {
  /** Cards to review now: those due, then new ones up to today's allowance. */
  queue: TempleCard[];
  due: number;
  fresh: number;
  total: number;
}

/** What a deck has for today. */
export function deckToday(deck: TempleDeck, cards: TempleCard[], now = new Date(), today = dayKey()): DeckToday {
  const mine = cards.filter((c) => c.deckId === deck.id);
  const due = mine.filter((c) => c.state !== 0 && new Date(c.due) <= now).sort((a, b) => a.due.localeCompare(b.due));
  const introducedToday = mine.filter((c) => c.introduced === today).length;
  const fresh = mine
    .filter((c) => c.state === 0)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .slice(0, Math.max(0, deck.newPerDay - introducedToday));
  return { queue: [...due, ...fresh], due: due.length, fresh: fresh.length, total: mine.length };
}

/** When each answer would bring the card back, in words ("10 min", "4 days"). */
export function nextTimes(card: TempleCard, now = new Date()): Record<number, string> {
  const preview = scheduler.repeat(toFsrs(card), now);
  const out: Record<number, string> = {};
  for (const { grade } of GRADES) out[grade] = inWords(preview[grade].card.due.getTime() - now.getTime());
  return out;
}

export function inWords(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60_000));
  if (min < 60) return `${min} min`;
  const hours = Math.round(min / 60);
  if (hours < 24) return `${hours} h`;
  const days = Math.round(hours / 24);
  if (days < 31) return `${days} ${days === 1 ? 'day' : 'days'}`;
  const months = Math.round(days / 30);
  if (months < 12) return `${months} mo`;
  const years = Math.round((days / 365) * 10) / 10;
  return `${years} ${years === 1 ? 'year' : 'years'}`;
}

/** Answers a card: its next time is set, and the review counts toward today (one entry per device). */
export function reviewCard(card: TempleCard, grade: Grade, now = new Date()): TempleCard {
  const next = scheduler.next(toFsrs(card), now, grade);
  const today = dayKey(now);
  const saved = withSchedule({ ...card, ...(card.state === 0 && !card.introduced ? { introduced: today } : {}) }, next.card);
  saveCards([saved]);

  const s = templeState();
  const key = `cards:${deviceId()}`;
  const before = s.days[today]?.entries[key];
  const amount = (before?.amount ?? 0) + 1;
  const xp = (before?.xp['knowledge.remembering'] ?? 0) + reviewXp(grade);
  const entry: TempleEntry = {
    kind: 'cards',
    label: `Reviewed ${amount.toLocaleString()} ${amount === 1 ? 'flashcard' : 'flashcards'}`,
    at: now.toISOString(),
    xp: xp > 0 ? { 'knowledge.remembering': xp } : {},
    amount,
  };
  record({ day: today, replace: { [key]: entry } });
  return saved;
}

/** Once nothing is left for today after reviewing, the day's extra (once a day). */
export function noteCaughtUp(now = new Date()): void {
  const s = templeState();
  const decks = s.items.filter((i): i is TempleDeck => i.kind === 'deck');
  if (!decks.length || decks.some((d) => deckToday(d, s.cards, now).queue.length > 0)) return;
  record({ day: dayKey(now), add: { 'cards:caught-up': { kind: 'cards', label: 'All flashcards reviewed for today', at: now.toISOString(), xp: { 'knowledge.remembering': CAUGHT_UP_XP } } } });
}

// ---- Decks and cards -----------------------------------------------------------------------------

export function saveDeck(deck: TempleDeck): void {
  saveItem(deck);
}

/** A deck goes with its cards (XP they earned stays). */
export function removeDeck(deck: TempleDeck): void {
  deleteCards(templeState().cards.filter((c) => c.deckId === deck.id).map((c) => c.id));
  deleteItem(deck.id);
}

export const addCards = (cards: TempleCard[]) => saveCards(cards);
export const editCard = (card: TempleCard, front: string, back: string) => saveCards([{ ...card, front: front.trim(), back: back.trim() }]);
export const removeCard = (card: TempleCard) => deleteCards([card.id]);

/**
 * Cards from pasted lines: "front ⇥ back", or with ; | or :: between the sides
 * (the first one found). Lines without a back are left out, and said.
 */
export function parseCards(text: string): { cards: { front: string; back: string }[]; skipped: number } {
  const cards: { front: string; back: string }[] = [];
  let skipped = 0;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const sep = ['\t', '::', '|', ';'].find((s) => line.includes(s));
    if (!sep) {
      skipped += 1;
      continue;
    }
    const at = line.indexOf(sep);
    const front = line.slice(0, at).trim();
    const back = line.slice(at + sep.length).trim();
    if (front && back) cards.push({ front, back });
    else skipped += 1;
  }
  return { cards, skipped };
}
