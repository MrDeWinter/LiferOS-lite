import { GAME_ATTRS } from '../attrs';
import { attributeOfSub, isSubKey, type AttributeKey, type SubKey } from '../../temple/attributes';
import { addDays, dateOf, dayKey } from '../../temple/days';
import type { TempleDay, TempleEntry } from '../../temple/record';
import { hitOf, type Power } from '../powers';
import { habitsKeptOn, type LifeWorld } from '../strikeRules';
import { NO_TRAITS, SIGNATURE_AT, dayHits, daysInARow, goodNight, longRitual, type Traits } from '../traits';
import { CEILING, PLACES, isLegendaryId, type LegendaryId, type SetId } from './defs';
import { meetsNeed, propsOf, type Piece } from './piece';
import type { GearState } from './stash';

/**
 * What worn gear does: the properties of every worn piece added up within their ceilings, the sets worn and how many of
 * each, and the legendaries' powers, each working in its own moment. A raid keeps what was worn when (`GearLog`), so
 * each hit uses what was worn at its time. Pure.
 */

export interface GearBonus {
  /** Percent more from an attribute's or a sub-attribute's hits. */
  attr?: Partial<Record<AttributeKey, number>>;
  sub?: Partial<Record<SubKey, number>>;
  crit?: number;
  critDmg?: number;
  preview?: number;
  review?: number;
  habits?: number;
  rallyLess?: number;
  goodDay?: number;
  gold?: number;
  legendaries?: LegendaryId[];
  sets?: Partial<Record<SetId, number>>;
}

/** What was worn from when, for a raid (the newest few). */
export type GearLog = { at: number; b: GearBonus }[];

const add = (n: number | undefined, v: number) => (n ?? 0) + v;

/** The worn pieces that count: whole, and within the person's Temple levels. */
export function countingPieces(g: GearState, levels?: Partial<Record<AttributeKey, number>>): Piece[] {
  return PLACES.map((p) => g.worn[p]).filter((p): p is Piece => Boolean(p) && p!.d > 0 && meetsNeed(p!, levels));
}

/** All worn gear together, its numbers within their ceilings. */
export function bonusOf(g: GearState, levels?: Partial<Record<AttributeKey, number>>): GearBonus {
  const b: GearBonus = {};
  for (const piece of countingPieces(g, levels)) {
    for (const prop of propsOf(piece)) {
      const v = prop.value;
      switch (prop.id) {
        case 'attr':
          (b.attr ??= {})[prop.on as AttributeKey] = add(b.attr[prop.on as AttributeKey], v);
          break;
        case 'sub':
          if (isSubKey(prop.on)) (b.sub ??= {})[prop.on] = add(b.sub[prop.on], v);
          break;
        case 'wearSlower':
          // The piece's own: it wears slower (stash.ts), nothing for the others.
          break;
        default:
          b[prop.id] = add(b[prop.id] as number | undefined, v);
      }
    }
    if (piece.r === 'legendary' && isLegendaryId(piece.k)) b.legendaries = [...new Set([...(b.legendaries ?? []), piece.k])];
    if (piece.set) (b.sets ??= {})[piece.set] = add(b.sets[piece.set], 1);
  }
  if (b.crit !== undefined) b.crit = Math.min(CEILING.crit, b.crit);
  if (b.rallyLess !== undefined) b.rallyLess = Math.min(CEILING.rallyLess, b.rallyLess);
  return b;
}

export const hasSet = (b: GearBonus | undefined, set: SetId, n: number) => (b?.sets?.[set] ?? 0) >= n;
export const hasLegendary = (b: GearBonus | undefined, id: LegendaryId) => Boolean(b?.legendaries?.includes(id));

/** The gear worn at a moment (the latest entry at or before it; before the first, the first). */
export function bonusAt(log: GearLog | undefined, at: number): GearBonus {
  if (!log?.length) return {};
  let found = log[0];
  for (const e of log) if (e.at <= at) found = e;
  return found.b;
}

