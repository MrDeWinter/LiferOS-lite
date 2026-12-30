/**
 * The Temple's five attributes, each with three or four sub-attributes (Vitality has Strength as its fourth). Every XP
 * lands on a sub-attribute; an attribute's XP is its parts together. Each has its own level, and the bars show the way to the next one.
 */

import type { AttributeKey } from '../../types';

export type { AttributeKey };

export type SubKey =
  | 'vitality.conditioning'
  | 'vitality.strength'
  | 'vitality.recovery'
  | 'vitality.fuel'
  | 'knowledge.academy'
  | 'knowledge.reading'
  | 'knowledge.remembering'
  | 'spirit.stillness'
  | 'spirit.planning'
  | 'spirit.journaling'
  | 'dexterity.focus'
  | 'dexterity.milestones'
  | 'dexterity.output'
  | 'endurance.streaks'
  | 'endurance.comebacks'
  | 'endurance.resistance';

export interface SubAttribute {
  key: SubKey;
  label: string;
  /** What it stands for, in everyday words. */
  about: string;
  /** What LiferOS counts here by itself today; null when only quests and habits do. */
  counts: string | null;
  /** For one that isn't measured by itself yet: when that comes. */
  later?: string;
}

export interface Attribute {
  key: AttributeKey;
  label: string;
  about: string;
  /** Three, or four (Vitality). */
  subs: [SubAttribute, SubAttribute, SubAttribute, ...SubAttribute[]];
}

const COMPUTER_LATER = 'Focus sessions count here: start one from the clock in the top bar.';

/** In the order the Temple draws them (round the radar, clockwise from the top). */
export const ATTRIBUTES: Attribute[] = [
  {
    key: 'vitality',
    label: 'Vitality',
    about: 'Workouts and physical health',
    subs: [
      {
        key: 'vitality.conditioning',
        label: 'Conditioning',
        about: 'Steps, runs and workouts',
        counts: 'From your phone (Health Connect): 1 XP for every 250 steps past 2,000, 10 more for beating your own 30-day average and 1 for every 5% above it (20 at most), 2 XP a minute for workouts of 10 minutes or more (cardio in a workout you record with LiferCompanion too), and 15 for a week with more workout time than the last. With your height, weight, sex and birth year (the Body tab), steps and workouts get an effort bonus: the same steps take more out of some bodies than others, and vigorous minutes in a workout count double.',
      },
      {
        key: 'vitality.strength',
        label: 'Strength',
        about: 'Lifting and bodyweight training',
        counts: 'Workouts you record with LiferCompanion (the Training tab): 3 XP for each set you do (warm-ups don’t count), 15 for a session of 4 sets or more, 10 for a personal best once an exercise has 3 sessions behind it (3 a session at most), and 30 for a week with every planned session done. A workout your watch or band also recorded counts once, here.',
      },
      { key: 'vitality.recovery', label: 'Recovery', about: 'Sleep and rest', counts: 'From your phone (Health Connect): 40 XP for 7 to 9 hours asleep (20 within an hour of that), and 10 for going to bed within 45 minutes of your usual time. Stretching in a workout you record: 1 XP a minute.' },
      { key: 'vitality.fuel', label: 'Fuel', about: 'Water, food and fasting', counts: 'From your phone (Health Connect): 2 XP for every 250 ml of water, 20 a day at most, and 10 for reaching your water goal. From the food log: 10 for a day within your calories, 10 for your protein, 15 for a day your meal plan was followed. Quests and habits count here too.' },
    ],
  },
  {
    key: 'knowledge',
    label: 'Knowledge',
    about: 'Learning and study',
    subs: [
      { key: 'knowledge.academy', label: 'Academy', about: 'Lessons and learning apps', counts: 'Time in learning apps on your phone (Duolingo, Babbel, Anki…, noticed by LiferCompanion): 1 XP for every 2 minutes, from 5 minutes a day. The Academy’s Learning view shows it week by week.' },
      { key: 'knowledge.reading', label: 'Reading', about: 'Docs, books and papers', counts: 'Reading during focus sessions on your computer (the clock in the top bar), and Reading on your phone or another device (LiferCompanion): blocks of 5 minutes or more, 1 XP for every 2 minutes.' },
      { key: 'knowledge.remembering', label: 'Remembering', about: 'Reviewing what you’ve learned', counts: 'Flashcards you review in the Academy: 2 XP for Good or Easy, 1 for Hard, and 10 for clearing the day’s reviews.' },
    ],
  },
  {
    key: 'spirit',
    label: 'Spirit',
    about: 'Mindfulness, planning and reflection',
    subs: [
      { key: 'spirit.stillness', label: 'Stillness', about: 'Meditation and breathwork', counts: 'Rituals in the Ritual Timer: 2 XP a minute from 3 minutes.' },
      { key: 'spirit.planning', label: 'Planning', about: 'Previews, reviews and goals', counts: 'Each day’s first morning preview and evening review, and goals you set with a why and a date.' },
      { key: 'spirit.journaling', label: 'Journaling', about: 'Writing things out', counts: 'Words you write or say in your journal: 1 XP for every 5.' },
    ],
  },
  {
    key: 'dexterity',
    label: 'Dexterity',
    about: 'Creating and getting things done',
    subs: [
      { key: 'dexterity.focus', label: 'Focus', about: 'Active time on your work', counts: 'Focus sessions (the clock in the top bar): blocks of 10 minutes or more in your work apps and sites, 1 XP for every 2 minutes, and a Deep focus session kept clear adds 1 XP for every 5 minutes it was set for. On a day nothing gets finished (a card, a CRM stage, words in pages), work time stops at 60 XP.', later: COMPUTER_LATER },
      { key: 'dexterity.milestones', label: 'Milestones', about: 'Cards finished and deals moved', counts: 'Board cards you finish, and each CRM stage you move a lead, deal or application to.' },
      { key: 'dexterity.output', label: 'Output', about: 'Finished work', counts: 'Words you write in pages, and the leads, deals and applications you win.' },
    ],
  },
  {
    key: 'endurance',
    label: 'Endurance',
    about: 'Consistency and discipline',
    subs: [
      { key: 'endurance.streaks', label: 'Streaks', about: 'Habits kept day after day', counts: 'Every habit you keep, more for each day in a row.' },
      { key: 'endurance.comebacks', label: 'Comebacks', about: 'Getting back on track after a miss', counts: 'Doing a habit again soon after you missed it.' },
      { key: 'endurance.resistance', label: 'Clean days', about: 'Staying away from what you chose to avoid', counts: 'Each day you mark as clean, more for each in a row.' },
    ],
  },
];

