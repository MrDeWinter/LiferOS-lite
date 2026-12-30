import { ATTRIBUTES, SUB_KEYS, isSubKey, subLabel, sumXp, type SubKey } from '../temple/attributes';
import { addDays } from '../temple/days';
import { ACTIVITY_KINDS, type ActivityKind, type TempleDay, type TempleEntry } from '../temple/record';

/**
 * Powers: what fights for the person in a game. Each game reads the person's Temple record, and the Power chosen when it
 * starts says which entries hit and how hard (their XP). Nothing is written back: the games give no XP.
 */

export type Power =
  | { kind: 'everything' }
  /** Some sub-attributes (a whole attribute is its three or four parts). */
  | { kind: 'attribute'; subs: SubKey[] }
  /** Cards finished on one board, or on every board (`boardId` null). */
  | { kind: 'board'; boardId: string | null; boardName?: string }
  | { kind: 'habits' }
  | { kind: 'focus' }
  | { kind: 'body' }
  /** Kinds of entry the person ticked. */
  | { kind: 'mix'; kinds: ActivityKind[] };

export type PowerKind = Power['kind'];

export const HABIT_KINDS: ActivityKind[] = ['habit-done', 'clean-day'];
export const FOCUS_KINDS: ActivityKind[] = ['focus-time', 'reading-time', 'deep-focus'];
export const BODY_KINDS: ActivityKind[] = ['steps', 'workout', 'sleep', 'water', 'training', 'record', 'training-week', 'food'];

/** Kinds a mix can be made of (everything but earlier progress carried in), with their everyday names. */
export const MIX_KINDS: { kind: ActivityKind; label: string }[] = [
  { kind: 'card-done', label: 'Board cards finished' },
  { kind: 'crm-stage', label: 'CRM stages reached' },
  { kind: 'crm-won', label: 'CRM wins' },
  { kind: 'lead-converted', label: 'Leads converted' },
  { kind: 'cards', label: 'Flashcards reviewed' },
  { kind: 'words', label: 'Words written in pages' },
  { kind: 'chapter', label: 'Chapters in Worlds' },
  { kind: 'quest-done', label: 'Quests finished' },
  { kind: 'quest-step', label: 'Quest steps' },
  { kind: 'goal-set', label: 'Goals set' },
  { kind: 'goal-step', label: 'Goal steps' },
  { kind: 'goal-done', label: 'Goals reached' },
  { kind: 'habit-done', label: 'Habits kept' },
  { kind: 'clean-day', label: 'Clean days' },
  { kind: 'ritual', label: 'Rituals' },
  { kind: 'journal-words', label: 'Journal words' },
  { kind: 'review', label: 'Morning previews and evening reviews' },
  { kind: 'focus-time', label: 'Focus time' },
  { kind: 'reading-time', label: 'Reading time' },
  { kind: 'learning-time', label: 'Learning apps on your phone' },
  { kind: 'deep-focus', label: 'Deep focus kept clear' },
  { kind: 'steps', label: 'Steps' },
  { kind: 'workout', label: 'Workouts from your phone' },
  { kind: 'training', label: 'Workouts you record' },
  { kind: 'record', label: 'Training bests' },
  { kind: 'training-week', label: 'Planned training weeks' },
  { kind: 'sleep', label: 'Sleep' },
  { kind: 'water', label: 'Water' },
  { kind: 'food', label: 'Food log days' },
];

export const DEFAULT_POWER: Power = { kind: 'everything' };

/** How hard an entry hits under the Power (its XP there), 0 when it doesn't count. */
export function hitOf(key: string, entry: TempleEntry, power: Power): number {
  if (entry.kind === 'carried') return 0;
  switch (power.kind) {
    case 'everything':
      return sumXp(entry.xp);
    case 'attribute':
      return power.subs.reduce((n, sub) => n + (entry.xp[sub] ?? 0), 0);
    case 'board':
      if (entry.kind !== 'card-done') return 0;
      return power.boardId === null || key.startsWith(`board:${power.boardId}:`) ? sumXp(entry.xp) : 0;
    case 'habits':
      return HABIT_KINDS.includes(entry.kind) ? sumXp(entry.xp) : 0;
    case 'focus':
      return FOCUS_KINDS.includes(entry.kind) ? sumXp(entry.xp) : 0;
    case 'body':
      return BODY_KINDS.includes(entry.kind) ? sumXp(entry.xp) : 0;
    case 'mix':
      return power.kinds.includes(entry.kind) ? sumXp(entry.xp) : 0;
  }
}

/** A Deep focus kept clear lands as a critical hit when Focus fights. */
export const isCritical = (entry: TempleEntry, power: Power) => power.kind === 'focus' && entry.kind === 'deep-focus';
export const CRITICAL = 1.5;

