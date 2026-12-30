import { addDays, dayKey } from './days';
import { cleanDayXp, cleanRunWith, habitStart, habitXp, logAt, withLog } from './habits';
import { finishEntry, finishKey, questProgress } from './quests';
import type { TempleHabit, TempleQuest, TempleVice } from './record';
import { deleteItem, record, saveItem, templeState } from './store';

/**
 * What the person does in the Temple: quests made, claimed and finished,
 * habits ticked, clean days marked. XP always comes from the rules (habits.ts,
 * quests.ts); nothing here takes an amount from the screen.
 */

export const newTempleId = (kind: string) => `${kind}-${typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)}`;

const now = () => new Date().toISOString();

// ---- Quests ---------------------------------------------------------------------------------

export const saveQuest = (quest: TempleQuest) => saveItem(quest);

export function removeQuest(id: string): void {
  deleteItem(id);
}

/**
 * Counts one for a quest claimed by hand; finishing it (the last one) gives its XP at once. `at` names the claim
 * (a phone sends its own, so a claim sent twice counts once); `by` is the agent that claimed it for the person, when
 * the person told it they'd done it.
 */
export function claimQuest(quest: TempleQuest, at = now(), by?: string): void {
  const s = templeState();
  const today = dayKey();
  if (s.days[today]?.entries[`quest-step:${quest.id}:${at}`]) return;
  const progress = questProgress(quest, s.days, today);
  if (progress.done || quest.track !== 'claim' || quest.suggested) return;
  const step = progress.count + 1;
  const add: Record<string, ReturnType<typeof finishEntry>> = {
    [`quest-step:${quest.id}:${at}`]: {
      kind: 'quest-step',
      label: quest.target > 1 ? `${quest.title} (${step} of ${quest.target})` : quest.title,
      at,
      xp: {},
      ref: quest.id,
      ...(by ? { by } : {}),
    },
  };
  if (step >= quest.target) add[finishKey(quest, today)] = finishEntry(quest, at, by);
  record({ day: today, add });
  if (step >= quest.target && quest.repeat === 'none') saveItem({ ...quest, doneAt: at });
}

/** Takes back today's last claim on a quest (and its finish, if that claim finished it). */
export function undoQuestClaim(quest: TempleQuest): boolean {
  const s = templeState();
  const today = dayKey();
  const day = s.days[today];
  if (!day) return false;
  const steps = Object.entries(day.entries)
    .filter(([, e]) => e.kind === 'quest-step' && e.ref === quest.id)
    .sort((a, b) => a[1].at.localeCompare(b[1].at));
  const last = steps[steps.length - 1];
  if (!last) return false;
  const finish = finishKey(quest, today);
  record({ day: today, remove: [last[0], ...(day.entries[finish] ? [finish] : [])] });
  if (quest.doneAt) saveItem({ ...quest, doneAt: undefined });
  return true;
}

/** The person takes up a quest an agent suggested: it starts now, as one they made themselves would. */
export function acceptQuest(quest: TempleQuest): void {
  if (!quest.suggested) return;
  const { suggested: _suggested, ...rest } = quest;
  saveItem({ ...rest, createdAt: now() });
}

/** The person passes on a quest an agent suggested ("Not now"): it goes. */
export function dismissQuest(quest: TempleQuest): void {
  if (quest.suggested) deleteItem(quest.id);
}

/** Records finishes for quests that LiferOS saw reach their target (one window does this). */
export function finishReadyQuests(today = dayKey()): void {
  const s = templeState();
  const at = now();
  for (const item of s.items) {
    if (item.kind !== 'quest' || item.track === 'claim') continue;
    if (!questProgress(item, s.days, today).ready) continue;
    record({ day: today, add: { [finishKey(item, today)]: finishEntry(item, at) } });
    if (item.repeat === 'none') saveItem({ ...item, doneAt: at });
  }
}

// ---- Habits ---------------------------------------------------------------------------------

export const saveHabit = (habit: TempleHabit) => saveItem(habit);
export const removeHabit = (id: string) => deleteItem(id);

/** Ticks a habit for today or yesterday, or unticks it (`by`: the agent that ticked it for the person). */
export function toggleHabit(habit: TempleHabit, day: string, by?: string): void {
  const today = dayKey();
  if (day !== today && day !== addDays(today, -1)) return;
  const key = `habit:${habit.id}`;
  if (logAt(habit.log, day) === '1') {
    saveItem({ ...habit, log: withLog(habit.log, day, '0', '0') });
    record({ day, remove: [key] });
    return;
  }
  // Not before the habit was made.
  if (day < habitStart(habit)) return;
  const { xp, streak, missed } = habitXp(habit, day);
  saveItem({ ...habit, log: withLog(habit.log, day, '1', '0'), best: Math.max(habit.best, streak) });
  const label = missed > 0 ? `${habit.title}, back on track` : streak > 1 ? `${habit.title}, ${streak} in a row` : habit.title;
  record({ day, add: { [key]: { kind: 'habit-done', label, at: day === today ? now() : `${day}T21:00:00`, ...(day === today ? {} : { timeless: true }), xp, amount: streak, ref: habit.id, ...(by ? { by } : {}) } } });
}

// ---- Things to avoid -----------------------------------------------------------------------------

export const saveVice = (vice: TempleVice) => saveItem(vice);
export const removeVice = (id: string) => deleteItem(id);

/** Marks today or yesterday clean, slipped, or not said (`by`: the agent that marked it for the person). */
export function markVice(vice: TempleVice, day: string, mark: 'c' | 's' | '.', by?: string): void {
  const today = dayKey();
  if (day !== today && day !== addDays(today, -1)) return;
  const key = `vice:${vice.id}`;
  if (mark === 'c') {
    const run = cleanRunWith(vice, day);
    saveItem({ ...vice, log: withLog(vice.log, day, 'c', '.'), best: Math.max(vice.best, run) });
    record({
      day,
      add: { [key]: { kind: 'clean-day', label: run > 1 ? `Clear of ${vice.title}, ${run} days in a row` : `Clear of ${vice.title}`, at: day === today ? now() : `${day}T21:00:00`, ...(day === today ? {} : { timeless: true }), xp: { 'endurance.resistance': cleanDayXp(run) }, amount: run, ref: vice.id, ...(by ? { by } : {}) } },
    });
  } else {
    saveItem({ ...vice, log: withLog(vice.log, day, mark, '.') });
    record({ day, remove: [key] });
  }
}
