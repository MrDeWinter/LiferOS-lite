import assert from 'node:assert/strict';
// Plain JavaScript, shared with the server.
import { areaOf, normalizeAccess, presetArea } from '../../../src/lib/connector/areas.mjs';
import { TOOLS, mayUse, toolsFor } from '../../../src/lib/connector/tools.mjs';
import { cleanItem } from 'TEMPLE/record';
import { connectTemple, saveItem, templeState } from 'TEMPLE/store';
import { cleanMeal, dayTotals, drinksMl, looksLikeDrink, mealTotals, recentMeals, scaled, slotAt, slotIn, waterOn, type Meal } from 'LIB/food/meal';
import { acceptedPlan, cleanFood, followedMeals, newFood, planFor, targetsFor, waterGoal, weeklyCorrection, type TempleMealPlan } from 'LIB/food/plan';
import { CALORIES_XP, PLAN_XP, PROTEIN_XP, WATER_XP, foodEntries, loggedDay } from 'LIB/food/xp';
import { itemOf, productOf } from 'LIB/food/barcode';
import { knownMealsLines, readingBrief, readingOf } from 'LIB/food/reader';
import { connectMeals, mealsState } from 'LIB/food/mealStore';
import { runTempleTool } from 'LIB/connector/temple';

/** Stage 5, the food log: meals, targets, plans, XP, barcodes, readings, agents. */

// ---- Meals ----
const at = '2026-11-19T12:30:00.000Z';
const meal = (id: string, day: string, slot: Meal['slot'], kcal: number, protein = 30, extra: Partial<Meal> = {}): Meal =>
  cleanMeal({ id, day, at: `${day}T12:30:00.000Z`, slot, title: id, items: [{ name: id, grams: 300, kcal, protein, carbs: 50, fat: 10 }], source: 'photo', updatedAt: at, ...extra })!;
assert.equal(cleanMeal({ id: 'meal-x', day: '2026-11-19', at, items: [] }), null, 'a meal needs something in it');
assert.equal(cleanMeal({ id: 'meal-x', day: '2026-11-19', at, items: [{ name: 'Toast' }] }), null, 'an item needs its calories');
const two = cleanMeal({ id: 'meal-x', day: '2026-11-19', at, slot: 'odd', items: [{ name: 'Toast', kcal: 180, protein: 6, carbs: 30, fat: 3 }, { name: 'Butter', kcal: 70, protein: 0, carbs: 0, fat: 8 }] })!;
assert.equal(two.slot, 'snack', 'an unknown slot is a snack');
assert.equal(two.title, 'Toast, Butter', 'named from its items');
assert.deepEqual(mealTotals(two), { kcal: 250, protein: 6, carbs: 30, fat: 11, fibre: 0 });
const half = scaled({ name: 'Rice', grams: 200, kcal: 260, protein: 5, carbs: 56, fat: 0.6 }, 100);
assert.deepEqual([half.grams, half.kcal, half.protein, half.carbs], [100, 130, 2.5, 28], 'an amount changed scales every number from the grams');
assert.equal(slotAt(new Date(2026, 10, 19, 8, 0)), 'breakfast');
assert.equal(slotAt(new Date(2026, 10, 19, 19, 0)), 'dinner');
assert.equal(slotAt(new Date(2026, 10, 19, 16, 0)), 'snack');
assert.deepEqual(recentMeals([meal('a', '2026-11-18', 'lunch', 500), meal('a', '2026-11-19', 'lunch', 500), meal('b', '2026-11-19', 'snack', 100)]).map((m) => m.title).sort(), ['a', 'b'], 'recent meals once each');

