// A raid together with the Temple's traits, gear and roles (src/lib/games/together.ts and raid.ts's private `shadow`
// raid): each person's own LiferOS works their hits out exactly as a raid alone would
// (traits, gear, the week's weakness), their gear wears as alone, the room carries only their numbers and one word of
// their Temple (their role), and the party's roles are worked out from the rows the same way on every screen.
import assert from 'node:assert/strict';
import { cleanGames, NEW_GAMES } from 'LIB/games/data';
import { advanceRaid, startRaid } from 'LIB/games/raid';
import { PRESETS, cleanRules } from 'LIB/games/strikeRules';
import { NEW_GEAR, addPieces, putOn } from 'LIB/games/gear/stash';
import type { Piece } from 'LIB/games/gear/piece';
import { raidWeakness } from 'LIB/games/traits';
import type { TempleLevels } from 'LIB/games/traits';
import {
  GUARD_SOAK,
  advanceMine,
  advanceTogether,
  cleanNumbers,
  joinMine,
  numbersOf,
  partyBoost,
  partyRaid,
  roleOf,
  roomData,
  seerWeak,
  startMine,
  type Move,
  type Player,
  type PlayerNumbers,
  type Room,
} from 'LIB/games/together';
import { MON, newWorld, record } from './world';

const H = 3_600_000;
const D = 24 * H;
const calm = PRESETS[0].rules;
const mornings = cleanRules({ ...calm, life: { ...calm.life, morning: { on: true, size: 'normal', by: '09:00' } } });
const A = 'aaaa';
const B = 'bbbb';
const C = 'cccc';
const levels = (over: Partial<TempleLevels>): TempleLevels => ({ vitality: 2, knowledge: 2, spirit: 2, dexterity: 2, endurance: 2, ...over });
const room = (start: number | undefined, members = [A, B]): Room => ({
  id: 'room-1',
  kind: 'raid',
  createdBy: A,
  memberIds: members,
  invitedIds: [],
  data: { ...roomData('raid', MON('08:00'), 'room-1'), ...(start !== undefined ? { startedAt: start, endsAt: start + 7 * D } : {}) },
  updatedAt: '',
});
const numbers = (moves: Move[], over: Partial<PlayerNumbers> = {}): PlayerNumbers => ({ level: 'normal', power: 'Everything', pace: 120, share: 500, moves, uses: [], upTo: 0, ...over });
const staff: Piece = { id: 'staff', k: 'oak-staff', r: 'magic', il: 4, s: 'seed-staff', d: 30, at: MON('07:00') };

// ---- Roles ------------------------------------------------------------------------------------------------------

assert.equal(roleOf(levels({ spirit: 7 })), 'spirit', 'a role is the strongest attribute');
assert.equal(roleOf(levels({})), 'vitality', 'on a tie, the first of the five');
assert.equal(roleOf(undefined), undefined, 'no Temple read: no role');
{
  const world = newWorld({ levels: levels({ knowledge: 6 }) });
  const mine = joinMine('raid', room(undefined), { power: { kind: 'everything' }, rules: calm, level: 'normal' }, world, MON('07:30'));
  assert.equal(mine.role, 'knowledge');
  assert.ok(mine.gearOn && mine.traits && mine.boss, 'a raid joined now counts traits and gear');
  assert.equal(numbersOf(mine).role, 'knowledge', 'the room gets the role…');
  assert.ok(!('traits' in numbersOf(mine)) && !('shadow' in numbersOf(mine)), '…and nothing else of the Temple');
  const race = joinMine('race', { ...room(undefined), kind: 'race', data: roomData('race', MON('08:00'), 'r', { length: 'day', open: false }) }, { power: { kind: 'everything' }, rules: calm, level: 'normal' }, world, MON('07:30'));
  assert.equal(race.role, undefined, 'the Foot Race has no roles');
  assert.equal(cleanNumbers({ ...numbers([]), role: 'spirit' })!.role, 'spirit');
  assert.equal(cleanNumbers({ ...numbers([]), role: 'luck' })!.role, undefined, 'a role that isn’t one is left out');
  assert.deepEqual(cleanNumbers(numbers([[60, 0, 3]]))!.moves, [[60, 0, 3]], 'a rally held back is a move of its own');
}

// ---- Each person's hits, worked out as a raid alone would -------------------------------------------------------

