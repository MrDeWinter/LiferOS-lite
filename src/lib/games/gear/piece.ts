import { GAME_ATTRS, GAME_SUBS } from '../attrs';
import { ATTRIBUTES, attributeOf, isSubKey, subLabel, type AttributeKey, type SubKey } from '../../temple/attributes';
import { chance, hashText, pick } from '../rng';
import { KINDS, LEGENDARIES, PROPS, RARE_FIRST, RARE_SECOND, SET_PIECES, isLegendaryId, kindOf, legendaryOf, setOf, type KindDef, type PropId, type Rarity, type SetId } from './defs';

/**
 * A piece of gear: what it is, how rare, its item level, its seed and how worn. Kept small (about 80 characters):
 * everything else (its properties, name and need) is worked out again from those, the same on every device.
 */

export interface Piece {
  id: string;
  /** Its kind: a shared kind, a legendary, or a legendary set's piece. */
  k: string;
  r: Rarity;
  /** A set piece's set. */
  set?: SetId;
  /** Item level, 1 to 22. */
  il: number;
  /** Its own seed: its properties come from it. */
  s: string;
  /** Durability left. */
  d: number;
  /** When it was found. */
  at: number;
  /** Where it was found, in a few words ("The King Slime raid, Hard"). */
  src?: string;
  /** Reforged: how many times each property (by its place) was rolled again. */
  rf?: number[];
}

export interface Prop {
  id: PropId;
  value: number;
  /** An `attr` property's attribute, a `sub` property's sub-attribute. */
  on?: AttributeKey | SubKey;
  /** The kind's built-in property (never reforged). */
  builtIn?: boolean;
}

export const MAX_DURABILITY: Record<Rarity | 'set', number> = { common: 20, magic: 30, rare: 40, set: 40, legendary: 60 };
export const maxDurability = (p: Pick<Piece, 'r' | 'set'>) => (p.set && p.r !== 'legendary' ? MAX_DURABILITY.set : MAX_DURABILITY[p.r]);
/** A legendary set's piece is legendary in every way; a Magic or Rare set piece is its rarity with its set's bonus. */
export const isSetPiece = (p: Pick<Piece, 'set'>) => Boolean(p.set);
export const rarityWord = (p: Pick<Piece, 'r' | 'set'>) => (p.set ? (p.r === 'legendary' ? 'Legendary set' : `${p.r === 'magic' ? 'Magic' : 'Rare'} set`) : { common: 'Common', magic: 'Magic', rare: 'Rare', legendary: 'Legendary' }[p.r]);
/** What a piece's glow and frame are drawn as. */
export const glowOf = (p: Pick<Piece, 'r' | 'set'>): Rarity | 'set' => (p.set && p.r !== 'legendary' ? 'set' : p.r);

export const kindOfPiece = (p: Pick<Piece, 'k'>): KindDef => kindOf(p.k) ?? KINDS[0];

/** How many properties it rolls (beside its built-in one). */
function rolledCount(p: Piece): number {
  const c = chance(p.s, 'count');
  if (p.r === 'magic') return c < 0.5 ? 1 : 2;
  if (p.r === 'rare') return c < 0.5 ? 3 : 4;
  if (p.r === 'legendary') return c < 0.5 ? 2 : 3;
  return 0;
}

const SUBS: readonly SubKey[] = GAME_SUBS;

function rollOne(p: Piece, label: string, exclude: Set<PropId>): Prop {
  const pool = (Object.keys(PROPS) as PropId[]).filter((id) => !exclude.has(id));
  const total = pool.reduce((n, id) => n + PROPS[id].weight, 0);
  let x = chance(p.s, `${label}:which`) * total;
  let id = pool[0];
  for (const candidate of pool) {
    x -= PROPS[candidate].weight;
    if (x < 0) {
      id = candidate;
      break;
    }
  }
  return { id, ...valueOf(p, id, label, 1) };
}

