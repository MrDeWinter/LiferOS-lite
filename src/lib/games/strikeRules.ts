import { addDays, dateOf, daysBetween, dayKey } from '../temple/days';
import type { JournalDay, TempleGoal, TempleHabit, TempleItem, TempleQuest, TempleVice } from '../temple/record';

/**
 * What costs you: the person's own rules. Each is something in their own life they don't want to miss (a habit, a
 * morning preview by a time, water, steps…): a miss makes the raid's boss rally and trips them in the race. Nothing here
 * runs by itself: misses are worked out from the Temple, the journal, the phone's health and the food log whenever a
 * game is looked at.
 */

/** A time of day as HH:mm. */
const isHhMm = (v: unknown): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

export type Size = 'light' | 'normal' | 'heavy';
export const SIZES: { value: Size; label: string; times: number }[] = [
  { value: 'light', label: 'Light', times: 0.5 },
  { value: 'normal', label: 'Normal', times: 1 },
  { value: 'heavy', label: 'Heavy', times: 1.5 },
];
export const sizeTimes = (size: Size) => SIZES.find((s) => s.value === size)?.times ?? 1;

export type LifeRuleId = 'habit' | 'slip' | 'quest' | 'goal' | 'morning' | 'evening' | 'water' | 'calories' | 'steps' | 'sleep';

export interface LifeRule {
  on: boolean;
  size: Size;
  /** morning, evening: done by this time (HH:mm). */
  by?: string;
  /** steps: at least this many. */
  least?: number;
  /** calories: more than this % over the target. */
  over?: number;
  /** sleep: at least this many hours. */
  hours?: number;
}

export interface StrikeRules {
  life: Record<LifeRuleId, LifeRule>;
}

export const LIFE_RULES: { id: LifeRuleId; label: string; group: 'life' | 'body' }[] = [
  { id: 'habit', label: 'A habit missed', group: 'life' },
  { id: 'slip', label: 'A slip on something you avoid', group: 'life' },
  { id: 'quest', label: 'A quest’s last day passed', group: 'life' },
  { id: 'goal', label: 'A goal’s date passed', group: 'life' },
  { id: 'morning', label: 'No morning preview in time', group: 'life' },
  { id: 'evening', label: 'No evening review in time', group: 'life' },
  { id: 'water', label: 'Too little water', group: 'body' },
  { id: 'calories', label: 'Over your calories', group: 'body' },
  { id: 'steps', label: 'Too few steps', group: 'body' },
  { id: 'sleep', label: 'Too little sleep', group: 'body' },
];

const OFF: Record<LifeRuleId, LifeRule> = {
  habit: { on: false, size: 'normal' },
  slip: { on: false, size: 'normal' },
  quest: { on: false, size: 'heavy' },
  goal: { on: false, size: 'heavy' },
  morning: { on: false, size: 'normal', by: '09:00' },
  evening: { on: false, size: 'normal', by: '22:00' },
  water: { on: false, size: 'light' },
  calories: { on: false, size: 'normal', over: 10 },
  steps: { on: false, size: 'normal', least: 6000 },
  sleep: { on: false, size: 'normal', hours: 7 },
};

export type PresetId = 'calm' | 'life' | 'body';

export const PRESETS: { id: PresetId; label: string; says: string; rules: StrikeRules }[] = [
  { id: 'calm', label: 'Calm', says: 'Nothing you miss costs you. Play at your own pace.', rules: { life: OFF } },
  {
    id: 'life',
    label: 'On point in life',
    says: 'Missed habits, slips, quests and goals, and the morning preview and evening review.',
    rules: {
      life: { ...OFF, habit: { ...OFF.habit, on: true }, slip: { ...OFF.slip, on: true }, quest: { ...OFF.quest, on: true }, goal: { ...OFF.goal, on: true }, morning: { ...OFF.morning, on: true }, evening: { ...OFF.evening, on: true } },
    },
  },
  {
    id: 'body',
    label: 'Body and fuel',
    says: 'Steps, sleep and water. Calories only if you switch them on.',
    rules: { life: { ...OFF, steps: { ...OFF.steps, on: true }, sleep: { ...OFF.sleep, on: true }, water: { ...OFF.water, on: true } } },
  },
];

