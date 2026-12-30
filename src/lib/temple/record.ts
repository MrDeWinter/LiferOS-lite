import { SUB_KEYS, isSubKey, type AttributeKey, type SubKey, attributeTotals } from './attributes';
import { addDays, daysBetween, isDayKey, monthOf } from './days';
import { cleanOwnExercise, cleanRoutine, cleanTraining, type TempleOwnExercise, type TempleRoutine, type TempleTraining } from '../training/plan';
import { cleanTarget, type GoalTarget } from '../training/progress';
import { cleanFood, cleanMealPlan, type TempleFood, type TempleMealPlan } from '../food/plan';
import { cleanGear, type TempleGear } from '../training/activity';

export type { TempleOwnExercise, TempleRoutine, TempleTraining } from '../training/plan';
export type { TempleFood, TempleMealPlan } from '../food/plan';
export type { TempleGear } from '../training/activity';

/**
 * The Temple's record: what each person did, day by day, and the XP it earned.
 *
 * Every source (finished board cards, CRM stages, Academy puzzles, words
 * written, quests, habits, clean days) becomes an entry under its own key, so
 * it's counted once whichever window, device or agent saw it first. XP comes
 * from fixed rules only. A day's XP per sub-attribute is limited (full XP up to
 * DAY_FULL_XP, half after, never more than DAY_LIMIT_XP), which keeps any one
 * thing from running away with an attribute.
 *
 * Days are kept one by one for DAYS_KEPT days (the charts, quests and ranks
 * read them); after that they're folded into the running totals and removed,
 * so the record stays small on Supabase's free tier.
 */

/** What happened; automatic quests count entries of their kind. */
export type ActivityKind =
  | 'card-done'
  | 'crm-stage'
  | 'crm-won'
  | 'lead-converted'
  | 'puzzle-solved'
  | 'words'
  | 'quest-step'
  | 'quest-done'
  | 'habit-done'
  | 'clean-day'
  | 'ritual'
  | 'journal-words'
  | 'review'
  | 'goal-set'
  | 'goal-step'
  | 'goal-done'
  | 'cards'
  | 'carried'
  | 'focus-time'
  | 'reading-time'
  // Time in learning apps on the phone (learning.ts).
  | 'learning-time'
  | 'deep-focus'
  // Health data from the person's phone (health.ts).
  | 'steps'
  | 'workout'
  | 'sleep'
  | 'water'
  // Workouts recorded with LiferCompanion (lib/training/xp.ts).
  | 'training'
  | 'record'
  | 'training-week'
  // The food log's daily rules (lib/food/xp.ts).
  | 'food'
  // A chapter in Worlds that first reached 500 words (Stage 8's writers' quests).
  | 'chapter';

export const ACTIVITY_KINDS: ActivityKind[] = [
  'card-done',
  'crm-stage',
  'crm-won',
  'lead-converted',
  'puzzle-solved',
  'words',
  'quest-step',
  'quest-done',
  'habit-done',
  'clean-day',
  'ritual',
  'journal-words',
  'review',
  'goal-set',
  'goal-step',
  'goal-done',
  'cards',
  'carried',
  'focus-time',
  'reading-time',
  'learning-time',
  'deep-focus',
  'steps',
  'workout',
  'sleep',
  'water',
  'training',
  'record',
  'training-week',
  'food',
  'chapter',
];

export type XpMap = Partial<Record<SubKey, number>>;

export interface TempleEntry {
  kind: ActivityKind;
  /** What it was, in a few words ("Finished “Launch plan”"). */
  label: string;
  /** When (ISO time). */
  at: string;
  /** XP per sub-attribute, before the day's limits. */
  xp: XpMap;
  /** A count that goes with it (words written, minutes of a ritual, flashcards reviewed). */
  amount?: number;
  /** The quest, habit or thing to avoid it belongs to. */
  ref?: string;
  /** The agent that recorded it for the person, when the person told it they'd done it (connector/temple.ts). */
  by?: string;
  /** `at` only places it in its day (a habit ticked for an earlier day, the food day): no time is shown for it (entryTime.ts). */
  timeless?: boolean;
}

export interface TempleDay {
  day: string;
  entries: Record<string, TempleEntry>;
}

// ---- Quests, habits and things to avoid ------------------------------------------------------