// ---- Targets ----
const facts = { heightCm: 180, weightKg: 80, sex: 'male' as const, birthYear: 1990 };
const now = new Date('2026-11-19T12:00:00');
const keep = targetsFor(newFood('p'), facts, false, now);
// Mifflin-St Jeor: 10×80 + 6.25×180 − 5×36 + 5 = 1,750; × 1.375 = 2,406.
assert.equal(keep.resting, 1750);
assert.equal(keep.burn, 2406);
assert.equal(keep.kcal, 2410, 'keeping: the day’s burn, to the 10');
assert.equal(keep.protein, 128, '1.6 g a kg');
assert.equal(keep.fat, 64, '0.8 g a kg');
assert.equal(keep.carbs, Math.round((2410 - 128 * 4 - 64 * 9) / 4), 'carbs the rest');
assert.equal(keep.waterMl, 2800, '35 ml a kg');
assert.equal(targetsFor(newFood('p'), facts, true, now).waterMl, 3300, 'more on a training day');
const lose = targetsFor({ ...newFood('p'), goal: 'lose', paceKg: 0.5 }, facts, false, now);
assert.equal(lose.kcal, 1860, 'losing 0.5 kg a week: 550 a day less');
assert.equal(lose.protein, 160, '2.0 g a kg while losing');
assert.equal(targetsFor({ ...newFood('p'), goal: 'lose', paceKg: 1, activity: 'sedentary' }, facts, false, now).kcal, 1750, 'never under resting calories');
assert.equal(targetsFor({ ...newFood('p'), own: { kcal: 2000, protein: 140 } }, facts, false, now).kcal, 2000, 'the person’s own number wins');
const none = targetsFor(newFood('p'), {}, false, now);
assert.equal(none.kcal, 2000);
assert.match(none.missing ?? '', /height, weight, birth year/);
assert.equal(waterGoal({ own: { waterMl: 2500 } }, 80, true), 2500);
assert.equal(cleanFood({ id: 'food-p', goal: 'silly', paceKg: 9, own: { kcal: 50 } }, at).goal, 'keep', 'cleaned');

// ---- The weekly correction from the weight's trend ----
const settings = { ...newFood('p'), goal: 'lose' as const, paceKg: 0.5 };
const flat = ['2026-10-25', '2026-11-01', '2026-11-08', '2026-11-15'].map((day) => ({ day, kg: 80 }));
const c1 = weeklyCorrection(settings, flat, 20, '2026-11-16', '2026-11-19');
assert.ok(c1 && c1.kcal < 0, 'not losing while meaning to: eat a little less');
assert.equal(c1!.kcal, -150, 'at most 150 a step');
assert.equal(weeklyCorrection({ ...settings, correction: c1! }, flat, 20, '2026-11-16', '2026-11-19'), null, 'once a week');
assert.equal(weeklyCorrection(settings, flat.slice(0, 2), 20, '2026-11-16', '2026-11-19'), null, 'too few weigh-ins');
assert.equal(weeklyCorrection(settings, flat, 4, '2026-11-16', '2026-11-19'), null, 'too few days logged');
const asPlanned = [80, 79.5, 79, 78.5].map((kg, i) => ({ day: flat[i]!.day, kg }));
assert.equal(weeklyCorrection(settings, asPlanned, 20, '2026-11-16', '2026-11-19')!.kcal, 0, 'losing as planned: no change');

// ---- Meal plans and following them ----
const plan = cleanItem({ kind: 'mealplan', id: 'mealplan-1', title: 'Training day', days: [], meals: [{ slot: 'breakfast', title: 'Oats', kcal: 400, protein: 20, carbs: 60, fat: 8 }, { slot: 'dinner', title: 'Salmon', kcal: 700, protein: 45, carbs: 60, fat: 25 }], active: true, createdAt: at }) as TempleMealPlan;
assert.equal(plan.meals[0]!.id, 'm1', 'planned meals get ids');
assert.equal(planFor([plan], '2026-11-19')?.id, 'mealplan-1', 'a plan with no days is for every day');
assert.equal(planFor([{ ...plan, active: false }], '2026-11-19'), null, 'a paused plan isn’t followed');
assert.equal(planFor([{ ...plan, days: [1] }], '2026-11-19'), null, 'not on another weekday (19 Nov 2026 is a Thursday)');
const day = '2026-11-19';
const breakfast = meal('b1', day, 'breakfast', 430);
const dinnerFar = meal('d1', day, 'dinner', 1000);
assert.equal(followedMeals(plan, [breakfast, dinnerFar], day).size, 1, 'within 15% follows; far off doesn’t');
const fromPlan = meal('d2', day, 'snack', 650, 40, { plan: { id: 'mealplan-1', meal: 'm2' } });
assert.equal(followedMeals(plan, [breakfast, fromPlan], day).size, 2, 'logged from the plan follows it, whatever the slot');
const suggestion = { ...plan, id: 'mealplan-s', title: 'Training day+', suggested: { by: 'Coach', why: 'More protein.', at, replaces: 'mealplan-1' } } as TempleMealPlan;
const took = acceptedPlan(suggestion, [plan]);
assert.equal(took.save.id, 'mealplan-1', 'a change goes into its plan');
assert.equal(took.save.title, 'Training day+');
assert.equal(took.remove, 'mealplan-s');

