import type { AttributeKey } from '../temple/attributes';
import type { TempleDay } from '../temple/record';
import { DIFFICULTIES, difficultyOf, type Difficulty, type EnemyId } from './enemies';
import type { Rarity, SetId } from './gear/defs';
import { pieceName, type Piece } from './gear/piece';
import type { LifeRuleId, LifeWorld } from './strikeRules';
import { NO_TRAITS, type HitTag, type TempleLevels, type Traits } from './traits';

/**
 * What the Boss Raid and the Foot Race share besides the rules in common.ts: what they read, the moments kept for the
 * replay, and how a win is paid by the levels it was played at. Pure.
 */

/** What a game reads besides its own state (world.ts gathers it; tests give it). */
export interface GameWorld extends LifeWorld {
  days: Record<string, TempleDay>;
  /** The Temple's attributes' levels, for the traits (none: everyone at ×1). */
  levels?: Partial<TempleLevels>;
}

/** The boss's side of a moment: its HP before and after. */
export interface FeedFoe {
  enemy: EnemyId;
  maxHp: number;
  hp: [number, number];
}

/**
 * One thing that happened, kept for the replay: when the person comes back, everything since they last looked plays
 * again in order (what they did hitting the boss, what made it rally), with its HP before and after.
 */
export interface FeedEvent {
  seq: number;
  at: number;
  /** A boss `rally`s when a miss heals it, and `escape`s when the week runs out. */
  kind: 'hit' | 'won' | 'note' | 'rally' | 'escaped' | 'drop' | 'broke';
  /** Who acted: "You", "The Hobgoblin". */
  who: string;
  /** What they did: "hit", "rallies". */
  verb: string;
  /** Why: what the person did, or what made the boss rally. */
  cause: string;
  amount?: number;
  critical?: boolean;
  /** A hit's attribute, and whether it struck the boss's weak spot or one it resists. */
  attr?: AttributeKey;
  tag?: HitTag;
  /** A piece of gear that dropped, wore down or broke. */
  piece?: FeedPiece;
  foe?: FeedFoe;
}

/** A piece of gear as the feed names it. */
export interface FeedPiece {
  id: string;
  k: string;
  r: Rarity;
  set?: SetId;
  name: string;
}

export const feedPiece = (p: Piece): FeedPiece => ({ id: p.id, k: p.k, r: p.r, ...(p.set ? { set: p.set } : {}), name: pieceName(p) });

export interface Struck {
  at: number;
  /** What it cost (0: a miss that was already there when the game began, or one that was held back). */
  dmg: number;
  day: string;
  rule: LifeRuleId | 'onpoint';
  undone?: boolean;
}

/** A game's traits (none for one started before the Temple was read, which plays without them). */
export const traitsKept = (game: { traits?: Traits }): Traits => game.traits ?? NO_TRAITS;

/** Marks of days before `from` are let go (a mark's day is its second part). */
export function forgetMarks(marks: Record<string, number>, from: string) {
  for (const key of Object.keys(marks)) {
    const day = key.split(':')[1];
    if (/^\d{4}-\d{2}-\d{2}$/.test(day) && day < from) delete marks[key];
  }
}

// ---- What a win pays, by the levels it was played at ----------------------------------------------------------------

export interface LevelShare {
  level: Difficulty;
  /** Its share of the game, 0 to 1. */
  share: number;
  ms: number;
}

/** What a game keeps of its levels. */
export interface Leveled {
  difficulty: Difficulty;
  startedAt: number;
  levels?: { level: Difficulty; from: number }[];
  ended?: { at: number };
}

/** How much of the game was played at each level, by time: from each switch to the next, and the last up to `at` (its end, or now). */
export function levelShares(game: Leveled, at = game.ended?.at ?? Date.now()): LevelShare[] {
  const levels = game.levels?.length ? game.levels : [{ level: game.difficulty, from: game.startedAt }];
  const end = Math.max(at, levels[levels.length - 1].from);
  const ms = new Map<Difficulty, number>();
  levels.forEach((l, i) => {
    const to = i + 1 < levels.length ? levels[i + 1].from : end;
    ms.set(l.level, (ms.get(l.level) ?? 0) + Math.max(0, to - l.from));
  });
  const total = [...ms.values()].reduce((a, b) => a + b, 0);
  if (total <= 0) return [{ level: game.difficulty, share: 1, ms: 0 }];
  return DIFFICULTIES.filter((d) => ms.get(d.id)).map((d) => ({ level: d.id, share: ms.get(d.id)! / total, ms: ms.get(d.id)! }));
}

/** A number blended by the shares: 70% Normal and 30% Hell gives 0.7 × Normal's + 0.3 × Hell's. */
export const blend = (shares: LevelShare[], f: (level: Difficulty) => number) => shares.reduce((n, s) => n + s.share * f(s.level), 0);

/** Parts in whole numbers that add up to `total` exactly (largest remainders get the leftovers). */
export function wholeParts(values: number[], total: number): number[] {
  const out = values.map((v) => Math.floor(v));
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = values.map((v, i) => ({ i, rest: v - out[i] })).sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (const o of order) if (left-- > 0) out[o.i] += 1;
  return out;
}

/** Each level's share in whole percents that add up to 100. */
export const sharePercents = (shares: LevelShare[]) => wholeParts(shares.map((s) => s.share * 100), 100);

/** "Normal 70%, Hell 30%". */
export function sharesText(shares: LevelShare[]): string {
  if (shares.length === 1) return difficultyOf(shares[0].level).label;
  const pct = sharePercents(shares);
  return shares.map((s, i) => `${difficultyOf(s.level).label} ${pct[i]}%`).join(', ');
}

/** The level a game was mostly played at (for its line in the best runs). */
export const rewardLevel = (game: Leveled): Difficulty => [...levelShares(game)].sort((a, b) => b.share - a.share)[0].level;
