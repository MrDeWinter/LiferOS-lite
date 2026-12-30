import { attributeOf, attributeOfSub, isSubKey, type AttributeKey } from '../temple/attributes';
import { GAME_ATTRS, isGameAttr, type GameAttr } from './attrs';
import { addDays } from '../temple/days';
import type { TempleDay, TempleEntry } from '../temple/record';
import { CRITICAL, hitOf, isCritical, type Power } from './powers';
import { chance, shuffled } from './rng';

/**
 * The Temple's traits in the Boss Raid: traits, not raw power. The boss is sized to the person's own pace, so a stat
 * that only added damage would cancel out; instead each attribute gives a trait whose strength is that attribute's level
 * against the person's own average across the five, so everyone gets the same total and the shape of their Temple
 * decides how they fight. Every hit also carries its attribute, and every boss is weak to one and resists another. Pure.
 */

export type TempleLevels = Record<GameAttr, number>;

export interface Traits {
  /** Each attribute's strength: its level against the person's own average, from ×0.5 to ×2. */
  of: Record<GameAttr, number>;
  /** Attributes at ×1.5 or more: each gives its signature. */
  signatures: GameAttr[];
  /** An even Temple (no attribute over ×1.2): Rounded, in place of a signature. */
  rounded: boolean;
}

export const TRAIT_MIN = 0.5;
export const TRAIT_MAX = 2;
export const SIGNATURE_AT = 1.5;
export const ROUNDED_UNDER = 1.2;

/** At ×1, before the strength. */
const HARDY_GOOD_DAY = 0.1;
const INSIGHT_WEAK = 0.1;
const CALM = 0.1;
const PRECISE = 0.1;
const MOMENTUM_DAY = 0.02;
const MOMENTUM_DAYS = 5;

/** A hit on the boss's weakness, and one it resists. */
export const WEAK = 1.25;
export const RESISTED = 0.75;

/** Minutes of a ritual that bring Spirit's signature. */
export const RITUAL_MINUTES = 10;
/** Endurance's signature: a comeback hit. */
export const COMEBACK = 3;
/** Vitality's signature and Rounded hit for these shares of the boss's health. */
export const RAID_SLEEP_SHARE = 0.01;
export const RAID_ROUNDED_SHARE = 0.02;
/** Knowledge's signature widens the boss's weakness. */
export const RAID_INSIGHT_EXTRA = 0.15;

const round2 = (n: number) => Math.round(n * 100) / 100;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Everyone at ×1 (for words about a strength). */
export const NEUTRAL_TRAITS: Traits = { of: { vitality: 1, knowledge: 1, spirit: 1, dexterity: 1, endurance: 1 }, signatures: [], rounded: false };

/**
 * No traits at all: a raid started before the Temple was read. Every trait is 0, so nothing changes how it plays (and
 * the boss's weakness stays out of it too: see `againstWeakness`'s callers).
 */
export const NO_TRAITS: Traits = { of: { vitality: 0, knowledge: 0, spirit: 0, dexterity: 0, endurance: 0 }, signatures: [], rounded: false };

/** The traits from the attributes' levels, read when a raid starts and kept as they were for it. */
export function traitsOf(levels: Partial<TempleLevels>): Traits {
  const lv = GAME_ATTRS.map((k) => Math.max(1, Math.round(levels[k] ?? 1)));
  const average = lv.reduce((a, b) => a + b, 0) / lv.length;
  const of = Object.fromEntries(GAME_ATTRS.map((k, i) => [k, round2(clamp(lv[i] / average, TRAIT_MIN, TRAIT_MAX))])) as Record<GameAttr, number>;
  const signatures = GAME_ATTRS.filter((k) => of[k] >= SIGNATURE_AT);
  const rounded = GAME_ATTRS.every((k) => of[k] <= ROUNDED_UNDER);
  return { of, signatures, rounded };
}

