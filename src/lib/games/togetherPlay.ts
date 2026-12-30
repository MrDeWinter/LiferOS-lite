import { withBestEntry, type GamesData } from './data';
import { difficultyOf } from './enemies';
import { gamesPerson, gamesReady } from './play';
import { GOLD_COIN, raceLengthOf, type RaceLength } from './race';
import { changeGames, gamesData } from './store';
import {
  advanceTogether,
  bossName,
  endOf,
  joinMine,
  secondOf,
  numbersOf,
  partyRace,
  partyRaid,
  raidPay,
  racePay,
  roomData,
  startMine,
  type Mine,
  type PartyRace,
  type PartyRaid,
  type Room,
  type TogetherKind,
} from './together';
import { createRoom, inviteToRoom, joinRoom, leaveRoom, playersIn, roomById, sendNumbers, settleRoom, startRoom, togetherState } from './togetherStore';
import { gameWorld } from './world';
import { dropsFor } from './gear/loot';
import { addPieces, tidy, type GearState } from './gear/stash';
import { feedPiece } from './feed';
import { stableJson } from '../jsonText';

/**
 * The steps of the games together, as the screens and the host take them (GamesTogetherHost brings the person's
 * games together up to now, sends their numbers, settles a game that ended and pays them once).
 */

const KINDS: TogetherKind[] = ['raid', 'race'];

function saveMine(kind: TogetherKind, mine: Mine | null) {
  changeGames((d) => (stableJson(d.together[kind]) === stableJson(mine) ? d : { ...d, together: { ...d.together, [kind]: mine } }));
}

/** The whole game as everyone sees it, from the room's rows. */
export function viewOf(room: Room, now = Date.now()): PartyRaid | PartyRace {
  return room.kind === 'raid' ? partyRaid(room, playersIn(room.id), now) : partyRace(room, playersIn(room.id), now);
}

let lastProblem: string | null = null;
export const togetherProblem = () => lastProblem;
const settling = new Set<string>();

/**
 * Brings the person's side of each game together up to now and sends their numbers; a game that ended is settled
 * (once, by whoever sees it first) and pays them (once).
 */
export function syncTogether(now = Date.now()): void {
  const store = togetherState();
  if (store.status !== 'ready' || !store.me) return;
  const data = gamesData();
  for (const kind of KINDS) {
    const before = data.together[kind];
    if (!before) continue;
    const room = roomById(before.roomId);
    // Called off, or left on another device: nothing more to do in it.
    if (!room || !room.memberIds.includes(store.me)) {
      if (!before.paid) saveMine(kind, null);
      continue;
    }
    let mine = startMine(before, room);
    // The person's gear wears and counts in a raid together, as alone.
    let gear: GearState | undefined = kind === 'raid' && mine.gearOn ? data.gear : undefined;
    if (gamesReady()) {
      const out = advanceTogether(mine, gameWorld(gamesPerson(), now), now, gear, room, playersIn(room.id));
      mine = out.mine;
      gear = out.gear;
    }
    if (!mine.paid) {
      void sendNumbers(room.id, numbersOf(mine)).then(
        () => (lastProblem = null),
        (e) => (lastProblem = e instanceof Error ? e.message : String(e)),
      );
    }
    const view = viewOf(room, now);
    const end = endOf(kind, view);
    if (end && !room.data.ended && !settling.has(room.id)) {
      settling.add(room.id);
      void settleRoom(room.id, end).finally(() => settling.delete(room.id));
    }
    let gold = 0;
    if (kind === 'race') {
      const me = (view as PartyRace).runners.find((r) => r.id === store.me);
      if (me && me.coins > mine.coins) {
        gold += (me.coins - mine.coins) * GOLD_COIN;
        mine = { ...mine, coins: me.coins };
      }
    }
    let best: Parameters<typeof withBestEntry>[1] | null = null;
    if (room.data.ended && !mine.paid) {
      const endsAt = room.data.endsAt ?? now;
      const pay = kind === 'raid' ? raidPay(view as PartyRaid, store.me, endsAt) : racePay(view as PartyRace, store.me, endsAt);
      const at = room.data.ended.at;
      mine = { ...mine, paid: { gold: pay.gold, score: pay.score, at } };
      gold += pay.gold;
      const won = kind === 'raid' ? room.data.ended.outcome === 'won' : (pay as ReturnType<typeof racePay>).place === 1;
      // A raid won together drops each person's own pieces, on their own LiferOS, seeded by the room and the person.
      if (kind === 'raid' && won && mine.gearOn && gear) {
        const boss = (view as PartyRaid).boss;
        const { pieces, pity } = dropsFor(
          { seed: `${room.id}:${store.me}:win`, level: mine.level, boss, hellShare: mine.level === 'hell' ? 1 : 0, at, src: `${bossName(boss)} raid together, ${difficultyOf(mine.level).label}` },
          tidy(gear, now),
        );
        gear = addPieces({ ...tidy(gear, now), pity }, pieces);
        mine = { ...mine, found: pieces.map(feedPiece) };
      }
      best = {
        game: kind,
        party: room.memberIds.length,
        name: kind === 'raid' ? bossName((view as PartyRaid).boss) : `${raceLengthOf((view as PartyRace).length).label} race`,
        difficulty: mine.level,
        power: (view as PartyRaid).players?.find((p) => p.id === store.me)?.power ?? (view as PartyRace).runners?.find((r) => r.id === store.me)?.power ?? '',
        outcome: kind === 'raid' ? (won ? 'won' : 'escaped') : won ? 'won' : 'lost',
        score: pay.score,
        hours: Math.round(((at - (room.data.startedAt ?? at)) / 3_600_000) * 10) / 10,
        at,
      };
    }
    const gearChanged = gear !== undefined && gear !== data.gear;
    if (stableJson(mine) !== stableJson(before) || gold || gearChanged) {
      changeGames((d) => {
        let next: GamesData = { ...d, gold: d.gold + gold, together: { ...d.together, [kind]: mine }, ...(gearChanged ? { gear: gear! } : {}) };
        if (best) next = withBestEntry(next, best);
        return next;
      });
    }
  }
}