export const ATTRIBUTE_KEYS = ATTRIBUTES.map((a) => a.key);
export const SUB_KEYS: SubKey[] = ATTRIBUTES.flatMap((a) => a.subs.map((s) => s.key));

export const isSubKey = (value: unknown): value is SubKey => typeof value === 'string' && (SUB_KEYS as string[]).includes(value);

export const attributeOf = (key: AttributeKey): Attribute => ATTRIBUTES.find((a) => a.key === key) ?? ATTRIBUTES[0];
export const attributeOfSub = (sub: SubKey): AttributeKey => sub.split('.')[0] as AttributeKey;
export const subOf = (sub: SubKey): SubAttribute => attributeOf(attributeOfSub(sub)).subs.find((s) => s.key === sub) ?? attributeOf(attributeOfSub(sub)).subs[0];
/** "Vitality · Conditioning" */
export const subLabel = (sub: SubKey): string => `${attributeOf(attributeOfSub(sub)).label} · ${subOf(sub).label}`;

/** An attribute's colour (index.css: checked as a set for colour-blind readers, separate light and dark steps). */
export const attributeColor = (key: AttributeKey) => `var(--attr-${key})`;

// ---- Levels -------------------------------------------------------------------------------

export interface LevelProgress {
  level: number;
  /** XP into this level. */
  into: number;
  /** XP this level needs in all. */
  need: number;
  /** How far along, 0–1. */
  share: number;
}

/** XP an attribute or sub-attribute needs to go from `level` to the next: 100 × level^1.5. */
export const attributeLevelNeed = (level: number) => Math.round(100 * level ** 1.5);
/** XP your character needs to go from `level` to the next: five times an attribute's. */
export const characterLevelNeed = (level: number) => Math.round(500 * level ** 1.5);

/** Where `xp` in all puts you on a curve (levels start at 1). */
export function levelOf(xp: number, need: (level: number) => number = attributeLevelNeed): LevelProgress {
  let level = 1;
  let rest = Math.max(0, Math.floor(xp));
  while (rest >= need(level)) {
    rest -= need(level);
    level += 1;
  }
  return { level, into: rest, need: need(level), share: rest / need(level) };
}

export const characterLevelOf = (xp: number) => levelOf(xp, characterLevelNeed);

/** XP per attribute from XP per sub-attribute. */
export function attributeTotals(subs: Partial<Record<SubKey, number>>): Record<AttributeKey, number> {
  const out = Object.fromEntries(ATTRIBUTE_KEYS.map((k) => [k, 0])) as Record<AttributeKey, number>;
  for (const [sub, xp] of Object.entries(subs)) if (isSubKey(sub) && xp) out[attributeOfSub(sub)] += xp;
  return out;
}

export const sumXp = (xp: Partial<Record<string, number>>): number => Object.values(xp).reduce<number>((n, v) => n + (v ?? 0), 0);