/** What a quest counts by itself, or `claim`: the person claims it. */
export type QuestTrack =
  | 'claim'
  | 'card-done'
  | 'crm-stage'
  | 'crm-won'
  | 'lead-converted'
  | 'puzzle-solved'
  | 'words'
  | 'habit-done'
  | 'clean-day'
  | 'ritual'
  | 'journal-words'
  | 'review'
  | 'cards'
  | 'focus-time'
  | 'reading-time'
  // Time in learning apps on the phone (learning.ts).
  | 'learning-time'
  | 'deep-focus'
  // Health from the person's phone (quests.ts reads which entries).
  | 'steps'
  | 'workouts'
  | 'workout-time'
  | 'sleep-nights'
  // Workouts recorded in LiferOS (training/xp.ts's entries; quests.ts reads which).
  | 'training-sessions'
  | 'training-sets'
  | 'training-bests'
  | 'training-cardio'
  // Runs, walks, hikes and rides recorded with LiferCompanion: how many, and kilometres.
  | 'activities'
  | 'run-km'
  | 'foot-km'
  | 'ride-km'
  // Writing in Worlds: words written in its stories and cards, and chapters written.
  | 'world-words'
  | 'chapters';

export const QUEST_TRACKS: QuestTrack[] = ['claim', 'card-done', 'crm-stage', 'crm-won', 'lead-converted', 'puzzle-solved', 'words', 'habit-done', 'clean-day', 'ritual', 'journal-words', 'review', 'cards', 'focus-time', 'reading-time', 'learning-time', 'deep-focus', 'steps', 'workouts', 'workout-time', 'sleep-nights', 'training-sessions', 'training-sets', 'training-bests', 'training-cardio', 'activities', 'run-km', 'foot-km', 'ride-km', 'world-words', 'chapters'];
/** Tracks that add up an amount (words, minutes, cards, steps) rather than count entries. */
export const AMOUNT_TRACKS: QuestTrack[] = ['words', 'ritual', 'journal-words', 'cards', 'focus-time', 'reading-time', 'learning-time', 'steps', 'workout-time', 'training-sets', 'training-cardio', 'world-words'];

export interface TempleQuest {
  kind: 'quest';
  id: string;
  title: string;
  /** Where its XP goes. */
  sub: SubKey;
  /** XP for finishing it (each time, for one that repeats). */
  xp: number;
  /** How many times (or words) it takes. */
  target: number;
  repeat: 'none' | 'week' | 'month';
  track: QuestTrack;
  /** Optional last day (YYYY-MM-DD). */
  due?: string;
  createdAt: string;
  /** A one-off quest: when it was finished. */
  doneAt?: string;
  /** A one-off quest's count from days already folded into the totals. */
  carried?: number;
  /** The goal it belongs to. */
  goalId?: string;
  /**
   * Suggested by an agent (the Gamemaster, or any AI app the person allows): nothing counts until the person accepts
   * it, in the Temple or on LiferCompanion, and accepting starts it then.
   */
  suggested?: QuestSuggestion;
}

export interface QuestSuggestion {
  /** The agent's name. */
  by: string;
  /** Why it fits, in a sentence. */
  why?: string;
  at: string;
}

/** One character per day from `from`: habits '1' done, '0' not; things to avoid 'c' clean, 's' slipped, '.' not said. */
export interface DayLog {
  from: string;
  days: string;
}

export interface TempleHabit {
  kind: 'habit';
  id: string;
  title: string;
  /** Where its own XP goes (Endurance gets its streak XP besides). */
  sub: SubKey;
  /** XP for a day it's kept, before the streak's extra. */
  xp: number;
  /** The weekdays it's due (0 = Sunday … 6 = Saturday). */
  days: number[];
  createdAt: string;
  log: DayLog;
  /** The longest run so far. */
  best: number;
}

export interface TempleVice {
  kind: 'vice';
  id: string;
  title: string;
  createdAt: string;
  log: DayLog;
  best: number;
}

export interface GoalStep {
  id: string;
  text: string;
  /** When it was ticked (ISO). */
  doneAt?: string;
}

