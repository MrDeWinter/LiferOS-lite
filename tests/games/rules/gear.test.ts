// Gear (src/lib/games/gear/): a boss's odds, the first-raids gate, the pity timer, legendary sets by boss, no duplicate
// set pieces, pieces worked out from their seed, the stash, mending, wear and breaking, what worn gear does in a raid,
// drops on a win, and gear kept with the games.
import assert from 'node:assert/strict';
import { NEW_GAMES, cleanGames } from 'LIB/games/data';
import { DROP_COUNT, FIRST_RAIDS, ODDS, dropsFor, oddsFor, type DropContext } from 'LIB/games/gear/loot';
import { KINDS, LEGENDARIES, SET_PIECES, setOf } from 'LIB/games/gear/defs';
import { cleanPiece, maxDurability, mendCost, pieceName, propsOf, sellPrice, type Piece } from 'LIB/games/gear/piece';
import { NEW_GEAR, addPieces, countRaid, mend, putOn, reforge, salvage, sell, takeOff, tidy, wearArmour, wearWeapon, type GearState, type WearNote } from 'LIB/games/gear/stash';
import { bonusOf, gearRallyTimes, traitsWithGear } from 'LIB/games/gear/effects';
import { advanceRaid, raidGearChanged, startRaid, type RaidPlay } from 'LIB/games/raid';
import { PRESETS, cleanRules } from 'LIB/games/strikeRules';
import { RESISTED, traitsOf, weakTimes } from 'LIB/games/traits';
import { MON, newWorld, record } from './world';

const calm = PRESETS[0].rules;
const levels = { vitality: 20, knowledge: 20, spirit: 20, dexterity: 20, endurance: 20 };
const veteran: GearState = { ...NEW_GEAR, raids: 20 };

const piece = (k: string, r: Piece['r'] = 'magic', over: Partial<Piece> = {}): Piece => {
  const p: Piece = { id: `p-${k}-${r}-${over.s ?? 'a'}`, k, r, il: 12, s: 'seed-a', d: 0, at: 0, ...over };
  p.d = over.d ?? maxDurability(p);
  return p;
};
const ctx = (seed: string, over: Partial<DropContext> = {}): DropContext => ({ seed, level: 'normal', hellShare: 1, at: 0, src: 'test', ...over });

// ---- The odds, the gate, the pity timer ---------------------------------------------------------------------------
{
  const n = 5000;
  const count = (gear: GearState, over: Partial<DropContext> = {}) => {
    const c = { common: 0, magic: 0, rare: 0, legendary: 0, set: 0, pieces: 0 };
    for (let i = 0; i < n; i++) for (const p of dropsFor(ctx(`odds:${i}`, over), gear).pieces) {
      c[p.r] += 1;
      c.pieces += 1;
      if (p.set && p.r !== 'legendary') c.set += 1;
    }
    return c;
  };
  const hell = count(veteran);
  const pct = (x: number) => (x / hell.pieces) * 100;
  assert.equal(hell.pieces, n * DROP_COUNT, 'a boss drops four pieces');
  assert.equal(hell.common, 0, 'never a Common one');
  assert.ok(Math.abs(pct(hell.magic) - ODDS[1]) < 2 && Math.abs(pct(hell.rare) - ODDS[2]) < 2, `the odds hold: ${JSON.stringify(hell)}`);
  assert.ok(pct(hell.legendary) > 3.5 && pct(hell.legendary) < 6.5, `a Hell raid about 5% legendary: ${pct(hell.legendary)}`);
  assert.ok(pct(hell.set) > 3 && pct(hell.set) < 6, `set pieces, 5% of the rest: ${pct(hell.set)}`);
  assert.equal(count(veteran, { hellShare: 0 }).legendary, 0, 'a raid below Hell drops no legendary');
  assert.equal(count({ ...NEW_GEAR, raids: FIRST_RAIDS }).legendary, 0, 'no legendaries in the first raids');
  assert.ok(count({ ...NEW_GEAR, raids: FIRST_RAIDS + 1 }).legendary > 0, 'from the next one on, they can drop');
  assert.deepEqual(oddsFor(ctx('x', { hellShare: 0.5 }), veteran).map((x) => Math.round(x * 10) / 10), [0, 45, 52.5, 2.5], 'half the raid at Hell: half the chance');
  assert.equal(oddsFor(ctx('x'), { ...veteran, pity: 2 })[3], ODDS[3] + 2, 'the pity timer adds its points');
  // Pity grows with each boss beaten without a legendary, and a legendary resets it.
  let gear: GearState = { ...veteran, pity: 0 };
  let grew = 0;
  for (let i = 0; i < 40 && grew < 3; i++) {
    const out = dropsFor(ctx(`pity:${i}`), gear);
    if (out.pieces.some((p) => p.r === 'legendary')) assert.equal(out.pity, 0);
    else {
      assert.equal(out.pity, gear.pity + 0.25);
      grew += 1;
    }
    gear = { ...gear, pity: out.pity };
  }
  assert.equal(dropsFor(ctx('pity:new'), { ...NEW_GEAR, pity: 0 }).pity, 0, 'pity starts only after the first raids');
  assert.deepEqual(dropsFor(ctx('same'), veteran), dropsFor(ctx('same'), veteran), 'fixed by the seed');
}

