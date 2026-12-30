import { startOfWeek } from '../region';
import { subLabel, type SubKey } from './attributes';
import { dayKey, dateOf, dayOfTime } from './days';
import { AMOUNT_TRACKS, type QuestTrack, type TempleDay, type TempleEntry, type TempleQuest } from './record';

/**
 * Quests: one-off or repeating (each week or month), finished by claiming
 * them or by what LiferOS sees happen (cards finished, deals won, words
 * written…). Finishing gives the quest's XP once per week or month for one
 * that repeats, under a key of its own.
 */

/** What a quest can count, in plain words (the dialog's list and the card's line). */
export const TRACKS: { value: QuestTrack; label: string; unit: [string, string] }[] = [
  { value: 'claim', label: 'I’ll claim it myself', unit: ['time', 'times'] },
  { value: 'card-done', label: 'Board cards I finish', unit: ['card', 'cards'] },
  { value: 'crm-stage', label: 'CRM stages I move things to', unit: ['stage', 'stages'] },
  { value: 'crm-won', label: 'Leads, deals or applications won', unit: ['win', 'wins'] },
  { value: 'lead-converted', label: 'Leads turned into deals', unit: ['lead', 'leads'] },
  { value: 'words', label: 'Words written in pages', unit: ['word', 'words'] },
  { value: 'habit-done', label: 'Habits kept', unit: ['habit', 'habits'] },
  { value: 'clean-day', label: 'Clean days', unit: ['clean day', 'clean days'] },
  { value: 'ritual', label: 'Minutes of rituals', unit: ['minute', 'minutes'] },
  { value: 'journal-words', label: 'Words written in the journal', unit: ['word', 'words'] },
  { value: 'review', label: 'Morning previews and evening reviews', unit: ['review', 'reviews'] },
  { value: 'cards', label: 'Flashcards reviewed', unit: ['card', 'cards'] },
  { value: 'focus-time', label: 'Minutes of focused work on the computer', unit: ['minute', 'minutes'] },
  { value: 'reading-time', label: 'Minutes of reading (computer, phone or e-reader)', unit: ['minute', 'minutes'] },
  { value: 'learning-time', label: 'Minutes in learning apps on your phone (Duolingo and others)', unit: ['minute', 'minutes'] },
  { value: 'deep-focus', label: 'Deep focus sessions kept clear', unit: ['session', 'sessions'] },
  { value: 'steps', label: 'Steps walked (from your phone)', unit: ['step', 'steps'] },
  { value: 'workouts', label: 'Workouts: each one you record, and 10 minutes or more from other apps', unit: ['workout', 'workouts'] },
  { value: 'workout-time', label: 'Minutes of workouts: recorded here or from other apps', unit: ['minute', 'minutes'] },
  { value: 'sleep-nights', label: 'Nights of 6 to 10 hours’ sleep (from your phone)', unit: ['night', 'nights'] },
  { value: 'training-sessions', label: 'Training sessions recorded in LiferOS', unit: ['session', 'sessions'] },
  { value: 'training-sets', label: 'Work sets lifted (recorded in LiferOS)', unit: ['set', 'sets'] },
  { value: 'training-bests', label: 'New personal bests', unit: ['best', 'bests'] },
  { value: 'training-cardio', label: 'Minutes of cardio recorded in LiferOS (10 or more at a time)', unit: ['minute', 'minutes'] },
  { value: 'activities', label: 'Runs, walks, hikes and rides recorded', unit: ['activity', 'activities'] },
  { value: 'run-km', label: 'Kilometres run (recorded with LiferCompanion)', unit: ['km', 'km'] },
  { value: 'foot-km', label: 'Kilometres on foot: runs, walks and hikes', unit: ['km', 'km'] },
  { value: 'ride-km', label: 'Kilometres ridden', unit: ['km', 'km'] },
  { value: 'world-words', label: 'Words written in Worlds (stories and cards)', unit: ['word', 'words'] },
  { value: 'chapters', label: 'Chapters written in Worlds (500 words or more)', unit: ['chapter', 'chapters'] },
];