function choices(d: GamesData) {
  return { power: d.setup.power, rules: d.setup.rules, level: d.setup.difficulty };
}

const newRoomId = (kind: TogetherKind, now: number) => `${kind}-together-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** Sets up a game together, inviting people in this LiferOS; it starts when its maker starts it. */
export async function setUpTogether(kind: TogetherKind, invited: string[], race?: { length: RaceLength; open: boolean }, now = Date.now()): Promise<void> {
  const d = gamesData();
  if (d.together[kind] && !d.together[kind]!.paid) throw new Error(kind === 'raid' ? 'You’re already in a raid together. Leave it first.' : 'You’re already in a race together. Leave it first.');
  const id = newRoomId(kind, now);
  const data = roomData(kind, now, id, race);
  await createRoom({ id, kind, invited, data });
  const mine = joinMine(kind, { id, data }, choices(d), gameWorld(gamesPerson(), now), now);
  saveMine(kind, mine);
  await sendNumbers(id, numbersOf(mine));
}

/** Takes an invitation: the person's own Power, rules and level, sized to their own pace. */
export async function joinTogether(roomId: string, now = Date.now()): Promise<void> {
  const room = roomById(roomId);
  if (!room) throw new Error('This game isn’t there any more.');
  const kind: TogetherKind = room.kind;
  const d = gamesData();
  if (d.together[kind] && !d.together[room.kind]!.paid) throw new Error(room.kind === 'raid' ? 'You’re already in a raid together. Leave it first.' : 'You’re already in a race together. Leave it first.');
  await joinRoom(roomId);
  const mine = joinMine(kind, room, choices(d), gameWorld(gamesPerson(), now), now);
  saveMine(kind, mine);
  await sendNumbers(roomId, numbersOf(mine));
}

export const declineTogether = (roomId: string) => leaveRoom(roomId);

/** Leaves the game (or puts one that ended away). */
export async function leaveTogether(kind: TogetherKind): Promise<void> {
  const mine = gamesData().together[kind];
  if (!mine) return;
  if (roomById(mine.roomId)) await leaveRoom(mine.roomId);
  saveMine(kind, null);
}

export async function startTogether(kind: TogetherKind): Promise<void> {
  const mine = gamesData().together[kind];
  const room = mine ? roomById(mine.roomId) : null;
  if (!room) return;
  await startRoom(room.id, room.data.days);
}

export const inviteMore = (roomId: string, people: string[]) => inviteToRoom(roomId, people);

/** Uses the item in the person's hand in the race together (the room works out what it did). */
export function useTogetherItem(now = Date.now()): void {
  const mine = gamesData().together.race;
  const room = mine ? roomById(mine.roomId) : null;
  const me = togetherState().me;
  if (!mine || !room || !me || mine.startedAt === null) return;
  const runner = (viewOf(room, now) as PartyRace).runners.find((r) => r.id === me);
  if (!runner?.item) return;
  const next: Mine = { ...mine, uses: [...mine.uses, [secondOf(mine, now), runner.itemIndex]] };
  saveMine('race', next);
  void sendNumbers(room.id, numbersOf(next)).catch((e) => (lastProblem = e instanceof Error ? e.message : String(e)));
}

/** These moments have been played back to the person. */
export function markTogetherSeen(kind: TogetherKind, keys: string[]): void {
  changeGames((d) => {
    const mine = d.together[kind];
    if (!mine) return d;
    const add = keys.filter((k) => !mine.seenKeys.includes(k));
    if (!add.length) return d;
    return { ...d, together: { ...d.together, [kind]: { ...mine, seenKeys: [...mine.seenKeys, ...add].slice(-200) } } };
  });
}

/** What a level means in a game together, for the lobby. */
export function togetherLevelWords(kind: TogetherKind, level: GamesData['setup']['difficulty']): string {
  const d = difficultyOf(level);
  return kind === 'raid'
    ? `Your part of the boss is a week of your pace${d.hp === 1 ? '' : `, ${d.hp < 1 ? '' : '+'}${Math.round((d.hp - 1) * 100)}%`}.`
    : `Your track is your usual stretch${d.hp === 1 ? '' : `, ${d.hp < 1 ? '' : '+'}${Math.round((d.hp - 1) * 100)}%`} (in a fair race).`;
}