/** The Power's name in plain words. */
export function powerName(power: Power): string {
  switch (power.kind) {
    case 'everything':
      return 'Everything you do';
    case 'attribute': {
      const whole = ATTRIBUTES.find((a) => a.subs.length === power.subs.length && a.subs.every((s) => power.subs.includes(s.key)));
      if (whole) return whole.label;
      if (power.subs.length === 1) return subLabel(power.subs[0]);
      return power.subs.map((s) => subLabel(s).split(' · ')[1]).join(', ');
    }
    case 'board':
      return power.boardId === null ? 'Cards on your boards' : `Cards on ${power.boardName || 'a board'}`;
    case 'habits':
      return 'Your habits';
    case 'focus':
      return 'Focus time';
    case 'body':
      return 'Your body';
    case 'mix':
      return power.kinds.length === 1 ? (MIX_KINDS.find((k) => k.kind === power.kinds[0])?.label ?? 'Your own mix') : 'Your own mix';
  }
}

/** What hits, in a sentence. */
export function powerSays(power: Power): string {
  switch (power.kind) {
    case 'everything':
      return 'Any XP you earn in the Temple hits.';
    case 'attribute':
      return `XP in ${powerName(power)} hits.`;
    case 'board':
      return power.boardId === null ? 'Each card you finish on a board hits for its XP.' : `Each card you finish on ${power.boardName || 'this board'} hits for its XP.`;
    case 'habits':
      return 'Habits kept and clean days hit, so streaks hit harder.';
    case 'focus':
      return 'Focus and reading time hit; a Deep focus kept clear is a critical hit.';
    case 'body':
      return 'Steps, workouts, training, sleep, water and the food log hit.';
    case 'mix':
      return `${power.kinds.map((k) => MIX_KINDS.find((m) => m.kind === k)?.label ?? k).join(', ')} hit.`;
  }
}

export function cleanPower(value: unknown): Power {
  const raw = value as Partial<Power> & Record<string, unknown>;
  if (!raw || typeof raw !== 'object') return DEFAULT_POWER;
  switch (raw.kind) {
    case 'attribute': {
      const subs = Array.isArray(raw.subs) ? [...new Set(raw.subs.filter(isSubKey))] : [];
      return subs.length ? { kind: 'attribute', subs } : DEFAULT_POWER;
    }
    case 'board':
      return {
        kind: 'board',
        boardId: typeof raw.boardId === 'string' && raw.boardId ? raw.boardId : null,
        ...(typeof raw.boardName === 'string' && raw.boardName ? { boardName: raw.boardName.slice(0, 80) } : {}),
      };
    case 'habits':
    case 'focus':
    case 'body':
    case 'everything':
      return { kind: raw.kind };
    case 'mix': {
      const kinds = Array.isArray(raw.kinds) ? [...new Set(raw.kinds.filter((k): k is ActivityKind => ACTIVITY_KINDS.includes(k as ActivityKind) && k !== 'carried'))] : [];
      return kinds.length ? { kind: 'mix', kinds } : DEFAULT_POWER;
    }
    default:
      return DEFAULT_POWER;
  }
}

// ---- Sized to you -------------------------------------------------------------------------------

/** Days a Power's pace is read over. */
export const PACE_DAYS = 14;

/** A usual day's XP when there's no history in the Power yet: the Temple's typical numbers. */
export function startingPace(power: Power): number {
  switch (power.kind) {
    case 'everything':
      return 120;
    case 'attribute':
      return Math.max(15, power.subs.length * 12);
    case 'board':
      return 30;
    case 'habits':
      return 20;
    case 'focus':
      return 45;
    case 'body':
      return 50;
    case 'mix':
      return Math.max(15, power.kinds.length * 10);
  }
}

/**
 * The person's usual day in the Power: its XP over the PACE_DAYS days before `today`, per day. With little history,
 * it leans on the starting pace (a day without any XP in the Power counts, so a quiet fortnight makes an easy boss,
 * but a new person isn't given trivial ones).
 */
export function paceOf(days: Record<string, TempleDay>, power: Power, today: string): number {
  let total = 0;
  let active = 0;
  for (let i = 1; i <= PACE_DAYS; i++) {
    const day = days[addDays(today, -i)];
    if (!day) continue;
    let dayXp = 0;
    for (const [key, entry] of Object.entries(day.entries)) dayXp += hitOf(key, entry, power);
    total += dayXp;
    if (dayXp > 0) active += 1;
  }
  const start = startingPace(power);
  if (!active) return start;
  const measured = total / PACE_DAYS;
  // Fewer than a week of active days: mix the measured pace with the starting one.
  const weight = Math.min(1, active / 7);
  return Math.max(5, Math.round(measured * weight + start * (1 - weight)));
}

/** "about half a usual day", "about 2 usual days" (enemy HP against the pace). */
export function dayShare(hp: number, pace: number): string {
  const r = pace > 0 ? hp / pace : 1;
  if (r < 0.2) return 'a small part of a usual day';
  if (r < 0.4) return 'about a third of a usual day';
  if (r < 0.65) return 'about half a usual day';
  if (r < 0.85) return 'most of a usual day';
  if (r < 1.25) return 'about a usual day';
  if (r < 1.75) return 'about a day and a half';
  return `about ${Math.round(r)} usual days`;
}

/** The sub-attributes every Power touches, for showing their colours. */
export function powerSubs(power: Power): SubKey[] {
  return power.kind === 'attribute' ? power.subs : SUB_KEYS;
}