// ---- XP (Vitality · Fuel), never per photo ----
const targets = { ...keep, kcal: 2000, protein: 120, waterMl: 2500 };
const day2 = (meals: Meal[], extra: { waterMl?: number; plan?: TempleMealPlan | null } = {}) => foodEntries(meals, [day], () => ({ targets, plan: extra.plan ?? null, ...(extra.waterMl !== undefined ? { waterMl: extra.waterMl } : {}) }))[day] ?? {};
const onTarget = [meal('m1', day, 'breakfast', 600, 40), meal('m2', day, 'lunch', 700, 40), meal('m3', day, 'dinner', 650, 45)];
assert.equal(day2(onTarget)['food:calories']?.xp['vitality.fuel'], CALORIES_XP, 'within 10% of the calories');
assert.equal(day2(onTarget)['food:protein']?.xp['vitality.fuel'], PROTEIN_XP, 'protein reached');
assert.equal(day2([meal('m1', day, 'lunch', 1950, 150)])['food:calories'], undefined, 'one meal isn’t a logged day');
assert.equal(day2([meal('m1', day, 'lunch', 300, 200), meal('m2', day, 'snack', 300, 0)])['food:protein'], undefined, 'next to nothing logged earns nothing');
assert.equal(day2([meal('m1', day, 'lunch', 1300), meal('m2', day, 'dinner', 1300)])['food:calories'], undefined, 'over by 30%: none');
assert.equal(day2([], { waterMl: 2600 })['food:water']?.xp['vitality.fuel'], WATER_XP, 'the water goal');
assert.equal(day2([], { waterMl: 2000 })['food:water'], undefined);
assert.equal(day2([breakfast, fromPlan], { plan })['food:plan']?.xp['vitality.fuel'], PLAN_XP, 'the whole plan followed');
assert.equal(day2([breakfast], { plan })['food:plan'], undefined, 'half the plan isn’t');
assert.equal(loggedDay(onTarget, day, targets), true);

// ---- Barcodes (Open Food Facts) ----
const product = productOf('5000159407236', { status: 1, product: { product_name: 'Oat drink', brands: 'Oatly, Other', serving_quantity: 250, serving_size: '250 ml', nutriments: { 'energy-kcal_100g': 46, proteins_100g: 1, carbohydrates_100g: 6.6, fat_100g: 1.5, fiber_100g: 0.8 } } })!;
assert.equal(product.brand, 'Oatly');
const glass = itemOf(product);
assert.deepEqual([glass.name, glass.grams, glass.kcal, glass.protein, glass.serving], ['Oat drink (Oatly)', 250, 115, 2.5, '250 ml'], 'the pack’s serving');
assert.equal(itemOf(product, 100).kcal, 46);
assert.equal(productOf('1', { status: 0 }), null);
assert.equal(productOf('1', { product: { product_name: 'No numbers', nutriments: {} } }), null, 'no calories, no product');
assert.equal(productOf('1', { product: { nutriments: { energy_100g: 418.4 } } })!.per100.kcal, 100, 'kJ read as kcal');

// ---- A reading's brief and answer ----
assert.match(readingBrief({ photos: 2, slot: 'lunch' }).description, /Photos attached: 2/, 'how many photos to wait for');
assert.match(readingBrief({ photos: 0, text: 'two eggs on toast' }).description, /two eggs on toast/);
const reading = readingOf({ title: 'Eggs on toast', items: [{ name: 'Eggs', grams: 100, kcal: 155, protein: 13, carbs: 1, fat: 11 }, { name: '', kcal: 5 }, { name: 'Toast', kcal: 'lots' }], sure: 'high', note: '  ' }, 'Food reader');
assert.equal(reading.items.length, 1, 'only items that are food with numbers');
assert.equal(reading.sure, 'high');
assert.equal(reading.note, undefined);

// ---- The AI area: what you eat is private ----
const temple = areaOf('temple');
for (const level of ['read', 'change', 'full']) assert.equal(presetArea(temple, level).rights.food.read, false, `${level} never gives what you eat`);
const ticked = normalizeAccess({ temple: { level: 'change', rights: { food: { read: true, create: true, edit: true } } } }, null);
assert.equal(ticked.temple.rights.food.edit, true, 'only the person’s own tick');
assert.equal(ticked.temple.level, 'change', 'a private tick doesn’t make it Custom');
const names = (a: object) => toolsFor({ access: a }).map((t: { name: string }) => t.name).filter((n: string) => n.startsWith('temple_'));
assert.ok(!names(normalizeAccess({ temple: { level: 'full' } }, null)).includes('temple_food'), 'no food tools without the tick');
assert.ok(['temple_food', 'temple_suggest_meal_plan', 'temple_log_meal'].every((n) => names(ticked).includes(n)), 'with it');

