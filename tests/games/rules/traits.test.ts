// The Temple's traits in the games (src/lib/games/traits.ts): strengths from the attributes' levels against the person's
// own average, each trait in the Boss Raid, the signatures, Rounded, and every hit's attribute against the week's
// boss's weakness.
import assert from 'node:assert/strict';
import { NEW_GAMES, cleanGames } from 'LIB/games/data';
import type { FeedEvent, GameWorld } from 'LIB/games/feed';
import { GOOD_DAY_SHARE, RALLY_SHARE, advanceRaid, startRaid, type RaidPlay } from 'LIB/games/raid';
import { PRESETS, cleanRules, type StrikeRules } from 'LIB/games/strikeRules';
import {
  COMEBACK,
  RAID_INSIGHT_EXTRA,
  RAID_ROUNDED_SHARE,
  RAID_SLEEP_SHARE,
  RESISTED,
  WEAK,
  attributeOfHit,
  calmTimes,
  goodDayTimes,
  momentumTimes,
  raidWeakness,
  traitLines,
  traitsOf,
  traitsSummary,
  weakTimes,
  type TempleLevels,
} from 'LIB/games/traits';
import { MON, dayOf, newWorld, record } from './world';

const calm = PRESETS[0].rules;
const mornings = cleanRules({ life: { ...calm.life, morning: { on: true, size: 'normal', by: '09:00' } } });

const levels = (over: Partial<TempleLevels>): TempleLevels => ({ vitality: 2, knowledge: 2, spirit: 2, dexterity: 2, endurance: 2, ...over });
const lastHit = (feed: FeedEvent[]) => [...feed].reverse().find((e) => e.kind === 'hit')!;

const start = (world: GameWorld, at: number, rules: StrikeRules, id = 'raid-t'): RaidPlay => ({ raid: startRaid({ difficulty: 'normal', power: { kind: 'everything' }, rules }, world, at, id), gold: 0 });
/** An entry whose XP is all this attribute's. */
const SUB = { vitality: 'conditioning', knowledge: 'academy', spirit: 'stillness', dexterity: 'output', endurance: 'streaks' } as const;
const xpOf = (attr: string, xp: number) => ({ xp: { [`${attr}.${SUB[attr as keyof typeof SUB]}`]: xp } });
/** An attribute the boss neither is weak to nor resists. */
const plainOf = (weak: { weak: string; resists: string }) => (Object.keys(SUB) as (keyof typeof SUB)[]).filter((a) => a !== weak.weak && a !== weak.resists);

// ---- Strengths ------------------------------------------------------------------------------------------------
{
  const lopsided = traitsOf({ vitality: 6, knowledge: 2, spirit: 2, dexterity: 2, endurance: 3 });
  assert.equal(lopsided.of.vitality, 2, 'twice the average, kept at ×2');
  assert.equal(lopsided.of.knowledge, 0.67);
  assert.equal(lopsided.of.endurance, 1);
  assert.deepEqual(lopsided.signatures, ['vitality'], 'a signature at ×1.5 or more');
  assert.equal(lopsided.rounded, false);
  assert.equal(traitLines(lopsided)[0].name, 'Hardy', 'strongest first');
  assert.match(traitLines(lopsided)[0].says, /good day’s bonus hit lands/);
  assert.ok(traitLines(lopsided)[0].signature?.includes('sleep'));

  const even = traitsOf({ vitality: 5, knowledge: 5, spirit: 4, dexterity: 5, endurance: 6 });
  assert.equal(even.rounded, true, 'nothing over ×1.2: Rounded');
  assert.deepEqual(even.signatures, []);
  assert.match(traitsSummary(even), /Rounded/);

  const low = traitsOf({ vitality: 1, knowledge: 1, spirit: 1, dexterity: 1, endurance: 20 });
  assert.equal(low.of.vitality, 0.5, 'never below ×0.5');

  assert.equal(attributeOfHit({ kind: 'steps', label: '', at: '', xp: { 'vitality.conditioning': 8, 'knowledge.reading': 3 } }, { kind: 'everything' }), 'vitality', 'the attribute with most of the XP');
  assert.equal(attributeOfHit({ kind: 'steps', label: '', at: '', xp: { 'vitality.conditioning': 8, 'knowledge.reading': 3 } }, { kind: 'attribute', subs: ['knowledge.reading'] }), 'knowledge', 'only what the Power counts');
  assert.deepEqual(raidWeakness(MON('08:00')), raidWeakness(MON('23:00', 6)), 'the raid boss by the week');
  assert.notEqual(raidWeakness(MON('08:00')).weak, raidWeakness(MON('08:00')).resists);
}