{
  const lv = levels({ knowledge: 6, endurance: 4 });
  const start = MON('08:00');
  const together = () => {
    const world = newWorld({ levels: lv });
    let mine = joinMine('raid', room(undefined), { power: { kind: 'everything' }, rules: mornings, level: 'normal' }, world, MON('07:30'));
    mine = startMine(mine, room(start));
    return { world, mine };
  };
  // The same record, alone and together, with the room's id as the raid's (so every chance falls the same).
  const { world, mine: joined } = together();
  record(world, MON('08:40'), 'card', 100, 'card-done', { label: 'Finished “Launch plan”', xp: { 'dexterity.milestones': 100 } });
  record(world, MON('09:30'), 'puzzle', 80);
  const mine = advanceMine(joined, world, MON('10:00'));
  const aloneWorld = newWorld({ levels: lv, days: structuredClone(world.days) });
  const alone = startRaid({ difficulty: 'normal', power: { kind: 'everything' }, rules: mornings }, newWorld({ levels: lv }), start, 'room-1');
  const { events } = advanceRaid({ raid: { ...alone, maxHp: mine.share, hp: mine.share }, gold: 0 }, aloneWorld, MON('10:00'));
  const hits = events.filter((e) => e.kind === 'hit').map((e) => (e as { amount: number }).amount);
  assert.deepEqual(mine.moves.filter((m) => m[2] === 0).map((m) => m[1]), hits, 'hits together are shaped exactly as alone: traits and the week’s weakness');
  assert.ok(mine.moves.some((m) => m[2] === 1), 'the missed preview is a rally, as before');
  assert.equal(mine.labels[`${mine.moves[0][0]}:0:${mine.moves[0][1]}`], 'Finished “Launch plan”', 'their own words stay with them');
  assert.ok(mine.shadow && !mine.shadow.log.length && !mine.shadow.feed.length, 'the private raid keeps no words');
  assert.ok(!JSON.stringify(numbersOf(mine)).includes('Launch'), 'the room still gets numbers only');
  // Kept with the person's games, and read back.
  const kept = cleanGames({ ...NEW_GAMES, together: { raid: mine, race: null } }).together.raid!;
  assert.ok(kept.shadow && kept.role === 'knowledge' && kept.gearOn, 'the role and the private raid are kept');
}

// ---- Gear: it counts, and it wears ------------------------------------------------------------------------------

{
  const lv = levels({ knowledge: 6 });
  const run = (gear: typeof NEW_GEAR | undefined) => {
    const world = newWorld({ levels: lv });
    let mine = joinMine('raid', room(undefined), { power: { kind: 'everything' }, rules: calm, level: 'normal' }, world, MON('07:30'));
    mine = startMine(mine, room(MON('08:00')));
    record(world, MON('09:00'), 'puzzle', 100);
    record(world, MON('09:00', 1), 'puzzle2', 100);
    return advanceTogether(mine, world, MON('10:00', 1), gear, room(MON('08:00')), []);
  };
  const plain = run(undefined);
  const worn = run(putOn(addPieces(NEW_GEAR, [staff]), 'staff'));
  const sum = (ms: Move[]) => ms.filter((m) => m[2] === 0).reduce((n, m) => n + m[1], 0);
  assert.ok(sum(worn.mine.moves) > sum(plain.mine.moves), 'the staff makes Knowledge hits land harder, together too');
  assert.equal(worn.gear!.worn.weapon!.d, 28, 'the weapon wears once for each day with a hit, as alone');
  assert.deepEqual(worn.gear!.counted, ['room-1'], 'the raid counts toward the first-ten gate at its first hit');
  assert.equal(plain.gear, undefined);
}

// ---- The party's roles, from the rows ---------------------------------------------------------------------------

