// The Boss Raid and the Foot Race together (src/lib/games/together.ts): each person's
// own record turned into numbers only, and the whole game worked out from everyone's numbers the same way: the boss
// is the party's shares, anyone's hit brings it down and anyone's miss makes it rally; the race is lanes on one
// track, with items between people, places at the line, and a game that waits for late numbers.
import assert from 'node:assert/strict';
import { cleanGames, NEW_GAMES } from 'LIB/games/data';
import { RAID_GOLD } from 'LIB/games/raid';
import { raceGold } from 'LIB/games/race';
import { PRESETS, cleanRules } from 'LIB/games/strikeRules';
import {
  FAIR_TRACK,
  SETTLE_GRACE_MS,
  advanceMine,
  cleanNumbers,
  endOf,
  joinMine,
  numbersOf,
  partyRace,
  partyRaid,
  racePay,
  raidPay,
  raidShare,
  roomData,
  startMine,
  type Move,
  type Player,
  type PlayerNumbers,
  type Room,
} from 'LIB/games/together';
import { MON, dayOf, newWorld, record } from './world';

const H = 3_600_000;
const D = 24 * H;
const calm = PRESETS[0].rules;
const mornings = cleanRules({ ...calm, life: { ...calm.life, morning: { on: true, size: 'normal', by: '09:00' } } });
const A = 'aaaa';
const B = 'bbbb';
const C = 'cccc';

const room = (kind: 'raid' | 'race', start: number | undefined, over: Partial<Room['data']> = {}, members = [A, B]): Room => ({
  id: 'room-1',
  kind,
  createdBy: A,
  memberIds: members,
  invitedIds: [],
  data: { ...roomData(kind, MON('08:00'), 'room-1', kind === 'race' ? { length: 'day', open: false } : undefined), ...(start !== undefined ? { startedAt: start, endsAt: start + (kind === 'raid' ? 7 : 1) * D } : {}), ...over },
  updatedAt: '',
});
const numbers = (moves: Move[], over: Partial<PlayerNumbers> = {}): PlayerNumbers => ({ level: 'normal', power: 'Everything', pace: 120, share: 500, moves, uses: [], upTo: 0, ...over });

// ---- A person's own side: joining, the start, their record as moves ----------------------------------------

{
  const world = newWorld();
  record(world, MON('07:00'), 'before', 50);
  const r = room('raid', undefined);
  let mine = joinMine('raid', r, { power: { kind: 'everything' }, rules: mornings, level: 'normal' }, world, MON('07:30'));
  assert.equal(mine.share, raidShare(120, 'normal'), 'a raid share is a week of their pace, as alone');
  assert.equal(mine.share, 756);
  assert.equal(numbersOf(mine).upTo, 0, 'in the lobby nothing is counted yet');
  // Something done between joining and the start doesn't count either.
  record(world, MON('07:50'), 'lobby', 40);
  mine = advanceMine(mine, world, MON('07:55'));
  assert.equal(mine.moves.length, 0, 'nothing counts before the start');
  const started = room('raid', MON('08:00'));
  mine = startMine(mine, started);
  assert.equal(mine.startedAt, MON('08:00'));
  record(world, MON('08:40'), 'card', 100, 'card-done', { label: 'Finished “Launch plan”' });
  mine = advanceMine(mine, world, MON('10:00'));
  assert.deepEqual(mine.moves, [[2400, 100, 0], [3600, 30, 1]], 'a hit at 8:40, then the missed preview at 9:00 as a rally of 4% of their share');
  assert.equal(mine.labels['2400:0:100'], 'Finished “Launch plan”', 'their own words stay with them');
  const sent = numbersOf(mine);
  assert.ok(!JSON.stringify(sent).includes('Launch plan'), 'the others get numbers only');
  assert.equal(sent.upTo, Math.floor(MON('10:00') / (10 * 60_000)) * 10 * 60_000, 'counted up to, in ten-minute steps');
  // The journal catches up: the miss wasn't one, so its rally goes from the numbers.
  world.journal[dayOf(MON('08:00'))] = { morning: { at: new Date(MON('08:50')).toISOString() } } as never;
  mine = advanceMine(mine, world, MON('10:30'));
  assert.deepEqual(mine.moves, [[2400, 100, 0]], 'a miss taken back takes its rally out');
  // Tuesday kept: a bonus hit at noon Wednesday.
  world.journal[dayOf(MON('08:00', 1))] = { morning: { at: new Date(MON('08:00', 1)).toISOString() } } as never;
  world.journal[dayOf(MON('08:00', 2))] = { morning: { at: new Date(MON('08:00', 2)).toISOString() } } as never;
  mine = advanceMine(mine, world, MON('13:00', 2));
  const good = mine.moves.find((m) => m[2] === 2);
  assert.ok(good && good[1] === Math.round(756 * 0.03), 'a good day is a bonus hit of 3% of their share');
  // Past the end: counted to the end exactly, which is what settling waits for.
  mine = advanceMine(mine, world, MON('09:00', 8));
  assert.equal(numbersOf(mine).upTo, MON('08:00', 7));
}

