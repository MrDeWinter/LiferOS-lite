import type { Difficulty, EnemyId } from '../enemies';
import { chance, hashText, pick } from '../rng';
import { KINDS, LEGENDARIES, SETS, type Rarity, type SetId } from './defs';
import { maxDurability, pieceId, type Piece } from './piece';
import { ownedKeys, type GearState } from './stash';

/**
 * What a raid's boss drops when it's beaten. The odds are never shown in LiferOS. Every piece comes from the seed of the
 * raid, so every device works out the same pieces; the gear's own state (its pity, how many raids it has counted, which
 * set pieces it has) is read and changed here, once, when the win is worked out.
 */

/** Common, Magic, Rare, Legendary, in percent (legendaries only for what was played at Hell). */
export const ODDS: [number, number, number, number] = [0, 45, 50, 5];

/** How many pieces a boss drops (only on a win). */
export const DROP_COUNT = 4;

/** What a boss adds to a piece's item level. */
const BOSS_LEVELS = 2;

/** Item levels by the level it dropped at (before BOSS_LEVELS). */
export const ITEM_LEVELS: Record<Difficulty, [number, number]> = { gentle: [1, 5], easy: [4, 8], normal: [7, 12], hard: [11, 16], hell: [15, 20] };

/** A Magic or Rare piece is a set piece this often. */
export const SET_CHANCE = 0.05;
/** The pity timer: percentage points added to the legendary chance for each boss beaten without one. */
export const PITY_STEP = 0.25;
/** No legendaries in a person's first raids (the raid a drop is in has been counted by then: see `countRaid`). */
export const FIRST_RAIDS = 2;
/** Legendaries can drop: this raid is past the first few. */
export const pastFirstRaids = (gear: GearState) => gear.raids > FIRST_RAIDS;

export interface DropContext {
  /** What makes these pieces these: the raid and its win. */
  seed: string;
  level: Difficulty;
  /** The boss beaten, for which legendary set it may drop. */
  boss?: EnemyId;
  /** The share of the raid played at Hell (its legendary chance is the table's times this). */
  hellShare?: number;
  at: number;
  /** Where it came from, in words. */
  src: string;
}

/** The odds for this drop, after the first-raids gate, the pity timer and the raid's level. */
export function oddsFor(ctx: DropContext, gear: GearState): [number, number, number, number] {
  let [common, magic, rare, legendary] = ODDS;
  const hell = Math.max(0, Math.min(1, ctx.hellShare ?? 0));
  rare += legendary * (1 - hell);
  legendary *= hell;
  if (!pastFirstRaids(gear)) {
    rare += legendary;
    legendary = 0;
  } else if (legendary > 0 && gear.pity > 0) {
    // The pity's points come out of the rest, as they stand.
    const add = Math.min(gear.pity, 100 - legendary);
    const rest = common + magic + rare;
    common -= (common / rest) * add;
    magic -= (magic / rest) * add;
    rare -= (rare / rest) * add;
    legendary += add;
  }
  return [common, magic, rare, legendary];
}

function rarityFrom(odds: [number, number, number, number], roll: number): Rarity {
  let x = roll * 100;
  const order: Rarity[] = ['common', 'magic', 'rare', 'legendary'];
  for (let i = 0; i < 4; i++) {
    x -= odds[i];
    if (x < 0) return order[i];
  }
  return odds[3] > 0 ? 'legendary' : 'rare';
}

function itemLevel(ctx: DropContext, label: string): number {
  const [lo, hi] = ITEM_LEVELS[ctx.level];
  const depth = Math.min(1, 1 + (chance(ctx.seed, `${label}:il`) - 0.5) * 0.3);
  return Math.min(22, lo + Math.round((hi - lo) * depth) + BOSS_LEVELS);
}

/** The set pieces of a tier the person hasn't got (owned in the stash, worn or on the Found shelf). */
function missingSetPieces(gear: GearState, tier: 'magic' | 'rare' | 'legendary', set?: SetId): { set: SetId; k: string }[] {
  const owned = ownedKeys(gear);
  return SETS.filter((s) => s.tier === tier && (!set || s.id === set)).flatMap((s) => s.pieces.filter((k) => !owned.has(`${s.id}:${k}`)).map((k) => ({ set: s.id, k })));
}

/** Which legendary a boss's legendary is: its own set, the Temple Keeper, or a legendary of its own. */
function legendaryFor(ctx: DropContext, gear: GearState, label: string): { k: string; set?: SetId } {
  const unique = () => ({ k: pick(LEGENDARIES, ctx.seed, `${label}:legendary`).id });
  const own: SetId | null = ctx.boss === 'king-slime' ? 'tidewarden' : ctx.boss === 'goblin-king' ? 'hoard' : null;
  const roll = chance(ctx.seed, `${label}:which-legendary`);
  // King Slime and Goblin King: their own set 1 in 2, the Keeper 1 in 6, their own 1 in 3. Others: the Keeper 1 in 3.
  let want: SetId | null = own ? (roll < 1 / 2 ? own : roll < 2 / 3 ? 'keeper' : null) : roll < 1 / 3 ? 'keeper' : null;
  if (!want) return unique();
  let missing = missingSetPieces(gear, 'legendary', want);
  // A finished set's share goes to the boss's other set, if it has one.
  if (!missing.length && own) {
    want = want === own ? 'keeper' : own;
    missing = missingSetPieces(gear, 'legendary', want);
  }
  if (!missing.length) return unique();
  const p = pick(missing, ctx.seed, `${label}:set-piece`);
  return { k: p.k, set: p.set };
}

/** One piece. */
function rollPiece(ctx: DropContext, gear: GearState, i: number, odds: [number, number, number, number]): Piece {
  const label = `piece:${i}`;
  const r: Rarity = rarityFrom(odds, chance(ctx.seed, `${label}:rarity`));
  let k = pick(KINDS, ctx.seed, `${label}:kind`).id;
  let set: SetId | undefined;
  if (r === 'legendary') {
    const l = legendaryFor(ctx, gear, label);
    k = l.k;
    set = l.set;
  } else if ((r === 'magic' || r === 'rare') && chance(ctx.seed, `${label}:set`) < SET_CHANCE) {
    const missing = missingSetPieces(gear, r);
    if (missing.length) {
      const p = pick(missing, ctx.seed, `${label}:set-piece`);
      k = p.k;
      set = p.set;
    }
  }
  const s = (hashText(`${ctx.seed}:${label}`) >>> 0).toString(36);
  const piece: Piece = { id: pieceId(`${ctx.seed}:${label}`), k, r, ...(set ? { set } : {}), il: itemLevel(ctx, label), s, d: 0, at: ctx.at, src: ctx.src };
  piece.d = maxDurability(piece);
  return piece;
}

/**
 * What a win drops, and the gear's pity afterwards. Set pieces already dropped count as owned for the next piece of
 * the same win (so a boss never drops one piece twice).
 */
export function dropsFor(ctx: DropContext, gear: GearState): { pieces: Piece[]; pity: number } {
  const odds = oddsFor(ctx, gear);
  const pieces: Piece[] = [];
  let seen: GearState = gear;
  for (let i = 0; i < DROP_COUNT; i++) {
    const piece = rollPiece(ctx, seen, i, odds);
    pieces.push(piece);
    seen = { ...seen, found: [...seen.found, piece] };
  }
  let pity = gear.pity;
  if (pastFirstRaids(gear)) pity = pieces.some((p) => p.r === 'legendary') ? 0 : pity + PITY_STEP;
  if (pieces.some((p) => p.r === 'legendary')) pity = 0;
  return { pieces, pity };
}
