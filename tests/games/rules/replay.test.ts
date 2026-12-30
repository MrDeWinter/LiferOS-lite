// The replay and how hard (src/lib/games/feed.ts, raid.ts): what happened while the person was away is kept as a feed,
// in time order, each event saying what caused it and the boss's health before and after, so it can be played back; the
// person marks it seen. A win pays each level's share by how long the game was played at it.
import assert from 'node:assert/strict';
import { DIFFICULTIES } from 'LIB/games/enemies';
import { levelShares, rewardLevel, sharesText } from 'LIB/games/feed';
import { RAID_FEED_KEPT, RAID_GOLD, advanceRaid, changeRaidDifficulty, markRaidSeen, raidReward, startRaid, type RaidPlay } from 'LIB/games/raid';
import { PRESETS, cleanRules } from 'LIB/games/strikeRules';
import { MON, newWorld, record } from './world';

const calm = PRESETS[0].rules;
const mornings = cleanRules({ life: { ...calm.life, morning: { on: true, size: 'normal', by: '09:00' } } });
const start = (world: ReturnType<typeof newWorld>, at: number, rules = calm): RaidPlay => ({ raid: startRaid({ difficulty: 'normal', power: { kind: 'everything' }, rules }, world, at, 'replay-raid'), gold: 100 });

// ---- The feed: a morning away, played back in order with causes ----
{
  const world = newWorld();
  let p = start(world, MON('07:00'), mornings);
  record(world, MON('07:30'), 'board:b:c1', 60, 'card-done', { label: 'Finished “Launch plan”' });
  p = advanceRaid(p, world, MON('09:30')).play;
  const feed = p.raid.feed.filter((e) => e.seq > p.raid.seenSeq);
  assert.deepEqual(feed.map((e) => `${e.kind}:${e.cause.replace(/\.$/, '')}`), ['hit:Finished “Launch plan”', 'rally:No morning preview by 09:00 today'], 'in time order, each with what caused it');
  assert.deepEqual(feed.map((e) => `${new Date(e.at).getHours()}:${String(new Date(e.at).getMinutes()).padStart(2, '0')}`), ['7:30', '9:00'], 'at the moments they happened');
  assert.deepEqual(feed[0].foe?.hp, [p.raid.maxHp, p.raid.maxHp - 60], 'the boss’s health before and after the hit');
  assert.equal(feed[1].foe?.hp[1], p.raid.hp, 'and after the rally');
  assert.ok(feed.every((e, i) => i === 0 || e.seq === feed[i - 1].seq + 1), 'numbered in order');
  const seen = markRaidSeen(p.raid, p.raid.seq);
  assert.equal(seen.feed.filter((e) => e.seq > seen.seenSeq).length, 0, 'played to the end, it’s seen');
}

// ---- The feed keeps the newest ----
{
  const world = newWorld();
  let p = start(world, MON('08:00'));
  for (let i = 0; i < 60; i++) record(world, MON('08:00') + i * 60_000, `x${i}`, 1);
  p = advanceRaid(p, world, MON('09:30')).play;
  assert.equal(p.raid.feed.length, RAID_FEED_KEPT, 'the newest are kept');
  assert.equal(p.raid.feed.at(-1)!.seq, p.raid.seq);
}

// ---- Several levels in one raid: a win pays each level's share by how long it was played ----
{
  const world = newWorld();
  let p = start(world, MON('09:00'));
  p = changeRaidDifficulty(p, 'gentle', MON('09:10'));
  p = changeRaidDifficulty(p, 'hard', MON('09:11'));
  assert.deepEqual(p.raid.levels.map((l) => l.level), ['normal', 'gentle', 'hard'], 'each switch is kept with its time');
  // 10 minutes Normal, 1 Gentle, 49 Hard of the hour.
  const shares = levelShares(p.raid, MON('10:00'));
  assert.deepEqual(shares.map((s) => [s.level, Math.round(s.share * 60)]), [['gentle', 1], ['normal', 10], ['hard', 49]]);
  const said = sharesText(shares);
  assert.match(said, /^Gentle \d+%, Normal \d+%, Hard \d+%$/);
  const pcts = [...said.matchAll(/(\d+)%/g)].map((m) => Number(m[1]));
  assert.equal(pcts.reduce((a, b) => a + b, 0), 100, 'in whole percents that add up to 100');
  assert.ok(pcts.every((n, i) => Math.abs(n - shares[i].share * 100) < 1), said);
  assert.equal(raidReward(p.raid, MON('10:00')).gold, Math.round((10 * RAID_GOLD.normal + RAID_GOLD.gentle + 49 * RAID_GOLD.hard) / 60), 'gold blended by time');
  // A raid played at one level pays that level in full.
  const whole = { ...p.raid, levels: [{ level: 'hell' as const, from: p.raid.startedAt }] };
  assert.equal(raidReward(whole, MON('10:00')).gold, RAID_GOLD.hell);
  assert.equal(sharesText(levelShares(whole, MON('10:00'))), 'Hell');
  assert.equal(rewardLevel(whole), 'hell');
  assert.deepEqual(DIFFICULTIES.map((d) => d.id), ['gentle', 'easy', 'normal', 'hard', 'hell']);
}
console.log('the replay’s feed, seen, and a win paid by the levels played');