// ---- The raid together ---------------------------------------------------------------------------------------

{
  const r = room('raid', MON('08:00'));
  const lobby = partyRaid(room('raid', undefined), [{ id: A, numbers: numbers([]) }], MON('08:00'));
  assert.equal(lobby.state, 'lobby');
  const players: Player[] = [
    { id: A, numbers: numbers([[1800, 200, 0], [3600, 50, 1], [7200, 300, 0]], { share: 600 }) },
    { id: B, numbers: numbers([[600, 50, 1], [5400, 150, 0]], { share: 400 }) },
  ];
  const v = partyRaid(r, players, MON('12:00'));
  assert.equal(v.maxHp, 1000, 'the boss is the party’s shares added up');
  assert.deepEqual(
    v.feed.map((e) => `${e.who}:${e.kind}:${e.amount}:${e.before}→${e.after}`),
    [`${A}:hit:200:1000→800`, `${A}:rally:50:800→850`, `${B}:hit:150:850→700`, `${A}:hit:300:700→400`],
    'in time order; a rally at full health heals nothing and isn’t shown (B’s at 8:10)',
  );
  assert.equal(v.hp, 400);
  assert.equal(v.state, 'on');
  assert.deepEqual(
    v.players.map((p) => [p.id, p.damage, p.healed]),
    [
      [A, 500, 50],
      [B, 150, 0],
    ],
    'everyone’s part',
  );
  assert.equal(partyRaid(r, players, MON('09:15')).hp, 850, 'what hasn’t happened yet doesn’t count');

  // Brought down: at the first moment its health reaches nothing; later moves don't matter.
  const down = [...players, { id: C, numbers: numbers([[9000, 900, 0], [12000, 400, 1]], { share: 1 }) }];
  const won = partyRaid({ ...r, memberIds: [A, B, C] }, down, MON('14:00'));
  assert.equal(won.state, 'won');
  assert.equal(won.at, MON('10:30'));
  assert.deepEqual(endOf('raid', won), { at: MON('10:30'), outcome: 'won' });
  assert.deepEqual(raidPay(won, A, r.data.endsAt!).gold, RAID_GOLD.normal, 'everyone in it wins their level’s gold');
  assert.equal(raidPay({ ...won, players: won.players.map((p) => (p.id === B ? { ...p, level: 'hell' } : p)) }, B, r.data.endsAt!).gold, RAID_GOLD.hell);

  // Time's up with the boss standing: it waits for B's numbers, then for the grace at most.
  const late = [
    { id: A, numbers: { ...players[0].numbers, upTo: r.data.endsAt! } },
    { id: B, numbers: { ...players[1].numbers, upTo: MON('20:00', 5) } },
  ];
  const waiting = partyRaid(r, late, r.data.endsAt! + H);
  assert.equal(waiting.state, 'counting');
  assert.deepEqual(waiting.waitingFor, [B]);
  assert.equal(endOf('raid', waiting), null, 'nothing to settle while someone’s numbers may still come');
  const gone = partyRaid(r, late, r.data.endsAt! + SETTLE_GRACE_MS);
  assert.equal(gone.state, 'escaped', 'after the grace, it got away');
  assert.equal(raidPay(gone, A, r.data.endsAt!).gold, Math.round(RAID_GOLD.normal * 0.6 * 0.4), 'some gold for what the party wore down (60%)');
  assert.equal(partyRaid(r, late.map((p) => ({ ...p, numbers: { ...p.numbers, upTo: r.data.endsAt! } })), r.data.endsAt! + H).state, 'escaped', 'with everyone counted, settled at once');
  // Once settled, it stays as it was written.
  assert.equal(partyRaid({ ...r, data: { ...r.data, ended: { at: r.data.endsAt!, outcome: 'escaped' } } }, down, r.data.endsAt! + H).state, 'escaped');
}

// ---- The race together -------------------------------------------------------------------------------------