/** Something to work toward, broken into steps; quests can belong to it. */
export interface TempleGoal {
  kind: 'goal';
  id: string;
  title: string;
  /** Why it matters, in the person's words. */
  why: string;
  /** By when (YYYY-MM-DD), optional. */
  by?: string;
  /** Where its steps' and its own XP go. */
  sub: SubKey;
  steps: GoalStep[];
  /** Reached by itself by the first workout that meets it (training/progress.ts). */
  target?: GoalTarget;
  status: 'active' | 'done' | 'dropped';
  createdAt: string;
  doneAt?: string;
}

/** A flashcard deck (its cards are kept one by one: TempleCard). */
export interface TempleDeck {
  kind: 'deck';
  id: string;
  title: string;
  /** New cards a day, so learning never piles up. */
  newPerDay: number;
  createdAt: string;
}

export type RitualStyle = 'meditation' | 'breathwork' | 'stillness';
export type BreathPattern = 'none' | 'box' | 'relax' | 'calm';

/** A ritual the person keeps to start in one go (with their guided session, if any). */
export interface TempleRitual {
  kind: 'ritual';
  id: string;
  title: string;
  style: RitualStyle;
  minutes: number;
  pattern: BreathPattern;
  /** Their guided session (a video or track), opened as the timer starts. */
  link?: string;
  /** A gentle bell every so many minutes (0 or unset: none). */
  interval?: number;
  createdAt: string;
}

/**
 * The person's body as they gave it (the Body tab): height, weight, sex and birth year, for BMI, resting calories and
 * the effort bonus (bodyStats.ts). Private like the rest of the Temple; never in the profile everyone sees. One per
 * person (`id` body-<person>: online, items' ids are shared by everyone). A newer weight from Health Connect wins.
 */
export interface TempleBody {
  kind: 'body';
  id: string;
  title: string;
  heightCm?: number;
  weightKg?: number;
  /** When the weight was given here (ISO), against Health Connect's. */
  weightAt?: string;
  sex?: 'female' | 'male' | 'other';
  birthYear?: number;
  createdAt: string;
}

/** Training's (lib/training/plan.ts): routines, the person's own exercises and their training settings. */
export type TempleItem = TempleQuest | TempleHabit | TempleVice | TempleGoal | TempleDeck | TempleRitual | TempleBody | TempleRoutine | TempleOwnExercise | TempleTraining | TempleFood | TempleMealPlan | TempleGear;

// ---- Totals ---------------------------------------------------------------------------------

export interface TempleTotals {
  /** Days up to and including this one are folded in (and no longer kept one by one); '' = none yet. */
  closedThrough: string;
  /** XP per sub-attribute from the folded days. */
  closed: XpMap;
  /** XP per attribute per month (YYYY-MM), from the folded days: for long-range charts. */
  months: Record<string, Partial<Record<AttributeKey, number>>>;
  /** Earlier progress (from before this record) has been carried in. */
  carried: boolean;
  /**
   * Keys of folded entries whose source has no date to go by (Academy puzzles, earlier progress):
   * a scan must never count them again once their day has left the record.
   */
  once: string[];
  /** Bumped by each fold, so two devices never fold the same days twice. */
  version: number;
}

export const NEW_TOTALS: TempleTotals = { closedThrough: '', closed: {}, months: {}, carried: false, once: [], version: 0 };

/** Entry kinds whose keys go into `once` when their day is folded. */
const COUNTED_ONCE: ActivityKind[] = ['puzzle-solved', 'carried', 'chapter'];
/** At most this many `once` keys are kept (far more than the Academy's puzzles). */
const ONCE_KEPT = 3000;

// ---- Rules ----------------------------------------------------------------------------------

/** Days kept one by one (charts show 12 weeks; ranks read 30 days). */
export const DAYS_KEPT = 100;
/** How far back sources look for work to count (within the days kept, with room to spare). */
export const SOURCE_DAYS = 90;
/** A day's XP per sub-attribute: full up to this… */
export const DAY_FULL_XP = 150;
/** …then half, up to this at most. */
export const DAY_LIMIT_XP = 300;

/** A day's XP for one sub-attribute once the day's limit applies. */
export function limitDay(raw: number): number {
  if (raw <= DAY_FULL_XP) return Math.max(0, Math.round(raw));
  return Math.min(DAY_LIMIT_XP, Math.round(DAY_FULL_XP + (raw - DAY_FULL_XP) / 2));
}