// ---- Legendary sets by boss, and no duplicates -------------------------------------------------------------------
{
  const legendariesFrom = (boss: 'king-slime' | 'goblin-king' | 'hobgoblin', gear: GearState, n = 4000) => {
    const sets: Record<string, number> = { unique: 0 };
    for (let i = 0; i < n; i++) for (const p of dropsFor(ctx(`leg:${boss}:${i}`, { boss }), gear).pieces) {
      if (p.r !== 'legendary') continue;
      if (p.set) sets[p.set] = (sets[p.set] ?? 0) + 1;
      else sets.unique += 1;
    }
    return sets;
  };
  const ks = legendariesFrom('king-slime', veteran);
  const total = Object.values(ks).reduce((a, b) => a + b, 0);
  assert.ok(ks.tidewarden / total > 0.4 && ks.keeper / total > 0.1 && !ks.hoard, `the King Slime: the Tidewarden half, the Keeper a sixth: ${JSON.stringify(ks)}`);
  const other = legendariesFrom('hobgoblin', veteran);
  assert.ok(!other.tidewarden && !other.hoard && other.keeper > 0, `other bosses only the Keeper: ${JSON.stringify(other)}`);
  // Owning the whole Tidewarden: its share goes to the Keeper.
  const tide = SET_PIECES.filter((p) => p.set === 'tidewarden').map((p, i) => piece(p.id, 'legendary', { set: 'tidewarden', id: `tide-${i}` }));
  const owned = legendariesFrom('king-slime', { ...veteran, stash: tide });
  assert.ok(!owned.tidewarden && owned.keeper > ks.keeper, `a finished set never drops again: ${JSON.stringify(owned)}`);
  // A boss never drops the same set piece twice in one kill.
  for (let i = 0; i < 300; i++) {
    const ps = dropsFor(ctx(`dup:${i}`, { boss: 'goblin-king' }), veteran).pieces.filter((p) => p.set);
    assert.equal(new Set(ps.map((p) => `${p.set}:${p.k}`)).size, ps.length);
  }
}