/** Notes what's worn from now in a raid's log, letting go of entries nothing will look at again. */
export function logGear(log: GearLog | undefined, b: GearBonus, at: number, processedAt: number): GearLog {
  const kept = (log ?? []).filter((e) => e.at < at);
  const lastBefore = kept.filter((e) => e.at <= processedAt).pop();
  const later = kept.filter((e) => e.at > processedAt);
  const out = [...(lastBefore ? [lastBefore] : []), ...later, { at, b }];
  return out.slice(-8);
}

// ---- Traits as gear changes them ------------------------------------------------------------------------------------

/** The traits with what the sets do to them (the Keeper, the Tidewarden and the Hoard). Rounded stays as it was. */
export function traitsWithGear(t: Traits, b: GearBonus | undefined): Traits {
  if (t === NO_TRAITS || !b?.sets) return t;
  const of = { ...t.of };
  if (hasSet(b, 'keeper', 2)) for (const k of GAME_ATTRS) of[k] = Math.max(1, of[k]);
  if (hasSet(b, 'keeper', 5)) for (const k of GAME_ATTRS) of[k] = 2;
  if (hasSet(b, 'tidewarden', 4)) of.vitality = of.spirit = 2;
  if (hasSet(b, 'hoard', 4)) of.dexterity = of.endurance = 2;
  return { of, signatures: GAME_ATTRS.filter((k) => of[k] >= SIGNATURE_AT), rounded: t.rounded };
}

// ---- A hit --------------------------------------------------------------------------------------------------------------

export interface HitWorld {
  days: Record<string, TempleDay>;
  power: Power;
  world: Pick<LifeWorld, 'items' | 'food'>;
  /** When the raid began. */
  startedAt: number;
}

/** The sub-attribute with most of an entry's XP that counts. */
function mainSub(entry: TempleEntry, power: Power): SubKey | null {
  let best: SubKey | null = null;
  let most = 0;
  for (const [sub, xp] of Object.entries(entry.xp)) {
    if (!isSubKey(sub) || !xp || (power.kind === 'attribute' && !power.subs.includes(sub))) continue;
    if (xp > most) {
      most = xp;
      best = sub;
    }
  }
  return best;
}

const hourOf = (iso: string) => new Date(iso).getHours();
const STEP_KINDS = new Set(['card-done', 'goal-step', 'quest-step']);
const MOVE_KINDS = new Set(['workout', 'training']);

/** Attributes with XP in the Power on a day, up to a moment. */
function attrsBy(days: Record<string, TempleDay>, power: Power, day: string, at: number): Set<AttributeKey> {
  const out = new Set<AttributeKey>();
  for (const [key, e] of Object.entries(days[day]?.entries ?? {})) {
    if (Date.parse(e.at) > at || hitOf(key, e, power) <= 0) continue;
    for (const [sub, xp] of Object.entries(e.xp)) if (isSubKey(sub) && xp && (power.kind !== 'attribute' || power.subs.includes(sub))) out.add(attributeOfSub(sub));
  }
  return out;
}

/** Deep focus kept clear on a day, as [start, end] windows. */
function focusWindows(days: Record<string, TempleDay>, day: string): [number, number][] {
  return Object.values(days[day]?.entries ?? {})
    .filter((e) => e.kind === 'deep-focus')
    .map((e) => {
      const end = Date.parse(e.at);
      return [end - (e.amount ?? 0) * 60_000, end] as [number, number];
    });
}

/** The Patient Oak's growth by a day: 3% for each day every habit was kept since the raid began, halved by a miss. */
function oakGrowth(w: HitWorld, day: string): number {
  let grown = 0;
  for (let d = dayKey(new Date(w.startedAt)); d < day; d = addDays(d, 1)) {
    const kept = habitsKeptOn(w.world.items, d);
    if (kept === true) grown = Math.min(30, grown + 3);
    else if (kept === false) grown /= 2;
  }
  return grown;
}

