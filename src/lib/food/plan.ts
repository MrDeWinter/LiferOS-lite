import type { BodyFacts } from '../temple/bodyStats';
import { restingKcal } from '../temple/bodyStats';
import { cleanFoodItem, type FoodItem, type Meal, MEAL_SLOTS, type MealSlot, mealTotals } from './meal';

/**
 * The person's food settings and meal plans, kept as Temple items so they follow the
 * person to every device: their goal and targets (worked out from their body, corrected each week from their weight's
 * real trend, any of it overridable), their water goal, a fast that's running, and their meal plans (made by them, or
 * suggested by an agent and accepted, like routines). Pure.
 */

export type FoodGoal = 'lose' | 'keep' | 'gain';
export type Activity = 'sedentary' | 'light' | 'moderate' | 'active' | 'very';

/** How active a person is, and what it multiplies their resting calories by (the usual factors). */
export const ACTIVITY: Record<Activity, { label: string; says: string; factor: number }> = {
  sedentary: { label: 'Mostly sitting', says: 'A desk day, little walking', factor: 1.2 },
  light: { label: 'Lightly active', says: 'On your feet some of the day, or training 1–3 days a week', factor: 1.375 },
  moderate: { label: 'Active', says: 'Training 3–5 days a week', factor: 1.55 },
  active: { label: 'Very active', says: 'Hard training 6–7 days a week', factor: 1.725 },
  very: { label: 'Extremely active', says: 'Physical work and training every day', factor: 1.9 },
};

export interface Fast {
  startedAt: string;
  goalHours: number;
  endedAt?: string;
}

export interface TempleFood {
  kind: 'food';
  /** One per person: food-<person>. */
  id: string;
  title: string;
  goal: FoodGoal;
  /** kg a week to lose or gain (0.25, 0.5, 0.75). */
  paceKg: number;
  activity: Activity;
  /** Protein per kg of bodyweight; unset: by the goal (2.0 losing, 1.6 keeping, 1.8 gaining). */
  proteinPerKg?: number;
  /** The person's own numbers, over what's worked out. */
  own?: { kcal?: number; protein?: number; carbs?: number; fat?: number; waterMl?: number };
  /** The weekly correction from the weight's real trend (kcal a day), the week it was made, and why. */
  correction?: { kcal: number; week: string; why: string };
  /** The fast running now. */
  fast?: Fast;
  /** Fasts done, newest first (the last 20). */
  fasts?: Fast[];
  createdAt: string;
}

export interface PlannedMeal {
  id: string;
  slot: MealSlot;
  title: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  items?: FoodItem[];
}

export interface TempleMealPlan {
  kind: 'mealplan';
  id: string;
  title: string;
  /** The weekdays it's for (0 Sunday … 6 Saturday); none: every day. */
  days: number[];
  meals: PlannedMeal[];
  /** Only active plans are followed (one a day: the first that's for that day). */
  active: boolean;
  notes?: string;
  /** An agent's suggestion waiting for the person's Accept or Not now (`replaces`: a change to that plan). */
  suggested?: { by: string; why: string; at: string; replaces?: string };
  /** The last change an agent made itself, and the plan before it (Undo). */
  changedBy?: { by: string; at: string; why?: string; before?: Pick<TempleMealPlan, 'title' | 'days' | 'meals' | 'notes'> };
  createdAt: string;
}

export const foodItemId = (personId: string) => `food-${personId}`;
export const newFood = (personId: string): TempleFood => ({ kind: 'food', id: foodItemId(personId), title: 'Food', goal: 'keep', paceKg: 0.5, activity: 'light', createdAt: new Date().toISOString() });

// ---- Cleaning -------------------------------------------------------------------------------------------------------

const num = (v: unknown, lo: number, hi: number, digits = 0): number | undefined => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) return undefined;
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const when = (v: unknown) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : undefined);
const ID = /^[A-Za-z0-9_-]{1,100}$/;

function cleanFast(v: unknown): Fast | undefined {
  const f = v as Partial<Fast> | null;
  const startedAt = when(f?.startedAt);
  if (!f || !startedAt) return undefined;
  const endedAt = when(f.endedAt);
  return { startedAt, goalHours: num(f.goalHours, 1, 168) ?? 16, ...(endedAt && endedAt >= startedAt ? { endedAt } : {}) };
}