// ---- Hits against the boss's weakness, with Insight ------------------------------------------------------------------
{
  const world = newWorld({ levels: levels({ knowledge: 6 }) });
  const traits = traitsOf(world.levels!);
  assert.deepEqual(traits.signatures, ['knowledge']);
  assert.ok(Math.abs(weakTimes(traits) - weakTimes({ ...traits, signatures: [] }) - RAID_INSIGHT_EXTRA) < 1e-9 && weakTimes(traits) > WEAK, 'Insight, and its signature on top');
  let p = start(world, MON('08:00'), calm);
  const weak = p.raid.weak!;
  record(world, MON('08:10'), 'resisted', 20, 'steps', xpOf(weak.resists, 20));
  p = advanceRaid(p, world, MON('08:15')).play;
  let hit = lastHit(p.raid.feed);
  assert.equal(hit.attr, weak.resists);
  assert.equal(hit.tag, 'resisted');
  assert.equal(hit.amount, Math.round(20 * (hit.critical ? 1.5 : 1) * RESISTED));
  record(world, MON('08:20'), 'weak', 20, 'steps', xpOf(weak.weak, 20));
  p = advanceRaid(p, world, MON('08:25')).play;
  hit = lastHit(p.raid.feed);
  assert.equal(hit.tag, 'weak');
  assert.equal(hit.amount, Math.round(20 * (hit.critical ? 1.5 : 1) * weakTimes(traits)));
  assert.match(p.raid.log.at(-1)!.text, /its weak spot/);
}

// ---- Vitality: a good night is a bonus hit, and a good day's bonus lands harder ------------------------------------
{
  const world = newWorld({ levels: levels({ vitality: 6 }) });
  const traits = traitsOf(world.levels!);
  assert.ok(goodDayTimes(traits) > 1);
  world.health[dayOf(MON('08:00', 1))] = { asleepMin: 8 * 60 };
  world.journal[dayOf(MON('08:00', 1))] = { morning: { at: new Date(MON('08:00', 1)).toISOString() } } as never;
  world.journal[dayOf(MON('08:00', 2))] = { morning: { at: new Date(MON('08:00', 2)).toISOString() } } as never;
  let p = start(world, MON('10:00'), mornings);
  p = advanceRaid(p, world, MON('09:20', 1)).play;
  p = advanceRaid(p, world, MON('09:25', 1)).play;
  const nights = p.raid.feed.filter((e) => /good night/.test(e.cause));
  assert.deepEqual(nights.map((e) => e.amount), [Math.round(p.raid.maxHp * RAID_SLEEP_SHARE)], 'a good night hits, once');
  p = advanceRaid(p, world, MON('13:00', 2)).play;
  const good = p.raid.feed.find((e) => e.cause.startsWith('On point'));
  assert.equal(good?.amount, Math.round(p.raid.maxHp * GOOD_DAY_SHARE * goodDayTimes(traits)), 'Hardy: the good day lands harder');
}

// ---- Momentum, and Endurance's comeback ---------------------------------------------------------------------------
{
  const world = newWorld({ levels: levels({}) });
  const traits = traitsOf(world.levels!);
  record(world, MON('10:00', -2), 'a', 10);
  record(world, MON('10:00', -1), 'b', 10);
  let p = start(world, MON('08:00'), calm);
  record(world, MON('08:10'), 'walk', 20, 'steps', xpOf(plainOf(p.raid.weak!)[0], 20));
  p = advanceRaid(p, world, MON('08:15')).play;
  const hit = lastHit(p.raid.feed);
  assert.ok(Math.abs(hit.amount! - 20 * momentumTimes(traits, 3) * (hit.critical ? 1.5 : 1)) <= 1, 'the third day in a row');
  assert.match(p.raid.log.find((l) => l.text.startsWith('Did walk'))!.text, /Momentum/);
}
{
  const world = newWorld({ levels: levels({ endurance: 6 }) });
  assert.deepEqual(traitsOf(world.levels!).signatures, ['endurance']);
  record(world, MON('10:00', -3), 'a', 10);
  let p = start(world, MON('08:00'), calm);
  const attr = plainOf(p.raid.weak!)[0];
  record(world, MON('08:10'), 'walk', 10, 'steps', xpOf(attr, 10));
  p = advanceRaid(p, world, MON('08:15')).play;
  let hit = lastHit(p.raid.feed);
  assert.equal(hit.amount, Math.round(10 * COMEBACK * (hit.critical ? 1.5 : 1)), 'a comeback: three times as hard');
  record(world, MON('08:20'), 'walk-2', 10, 'steps', xpOf(attr, 10));
  p = advanceRaid(p, world, MON('08:25')).play;
  hit = lastHit(p.raid.feed);
  assert.equal(hit.amount, Math.round(10 * (hit.critical ? 1.5 : 1)), 'only the day’s first hit');
}