export function cleanTraits(value: unknown): Traits | undefined {
  const t = value as Partial<Traits> | null;
  if (!t || typeof t !== 'object' || !t.of || typeof t.of !== 'object') return undefined;
  const of = Object.fromEntries(GAME_ATTRS.map((k) => [k, clamp(typeof t.of![k] === 'number' && Number.isFinite(t.of![k]) ? t.of![k] : 1, TRAIT_MIN, TRAIT_MAX)])) as Record<GameAttr, number>;
  return { of, signatures: GAME_ATTRS.filter((k) => of[k] >= SIGNATURE_AT), rounded: GAME_ATTRS.every((k) => of[k] <= ROUNDED_UNDER) };
}

export const has = (t: Traits, attr: AttributeKey) => isGameAttr(attr) && t.signatures.includes(attr);

// ---- What each trait does ----------------------------------------------------------------------------------------

/** A good day's bonus hit, with Hardy. */
export const goodDayTimes = (t: Traits) => 1 + HARDY_GOOD_DAY * t.of.vitality;
/** A hit on the boss's weakness, with Insight (and Knowledge's signature). */
export const weakTimes = (t: Traits) => WEAK + INSIGHT_WEAK * t.of.knowledge + (has(t, 'knowledge') ? RAID_INSIGHT_EXTRA : 0);
/** The boss's rallies, with Calm. */
export const calmTimes = (t: Traits) => Math.max(0.5, 1 - CALM * t.of.spirit);
/** The chance a hit is critical, with Precise. */
export const critChance = (t: Traits) => PRECISE * t.of.dexterity;
/** Each day in a row with a hit (up to five), with Momentum. */
export const momentumTimes = (t: Traits, inARow: number) => 1 + MOMENTUM_DAY * t.of.endurance * Math.min(MOMENTUM_DAYS, Math.max(0, inARow - 1));

const pct = (n: number) => `${Math.round(n * 100)}%`;
const times = (n: number) => `×${n.toFixed(n % 1 === 0 ? 0 : 2).replace(/0$/, '')}`;

export interface TraitInfo {
  attr: GameAttr;
  name: string;
  /** What it does at this strength. */
  says: (s: number) => string;
  signature: string;
}

export const TRAITS: Record<GameAttr, TraitInfo> = {
  vitality: {
    attr: 'vitality',
    name: 'Hardy',
    says: (s) => `A good day’s bonus hit lands ${pct(HARDY_GOOD_DAY * s)} harder.`,
    signature: `A night of 7 to 9 hours’ sleep hits the boss for ${pct(RAID_SLEEP_SHARE)} of its health.`,
  },
  knowledge: {
    attr: 'knowledge',
    name: 'Insight',
    says: (s) => `Hits on the boss’s weak spot land ${pct(INSIGHT_WEAK * s)} harder still.`,
    signature: `Hits on the boss’s weak spot land ${pct(RAID_INSIGHT_EXTRA)} harder again.`,
  },
  spirit: {
    attr: 'spirit',
    name: 'Calm',
    says: (s) => `The boss’s rallies heal ${pct(1 - calmTimes({ ...NEUTRAL_TRAITS, of: { ...NEUTRAL_TRAITS.of, spirit: s } }))} less.`,
    signature: `A ritual of ${RITUAL_MINUTES} minutes or more makes the boss’s next rally fail.`,
  },
  dexterity: {
    attr: 'dexterity',
    name: 'Precise',
    says: (s) => `${pct(PRECISE * s)} of your hits are critical (half again as hard).`,
    signature: 'A Deep focus session kept clear is always a critical hit.',
  },
  endurance: {
    attr: 'endurance',
    name: 'Momentum',
    says: (s) => `Each day in a row with a hit adds ${pct(MOMENTUM_DAY * s)} to every hit, up to ${pct(MOMENTUM_DAY * s * MOMENTUM_DAYS)}.`,
    signature: `The first hit after a day without one (a comeback) lands ${COMEBACK} times as hard.`,
  },
};

