import type { AttributeKey, SubKey } from '../../temple/attributes';

/**
 * Gear: what can be worn, what each kind of piece does in the Boss Raid, the properties pieces roll, the legendaries'
 * powers and the sets. Diablo is the feature reference for the loot; every name, power and word here is LiferOS's own,
 * and so are the pictures (public/games/gear/<id>.webp). Pure: no state, only what each thing is.
 */

export type Place = 'head' | 'neck' | 'body' | 'weapon' | 'offhand' | 'hands' | 'feet' | 'ring1' | 'ring2';
/** Where a kind of piece goes (a ring fits either ring place). */
export type Slot = 'head' | 'neck' | 'body' | 'weapon' | 'offhand' | 'hands' | 'feet' | 'ring';

/** The worn grid, 3 × 3, in reading order. */
export const PLACES: Place[] = ['head', 'neck', 'body', 'weapon', 'offhand', 'hands', 'feet', 'ring1', 'ring2'];
export const PLACE_NAMES: Record<Place, string> = { head: 'Head', neck: 'Neck', body: 'Body', weapon: 'Weapon', offhand: 'Off-hand', hands: 'Hands', feet: 'Feet', ring1: 'Ring', ring2: 'Ring' };
export const slotOfPlace = (p: Place): Slot => (p === 'ring1' || p === 'ring2' ? 'ring' : p);
export const placesFor = (s: Slot): Place[] => (s === 'ring' ? ['ring1', 'ring2'] : [s]);
/** Jewellery never wears. */
export const JEWELLERY: Slot[] = ['neck', 'ring'];
/** What rallies wear down (one worn piece, picked by the seed). */
export const ARMOUR: Slot[] = ['head', 'body', 'offhand', 'hands', 'feet'];

export type Rarity = 'common' | 'magic' | 'rare' | 'legendary';
export const RARITIES: Rarity[] = ['common', 'magic', 'rare', 'legendary'];
export const RARITY_NAMES: Record<Rarity | 'set', string> = { common: 'Common', magic: 'Magic', rare: 'Rare', legendary: 'Legendary', set: 'Set' };

// ---- Properties -----------------------------------------------------------------------------------------------------

export type PropId =
  | 'attr'
  | 'sub'
  | 'crit'
  | 'critDmg'
  | 'preview'
  | 'review'
  | 'habits'
  | 'rallyLess'
  | 'goodDay'
  | 'gold'
  | 'wearSlower';

export interface PropDef {
  id: PropId;
  /** Its full size at an item level (a roll gives 60% to 100% of it). */
  max: (il: number) => number;
  /** How likely it is among a piece's rolled properties (the sub-attribute one is rarer). */
  weight: number;
}

export const PROPS: Record<PropId, PropDef> = {
  attr: { id: 'attr', max: (il) => 4 + il * 0.6, weight: 10 },
  sub: { id: 'sub', max: (il) => 8 + il * 1, weight: 3 },
  crit: { id: 'crit', max: (il) => 2 + il * 0.25, weight: 6 },
  critDmg: { id: 'critDmg', max: (il) => 8 + il * 1, weight: 5 },
  preview: { id: 'preview', max: (il) => 3 + il * 0.4, weight: 3 },
  review: { id: 'review', max: (il) => 3 + il * 0.4, weight: 3 },
  habits: { id: 'habits', max: (il) => 3 + il * 0.4, weight: 3 },
  rallyLess: { id: 'rallyLess', max: (il) => 3 + il * 0.5, weight: 10 },
  goodDay: { id: 'goodDay', max: (il) => 8 + il * 1, weight: 4 },
  gold: { id: 'gold', max: (il) => 5 + il * 0.75, weight: 4 },
  wearSlower: { id: 'wearSlower', max: (il) => 10 + il * 1.5, weight: 3 },
};

/** Ceilings across all worn gear (legendary powers and set bonuses come on top: each works only in its own moment). */
export const CEILING = { hit: 60, rallyLess: 60, crit: 40 };

// ---- Kinds --------------------------------------------------------------------------------------------------------

