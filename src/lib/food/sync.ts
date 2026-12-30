import { startOfWeek } from '../region';
import { addDays, dateOf, dayKey } from '../temple/days';
import type { DayChange } from '../temple/backend';
import type { TempleEntry } from '../temple/record';
import { record, saveItem, templeState } from '../temple/store';
import { bodyFacts, bodyItem, healthState } from '../temple/healthStore';
import { weightSeries } from '../temple/body';
import { workoutsState } from '../training/workoutStore';
import { mealsState } from './mealStore';
import { foodItemId, mealPlans, newFood, planFor, targetsFor, weeklyCorrection, type Targets, type TempleFood } from './plan';
import { FOOD_XP_DAYS, foodEntries, isFoodKey, loggedDay } from './xp';
import { stableJson } from '../jsonText';

/**
 * The food log's XP on the Temple's record (xp.ts has the rules), worked out again for the last FOOD_XP_DAYS days from
 * the meals, the targets, the water and the meal plan, replacing entries that changed and taking out ones no longer
 * earned. Safe from any window or device (each entry has its own key); runs in the Temple's leader whenever meals,
 * health or the plan change, and where a meal is saved (the window answering the phone). Once a week it also makes
 * the targets' correction from the weight's real trend.
 */

export function foodSettings(personId: string): TempleFood {
  return templeState().items.find((i): i is TempleFood => i.kind === 'food' && i.id === foodItemId(personId)) ?? newFood(personId);
}

/** Whether the person trained that day (a recorded workout, or one from Health Connect): the water goal is higher. */
function trainedOn(personId: string, day: string): boolean {
  const w = workoutsState();
  if (w.personId === personId && w.workouts.some((x) => x.day === day)) return true;
  const h = healthState();
  return h.personId === personId && Boolean(h.days[day]?.workouts?.length);
}

/** The day's targets for the person. */
export function targetsOn(personId: string, day: string, now = new Date()): Targets {
  return targetsFor(foodSettings(personId), bodyFacts(personId), trainedOn(personId, day), now);
}

const same = (a: TempleEntry | undefined, b: TempleEntry) => Boolean(a) && a!.label === b.label && a!.amount === b.amount && stableJson(a!.xp) === stableJson(b.xp) && Boolean(a!.timeless) === Boolean(b.timeless);

export function syncFoodXp(personId: string, today = dayKey()): void {
  const temple = templeState();
  const meals = mealsState();
  if (temple.status !== 'ready' || temple.personId !== personId || meals.personId !== personId || meals.status !== 'ready') return;
  const plans = mealPlans(temple.items);
  const health = healthState().personId === personId ? healthState().days : {};
  const days = Array.from({ length: FOOD_XP_DAYS }, (_, i) => addDays(today, -i));
  const want = foodEntries(meals.meals, days, (day) => ({ targets: targetsOn(personId, day), ...(health[day]?.waterMl !== undefined ? { waterMl: health[day]!.waterMl } : {}), plan: planFor(plans, day) }));
  const changes: DayChange[] = [];
  for (const day of days) {
    const wanted = want[day] ?? {};
    const have = temple.days[day]?.entries ?? {};
    const replace: Record<string, TempleEntry> = {};
    for (const [key, entry] of Object.entries(wanted)) if (!same(have[key], entry)) replace[key] = entry;
    const remove = Object.keys(have).filter((key) => isFoodKey(key) && !wanted[key]);
    if (Object.keys(replace).length || remove.length) changes.push({ day, ...(Object.keys(replace).length ? { replace } : {}), ...(remove.length ? { remove } : {}) });
  }
  if (changes.length) record(changes);
  correctTargets(personId, today);
}

/** The week's correction to the calorie target, from the weight's trend (plan.ts weeklyCorrection), made once a week. */
function correctTargets(personId: string, today: string): void {
  // Only once the person has set their food up (their own targets need no correction).
  const settings = templeState().items.find((i): i is TempleFood => i.kind === 'food' && i.id === foodItemId(personId));
  if (!settings || settings.own?.kcal) return;
  const week = dayKey(startOfWeek(dateOf(today)));
  if (settings.correction?.week === week) return;
  const h = healthState();
  const weights = weightSeries(h.personId === personId ? h.days : {}, bodyItem(personId), today, 28).map((w) => ({ day: w.day, kg: w.kg }));
  const meals = mealsState().meals;
  let logged = 0;
  for (let i = 1; i <= 28; i++) {
    const day = addDays(today, -i);
    if (loggedDay(meals, day, targetsOn(personId, day))) logged += 1;
  }
  const correction = weeklyCorrection(settings, weights, logged, week, today);
  if (correction) saveItem({ ...settings, correction });
}
