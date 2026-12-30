/**
 * The food log: what was eaten, meal by meal, as the person logged it
 * (from a photo read by The Business, a barcode, a line of text, typed in, a meal plan or a recent meal). One row each
 * online (temple_meals, private), well under 2 KB; photos never go online (a small copy stays on the phone). Pure.
 */

export type MealSlot = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export const MEAL_SLOTS: MealSlot[] = ['breakfast', 'lunch', 'dinner', 'snack'];
export const SLOT_LABELS: Record<MealSlot, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' };

/** How a meal came in. */
export type MealSource = 'photo' | 'barcode' | 'text' | 'typed' | 'plan' | 'again';
const SOURCES: MealSource[] = ['photo', 'barcode', 'text', 'typed', 'plan', 'again'];

/** One thing eaten or drunk, its numbers for the amount eaten. */
export interface FoodItem {
  name: string;
  /** The amount in grams (or ml for a drink), the source of truth when the serving changes. */
  grams?: number;
  /** The serving as people say it ("1 slice", "a mug"). */
  serving?: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fibre?: number;
  sugar?: number;
  /** A packaged food's barcode (Open Food Facts). */
  barcode?: string;
  /** A drink whose ml count toward the day's water (water, tea, coffee, milk, juice, soft drinks; not alcohol). */
  drink?: boolean;
}

export interface Meal {
  /** Made where it was logged (`meal-<device>-<random>`), so sending it twice keeps one. */
  id: string;
  /** The person's own day (YYYY-MM-DD). */
  day: string;
  /** When it was eaten (ISO). */
  at: string;
  slot: MealSlot;
  title: string;
  items: FoodItem[];
  source: MealSource;
  /** The planned meal it was (a meal plan's), when it was logged from one. */
  plan?: { id: string; meal: string };
  /** The agent that read the photo or text, or recorded it from what the person said. */
  by?: string;
  note?: string;
  device?: string;
  updatedAt: string;
}

const num = (v: unknown, lo: number, hi: number, digits = 1): number | undefined => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) return undefined;
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const iso = (v: unknown) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : undefined);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[A-Za-z0-9_-]{1,100}$/;

export function cleanFoodItem(value: unknown): FoodItem | null {
  const f = value as Partial<FoodItem> | null;
  if (!f || typeof f !== 'object') return null;
  const name = str(f.name, 120);
  const kcal = num(f.kcal, 0, 10_000, 0);
  if (!name || kcal === undefined) return null;
  const grams = num(f.grams, 0.1, 5000);
  const fibre = num(f.fibre, 0, 500);
  const sugar = num(f.sugar, 0, 1000);
  return {
    name,
    ...(grams !== undefined ? { grams } : {}),
    ...(str(f.serving, 60) ? { serving: str(f.serving, 60) } : {}),
    kcal,
    protein: num(f.protein, 0, 1000) ?? 0,
    carbs: num(f.carbs, 0, 2000) ?? 0,
    fat: num(f.fat, 0, 1000) ?? 0,
    ...(fibre !== undefined ? { fibre } : {}),
    ...(sugar !== undefined ? { sugar } : {}),
    ...(typeof f.barcode === 'string' && /^\d{6,14}$/.test(f.barcode) ? { barcode: f.barcode } : {}),
    ...(f.drink === true ? { drink: true } : {}),
  };
}

// Drinks that count as water, by their usual names; alcohol never does. Only a first guess: the person ticks or
// unticks it before saving.
const DRINK = /\b(water|tea|coffee|espresso|americano|latte|cappuccino|flat white|macchiato|milk|milkshake|juice|smoothie|soda|cola|lemonade|squash|kombucha|iced tea|sparkling|seltzer|tonic|herbal|infusion|cordial|oat drink|soy drink|electrolyte|sports drink)\b/i;
const NOT_DRINK = /\b(beer|wine|cider|cocktail|whisky|whiskey|vodka|gin|rum|liqueur|prosecco|champagne|ice cream|cake|biscuit|cookie|bread|chocolate bar|melon|chestnut)\b/i;
export const looksLikeDrink = (name: string) => DRINK.test(name) && !NOT_DRINK.test(name);

/** The day's water from the drinks logged (ml), drinks with no amount counting nothing. */
export const drinksMl = (meals: readonly Meal[], day: string): number =>
  Math.round(meals.filter((m) => m.day === day).reduce((n, m) => n + m.items.reduce((k, i) => k + (i.drink && i.grams ? i.grams : 0), 0), 0));

/** The day's water: Health Connect's (drinks logged in other apps) plus the drinks logged here; undefined if neither. */
export function waterOn(healthMl: number | undefined, meals: readonly Meal[], day: string): number | undefined {
  const drinks = drinksMl(meals, day);
  return healthMl === undefined && !drinks ? undefined : (healthMl ?? 0) + drinks;
}