/** Days in a row up to a day with every habit kept (at most 15 looked at). */
function habitStreak(w: HitWorld, day: string): number {
  let n = 0;
  for (let d = day; n < 15 && habitsKeptOn(w.world.items, d) === true; d = addDays(d, -1)) n += 1;
  return n;
}

const withinCalories = (w: HitWorld, day: string) => {
  const f = w.world.food[day];
  return Boolean(f && f.logged && Math.abs(f.kcal - f.target) <= f.target * 0.1);
};

export interface GearHit {
  times: number;
  notes: string[];
  /** Mason's Grips: this hit is critical (every fifth). */
  critical?: boolean;
}

/**
 * What worn gear does to one hit: its properties (the hit's attribute and main sub-attribute, within the 60% ceiling),
 * then the sets' and legendaries' own multipliers on top. `nth` is the hit's number in the raid (for Mason's Grips),
 * `nthToday` its number among the day's hits (for the Mended Coat).
 */
export function gearHit(b: GearBonus, h: { entry: TempleEntry; day: string; at: number; attr: AttributeKey | null; nth: number; nthToday: number }, w: HitWorld): GearHit {
  const notes: string[] = [];
  const sub = mainSub(h.entry, w.power);
  const props = Math.min(CEILING.hit, (h.attr ? (b.attr?.[h.attr] ?? 0) : 0) + (sub ? (b.sub?.[sub] ?? 0) : 0));
  let times = 1 + props / 100;
  if (props > 0) notes.push('your gear');
  const more = (factor: number, why: string) => {
    if (factor === 1) return;
    times *= factor;
    notes.push(why);
  };
  const morning = hourOf(h.entry.at) < 9;
  if (hasSet(b, 'scholar', 2) && h.attr === 'knowledge') more(1.15, 'the Scholar');
  if (hasSet(b, 'long-road', 2) && h.attr === 'endurance') more(1.2, 'the Long Road');
  if (hasSet(b, 'early-riser', 3) && morning) more(1.2, 'the Early Riser');
  if (hasSet(b, 'long-road', 3)) more(1 + Math.min(30, 3 * Math.max(0, daysInARow(w.days, w.power, h.day) - 1)) / 100, 'the Long Road');
  if (hasSet(b, 'hoard', 3) && STEP_KINDS.has(h.entry.kind)) more(1.3, 'the Hoard');
  if (hasSet(b, 'keeper', 4) && attrsBy(w.days, w.power, h.day, h.at).size >= 5) more(1.2, 'the Temple Keeper');
  if (hasLegendary(b, 'first-light') && morning && MOVE_KINDS.has(h.entry.kind)) more(2, 'First Light');
  if (hasLegendary(b, 'patient-oak')) more(1 + oakGrowth(w, h.day) / 100, 'the Patient Oak');
  if (hasLegendary(b, 'crown-of-small-things') && STEP_KINDS.has(h.entry.kind)) more(1.5, 'the Crown of Small Things');
  if (hasLegendary(b, 'quiet-hood') && (h.entry.kind === 'deep-focus' || focusWindows(w.days, h.day).some(([a, z]) => h.at >= a && h.at <= z))) more(2, 'the Quiet Hood');
  if (hasLegendary(b, 'mended-coat') && h.nthToday <= 3 && h.day > dayKey(new Date(w.startedAt)) && dayHits(w.days, w.power, addDays(h.day, -1)) === 0) more(3, 'the Mended Coat');
  if (hasLegendary(b, 'iron-promise')) more(1 + Math.min(30, 2 * habitStreak(w, h.day)) / 100, 'the Iron Promise');
  if (hasLegendary(b, 'hearth-ring') && withinCalories(w, addDays(h.day, -1))) more(1.1, 'the Hearth Ring');
  return { times, notes: [...new Set(notes)], ...(hasLegendary(b, 'masons-grips') && h.nth % 5 === 0 ? { critical: true } : {}) };
}

