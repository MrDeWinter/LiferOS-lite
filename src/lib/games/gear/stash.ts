import { chance } from '../rng';
import { ARMOUR, JEWELLERY, PLACES, placesFor, slotOfPlace, type Place } from './defs';
import { SALVAGE_SHARDS, cleanPiece, glowOf, kindOfPiece, maxDurability, mendCost, propsOf, reforgeCost, sellPrice, type Piece } from './piece';

/**
 * The person's gear: what they wear, the stash of 40, the Found shelf for when it's full (10 pieces for 7 days), their
 * shards, and what the drops remember (the pity timer, never shown, and the raids counted for the first-raids gate).
 * Pure.
 */

export interface GearState {
  worn: Partial<Record<Place, Piece>>;
  stash: Piece[];
  found: Piece[];
  shards: number;
  /** Percentage points added to the legendary chance (never shown). */
  pity: number;
  /** Raids counted toward the first-raids gate. */
  raids: number;
  /** The raids already counted (the newest few). */
  counted: string[];
}

export const STASH_SIZE = 40;
export const FOUND_SIZE = 10;
export const FOUND_DAYS = 7;
const DAY = 86_400_000;

export const NEW_GEAR: GearState = { worn: {}, stash: [], found: [], shards: 0, pity: 0, raids: 0, counted: [] };

export const allPieces = (g: GearState): Piece[] => [...PLACES.map((p) => g.worn[p]).filter((p): p is Piece => Boolean(p)), ...g.stash, ...g.found];
export const findPiece = (g: GearState, id: string) => allPieces(g).find((p) => p.id === id);
/** Set pieces the person has, as `<set>:<kind>`. */
export const ownedKeys = (g: GearState) => new Set(allPieces(g).filter((p) => p.set).map((p) => `${p.set}:${p.k}`));
export const placeOf = (g: GearState, id: string): Place | null => PLACES.find((p) => g.worn[p]?.id === id) ?? null;

/** New pieces go into the stash, or onto the Found shelf when it's full; a piece already there isn't added again. */
export function addPieces(g: GearState, pieces: Piece[]): GearState {
  const have = new Set(allPieces(g).map((p) => p.id));
  const stash = [...g.stash];
  const found = [...g.found];
  for (const p of pieces) {
    if (have.has(p.id)) continue;
    have.add(p.id);
    if (stash.length < STASH_SIZE) stash.push(p);
    else found.push(p);
  }
  return { ...g, stash, found: found.slice(-FOUND_SIZE) };
}

/** The Found shelf lets go of what waited more than 7 days, and moves what fits into the stash. */
export function tidy(g: GearState, now: number): GearState {
  const found = g.found.filter((p) => now - p.at < FOUND_DAYS * DAY);
  const room = Math.max(0, STASH_SIZE - g.stash.length);
  return { ...g, stash: [...g.stash, ...found.slice(0, room)], found: found.slice(room) };
}

/** Counts a raid toward the first-raids gate, once. */
export function countRaid(g: GearState, id: string): GearState {
  if (g.counted.includes(id)) return g;
  return { ...g, raids: g.raids + 1, counted: [...g.counted, id].slice(-12) };
}

const without = (list: Piece[], id: string) => list.filter((p) => p.id !== id);

/** Takes a piece out of wherever it is (worn, the stash, the shelf). */
function take(g: GearState, id: string): { g: GearState; piece: Piece | null } {
  const place = placeOf(g, id);
  if (place) {
    const worn = { ...g.worn };
    const piece = worn[place]!;
    delete worn[place];
    return { g: { ...g, worn }, piece };
  }
  const piece = g.stash.find((p) => p.id === id) ?? g.found.find((p) => p.id === id) ?? null;
  return { g: { ...g, stash: without(g.stash, id), found: without(g.found, id) }, piece };
}

/** Where a piece goes when put on: its slot (a ring: the empty ring place, else the first). */
export function placeFor(g: GearState, piece: Piece, prefer?: Place): Place {
  const places = placesFor(kindOfPiece(piece).slot);
  if (prefer && places.includes(prefer)) return prefer;
  return places.find((p) => !g.worn[p]) ?? places[0];
}

/** Puts a piece on; what was worn there goes back into the stash (or onto the shelf when it's full). */
export function putOn(g: GearState, id: string, prefer?: Place): GearState {
  const { g: out, piece } = take(g, id);
  if (!piece || piece.d <= 0) return g;
  const place = placeFor(out, piece, prefer);
  const before = out.worn[place];
  const next: GearState = { ...out, worn: { ...out.worn, [place]: piece } };
  return before ? addPieces(next, [before]) : next;
}

/** Takes a worn piece off, into the stash (only when there's room). */
export function takeOff(g: GearState, place: Place): GearState {
  const piece = g.worn[place];
  if (!piece || g.stash.length >= STASH_SIZE) return g;
  const worn = { ...g.worn };
  delete worn[place];
  return { ...g, worn, stash: [...g.stash, piece] };
}

/** Breaks a piece into shards. */
export function salvage(g: GearState, id: string): { gear: GearState; shards: number } {
  const { g: out, piece } = take(g, id);
  if (!piece) return { gear: g, shards: 0 };
  const shards = SALVAGE_SHARDS[glowOf(piece)];
  return { gear: { ...out, shards: out.shards + shards }, shards };
}

