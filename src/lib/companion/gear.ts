import { attributeOf, levelOf, type AttributeKey } from '../temple/attributes';
import { GAME_ATTRS } from '../games/attrs';
import { numbersOf } from '../temple/derive';
import { bodyItem } from '../temple/healthStore';
import { templeState } from '../temple/store';
import type { GamesData } from '../games/data';
import { JEWELLERY, PLACES, PLACE_NAMES, SETS, legendaryOf, setOf, type Place, type SetId } from '../games/gear/defs';
import { glowOf, kindOfPiece, maxDurability, meetsNeed, mendCost, needOf, pieceName, propText, propsOf, rarityWord, reforgeCost, sellPrice, wearWord, SALVAGE_SHARDS, type Piece } from '../games/gear/piece';
import { FOUND_DAYS, STASH_SIZE, placeOf } from '../games/gear/stash';
import { mendGear, putOnGear, reforgeGear, salvageGear, sellGear, takeOffGear } from '../games/play';
import { pictureFor } from './temple';

/**
 * Gear on LiferCompanion: what the computer's gear screen shows (GearDialog.tsx, the
 * paper doll of GearDoll.tsx), described as plain data for the phone to draw: each place and what's worn there, the
 * stash, the Found shelf, shards and the sets being worn, and every piece with its properties, its power or set, its
 * durability and the buttons the computer offers on its sheet. The buttons go through play.ts's own gear steps.
 */

type Act = { id: string; value?: string; label: string; style: 'primary' | 'secondary' | 'ghost'; icon?: string; enabled?: boolean; why?: string; confirm?: { title: string; text: string; yes: string } };

export interface PieceView {
  id: string;
  /** Its kind: the phone draws `<kind>-256.webp` (public/games/gear, packed into the app). */
  kind: string;
  name: string;
  rarity: string;
  glow: 'common' | 'magic' | 'rare' | 'set' | 'legendary';
  level: number;
  d: number;
  max: number;
  /** "worn" or "nearly broken" (a quarter and a tenth left), else nothing. */
  wear?: string;
  /** Where it's worn, when it is. */
  place?: Place;
  need: { attr: AttributeKey; label: string; level: number; met: boolean };
  props: { text: string; builtIn: boolean; reforge?: Act }[];
  /** A legendary's power. */
  power?: string;
  set?: SetView;
  durability: string;
  found?: string;
  actions: Act[];
}

interface SetView {
  name: string;
  worn: number;
  of: number;
  bonuses: { n: number; text: string; on: boolean }[];
}

/** The Temple's attribute levels now (what a piece needs), or nothing while the Temple isn't read. */
function levelsNow(): Partial<Record<AttributeKey, number>> | undefined {
  const s = templeState();
  if (s.status !== 'ready') return undefined;
  const attributes = numbersOf(s.days, s.totals).attributes;
  return Object.fromEntries(GAME_ATTRS.map((k) => [k, levelOf(attributes[k]).level])) as Record<AttributeKey, number>;
}

const setView = (set: SetId, worn: number): SetView => {
  const def = setOf(set);
  return { name: def.name, worn, of: def.pieces.length, bonuses: def.bonus.map((b) => ({ n: b.n, text: b.says, on: worn >= b.n })) };
};

