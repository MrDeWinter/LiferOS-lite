import { addDays, dayKey } from '../temple/days';
import { cleanItem } from '../temple/record';
import { templeState } from '../temple/store';
import { healthState } from '../temple/healthStore';
import { MEAL_SLOTS, SLOT_LABELS, cleanMeal, dayTotals, mealTotals, recentMeals, waterOn, type Meal, type MealSlot } from '../food/meal';
import { ACTIVITY, fastHours, followedMeals, mealPlanSuggestions, mealPlans, planFor, planTotals, type TempleMealPlan } from '../food/plan';
import { mealsState } from '../food/mealStore';
import { foodSettings, targetsOn } from '../food/sync';
import { acceptMealPlan, dismissMealPlan, endFast, logMeal, removeMeal, removeMealPlan, saveFood, saveMealPlan, startFast, undoMealPlanChange } from '../food/actions';
import { NoReader, readFood, readerOf, type Reading } from '../food/reader';
import { OFF_CREDIT } from '../food/barcode';
import type { CompanionJob } from './answers';
import { isWebEdition } from '../edition';

/**
 * The food log on the phone: LiferCompanion takes the photo (or scans the barcode
 * itself, from Open Food Facts) and asks this window. A photo is read through The Business (`food-read` starts it and
 * answers at once; `food-reading` is asked until it's read, since a reading takes longer than one question may wait);
 * the phone shows what was read for the person to check, then saves it (`meal-save`, under the phone's own id, so twice
 * is once). Settings, meal plans (with agents' suggestions) and fasting are changed through the same steps as the
 * computer's buttons. With the computer off there's no Business: a photo waits on the phone (code `closed`).
 */

export const FOOD_OPS = new Set(['food', 'food-read', 'food-reading', 'meal-save', 'meal-delete', 'food-set', 'plan-save', 'plan-delete', 'plan-accept', 'plan-dismiss', 'plan-undo', 'fast-start', 'fast-end']);

const planOut = (p: TempleMealPlan) => ({
  id: p.id,
  title: p.title,
  days: p.days,
  active: p.active,
  meals: p.meals.map((m) => ({ id: m.id, slot: m.slot, title: m.title, kcal: m.kcal, protein: m.protein, carbs: m.carbs, fat: m.fat })),
  kcal: planTotals(p).kcal,
  ...(p.notes ? { notes: p.notes } : {}),
  ...(p.suggested ? { suggested: { by: p.suggested.by, why: p.suggested.why, ...(p.suggested.replaces ? { replaces: p.suggested.replaces } : {}) } } : {}),
  ...(p.changedBy ? { changedBy: { by: p.changedBy.by, at: p.changedBy.at, ...(p.changedBy.why ? { why: p.changedBy.why } : {}), undo: Boolean(p.changedBy.before) } } : {}),
});

const mealOut = (m: Meal) => ({ ...m, totals: mealTotals(m) });

/** What the phone's food view shows: the day against its targets, the last two weeks' meals, plans, settings, fasting. */
export function foodView(personId: string, day = dayKey()) {
  const meals = mealsState().personId === personId ? mealsState().meals : [];
  const t = targetsOn(personId, day);
  const s = foodSettings(personId);
  const items = templeState().items;
  const plans = mealPlans(items);
  const plan = planFor(plans, day);
  const health = healthState().personId === personId ? healthState().days : {};
  const from = addDays(day, -13);
  const followed = plan ? followedMeals(plan, meals, day) : new Map<string, Meal>();
  return {
    day,
    targets: { kcal: t.kcal, protein: t.protein, carbs: t.carbs, fat: t.fat, waterMl: t.waterMl, reasons: t.reasons, ...(t.missing ? { missing: t.missing } : {}) },
    totals: dayTotals(meals, day),
    ...(waterOn(health[day]?.waterMl, meals, day) !== undefined ? { waterMl: waterOn(health[day]?.waterMl, meals, day) } : {}),
    meals: meals.filter((m) => m.day >= from && m.day <= day).map(mealOut),
    again: recentMeals(meals, 10).map(mealOut),
    plan: plan ? { ...planOut(plan), followed: Object.fromEntries([...followed].map(([id, m]) => [id, m.id])) } : null,
    plans: plans.map(planOut),
    suggestions: mealPlanSuggestions(items).map(planOut),
    settings: { goal: s.goal, paceKg: s.paceKg, activity: s.activity, ...(s.proteinPerKg ? { proteinPerKg: s.proteinPerKg } : {}), own: s.own ?? {} },
    ...(s.fast ? { fast: { ...s.fast, hours: Math.round(fastHours(s.fast) * 10) / 10 } } : {}),
    fasts: (s.fasts ?? []).slice(0, 5),
    reader: readerOf(personId).agent ? { name: readerOf(personId).agent!.name } : null,
    labels: { slots: Object.fromEntries(MEAL_SLOTS.map((x) => [x, SLOT_LABELS[x]])), activity: Object.fromEntries(Object.entries(ACTIVITY).map(([k, v]) => [k, `${v.label}: ${v.says}`])) },
    credit: OFF_CREDIT,
  };
}