/** Sells a piece: the gold it brings. */
export function sell(g: GearState, id: string): { gear: GearState; gold: number } {
  const { g: out, piece } = take(g, id);
  if (!piece) return { gear: g, gold: 0 };
  return { gear: out, gold: sellPrice(piece) };
}

function replace(g: GearState, piece: Piece): GearState {
  const place = placeOf(g, piece.id);
  if (place) return { ...g, worn: { ...g.worn, [place]: piece } };
  return { ...g, stash: g.stash.map((p) => (p.id === piece.id ? piece : p)), found: g.found.map((p) => (p.id === piece.id ? piece : p)) };
}

/** Mends a piece whole, if the person has the gold (and the shards): what it cost. */
export function mend(g: GearState, id: string, gold: number): { gear: GearState; cost: { gold: number; shards: number } } | null {
  const piece = findPiece(g, id);
  if (!piece || piece.d >= maxDurability(piece)) return null;
  const cost = mendCost(piece);
  if (cost.gold > gold || cost.shards > g.shards) return null;
  return { gear: { ...replace(g, { ...piece, d: maxDurability(piece) }), shards: g.shards - cost.shards }, cost };
}

/** Reforges one rolled property (its place among them, the built-in one never): chance rolls a new one. */
export function reforge(g: GearState, id: string, index: number): GearState | null {
  const piece = findPiece(g, id);
  if (!piece || (piece.r !== 'magic' && piece.r !== 'rare') || g.shards < reforgeCost(piece)) return null;
  const rolled = propsOf(piece).length - 1;
  if (index < 0 || index >= rolled) return null;
  const rf = Array.from({ length: rolled }, (_, i) => piece.rf?.[i] ?? 0);
  rf[index] += 1;
  return { ...replace(g, { ...piece, rf }), shards: g.shards - reforgeCost(piece) };
}

// ---- Wear ---------------------------------------------------------------------------------------------------------

export interface WearNote {
  piece: Piece;
  /** It crossed a quarter or a tenth, or broke. */
  what: 'worn' | 'nearly broken' | 'broke';
}

/** Wears one worn piece down; a piece that reaches 0 breaks and is gone. */
function wearPiece(g: GearState, place: Place, points: number, seed: string, label: string, notes: WearNote[]): GearState {
  const piece = g.worn[place];
  if (!piece || JEWELLERY.includes(slotOfPlace(place)) || piece.k === 'ten-thousand') return g;
  const slower = propsOf(piece).filter((p) => p.id === 'wearSlower').reduce((n, p) => n + p.value, 0);
  let lost = 0;
  for (let i = 0; i < points; i++) if (chance(seed, `${label}:slow:${i}`) >= slower / 100) lost += 1;
  if (!lost) return g;
  const max = maxDurability(piece);
  const d = Math.max(0, piece.d - lost);
  const crossed = (share: number) => piece.d / max > share && d / max <= share;
  if (d <= 0) {
    const worn = { ...g.worn };
    delete worn[place];
    notes.push({ piece, what: 'broke' });
    return { ...g, worn };
  }
  if (crossed(0.1)) notes.push({ piece: { ...piece, d }, what: 'nearly broken' });
  else if (crossed(0.25)) notes.push({ piece: { ...piece, d }, what: 'worn' });
  return { ...g, worn: { ...g.worn, [place]: { ...piece, d } } };
}

/** The weapon wears: once a raid day with a hit. */
export const wearWeapon = (g: GearState, points: number, seed: string, label: string, notes: WearNote[]) => wearPiece(g, 'weapon', points, seed, label, notes);

/** A rally wears one worn piece of armour (or the off-hand), picked by the seed. */
export function wearArmour(g: GearState, seed: string, label: string, notes: WearNote[]): GearState {
  const places = PLACES.filter((p) => ARMOUR.includes(slotOfPlace(p)) && g.worn[p] && g.worn[p]!.k !== 'ten-thousand');
  if (!places.length) return g;
  return wearPiece(g, places[Math.floor(chance(seed, `${label}:which`) * places.length)], 1, seed, label, notes);
}

export function cleanGear(v: unknown): GearState {
  const g = v as Partial<GearState> | null;
  if (!g || typeof g !== 'object') return NEW_GEAR;
  const pieces = (list: unknown) => (Array.isArray(list) ? list.map(cleanPiece).filter((p): p is Piece => p !== null) : []);
  const worn: GearState['worn'] = {};
  if (g.worn && typeof g.worn === 'object') {
    for (const place of PLACES) {
      const p = cleanPiece((g.worn as Record<string, unknown>)[place]);
      if (p && placesFor(kindOfPiece(p).slot).includes(place)) worn[place] = p;
    }
  }
  return {
    worn,
    stash: pieces(g.stash).slice(0, STASH_SIZE),
    found: pieces(g.found).slice(-FOUND_SIZE),
    shards: Math.max(0, Math.round(typeof g.shards === 'number' ? g.shards : 0)),
    pity: Math.max(0, Math.min(100, typeof g.pity === 'number' ? g.pity : 0)),
    raids: Math.max(0, Math.round(typeof g.raids === 'number' ? g.raids : 0)),
    counted: Array.isArray(g.counted) ? g.counted.filter((x): x is string => typeof x === 'string').slice(-12) : [],
  };
}