export const DEFAULT_RULES: StrikeRules = PRESETS[0].rules;

/** Which preset the rules are, if any (null: the person's own). */
export function presetOf(rules: StrikeRules): PresetId | null {
  const same = (a: StrikeRules, b: StrikeRules) =>
    LIFE_RULES.every(({ id }) => a.life[id].on === b.life[id].on && (!a.life[id].on || JSON.stringify(a.life[id]) === JSON.stringify(b.life[id])));
  return PRESETS.find((p) => same(rules, p.rules))?.id ?? null;
}

export const anyLifeRule = (rules: StrikeRules) => LIFE_RULES.some(({ id }) => rules.life[id].on);

/** A rule in a sentence. */
export function ruleText(id: LifeRuleId, rule: LifeRule): string {
  switch (id) {
    case 'habit':
      return 'A day a habit was due ended without it.';
    case 'slip':
      return 'You marked a slip on something you avoid.';
    case 'quest':
      return 'A quest’s last day passed and it wasn’t done.';
    case 'goal':
      return 'A goal’s date passed and it wasn’t reached.';
    case 'morning':
      return `No morning preview by ${rule.by ?? '09:00'}.`;
    case 'evening':
      return `No evening review by ${rule.by ?? '22:00'}.`;
    case 'water':
      return 'A day ended under your water goal (drinks you log count).';
    case 'calories':
      return `A day ended more than ${rule.over ?? 10}% over your calorie target (only days with two meals or more logged; nothing ever counts for eating too little).`;
    case 'steps':
      return `A day ended under ${(rule.least ?? 6000).toLocaleString()} steps (a day the phone sent nothing for doesn’t count).`;
    case 'sleep':
      return `A night under ${rule.hours ?? 7} hours asleep (a night the phone sent nothing for doesn’t count).`;
  }
}

// ---- Cleaning -------------------------------------------------------------------------------------

const SIZE_VALUES: Size[] = ['light', 'normal', 'heavy'];
const num = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : fallback);

export function cleanRules(value: unknown): StrikeRules {
  const raw = value as Partial<StrikeRules> | null;
  if (!raw || typeof raw !== 'object') return DEFAULT_RULES;
  const life = {} as Record<LifeRuleId, LifeRule>;
  for (const { id } of LIFE_RULES) {
    const r = ((raw.life ?? {}) as Partial<Record<LifeRuleId, Partial<LifeRule>>>)[id] ?? {};
    const d = OFF[id];
    life[id] = {
      on: r.on === true,
      size: SIZE_VALUES.includes(r.size as Size) ? (r.size as Size) : d.size,
      ...(d.by !== undefined ? { by: isHhMm(r.by) ? r.by : d.by } : {}),
      ...(d.least !== undefined ? { least: num(r.least, 500, 50000, d.least) } : {}),
      ...(d.over !== undefined ? { over: num(r.over, 0, 100, d.over) } : {}),
      ...(d.hours !== undefined ? { hours: num(r.hours, 3, 12, d.hours) } : {}),
    };
  }
  return { life };
}

// ---- Misses ---------------------------------------------------------------------------------------

/** What the life rules read, worked out from the stores (world.ts) or given by tests. */
export interface LifeWorld {
  items: readonly TempleItem[];
  journal: Record<string, JournalDay>;
  /** Per day: steps and minutes asleep (the night ending that morning) from the phone. */
  health: Record<string, { steps?: number; asleepMin?: number }>;
  /** Per day: water drunk (Health Connect's and drinks logged; undefined when neither) and the day's goal. */
  water: Record<string, { ml?: number; goal: number }>;
  /** Per day: calories eaten, whether enough was logged to judge, and the day's target. */
  food: Record<string, { kcal: number; logged: boolean; target: number }>;
}