function valueOf(p: Piece, id: PropId, label: string, times: number): { value: number; on?: AttributeKey | SubKey } {
  const roll = 0.6 + 0.4 * chance(p.s, `${label}:size`);
  const value = Math.max(1, Math.round(PROPS[id].max(p.il) * roll * times));
  if (id === 'attr') return { value, on: pick(GAME_ATTRS, p.s, `${label}:attr`) };
  if (id === 'sub') return { value, on: pick(SUBS, p.s, `${label}:sub`) };
  return { value };
}

/** Its properties: the kind's built-in one first, then the rolled ones (each reforge rolls its own again). */
export function propsOf(p: Piece): Prop[] {
  const kind = kindOfPiece(p);
  const builtIn: Prop = { id: kind.builtIn, builtIn: true, ...valueOf(p, kind.builtIn, 'built-in', kind.builtInTimes ?? 1) };
  // A weapon's built-in hits are its own attribute's.
  if (kind.builtIn === 'attr') builtIn.on = kind.main;
  if (kind.builtIn === 'sub') builtIn.on = pick(ATTRIBUTES.find((a) => a.key === kind.main)!.subs.map((s) => s.key), p.s, 'built-in:sub');
  const out: Prop[] = [builtIn];
  const used = new Set<PropId>(kind.builtIn === 'attr' || kind.builtIn === 'sub' ? [] : [kind.builtIn]);
  for (let i = 0; i < rolledCount(p); i++) {
    const label = `prop:${i}:${p.rf?.[i] ?? 0}`;
    const prop = rollOne(p, label, used);
    // Two of a kind add up as one would; what a moment of the day does is only rolled once.
    if (prop.id === 'preview' || prop.id === 'review' || prop.id === 'habits') used.add(prop.id);
    out.push(prop);
  }
  return out;
}

/** "12% more from Vitality hits", "8 more max HP", in LiferOS's own words. */
export function propText(prop: Prop): string {
  const v = prop.value;
  switch (prop.id) {
    case 'attr':
      return `${v}% more from ${attributeOf(prop.on as AttributeKey).label} hits`;
    case 'sub':
      return `${v}% more from ${isSubKey(prop.on) ? subLabel(prop.on).split(' · ')[1] : 'one part’s'} hits`;
    case 'crit':
      return `${v}% more critical chance`;
    case 'critDmg':
      return `Critical hits land ${v}% harder`;
    case 'preview':
      return `A morning preview makes the boss’s next rally ${v}% weaker`;
    case 'review':
      return `An evening review makes the boss’s next rally ${v}% weaker`;
    case 'habits':
      return `A day with every habit kept makes the boss’s next rally ${v}% weaker`;
    case 'rallyLess':
      return `The boss’s rallies heal ${v}% less`;
    case 'goodDay':
      return `A good day’s bonus hit lands ${v}% harder`;
    case 'gold':
      return `${v}% more gold for a win`;
    case 'wearSlower':
      return `Wears ${v}% slower`;
  }
}

/** Its name: a kind's, a legendary's, a set piece's, or a Rare piece's own two words. */
export function pieceName(p: Piece): string {
  const kind = kindOfPiece(p);
  if (p.r === 'legendary') return kind.name;
  if (p.set) return `${kind.name} of ${setOf(p.set).name.replace(/^The /, 'the ')}`;
  if (p.r === 'rare') return `${pick(RARE_FIRST, p.s, 'name:1')} ${pick(RARE_SECOND, p.s, 'name:2')}`;
  return kind.name;
}

/** The attribute and Temple level it needs to be worn: about a quarter of its item level, more for Rare and Legendary. */
export function needOf(p: Piece): { attr: AttributeKey; level: number } {
  const extra = p.r === 'legendary' ? 2 : p.r === 'rare' ? 1 : 0;
  return { attr: kindOfPiece(p).main, level: Math.max(1, Math.round(p.il / 4) + extra) };
}

