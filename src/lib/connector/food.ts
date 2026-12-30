import type { PersonId } from '../../types/crm';
import { addDays, dateOf, dayKey } from '../temple/days';
import { newTempleId } from '../temple/actions';
import { cleanItem } from '../temple/record';
import { deleteItem, saveItem, templeState } from '../temple/store';
import { healthState } from '../temple/healthStore';
import { MEAL_SLOTS, SLOT_LABELS, dayTotals, mealTotals, waterOn, type MealSlot } from '../food/meal';
import { fastHours, followedMeals, mealPlanSuggestions, mealPlans, planFor, planTotals, type TempleMealPlan } from '../food/plan';
import { mealsState } from '../food/mealStore';
import { foodSettings, targetsOn } from '../food/sync';
import { logMeal } from '../food/actions';
import { Refused, clean, type ConnectorJob } from './shared';

/**
 * The food log for AI apps (Stage 5; tools in tools/temple.mjs, a private part the person ticks): what they ate against
 * their targets, their meal plans, fasting. An agent suggests meal plans the person accepts (Accept / Not now on the
 * computer and the phone), and logs a meal only from what the person said they ate (`said`); XP comes only from the
 * Temple's fixed rules.
 */

type Args = Record<string, unknown>;
type Answer = { result: unknown; summary: string };

export const MEAL_PLAN_SUGGESTIONS_WAITING = 3;
const FOOD_TOOLS = new Set(['temple_food', 'temple_suggest_meal_plan', 'temple_remove_meal_plan', 'temple_log_meal']);
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function ready(personId: PersonId): Promise<void> {
  for (let waited = 0; !(mealsState().personId === personId && mealsState().status === 'ready') && waited < 4000; waited += 100) await pause(100);
  if (mealsState().personId !== personId || mealsState().status !== 'ready') throw new Refused('LiferOS is still opening the person’s food log. Try again in a moment.');
}

const planOut = (p: TempleMealPlan) => ({
  id: p.id,
  title: p.title,
  days: p.days.length ? p.days : 'every day',
  following: p.active,
  meals: p.meals.map((m) => ({ meal: SLOT_LABELS[m.slot], what: m.title, kcal: m.kcal, protein: m.protein, carbs: m.carbs, fat: m.fat })),
  aDay: planTotals(p),
  ...(p.suggested ? { suggestedBy: p.suggested.by, why: p.suggested.why, ...(p.suggested.replaces ? { changes: p.suggested.replaces } : {}) } : {}),
});

function food(personId: PersonId, args: Args): Answer {
  const count = Math.min(30, Math.max(1, Math.round(Number(args.days) || 7)));
  const meals = mealsState().meals;
  const today = dayKey();
  const plans = mealPlans(templeState().items);
  const health = healthState().personId === personId ? healthState().days : {};
  const days = Array.from({ length: count }, (_, i) => addDays(today, -i)).map((day) => {
    const t = targetsOn(personId, day);
    const these = meals.filter((m) => m.day === day).sort((a, b) => a.at.localeCompare(b.at));
    const plan = planFor(plans, day);
    const water = waterOn(health[day]?.waterMl, meals, day);
    return {
      day,
      eaten: dayTotals(meals, day),
      targets: { kcal: t.kcal, protein: t.protein, carbs: t.carbs, fat: t.fat },
      ...(water !== undefined ? { waterMl: water, waterGoalMl: t.waterMl } : {}),
      meals: these.map((m) => ({ meal: SLOT_LABELS[m.slot], at: m.at, title: m.title, ...mealTotals(m), items: m.items.map((i) => `${i.name}${i.grams ? ` (${i.grams} ${i.drink ? 'ml, counts as water' : 'g'})` : ''}: ${i.kcal} kcal`) })),
      ...(plan ? { plan: plan.title, planFollowed: `${followedMeals(plan, meals, day).size} of ${plan.meals.length} meals` } : {}),
    };
  });
  const t = targetsOn(personId, today);
  const s = foodSettings(personId);
  return {
    result: {
      days,
      targets: { ...t, goal: s.goal, ...(s.goal !== 'keep' ? { kgAWeek: s.paceKg } : {}) },
      mealPlans: plans.map(planOut),
      suggestionsWaiting: mealPlanSuggestions(templeState().items).map(planOut),
      ...(s.fast ? { fasting: { since: s.fast.startedAt, goalHours: s.fast.goalHours, hoursSoFar: Math.round(fastHours(s.fast) * 10) / 10 } } : {}),
      note: 'Private to the person. Calories and macros are estimates (from photos read by AI, barcodes or typed in).',
    },
    summary: `Read ${count} day${count === 1 ? '' : 's'} of the food log`,
  };
}