export interface Miss {
  key: string;
  rule: LifeRuleId;
  /** When it struck (or will be judged). */
  at: number;
  /** The day it's about. */
  day: string;
  size: Size;
  /** Why, in plain words ("“Stretch” wasn’t kept yesterday"). */
  reason: string;
}

/** How many days back the life rules look (misses older than this are settled). */
export const LIFE_WINDOW_DAYS = 4;

const endOf = (day: string) => dateOf(addDays(day, 1)).getTime();
function timeOn(day: string, hhmm: string): number {
  const d = dateOf(day);
  const [h, m] = hhmm.split(':').map(Number);
  d.setHours(h, m, 0, 0);
  return d.getTime();
}

/** "today", "yesterday", "on Monday" (for day `day` seen at `now`). */
export function whenWord(day: string, now: number): string {
  const ago = daysBetween(day, dayKey(new Date(now)));
  if (ago === 0) return 'today';
  if (ago === 1) return 'yesterday';
  return `on ${dateOf(day).toLocaleDateString(undefined, { weekday: 'long' })}`;
}

function logChar(log: { from: string; days: string }, day: string): string {
  if (!log.from) return '';
  const i = daysBetween(log.from, day);
  return i >= 0 && i < log.days.length ? log.days[i] : '';
}

/** Whether every habit due on a day was kept (null: none was due). Gear reads it (a day with every habit kept). */
export function habitsKeptOn(items: LifeWorld['items'], day: string): boolean | null {
  const weekday = dateOf(day).getDay();
  const due = items.filter((i): i is TempleHabit => i.kind === 'habit' && i.days.includes(weekday) && i.createdAt.slice(0, 10) <= day);
  if (!due.length) return null;
  return due.every((h) => logChar(h.log, day) === '1');
}

/**
 * Every miss the rules see up to `now`, each with the moment it's judged: habits, water, steps and calories at the
 * day's end, sleep at noon on the morning it ended, the morning preview and evening review at their times, quests and
 * goals at the end of their last day, slips at the day's end (or now, for today's). Each rule only looks from when it
 * was switched on (`since`, per rule) and LIFE_WINDOW_DAYS back at most.
 */