export const meetsNeed = (p: Piece, levels: Partial<Record<AttributeKey, number>> | undefined) => !levels || (levels[needOf(p).attr] ?? 1) >= needOf(p).level;

/** Selling it: gold by rarity, more for a higher item level. */
export const SELL_GOLD: Record<Rarity | 'set', number> = { common: 5, magic: 15, rare: 40, set: 40, legendary: 100 };
export const sellPrice = (p: Piece) => Math.round(SELL_GOLD[glowOf(p)] * (1 + p.il / 20));

/** Salvaging it: shards by rarity. */
export const SALVAGE_SHARDS: Record<Rarity | 'set', number> = { common: 1, magic: 3, rare: 8, set: 8, legendary: 25 };

/** Mending it whole: gold by the points and the rarity, and shards for legendaries and set pieces. */
const MEND_RATE: Record<Rarity | 'set', number> = { common: 1, magic: 2, rare: 3, set: 3, legendary: 5 };
export function mendCost(p: Piece, points = maxDurability(p) - p.d): { gold: number; shards: number } {
  if (points <= 0) return { gold: 0, shards: 0 };
  return { gold: Math.ceil(points * MEND_RATE[glowOf(p)]), shards: p.set || p.r === 'legendary' ? Math.ceil(points / 4) : 0 };
}

/** Reforging one rolled property of a Magic or Rare piece: shards. */
export const reforgeCost = (p: Piece) => (p.r === 'magic' ? 5 : p.r === 'rare' ? 10 : 0);

/** Its wear in words, when it's low (the warnings at a quarter and a tenth). */
export function wearWord(p: Piece): 'worn' | 'nearly broken' | null {
  const share = p.d / maxDurability(p);
  if (share <= 0.1) return 'nearly broken';
  if (share <= 0.25) return 'worn';
  return null;
}

/** A piece's id, fixed by where it came from, so every device that works out the same drop gets the same piece. */
export const pieceId = (from: string) => `g${hashText(from).toString(36)}${hashText(`${from}#`).toString(36).slice(0, 3)}`;

/** A piece as saved: checked, never trusted. */
export function cleanPiece(v: unknown): Piece | null {
  const p = v as Partial<Piece> | null;
  if (!p || typeof p !== 'object' || typeof p.id !== 'string' || typeof p.k !== 'string' || !kindOf(p.k) || typeof p.s !== 'string') return null;
  const r: Rarity = p.r === 'magic' || p.r === 'rare' || p.r === 'legendary' ? p.r : 'common';
  if (isLegendaryId(p.k) !== (r === 'legendary' && !SET_PIECES.some((x) => x.id === p.k))) return null;
  const set = typeof p.set === 'string' && ['early-riser', 'scholar', 'quiet-path', 'iron-vow', 'long-road', 'keeper', 'tidewarden', 'hoard'].includes(p.set) ? (p.set as SetId) : undefined;
  const piece: Piece = {
    id: p.id.slice(0, 40),
    k: p.k,
    r,
    ...(set ? { set } : {}),
    il: Math.max(1, Math.min(22, Math.round(typeof p.il === 'number' ? p.il : 1))),
    s: p.s.slice(0, 40),
    d: 0,
    at: typeof p.at === 'number' ? p.at : 0,
    ...(typeof p.src === 'string' && p.src ? { src: p.src.slice(0, 60) } : {}),
    ...(Array.isArray(p.rf) && p.rf.length ? { rf: p.rf.slice(0, 4).map((n) => (typeof n === 'number' && n >= 0 ? Math.round(n) : 0)) } : {}),
  };
  piece.d = Math.max(0, Math.min(maxDurability(piece), Math.round(typeof p.d === 'number' ? p.d : maxDurability(piece))));
  return piece;
}

/** A legendary's power, if it has one (a legendary set piece's is its set's bonus). */
export const powerOf = (p: Piece) => (p.r === 'legendary' ? legendaryOf(p.k) : undefined);

export { LEGENDARIES };