/** A piece as the phone draws it, with its sheet's buttons (`shelf`: waiting on the Found shelf for room). */
export function pieceView(d: GamesData, piece: Piece, levels: Partial<Record<AttributeKey, number>> | undefined, shelf = false): PieceView {
  const gear = d.gear;
  const place = placeOf(gear, piece.id);
  const need = needOf(piece);
  const max = maxDurability(piece);
  const wear = wearWord(piece);
  const cost = mendCost(piece);
  const legendary = piece.r === 'legendary' && !piece.set ? legendaryOf(piece.k) : undefined;
  const setWorn = piece.set ? PLACES.filter((p) => gear.worn[p]?.set === piece.set).length : 0;
  const name = pieceName(piece);
  const shards = SALVAGE_SHARDS[glowOf(piece)];
  const stashFull = gear.stash.length >= STASH_SIZE;
  const actions: Act[] = [];
  if (place) actions.push({ id: 'gear-off', value: place, label: 'Take off', style: 'secondary', icon: 'undo', enabled: !stashFull, why: stashFull ? 'Your stash is full' : undefined });
  else if (!shelf) actions.push({ id: 'gear-on', value: piece.id, label: 'Put on', style: 'primary', icon: 'shirt', enabled: piece.d > 0 });
  if (piece.d < max && !shelf) {
    const can = d.gold >= cost.gold && gear.shards >= cost.shards;
    actions.push({
      id: 'gear-mend',
      value: piece.id,
      label: `Mend: ${cost.gold} gold${cost.shards ? `, ${cost.shards} shards` : ''}`,
      style: 'secondary',
      icon: 'hammer',
      enabled: can,
      why: d.gold < cost.gold ? 'Not enough gold' : gear.shards < cost.shards ? 'Not enough shards' : undefined,
    });
  }
  if (!shelf) {
    actions.push({ id: 'gear-salvage', value: piece.id, label: `Salvage (${shards} shards)`, style: 'ghost', icon: 'recycle', ...(piece.r !== 'common' ? { confirm: { title: `Salvage ${name}?`, text: `It breaks into ${shards} shards and is gone.`, yes: 'Salvage' } } : {}) });
    actions.push({ id: 'gear-sell', value: piece.id, label: `Sell (${sellPrice(piece)} gold)`, style: 'ghost', icon: 'coins', ...(piece.r !== 'common' ? { confirm: { title: `Sell ${name}?`, text: `It sells for ${sellPrice(piece)} gold and is gone.`, yes: 'Sell' } } : {}) });
  }
  return {
    id: piece.id,
    kind: piece.k,
    name,
    rarity: rarityWord(piece),
    glow: glowOf(piece),
    level: piece.il,
    d: piece.d,
    max,
    ...(wear ? { wear } : {}),
    ...(place ? { place } : {}),
    need: { attr: need.attr, label: attributeOf(need.attr).label, level: need.level, met: meetsNeed(piece, levels) },
    props: propsOf(piece).map((prop, i) => ({
      text: propText(prop),
      builtIn: Boolean(prop.builtIn),
      ...(!prop.builtIn && !shelf && (piece.r === 'magic' || piece.r === 'rare')
        ? { reforge: { id: 'gear-reforge', value: `${piece.id}/${i - 1}`, label: `Reforge (${reforgeCost(piece)} shards)`, style: 'ghost' as const, enabled: gear.shards >= reforgeCost(piece), why: gear.shards < reforgeCost(piece) ? 'Not enough shards' : undefined } }
        : {}),
    })),
    ...(legendary ? { power: legendary.power } : {}),
    ...(piece.set ? { set: setView(piece.set, setWorn) } : {}),
    durability: `Durability ${piece.d} of ${max}${wear ? `: ${wear}, mend it soon.` : '.'}${piece.k === 'ten-thousand' ? ' It never wears.' : JEWELLERY.includes(kindOfPiece(piece).slot) ? ' Jewellery never wears.' : ''}`,
    ...(piece.src ? { found: `Found ${new Date(piece.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}: ${piece.src}.` } : {}),
    actions,
  };
}

/** The gear screen: the figure and its places, the stash, the Found shelf, shards and the sets worn. */
export function gearPart(d: GamesData, personId: string, picture: string | undefined) {
  const levels = levelsNow();
  const gear = d.gear;
  const worn: Partial<Record<SetId, number>> = {};
  for (const p of PLACES) {
    const s = gear.worn[p]?.set;
    if (s) worn[s] = (worn[s] ?? 0) + 1;
  }
  const pieces = PLACES.map((p) => gear.worn[p]).filter((p): p is Piece => Boolean(p));
  return {
    figure: bodyItem(personId)?.sex === 'female' ? 'female' : 'male',
    pictureId: pictureFor(picture, null).pictureId,
    places: PLACES.map((place) => ({ place, label: PLACE_NAMES[place], ...(gear.worn[place] ? { piece: pieceView(d, gear.worn[place]!, levels) } : {}) })),
    stash: gear.stash.map((p) => pieceView(d, p, levels)),
    found: gear.found.map((p) => pieceView(d, p, levels, true)),
    stashSize: STASH_SIZE,
    foundNote: `Your stash is full: these wait ${FOUND_DAYS} days for room, then they’re gone.`,
    shards: gear.shards,
    gold: d.gold,
    sets: SETS.filter((s) => worn[s.id]).map((s) => setView(s.id, worn[s.id]!)),
    wornOut: pieces.filter((p) => p.d / maxDurability(p) <= 0.25).length,
    summary: `${pieces.length} worn, ${gear.stash.length} in the stash`,
    empty: 'A raid’s boss drops gear when you bring it down. It waits here.',
    says: 'What you wear counts in every Boss Raid, from the moment it’s on.',
  };
}

/** Does a gear button from the gear screen; false when it isn't one. */
export function doGearAct(id: string, value: string): boolean {
  switch (id) {
    case 'gear-on':
      putOnGear(value);
      return true;
    case 'gear-off':
      if (!(PLACES as string[]).includes(value)) throw new Error('That isn’t a place to wear gear.');
      takeOffGear(value as Place);
      return true;
    case 'gear-mend':
      mendGear(value);
      return true;
    case 'gear-salvage':
      salvageGear(value);
      return true;
    case 'gear-sell':
      sellGear(value);
      return true;
    case 'gear-reforge': {
      const cut = value.lastIndexOf('/');
      const index = Number(value.slice(cut + 1));
      if (cut < 0 || !Number.isInteger(index) || index < 0) throw new Error('That property isn’t there.');
      reforgeGear(value.slice(0, cut), index);
      return true;
    }
  }
  return false;
}