// ---- The tools, in a Temple and meals kept in memory ----
await connectTemple('eater', { kind: 'local' });
await connectMeals('eater', null);
assert.equal(mealsState().status, 'ready');
saveItem(plan);
const call = async (tool: string, args: Record<string, unknown>, a = ticked) => {
  const connection = { id: 'c', name: 'Test', app: 'other', access: a, changesPerHour: 100, createdAt: at, updatedAt: at, tokenHint: 'x' };
  const def = TOOLS.find((t: { name: string }) => t.name === tool);
  if (!def || !mayUse(connection, def)) throw new Error(`This connection may not use ${tool}.`);
  return (await runTempleTool('eater', {}, { id: 'job', tool, args, agent: { name: 'Coach' }, at, connection } as never)) as { result: Record<string, unknown> };
};
const refused = (p: Promise<unknown>) => p.then(() => 'went', (e: Error) => e.message);
assert.match(await refused(call('temple_log_meal', { slot: 'lunch', title: 'Soup', items: [{ name: 'Soup', kcal: 300, protein: 12, carbs: 30, fat: 10 }], said: '' })), /said/);
const logged = await call('temple_log_meal', { slot: 'lunch', title: 'Soup and bread', items: [{ name: 'Tomato soup', grams: 400, kcal: 240, protein: 6, carbs: 30, fat: 9 }, { name: 'Bread', kcal: 160, protein: 5, carbs: 30, fat: 2 }], said: 'I had tomato soup and a slice of bread for lunch', day: 'today', time: '00:01' });
assert.equal((logged.result as { logged: boolean }).logged, true);
assert.equal(mealsState().meals[0]?.by, 'Coach', 'marked as the agent’s');
const read = await call('temple_food', { days: 2 });
assert.equal((read.result.days as { meals: unknown[] }[])[0]?.meals.length, 1);
const s = await call('temple_suggest_meal_plan', { title: 'Rest day', days: [0, 6], meals: [{ slot: 'breakfast', title: 'Greek yoghurt and oats', kcal: 420, protein: 32, carbs: 50, fat: 9 }], why: 'More protein on rest days.' });
const sid = (s.result.suggestion as { id: string }).id;
assert.ok(templeState().items.some((i) => i.id === sid && (i as TempleMealPlan).suggested), 'it waits as a suggestion');
assert.match(await refused(call('temple_remove_meal_plan', { id: 'mealplan-1' })), /no meal plan suggestion/, 'the person’s own plans aren’t an agent’s to delete');
assert.equal(((await call('temple_remove_meal_plan', { id: sid })).result as { removed: boolean }).removed, true);
assert.match(await refused(call('temple_food', {}, normalizeAccess({ temple: { level: 'full' } }, null))), /may not use/, 'not without the tick');
assert.equal(dayTotals(mealsState().meals, mealsState().meals[0]!.day).kcal, 400);

// ---- Drinks count as water (two glasses of water logged, nothing on the water bar) ----
const drinksDay = '2026-11-18';
const glasses = cleanMeal({ id: 'meal-water', day: drinksDay, at: '2026-11-18T09:00:00Z', items: [{ name: 'Two glasses of water', grams: 500, kcal: 0, drink: true }, { name: 'Latte', grams: 250, kcal: 120, protein: 8, carbs: 10, fat: 5, drink: true }, { name: 'Toast', grams: 40, kcal: 100 }] })!;
assert.equal(glasses.items[0]!.drink, true, 'a drink stays one');
assert.equal(glasses.items[2]!.drink, undefined);
assert.equal(scaled(glasses.items[0]!, 250).drink, true, 'and at another amount');
assert.equal(drinksMl([glasses], drinksDay), 750);
assert.equal(waterOn(undefined, [glasses], drinksDay), 750, 'without Health Connect, the drinks logged');
assert.equal(waterOn(1000, [glasses], drinksDay), 1750, 'with it, both');
assert.equal(waterOn(undefined, [glasses], '2026-11-17'), undefined, 'a day with neither has no water');
assert.ok(looksLikeDrink('Two glasses of water') && looksLikeDrink('Flat white') && looksLikeDrink('Orange juice'));
assert.ok(!looksLikeDrink('Beer') && !looksLikeDrink('Watermelon') && !looksLikeDrink('Dulce de leche ice cream pint') && !looksLikeDrink('Coffee cake'));
assert.equal(readingOf({ items: [{ name: 'Glass of water', grams: 250, kcal: 0 }, { name: 'Sparkling water', grams: 330, kcal: 0, drink: false }] }, 'Reader').items.map((i) => Boolean(i.drink)).join(), 'true,false', 'guessed only where the reader didn’t say');
assert.match(readingBrief({ photos: 0, text: 'two glasses of water' }).description, /"drink": true/, 'every task asks for drinks');