export const ROUNDED = {
  name: 'Rounded',
  says: `A day with hits from three or more attributes hits the boss for ${pct(RAID_ROUNDED_SHARE)} of its health.`,
};

/** "×1.3" */
export const strengthText = (s: number) => times(s);

export interface TraitLine {
  attr: AttributeKey;
  name: string;
  strength: number;
  /** "Hardy ×1.3 · Vitality" */
  title: string;
  says: string;
  signature?: string;
}

/** The traits in plain words, strongest first. */
export function traitLines(t: Traits): TraitLine[] {
  return [...GAME_ATTRS]
    .sort((a, b) => t.of[b] - t.of[a] || GAME_ATTRS.indexOf(a) - GAME_ATTRS.indexOf(b))
    .map((attr) => {
      const info = TRAITS[attr];
      const s = t.of[attr];
      return {
        attr,
        name: info.name,
        strength: s,
        title: `${info.name} ${times(s)} · ${attributeOf(attr).label}`,
        says: info.says(s),
        ...(has(t, attr) ? { signature: info.signature } : {}),
      };
    });
}

/** One line on the whole: "Your Temple is even: Rounded" or "Your strongest: Calm ×1.6, with its signature". */
export function traitsSummary(t: Traits): string {
  if (t.rounded) return 'Your Temple is even, so every trait is steady and you’re Rounded.';
  const top = traitLines(t)[0];
  const sigs = t.signatures.map((a) => TRAITS[a].name);
  return `Your strongest is ${top.name} ${times(top.strength)}${sigs.length ? `, with ${sigs.length === 1 ? `its signature` : `the signatures of ${sigs.join(' and ')}`}` : ''}.`;
}

// ---- Each hit's attribute, and the boss's weakness ----------------------------------------------------------------

/** The attribute a hit belongs to: the one with most of the entry's XP that the Power counts (null: none). */
export function attributeOfHit(entry: TempleEntry, power: Power): AttributeKey | null {
  const by = new Map<AttributeKey, number>();
  for (const [sub, xp] of Object.entries(entry.xp)) {
    if (!isSubKey(sub) || !xp) continue;
    if (power.kind === 'attribute' && !power.subs.includes(sub)) continue;
    by.set(attributeOfSub(sub), (by.get(attributeOfSub(sub)) ?? 0) + xp);
  }
  let best: AttributeKey | null = null;
  for (const k of GAME_ATTRS) if ((by.get(k) ?? 0) > (best ? (by.get(best) ?? 0) : 0)) best = k;
  return best;
}

export interface Weakness {
  weak: AttributeKey;
  resists: AttributeKey;
}

/** Two different attributes fixed by a seed. */
function weaknessFrom(seed: string, label: string): Weakness {
  const [weak, resists] = shuffled(GAME_ATTRS, seed, label);
  return { weak, resists };
}

/** The raid boss's weakness: by the week, the same for everyone. */
export function raidWeakness(now: number): Weakness {
  const week = Math.floor((now / 3_600_000 / 24 + 3) / 7);
  return weaknessFrom('raid-week', String(week));
}

export function cleanWeakness(value: unknown): Weakness | undefined {
  const w = value as Partial<Weakness> | null;
  if (!w || typeof w !== 'object' || !isGameAttr(w.weak) || !isGameAttr(w.resists) || w.weak === w.resists) return undefined;
  return { weak: w.weak as AttributeKey, resists: w.resists as AttributeKey };
}

/** "Weak to Knowledge · resists Vitality" */
export const weaknessText = (w: Weakness) => `Weak to ${attributeOf(w.weak).label} · resists ${attributeOf(w.resists).label}`;

export type HitTag = 'weak' | 'resisted';

/** How a hit of this attribute lands on a boss with this weakness. */
export function againstWeakness(attr: AttributeKey | null | undefined, w: Weakness | null, t: Traits): { times: number; tag?: HitTag } {
  if (!attr || !w) return { times: 1 };
  if (attr === w.weak) return { times: weakTimes(t), tag: 'weak' };
  if (attr === w.resists) return { times: RESISTED, tag: 'resisted' };
  return { times: 1 };
}