// ---- Calm, and Spirit's signature: a ritual makes the next rally fail --------------------------------------------------
{
  const world = newWorld({ levels: levels({ spirit: 6 }) });
  const traits = traitsOf(world.levels!);
  let p: RaidPlay = { raid: startRaid({ difficulty: 'normal', power: { kind: 'everything' }, rules: mornings }, world, MON('08:00'), 'raid-t'), gold: 0 };
  assert.deepEqual(p.raid.weak, raidWeakness(MON('08:00')), 'the week’s weakness, kept with the raid');
  assert.deepEqual(p.raid.traits, traits);
  record(world, MON('08:30'), 'ritual-1', 24, 'ritual', { amount: 12, xp: { 'spirit.stillness': 24 } });
  record(world, MON('08:40'), 'card', 200, 'card-done', { xp: { 'dexterity.milestones': 200 } });
  p = advanceRaid(p, world, MON('10:00')).play;
  const afterRitual = p.raid.feed.find((e) => e.kind === 'hit')!;
  assert.equal(afterRitual.attr, 'spirit');
  const hp = p.raid.hp;
  assert.ok(p.raid.feed.some((e) => e.verb === 'fails to rally'), 'the missed preview: the rally fails');
  assert.equal(p.raid.ward, false);
  // The next morning's miss rallies, softened by Calm.
  p = advanceRaid(p, world, MON('10:00', 1)).play;
  const rally = p.raid.feed.find((e) => e.kind === 'rally')!;
  assert.equal(rally.amount, Math.max(1, Math.round(p.raid.maxHp * RALLY_SHARE * calmTimes(traits))));
  assert.equal(p.raid.hp, hp + rally.amount!);
}
{
  const world = newWorld({ levels: levels({}) });
  let p: RaidPlay = { raid: startRaid({ difficulty: 'normal', power: { kind: 'everything' }, rules: calm }, world, MON('08:00'), 'raid-r'), gold: 0 };
  const weak = p.raid.weak!;
  const xp = (attr: string) => xpOf(attr, 10).xp;
  record(world, MON('09:00'), 'weak', 10, 'steps', { xp: xp(weak.weak) });
  p = advanceRaid(p, world, MON('09:05')).play;
  const hit = lastHit(p.raid.feed);
  assert.equal(hit.tag, 'weak');
  assert.equal(hit.amount, Math.round(10 * (hit.critical ? 1.5 : 1) * weakTimes(traitsOf(world.levels!))));
  const others = plainOf(weak).slice(0, 2);
  others.forEach((a, i) => record(world, MON(`09:1${i}`), `o-${a}`, 10, 'steps', { xp: xp(a) }));
  p = advanceRaid(p, world, MON('09:30')).play;
  const bonus = p.raid.feed.find((e) => /Rounded/.test(e.cause));
  assert.equal(bonus?.amount, Math.round(p.raid.maxHp * RAID_ROUNDED_SHARE), 'Rounded in a raid: a bonus hit');
}
{
  const world = newWorld();
  const p: RaidPlay = { raid: startRaid({ difficulty: 'normal', power: { kind: 'everything' }, rules: calm }, world, MON('08:00'), 'raid-old'), gold: 0 };
  assert.equal(p.raid.traits, undefined, 'a raid without levels: no traits, no weakness');
  assert.equal(p.raid.weak, undefined);
}

// ---- Kept with the games ------------------------------------------------------------------------------------------
{
  const world = newWorld({ levels: levels({ vitality: 6 }) });
  const p = start(world, MON('08:00'), calm);
  const back = cleanGames(JSON.parse(JSON.stringify({ ...NEW_GAMES, raid: p.raid })));
  assert.deepEqual(back.raid?.traits, p.raid.traits, 'traits come back as they were');
  assert.deepEqual(cleanGames({ ...NEW_GAMES, raid: { ...p.raid, traits: { of: { vitality: 9 } } } }).raid?.traits?.of.vitality, 2, 'cleaned into ×0.5 to ×2');
}

console.log('strengths, traits in raids, signatures, Rounded and weaknesses');