/**
 * Tracks that count health from the phone: which of its entries (health.ts healthEntries: one per day for steps and
 * sleep; beating the normal doesn't count again). Workouts are counted with LiferOS's own (workoutOfEntry).
 */
const HEALTH_TRACKS: Partial<Record<QuestTrack, (key: string) => boolean>> = {
  steps: (key) => key === 'health:steps',
  'sleep-nights': (key) => key === 'health:sleep',
};

/**
 * Tracks that count recorded workouts: which of training/xp.ts's entries (`training:<workout>` with its sets,
 * `:session`, `:cardio` with its minutes, `:stretch`, and `training:record:…` for a best; a week's bonus counts for none).
 * A session is a workout, counted once whichever of its entries are there.
 */
const TRAINING_KEY = /^training:(?!record:|week:)([^:]+)(?::(session|cardio|stretch))?$/;
const TRAINING_TRACKS: Partial<Record<QuestTrack, (key: string) => boolean>> = {
  'training-sessions': (key) => TRAINING_KEY.test(key),
  'training-sets': (key) => TRAINING_KEY.exec(key)?.[2] === undefined && TRAINING_KEY.test(key),
  'training-bests': (key) => key.startsWith('training:record:'),
  'training-cardio': (key) => TRAINING_KEY.exec(key)?.[2] === 'cardio',
};
/**
 * Tracks that count runs, walks, hikes and rides (training/xp.ts's `training:<workout>:moved`, one an activity, with
 * its metres and `activity:<sport>` as its ref): how many, and kilometres by sport.
 */
const MOVED_KEY = /^training:[^:]+:moved$/;
const sportOf = (entry: TempleEntry) => (entry.ref?.startsWith('activity:') ? entry.ref.slice('activity:'.length) : '');
const ACTIVITY_TRACKS: Partial<Record<QuestTrack, (entry: TempleEntry) => number>> = {
  activities: () => 1,
  'run-km': (e) => (sportOf(e) === 'run' ? (e.amount ?? 0) / 1000 : 0),
  'foot-km': (e) => (['run', 'walk', 'hike'].includes(sportOf(e)) ? (e.amount ?? 0) / 1000 : 0),
  'ride-km': (e) => (sportOf(e) === 'ride' ? (e.amount ?? 0) / 1000 : 0),
};
/** Tracks that count writing in Worlds: words typed in its chapters and cards (the pages' word entries), and chapters that reached 500 words. */
const WRITING_TRACKS: Partial<Record<QuestTrack, (key: string) => boolean>> = {
  'world-words': (key) => key.startsWith('pages:chapter:') || key.startsWith('pages:worldcard:'),
  chapters: (key) => key.startsWith('worlds:chapter:'),
};
/** The workout a training entry belongs to (sessions count each once). */
const workoutOfKey = (key: string) => TRAINING_KEY.exec(key)?.[1];

/**
 * Any workout an entry belongs to: one recorded in LiferOS (its sets, session, cardio, stretching, or a run, walk,
 * hike or ride) or one from Health Connect, so a workout counts once whichever of its entries are there. Bests and a
 * week's bonus belong to none.
 */
const WORKOUT_ENTRY = /^(?:training:(?!record:|week:|distance-week:)([^:]+)(?::(?:session|cardio|stretch|moved))?|health:workout:(.+))$/;
export function workoutOfEntry(key: string): string | null {
  const m = WORKOUT_ENTRY.exec(key);
  if (!m) return null;
  return m[1] ? `training:${m[1]}` : `health:${m[2]}`;
}

/** A workout's minutes from one of its entries (the session's, its cardio's, its stretching's, or Health Connect's). */
const MINUTES_ENTRY = /^(?:training:[^:]+:(?:session|cardio|stretch)|health:workout:.+)$/;

export const trackOf = (track: QuestTrack) => TRACKS.find((t) => t.value === track) ?? TRACKS[0];
export const unitOf = (quest: Pick<TempleQuest, 'track'>, n: number) => trackOf(quest.track).unit[n === 1 ? 0 : 1];