export function lifeMisses(rules: StrikeRules, world: LifeWorld, since: Partial<Record<LifeRuleId, number>>, now: number): Miss[] {
  const out: Miss[] = [];
  const today = dayKey(new Date(now));
  const windowStart = addDays(today, -LIFE_WINDOW_DAYS);
  const days = (id: LifeRuleId): string[] => {
    const from = since[id];
    if (from === undefined) return [];
    let first = dayKey(new Date(from));
    if (first < windowStart) first = windowStart;
    const list: string[] = [];
    for (let d = first; d <= today; d = addDays(d, 1)) list.push(d);
    return list;
  };
  const push = (rule: LifeRuleId, key: string, day: string, at: number, reason: string) => {
    const from = since[rule];
    if (from === undefined || at < from || at > now) return;
    out.push({ key, rule, day, at, size: rules.life[rule].size, reason });
  };
  const L = rules.life;

  if (L.habit.on) {
    const habits = world.items.filter((i): i is TempleHabit => i.kind === 'habit');
    for (const day of days('habit')) {
      const weekday = dateOf(day).getDay();
      for (const h of habits) {
        if (!h.days.includes(weekday) || h.createdAt.slice(0, 10) > day) continue;
        if (logChar(h.log, day) === '1') continue;
        push('habit', `habit:${h.id}:${day}`, day, endOf(day), `“${h.title}” wasn’t kept ${whenWord(day, now)}`);
      }
    }
  }
  if (L.slip.on) {
    const vices = world.items.filter((i): i is TempleVice => i.kind === 'vice');
    for (const day of days('slip')) {
      for (const v of vices) {
        if (logChar(v.log, day) !== 's') continue;
        push('slip', `slip:${v.id}:${day}`, day, day === today ? now : endOf(day), `A slip on “${v.title}” ${whenWord(day, now)}`);
      }
    }
  }
  if (L.quest.on) {
    for (const q of world.items.filter((i): i is TempleQuest => i.kind === 'quest')) {
      if (!q.due || q.suggested || q.repeat !== 'none' || q.due < windowStart) continue;
      const end = endOf(q.due);
      if (q.doneAt && Date.parse(q.doneAt) <= end) continue;
      push('quest', `quest:${q.id}`, q.due, end, `The quest “${q.title}” ran out ${whenWord(q.due, now)}`);
    }
  }
  if (L.goal.on) {
    for (const g of world.items.filter((i): i is TempleGoal => i.kind === 'goal')) {
      if (!g.by || g.status === 'dropped' || g.by < windowStart) continue;
      const end = endOf(g.by);
      if (g.status === 'done' && g.doneAt && Date.parse(g.doneAt) <= end) continue;
      push('goal', `goal:${g.id}`, g.by, end, `The goal “${g.title}” wasn’t reached by its date`);
    }
  }
  for (const part of ['morning', 'evening'] as const) {
    if (!L[part].on) continue;
    const by = L[part].by ?? (part === 'morning' ? '09:00' : '22:00');
    for (const day of days(part)) {
      const deadline = timeOn(day, by);
      const done = world.journal[day]?.[part];
      if (done && Date.parse(done.at) <= deadline) continue;
      push(part, `${part}:${day}`, day, deadline, part === 'morning' ? `No morning preview by ${by} ${whenWord(day, now)}` : `No evening review by ${by} ${whenWord(day, now)}`);
    }
  }
  if (L.water.on) {
    for (const day of days('water')) {
      const w = world.water[day];
      if (!w || w.ml === undefined || w.ml >= w.goal) continue;
      push('water', `water:${day}`, day, endOf(day), `${(w.ml / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} L of your ${(w.goal / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} L of water ${whenWord(day, now)}`);
    }
  }
  if (L.calories.on) {
    const over = (L.calories.over ?? 10) / 100;
    for (const day of days('calories')) {
      const f = world.food[day];
      if (!f || !f.logged || f.kcal <= f.target * (1 + over)) continue;
      push('calories', `calories:${day}`, day, endOf(day), `${Math.round(f.kcal).toLocaleString()} kcal against your ${Math.round(f.target).toLocaleString()} ${whenWord(day, now)}`);
    }
  }
  if (L.steps.on) {
    const least = L.steps.least ?? 6000;
    for (const day of days('steps')) {
      const steps = world.health[day]?.steps;
      if (steps === undefined || steps >= least) continue;
      push('steps', `steps:${day}`, day, endOf(day), `${steps.toLocaleString()} of your ${least.toLocaleString()} steps ${whenWord(day, now)}`);
    }
  }
  if (L.sleep.on) {
    const hours = L.sleep.hours ?? 7;
    for (const day of days('sleep')) {
      const asleep = world.health[day]?.asleepMin;
      if (asleep === undefined || asleep >= hours * 60) continue;
      const h = Math.floor(asleep / 60);
      const m = Math.round(asleep % 60);
      const night = day === today ? 'last night' : `the night before ${whenWord(day, now).replace(/^on /, '')}`;
      push('sleep', `sleep:${day}`, day, timeOn(day, '12:00'), `${h} h ${m} min asleep ${night}`);
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Per rule, when it's looked from: now for each rule that's on (a game's start, or the moment a rule changed). */
export function sinceFor(rules: StrikeRules, at: number, before: Partial<Record<LifeRuleId, number>> = {}, previous?: StrikeRules): Partial<Record<LifeRuleId, number>> {
  const out: Partial<Record<LifeRuleId, number>> = {};
  for (const { id } of LIFE_RULES) {
    if (!rules.life[id].on) continue;
    const unchanged = previous && previous.life[id].on && JSON.stringify(previous.life[id]) === JSON.stringify(rules.life[id]);
    out[id] = unchanged && before[id] !== undefined ? before[id] : at;
  }
  return out;
}