/** A day's XP per sub-attribute: its entries together, limited (earlier progress carried in counts in full). */
export function dayXp(day: TempleDay | undefined): XpMap {
  if (!day) return {};
  const raw: XpMap = {};
  const carried: XpMap = {};
  for (const entry of Object.values(day.entries)) {
    const into = entry.kind === 'carried' ? carried : raw;
    for (const [sub, xp] of Object.entries(entry.xp)) if (isSubKey(sub) && xp) into[sub] = (into[sub] ?? 0) + xp;
  }
  const out: XpMap = {};
  for (const [sub, xp] of Object.entries(raw)) out[sub as SubKey] = limitDay(xp ?? 0);
  for (const [sub, xp] of Object.entries(carried)) out[sub as SubKey] = (out[sub as SubKey] ?? 0) + (xp ?? 0);
  return out;
}

/** A day's XP in all (after the limits). */
export const dayTotal = (day: TempleDay | undefined): number => Object.values(dayXp(day)).reduce<number>((n, v) => n + (v ?? 0), 0);

/** XP per sub-attribute, ever: what's folded into the totals and the days still kept. */
export function lifetimeXp(totals: TempleTotals, days: Record<string, TempleDay>): Record<SubKey, number> {
  const out = Object.fromEntries(SUB_KEYS.map((k) => [k, totals.closed[k] ?? 0])) as Record<SubKey, number>;
  for (const day of Object.values(days)) {
    if (totals.closedThrough && day.day <= totals.closedThrough) continue;
    for (const [sub, xp] of Object.entries(dayXp(day))) out[sub as SubKey] += xp ?? 0;
  }
  return out;
}

/** XP per sub-attribute over the days from `from` to `to` (inclusive). */
export function xpBetween(days: Record<string, TempleDay>, from: string, to: string): Record<SubKey, number> {
  const out = Object.fromEntries(SUB_KEYS.map((k) => [k, 0])) as Record<SubKey, number>;
  for (const day of Object.values(days)) {
    if (day.day < from || day.day > to) continue;
    for (const [sub, xp] of Object.entries(dayXp(day))) out[sub as SubKey] += xp ?? 0;
  }
  return out;
}

/**
 * Folding: the days before `through` (inclusive) leave the record, their XP added to the totals.
 * Answers the new totals and the days to remove, or null when there's nothing to fold.
 */
export function fold(totals: TempleTotals, days: Record<string, TempleDay>, through: string): { totals: TempleTotals; remove: string[] } | null {
  const leaving = Object.values(days).filter((d) => d.day <= through);
  if (!leaving.length) return null;
  const closed = { ...totals.closed };
  const months = { ...totals.months };
  const once = new Set(totals.once);
  for (const day of leaving) {
    if (totals.closedThrough && day.day <= totals.closedThrough) continue; // folded already (a removal that didn't go through)
    for (const [key, entry] of Object.entries(day.entries)) if (COUNTED_ONCE.includes(entry.kind)) once.add(key);
    const xp = dayXp(day);
    const month = { ...(months[monthOf(day.day)] ?? {}) };
    for (const [sub, value] of Object.entries(xp)) closed[sub as SubKey] = (closed[sub as SubKey] ?? 0) + (value ?? 0);
    for (const [attr, value] of Object.entries(attributeTotals(xp))) if (value) month[attr as AttributeKey] = (month[attr as AttributeKey] ?? 0) + value;
    months[monthOf(day.day)] = month;
  }
  return {
    totals: {
      ...totals,
      closedThrough: through > totals.closedThrough ? through : totals.closedThrough,
      closed,
      months,
      once: [...once].slice(-ONCE_KEPT),
      version: totals.version + 1,
    },
    remove: leaving.map((d) => d.day),
  };
}

/** The last day folded once today is here: everything older than DAYS_KEPT. */
export const foldThrough = (today: string) => addDays(today, -DAYS_KEPT);

/** Is a day still one the sources may add to? */
export const withinSources = (day: string, today: string) => daysBetween(day, today) >= 0 && daysBetween(day, today) <= SOURCE_DAYS;

// ---- Reading saved data defensively ------------------------------------------------------------

const num = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

