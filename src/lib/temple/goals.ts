import { dayKey, dayOfTime } from './days';
import { questProgress, type QuestProgress } from './quests';
import type { TempleDay, TempleGoal, TempleQuest } from './record';
import { record, saveItem } from './store';

/**
 * Goals: what the person works toward over weeks or months, with why it
 * matters, by when, and the steps to get there. Quests can belong to a goal.
 * Setting a goal with a why and a date earns Spirit · Planning once; each step
 * and the goal itself earn XP in the part of an attribute it grows.
 */

export const GOAL_SET_XP = 25;
export const GOAL_STEP_XP = 10;
export const GOAL_DONE_XP = 100;

const now = () => new Date().toISOString();

/** Saves a goal; one with a why and a date earns its planning XP (once). */
export function saveGoal(goal: TempleGoal): void {
  saveItem(goal);
  if (goal.why.trim() && goal.by) {
    record({ day: dayKey(), add: { [`goal-set:${goal.id}`]: { kind: 'goal-set', label: `Set a goal: ${goal.title}`, at: now(), xp: { 'spirit.planning': GOAL_SET_XP }, ref: goal.id } } });
  }
}

/** Ticks or unticks a step (`by`: the agent that ticked it for the person). */
export function toggleStep(goal: TempleGoal, stepId: string, by?: string): void {
  const step = goal.steps.find((s) => s.id === stepId);
  if (!step || goal.status !== 'active') return;
  const key = `goal-step:${goal.id}:${stepId}`;
  if (step.doneAt) {
    saveItem({ ...goal, steps: goal.steps.map((s) => (s.id === stepId ? { id: s.id, text: s.text } : s)) });
    record({ day: dayOfTime(step.doneAt), remove: [key] });
    return;
  }
  const at = now();
  saveItem({ ...goal, steps: goal.steps.map((s) => (s.id === stepId ? { ...s, doneAt: at } : s)) });
  record({ day: dayKey(), add: { [key]: { kind: 'goal-step', label: `${goal.title}: ${step.text}`, at, xp: { [goal.sub]: GOAL_STEP_XP }, ref: goal.id, ...(by ? { by } : {}) } } });
}

/** The goal is reached: its XP, once (`at`: when, for one a workout reached by itself; its day is that time's). */
export function achieveGoal(goal: TempleGoal, at = now()): void {
  saveItem({ ...goal, status: 'done', doneAt: at });
  record({ day: dayOfTime(at), add: { [`goal-done:${goal.id}`]: { kind: 'goal-done', label: `Reached a goal: ${goal.title}`, at, xp: { [goal.sub]: GOAL_DONE_XP }, ref: goal.id } } });
}

/** Put aside (kept, without XP), or back to working on it. */
export const dropGoal = (goal: TempleGoal) => saveItem({ ...goal, status: 'dropped' });
export const reopenGoal = (goal: TempleGoal) => saveItem({ ...goal, status: 'active', doneAt: undefined });

export interface GoalProgress {
  stepsDone: number;
  steps: number;
  quests: { quest: TempleQuest; progress: QuestProgress }[];
  /** Steps and one-off quests together, 0–1. */
  share: number;
  /** Days until its date (negative once past); null without one. */
  daysLeft: number | null;
}

export function goalProgress(goal: TempleGoal, quests: TempleQuest[], days: Record<string, TempleDay>, today = dayKey()): GoalProgress {
  const linked = quests.filter((q) => q.goalId === goal.id && !q.suggested).map((quest) => ({ quest, progress: questProgress(quest, days, today) }));
  const stepsDone = goal.steps.filter((s) => s.doneAt).length;
  // Repeating quests keep going, so only one-off quests count toward the goal's share.
  const once = linked.filter((l) => l.quest.repeat === 'none');
  const parts = goal.steps.length + once.length;
  const done = stepsDone + once.filter((l) => l.progress.done).length;
  const daysLeft = goal.by ? Math.round((Date.UTC(+goal.by.slice(0, 4), +goal.by.slice(5, 7) - 1, +goal.by.slice(8, 10)) - Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10))) / 86_400_000) : null;
  return { stepsDone, steps: goal.steps.length, quests: linked, share: parts ? done / parts : goal.status === 'done' ? 1 : 0, daysLeft };
}