/** How much harder a critical hit lands with gear (the usual half again, plus the gear's). */
export const critTimes = (b: GearBonus | undefined) => 1.5 + (b?.critDmg ?? 0) / 100;

// ---- A rally -------------------------------------------------------------------------------------------------------

/**
 * What worn gear does to one of the boss's rallies: the property within its ceiling, and the sets' and legendaries' own
 * softening on top.
 */
export function gearRallyTimes(b: GearBonus, day: string, w: { days: Record<string, TempleDay>; health: LifeWorld['health'] }): number {
  let times = 1 - Math.min(CEILING.rallyLess, b.rallyLess ?? 0) / 100;
  if (hasSet(b, 'quiet-path', 2)) times *= 0.9;
  if (hasSet(b, 'iron-vow', 2)) times *= 0.9;
  if (hasSet(b, 'keeper', 3)) times *= 0.8;
  if (hasSet(b, 'tidewarden', 3) && goodNight(w.health[day]?.asleepMin)) times *= 0.75;
  if (hasLegendary(b, 'stillwater') && Object.values(w.days[day]?.entries ?? {}).some((e) => e.kind === 'ritual')) times *= 0.5;
  return times;
}

// ---- Moments in a day: what the sets and legendaries do with life as it happens ----------------------------------------

export type GearMoment =
  /** The boss's next rally is this many percent weaker. */
  | { key: string; at: number; what: 'soften'; amount: number; why: string }
  /** A hit of a share of the usual day. */
  | { key: string; at: number; what: 'hit'; share: number; why: string }
  /** The boss's next rally fails. */
  | { key: string; at: number; what: 'ward'; why: string };

/**
 * The moments worn gear acts on between `from` and `to`, each under its own key so it counts once (the raid
 * marks it): the morning preview and evening review, a day with every habit kept, flashcards cleared, rituals, a good
 * night, the water goal, 10,000 steps, Deep focus kept clear and a day within calories. Each moment uses the gear worn
 * at its own time (`at`).
 */