// ---- A piece --------------------------------------------------------------------------------------------------------
{
  assert.equal(KINDS.length, 35, '35 shared kinds');
  assert.equal(LEGENDARIES.length, 16, '16 legendaries');
  assert.equal(SET_PIECES.length, 13, '13 legendary set pieces');
  const common = piece('hand-axe', 'common');
  assert.equal(propsOf(common).length, 1, 'Common: its built-in property only');
  assert.equal(propsOf(common)[0].on, 'vitality', 'a hand axe favours Vitality');
  assert.ok([2, 3].includes(propsOf(piece('hand-axe', 'magic')).length), 'Magic: 1 or 2 more');
  assert.ok([4, 5].includes(propsOf(piece('hand-axe', 'rare', { s: 'r2' })).length), 'Rare: 3 or 4 more');
  assert.match(pieceName(piece('hand-axe', 'rare', { s: 'r2' })), /^\w+ \w+$/, 'a Rare piece has a name of its own');
  assert.equal(pieceName(piece('trail-boots', 'magic', { set: 'early-riser' })), 'Trail Boots of the Early Riser');
  assert.equal(maxDurability(piece('x', 'legendary', { k: 'heartstone' })), 60);
  assert.equal(maxDurability(piece('trail-boots', 'magic', { set: 'early-riser' })), 40, 'set pieces: 40');
  assert.deepEqual(propsOf(piece('robe', 'rare')), propsOf(piece('robe', 'rare')), 'worked out again from the seed, the same');
  const hi = propsOf(piece('robe', 'common', { il: 20 }))[0].value;
  const lo = propsOf(piece('robe', 'common', { il: 1 }))[0].value;
  assert.ok(hi > lo, 'higher item levels roll bigger numbers');
  assert.deepEqual(cleanPiece(JSON.parse(JSON.stringify(piece('heartstone', 'legendary')))), piece('heartstone', 'legendary'), 'kept small and read back');
  assert.equal(cleanPiece({ ...piece('hand-axe', 'legendary') }), null, 'a shared kind is never legendary');
  assert.ok(JSON.stringify(piece('hand-axe', 'rare', { src: 'The King Slime, Hard' })).length < 140, 'about 80 characters');
}

// ---- The stash ------------------------------------------------------------------------------------------------------
{
  let g: GearState = NEW_GEAR;
  const many = Array.from({ length: 45 }, (_, i) => piece('hand-axe', 'common', { id: `axe-${i}`, at: MON('08:00') }));
  g = addPieces(g, many);
  assert.equal(g.stash.length, 40, 'the stash holds 40');
  assert.equal(g.found.length, 5, 'the rest wait on the Found shelf');
  assert.equal(addPieces(g, [many[0]]).stash.length, 40, 'a piece already there isn’t added twice');
  assert.equal(tidy(g, MON('08:00', 8)).found.length, 0, 'the shelf lets go after 7 days');
  g = putOn({ ...NEW_GEAR, stash: [piece('iron-band', 'magic', { id: 'r1' }), piece('signet', 'magic', { id: 'r2' })] }, 'r1');
  g = putOn(g, 'r2');
  assert.ok(g.worn.ring1?.id === 'r1' && g.worn.ring2?.id === 'r2', 'two rings, one on each');
  g = putOn({ ...g, stash: [...g.stash, piece('gem-ring', 'rare', { id: 'r3' })] }, 'r3', 'ring1');
  assert.ok(g.worn.ring1?.id === 'r3' && g.stash.some((p) => p.id === 'r1'), 'putting one on where one is swaps them');
  g = takeOff(g, 'ring2');
  assert.ok(!g.worn.ring2 && g.stash.some((p) => p.id === 'r2'));
  const sal = salvage(g, 'r3');
  assert.equal(sal.shards, 8, 'a Rare piece salvages for 8 shards');
  const sold = sell(g, 'r2');
  assert.equal(sold.gold, sellPrice(piece('signet', 'magic', { id: 'r2' })));
  // Mending and reforging.
  const tired = piece('breastplate', 'rare', { id: 'bp', d: 10 });
  g = putOn({ ...NEW_GEAR, shards: 30, stash: [tired] }, 'bp');
  assert.equal(mend(g, 'bp', 10), null, 'not enough gold');
  const mended = mend(g, 'bp', 1000)!;
  assert.equal(mended.cost.gold, mendCost(tired).gold);
  assert.equal(mended.gear.worn.body?.d, 40);
  const before = propsOf(g.worn.body!);
  const reforged = reforge(g, 'bp', 0)!;
  assert.notDeepEqual(propsOf(reforged.worn.body!)[1], before[1], 'reforging rolls one property again');
  assert.deepEqual(propsOf(reforged.worn.body!)[0], before[0], 'never the built-in one');
  assert.equal(reforged.shards, 20, 'for 10 shards');
  // Wear: the weapon, armour, jewellery never, breaking, warnings.
  const notes: WearNote[] = [];
  let w = putOn(putOn(putOn({ ...NEW_GEAR, stash: [piece('spear', 'common', { id: 'sp', d: 3 }), piece('pendant', 'common', { id: 'pe' }), piece('padded-tunic', 'common', { id: 'pt', d: 6 })] }, 'sp'), 'pe'), 'pt');
  w = wearWeapon(w, 3, 's', 'w', notes);
  assert.ok(!w.worn.weapon && notes.some((n) => n.what === 'broke'), 'at 0 it breaks and is gone');
  w = wearArmour(w, 's', 'a', notes);
  assert.equal(w.worn.body?.d, 5, 'a rally wears one piece of armour');
  assert.ok(notes.some((n) => n.what === 'worn'), 'with a warning at a quarter');
  assert.equal(w.worn.neck?.d, 20, 'jewellery never wears');
  assert.equal(countRaid(countRaid(NEW_GEAR, 'a'), 'a').raids, 1, 'a raid counts once');
}