/** Reward sizes offered for a new quest. */
export const QUEST_REWARDS = [
  { xp: 10, label: 'Small' },
  { xp: 25, label: 'Medium' },
  { xp: 50, label: 'Large' },
  { xp: 100, label: 'Big' },
] as const;

/** The day the quest's current period started: when it was made (one-off), this week, or this month. */
export function periodStart(quest: TempleQuest, today: string): string {
  if (quest.repeat === 'week') return dayKey(startOfWeek(dateOf(today)));
  if (quest.repeat === 'month') return `${today.slice(0, 8)}01`;
  return dayOfTime(quest.createdAt);
}

/** The key the quest's finish goes under (one per week or month for one that repeats). */
export const finishKey = (quest: TempleQuest, today: string) => `quest:${quest.id}:${quest.repeat === 'none' ? 'once' : periodStart(quest, today)}`;

/** Does this entry count toward the quest? */
function counts(quest: TempleQuest, key: string, entry: TempleEntry): number {
  if (entry.at < quest.createdAt) return 0;
  if (quest.track === 'claim') return entry.kind === 'quest-step' && entry.ref === quest.id ? 1 : 0;
  // Workouts of every kind (each once, in questProgress), and their minutes.
  if (quest.track === 'workouts') return workoutOfEntry(key) ? 1 : 0;
  if (quest.track === 'workout-time') return MINUTES_ENTRY.test(key) ? (entry.amount ?? 0) : 0;
  const moved = ACTIVITY_TRACKS[quest.track];
  if (moved) return MOVED_KEY.test(key) ? moved(entry) : 0;
  const health = HEALTH_TRACKS[quest.track] ?? TRAINING_TRACKS[quest.track] ?? WRITING_TRACKS[quest.track];
  if (health) return health(key) ? (AMOUNT_TRACKS.includes(quest.track) ? (entry.amount ?? 0) : 1) : 0;
  if (entry.kind !== quest.track) return 0;
  if (AMOUNT_TRACKS.includes(quest.track)) return entry.amount ?? 0;
  // A habit's own quest counts habits kept, never the quests' own finishes.
  return key.startsWith('quest:') ? 0 : 1;
}

export interface QuestProgress {
  count: number;
  target: number;
  /** Finished in this period (or for good, a one-off). */
  done: boolean;
  /** Finished in this period but not yet recorded (the leader window records it). */
  ready: boolean;
  /** One-off with a last day that has passed. */
  late: boolean;
}

/** A quest an agent suggested that the person hasn't accepted yet: nothing counts toward it. */
export const isSuggestion = (quest: TempleQuest) => Boolean(quest.suggested);

export function questProgress(quest: TempleQuest, days: Record<string, TempleDay>, today: string): QuestProgress {
  if (quest.suggested) return { count: 0, target: quest.target, done: false, ready: false, late: false };
  const from = periodStart(quest, today);
  const key = finishKey(quest, today);
  let count = quest.repeat === 'none' ? (quest.carried ?? 0) : 0;
  let recorded = false;
  const sessions = new Set<string>();
  const minutes = new Map<string, number>();
  for (const day of Object.values(days)) {
    if (day.day < from || day.day > today) continue;
    for (const [k, entry] of Object.entries(day.entries)) {
      if (k === key) recorded = true;
      const n = counts(quest, k, entry);
      // A workout is one session, whichever of its entries are there.
      if (quest.track === 'training-sessions') {
        if (n > 0) sessions.add(workoutOfKey(k) ?? k);
      } else if (quest.track === 'workouts') {
        if (n > 0) sessions.add(workoutOfEntry(k) ?? k);
      } else if (quest.track === 'workout-time') {
        // A workout's minutes once (a session with cardio has both).
        const w = workoutOfEntry(k) ?? k;
        if (n > 0) minutes.set(w, Math.max(minutes.get(w) ?? 0, n));
      } else count += n;
    }
  }
  count += sessions.size;
  for (const m of minutes.values()) count += m;
  // Kilometres to one decimal (the rest count whole).
  count = Math.round(count * 10) / 10;
  const done = recorded || (quest.repeat === 'none' && Boolean(quest.doneAt));
  return {
    count,
    target: quest.target,
    done,
    ready: !done && count >= quest.target,
    late: quest.repeat === 'none' && !done && Boolean(quest.due) && quest.due! < today,
  };
}