export interface KindDef {
  id: string;
  name: string;
  slot: Slot;
  /** The attribute a piece needs a level in to be worn (and a weapon's favoured attribute). */
  main: AttributeKey;
  /** Its built-in property (a weapon's is its attribute's hits). */
  builtIn: PropId;
  /** Built-in strength against a rolled property's (armour's main stat is bigger). */
  builtInTimes?: number;
}

const weapon = (id: string, name: string, main: AttributeKey): KindDef => ({ id, name, slot: 'weapon', main, builtIn: 'attr', builtInTimes: 1.2 });

/** The 35 kinds that share one picture each, every rarity's glow behind it. */
export const KINDS: KindDef[] = [
  weapon('hand-axe', 'Hand Axe', 'vitality'),
  weapon('war-hammer', 'War Hammer', 'vitality'),
  weapon('oak-staff', 'Oak Staff', 'knowledge'),
  weapon('brass-rod', 'Brass Rod', 'knowledge'),
  weapon('flanged-mace', 'Flanged Mace', 'spirit'),
  weapon('censer', 'Censer', 'spirit'),
  weapon('short-sword', 'Short Sword', 'dexterity'),
  weapon('curved-dagger', 'Curved Dagger', 'dexterity'),
  weapon('spear', 'Spear', 'endurance'),
  weapon('miners-pick', 'Miner’s Pick', 'endurance'),
  { id: 'round-shield', name: 'Round Shield', slot: 'offhand', main: 'endurance', builtIn: 'rallyLess', builtInTimes: 1.3 },
  { id: 'kite-shield', name: 'Kite Shield', slot: 'offhand', main: 'vitality', builtIn: 'goodDay', builtInTimes: 1.3 },
  { id: 'buckler', name: 'Buckler', slot: 'offhand', main: 'dexterity', builtIn: 'crit' },
  { id: 'tome', name: 'Tome', slot: 'offhand', main: 'knowledge', builtIn: 'review' },
  { id: 'lantern', name: 'Lantern', slot: 'offhand', main: 'spirit', builtIn: 'preview', builtInTimes: 1.3 },
  { id: 'leather-cap', name: 'Leather Cap', slot: 'head', main: 'vitality', builtIn: 'goodDay' },
  { id: 'iron-helm', name: 'Iron Helm', slot: 'head', main: 'endurance', builtIn: 'rallyLess' },
  { id: 'deep-hood', name: 'Deep Hood', slot: 'head', main: 'dexterity', builtIn: 'crit' },
  { id: 'circlet', name: 'Circlet', slot: 'head', main: 'spirit', builtIn: 'preview' },
  { id: 'padded-tunic', name: 'Padded Tunic', slot: 'body', main: 'vitality', builtIn: 'habits', builtInTimes: 1.3 },
  { id: 'chain-shirt', name: 'Chain Shirt', slot: 'body', main: 'endurance', builtIn: 'rallyLess', builtInTimes: 1.3 },
  { id: 'breastplate', name: 'Breastplate', slot: 'body', main: 'vitality', builtIn: 'goodDay', builtInTimes: 1.5 },
  { id: 'robe', name: 'Robe', slot: 'body', main: 'spirit', builtIn: 'review', builtInTimes: 1.3 },
  { id: 'leather-gloves', name: 'Leather Gloves', slot: 'hands', main: 'dexterity', builtIn: 'crit' },
  { id: 'gauntlets', name: 'Gauntlets', slot: 'hands', main: 'vitality', builtIn: 'critDmg' },
  { id: 'hand-wraps', name: 'Hand Wraps', slot: 'hands', main: 'spirit', builtIn: 'review' },
  { id: 'trail-boots', name: 'Trail Boots', slot: 'feet', main: 'endurance', builtIn: 'goodDay' },
  { id: 'iron-boots', name: 'Iron Boots', slot: 'feet', main: 'endurance', builtIn: 'rallyLess' },
  { id: 'soft-shoes', name: 'Soft Shoes', slot: 'feet', main: 'spirit', builtIn: 'habits' },
  { id: 'pendant', name: 'Pendant', slot: 'neck', main: 'spirit', builtIn: 'habits' },
  { id: 'amulet', name: 'Amulet', slot: 'neck', main: 'knowledge', builtIn: 'gold' },
  { id: 'token', name: 'Token', slot: 'neck', main: 'endurance', builtIn: 'rallyLess' },
  { id: 'iron-band', name: 'Iron Band', slot: 'ring', main: 'vitality', builtIn: 'critDmg' },
  { id: 'signet', name: 'Signet', slot: 'ring', main: 'knowledge', builtIn: 'goodDay' },
  { id: 'gem-ring', name: 'Gem Ring', slot: 'ring', main: 'dexterity', builtIn: 'sub' },
];