export function gearMoments(log: GearLog | undefined, world: Pick<LifeWorld, 'items' | 'journal' | 'health' | 'water' | 'food'> & { days: Record<string, TempleDay> }, startedAt: number, to: number, marks: Record<string, number>): GearMoment[] {
  if (!log?.length) return [];
  const out: GearMoment[] = [];
  const push = (m: GearMoment) => {
    if (m.at < startedAt || m.at > to || marks[m.key]) return;
    out.push(m);
  };
  const first = dayKey(new Date(startedAt));
  const today = dayKey(new Date(to));
  const end = (d: string) => dateOf(addDays(d, 1)).getTime();
  for (let d = first; d <= today; d = addDays(d, 1)) {
    const j = world.journal[d];
    for (const part of ['morning', 'evening'] as const) {
      const done = j?.[part];
      if (!done) continue;
      const at = Date.parse(done.at);
      const b = bonusAt(log, at);
      const soften = (part === 'morning' ? (b.preview ?? 0) + (hasSet(b, 'early-riser', 2) ? 10 : 0) : (b.review ?? 0)) + (hasLegendary(b, 'ledger-of-days') ? 15 : 0);
      const word = part === 'morning' ? 'Your morning preview' : 'Your evening review';
      if (soften) push({ key: `g:${part}:${d}`, at, what: 'soften', amount: soften, why: word });
      if (hasLegendary(b, 'ledger-of-days')) push({ key: `g:ledger-${part}:${d}`, at, what: 'hit', share: 0.1, why: `${word} (the Ledger of Days)` });
    }
    if (d < today && habitsKeptOn(world.items, d) === true) {
      const at = end(d);
      const b = bonusAt(log, at);
      if (b.habits) push({ key: `g:habits:${d}`, at, what: 'soften', amount: b.habits, why: 'Every habit kept that day' });
      if (hasSet(b, 'iron-vow', 3)) push({ key: `g:vow:${d}`, at, what: 'ward', why: 'Every habit kept that day (the Iron Vow)' });
    }
    for (const [key, e] of Object.entries(world.days[d]?.entries ?? {})) {
      const at = Date.parse(e.at);
      if (!Number.isFinite(at)) continue;
      const b = bonusAt(log, at);
      if (key === 'cards:caught-up') {
        if (hasSet(b, 'scholar', 3)) push({ key: `g:scholar:${d}`, at, what: 'soften', amount: 15, why: 'The day’s flashcards cleared (the Scholar)' });
        if (hasLegendary(b, 'inkfall')) push({ key: `g:inkfall:${d}`, at, what: 'hit', share: 0.25, why: 'The day’s flashcards cleared (Inkfall)' });
      }
      if (e.kind === 'ritual') {
        if (hasSet(b, 'quiet-path', 3)) push({ key: `g:quiet:${d}:${key}`, at, what: 'soften', amount: 15, why: 'A ritual (the Quiet Path)' });
        if (hasLegendary(b, 'bellwether') && longRitual(e)) push({ key: `g:bell:${d}:${key}`, at, what: 'ward', why: 'A ritual rings Bellwether' });
      }
      if (e.kind === 'deep-focus' && hasSet(b, 'hoard', 4)) push({ key: `g:hoard:${d}:${key}`, at, what: 'hit', share: 0.25, why: 'Deep focus kept clear (the Hoard)' });
      if (e.kind === 'workout' && hasLegendary(b, 'ironwood-mail')) push({ key: `g:ironwood:${d}:${key}`, at, what: 'soften', amount: 5, why: 'A workout (Ironwood Mail)' });
    }
    // A good night, the morning after.
    if (goodNight(world.health[d]?.asleepMin)) {
      const at = dateOf(d).getTime() + 9 * 3_600_000;
      const b = bonusAt(log, at);
      if (hasSet(b, 'tidewarden', 2)) push({ key: `g:tide-sleep:${d}`, at, what: 'soften', amount: 15, why: 'A good night’s sleep (the Tidewarden)' });
      if (hasLegendary(b, 'night-lantern')) {
        push({ key: `g:lantern:${d}`, at, what: 'soften', amount: 20, why: 'A good night’s sleep (the Night Lantern)' });
        push({ key: `g:lantern-ward:${d}`, at, what: 'ward', why: 'A good night’s sleep (the Night Lantern)' });
      }
    }
    // The water goal and a day within calories, at the day's end; 10,000 steps as soon as they're there.
    if (d < today) {
      const at = end(d);
      const b = bonusAt(log, at);
      const water = world.water[d];
      if (hasSet(b, 'tidewarden', 3) && water && water.ml !== undefined && water.ml >= water.goal) push({ key: `g:water:${d}`, at, what: 'soften', amount: 10, why: 'The day’s water goal (the Tidewarden)' });
      const food = world.food[d];
      if (hasLegendary(b, 'hearth-ring') && food && food.logged && Math.abs(food.kcal - food.target) <= food.target * 0.1) push({ key: `g:hearth:${d}`, at, what: 'soften', amount: 10, why: 'A day within your calories (the Hearth Ring)' });
    }
    if ((world.health[d]?.steps ?? 0) >= 10_000) {
      const at = Math.min(to, end(d) - 60_000);
      if (hasLegendary(bonusAt(log, at), 'ten-thousand')) push({ key: `g:steps:${d}`, at, what: 'hit', share: 0.25, why: '10,000 steps (Ten Thousand)' });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** In words, the gear's line on a hit that used it. */
export const gearNotes = (notes: string[]) => notes.filter(Boolean);
