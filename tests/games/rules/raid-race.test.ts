// The Boss Raid and the Foot Race alone (src/lib/games/raid.ts, race.ts): a week's
// boss sized to the person's pace, hit by what they do and rallying on their misses; and a race against last week's
// self, with items by place, stumbles for misses and the end by the line or by time. Rewards are blended by level.
import assert from 'node:assert/strict';
import { cleanGames, fitted, withBestRace, withBestRaid, NEW_GAMES, SIZE_LIMIT } from 'LIB/games/data';
import { RACE_ITEMS, advanceRace, canUseItem, changeRaceDifficulty, ghostMoves, raceGold, raceReward, startRace, useRaceItem, type RacePlay } from 'LIB/games/race';
import { RAID_BOSSES, RAID_GOLD, advanceRaid, bossOfWeek, changeRaidDifficulty, raidHp, raidReward, raidWords, startRaid, type RaidPlay } from 'LIB/games/raid';
import { PRESETS, cleanRules } from 'LIB/games/strikeRules';
import { MON, dayOf, newWorld, record } from './world';

const H = 3_600_000;
const D = 24 * H;
const calm = PRESETS[0].rules;
const mornings = cleanRules({ life: { ...calm.life, morning: { on: true, size: 'normal', by: '09:00' } } });

// ---- The raid ---------------------------------------------------------------------------------------------

assert.equal(bossOfWeek(MON('08:00')), bossOfWeek(MON('23:00', 6)), 'one boss from Monday to Sunday');
assert.notEqual(bossOfWeek(MON('08:00')), bossOfWeek(MON('08:00', 7)), 'the next week, the next boss');
assert.equal(new Set(Array.from({ length: 7 }, (_, i) => bossOfWeek(MON('08:00', i * 7)))).size, RAID_BOSSES.length, 'every boss has its week');
assert.equal(raidHp(120, 'normal'), 756, 'a usual week of 120 a day, 90% of it');
assert.equal(raidHp(120, 'gentle'), 454);
assert.match(raidWords('hell'), /\+50%; a normal miss heals it 10% of its health/);

{
  const world = newWorld();
  record(world, MON('07:00'), 'before', 50);
  let p: RaidPlay = { raid: startRaid({ difficulty: 'normal', power: { kind: 'everything' }, rules: mornings }, world, MON('08:00'), 'raid-1'), gold: 0 };
  assert.equal(p.raid.maxHp, 756, 'no history: sized to the Temple’s typical day');
  assert.equal(p.raid.endsAt, MON('08:00', 7), 'a week to bring it down');
  p = advanceRaid(p, world, MON('08:30')).play;
  assert.equal(p.raid.hp, 756, 'what was on the record before the raid never hits');

  record(world, MON('08:40'), 'card', 100, 'card-done', { label: 'Finished “Launch plan”' });
  p = advanceRaid(p, world, MON('10:00')).play;
  assert.deepEqual(
    p.raid.feed.map((e) => `${e.kind}:${e.who}:${e.amount}:${e.foe?.hp.join('→')}`),
    ['hit:You:100:756→656', 'rally:The King Slime:30:656→686'].map((s) => s.replace('The King Slime', p.raid.feed[1].who)),
    'a hit, then the missed morning preview makes it rally 4%',
  );
  assert.match(p.raid.feed[1].cause, /No morning preview by 09:00/);

  // The journal catches up: the preview was written at 8:50 after all.
  world.journal[dayOf(MON('08:00'))] = { morning: { at: new Date(MON('08:50')).toISOString() } } as never;
  p = advanceRaid(p, world, MON('10:30')).play;
  assert.equal(p.raid.hp, 656, 'a miss taken back takes back its rally');

  // A whole day with nothing missed (Tuesday; Monday began before the raid): a bonus hit at noon the next day (3%).
  world.journal[dayOf(MON('08:00', 1))] = { morning: { at: new Date(MON('08:00', 1)).toISOString() } } as never;
  world.journal[dayOf(MON('08:00', 2))] = { morning: { at: new Date(MON('08:00', 2)).toISOString() } } as never;
  p = advanceRaid(p, world, MON('13:00', 2)).play;
  const good = p.raid.feed.find((e) => e.cause.startsWith('On point'));
  assert.ok(good, 'the good Tuesday hits');
  assert.equal(good!.amount, 23);
  assert.equal(new Date(good!.at).getHours(), 12);

  // Halfway through the week, Hell from now: the boss keeps its share; the win pays half Normal, half Hell.
  const mid = MON('14:00', 2);
  const before = p.raid.hp / p.raid.maxHp;
  p = { ...p, raid: changeRaidDifficulty(p, 'hell', mid).raid };
  assert.equal(p.raid.maxHp, 1134);
  assert.ok(Math.abs(p.raid.hp / p.raid.maxHp - before) < 0.01, 'the same share of health');
  // Friday 20:00, as long after the switch as the switch was after the start.
  record(world, MON('20:00', 4), 'big', 5000, 'card-done', { label: 'Finished everything' });
  const won = advanceRaid(p, world, MON('21:00', 4));
  assert.equal(won.play.raid.ended?.outcome, 'won');
  assert.ok(won.events.some((e) => e.kind === 'rally'), 'the mornings missed on Thursday and Friday made it rally first');
  assert.deepEqual(won.events.slice(-2).map((e) => e.kind), ['hit', 'won']);
  const r = raidReward(won.play.raid);
  assert.equal(r.gold, Math.round((RAID_GOLD.normal + RAID_GOLD.hell) / 2), 'half the week at Normal, half at Hell');
  assert.equal(won.play.gold, r.gold, 'the gold lands with the win');
  assert.ok(won.play.raid.ended!.score > 1000);
  const best = withBestRaid(NEW_GAMES, won.play.raid).best[0];
  assert.equal(best.game, 'raid');
  assert.equal(best.mix, 'Normal 50%, Hell 50%');
}