// ---- What worn gear does ----------------------------------------------------------------------------------------------
{
  const keeper = SET_PIECES.filter((p) => p.set === 'keeper').map((p, i) => piece(p.id, 'legendary', { set: 'keeper', id: `k-${i}` }));
  let g: GearState = { ...NEW_GEAR, stash: keeper };
  for (const p of keeper) g = putOn(g, p.id);
  const b = bonusOf(g, levels);
  assert.equal(b.sets?.keeper, 5, 'the whole Temple Keeper worn');
  const t = traitsWithGear(traitsOf({ vitality: 1, knowledge: 1, spirit: 1, dexterity: 1, endurance: 6 }), b);
  assert.ok(Object.values(t.of).every((s) => s === 2), 'five pieces: every trait counts as ×2');
  assert.equal(bonusOf(g, { vitality: 1, knowledge: 1, spirit: 1, dexterity: 1, endurance: 1 }).sets, undefined, 'a piece above the person’s levels does nothing');
  assert.ok(gearRallyTimes(b, '2026-11-23', { days: {}, health: {} }) <= 0.8, 'three pieces: rallies heal 20% less');
  const big = { ...NEW_GEAR, stash: Array.from({ length: 6 }, (_, i) => piece('round-shield', 'rare', { id: `s${i}`, il: 22 })) };
  let shielded = big;
  for (const p of big.stash.slice(0, 1)) shielded = putOn(shielded, p.id);
  assert.ok((bonusOf(shielded, levels).rallyLess ?? 0) <= 60, 'rallies: at most 60% taken off');
}