/** Today's food in a line, for Today on the phone. */
export function foodToday(personId: string) {
  const meals = mealsState().personId === personId ? mealsState().meals : [];
  const day = dayKey();
  const t = targetsOn(personId, day);
  const totals = dayTotals(meals, day);
  const s = foodSettings(personId);
  const water = waterOn(healthState().personId === personId ? healthState().days[day]?.waterMl : undefined, meals, day);
  return { kcal: totals.kcal, kcalTarget: t.kcal, protein: totals.protein, proteinTarget: t.protein, ...(water !== undefined ? { waterMl: water } : {}), waterTarget: t.waterMl, meals: meals.filter((m) => m.day === day).length, ...(s.fast ? { fast: { startedAt: s.fast.startedAt, goalHours: s.fast.goalHours } } : {}) };
}

// ---- Readings in this window, by the phone's own id for each (asked again until read) ----------------------------

type Read = { state: 'reading'; stage?: 'starting' | 'reading' } | { state: 'read'; reading: Reading } | { state: 'failed'; error: string };
const reads = new Map<string, { at: number; read: Read }>();
const READ_ID = /^[A-Za-z0-9_-]{6,80}$/;
const DATA_URL = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

function forget() {
  for (const [id, r] of reads) if (Date.now() - r.at > 30 * 60_000) reads.delete(id);
}

const closed = (message: string) => Object.assign(new Error(message), { code: 'closed' });