{
  // The week runs out: the boss gets away, and leaves gold for the share worn down. Later work doesn't count.
  const world = newWorld();
  let p: RaidPlay = { raid: startRaid({ difficulty: 'normal', power: { kind: 'everything' }, rules: calm }, world, MON('08:00'), 'raid-2'), gold: 10 };
  record(world, MON('09:00'), 'half', 378, 'card-done');
  record(world, MON('09:00', 8), 'late', 5000, 'card-done');
  const out = advanceRaid(p, world, MON('09:00', 8));
  assert.equal(out.play.raid.ended?.outcome, 'escaped');
  assert.equal(out.play.raid.ended?.at, MON('08:00', 7));
  assert.equal(out.play.raid.hp, 378, 'a hit after the week never lands');
  assert.equal(out.play.raid.ended?.gold, Math.round(150 * 0.5 * 0.4), 'half worn down: 40% of half the gold');
  assert.equal(out.play.gold, 10 + 30);
  assert.equal(out.events.at(-1)?.kind, 'escaped');
}

// ---- The race ---------------------------------------------------------------------------------------------

{
  // Last Monday: three things; this Monday's race runs them again, a week later, at its speed.
  const world = newWorld();
  record(world, MON('09:00', -7), 'lw1', 30, 'card-done', { label: 'Last week 1' });
  record(world, MON('11:00', -7), 'lw2', 30, 'card-done');
  record(world, MON('15:00', -7), 'lw3', 30, 'card-done');
  record(world, MON('07:00', -7), 'too-early', 30, 'card-done');
  const g = ghostMoves(world, { kind: 'everything' }, MON('08:00'), MON('08:00', 1));
  assert.deepEqual(g.moves, [[60, 30], [180, 30], [420, 30]], 'last week’s window, a week later, in minutes from the start');
  assert.equal(g.total, 90);

  let p: RacePlay = { race: startRace({ length: 'day', difficulty: 'normal', power: { kind: 'everything' }, rules: mornings }, world, MON('08:00'), 'race-1'), gold: 0 };
  const track = p.race.track;
  assert.ok(!p.race.pacer, 'enough of last week to race your own ghost');
  assert.ok(track > 90, `the track is a usual day (${track})`);

  // You at 8:30; the ghost at 9:00; the morning preview missed at 9:00 trips you.
  record(world, MON('08:30'), 'me1', 40, 'card-done', { label: 'Finished “A”' });
  p = advanceRace(p, world, MON('09:30')).play;
  const stumble = Math.round(track * 0.04);
  assert.deepEqual(
    p.race.feed.map((e) => e.kind),
    p.race.feed.some((e) => e.kind === 'item') ? ['run', 'item', 'ghost', 'stumble'] : ['run', 'ghost', 'stumble'],
    'your move, (an item), the ghost’s, then the stumble, in order',
  );
  assert.equal(p.race.ghost, 30);
  assert.equal(p.race.you, 40 - stumble);
  assert.match(p.race.feed.find((e) => e.kind === 'ghost')!.cause, /as you did Monday/);

  // Items come every 20% of the track run, by place.
  assert.ok(p.race.item, 'past 20% of the track: an item');
  const ahead = p.race.you >= 30;
  assert.ok(['treadmill', 'snare', 'shield', 'gold', 'overdrive', 'portal', 'lasso'].includes(p.race.item!));
  if (ahead) assert.ok(!RACE_ITEMS[p.race.item!].behindOnly, 'ahead: a defending item');

  // Snare: the ghost's 11:00 move doesn't count.
  p = { ...p, race: { ...p.race, item: 'snare' } };
  p = useRaceItem(p, MON('09:40')).play;
  p = advanceRace(p, world, MON('11:30')).play;
  assert.equal(p.race.ghost, 30, 'snared');
  assert.match(p.race.feed.at(-1)!.verb, /snared/);

  // Treadmill: its 15:00 move goes back half.
  p = { ...p, race: { ...p.race, item: 'treadmill' } };
  p = useRaceItem(p, MON('12:00')).play;
  p = advanceRace(p, world, MON('15:30')).play;
  assert.equal(p.race.ghost, 15, 'back 15 instead of on 30');

  // Portal and Lasso only when behind.
  p = { ...p, race: { ...p.race, item: 'portal' } };
  assert.equal(canUseItem(p.race), p.race.you < p.race.ghost);
  p = { ...p, race: { ...p.race, you: 5, item: 'portal' } };
  p = useRaceItem(p, MON('16:00')).play;
  assert.deepEqual([p.race.you, p.race.ghost], [15, 5], 'swapped');

  // Shield blocks the next stumble; Overdrive doubles the next move.
  p = { ...p, race: { ...p.race, effects: { shield: true, overdrive: true } } };
  record(world, MON('17:00'), 'me2', 10, 'card-done');
  p = advanceRace(p, world, MON('17:30')).play;
  assert.equal(p.race.you, 35, 'Overdrive: 10 runs 20');

  // Time's up the next morning: you're ahead, you win the day race's gold.
  const end = advanceRace(p, world, MON('09:00', 1));
  assert.equal(end.play.race.ended?.outcome, 'won');
  assert.equal(end.play.race.ended?.by, 'time');
  assert.equal(end.play.race.ended?.gold, raceGold('normal', 'day'));
  assert.equal(raceGold('normal', 'day'), 50);
  assert.equal(raceGold('hell', 'week'), 300);
  assert.equal(withBestRace(NEW_GAMES, end.play.race).best[0].name, 'A day race');
}