export function cleanFood(raw: Record<string, unknown>, createdAt: string): TempleFood {
  const f = raw as Partial<TempleFood>;
  const own = f.own && typeof f.own === 'object' ? f.own : {};
  const ownOut = {
    ...(num(own.kcal, 800, 8000) !== undefined ? { kcal: num(own.kcal, 800, 8000) } : {}),
    ...(num(own.protein, 0, 500) !== undefined ? { protein: num(own.protein, 0, 500) } : {}),
    ...(num(own.carbs, 0, 1000) !== undefined ? { carbs: num(own.carbs, 0, 1000) } : {}),
    ...(num(own.fat, 0, 400) !== undefined ? { fat: num(own.fat, 0, 400) } : {}),
    ...(num(own.waterMl, 500, 8000) !== undefined ? { waterMl: num(own.waterMl, 500, 8000) } : {}),
  };
  const c = f.correction;
  const fast = cleanFast(f.fast);
  return {
    kind: 'food',
    id: f.id!,
    title: 'Food',
    goal: f.goal === 'lose' || f.goal === 'gain' ? f.goal : 'keep',
    paceKg: num(f.paceKg, 0.1, 1, 2) ?? 0.5,
    activity: f.activity && f.activity in ACTIVITY ? f.activity : 'light',
    ...(num(f.proteinPerKg, 0.8, 3, 1) !== undefined ? { proteinPerKg: num(f.proteinPerKg, 0.8, 3, 1) } : {}),
    ...(Object.keys(ownOut).length ? { own: ownOut } : {}),
    ...(c && typeof c === 'object' && num(c.kcal, -500, 500) !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(String(c.week)) ? { correction: { kcal: num(c.kcal, -500, 500)!, week: String(c.week), why: str(c.why, 300) } } : {}),
    ...(fast && !fast.endedAt ? { fast } : {}),
    ...(Array.isArray(f.fasts) ? { fasts: f.fasts.map(cleanFast).filter((x): x is Fast => Boolean(x?.endedAt)).slice(0, 20) } : {}),
    createdAt,
  };
}

function cleanPlannedMeal(v: unknown, i: number): PlannedMeal | null {
  const m = v as Partial<PlannedMeal> | null;
  if (!m || typeof m !== 'object') return null;
  const title = str(m.title, 120);
  const items = (Array.isArray(m.items) ? m.items : []).map(cleanFoodItem).filter((x): x is FoodItem => x !== null).slice(0, 20);
  const sum = items.length ? mealTotals({ items }) : null;
  const kcal = num(m.kcal, 0, 6000) ?? sum?.kcal;
  if (!title || kcal === undefined) return null;
  return {
    id: typeof m.id === 'string' && ID.test(m.id) ? m.id : `m${i + 1}`,
    slot: MEAL_SLOTS.includes(m.slot as MealSlot) ? (m.slot as MealSlot) : 'snack',
    title,
    kcal,
    protein: num(m.protein, 0, 500) ?? sum?.protein ?? 0,
    carbs: num(m.carbs, 0, 1000) ?? sum?.carbs ?? 0,
    fat: num(m.fat, 0, 400) ?? sum?.fat ?? 0,
    ...(items.length ? { items } : {}),
  };
}

const cleanDays = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
const cleanMeals = (v: unknown) => (Array.isArray(v) ? v : []).map(cleanPlannedMeal).filter((m): m is PlannedMeal => m !== null).slice(0, 12);

export function cleanMealPlan(raw: Record<string, unknown>, createdAt: string): TempleMealPlan {
  const p = raw as Partial<TempleMealPlan>;
  const s = p.suggested;
  const c = p.changedBy;
  const before = c?.before && typeof c.before === 'object' ? { title: str(c.before.title, 80) || 'Meal plan', days: cleanDays(c.before.days), meals: cleanMeals(c.before.meals), ...(str(c.before.notes, 1000) ? { notes: str(c.before.notes, 1000) } : {}) } : undefined;
  return {
    kind: 'mealplan',
    id: p.id!,
    title: str(p.title, 80) || 'Meal plan',
    days: cleanDays(p.days),
    meals: cleanMeals(p.meals),
    active: p.active !== false,
    ...(str(p.notes, 1000) ? { notes: str(p.notes, 1000) } : {}),
    ...(s && typeof s === 'object' && str(s.by, 80) ? { suggested: { by: str(s.by, 80), why: str(s.why, 400), at: when(s.at) ?? createdAt, ...(typeof s.replaces === 'string' && ID.test(s.replaces) ? { replaces: s.replaces } : {}) } } : {}),
    ...(c && typeof c === 'object' && str(c.by, 80) ? { changedBy: { by: str(c.by, 80), at: when(c.at) ?? createdAt, ...(str(c.why, 400) ? { why: str(c.why, 400) } : {}), ...(before ? { before } : {}) } } : {}),
    createdAt,
  };
}

// ---- Targets ----------------------------------------------------------------------------------------------------------

export interface Targets {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  waterMl: number;
  /** Resting calories and the day's whole burn they come from (null without the body's facts). */
  resting: number | null;
  burn: number | null;
  /** How each number was reached, in plain words. */
  reasons: string[];
  /** What's missing to work them out from the body ("height and weight"), when something is. */
  missing?: string;
}