// ---- The raid with gear ---------------------------------------------------------------------------------------------------
{
  const world = newWorld({ levels });
  const staff = piece('oak-staff', 'common', { id: 'staff', il: 20 });
  const boost = propsOf(staff)[0].value;
  const gear = putOn({ ...veteran, stash: [staff] }, 'staff');
  let p: RaidPlay = { raid: startRaid({ difficulty: 'hell', power: { kind: 'everything' }, rules: calm }, world, MON('08:00'), 'raid-g', gear), gold: 0, gear };
  assert.equal(p.raid.gear?.length, 1, 'the raid notes what was worn');
  record(world, MON('08:10'), 'puzzle', 100);
  p = advanceRaid(p, world, MON('08:15')).play;
  const hit = [...p.raid.feed].reverse().find((e) => e.kind === 'hit')!;
  const against = hit.tag === 'weak' ? weakTimes(p.raid.traits!) : hit.tag === 'resisted' ? RESISTED : 1;
  assert.ok(Math.abs(hit.amount! - 100 * (1 + boost / 100) * (hit.critical ? 1.5 : 1) * against) <= 1, `the staff’s ${boost}% lands with the hit: ${hit.amount}`);
  assert.ok(p.gear!.worn.weapon!.d < maxDurability(staff), 'the weapon wears for a day with a hit');
  // Taking the staff off counts from now: the next hit lands as it is.
  const off = raidGearChanged(p, { ...p.gear!, worn: {}, stash: [...p.gear!.stash, p.gear!.worn.weapon!] }, world, MON('08:20'));
  assert.equal(off.raid.gear?.at(-1)?.at, MON('08:20'));
  assert.equal(off.raid.gear?.at(-1)?.b.attr, undefined);
  record(world, MON('09:00'), 'all', 100_000);
  p = advanceRaid(p, world, MON('09:30')).play;
  assert.equal(p.raid.ended?.outcome, 'won');
  assert.equal(p.gear!.stash.length, 4, 'a raid boss drops four pieces on a win');
  assert.ok(p.gear!.stash.every((x) => x.r !== 'common'), 'no Common from a boss');
  assert.ok(p.raid.feed.some((e) => e.kind === 'drop' && e.piece), 'the feed names them');
  assert.equal(p.gear!.raids, 21, 'the raid counts once it has landed a hit');
}
{
  // What gear makes of a morning preview softens the boss's next rally.
  const world = newWorld({ levels });
  const ledger = piece('ledger-of-days', 'legendary', { id: 'ld' });
  const gear = putOn({ ...NEW_GEAR, stash: [ledger] }, 'ld');
  const evenings = cleanRules({ life: { ...calm.life, evening: { on: true, size: 'normal', by: '22:00' } } });
  let p: RaidPlay = { raid: startRaid({ difficulty: 'normal', power: { kind: 'everything' }, rules: evenings }, world, MON('08:00'), 'raid-s', gear), gold: 0, gear };
  record(world, MON('08:30'), 'card', 300, 'card-done', { xp: { 'dexterity.milestones': 300 } });
  world.journal['2026-11-23'] = { day: '2026-11-23', text: '', morning: { focus: 'x', tasks: [], feel: '', at: new Date(MON('08:40')).toISOString() }, updatedAt: '' };
  p = advanceRaid(p, world, MON('23:00')).play;
  const rally = p.raid.feed.find((e) => e.kind === 'rally');
  assert.ok(p.raid.feed.some((e) => /Ledger of Days/.test(e.cause)), 'the preview hits, through the Ledger');
  assert.ok(rally && rally.amount! < Math.round(p.raid.maxHp * 0.04), `and softens the next rally: ${rally?.amount}`);
}

// ---- Kept with the games --------------------------------------------------------------------------------------------------
{
  const g = putOn({ ...NEW_GEAR, shards: 7, pity: 1.5, raids: 4, stash: [piece('pendant', 'magic', { id: 'pe' }), piece('heartstone', 'legendary', { id: 'hs' })] }, 'hs');
  const back = cleanGames(JSON.parse(JSON.stringify({ ...NEW_GAMES, gear: g })));
  assert.deepEqual(back.gear, g, 'gear comes back as it was');
  assert.ok(JSON.stringify(g).length < 600);
  assert.equal(setOf('keeper').pieces.length, 5);
}

// Mason's Grips: every fifth hit is critical.
{
  const world = newWorld({ levels });
  const gear = putOn({ ...NEW_GEAR, stash: [piece('masons-grips', 'legendary', { id: 'mg' })] }, 'mg');
  let p: RaidPlay = { raid: startRaid({ difficulty: 'hell', power: { kind: 'everything' }, rules: calm }, world, MON('08:00'), 'raid-m', gear), gold: 0, gear };
  for (let i = 0; i < 5; i++) record(world, MON(`08:1${i}`), `h${i}`, 1);
  p = advanceRaid(p, world, MON('08:20')).play;
  assert.ok(p.raid.feed.filter((e) => e.kind === 'hit')[4]?.critical, 'the fifth hit is critical');
}

console.log('odds, gate, pity, legendary sets, pieces, the stash, wear and worn gear in raids');
