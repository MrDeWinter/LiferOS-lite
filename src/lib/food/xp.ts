import type { TempleEntry } from '../temple/record';
import { waterXp } from '../temple/health';
import { dayTotals, drinksMl, waterOn, type Meal } from './meal';
import { followedMeals, type Targets, type TempleMealPlan } from './plan';

/**
 * What the food log earns, by fixed rules only and never per photo, so snapping food
 * can't farm XP. All to Vitality · Fuel, as entries under "food:" keys on each day (worked out again for the last
 * FOOD_XP_DAYS days, as training's are), within the day's XP limit:
 * - Within your calories: 10 XP for a logged day whose calories are within 10% of the target.
 * - Protein: 10 XP for a logged day with the protein target reached.
 * - Water: 10 XP for a day with the water goal reached (on top of water's own 2 XP per 250 ml). The day's water is
 *   Health Connect's plus the drinks logged here (`drink`); water's own 2 XP per 250 ml (20 at most) is Health
 *   Connect's entry, and the drinks logged here add what they bring to it within the same 20 (`food:drinks`).
 * - The meal plan: 15 XP for a day whose every planned meal was followed (logged, calories within 15%).
 * A logged day has two meals or more and at least half the calorie target, so logging next to nothing earns nothing.
 */

export const FOOD_XP_DAYS = 7;
export const CALORIES_XP = 10;
export const CALORIES_WITHIN = 0.1;
export const PROTEIN_XP = 10;
export const WATER_XP = 10;
export const PLAN_XP = 15;

export const isFoodKey = (key: string) => key.startsWith('food:');

export interface FoodDay {
  targets: Targets;
  /** Water drunk that day as Health Connect has it (ml), if known; the drinks logged here are added to it. */
  waterMl?: number;
  /** The meal plan that day follows, if any. */
  plan: TempleMealPlan | null;
}

/** Whether a day was logged enough to judge: two meals or more, and at least half the calorie target. */
export function loggedDay(meals: readonly Meal[], day: string, targets: Pick<Targets, 'kcal'>): boolean {
  const these = meals.filter((m) => m.day === day);
  return these.length >= 2 && dayTotals(meals, day).kcal >= targets.kcal / 2;
}

export function foodEntries(meals: readonly Meal[], days: readonly string[], dayOf: (day: string) => FoodDay): Record<string, Record<string, TempleEntry>> {
  const out: Record<string, Record<string, TempleEntry>> = {};
  // The food day is judged as a whole, so its entries have no time of their own (`at` only places them late in the day).
  const put = (day: string, key: string, entry: TempleEntry) => ((out[day] ??= {})[key] = { ...entry, timeless: true });
  for (const day of days) {
    const { targets, waterMl: healthMl, plan } = dayOf(day);
    const waterMl = waterOn(healthMl, meals, day);
    const drinks = drinksMl(meals, day);
    const more = waterXp((healthMl ?? 0) + drinks) - waterXp(healthMl ?? 0);
    if (drinks > 0 && more > 0) put(day, 'food:drinks', { kind: 'food', label: `${(drinks / 1000).toLocaleString('en-GB', { maximumFractionDigits: 1 })} L of drinks logged`, at: `${day}T20:59:00.000Z`, xp: { 'vitality.fuel': more }, amount: drinks, ref: 'food' });
    const at = `${day}T21:00:00.000Z`;
    const t = dayTotals(meals, day);
    if (loggedDay(meals, day, targets)) {
      if (Math.abs(t.kcal - targets.kcal) <= targets.kcal * CALORIES_WITHIN) put(day, 'food:calories', { kind: 'food', label: `Within your calories (${t.kcal.toLocaleString('en-GB')} of ${targets.kcal.toLocaleString('en-GB')})`, at, xp: { 'vitality.fuel': CALORIES_XP }, amount: t.kcal, ref: 'food' });
      if (t.protein >= targets.protein) put(day, 'food:protein', { kind: 'food', label: `Protein reached (${t.protein} g of ${targets.protein})`, at, xp: { 'vitality.fuel': PROTEIN_XP }, amount: t.protein, ref: 'food' });
    }
    if (waterMl !== undefined && waterMl >= targets.waterMl) put(day, 'food:water', { kind: 'food', label: `Enough water (${(waterMl / 1000).toLocaleString('en-GB', { maximumFractionDigits: 1 })} L of ${(targets.waterMl / 1000).toLocaleString('en-GB', { maximumFractionDigits: 1 })})`, at, xp: { 'vitality.fuel': WATER_XP }, amount: waterMl, ref: 'food' });
    if (plan && plan.meals.length && followedMeals(plan, meals, day).size === plan.meals.length) put(day, 'food:plan', { kind: 'food', label: `Followed “${plan.title}”`, at, xp: { 'vitality.fuel': PLAN_XP }, amount: plan.meals.length, ref: 'food' });
  }
  return out;
}