const KCAL_PER_KG = 7700;
export const defaultProteinPerKg = (goal: FoodGoal) => (goal === 'lose' ? 2.0 : goal === 'gain' ? 1.8 : 1.6);
const round = (n: number, to: number) => Math.round(n / to) * to;

/** About 35 ml a kg of bodyweight, 500 ml more on a day the person trained (their own number over it). */
export function waterGoal(settings: Pick<TempleFood, 'own'>, weightKg: number | undefined, trained: boolean): number {
  if (settings.own?.waterMl) return settings.own.waterMl;
  return (weightKg ? round(35 * weightKg, 50) : 2000) + (trained ? 500 : 0);
}

/**
 * The day's targets: resting calories (Mifflin-St Jeor) × how active the person is, less or more for their goal at
 * their pace (7,700 kcal a kg), with the weekly correction; never under resting calories (or 1,200). Protein by
 * bodyweight, fat 0.8 g a kg, carbs the rest. The person's own numbers win, each on its own.
 */
export function targetsFor(settings: TempleFood, facts: BodyFacts, trained = false, now = new Date()): Targets {
  const reasons: string[] = [];
  const rest = restingKcal(facts, now);
  const weight = facts.weightKg;
  const missing = [!facts.heightCm && 'height', !weight && 'weight', !facts.birthYear && 'birth year'].filter(Boolean) as string[];
  let kcal = 2000;
  let burn: number | null = null;
  if (rest) {
    burn = Math.round(rest * ACTIVITY[settings.activity].factor);
    const change = settings.goal === 'keep' ? 0 : ((settings.goal === 'lose' ? -1 : 1) * settings.paceKg * KCAL_PER_KG) / 7;
    const fix = settings.correction?.kcal ?? 0;
    kcal = Math.max(Math.round(rest), 1200, round(burn + change + fix, 10));
    reasons.push(`About ${Math.round(rest).toLocaleString('en-GB')} kcal at rest, × ${ACTIVITY[settings.activity].factor} for “${ACTIVITY[settings.activity].label.toLowerCase()}”: about ${burn.toLocaleString('en-GB')} a day.`);
    if (change) reasons.push(`${settings.goal === 'lose' ? 'Less' : 'More'} ${Math.round(Math.abs(change))} a day to ${settings.goal} ${settings.paceKg} kg a week.`);
    if (fix) reasons.push(`${fix > 0 ? '+' : '−'}${Math.abs(fix)} from your weight’s trend: ${settings.correction!.why}`);
    if (kcal === Math.round(rest) || kcal === 1200) reasons.push('Never less than your resting calories.');
  } else reasons.push(`2,000 kcal until your ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} on the Body tab.`);
  const perKg = settings.proteinPerKg ?? defaultProteinPerKg(settings.goal);
  let protein = weight ? Math.round(perKg * weight) : 120;
  let fat = weight ? Math.round(0.8 * weight) : 65;
  if (settings.own?.kcal) {
    kcal = settings.own.kcal;
    reasons.push('Your own calorie target.');
  }
  if (settings.own?.protein) protein = settings.own.protein;
  if (settings.own?.fat) fat = settings.own.fat;
  const carbs = settings.own?.carbs ?? Math.max(50, Math.round((kcal - protein * 4 - fat * 9) / 4));
  if (weight) reasons.push(`Protein ${perKg} g a kg${settings.own?.protein ? ' (your own number)' : ''}, fat 0.8 g a kg, carbs the rest.`);
  return { kcal, protein, carbs, fat, waterMl: waterGoal(settings, weight, trained), resting: rest ? Math.round(rest) : null, burn, reasons, ...(missing.length ? { missing: missing.join(', ') } : {}) };
}

/**
 * The weekly correction from the weight's real trend (targets that adjust): with 4 weigh-ins or
 * more over at least 14 of the last 28 days, and 10 days logged in them, the trend (kg a week, least squares) is set
 * against the goal; half the gap is closed each week, 150 kcal a day at most a step, 500 at most in all. Null when
 * there's too little to go on, or this week's is made.
 */