// ---- The meal from the person's words ("…for breakfast" read at lunchtime was lunch) ----
assert.equal(slotIn('I had pancakes and coffee for breakfast.'), 'breakfast');
assert.equal(slotIn('Frokost: rugbrød med æg'), 'lunch', 'Danish frokost is lunch');
assert.equal(slotIn('Pasta for dinner'), 'dinner');
assert.equal(slotIn('Two eggs on toast'), undefined, 'none named');
assert.equal(slotIn('Breakfast leftovers for lunch'), undefined, 'two named: the clock decides, the person can change it');
assert.equal(readingOf({ items: [{ name: 'Pancakes', kcal: 300 }] }, 'R', 'pancakes for breakfast').slot, 'breakfast', 'the words decide');
assert.equal(readingOf({ items: [{ name: 'Pancakes', kcal: 300 }], slot: 'dinner' }, 'R', 'pancakes').slot, 'dinner', 'else the reader’s answer');
assert.equal(readingOf({ items: [{ name: 'Pancakes', kcal: 300 }], slot: 'elevenses' }, 'R').slot, undefined, 'never a meal LiferOS doesn’t know');
const asked = readingBrief({ photos: 0, text: 'pancakes for breakfast', slot: 'lunch' });
assert.ok(!/lunch/.test(asked.title) && /"slot"/.test(asked.description), 'the task no longer tells the reader it is lunch; it asks which meal the person said');
assert.equal(slotAt(new Date(2026, 10, 20, 10, 45)), 'breakfast', 'breakfast runs till 11');
const drinkTargets = { ...targetsFor(newFood('eater'), {}, false), waterMl: 2000 };
const drinkXp = foodEntries([glasses], [drinksDay], () => ({ targets: drinkTargets, waterMl: 1500, plan: null }))[drinksDay]!;
assert.equal(drinkXp['food:water']?.xp['vitality.fuel'], WATER_XP, 'Health Connect and the drinks reach the goal together');
assert.equal(drinkXp['food:drinks']?.xp['vitality.fuel'], 6, 'the drinks add what they bring: 2,250 ml is 18 XP, Health Connect’s 1,500 already gave 12');
assert.equal(foodEntries([glasses], [drinksDay], () => ({ targets: drinkTargets, waterMl: 3000, plan: null }))[drinksDay]!['food:drinks'], undefined, 'nothing more once water’s 20 is reached');
assert.equal(productOf('123456', { product: { product_name: 'Cola', nutriments: { 'energy-kcal_100g': 42 }, categories_tags: ['en:beverages', 'en:sodas'] } })?.drink, true);
assert.equal(productOf('123456', { product: { product_name: 'Lager', nutriments: { 'energy-kcal_100g': 42 }, categories_tags: ['en:beverages', 'en:alcoholic-beverages'] } })?.drink, undefined);

// A reading knows how to measure, and the person's own checked meals, so the same food reads the same way.
const measured = readingBrief({ photos: 1 });
assert.match(measured.description, /"seen"/, 'every task asks what shows the scale first');
assert.ok(measured.description.includes('4 × protein + 4 × carbs + 9 × fat'), 'and to check the numbers add up');
const known = knownMealsLines([
  meal('pork-1', '2026-11-20', 'dinner', 640, 45, { title: 'Roast pork dinner' }),
  meal('pork-0', '2026-11-18', 'dinner', 500, 40, { title: 'Roast pork dinner' }),
  meal('cereal', '2026-11-19', 'breakfast', 255, 9, { title: 'Cereal with milk' }),
]);
assert.equal(known.length, 2, 'each meal once, by its title');
assert.equal(known[0], '- Roast pork dinner: pork-1 300 g: 640 kcal, P 45 C 50 F 10', 'the newest of a meal, as the person saved it');
assert.match(readingBrief({ photos: 1, known }).description, /own recent meals[\s\S]*Cereal with milk/, 'the brief carries them');
assert.ok(!/recent meals/.test(readingBrief({ photos: 1, known: [] }).description), 'and says nothing of them when there are none');
assert.ok(knownMealsLines(Array.from({ length: 40 }, (_, i) => meal(`meal-${i}`, '2026-11-20', 'lunch', 400, 30, { title: `Meal ${i} ${'x'.repeat(100)}`, items: [{ name: 'y'.repeat(100), grams: 300, kcal: 400, protein: 30, carbs: 50, fat: 10 }] }))).join('\n').length <= 2500, 'kept short');

console.log('meals, targets, the weekly correction, plans, XP, barcodes, readings and agents');
process.exit(0);