// ---- Legendaries ----------------------------------------------------------------------------------------------------

export type LegendaryId =
  | 'first-light'
  | 'patient-oak'
  | 'inkfall'
  | 'bellwether'
  | 'ledger-of-days'
  | 'night-lantern'
  | 'stillwater'
  | 'crown-of-small-things'
  | 'quiet-hood'
  | 'ironwood-mail'
  | 'mended-coat'
  | 'masons-grips'
  | 'ten-thousand'
  | 'heartstone'
  | 'iron-promise'
  | 'hearth-ring';

export interface LegendaryDef extends KindDef {
  id: LegendaryId;
  /** Its power, in words. */
  power: string;
}

export const LEGENDARIES: LegendaryDef[] = [
  { id: 'first-light', name: 'First Light', slot: 'weapon', main: 'vitality', builtIn: 'attr', builtInTimes: 1.2, power: 'Hits from a workout, run or walk started before 9:00 land twice.' },
  { id: 'patient-oak', name: 'The Patient Oak', slot: 'weapon', main: 'endurance', builtIn: 'attr', builtInTimes: 1.2, power: 'Grows on each day every habit is kept: 3% more to every hit, up to 30%. A missed habit halves it.' },
  { id: 'inkfall', name: 'Inkfall', slot: 'weapon', main: 'knowledge', builtIn: 'attr', builtInTimes: 1.2, power: 'Clearing the day’s flashcard reviews hits for a quarter of your usual day.' },
  { id: 'bellwether', name: 'Bellwether', slot: 'weapon', main: 'spirit', builtIn: 'attr', builtInTimes: 1.2, power: 'A ritual of 10 minutes or more rings it: the boss’s next rally fails.' },
  { id: 'ledger-of-days', name: 'The Ledger of Days', slot: 'offhand', main: 'spirit', builtIn: 'review', power: 'The morning preview and the evening review each hit for a tenth of your usual day and soften the boss’s next rally.' },
  { id: 'night-lantern', name: 'The Night Lantern', slot: 'offhand', main: 'vitality', builtIn: 'rallyLess', power: 'A night of 7 to 9 hours’ sleep fills it: the day’s first rally fails.' },
  { id: 'stillwater', name: 'Stillwater', slot: 'offhand', main: 'spirit', builtIn: 'rallyLess', power: 'On a day with a ritual, the boss’s rallies heal half as much.' },
  { id: 'crown-of-small-things', name: 'The Crown of Small Things', slot: 'head', main: 'dexterity', builtIn: 'crit', power: 'Every finished card and every ticked step lands half again as hard.' },
  { id: 'quiet-hood', name: 'The Quiet Hood', slot: 'head', main: 'dexterity', builtIn: 'crit', power: 'During a Deep focus session kept clear, hits land twice as hard.' },
  { id: 'ironwood-mail', name: 'Ironwood Mail', slot: 'body', main: 'vitality', builtIn: 'rallyLess', power: 'Each workout in the raid softens the boss’s next rally.' },
  { id: 'mended-coat', name: 'The Mended Coat', slot: 'body', main: 'endurance', builtIn: 'goodDay', power: 'After a day without a hit, the next day’s first three hits land three times as hard.' },
  { id: 'masons-grips', name: 'Mason’s Grips', slot: 'hands', main: 'dexterity', builtIn: 'critDmg', power: 'Every fifth hit is a critical hit.' },
  { id: 'ten-thousand', name: 'Ten Thousand', slot: 'feet', main: 'vitality', builtIn: 'goodDay', power: 'A day of 10,000 steps hits for a quarter of your usual day, and these boots never wear.' },
  { id: 'heartstone', name: 'Heartstone', slot: 'neck', main: 'vitality', builtIn: 'habits', power: 'Your first miss in a raid makes no rally at all.' },
  { id: 'iron-promise', name: 'The Iron Promise', slot: 'ring', main: 'endurance', builtIn: 'goodDay', power: 'Each day a habit streak continues adds 2% to every hit, up to 30%.' },
  { id: 'hearth-ring', name: 'The Hearth Ring', slot: 'ring', main: 'vitality', builtIn: 'habits', power: 'A logged day within your calorie target softens the boss’s next rally, and the next day’s hits land 10% harder.' },
];