export const tagWords = (tag: HitTag | undefined) => (tag === 'weak' ? 'its weak spot' : tag === 'resisted' ? 'it resists' : '');

// ---- A hit's own extras: critical, momentum, a comeback -------------------------------------------------------------

/** XP in the Power on a day. */
export const dayHits = (days: Record<string, TempleDay>, power: Power, day: string) => Object.entries(days[day]?.entries ?? {}).reduce((n, [k, e]) => n + hitOf(k, e, power), 0);

/** Days in a row up to and including `day` with XP in the Power (at most six looked at). */
export function daysInARow(days: Record<string, TempleDay>, power: Power, day: string): number {
  let n = 0;
  for (let d = day; n < MOMENTUM_DAYS + 1 && dayHits(days, power, d) > 0; d = addDays(d, -1)) n += 1;
  return n;
}

/** A comeback day: nothing in the Power the day before, and something in the week before that. */
export function comebackDay(days: Record<string, TempleDay>, power: Power, day: string): boolean {
  if (dayHits(days, power, addDays(day, -1)) > 0) return false;
  for (let i = 2; i <= 8; i++) if (dayHits(days, power, addDays(day, -i)) > 0) return true;
  return false;
}

export interface RawHit {
  day: string;
  key: string;
  entry: TempleEntry;
  /** The XP it hits for (what it grew by). */
  xp: number;
  /** The day's first hit the game sees. */
  first: boolean;
}

export interface ShapedHit {
  amount: number;
  critical: boolean;
  attr: AttributeKey | null;
  /** What the traits did, in a few words ("Momentum", "a comeback"). */
  notes: string[];
}

/**
 * A hit with the traits that belong to it alone: Precise's critical (fixed by the seed), Dexterity's signature, Momentum,
 * and Endurance's comeback. The boss's weakness is applied where the hit lands.
 * `critical` is decided here, but its ×1.5 is left to the raid, since gear changes it.
 */
export function shapeHit(raw: RawHit, ctx: { traits: Traits; days: Record<string, TempleDay>; power: Power; seed: string }): ShapedHit {
  const { traits, days, power, seed } = ctx;
  const notes: string[] = [];
  let critical = isCritical(raw.entry, power);
  if (!critical && has(traits, 'dexterity') && raw.entry.kind === 'deep-focus') {
    critical = true;
    notes.push('Precise’s signature');
  }
  if (!critical && chance(seed, `crit:${raw.day}:${raw.key}:${raw.xp}`) < critChance(traits)) {
    critical = true;
    notes.push('Precise');
  }
  let amount = raw.xp * momentumTimes(traits, daysInARow(days, power, raw.day));
  if (momentumTimes(traits, daysInARow(days, power, raw.day)) > 1) notes.push('Momentum');
  if (raw.first && has(traits, 'endurance') && comebackDay(days, power, raw.day)) {
    amount *= COMEBACK;
    notes.push('a comeback');
  }
  return { amount, critical, attr: attributeOfHit(raw.entry, power), notes };
}

/** A ritual long enough for Spirit's signature. */
export const longRitual = (entry: TempleEntry) => entry.kind === 'ritual' && (entry.amount ?? 0) >= RITUAL_MINUTES;

/** A night of 7 to 9 hours' sleep (minutes asleep). */
export const goodNight = (asleepMin: number | undefined) => asleepMin !== undefined && asleepMin >= 7 * 60 && asleepMin <= 9 * 60;

/** Attributes hit on a day, kept as bits (vitality 1, knowledge 2, …). */
export const attrBit = (attr: AttributeKey) => (isGameAttr(attr) ? 1 << GAME_ATTRS.indexOf(attr) : 0);
export const bitsCount = (bits: number) => GAME_ATTRS.filter((k) => bits & attrBit(k)).length;

export { CRITICAL };
