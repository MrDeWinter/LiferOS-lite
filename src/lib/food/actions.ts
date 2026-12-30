import { useMemo } from 'react';
import { newTempleId } from '../temple/actions';
import { dayKey } from '../temple/days';
import { deleteItem, saveItem, templeState, useTemple } from '../temple/store';
import { cleanMeal, type Meal } from './meal';
import { deleteMeal, saveMeal } from './mealStore';
import { acceptedPlan, foodItemId, mealPlanSuggestions, mealPlans, newFood, type TempleFood, type TempleMealPlan } from './plan';
import { syncFoodXp } from './sync';

/**
 * The food log's changes, through the Temple's store (settings and meal plans follow the person to every device) and the
 * meal store (one row a meal), and what the screens read. The computer's buttons and the phone's answers
 * (companion/food.ts) take the same steps.
 */

export function useFoodSettings(): TempleFood {
  const personId = useTemple((s) => s.personId) ?? '';
  const stored = useTemple((s) => s.items.find((i): i is TempleFood => i.kind === 'food' && i.id === foodItemId(s.personId ?? '')));
  return useMemo(() => stored ?? newFood(personId), [stored, personId]);
}

export function useMealPlans(): TempleMealPlan[] {
  const items = useTemple((s) => s.items);
  return useMemo(() => mealPlans(items), [items]);
}

export function useMealPlanSuggestions(): TempleMealPlan[] {
  const items = useTemple((s) => s.items);
  return useMemo(() => mealPlanSuggestions(items), [items]);
}

const settingsNow = (): TempleFood | null => {
  const personId = templeState().personId;
  if (!personId) return null;
  return templeState().items.find((i): i is TempleFood => i.kind === 'food' && i.id === foodItemId(personId)) ?? newFood(personId);
};

export function saveFood(patch: Partial<Omit<TempleFood, 'kind' | 'id'>>): void {
  const current = settingsNow();
  if (current) saveItem({ ...current, ...patch });
}

export const newMealId = (where = 'pc') => `meal-${where}-${Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('')}`;

/** Saves a meal (new or changed) and works the day's XP out again. */
export async function logMeal(meal: Meal): Promise<Meal> {
  const clean = cleanMeal({ ...meal, updatedAt: new Date().toISOString() });
  if (!clean) throw new Error('That meal needs a day, a time and at least one thing with its calories.');
  await saveMeal(clean);
  const personId = templeState().personId;
  if (personId) syncFoodXp(personId);
  return clean;
}

export async function removeMeal(id: string): Promise<void> {
  await deleteMeal(id);
  const personId = templeState().personId;
  if (personId) syncFoodXp(personId);
}

export const newMealPlanId = () => newTempleId('mealplan');
/** The person's own change: an agent's earlier change can't be undone on its own after this. */
export const saveMealPlan = (plan: TempleMealPlan) => {
  const { changedBy: _c, ...mine } = plan;
  saveItem(mine);
};
export const removeMealPlan = (id: string) => deleteItem(id);

export function acceptMealPlan(id: string): boolean {
  const items = templeState().items;
  const suggestion = mealPlanSuggestions(items).find((p) => p.id === id);
  if (!suggestion) return false;
  const { save, remove } = acceptedPlan(suggestion, mealPlans(items));
  saveItem(save);
  if (remove) deleteItem(remove);
  return true;
}

export function dismissMealPlan(id: string): boolean {
  if (!mealPlanSuggestions(templeState().items).some((p) => p.id === id)) return false;
  deleteItem(id);
  return true;
}

export function undoMealPlanChange(id: string): boolean {
  const plan = mealPlans(templeState().items).find((p) => p.id === id);
  const before = plan?.changedBy?.before;
  if (!plan || !before) return false;
  const { changedBy: _c, ...rest } = plan;
  const back = { ...rest, title: before.title, days: before.days, meals: before.meals } as TempleMealPlan;
  if (before.notes) back.notes = before.notes;
  else delete back.notes;
  saveItem(back);
  return true;
}

// ---- Fasting ------------------------------------------------------------------------------------------------------

/** Starts a fast now (or at `at`), with a goal in hours. Starting again while one runs changes its goal only. */
export function startFast(goalHours: number, at = new Date().toISOString()): void {
  const s = settingsNow();
  if (!s) return;
  saveItem({ ...s, fast: s.fast ? { ...s.fast, goalHours } : { startedAt: at, goalHours } });
}

/** Ends the fast running (kept with the last 20), or takes it back when it was started by mistake (`discard`). */
export function endFast({ at = new Date().toISOString(), discard = false } = {}): void {
  const s = settingsNow();
  if (!s?.fast) return;
  const { fast: running, ...rest } = s;
  saveItem({ ...rest, ...(discard ? {} : { fasts: [{ ...running, endedAt: at }, ...(s.fasts ?? [])].slice(0, 20) }) } as TempleFood);
}

export const today = () => dayKey();