{
  // A pacer when last week is empty; the ghost crossing first loses the race; Hell halfway pays half each.
  const world = newWorld();
  let p: RacePlay = { race: startRace({ length: 'day', difficulty: 'normal', power: { kind: 'everything' }, rules: calm }, world, MON('08:00'), 'race-2'), gold: 0 };
  assert.ok(p.race.pacer, 'nothing last week: a pacer');
  const total = p.race.moves.reduce((n, [, v]) => n + v, 0);
  assert.ok(Math.abs(total - p.race.track * 0.85) <= 1, 'at 85% of a usual day');
  assert.ok(p.race.moves.every(([m]) => {
    const h = new Date(MON('08:00') + m * 60_000).getHours();
    return h >= 8 && h < 22;
  }), 'in waking hours');
  // As the screens do it: brought up to now first, then the new level from now.
  p = advanceRace(p, world, MON('20:00')).play;
  const by20 = p.race.ghost;
  p = { ...p, race: changeRaceDifficulty(p, 'hell', MON('20:00')).race };
  const out = advanceRace(p, world, MON('09:00', 1));
  assert.equal(out.play.race.ended?.outcome, 'lost', 'a pacer at 85% of the track, and you did nothing');
  assert.equal(out.play.gold, 0, 'a lost race pays nothing');
  const after20 = p.race.moves.filter(([m]) => MON('08:00') + m * 60_000 > MON('20:00')).reduce((n, [, v]) => n + v, 0);
  assert.equal(out.play.race.ghost, by20 + p.race.moves.filter(([m]) => MON('08:00') + m * 60_000 > MON('20:00')).reduce((n, [, v]) => n + Math.max(1, Math.round(v * 1.5)), 0), 'Hell from 20:00: the pacer runs at 150%');
  assert.ok(after20 > 0);
  const r = raceReward(out.play.race);
  assert.equal(r.shares.length, 2);
}

{
  // You cross the line first.
  const world = newWorld();
  let p: RacePlay = { race: startRace({ length: 'three', difficulty: 'easy', power: { kind: 'everything' }, rules: calm }, world, MON('08:00'), 'race-3'), gold: 0 };
  record(world, MON('10:00'), 'huge', p.race.track + 5, 'card-done');
  const out = advanceRace(p, world, MON('11:00'));
  assert.equal(out.play.race.ended?.outcome, 'won');
  assert.equal(out.play.race.ended?.by, 'finish');
  assert.equal(out.play.gold, raceGold('easy', 'three'));
  assert.ok(out.play.race.ended!.score < 2500, `overshooting the line adds nothing to the score (${out.play.race.ended!.score})`);
}

// ---- Kept together, and small ----
{
  const world = newWorld();
  const raid = startRaid({ difficulty: 'normal', power: { kind: 'everything' }, rules: calm }, world, MON('08:00'), 'raid-k');
  const race = startRace({ length: 'week', difficulty: 'normal', power: { kind: 'everything' }, rules: calm }, world, MON('08:00'), 'race-k');
  const back = cleanGames(JSON.parse(JSON.stringify({ ...NEW_GAMES, raid, race })));
  assert.equal(back.raid?.id, 'raid-k');
  assert.equal(back.race?.id, 'race-k');
  assert.equal(cleanGames({ ...NEW_GAMES, raid: { id: 'x' }, race: { id: 'y' } }).raid, null, 'a broken one is dropped');
  const big = { ...back, raid: { ...back.raid!, log: Array.from({ length: 2000 }, (_, i) => ({ at: i, text: 'x'.repeat(40), tone: 'info' as const })) } };
  assert.ok(JSON.stringify(fitted(big)).length <= SIZE_LIMIT, 'the games stay within their share');
}

console.log('raid and race rules hold');
