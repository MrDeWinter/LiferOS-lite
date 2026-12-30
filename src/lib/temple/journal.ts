import { addDays, dayKey } from './days';
import { cleanJournalDay, JOURNAL_MAX_CHARS, type EveningReview, type JournalDay, type MorningPreview, type TempleEntry } from './record';
import { deviceId } from './sources';
import { record, saveJournalDay, templeState } from './store';

/**
 * The journal: one private page a day for whatever's on the person's mind,
 * with the morning preview (the day's focus and three things) and the evening
 * review (what went well, what didn't, gratitude) on the same day. Only its
 * owner reads it: AI apps (Settings → AI connections) get no way in, and the
 * journal companion reads only what the person lets it (companion.ts). Words
 * typed or said earn Spirit · Journaling, and each day's first preview and
 * review earn Spirit · Planning.
 */

export const JOURNAL_WORDS_PER_XP = 5;
export const MORNING_XP = 20;
export const EVENING_XP = 25;

/** Words in a text, in any language (letters or digits, with apostrophes and hyphens inside). */
export const countWords = (text: string) => (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length;

export const journalOf = (day: string): JournalDay => templeState().journal[day] ?? cleanJournalDay(day, {});

/** Saves a day's text (the page saves as the person pauses). */
export function writeJournal(day: string, text: string): void {
  const now = journalOf(day);
  if (now.text === text) return;
  saveJournalDay({ ...now, text: text.slice(0, JOURNAL_MAX_CHARS), updatedAt: new Date().toISOString() });
}

/** Adds lines to the end of a day's page (a talk with the companion); false when the page is full. */
export function appendJournal(day: string, lines: string): boolean {
  const now = journalOf(day).text;
  const joined = `${now.trimEnd()}${now.trim() ? '\n\n' : ''}${lines.trim()}\n`;
  writeJournal(day, joined);
  return joined.length <= JOURNAL_MAX_CHARS;
}

// ---- Words typed --------------------------------------------------------------------------

/** One change adding more than this is a paste, not writing. */
const MAX_WORDS_PER_CHANGE = 60;
let pending = 0;
let timer: ReturnType<typeof setTimeout> | null = null;

/**
 * The journal page: the person just typed `added` words (counted toward today, whichever day's page). Said words
 * (a talk with the companion, `spoken`) count too, each turn whole: only typing has the paste limit.
 */
export function noteJournalWords(added: number, { spoken = false }: { spoken?: boolean } = {}): void {
  if (!(added > 0) || (!spoken && added > MAX_WORDS_PER_CHANGE)) return;
  pending += added;
  timer ??= setTimeout(flushJournalWords, 10_000);
}

export function flushJournalWords(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  const s = templeState();
  if (s.status !== 'ready' || pending <= 0) return;
  const added = pending;
  pending = 0;
  addJournalWords(added, `journal:${deviceId()}`);
}

/** Words written today on one device (`key`, this browser's or a phone's), added to its entry for today. */
export function addJournalWords(added: number, key: string): void {
  const s = templeState();
  if (s.status !== 'ready' || !(added > 0)) return;
  const today = dayKey();
  const amount = (s.days[today]?.entries[key]?.amount ?? 0) + added;
  const entry: TempleEntry = {
    kind: 'journal-words',
    label: `Wrote ${amount.toLocaleString()} ${amount === 1 ? 'word' : 'words'} in your journal`,
    at: new Date().toISOString(),
    xp: { 'spirit.journaling': Math.floor(amount / JOURNAL_WORDS_PER_XP) },
    amount,
  };
  record({ day: today, replace: { [key]: entry } });
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushJournalWords);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushJournalWords();
  });
}

// ---- Morning preview and evening review ------------------------------------------------------------

/** XP goes to the day a preview or review is for, when that's today or yesterday (a review written the next morning). */
const earns = (day: string) => day === dayKey() || day === addDays(dayKey(), -1);

export function saveMorning(day: string, morning: Omit<MorningPreview, 'at'>): void {
  const now = journalOf(day);
  const at = now.morning?.at || new Date().toISOString();
  saveJournalDay({ ...now, morning: { ...morning, tasks: morning.tasks.slice(0, 3), at }, updatedAt: new Date().toISOString() });
  if (earns(day)) {
    record({ day, add: { 'review:morning': { kind: 'review', label: 'Morning preview', at: new Date().toISOString(), xp: { 'spirit.planning': MORNING_XP }, ref: 'morning' } } });
  }
}

export function saveEvening(day: string, evening: Omit<EveningReview, 'at'>): void {
  const now = journalOf(day);
  const at = now.evening?.at || new Date().toISOString();
  saveJournalDay({ ...now, evening: { ...evening, at }, updatedAt: new Date().toISOString() });
  if (earns(day)) {
    record({ day, add: { 'review:evening': { kind: 'review', label: 'Evening review', at: new Date().toISOString(), xp: { 'spirit.planning': EVENING_XP }, ref: 'evening' } } });
  }
}

/** How a day was, in words (the evening review's 1–5). */
export const MOODS = ['', 'Hard', 'Meh', 'Okay', 'Good', 'Great'] as const;

/** Questions to start from when the page is empty. */
export const JOURNAL_PROMPTS = [
  'What’s on my mind right now?',
  'What’s weighing on me, and what part of it can I change?',
  'What went well today, and why?',
  'What am I avoiding?',
  'What would make tomorrow a good day?',
];