{
  const start = MON('08:00');
  const r = room(start, [A, B, C]);
  const w = raidWeakness(start);
  const two = seerWeak('room-1', w);
  assert.ok(two !== w.weak && two !== w.resists, 'a Seer’s second weak spot is one the boss neither is weak to nor resists');
  assert.deepEqual(partyBoost(r, [{ numbers: numbers([], { role: 'vitality' }) }]), {}, 'a Guard gives hits nothing');
  assert.equal(partyBoost(r, [{ numbers: numbers([], { role: 'dexterity' }) }, { numbers: numbers([], { role: 'dexterity' }) }, { numbers: numbers([], { role: 'dexterity' }) }]).crit, 1.5, 'Strikers: 25% each, two at most');
  assert.equal(partyBoost(r, [{ numbers: numbers([], { role: 'knowledge' }) }]).weak2, two);
  assert.deepEqual(partyBoost(r, [{ numbers: numbers([[3600, 10, 0], [D / 1000 + 60, 5, 0], [2 * D / 1000, 7, 1]], { role: 'endurance' }) }]).momentum, { startedAt: start, days: [0, 1] }, 'a Pacer: the days anyone hit (rallies don’t count)');

  // Guards soak, Wardens hold the day's first rally back, and a person's own ward is shown.
  const players: Player[] = [
    { id: A, numbers: numbers([[1800, 300, 0], [3600, 100, 1], [5400, 100, 1], [6000, 0, 3]], { role: 'vitality', share: 600 }) },
    { id: B, numbers: numbers([[600, 100, 0]], { role: 'spirit', share: 400 }) },
    { id: C, numbers: numbers([[D / 1000 + 600, 100, 1]], { role: 'knowledge' }) },
  ];
  const v = partyRaid(r, players, MON('12:00', 1));
  assert.deepEqual(
    v.feed.map((e) => `${e.who}:${e.kind}:${e.amount ?? ''}:${e.target ?? ''}`),
    [`${B}:hit:100:`, `${A}:hit:300:`, `${A}:blocked::${B}`, `${A}:rally:${100 - 100 * GUARD_SOAK}:`, `${A}:blocked::`, `${C}:blocked::${B}`],
    'Monday’s first rally held back by the Warden, the second soaked by the Guard, A’s own ward shown; Tuesday’s first held back again',
  );
  assert.equal(v.players.find((p) => p.id === B)!.saved, 200, 'the Warden kept 200 off the boss');
  assert.equal(v.players.find((p) => p.id === A)!.saved, 15, 'the Guard soaked 15');
  assert.equal(v.players.find((p) => p.id === A)!.role, 'vitality', 'everyone’s role is shown');
  assert.deepEqual([v.weak, v.weak2], [w, two], 'the week’s weakness, and the Seer’s second weak spot');
  // A room of LiferOSes from before roles: as it was.
  const old = partyRaid(r, players.map((p) => ({ ...p, numbers: { ...p.numbers, role: undefined } })), MON('12:00', 1));
  assert.equal(old.weak, undefined, 'no roles: no weakness shown');
  assert.ok(old.feed.filter((e) => e.kind === 'rally').length === 3, 'no roles: every rally heals');
}

// ---- A Pacer: the party's days in a row add to everyone's hits ---------------------------------------------------

{
  const lv = levels({ knowledge: 6 });
  const start = MON('08:00');
  const world = newWorld({ levels: lv });
  let mine = joinMine('raid', room(undefined), { power: { kind: 'everything' }, rules: calm, level: 'normal' }, world, MON('07:30'));
  mine = startMine(mine, room(start));
  record(world, MON('09:00', 3), 'puzzle', 100);
  const others = (role: PlayerNumbers['role']) => [{ numbers: numbers([[600, 10, 0], [D / 1000 + 600, 10, 0], [2 * (D / 1000) + 600, 10, 0]], { role }) }];
  const plain = advanceTogether(mine, world, MON('10:00', 3), undefined, room(start), others('vitality')).mine;
  const paced = advanceTogether(mine, world, MON('10:00', 3), undefined, room(start), others('endurance')).mine;
  const hitOf = (m: typeof mine) => m.moves.find((x) => x[2] === 0)![1];
  assert.equal(hitOf(paced), Math.round(hitOf(plain) * 1.06), 'three days in a row by the party: 6% more');
}

// ---- An older raid, joined without gear, plays on as it did ------------------------------------------------------------

{
  const world = newWorld({ levels: levels({ knowledge: 6 }) });
  const { gearOn: _g, role: _r, traits: _t, ...before } = joinMine('raid', room(undefined), { power: { kind: 'everything' }, rules: calm, level: 'normal' }, world, MON('07:30'));
  let mine = startMine(before, room(MON('08:00')));
  record(world, MON('09:00'), 'puzzle', 100);
  mine = advanceMine(mine, world, MON('10:00'));
  assert.deepEqual(mine.moves, [[3600, 100, 0]], 'the record’s hits as they are');
  assert.equal(mine.shadow, undefined);
}

console.log('raids together with traits, gear and roles');