export async function answerFood(job: CompanionJob, personId: string): Promise<unknown> {
  if (mealsState().personId !== personId || mealsState().status !== 'ready') throw closed('Your food log is still opening. Try again in a moment.');
  const view = () => foodView(personId);
  const a = job.args;
  switch (job.op) {
    case 'food':
      return { food: view() };
    case 'food-read': {
      forget();
      const id = typeof a.readId === 'string' && READ_ID.test(a.readId) ? a.readId : '';
      if (!id) throw new Error('That photo didn’t come through whole.');
      const was = reads.get(id);
      // Sent twice (its answer was lost): the reading already going, not a second one.
      if (was && was.read.state !== 'failed') return { read: was.read };
      const photos = (Array.isArray(a.photos) ? a.photos : []).filter((p): p is string => typeof p === 'string' && DATA_URL.test(p) && p.length < 3_000_000).slice(0, 4);
      const text = typeof a.text === 'string' ? a.text.slice(0, 600) : '';
      if (!photos.length && !text.trim()) throw new Error('Take a photo or say what it was first.');
      // On the website (the computer off) there's no Business and no Food reader here: the photo waits on the phone.
      if (isWebEdition) throw closed('It’s read when your computer is back: The Business reads photos there.');
      if (!readerOf(personId).agent) throw new Error('Photo reading isn’t set up yet: on your computer, Settings → The Temple → Food.');
      const slot = MEAL_SLOTS.includes(a.slot as MealSlot) ? (a.slot as MealSlot) : undefined;
      const entry = { at: Date.now(), read: { state: 'reading' } as Read };
      reads.set(id, entry);
      try {
        // The first part (The Business there, the task made) is awaited, so a computer that can't read says so now.
        const going = readFood(personId, { photos, text, ...(slot ? { slot } : {}) }, { onStage: (stage) => entry.read.state === 'reading' && (entry.read = { state: 'reading', stage }) });
        void going.then(
          (reading) => (entry.read = { state: 'read', reading }),
          (error: Error) => (entry.read = error instanceof NoReader ? { state: 'failed', error: `closed:${error.message}` } : { state: 'failed', error: error.message }),
        );
        await Promise.race([going.catch(() => undefined), new Promise((r) => setTimeout(r, 1500))]);
      } catch (error) {
        entry.read = { state: 'failed', error: error instanceof Error ? error.message : String(error) };
      }
      return readAnswer(id);
    }
    case 'food-reading': {
      const id = typeof a.readId === 'string' ? a.readId : '';
      if (!reads.has(id)) return { read: { state: 'unknown' } };
      return readAnswer(id);
    }
    case 'meal-save': {
      const raw = (a.meal ?? null) as Record<string, unknown> | null;
      const meal = cleanMeal({ ...raw, device: job.device.id, updatedAt: new Date().toISOString() });
      if (!meal || !/^meal-[A-Za-z0-9_-]{4,90}$/.test(meal.id)) throw new Error('That meal didn’t come through whole.');
      const before = mealsState().meals.find((m) => m.id === meal.id);
      // A late copy never writes over a change made since (on the computer, say).
      if (before && typeof a.baseUpdatedAt === 'string' && a.baseUpdatedAt !== before.updatedAt) throw Object.assign(new Error(`“${before.title}” was changed elsewhere since this phone read it. Open it again to see it as it is now.`), { code: 'changed' });
      const saved = await logMeal(meal);
      return { saved: true, meal: mealOut(saved), food: view() };
    }
    case 'meal-delete': {
      const id = typeof a.id === 'string' ? a.id : '';
      if (mealsState().meals.some((m) => m.id === id)) await removeMeal(id);
      return { deleted: true, food: view() };
    }
    case 'food-set': {
      const s = foodSettings(personId);
      const patch: Record<string, unknown> = {};
      if (a.goal === 'lose' || a.goal === 'keep' || a.goal === 'gain') patch.goal = a.goal;
      if (typeof a.paceKg === 'number') patch.paceKg = a.paceKg;
      if (typeof a.activity === 'string' && a.activity in ACTIVITY) patch.activity = a.activity;
      if (a.own && typeof a.own === 'object') patch.own = a.own;
      if (a.own === null) patch.own = undefined;
      const cleaned = cleanItem({ ...s, ...patch });
      if (cleaned && cleaned.kind === 'food') saveFood(cleaned);
      return { food: view() };
    }
    case 'plan-save': {
      const raw = (a.plan ?? null) as Record<string, unknown> | null;
      const id = typeof raw?.id === 'string' ? raw.id : '';
      if (!raw || !/^mealplan-[A-Za-z0-9_-]{4,90}$/.test(id)) throw new Error('That plan didn’t come through whole.');
      const before = mealPlans(templeState().items).find((p) => p.id === id);
      const plan = cleanItem({ ...raw, kind: 'mealplan', id, createdAt: before?.createdAt ?? new Date().toISOString(), suggested: undefined, changedBy: undefined });
      if (!plan || plan.kind !== 'mealplan' || !plan.meals.length) throw new Error('A plan needs at least one meal with its calories.');
      saveMealPlan(plan);
      return { saved: true, food: view() };
    }
    case 'plan-delete': {
      const id = typeof a.id === 'string' ? a.id : '';
      if (mealPlans(templeState().items).some((p) => p.id === id)) removeMealPlan(id);
      return { deleted: true, food: view() };
    }
    case 'plan-accept':
    case 'plan-dismiss':
    case 'plan-undo': {
      const id = typeof a.id === 'string' ? a.id : '';
      const done = job.op === 'plan-accept' ? acceptMealPlan(id) : job.op === 'plan-dismiss' ? dismissMealPlan(id) : undoMealPlanChange(id);
      return { done, food: view() };
    }
    case 'fast-start': {
      const goal = typeof a.goalHours === 'number' && a.goalHours >= 1 && a.goalHours <= 168 ? Math.round(a.goalHours) : 16;
      const at = typeof a.at === 'string' && !Number.isNaN(Date.parse(a.at)) && Date.parse(a.at) <= Date.now() + 60_000 ? new Date(a.at).toISOString() : new Date().toISOString();
      startFast(goal, at);
      return { food: view() };
    }
    case 'fast-end': {
      const at = typeof a.at === 'string' && !Number.isNaN(Date.parse(a.at)) ? new Date(a.at).toISOString() : new Date().toISOString();
      endFast({ at, discard: a.discard === true });
      return { food: view() };
    }
    default:
      throw new Error('This LiferOS doesn’t know that yet.');
  }
}

/** A reading as the phone reads it; one that can't be done on this side (no Business here) is said as `closed`. */
function readAnswer(id: string) {
  const r = reads.get(id)!.read;
  if (r.state === 'failed' && r.error.startsWith('closed:')) {
    reads.delete(id);
    throw closed(r.error.slice('closed:'.length));
  }
  return { read: r };
}