/** The entry for finishing a quest (`by`: the agent that claimed it for the person). */
export const finishEntry = (quest: TempleQuest, at: string, by?: string): TempleEntry => ({
  kind: 'quest-done',
  label: `Quest: ${quest.title}`,
  at,
  xp: { [quest.sub]: quest.xp } as Partial<Record<SubKey, number>>,
  ref: quest.id,
  ...(by ? { by } : {}),
});

/** "Every week · Vitality · Conditioning" */
export function questLine(quest: TempleQuest): string {
  const when = quest.repeat === 'week' ? 'Every week' : quest.repeat === 'month' ? 'Every month' : 'Once';
  return `${when} · ${subLabel(quest.sub)}`;
}

/** Ideas for a first quest, one or two per attribute. */
export const QUEST_IDEAS: Omit<TempleQuest, 'id' | 'createdAt' | 'kind'>[] = [
  { title: 'Work out three times this week', sub: 'vitality.conditioning', xp: 50, target: 3, repeat: 'week', track: 'claim' },
  { title: 'Get to bed on time five nights', sub: 'vitality.recovery', xp: 25, target: 5, repeat: 'week', track: 'claim' },
  { title: 'Read a chapter of a book', sub: 'knowledge.reading', xp: 10, target: 1, repeat: 'none', track: 'claim' },
  { title: 'Plan next week', sub: 'spirit.planning', xp: 25, target: 1, repeat: 'week', track: 'claim' },
  { title: 'Finish five board cards this week', sub: 'dexterity.milestones', xp: 50, target: 5, repeat: 'week', track: 'card-done' },
  { title: 'Write 2,000 words this week', sub: 'dexterity.output', xp: 50, target: 2000, repeat: 'week', track: 'words' },
  { title: 'Win a deal this month', sub: 'dexterity.output', xp: 100, target: 1, repeat: 'month', track: 'crm-won' },
  { title: 'Meditate for an hour this week', sub: 'spirit.stillness', xp: 50, target: 60, repeat: 'week', track: 'ritual' },
  { title: 'Journal 1,000 words this week', sub: 'spirit.journaling', xp: 50, target: 1000, repeat: 'week', track: 'journal-words' },
  { title: 'Review your day five evenings this week', sub: 'spirit.planning', xp: 50, target: 5, repeat: 'week', track: 'review' },
  { title: 'Review 100 flashcards this week', sub: 'knowledge.remembering', xp: 50, target: 100, repeat: 'week', track: 'cards' },
  { title: 'Walk or run 15 km this week', sub: 'vitality.conditioning', xp: 50, target: 15, repeat: 'week', track: 'foot-km' },
  { title: 'Write a chapter a week', sub: 'dexterity.output', xp: 50, target: 1, repeat: 'week', track: 'chapters' },
];

/** Writers' quests, offered in Worlds' Writing tab and among the Temple's ideas. */
export const WRITING_QUESTS: Omit<TempleQuest, 'id' | 'createdAt' | 'kind'>[] = [
  { title: 'Write a chapter a week', sub: 'dexterity.output', xp: 50, target: 1, repeat: 'week', track: 'chapters' },
  { title: 'Write 3,500 words this week (500 a day)', sub: 'dexterity.output', xp: 50, target: 3500, repeat: 'week', track: 'world-words' },
  { title: 'Write 50,000 words this month', sub: 'dexterity.output', xp: 100, target: 50_000, repeat: 'month', track: 'world-words' },
  { title: 'Finish ten chapters', sub: 'dexterity.milestones', xp: 100, target: 10, repeat: 'none', track: 'chapters' },
  { title: 'Write 1,000 words about your world', sub: 'dexterity.output', xp: 25, target: 1000, repeat: 'none', track: 'world-words' },
];