function suggestPlan(args: Args, agent: string): Answer {
  const why = clean(args.why, 400);
  if (!why) throw new Refused('Say why it fits (why): the person reads it before deciding.');
  const plans = mealPlans(templeState().items);
  const waiting = mealPlanSuggestions(templeState().items);
  const replaces = clean(args.replaces, 120);
  const target = replaces ? plans.find((p) => p.id === replaces) : undefined;
  if (replaces && !target) throw new Refused('There’s no meal plan with that id. temple_food lists them.');
  const older = waiting.find((w) => (target ? w.suggested?.replaces === target.id : !w.suggested?.replaces && w.title.toLowerCase() === clean(args.title, 80).toLowerCase()));
  if (!older && waiting.length >= MEAL_PLAN_SUGGESTIONS_WAITING) throw new Refused(`${MEAL_PLAN_SUGGESTIONS_WAITING} meal plan suggestions already wait for the person. Let them answer those first, or take one back.`);
  const meals = (Array.isArray(args.meals) ? args.meals : []).slice(0, 12).map((m, i) => ({ ...(m as Args), id: `m${i + 1}`, slot: MEAL_SLOTS.includes((m as Args)?.slot as MealSlot) ? (m as Args).slot : 'snack' }));
  const at = new Date().toISOString();
  const item = cleanItem({ kind: 'mealplan', id: newTempleId('mealplan'), title: clean(args.title, 80), days: Array.isArray(args.days) ? args.days : (target?.days ?? []), meals, active: true, suggested: { by: agent, why, at, ...(target ? { replaces: target.id } : {}) }, createdAt: at });
  if (!item || item.kind !== 'mealplan' || !item.meals.length) throw new Refused('A meal plan needs meals, each with what it is and its calories.');
  saveItem(item);
  if (older) deleteItem(older.id);
  return { result: { suggested: true, suggestion: planOut(item), message: 'It waits for the person’s Accept or Not now, in the Food tab and on their phone.' }, summary: target ? `Suggested a change to the meal plan “${target.title}”` : `Suggested the meal plan “${item.title}”` };
}

function removePlan(args: Args): Answer {
  const id = clean(args.id, 120);
  const s = mealPlanSuggestions(templeState().items).find((p) => p.id === id);
  if (!s) throw new Refused('There’s no meal plan suggestion waiting with that id. temple_food lists them (the person’s own plans are theirs to delete).');
  deleteItem(id);
  return { result: { removed: true }, summary: `Took back the meal plan suggestion “${s.title}”` };
}

async function logIt(args: Args, agent: string): Promise<Answer> {
  const said = clean(args.said, 400);
  if (said.length < 3) throw new Refused('Only when the person told you they ate it: put what they said in said.');
  const today = dayKey();
  const day = args.day === 'yesterday' ? addDays(today, -1) : today;
  const time = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(clean(args.time, 5));
  const when = time || day !== today ? dateOf(day) : new Date();
  if (time) when.setHours(Number(time[1]), Number(time[2]), 0, 0);
  else if (day !== today) when.setHours(13, 0, 0, 0);
  if (when.getTime() > Date.now() + 5 * 60_000) throw new Refused('That time hasn’t come yet today.');
  const meal = await logMeal({
    id: `meal-agent-${Math.random().toString(36).slice(2, 12)}`,
    day,
    at: when.toISOString(),
    slot: MEAL_SLOTS.includes(args.slot as MealSlot) ? (args.slot as MealSlot) : 'snack',
    title: clean(args.title, 120),
    items: (Array.isArray(args.items) ? args.items : []) as never,
    source: 'text',
    by: agent,
    device: 'agent',
    updatedAt: new Date().toISOString(),
  }).catch((error: Error) => {
    throw new Refused(error.message);
  });
  return { result: { logged: true, meal: { id: meal.id, day, title: meal.title, ...mealTotals(meal) }, note: 'The person can change or delete it in the Food tab.' }, summary: `Logged “${meal.title}” (${mealTotals(meal).kcal} kcal)` };
}

/** Food's tools, or null when the tool isn't one of them. */
export async function runFoodTool(personId: PersonId, job: ConnectorJob, agent: string): Promise<Answer | null> {
  if (!FOOD_TOOLS.has(job.tool)) return null;
  const args = job.args ?? {};
  await ready(personId);
  switch (job.tool) {
    case 'temple_food':
      return food(personId, args);
    case 'temple_suggest_meal_plan':
      return suggestPlan(args, agent);
    case 'temple_remove_meal_plan':
      return removePlan(args);
    case 'temple_log_meal':
      return logIt(args, agent);
    default:
      return null;
  }
}