// ---- Sets ---------------------------------------------------------------------------------------------------------------

export type SetId = 'early-riser' | 'scholar' | 'quiet-path' | 'iron-vow' | 'long-road' | 'keeper' | 'tidewarden' | 'hoard';

export interface SetDef {
  id: SetId;
  name: string;
  /** Magic and Rare sets are pieces of shared kinds; legendary sets have pieces of their own (`SET_PIECES`). */
  tier: 'magic' | 'rare' | 'legendary';
  pieces: string[];
  /** Bonus by pieces worn. */
  bonus: { n: number; says: string }[];
}

export const SETS: SetDef[] = [
  { id: 'early-riser', name: 'The Early Riser', tier: 'magic', pieces: ['trail-boots', 'padded-tunic', 'pendant'], bonus: [{ n: 2, says: 'A morning preview softens the boss’s next rally.' }, { n: 3, says: 'Hits before 9:00 land 20% harder.' }] },
  { id: 'scholar', name: 'The Scholar', tier: 'magic', pieces: ['brass-rod', 'tome', 'circlet'], bonus: [{ n: 2, says: 'Knowledge hits land 15% harder.' }, { n: 3, says: 'Clearing the day’s flashcard reviews softens the boss’s next rally.' }] },
  { id: 'quiet-path', name: 'The Quiet Path', tier: 'magic', pieces: ['robe', 'hand-wraps', 'token'], bonus: [{ n: 2, says: 'The boss’s rallies heal 10% less.' }, { n: 3, says: 'A ritual softens the boss’s next rally.' }] },
  { id: 'iron-vow', name: 'The Iron Vow', tier: 'rare', pieces: ['iron-helm', 'breastplate', 'kite-shield'], bonus: [{ n: 2, says: 'The boss’s rallies heal 10% less.' }, { n: 3, says: 'A day with every habit kept makes the boss’s next rally fail.' }] },
  { id: 'long-road', name: 'The Long Road', tier: 'rare', pieces: ['spear', 'iron-boots', 'signet'], bonus: [{ n: 2, says: 'Endurance hits land 20% harder.' }, { n: 3, says: 'Each day in a row with a hit adds 3% more, up to 30%, on top of Momentum.' }] },
  {
    id: 'keeper',
    name: 'The Temple Keeper',
    tier: 'legendary',
    pieces: ['keeper-helm', 'keeper-ring', 'keeper-mantle', 'keeper-gloves', 'keeper-road'],
    bonus: [
      { n: 2, says: 'No trait is below ×1.' },
      { n: 3, says: 'The boss’s rallies heal 20% less.' },
      { n: 4, says: 'On a day with hits from all five attributes, every hit lands 20% harder.' },
      { n: 5, says: 'Every trait counts as ×2, and the first rally each day fails.' },
    ],
  },
  {
    id: 'tidewarden',
    name: 'The Tidewarden',
    tier: 'legendary',
    pieces: ['tide-trident', 'tide-pearl', 'tide-scale', 'tide-ring'],
    bonus: [
      { n: 2, says: 'A night of 7 to 9 hours’ sleep softens the boss’s next rally.' },
      { n: 3, says: 'The day’s water goal softens the boss’s next rally, and on the day after a good night’s sleep, its rallies heal 25% less.' },
      { n: 4, says: 'Hardy and Calm count as ×2.' },
    ],
  },
  {
    id: 'hoard',
    name: 'The Goblin King’s Hoard',
    tier: 'legendary',
    pieces: ['hoard-crown', 'hoard-cleaver', 'hoard-coffer', 'hoard-key'],
    bonus: [
      { n: 2, says: '25% more gold from the raid.' },
      { n: 3, says: 'Every card finished on a board and every goal step ticked lands 30% harder.' },
      { n: 4, says: 'Precise and Momentum count as ×2, and a Deep focus session kept clear hits for a quarter of your usual day.' },
    ],
  },
];

