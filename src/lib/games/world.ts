import { dayTotals, waterOn } from '../food/meal';
import { mealsState } from '../food/mealStore';
import { targetsOn } from '../food/sync';
import { loggedDay } from '../food/xp';
import { levelOf } from '../temple/attributes';
import { GAME_ATTRS } from './attrs';
import { addDays, dayKey } from '../temple/days';
import { numbersOf } from '../temple/derive';
import { healthState } from '../temple/healthStore';
import { templeState } from '../temple/store';
import { boardsFor } from '../kanbanStore';
import { isDemoBoard } from '../../data/defaultKanbanData';
import type { GameWorld } from './feed';

/**
 * What a game reads, gathered from the stores this window already has: the Temple's record, items and journal, the
 * phone's health, the food log's days, and the attributes' levels (for the traits).
 */

/** The person's own boards a Power can be set to (never the demo board). */
export const personBoards = (personId: string) => boardsFor(personId).filter((b) => !isDemoBoard(b.id));

/** Days of health and food a game looks at (the life rules' window, with room). */
const DAYS = 7;

export function gameWorld(personId: string, now = Date.now()): GameWorld {
  const temple = templeState();
  const today = dayKey(new Date(now));
  const days = Array.from({ length: DAYS }, (_, i) => addDays(today, -i));
  const h = healthState();
  const healthDays = h.personId === personId ? h.days : {};
  const meals = mealsState();
  const mealList = meals.personId === personId ? meals.meals : [];
  const health: GameWorld['health'] = {};
  const water: GameWorld['water'] = {};
  const food: GameWorld['food'] = {};
  for (const day of days) {
    const hd = healthDays[day];
    if (hd) health[day] = { ...(hd.steps !== undefined ? { steps: hd.steps } : {}), ...(hd.sleep ? { asleepMin: hd.sleep.asleepMin } : {}) };
    let targets: ReturnType<typeof targetsOn> | null = null;
    try {
      targets = targetsOn(personId, day, new Date(now));
    } catch {
      targets = null;
    }
    if (targets) {
      const ml = waterOn(hd?.waterMl, mealList, day);
      water[day] = { ...(ml !== undefined ? { ml } : {}), goal: targets.waterMl };
      food[day] = { kcal: dayTotals(mealList, day).kcal, logged: loggedDay(mealList, day, targets), target: targets.kcal };
    }
  }
  const items = temple.personId === personId ? temple.items : [];
  const mine = temple.personId === personId;
  const attributes = mine ? numbersOf(temple.days, temple.totals).attributes : null;
  return {
    ...(attributes ? { levels: Object.fromEntries(GAME_ATTRS.map((k) => [k, levelOf(attributes[k]).level])) } : {}),
    days: temple.personId === personId ? temple.days : {},
    items,
    journal: temple.personId === personId ? temple.journal : {},
    health,
    water,
    food,
  };
}