{
  // Fair: A's usual day is 100, B's 400; each runs a quarter of their own stretch.
  const r = room('race', MON('08:00'));
  const runs = (a: Move[], b: Move[], over: { a?: Partial<PlayerNumbers>; b?: Partial<PlayerNumbers> } = {}): Player[] => [
    { id: A, numbers: numbers(a, { share: 100, ...over.a }) },
    { id: B, numbers: numbers(b, { share: 400, ...over.b }) },
  ];
  const fair = partyRace(r, runs([[1800, 25, 0]], [[2400, 100, 0]]), MON('12:00'));
  assert.equal(fair.track, FAIR_TRACK);
  assert.deepEqual(
    fair.runners.map((x) => [x.id, x.pos]),
    [
      [A, 250],
      [B, 250],
    ],
    'a fair race: a quarter of your own stretch is a quarter of the track for anyone',
  );
  assert.equal(fair.runners[0].item !== null && fair.runners[1].item !== null, true, 'a fifth of the track run: an item each');
  const open = partyRace({ ...r, data: { ...r.data, open: true } }, runs([[1800, 25, 0]], [[2400, 100, 0]]), MON('12:00'));
  assert.equal(open.track, 250, 'an open race: one track, as long as their stretches on average');
  assert.deepEqual(open.runners.map((x) => x.pos), [25, 100], 'raw XP');

  // Levels in a fair race: Hell makes your own track half as long again.
  const hell = partyRace(r, runs([[1800, 25, 0]], [], { a: { level: 'hell' } }), MON('12:00'));
  assert.equal(Math.round(hell.runners[0].pos), Math.round((25 / 150) * FAIR_TRACK));

  // Stumbles and boosts are shares of the track; a Shield blocks one.
  const tripped = partyRace(r, runs([[1800, 50, 0], [3600, 400, 1], [5400, 200, 2]], []), MON('12:00'));
  assert.deepEqual(
    tripped.feed.filter((e) => e.who === A && e.kind !== 'item').map((e) => `${e.kind}:${Math.round(e.before)}→${Math.round(e.after)}`),
    ['run:0→500', 'stumble:500→460', 'boost:460→480'],
  );

  // Items, by place, and what they do to people. Who holds what is the same for everyone (the room's seed).
  const twice = partyRace(r, runs([[1800, 25, 0]], [[2400, 100, 0]]), MON('12:00'));
  assert.deepEqual(twice.runners.map((x) => x.item), fair.runners.map((x) => x.item), 'the same rows give the same items');
  // Make a known situation: C leads, A last; A holds a Portal.
  const three = (a: PlayerNumbers, b: PlayerNumbers, c: PlayerNumbers): Player[] => [
    { id: A, numbers: a },
    { id: B, numbers: b },
    { id: C, numbers: c },
  ];
  const seedFor = (want: string, who: string, n: number, place: 'first' | 'middle' | 'last'): string => {
    // Finds a seed where the runner's n-th pick-up at that place is the item wanted (the tests need a known hand).
    for (let i = 0; i < 400; i++) {
      const seed = `s${i}`;
      const t = partyRace({ ...r, memberIds: [A, B, C], data: { ...r.data, seed } }, place === 'last'
        ? three(numbers([[1800, 200, 0]], { share: 1000 }), numbers([[1200, 500, 0]], { share: 1000 }), numbers([[600, 800, 0]], { share: 1000 }))
        : place === 'first'
          ? three(numbers([[1800, 900, 0]], { share: 1000 }), numbers([[1200, 500, 0]], { share: 1000 }), numbers([[600, 300, 0]], { share: 1000 }))
          : three(numbers([[1800, 500, 0]], { share: 1000 }), numbers([[1200, 300, 0]], { share: 1000 }), numbers([[600, 800, 0]], { share: 1000 })), MON('12:00'));
      const runner = t.runners.find((x) => x.id === who)!;
      if (runner.item === want && runner.itemIndex === n) return seed;
    }
    throw new Error(`no seed gives ${want}`);
  };
  {
    const seed = seedFor('portal', A, 1, 'last');
    const rr = { ...r, memberIds: [A, B, C], data: { ...r.data, seed } };
    const t = partyRace(rr, three(numbers([[1800, 200, 0]], { share: 1000, uses: [[2400, 1]] }), numbers([[1200, 500, 0]], { share: 1000 }), numbers([[600, 800, 0]], { share: 1000 })), MON('12:00'));
    assert.deepEqual(t.runners.map((x) => [x.id, x.pos]), [[A, 500], [B, 200], [C, 800]], 'a Portal swaps the last with the runner just ahead');
    const blocked = partyRace(rr, three(numbers([[1800, 200, 0]], { share: 1000, uses: [[2400, 1]] }), numbers([[1200, 500, 0]], { share: 1000, uses: [] }), numbers([[600, 800, 0]], { share: 1000 })), MON('12:00'));
    assert.ok(blocked.feed.some((e) => e.kind === 'use' && e.item === 'portal' && e.target === B));
    const used = partyRace(rr, three(numbers([[1800, 200, 0]], { share: 1000, uses: [[2400, 2]] }), numbers([[1200, 500, 0]], { share: 1000 }), numbers([[600, 800, 0]], { share: 1000 })), MON('12:00'));
    assert.equal(used.runners[0].pos, 200, 'a use names its pick-up: one it doesn’t hold does nothing');
  }
  {
    const seed = seedFor('snare', B, 1, 'middle');
    const rr = { ...r, memberIds: [A, B, C], data: { ...r.data, seed } };
    const t = partyRace(rr, three(numbers([[1800, 500, 0]], { share: 1000 }), numbers([[1200, 300, 0]], { share: 1000, uses: [[3000, 1]] }), numbers([[600, 800, 0], [3600, 100, 0], [4200, 100, 0]], { share: 1000 })), MON('12:00'));
    assert.equal(t.runners.find((x) => x.id === C)!.pos, 900, 'a Snare: the leader’s next move doesn’t count');
    assert.ok(t.feed.some((e) => e.kind === 'snared' && e.who === C));
  }
  {
    const seed = seedFor('treadmill', A, 1, 'first');
    const rr = { ...r, memberIds: [A, B, C], data: { ...r.data, seed } };
    // A leads and drops a Treadmill behind; B passes it, and B's next move goes backwards half as far.
    const t = partyRace(rr, three(numbers([[1800, 900, 0]], { share: 1000, uses: [[2400, 1]] }), numbers([[1200, 500, 0], [3000, 400, 0], [3600, 100, 0]], { share: 1000 }), numbers([[600, 300, 0]], { share: 1000 })), MON('12:00'));
    const b = t.feed.filter((e) => e.who === B && (e.kind === 'trapped' || e.kind === 'treadmill'));
    assert.deepEqual(b.map((e) => e.kind), ['trapped', 'treadmill'], 'B steps on A’s Treadmill, then goes backwards');
    assert.equal(t.runners.find((x) => x.id === B)!.pos, 850);
    assert.equal(t.traps.length, 0, 'a trap goes once it’s sprung');
  }
  {
    const seed = seedFor('shield', A, 1, 'first');
    const rr = { ...r, memberIds: [A, B, C], data: { ...r.data, seed } };
    const t = partyRace(rr, three(numbers([[1800, 900, 0], [3000, 400, 1]], { share: 1000, uses: [[2400, 1]] }), numbers([[1200, 500, 0]], { share: 1000 }), numbers([[600, 300, 0]], { share: 1000 })), MON('12:00'));
    assert.equal(t.runners[0].pos, 900, 'a Shield blocks the next stumble');
  }
  {
    const seed = seedFor('emp', A, 1, 'last');
    const rr = { ...r, memberIds: [A, B, C], data: { ...r.data, seed } };
    const t = partyRace(rr, three(numbers([[1800, 200, 0]], { share: 1000, uses: [[2700, 1]] }), numbers([[1200, 500, 0]], { share: 1000 }), numbers([[600, 800, 0]], { share: 1000 })), MON('12:00'));
    assert.ok(t.runners.filter((x) => x.id !== A).every((x) => x.item === null), 'EMP: everyone else drops what they hold');
  }
  {
    const seed = seedFor('lasso', B, 1, 'middle');
    const rr = { ...r, memberIds: [A, B, C], data: { ...r.data, seed } };
    // B ties itself to A, just ahead; A's next move of 100 pulls B 50.
    const t = partyRace(rr, three(numbers([[1800, 500, 0], [3600, 100, 0]], { share: 1000 }), numbers([[1200, 300, 0]], { share: 1000, uses: [[3000, 1]] }), numbers([[600, 800, 0]], { share: 1000 })), MON('12:00'));
    assert.equal(t.runners.find((x) => x.id === B)!.pos, 350, 'a Lasso: the runner ahead pulls you half as far');
  }
  {
    const seed = seedFor('smokescreen', B, 1, 'middle');
    const rr = { ...r, memberIds: [A, B, C], data: { ...r.data, seed } };
    // B (300) smokes the nearest runner, A (500): A's next move goes half as far.
    const t = partyRace(rr, three(numbers([[1800, 500, 0], [3600, 100, 0]], { share: 1000 }), numbers([[1200, 300, 0]], { share: 1000, uses: [[3000, 1]] }), numbers([[600, 800, 0]], { share: 1000 })), MON('12:00'));
    assert.equal(t.runners.find((x) => x.id === A)!.pos, 550, 'a Smokescreen halves the nearest runner’s next move');
  }
  {
    const seed = seedFor('overdrive', A, 1, 'last');
    const rr = { ...r, memberIds: [A, B, C], data: { ...r.data, seed } };
    const t = partyRace(rr, three(numbers([[1800, 200, 0], [3600, 50, 0]], { share: 1000, uses: [[2400, 1]] }), numbers([[1200, 500, 0]], { share: 1000 }), numbers([[600, 800, 0]], { share: 1000 })), MON('12:00'));
    assert.equal(t.runners[0].pos, 300, 'Overdrive: the next move twice as far');
  }
  {
    const seed = seedFor('gold', A, 1, 'first');
    const rr = { ...r, memberIds: [A, B, C], data: { ...r.data, seed } };
    const t = partyRace(rr, three(numbers([[1800, 900, 0]], { share: 1000, uses: [[2400, 1], [2460, 1]] }), numbers([[1200, 500, 0]], { share: 1000 }), numbers([[600, 300, 0]], { share: 1000 })), MON('12:00'));
    assert.equal(t.runners[0].coins, 1, 'a gold coin counts once, however often its use is sent');
  }

  // The line: places by who crossed first; second gets half with three or more.
  const line = partyRace({ ...r, memberIds: [A, B, C] }, [
    { id: A, numbers: numbers([[1800, 50, 0], [12000, 50, 0]], { share: 100 }) },
    { id: B, numbers: numbers([[6000, 400, 0]], { share: 400 }) },
    { id: C, numbers: numbers([[1800, 50, 0]], { share: 100 }) },
  ], MON('12:00'));
  assert.deepEqual(line.places, [B, A, C]);
  assert.equal(line.state, 'finished', 'over once all but the last have crossed');
  assert.equal(line.at, MON('11:20'), 'when the second crossed');
  const two = partyRace(r, [
    { id: A, numbers: numbers([[1800, 50, 0], [12000, 50, 0]], { share: 100 }) },
    { id: B, numbers: numbers([[6000, 400, 0]], { share: 400 }) },
  ], MON('12:00'));
  assert.equal(two.at, MON('09:40'), 'with two, the first across the line wins');
  assert.equal(two.runners.find((x) => x.id === A)!.pos, 500, 'and nothing after it counts');
  const done = partyRace({ ...r, memberIds: [A, B, C] }, line.runners.map((x) => ({ id: x.id, numbers: numbers([], { share: 1, upTo: r.data.endsAt! }) })).map((p, i) => (i < 3 ? { ...p, numbers: [
    numbers([[1800, 50, 0], [12000, 50, 0]], { share: 100, upTo: r.data.endsAt! }),
    numbers([[6000, 400, 0]], { share: 400, upTo: r.data.endsAt! }),
    numbers([[1800, 50, 0]], { share: 100, upTo: r.data.endsAt! }),
  ][i] } : p)), r.data.endsAt! + H);
  assert.equal(done.state, 'finished');
  assert.deepEqual(endOf('race', done), { at: MON('11:20'), outcome: 'finished', places: [B, A, C] });
  assert.equal(racePay(done, B, r.data.endsAt!).gold, raceGold('normal', 'day'), 'the winner gets their level’s gold for the length');
  assert.equal(racePay(done, A, r.data.endsAt!).gold, Math.round(raceGold('normal', 'day') / 2), 'second, half of it with three or more');
  assert.equal(racePay(done, C, r.data.endsAt!).gold, 0);
}

// ---- Rows as read, and the person's games -------------------------------------------------------------------

assert.equal(cleanNumbers({ level: 'nope' }), null, 'a row that isn’t numbers is left out');
assert.deepEqual(cleanNumbers({ level: 'easy', moves: [[60, 2, 0], ['x', 1, 0], [1, -5, 0], [1, 2, 7]], uses: [[60, 1]] })!.moves, [[60, 2, 0]], 'only moves that are numbers count');
{
  const world = newWorld();
  const mine = joinMine('race', room('race', undefined), { power: { kind: 'everything' }, rules: calm, level: 'easy' }, world, MON('08:00'));
  const kept = cleanGames({ ...NEW_GAMES, together: { raid: null, race: mine } });
  assert.equal(kept.together.race?.roomId, 'room-1', 'a game together is kept with the person’s games');
  assert.equal(cleanGames({ ...NEW_GAMES, together: { raid: mine, race: null } }).together.raid, null, 'in its own slot only');
  assert.deepEqual(cleanGames({}).together, { raid: null, race: null });
}

console.log('rows to rooms, raids and races together');