/** The legendary sets' own pieces. */
export const SET_PIECES: (KindDef & { set: SetId })[] = [
  { id: 'keeper-helm', name: 'The Keeper’s Helm', slot: 'head', main: 'spirit', builtIn: 'rallyLess', set: 'keeper' },
  { id: 'keeper-ring', name: 'The Keeper’s Ring', slot: 'ring', main: 'knowledge', builtIn: 'sub', set: 'keeper' },
  { id: 'keeper-mantle', name: 'The Keeper’s Mantle', slot: 'body', main: 'vitality', builtIn: 'goodDay', builtInTimes: 1.5, set: 'keeper' },
  { id: 'keeper-gloves', name: 'The Keeper’s Gloves', slot: 'hands', main: 'dexterity', builtIn: 'crit', set: 'keeper' },
  { id: 'keeper-road', name: 'The Keeper’s Road', slot: 'feet', main: 'endurance', builtIn: 'goodDay', set: 'keeper' },
  { id: 'tide-trident', name: 'The Tidewarden’s Trident', slot: 'weapon', main: 'spirit', builtIn: 'attr', builtInTimes: 1.2, set: 'tidewarden' },
  { id: 'tide-pearl', name: 'The Tidewarden’s Pearl', slot: 'neck', main: 'vitality', builtIn: 'habits', set: 'tidewarden' },
  { id: 'tide-scale', name: 'The Tidewarden’s Scale', slot: 'body', main: 'vitality', builtIn: 'habits', builtInTimes: 1.5, set: 'tidewarden' },
  { id: 'tide-ring', name: 'The Tidewarden’s Ring', slot: 'ring', main: 'spirit', builtIn: 'rallyLess', set: 'tidewarden' },
  { id: 'hoard-crown', name: 'The Goblin King’s Crown', slot: 'head', main: 'dexterity', builtIn: 'gold', set: 'hoard' },
  { id: 'hoard-cleaver', name: 'The Goblin King’s Cleaver', slot: 'weapon', main: 'dexterity', builtIn: 'attr', builtInTimes: 1.2, set: 'hoard' },
  { id: 'hoard-coffer', name: 'The Goblin King’s Coffer', slot: 'offhand', main: 'endurance', builtIn: 'gold', set: 'hoard' },
  { id: 'hoard-key', name: 'The Goblin King’s Key', slot: 'ring', main: 'dexterity', builtIn: 'crit', set: 'hoard' },
];

export const setOf = (id: SetId): SetDef => SETS.find((s) => s.id === id)!;

/** Any kind of piece by its id: a shared kind, a legendary or a legendary set's piece. */
export function kindOf(id: string): KindDef | undefined {
  return KINDS.find((k) => k.id === id) ?? LEGENDARIES.find((l) => l.id === id) ?? SET_PIECES.find((p) => p.id === id);
}
export const isLegendaryId = (id: string): id is LegendaryId => LEGENDARIES.some((l) => l.id === id);
export const legendaryOf = (id: string) => LEGENDARIES.find((l) => l.id === id);

/** Its picture (512 px, or 256 for tiles): public/games/gear. */
export const gearPicture = (kind: string, small = false) => `/games/gear/${kind}${small ? '-256' : ''}.webp`;

/** Rare pieces' names, two words from LiferOS's own lists. */
export const RARE_FIRST = ['Ashen', 'Bright', 'Quiet', 'Stubborn', 'Patient', 'Hollow', 'Ember', 'Willow', 'Salt', 'Morning', 'Iron', 'Lantern', 'Steady', 'Second', 'Distant', 'Kept'];
export const RARE_SECOND = ['Promise', 'Watch', 'Mile', 'Hour', 'Road', 'Vow', 'Tide', 'Ledger', 'Hearth', 'Stride', 'Anchor', 'Ember', 'Harbour', 'Lantern', 'Furrow', 'Bell'];

/** Which attribute's hits a property favours (an `attr` property rolls one; `sub` rolls one sub-attribute). */
export type PropTarget = AttributeKey | SubKey;