export function cleanXp(value: unknown): XpMap {
  const out: XpMap = {};
  if (!value || typeof value !== 'object') return out;
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) if (isSubKey(k) && num(v) > 0) out[k] = Math.round(num(v));
  return out;
}

export function cleanEntry(value: unknown): TempleEntry | null {
  const raw = value as Partial<TempleEntry> | null;
  if (!raw || typeof raw !== 'object' || !ACTIVITY_KINDS.includes(raw.kind as ActivityKind)) return null;
  return {
    kind: raw.kind as ActivityKind,
    label: typeof raw.label === 'string' ? raw.label.slice(0, 160) : '',
    at: typeof raw.at === 'string' ? raw.at : new Date().toISOString(),
    xp: cleanXp(raw.xp),
    ...(num(raw.amount) > 0 ? { amount: Math.round(num(raw.amount)) } : {}),
    ...(typeof raw.ref === 'string' ? { ref: raw.ref } : {}),
    ...(typeof raw.by === 'string' && raw.by ? { by: raw.by.slice(0, 80) } : {}),
    ...(raw.timeless === true ? { timeless: true } : {}),
  };
}

export function cleanDay(day: string, entries: unknown): TempleDay {
  const out: Record<string, TempleEntry> = {};
  if (entries && typeof entries === 'object') {
    for (const [key, value] of Object.entries(entries as Record<string, unknown>)) {
      const entry = cleanEntry(value);
      if (entry) out[key] = entry;
    }
  }
  return { day, entries: out };
}

export function cleanTotals(value: unknown): TempleTotals {
  const raw = value as Partial<TempleTotals> | null;
  if (!raw || typeof raw !== 'object') return NEW_TOTALS;
  const months: TempleTotals['months'] = {};
  if (raw.months && typeof raw.months === 'object') {
    for (const [month, attrs] of Object.entries(raw.months)) {
      if (!/^\d{4}-\d{2}$/.test(month) || !attrs || typeof attrs !== 'object') continue;
      months[month] = Object.fromEntries(Object.entries(attrs).filter(([, v]) => num(v) > 0).map(([k, v]) => [k, Math.round(num(v))]));
    }
  }
  return {
    closedThrough: isDayKey(raw.closedThrough) ? raw.closedThrough : '',
    closed: cleanXp(raw.closed),
    months,
    carried: Boolean(raw.carried),
    once: Array.isArray(raw.once) ? raw.once.filter((k): k is string => typeof k === 'string').slice(-ONCE_KEPT) : [],
    version: Math.max(0, Math.round(num(raw.version))),
  };
}

const cleanLog = (value: unknown): DayLog => {
  const raw = value as Partial<DayLog> | null;
  return raw && isDayKey(raw.from) && typeof raw.days === 'string' ? { from: raw.from, days: raw.days.replace(/[^01cs.]/g, '.') } : { from: '', days: '' };
};