export function cleanMeal(value: unknown): Meal | null {
  const m = value as Partial<Meal> | null;
  if (!m || typeof m !== 'object' || typeof m.id !== 'string' || !ID.test(m.id) || typeof m.day !== 'string' || !DAY.test(m.day)) return null;
  const at = iso(m.at);
  if (!at) return null;
  const items = (Array.isArray(m.items) ? m.items : []).map(cleanFoodItem).filter((i): i is FoodItem => i !== null).slice(0, 30);
  if (!items.length) return null;
  const plan = m.plan && typeof m.plan === 'object' && ID.test(String(m.plan.id)) && ID.test(String(m.plan.meal)) ? { id: String(m.plan.id), meal: String(m.plan.meal) } : undefined;
  return {
    id: m.id,
    day: m.day,
    at,
    slot: MEAL_SLOTS.includes(m.slot as MealSlot) ? (m.slot as MealSlot) : 'snack',
    title: str(m.title, 120) || items.map((i) => i.name).join(', ').slice(0, 120),
    items,
    source: SOURCES.includes(m.source as MealSource) ? (m.source as MealSource) : 'typed',
    ...(plan ? { plan } : {}),
    ...(str(m.by, 80) ? { by: str(m.by, 80) } : {}),
    ...(str(m.note, 500) ? { note: str(m.note, 500) } : {}),
    ...(str(m.device, 80) ? { device: str(m.device, 80) } : {}),
    updatedAt: iso(m.updatedAt) ?? at,
  };
}

export interface Totals {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fibre: number;
}

const ZERO: Totals = { kcal: 0, protein: 0, carbs: 0, fat: 0, fibre: 0 };
const add = (a: Totals, b: FoodItem | Totals): Totals => ({ kcal: a.kcal + b.kcal, protein: a.protein + b.protein, carbs: a.carbs + b.carbs, fat: a.fat + b.fat, fibre: a.fibre + (b.fibre ?? 0) });
const tidy = (t: Totals): Totals => ({ kcal: Math.round(t.kcal), protein: Math.round(t.protein), carbs: Math.round(t.carbs), fat: Math.round(t.fat), fibre: Math.round(t.fibre) });

export const mealTotals = (m: Pick<Meal, 'items'>): Totals => tidy(m.items.reduce(add, ZERO));
export const dayTotals = (meals: readonly Meal[], day: string): Totals => tidy(meals.filter((m) => m.day === day).reduce((t, m) => add(t, mealTotals(m)), ZERO));

/** An item at another amount: every number scaled from its grams (the source of truth). */
export function scaled(item: FoodItem, grams: number): FoodItem {
  if (!item.grams || item.grams <= 0 || !(grams > 0)) return item;
  const k = grams / item.grams;
  const r = (n: number | undefined) => (n === undefined ? undefined : Math.round(n * k * 10) / 10);
  return { ...item, grams: Math.round(grams * 10) / 10, kcal: Math.round(item.kcal * k), protein: r(item.protein)!, carbs: r(item.carbs)!, fat: r(item.fat)!, ...(item.fibre !== undefined ? { fibre: r(item.fibre) } : {}), ...(item.sugar !== undefined ? { sugar: r(item.sugar) } : {}), serving: undefined };
}

/** The slot a time of day usually is (the person changes it): breakfast till 11:00, lunch till 15:00, dinner from 17:30. */
export function slotAt(date: Date): MealSlot {
  const m = date.getHours() * 60 + date.getMinutes();
  if (m >= 4 * 60 && m < 11 * 60) return 'breakfast';
  if (m >= 11 * 60 && m < 15 * 60) return 'lunch';
  if (m >= 17 * 60 + 30 && m < 22 * 60) return 'dinner';
  return 'snack';
}

// The meal the person's own words name ("…for breakfast"), if they name exactly one.
const SLOT_WORDS: [MealSlot, RegExp][] = [
  // English first; then Danish, Swedish, Dutch and German (Danish "frokost" is lunch, Swedish "middag" dinner).
  ['breakfast', /\b(breakfast|brekkie|morgenmad|frukost|ontbijt|frühstück)\b/i],
  ['lunch', /\b(lunch|frokost|mittagessen)\b/i],
  ['dinner', /\b(dinner|supper|aftensmad|middag|avondeten|abendessen)\b/i],
  ['snack', /\b(snacks?|mellemmåltid|mellanmål|tussendoortje)\b/i],
];
export function slotIn(text: string | undefined): MealSlot | undefined {
  if (!text) return undefined;
  const named = SLOT_WORDS.filter(([, re]) => re.test(text)).map(([slot]) => slot);
  return named.length === 1 ? named[0] : undefined;
}

/** The person's recent meals, each once by its title (newest first), for logging one again. */
export function recentMeals(meals: readonly Meal[], limit = 12): Meal[] {
  const seen = new Set<string>();
  const out: Meal[] = [];
  for (const m of [...meals].sort((a, b) => b.at.localeCompare(a.at))) {
    const key = m.title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(m);
    if (out.length >= limit) break;
  }
  return out;
}