export function weeklyCorrection(settings: TempleFood, weights: readonly { day: string; kg: number }[], loggedDays: number, week: string, today: string): TempleFood['correction'] | null {
  if (settings.correction?.week === week || settings.own?.kcal) return null;
  const from = new Date(`${today}T12:00:00`);
  from.setDate(from.getDate() - 28);
  const since = from.toISOString().slice(0, 10);
  const points = weights.filter((w) => w.day >= since && w.day <= today);
  if (points.length < 4 || loggedDays < 10) return null;
  const x = points.map((p) => Date.parse(`${p.day}T12:00:00`) / (7 * 86_400_000));
  if (Math.max(...x) - Math.min(...x) < 2) return null;
  const mx = x.reduce((a, b) => a + b, 0) / x.length;
  const my = points.reduce((a, p) => a + p.kg, 0) / points.length;
  const slope = x.reduce((a, xi, i) => a + (xi - mx) * (points[i]!.kg - my), 0) / x.reduce((a, xi) => a + (xi - mx) ** 2, 0);
  const expected = settings.goal === 'lose' ? -settings.paceKg : settings.goal === 'gain' ? settings.paceKg : 0;
  const gap = slope - expected;
  const step = Math.max(-150, Math.min(150, round((-gap * KCAL_PER_KG) / 7 / 2, 10)));
  const was = settings.correction?.kcal ?? 0;
  const kcal = Math.max(-500, Math.min(500, was + step));
  const trend = `${slope >= 0 ? '+' : '−'}${Math.abs(Math.round(slope * 100) / 100)} kg a week`;
  const why = Math.abs(step) < 10 ? `your weight moves as planned (${trend}).` : `your weight moved ${trend}, ${gap > 0 ? 'more up' : 'more down'} than your goal of ${expected >= 0 ? '+' : '−'}${Math.abs(expected)} kg a week.`;
  return { kcal, week, why };
}

// ---- Meal plans --------------------------------------------------------------------------------------------------------

/** The person's meal plans (without agents' suggestions). */
export const mealPlans = (items: readonly { kind: string }[]): TempleMealPlan[] =>
  items.filter((i): i is TempleMealPlan => i.kind === 'mealplan' && !(i as TempleMealPlan).suggested).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
export const mealPlanSuggestions = (items: readonly { kind: string }[]): TempleMealPlan[] =>
  items.filter((i): i is TempleMealPlan => i.kind === 'mealplan' && Boolean((i as TempleMealPlan).suggested)).sort((a, b) => b.suggested!.at.localeCompare(a.suggested!.at));

const weekdayOf = (day: string) => new Date(`${day}T12:00:00`).getDay();

/** The plan a day follows: the first active one for its weekday (one with no days is for every day). */
export function planFor(plans: readonly TempleMealPlan[], day: string): TempleMealPlan | null {
  const wd = weekdayOf(day);
  return plans.find((p) => p.active && !p.suggested && p.meals.length && (!p.days.length || p.days.includes(wd))) ?? null;
}

/** How near a meal must be to its plan's calories to count as following it. */
export const PLAN_TOLERANCE = 0.15;

/**
 * Which planned meals a day's meals followed: one logged from the plan, or in the same slot, with calories within 15%
 * of the planned meal's (each logged meal follows one planned meal at most).
 */
export function followedMeals(plan: TempleMealPlan, meals: readonly Meal[], day: string): Map<string, Meal> {
  const today = meals.filter((m) => m.day === day);
  const used = new Set<string>();
  const out = new Map<string, Meal>();
  const near = (m: Meal, p: PlannedMeal) => Math.abs(mealTotals(m).kcal - p.kcal) <= Math.max(30, p.kcal * PLAN_TOLERANCE);
  for (const p of plan.meals) {
    const pick = today.find((m) => !used.has(m.id) && m.plan?.id === plan.id && m.plan.meal === p.id && near(m, p)) ?? today.find((m) => !used.has(m.id) && m.slot === p.slot && near(m, p));
    if (pick) {
      used.add(pick.id);
      out.set(p.id, pick);
    }
  }
  return out;
}

export const planTotals = (p: Pick<TempleMealPlan, 'meals'>) => p.meals.reduce((t, m) => ({ kcal: t.kcal + m.kcal, protein: t.protein + m.protein, carbs: t.carbs + m.carbs, fat: t.fat + m.fat }), { kcal: 0, protein: 0, carbs: 0, fat: 0 });

/** A suggestion accepted: a change goes into its plan (which keeps its id), a new one joins; the suggestion goes. */
export function acceptedPlan(suggestion: TempleMealPlan, plans: readonly TempleMealPlan[]): { save: TempleMealPlan; remove?: string } {
  const target = suggestion.suggested?.replaces ? plans.find((p) => p.id === suggestion.suggested!.replaces) : undefined;
  if (target) {
    const { changedBy: _c, ...rest } = target;
    const save = { ...rest, title: suggestion.title, days: suggestion.days, meals: suggestion.meals, ...(suggestion.notes ? { notes: suggestion.notes } : {}) } as TempleMealPlan;
    if (!suggestion.notes) delete save.notes;
    return { save, remove: suggestion.id };
  }
  const { suggested: _s, ...rest } = suggestion;
  return { save: rest as TempleMealPlan };
}

/** A fast's hours so far (or in all, once ended). */
export const fastHours = (f: Fast, now = Date.now()) => Math.max(0, ((f.endedAt ? Date.parse(f.endedAt) : now) - Date.parse(f.startedAt)) / 3_600_000);