export function cleanItem(value: unknown): TempleItem | null {
  const raw = value as Partial<TempleItem> & Record<string, unknown>;
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || typeof raw.title !== 'string') return null;
  const createdAt = typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString();
  if (raw.kind === 'quest') {
    const q = raw as Partial<TempleQuest>;
    if (!isSubKey(q.sub)) return null;
    return {
      kind: 'quest',
      id: q.id!,
      title: q.title!,
      sub: q.sub,
      xp: Math.max(1, Math.round(num(q.xp, 25))),
      target: Math.max(1, Math.round(num(q.target, 1))),
      repeat: q.repeat === 'week' || q.repeat === 'month' ? q.repeat : 'none',
      track: QUEST_TRACKS.includes(q.track as QuestTrack) ? (q.track as QuestTrack) : 'claim',
      ...(isDayKey(q.due) ? { due: q.due } : {}),
      createdAt,
      ...(typeof q.doneAt === 'string' ? { doneAt: q.doneAt } : {}),
      ...(num(q.carried) > 0 ? { carried: Math.round(num(q.carried)) } : {}),
      ...(typeof q.goalId === 'string' && q.goalId ? { goalId: q.goalId } : {}),
      ...(q.suggested && typeof q.suggested === 'object' && typeof q.suggested.by === 'string'
        ? {
            suggested: {
              by: q.suggested.by.slice(0, 80),
              ...(typeof q.suggested.why === 'string' && q.suggested.why ? { why: q.suggested.why.slice(0, 400) } : {}),
              at: typeof q.suggested.at === 'string' ? q.suggested.at : createdAt,
            },
          }
        : {}),
    };
  }
  if (raw.kind === 'habit') {
    const h = raw as Partial<TempleHabit>;
    if (!isSubKey(h.sub)) return null;
    const days = Array.isArray(h.days) ? [...new Set(h.days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : [];
    return {
      kind: 'habit',
      id: h.id!,
      title: h.title!,
      sub: h.sub,
      xp: Math.max(1, Math.round(num(h.xp, 10))),
      days: days.length ? days : [0, 1, 2, 3, 4, 5, 6],
      createdAt,
      log: cleanLog(h.log),
      best: Math.max(0, Math.round(num(h.best))),
    };
  }
  if (raw.kind === 'vice') {
    const v = raw as Partial<TempleVice>;
    return { kind: 'vice', id: v.id!, title: v.title!, createdAt, log: cleanLog(v.log), best: Math.max(0, Math.round(num(v.best))) };
  }
  if (raw.kind === 'goal') {
    const g = raw as Partial<TempleGoal>;
    if (!isSubKey(g.sub)) return null;
    const steps = Array.isArray(g.steps)
      ? g.steps
          .filter((st): st is GoalStep => Boolean(st) && typeof st.id === 'string' && typeof st.text === 'string')
          .map((st) => ({ id: st.id, text: st.text.slice(0, 200), ...(typeof st.doneAt === 'string' ? { doneAt: st.doneAt } : {}) }))
          .slice(0, 50)
      : [];
    return {
      kind: 'goal',
      id: g.id!,
      title: g.title!,
      why: typeof g.why === 'string' ? g.why.slice(0, 1000) : '',
      ...(isDayKey(g.by) ? { by: g.by } : {}),
      sub: g.sub,
      steps,
      ...(cleanTarget(g.target) ? { target: cleanTarget(g.target) } : {}),
      status: g.status === 'done' || g.status === 'dropped' ? g.status : 'active',
      createdAt,
      ...(typeof g.doneAt === 'string' ? { doneAt: g.doneAt } : {}),
    };
  }
  if (raw.kind === 'deck') {
    const d = raw as Partial<TempleDeck>;
    return { kind: 'deck', id: d.id!, title: d.title!, newPerDay: Math.min(200, Math.max(0, Math.round(num(d.newPerDay, 20)))), createdAt };
  }
  if (raw.kind === 'body') {
    const b = raw as Partial<TempleBody>;
    const n = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? Math.round(v * 10) / 10 : undefined);
    const height = n(b.heightCm, 80, 260);
    const weight = n(b.weightKg, 20, 400);
    const year = n(b.birthYear, 1900, new Date().getFullYear());
    return {
      kind: 'body',
      id: b.id!,
      title: 'Body',
      ...(height !== undefined ? { heightCm: height } : {}),
      ...(weight !== undefined ? { weightKg: weight } : {}),
      ...(typeof b.weightAt === 'string' ? { weightAt: b.weightAt } : {}),
      ...(b.sex === 'female' || b.sex === 'male' || b.sex === 'other' ? { sex: b.sex } : {}),
      ...(year !== undefined ? { birthYear: Math.round(year) } : {}),
      createdAt,
    };
  }
  if (raw.kind === 'ritual') {
    const r = raw as Partial<TempleRitual>;
    return {
      kind: 'ritual',
      id: r.id!,
      title: r.title!,
      style: r.style === 'breathwork' || r.style === 'stillness' ? r.style : 'meditation',
      minutes: Math.min(180, Math.max(1, Math.round(num(r.minutes, 10)))),
      pattern: r.pattern === 'box' || r.pattern === 'relax' || r.pattern === 'calm' ? r.pattern : 'none',
      ...(typeof r.link === 'string' && /^https?:\/\//i.test(r.link) ? { link: r.link } : {}),
      ...([1, 2, 5, 10].includes(num(r.interval)) ? { interval: num(r.interval) } : {}),
      createdAt,
    };
  }
  if (raw.kind === 'routine') return cleanRoutine(raw, createdAt);
  if (raw.kind === 'exercise') return cleanOwnExercise(raw, createdAt);
  if (raw.kind === 'training') return cleanTraining(raw, createdAt);
  if (raw.kind === 'food') return cleanFood(raw, createdAt);
  if (raw.kind === 'mealplan') return cleanMealPlan(raw, createdAt);
  if (raw.kind === 'gear') return cleanGear(raw, createdAt);
  return null;
}

// ---- The journal and flashcards (kept apart from the days: the person's own words, and each card's schedule) ----

export interface MorningPreview {
  /** The one thing that matters most today. */
  focus: string;
  /** Up to three things to get done. */
  tasks: string[];
  /** How they want to feel. */
  feel: string;
  at: string;
}

export interface EveningReview {
  /** Which of the morning's things got done (same order). */
  done: boolean[];
  wins: string;
  misses: string;
  grateful: string;
  /** How the day was, 1 (hard) to 5 (great); 0 = not said. */
  mood: number;
  at: string;
}

export interface JournalDay {
  day: string;
  text: string;
  morning?: MorningPreview;
  evening?: EveningReview;
  updatedAt: string;
}

/** A journal day's text is kept to this many characters (about 3,000 words). */
export const JOURNAL_MAX_CHARS = 20_000;

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

export function cleanJournalDay(day: string, value: unknown): JournalDay {
  const raw = (value && typeof value === 'object' ? value : {}) as Partial<JournalDay>;
  const m = raw.morning as Partial<MorningPreview> | undefined;
  const e = raw.evening as Partial<EveningReview> | undefined;
  return {
    day,
    text: str(raw.text, JOURNAL_MAX_CHARS),
    ...(m && typeof m === 'object'
      ? { morning: { focus: str(m.focus, 300), tasks: (Array.isArray(m.tasks) ? m.tasks : []).map((t) => str(t, 200)).slice(0, 3), feel: str(m.feel, 200), at: str(m.at, 40) } }
      : {}),
    ...(e && typeof e === 'object'
      ? {
          evening: {
            done: (Array.isArray(e.done) ? e.done : []).map(Boolean).slice(0, 3),
            wins: str(e.wins, 2000),
            misses: str(e.misses, 2000),
            grateful: str(e.grateful, 500),
            mood: Math.min(5, Math.max(0, Math.round(num(e.mood)))),
            at: str(e.at, 40),
          },
        }
      : {}),
    updatedAt: str(raw.updatedAt, 40) || new Date(0).toISOString(),
  };
}

/** A flashcard: its two sides, and what the spaced-repetition scheduler (FSRS) knows about it. */
export interface TempleCard {
  id: string;
  deckId: string;
  front: string;
  back: string;
  createdAt: string;
  /** When it's next due (ISO). */
  due: string;
  stability: number;
  difficulty: number;
  elapsed: number;
  scheduled: number;
  reps: number;
  lapses: number;
  steps: number;
  /** 0 new, 1 learning, 2 review, 3 relearning. */
  state: 0 | 1 | 2 | 3;
  /** Last reviewed (ISO). */
  last?: string;
  /** The day it was first reviewed (new cards a day are limited). */
  introduced?: string;
}

/** A side of a card is kept to this many characters. */
export const CARD_MAX_CHARS = 2000;

export function cleanCard(value: unknown): TempleCard | null {
  const raw = value as Partial<TempleCard> | null;
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || typeof raw.deckId !== 'string') return null;
  const state = num(raw.state);
  return {
    id: raw.id,
    deckId: raw.deckId,
    front: str(raw.front, CARD_MAX_CHARS),
    back: str(raw.back, CARD_MAX_CHARS),
    createdAt: str(raw.createdAt, 40) || new Date().toISOString(),
    due: str(raw.due, 40) || new Date().toISOString(),
    stability: num(raw.stability),
    difficulty: num(raw.difficulty),
    elapsed: num(raw.elapsed),
    scheduled: num(raw.scheduled),
    reps: Math.round(num(raw.reps)),
    lapses: Math.round(num(raw.lapses)),
    steps: Math.round(num(raw.steps)),
    state: (state === 1 || state === 2 || state === 3 ? state : 0) as TempleCard['state'],
    ...(typeof raw.last === 'string' ? { last: raw.last } : {}),
    ...(isDayKey(raw.introduced) ? { introduced: raw.introduced } : {}),
  };
}
