import { addDays, dayKey } from '../temple/days';
import { difficultyOf, ENEMIES, type Difficulty, type EnemyId } from './enemies';
import { forgetSettled, freshHits, goodDayWord, readMisses, seenAtStart } from './common';
import { paceOf, powerName, type Power } from './powers';
import { ESCAPED_SHARE, GOOD_DAY_SHARE, RAID_DAYS, RAID_GOLD, RAID_WEEK_SHARE, RALLY_SHARE, advanceRaid, bossOfWeek, type PartyBoost, type Raid } from './raid';
import { type AttributeKey } from '../temple/attributes';
import { GAME_ATTRS, isGameAttr, type GameAttr } from './attrs';
import { raidWeakness, traitsOf, type Traits, type Weakness } from './traits';
import { bonusOf } from './gear/effects';
import type { GearState } from './gear/stash';
import { BOOST_SHARE, GOLD_COIN, ITEM_EVERY, STUMBLE_SHARE, raceGold, raceLengthOf, type RaceLength } from './race';
import { pick } from './rng';
import type { FeedPiece, GameWorld, Struck } from './feed';
import { sinceFor, sizeTimes, type LifeRuleId, type StrikeRules } from './strikeRules';

/**
 * The Boss Raid and the Foot Race together: two to four people in this LiferOS in one
 * game. Each person's own LiferOS reads their own Temple record, as it does alone, and turns it into numbers only:
 * how much they hit or ran, when, and what they used (never which entries earned it). Those numbers are their row in
 * the game's room (game_players, supabase/migrations/20261129000000_liferos_game_rooms.sql), and everyone works the
 * whole game out from all the rows the same way (`partyRaid`, `partyRace`), so nobody's window is in charge and
 * nothing runs in the background. Someone whose LiferOS hasn't looked yet adds their numbers when it does, at the
 * times they happened; once the game's time is up it waits for them a while (`SETTLE_GRACE_MS`) before it's settled,
 * and how it ended is written once (`game_room_settle`).
 */

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** After the time is up, a game waits this long for numbers still to come from someone's LiferOS. */
export const SETTLE_GRACE_MS = 12 * HOUR;
/** Shares (a stumble, a boost) travel as parts of 10,000, so the numbers stay whole. */
const PARTS = 10_000;
/** The shared track in a fair race, in which each runner's own track is the same length. */
export const FAIR_TRACK = 1000;
const MOVES_KEPT = 400;
const FEED_KEPT = 40;
export const PLAYERS_MAX = 4;

export type TogetherKind = 'raid' | 'race';

export interface RoomEnd {
  at: number;
  outcome: 'won' | 'escaped' | 'finished';
  /** A race's runners, first to last. */
  places?: string[];
}

/** What a room's people share: set up by who made it, started and ended by the database's functions. */
export interface RoomData {
  seed: string;
  /** How long it lasts once started (the raid a week, a race its length). */
  days: number;
  boss?: EnemyId;
  length?: RaceLength;
  /** A race in raw XP over one shared track, instead of each runner's own pace. */
  open?: boolean;
  startedAt?: number;
  endsAt?: number;
  ended?: RoomEnd;
}

export interface Room {
  id: string;
  kind: TogetherKind;
  createdBy: string;
  memberIds: string[];
  invitedIds: string[];
  data: RoomData;
  updatedAt: string;
}

/**
 * A move: [seconds after the start, amount, kind]. In a raid: 0 a hit, 1 a rally (what it heals), 2 a good day's hit,
 * 3 a rally the person's own ward or gear held back (amount 0).
 * In a race: 0 a run (raw), 1 a stumble and 2 a boost (both as parts of 10,000 of the track).
 */
export type Move = [number, number, number];

/** A player's row in the room: everything the others see of them. */
export interface PlayerNumbers {
  level: Difficulty;
  /** The Power's name ("Body"), never what it read. */
  power: string;
  /** Their usual day in that Power. */
  pace: number;
  /** In a raid their part of the boss's health; in a race their usual stretch for its length. */
  share: number;
  moves: Move[];
  /** Race items used: [seconds after the start, which pick-up (1, 2, …)]. */
  uses: [number, number][];
  /** Their LiferOS has counted up to here. */
  upTo: number;
  /** In a raid: their role, from their strongest attribute (all the room sees of their Temple). */
  role?: GameAttr;
}

export interface Player {
  id: string;
  numbers: PlayerNumbers;
}

// ---- What a person's own LiferOS keeps for a game together (with their games, never online in the room) ----------

export interface Mine {
  roomId: string;
  kind: TogetherKind;
  joinedAt: number;
  power: Power;
  rules: StrikeRules;
  level: Difficulty;
  pace: number;
  share: number;
  startedAt: number | null;
  endsAt: number | null;
  ruleSince: Partial<Record<LifeRuleId, number>>;
  seen: Record<string, Record<string, number>>;
  struck: Record<string, Struck>;
  processedAt: number;
  moves: Move[];
  uses: [number, number][];
  /** Their own words for their own moves (`moveKey`), shown only to them. */
  labels: Record<string, string>;
  /** Moments already played back to them. */
  seenKeys: string[];
  /** Gold coins from the race already given. */
  coins: number;
  /** What the game paid them when it ended. */
  paid?: { gold: number; score: number; at: number };
  // ---- A raid together: the person's traits, role and gear count, as in a raid alone ----------------
  /** Their gear and traits count in this raid (an older raid, joined without them, plays on as it did). */
  gearOn?: true;
  /** This week's boss, from the room. */
  boss?: EnemyId;
  /** Their role, from their strongest attribute when they joined. */
  role?: GameAttr;
  /** Their Temple's traits when they joined. */
  traits?: Traits;
  /** Their private raid, which works their hits and misses out with their traits and gear (raid.ts `shadow`). */
  shadow?: Raid;
  /** The moves of rallies, by the miss that made them, so a miss taken back takes its move out. */
  rallies?: Record<string, Move>;
  /** What dropped for them when the raid was won (seeded by the room and the person). */
  found?: FeedPiece[];
}

// ---- Roles in a raid together ----------------------------------------------------------------------------

/** What each role does for the party: from the person's strongest attribute, shown to everyone in the room. */
export const ROLES: Record<GameAttr, { name: string; says: string }> = {
  vitality: { name: 'Guard', says: 'Soaks 15% of every rally the boss makes (two Guards 30%, three 45%).' },
  spirit: { name: 'Warden', says: 'Holds back the boss’s first rally each day (each Warden one more).' },
  dexterity: { name: 'Striker', says: 'Everyone’s critical hits land 25% harder (two Strikers 50%).' },
  knowledge: { name: 'Seer', says: 'Finds the boss a second weak spot for everyone.' },
  endurance: { name: 'Pacer', says: 'Each day in a row the party has hit adds 2% to everyone’s hits, up to 20%.' },
};
export const GUARD_SOAK = 0.15;
export const GUARD_MAX = 0.45;
export const STRIKER_CRIT = 0.25;
export const STRIKERS_MAX = 2;

/** A person's role: their strongest attribute (the first of the five on a tie), or none while the Temple isn't read. */
export function roleOf(levels: Partial<Record<AttributeKey, number>> | undefined): GameAttr | undefined {
  if (!levels) return undefined;
  let best: GameAttr | undefined;
  for (const k of GAME_ATTRS) if (best === undefined || (levels[k] ?? 0) > (levels[best] ?? 0)) best = k;
  return best;
}

const rolesIn = (players: Pick<Player, 'numbers'>[]) => players.map((p) => p.numbers.role).filter((r): r is GameAttr => Boolean(r));
const countOf = (roles: GameAttr[], role: GameAttr) => roles.filter((r) => r === role).length;

/** A Seer's second weak spot: one of the three the boss is neither weak to nor resists, picked by the room. */
export function seerWeak(seed: string, w: Weakness): AttributeKey {
  return pick(GAME_ATTRS.filter((k) => k !== w.weak && k !== w.resists), seed, 'seer');
}

/** The raid together's weakness (as a raid alone that week), and a Seer's second weak spot. */
export function partyWeakness(room: Pick<Room, 'data'>, players: Pick<Player, 'numbers'>[], now: number): { weak: Weakness; second?: AttributeKey } {
  const weak = raidWeakness(room.data.startedAt ?? now);
  return countOf(rolesIn(players), 'knowledge') ? { weak, second: seerWeak(room.data.seed, weak) } : { weak };
}

/** What the party's roles give one person's hits, from everyone's rows (each person's LiferOS works out its own hits). */
export function partyBoost(room: Pick<Room, 'data'>, players: Pick<Player, 'numbers'>[]): PartyBoost {
  const roles = rolesIn(players);
  const startedAt = room.data.startedAt ?? 0;
  const strikers = Math.min(STRIKERS_MAX, countOf(roles, 'dexterity'));
  const out: PartyBoost = {};
  if (strikers) out.crit = 1 + strikers * STRIKER_CRIT;
  if (countOf(roles, 'knowledge')) out.weak2 = seerWeak(room.data.seed, raidWeakness(startedAt));
  if (countOf(roles, 'endurance')) {
    const days = new Set<number>();
    for (const p of players) for (const m of p.numbers.moves) if (m[2] === 0) days.add(Math.floor((m[0] * SECOND) / DAY));
    out.momentum = { startedAt, days: [...days].sort((a, b) => a - b) };
  }
  return out;
}

export interface TogetherChoices {
  power: Power;
  rules: StrikeRules;
  level: Difficulty;
}

/** A raid's share for one player: a week of their pace, as alone (the boss is the party's shares added up). */
export const raidShare = (pace: number, level: Difficulty) => Math.max(50, Math.round(pace * RAID_DAYS * RAID_WEEK_SHARE * difficultyOf(level).hp));
/** A race's usual stretch for one player. */
export const raceStretch = (pace: number, days: number) => Math.max(20, Math.round(pace * days));

/** Joining (or setting up) a game together: what's in the record now never counts. */
export function joinMine(kind: TogetherKind, room: Pick<Room, 'id' | 'data'>, choices: TogetherChoices, world: Pick<GameWorld, 'days'> & Partial<Pick<GameWorld, 'levels'>>, now: number): Mine {
  const pace = paceOf(world.days, choices.power, dayKey(new Date(now)));
  const role = kind === 'raid' ? roleOf(world.levels) : undefined;
  return {
    ...(kind === 'raid' ? { gearOn: true as const, boss: room.data.boss ?? bossOfWeek(now), ...(role ? { role, traits: traitsOf(world.levels!) } : {}) } : {}),
    roomId: room.id,
    kind,
    joinedAt: now,
    power: choices.power,
    rules: choices.rules,
    level: choices.level,
    pace,
    share: kind === 'raid' ? raidShare(pace, choices.level) : raceStretch(pace, room.data.days),
    startedAt: null,
    endsAt: null,
    ruleSince: {},
    seen: seenAtStart(world.days, choices.power, now),
    struck: {},
    processedAt: now,
    moves: [],
    uses: [],
    labels: {},
    seenKeys: [],
    coins: 0,
  };
}

/** When something happened, as the rows keep it: seconds after the start. */
export const secondOf = (mine: Pick<Mine, 'startedAt'>, at: number) => Math.max(0, Math.round((at - (mine.startedAt ?? at)) / SECOND));
export const moveKey = (m: Move) => `${m[0]}:${m[2]}:${m[1]}`;

/** The game started: from now (the database's start) the record counts, and the life rules look from then. */
export function startMine(mine: Mine, room: Room): Mine {
  if (mine.startedAt !== null || room.data.startedAt === undefined) return mine;
  const startedAt = room.data.startedAt;
  return { ...mine, startedAt, endsAt: room.data.endsAt ?? startedAt + room.data.days * DAY, ruleSince: sinceFor(mine.rules, startedAt), processedAt: Math.max(mine.processedAt, startedAt) };
}

/** Runs close together are joined when there are too many, so the row stays small (rallies and stumbles never are). */
function compact(moves: Move[]): Move[] {
  if (moves.length <= MOVES_KEPT) return moves;
  let bucket = 15 * 60;
  let out = moves;
  while (out.length > MOVES_KEPT && bucket < 7 * 24 * 3600) {
    const joined: Move[] = [];
    for (const m of out) {
      const last = joined[joined.length - 1];
      if (m[2] === 0 && last && last[2] === 0 && Math.floor(last[0] / bucket) === Math.floor(m[0] / bucket)) last[1] += m[1];
      else joined.push([...m] as Move);
    }
    out = joined;
    bucket *= 2;
  }
  return out;
}

/**
 * Everything the person's record did since their LiferOS last looked, as moves: hits or runs, misses (a rally or a
 * stumble), misses taken back (their move goes again), good days. Nothing before the start or after the end counts.
 */
export function advanceMine(mine: Mine, world: GameWorld, now: number): Mine {
  return advanceTogether(mine, world, now).mine;
}

/** The person's private raid, made when the raid together starts: their pace, their level, their traits and gear. */
function shadowOf(mine: Mine, world: GameWorld, gear: GearState | undefined): Raid {
  const startedAt = mine.startedAt!;
  return {
    id: mine.roomId,
    boss: mine.boss ?? bossOfWeek(startedAt),
    difficulty: mine.level,
    power: mine.power,
    startedAt,
    endsAt: mine.endsAt!,
    rules: mine.rules,
    ruleSince: mine.ruleSince,
    hp: mine.share,
    maxHp: mine.share,
    pace: mine.pace,
    seen: structuredClone(mine.seen),
    struck: {},
    processedAt: Math.max(mine.processedAt, startedAt),
    log: [],
    feed: [],
    seq: 0,
    seenSeq: 0,
    levels: [{ level: mine.level, from: startedAt }],
    stats: { hits: 0, damage: 0, rallies: 0, healed: 0, goodDays: 0 },
    ...(mine.traits ? { traits: mine.traits, weak: raidWeakness(startedAt) } : {}),
    marks: {},
    ...(gear ? { gear: [{ at: startedAt, b: bonusOf(gear, world.levels) }] } : {}),
    shadow: true,
    countFrom: startedAt,
  };
}

/**
 * Brings the person's side up to now. A raid together works their hits and misses out in their private
 * raid, with their traits and gear (which wear as alone) and what the party's roles give them (`players`: the room's
 * rows), and its events become their moves. Returns their gear as it is after.
 */
export function advanceTogether(mine: Mine, world: GameWorld, now: number, gear?: GearState, room?: Pick<Room, 'data'>, players: Pick<Player, 'numbers'>[] = []): { mine: Mine; gear?: GearState } {
  if (mine.startedAt === null || mine.endsAt === null || mine.paid || now <= mine.processedAt - 1000) return { mine, gear };
  if (mine.kind === 'raid' && mine.gearOn) {
    const m: Mine = structuredClone(mine);
    const sh = m.shadow ?? shadowOf(m, world, gear);
    const others = players.length ? players : [{ numbers: numbersOf(m) }];
    sh.party = partyBoost(room ?? { data: { seed: m.roomId, days: RAID_DAYS, startedAt: m.startedAt! } }, others);
    const { play, events } = advanceRaid({ raid: sh, gold: 0, gear }, world, now);
    const add = (move: Move, words: string) => {
      m.moves.push(move);
      m.labels[moveKey(move)] = words.slice(0, 120);
    };
    for (const e of events) {
      if (e.kind === 'hit' && e.amount > 0 && e.at !== undefined) add([secondOf(m, e.at), e.amount, e.good ? 2 : 0], e.label ?? '');
      else if (e.kind === 'rally' && e.at !== undefined) {
        const move: Move = [secondOf(m, e.at), e.amount, 1];
        add(move, e.label ?? '');
        if (e.key) (m.rallies ??= {})[e.key] = move;
      } else if (e.kind === 'failed') add([secondOf(m, e.at), 0, 3], e.label);
      else if (e.kind === 'back') {
        const move = m.rallies?.[e.key];
        const i = move ? m.moves.findIndex((x) => x[2] === 1 && x[0] === move[0] && x[1] === move[1]) : -1;
        if (i >= 0) m.moves.splice(i, 1);
        if (m.rallies) delete m.rallies[e.key];
      }
    }
    const { party: _party, ...kept } = play.raid;
    m.shadow = kept;
    m.seen = {};
    m.moves.sort((a, b) => a[0] - b[0] || a[2] - b[2]);
    m.moves = compact(m.moves);
    const keep = new Set(m.moves.map(moveKey));
    for (const k of Object.keys(m.labels)) if (!keep.has(k)) delete m.labels[k];
    m.processedAt = now;
    return { mine: m, gear: play.gear };
  }
  return { mine: advanceMineAsBefore(mine, world, now), gear };
}

/** A race together, or an older raid together without gear: the record's hits as they are. */
function advanceMineAsBefore(mine: Mine, world: GameWorld, now: number): Mine {
  const m: Mine = structuredClone(mine);
  const from = Math.max(m.processedAt, m.startedAt!);
  const to = Math.min(now, m.endsAt!);
  if (to < from) return { ...m, processedAt: now };
  const when = (t: number) => Math.min(to, Math.max(from, t));
  const add = (move: Move, words: string) => {
    m.moves.push(move);
    m.labels[moveKey(move)] = words.slice(0, 120);
  };
  const strikes = difficultyOf(m.level).strikes;

  for (const h of freshHits(m.seen, world.days, m.power, from, to, now, m.startedAt!)) add([secondOf(m, h.at), h.amount, 0], `${h.label}${h.critical ? ' (critical)' : ''}`);
  const misses = readMisses(m.rules, world, m.ruleSince, m.struck, to);
  for (const miss of misses.fresh) {
    const at = when(miss.at);
    const amount = m.kind === 'raid' ? Math.max(1, Math.round(m.share * RALLY_SHARE * sizeTimes(miss.size) * strikes)) : Math.max(1, Math.round(PARTS * STUMBLE_SHARE * sizeTimes(miss.size) * strikes));
    m.struck[miss.key] = { ...m.struck[miss.key], at, dmg: amount };
    add([secondOf(m, at), amount, 1], miss.reason);
  }
  for (const [, s] of misses.back) {
    s.undone = true;
    const i = m.moves.findIndex((x) => x[2] === 1 && x[1] === s.dmg && x[0] === secondOf(m, s.at));
    if (i >= 0) m.moves.splice(i, 1);
  }
  for (const g of misses.good) {
    const amount = m.kind === 'raid' ? Math.max(1, Math.round(m.share * GOOD_DAY_SHARE)) : Math.round(PARTS * BOOST_SHARE);
    add([secondOf(m, when(g.at)), amount, 2], `On point ${goodDayWord(g.day, now)}: nothing missed`);
  }
  m.moves.sort((a, b) => a[0] - b[0] || a[2] - b[2]);
  m.moves = compact(m.moves);
  const keep = new Set(m.moves.map(moveKey));
  for (const k of Object.keys(m.labels)) if (!keep.has(k)) delete m.labels[k];
  m.processedAt = now;
  forgetSettled(m.struck, now);
  for (const day of Object.keys(m.seen)) if (day < addDays(dayKey(new Date(now)), -9)) delete m.seen[day];
  return m;
}

/**
 * What the others get: numbers only. How far it's counted goes in ten-minute steps (so a look at the games doesn't
 * send a row each time), and exactly to the end once the time is up, which is what settling waits for.
 */
export function numbersOf(mine: Mine): PlayerNumbers {
  const step = 10 * MINUTE;
  const upTo = mine.startedAt === null ? 0 : mine.endsAt !== null && mine.processedAt >= mine.endsAt ? mine.endsAt : Math.floor(mine.processedAt / step) * step;
  return { level: mine.level, power: powerName(mine.power), pace: mine.pace, share: mine.share, moves: mine.moves, uses: mine.uses, upTo, ...(mine.role ? { role: mine.role } : {}) };
}

const num = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const LEVELS: Difficulty[] = ['gentle', 'easy', 'normal', 'hard', 'hell'];

/** A player's row as read from the room (written by their LiferOS, so only its shape is checked). */
export function cleanNumbers(v: unknown): PlayerNumbers | null {
  const n = v as Partial<PlayerNumbers> | null;
  if (!n || typeof n !== 'object' || !LEVELS.includes(n.level as Difficulty)) return null;
  const isMove = (m: unknown): m is Move => Array.isArray(m) && m.length === 3 && m.every((x) => typeof x === 'number' && Number.isFinite(x)) && m[1] >= 0 && [0, 1, 2, 3].includes(m[2]);
  return {
    level: n.level as Difficulty,
    power: typeof n.power === 'string' ? n.power.slice(0, 60) : '',
    pace: Math.max(0, num(n.pace)),
    share: Math.max(1, num(n.share, 1)),
    moves: (Array.isArray(n.moves) ? n.moves.filter(isMove) : []).slice(0, MOVES_KEPT * 2),
    uses: (Array.isArray(n.uses) ? n.uses.filter((u): u is [number, number] => Array.isArray(u) && typeof u[0] === 'number' && typeof u[1] === 'number') : []).slice(0, 100),
    upTo: num(n.upTo),
    ...(isGameAttr(n.role) ? { role: n.role } : {}),
  };
}

// ---- Seeing the whole game, from everyone's rows --------------------------------------------------------------------

export interface TogetherEvent {
  /** Stable while the rows don't change: who, when, what. */
  key: string;
  at: number;
  /** A person's id, or '' for the boss. */
  who: string;
  kind: 'hit' | 'rally' | 'good' | 'run' | 'stumble' | 'boost' | 'blocked' | 'snared' | 'treadmill' | 'trapped' | 'lassoed' | 'item' | 'use' | 'fizzle' | 'finished' | 'won' | 'escaped';
  amount?: number;
  /** Who an item was used on. */
  target?: string;
  item?: PartyItem;
  /** The boss's health, or the runner's place on the track, before and after. */
  before: number;
  after: number;
  /** The source move's key, for the person's own words. */
  move?: string;
  /** A rally: what the Guards soaked of it. */
  soaked?: number;
}

function eventsOf(players: Player[], startedAt: number, endsAt: number) {
  const list: { at: number; who: string; move: Move; key: string; use?: number }[] = [];
  for (const p of players) {
    const counts = new Map<string, number>();
    const keyed = (base: string) => {
      const n = (counts.get(base) ?? 0) + 1;
      counts.set(base, n);
      return n > 1 ? `${base}#${n}` : base;
    };
    for (const m of p.numbers.moves) {
      const at = startedAt + m[0] * SECOND;
      if (at > endsAt + MINUTE) continue;
      list.push({ at: Math.min(at, endsAt), who: p.id, move: m, key: keyed(`${p.id}:${moveKey(m)}`) });
    }
    for (const u of p.numbers.uses) {
      const at = startedAt + u[0] * SECOND;
      if (at > endsAt) continue;
      list.push({ at, who: p.id, move: [u[0], 0, 9], use: u[1], key: keyed(`${p.id}:use:${u[1]}`) });
    }
  }
  return list.sort((a, b) => a.at - b.at || a.move[2] - b.move[2] || a.who.localeCompare(b.who));
}

/** Who still has numbers to send for a game whose time is up, and whether it's settled anyway. */
function counting(room: Room, players: Player[], now: number) {
  const endsAt = room.data.endsAt ?? 0;
  const waitingFor = room.memberIds.filter((id) => (players.find((p) => p.id === id)?.numbers.upTo ?? 0) < endsAt - MINUTE);
  return { waitingFor, settled: waitingFor.length === 0 || now >= endsAt + SETTLE_GRACE_MS };
}

export interface RaidPlayerView {
  id: string;
  level: Difficulty;
  power: string;
  share: number;
  damage: number;
  healed: number;
  hits: number;
  /** Their role, when their LiferOS sends one. */
  role?: GameAttr;
  /** Rallies their role held back or soaked (a Warden's, a Guard's), as HP kept off the boss. */
  saved: number;
}

export interface PartyRaid {
  boss: EnemyId;
  maxHp: number;
  hp: number;
  players: RaidPlayerView[];
  /** lobby: not started; on; counting: time's up, waiting for someone's numbers; won; escaped. */
  state: 'lobby' | 'on' | 'counting' | 'won' | 'escaped';
  /** When the boss fell, or got away. */
  at: number | null;
  waitingFor: string[];
  feed: TogetherEvent[];
  /** The boss's weakness, and a Seer's second weak spot (for those whose LiferOS plays traits). */
  weak?: Weakness;
  weak2?: AttributeKey;
}

/** The raid together, from everyone's rows: the boss is the party's shares added up; hits bring it down, rallies heal it. */
export function partyRaid(room: Room, players: Player[], now: number): PartyRaid {
  const boss = room.data.boss ?? bossOfWeek(now);
  const views = new Map<string, RaidPlayerView>(players.map((p) => [p.id, { id: p.id, level: p.numbers.level, power: p.numbers.power, share: p.numbers.share, damage: 0, healed: 0, hits: 0, saved: 0, ...(p.numbers.role ? { role: p.numbers.role } : {}) }]));
  // Roles: Guards soak a share of every rally, Wardens hold back the day's first rallies.
  const guards = players.filter((p) => p.numbers.role === 'vitality').map((p) => p.id);
  const wardens = players.filter((p) => p.numbers.role === 'spirit').map((p) => p.id);
  const soak = Math.min(GUARD_MAX, guards.length * GUARD_SOAK);
  const heldOn = new Map<number, number>();
  const anyRole = players.some((p) => p.numbers.role);
  const weakness = anyRole ? partyWeakness(room, players, now) : null;
  const maxHp = players.reduce((n, p) => n + p.numbers.share, 0);
  let hp = maxHp;
  const feed: TogetherEvent[] = [];
  const { startedAt, endsAt, ended } = room.data;
  const weakParts = weakness ? { weak: weakness.weak, ...(weakness.second ? { weak2: weakness.second } : {}) } : {};
  if (startedAt === undefined || endsAt === undefined) return { boss, maxHp, hp, players: [...views.values()], state: 'lobby', at: null, waitingFor: [], feed, ...weakParts };
  let wonAt: number | null = null;
  for (const e of eventsOf(players, startedAt, endsAt)) {
    if (wonAt !== null || e.at > now) break;
    const v = views.get(e.who)!;
    const [, amount, kind] = e.move;
    const before = hp;
    if (kind === 3) {
      // Their own ward or gear held a rally back.
      feed.push({ key: e.key, at: e.at, who: e.who, kind: 'blocked', before, after: hp, move: moveKey(e.move) });
      continue;
    }
    if (kind === 1) {
      if (hp >= maxHp) continue;
      const day = Math.floor((e.at - startedAt) / DAY);
      const held = heldOn.get(day) ?? 0;
      if (held < wardens.length) {
        heldOn.set(day, held + 1);
        const warden = wardens[held];
        views.get(warden)!.saved += Math.min(amount, maxHp - hp);
        feed.push({ key: e.key, at: e.at, who: e.who, kind: 'blocked', target: warden, before, after: hp, move: moveKey(e.move) });
        continue;
      }
      const soaked = Math.round(amount * soak);
      hp = Math.min(maxHp, hp + amount - soaked);
      if (hp === before) continue;
      if (soaked) for (const g of guards) views.get(g)!.saved += Math.round(soaked / guards.length);
      v.healed += hp - before;
      feed.push({ key: e.key, at: e.at, who: e.who, kind: 'rally', amount: hp - before, before, after: hp, move: moveKey(e.move), ...(soaked ? { soaked } : {}) });
    } else {
      hp = Math.max(0, hp - amount);
      v.damage += before - hp;
      v.hits += 1;
      feed.push({ key: e.key, at: e.at, who: e.who, kind: kind === 2 ? 'good' : 'hit', amount: before - hp, before, after: hp, move: moveKey(e.move) });
      if (hp <= 0) wonAt = e.at;
    }
  }
  const out = (state: PartyRaid['state'], at: number | null, waitingFor: string[] = []): PartyRaid => {
    if (state === 'won' || state === 'escaped') feed.push({ key: `end:${state}`, at: at!, who: '', kind: state, before: hp, after: state === 'won' ? 0 : hp });
    return { boss, maxHp, hp: state === 'won' ? 0 : hp, players: [...views.values()], state, at, waitingFor, feed: feed.slice(-FEED_KEPT), ...weakParts };
  };
  if (ended) return out(ended.outcome === 'won' ? 'won' : 'escaped', ended.at);
  if (wonAt !== null) return out('won', wonAt);
  if (now < endsAt) return out('on', null);
  const c = counting(room, players, now);
  return c.settled ? out('escaped', endsAt) : out('counting', null, c.waitingFor);
}

/** What the raid together pays one player: their level's gold for a win; a share of it for what was worn down. */
export function raidPay(raid: PartyRaid, me: string, endsAt: number): { gold: number; score: number } {
  const v = raid.players.find((p) => p.id === me);
  if (!v || (raid.state !== 'won' && raid.state !== 'escaped')) return { gold: 0, score: 0 };
  const gold = RAID_GOLD[v.level];
  const part = raid.maxHp ? v.damage / raid.maxHp : 0;
  if (raid.state === 'escaped') {
    const worn = raid.maxHp ? 1 - raid.hp / raid.maxHp : 0;
    return { gold: Math.round(gold * worn * ESCAPED_SHARE), score: 0 };
  }
  const hoursLeft = Math.max(0, (endsAt - (raid.at ?? endsAt)) / HOUR);
  return { gold, score: Math.round(1000 + difficultyOf(v.level).score + hoursLeft * 5 + part * 500) };
}

// ---- The race together --------------------------------------------------------------------------------------------

export type PartyItem = 'overdrive' | 'portal' | 'emp' | 'lasso' | 'snare' | 'smokescreen' | 'treadmill' | 'shield' | 'gold';

/** The items for a race between people. */
export const PARTY_ITEMS: Record<PartyItem, { name: string; says: string }> = {
  overdrive: { name: 'Overdrive', says: 'Your next move goes twice as far.' },
  portal: { name: 'Portal', says: 'Swap places with the runner just ahead of you.' },
  emp: { name: 'EMP', says: 'Everyone else drops what they hold, their tricks wear off, and the traps go.' },
  lasso: { name: 'Lasso', says: 'Tie yourself to the runner just ahead: their next move pulls you half as far.' },
  snare: { name: 'Snare', says: 'The leader’s next move doesn’t count.' },
  smokescreen: { name: 'Smokescreen', says: 'The runner nearest you goes half as far with their next move.' },
  treadmill: { name: 'Treadmill', says: 'A trap just behind you: the next runner to pass it goes backwards with their next move.' },
  shield: { name: 'Shield', says: 'Blocks the next stumble, or the next item used on you.' },
  gold: { name: 'Gold coin', says: `${GOLD_COIN} gold for the games. No speed.` },
};
/** By place: the leader defends, the last catch up, the middle get the tricks. */
const FIRST: PartyItem[] = ['shield', 'smokescreen', 'treadmill', 'gold'];
const MIDDLE: PartyItem[] = ['lasso', 'snare', 'treadmill', 'smokescreen'];
const LAST: PartyItem[] = ['overdrive', 'portal', 'emp'];

export interface RunnerView {
  id: string;
  level: Difficulty;
  power: string;
  /** Where they are, on the shared track. */
  pos: number;
  item: PartyItem | null;
  /** Which pick-up the item in hand is (a use names it). */
  itemIndex: number;
  effects: { overdrive?: boolean; shield?: boolean; snared?: boolean; smoked?: boolean; treadmill?: boolean; lasso?: string };
  finishedAt: number | null;
  /** Gold coins they used that counted. */
  coins: number;
}

export interface PartyRace {
  length: RaceLength;
  open: boolean;
  /** The shared track's length. */
  track: number;
  runners: RunnerView[];
  traps: { pos: number; owner: string }[];
  state: 'lobby' | 'on' | 'counting' | 'finished';
  at: number | null;
  /** First to last (finishers by when, then by where they got to). */
  places: string[];
  waitingFor: string[];
  feed: TogetherEvent[];
}

/** The shared track and each runner's scale onto it. */
function trackOf(open: boolean, players: Player[]) {
  if (open) {
    const track = Math.max(20, Math.round(players.reduce((n, p) => n + p.numbers.share, 0) / Math.max(1, players.length)));
    return { track, scale: (_p: Player) => 1 };
  }
  return { track: FAIR_TRACK, scale: (p: Player) => FAIR_TRACK / Math.max(1, p.numbers.share * difficultyOf(p.numbers.level).hp) };
}

/** The race together, from everyone's rows: moves, stumbles, boosts and items, in time order, the same for everyone. */
export function partyRace(room: Room, players: Player[], now: number): PartyRace {
  const length = room.data.length ?? 'day';
  const open = Boolean(room.data.open);
  const { track, scale } = trackOf(open, players);
  const runners = new Map<string, RunnerView>(players.map((p) => [p.id, { id: p.id, level: p.numbers.level, power: p.numbers.power, pos: 0, item: null, itemIndex: 0, effects: {}, finishedAt: null, coins: 0 }]));
  const ran = new Map<string, number>(players.map((p) => [p.id, 0]));
  const given = new Map<string, number>(players.map((p) => [p.id, 0]));
  let traps: { pos: number; owner: string }[] = [];
  const feed: TogetherEvent[] = [];
  const { startedAt, endsAt, ended } = room.data;
  const order = () => [...runners.values()].sort((a, b) => b.pos - a.pos || (a.finishedAt ?? Infinity) - (b.finishedAt ?? Infinity) || a.id.localeCompare(b.id));
  const placesNow = () => {
    const done = [...runners.values()].filter((r) => r.finishedAt !== null).sort((a, b) => a.finishedAt! - b.finishedAt! || a.id.localeCompare(b.id));
    return [...done, ...order().filter((r) => r.finishedAt === null)].map((r) => r.id);
  };
  const result = (state: PartyRace['state'], at: number | null, waitingFor: string[] = []): PartyRace => ({ length, open, track, runners: [...runners.values()], traps, state, at, places: placesNow(), waitingFor, feed: feed.slice(-FEED_KEPT) });
  if (startedAt === undefined || endsAt === undefined) return result('lobby', null);

  const scaleOf = new Map(players.map((p) => [p.id, scale(p)]));
  const push = (e: Omit<TogetherEvent, 'key'> & { key?: string }, key: string) => feed.push({ ...e, key: e.key ?? key });
  let finishers = 0;
  const finish = (r: RunnerView, at: number, key: string) => {
    if (r.finishedAt !== null || r.pos < track) return;
    r.finishedAt = at;
    finishers += 1;
    push({ at, who: r.id, kind: 'finished', amount: finishers, before: track, after: track }, `${key}:finished:${r.id}`);
  };
  const shielded = (target: RunnerView, at: number, key: string, by: string) => {
    if (!target.effects.shield) return false;
    target.effects.shield = false;
    push({ at, who: target.id, kind: 'blocked', target: by, before: target.pos, after: target.pos }, `${key}:blocked`);
    return true;
  };
  const giveItems = (r: RunnerView, at: number, key: string) => {
    const due = Math.floor((ran.get(r.id) ?? 0) / (track * ITEM_EVERY));
    while ((given.get(r.id) ?? 0) < due) {
      const n = (given.get(r.id) ?? 0) + 1;
      given.set(r.id, n);
      if (r.item || r.finishedAt !== null) continue;
      const ranked = order();
      const place = ranked.findIndex((x) => x.id === r.id);
      const list = place === 0 ? FIRST : place === ranked.length - 1 ? (ranked.length === 2 ? [...LAST, 'lasso', 'snare'] as PartyItem[] : LAST) : MIDDLE;
      r.item = pick(list, room.data.seed, `${r.id}:${n}`);
      r.itemIndex = n;
      push({ at, who: r.id, kind: 'item', item: r.item, before: r.pos, after: r.pos }, `${key}:item:${n}`);
    }
  };

  for (const e of eventsOf(players, startedAt, endsAt)) {
    if (e.at > now || (runners.size > 1 && finishers >= runners.size - 1)) break;
    const r = runners.get(e.who)!;
    if (r.finishedAt !== null) continue;
    const [, amount, kind] = e.move;
    const before = r.pos;
    if (e.use !== undefined) {
      if (!r.item || r.itemIndex !== e.use) continue;
      const item = r.item;
      r.item = null;
      const ranked = order().filter((x) => x.finishedAt === null);
      const place = ranked.findIndex((x) => x.id === r.id);
      const ahead = place > 0 ? ranked[place - 1] : null;
      const others = ranked.filter((x) => x.id !== r.id);
      const nearest = [...others].sort((a, b) => Math.abs(a.pos - r.pos) - Math.abs(b.pos - r.pos) || a.id.localeCompare(b.id))[0] ?? null;
      const leader = place === 0 ? ranked[1] ?? null : ranked[0] ?? null;
      const target = item === 'portal' || item === 'lasso' ? ahead : item === 'smokescreen' ? nearest : item === 'snare' ? leader : null;
      const needsTarget = item === 'portal' || item === 'lasso' || item === 'smokescreen' || item === 'snare';
      if (needsTarget && !target) {
        push({ at: e.at, who: r.id, kind: 'fizzle', item, before, after: before }, e.key);
        continue;
      }
      push({ at: e.at, who: r.id, kind: 'use', item, target: target?.id, before, after: before }, e.key);
      if (target && shielded(target, e.at, e.key, r.id)) continue;
      switch (item) {
        case 'overdrive':
          r.effects.overdrive = true;
          break;
        case 'shield':
          r.effects.shield = true;
          break;
        case 'gold':
          r.coins += 1;
          break;
        case 'portal':
          [r.pos, target!.pos] = [target!.pos, r.pos];
          feed[feed.length - 1] = { ...feed[feed.length - 1], after: r.pos };
          break;
        case 'lasso':
          r.effects.lasso = target!.id;
          break;
        case 'snare':
          target!.effects.snared = true;
          break;
        case 'smokescreen':
          target!.effects.smoked = true;
          break;
        case 'treadmill':
          traps.push({ pos: Math.max(0, r.pos - track * 0.005), owner: r.id });
          break;
        case 'emp':
          for (const o of others) {
            o.item = null;
            delete o.effects.lasso;
            delete o.effects.snared;
            delete o.effects.smoked;
            delete o.effects.treadmill;
          }
          traps = [];
          break;
      }
      continue;
    }
    if (kind === 1) {
      const lose = (amount / PARTS) * track;
      if (shielded(r, e.at, e.key, '')) continue;
      r.pos = Math.max(0, r.pos - lose);
      if (r.pos !== before) push({ at: e.at, who: r.id, kind: 'stumble', amount: before - r.pos, before, after: r.pos, move: moveKey(e.move) }, e.key);
      continue;
    }
    if (kind === 2) {
      r.pos += (amount / PARTS) * track;
      push({ at: e.at, who: r.id, kind: 'boost', amount: r.pos - before, before, after: r.pos, move: moveKey(e.move) }, e.key);
      finish(r, e.at, e.key);
      continue;
    }
    let u = amount * (scaleOf.get(r.id) ?? 1);
    if (r.effects.snared) {
      r.effects.snared = false;
      push({ at: e.at, who: r.id, kind: 'snared', amount: u, before, after: before, move: moveKey(e.move) }, e.key);
      continue;
    }
    if (r.effects.treadmill) {
      r.effects.treadmill = false;
      r.pos = Math.max(0, r.pos - u / 2);
      push({ at: e.at, who: r.id, kind: 'treadmill', amount: before - r.pos, before, after: r.pos, move: moveKey(e.move) }, e.key);
      continue;
    }
    if (r.effects.overdrive) {
      r.effects.overdrive = false;
      u *= 2;
    }
    if (r.effects.smoked) {
      r.effects.smoked = false;
      u /= 2;
    }
    r.pos += u;
    ran.set(r.id, (ran.get(r.id) ?? 0) + u);
    push({ at: e.at, who: r.id, kind: 'run', amount: u, before, after: r.pos, move: moveKey(e.move) }, e.key);
    // A trap someone else left behind them, passed now.
    const trap = traps.find((t) => t.owner !== r.id && before < t.pos && t.pos <= r.pos);
    if (trap) {
      traps = traps.filter((t) => t !== trap);
      if (!shielded(r, e.at, `${e.key}:trap`, trap.owner)) {
        r.effects.treadmill = true;
        push({ at: e.at, who: r.id, kind: 'trapped', target: trap.owner, before: r.pos, after: r.pos }, `${e.key}:trap`);
      }
    }
    // Whoever lassoed this runner is pulled along.
    for (const o of runners.values()) {
      if (o.effects.lasso !== r.id || o.finishedAt !== null) continue;
      delete o.effects.lasso;
      const was = o.pos;
      o.pos += u / 2;
      push({ at: e.at, who: o.id, kind: 'lassoed', target: r.id, amount: u / 2, before: was, after: o.pos }, `${e.key}:lasso:${o.id}`);
      finish(o, e.at, e.key);
    }
    finish(r, e.at, e.key);
    giveItems(r, e.at, e.key);
  }

  if (ended) return result('finished', ended.at);
  // Over once all but the last have crossed (with two, the first across wins); the rest are placed by how far they got.
  const crossed = [...runners.values()].filter((r) => r.finishedAt !== null);
  if (runners.size > 1 && crossed.length >= runners.size - 1) return result('finished', Math.max(...crossed.map((r) => r.finishedAt!)));
  if (now < endsAt) return result('on', null);
  const c = counting(room, players, now);
  return c.settled ? result('finished', endsAt) : result('counting', null, c.waitingFor);
}

/** What the race together pays one runner: the winner their level's gold for the length, second half of it with three or more. */
export function racePay(race: PartyRace, me: string, endsAt: number): { gold: number; score: number; place: number } {
  const place = race.places.indexOf(me) + 1;
  const v = race.runners.find((r) => r.id === me);
  if (!v || race.state !== 'finished' || place === 0) return { gold: 0, score: 0, place: 0 };
  const full = raceGold(v.level, race.length);
  const gold = place === 1 ? full : place === 2 && race.runners.length >= 3 ? Math.round(full / 2) : 0;
  const early = v.finishedAt !== null ? Math.max(0, (endsAt - v.finishedAt) / HOUR) : 0;
  const score = gold ? Math.round(500 + difficultyOf(v.level).score + (race.runners.length - place) * 250 + early * 5) : 0;
  return { gold, score, place };
}

/** How it ended, for the room (written once by whoever sees it first). */
export function endOf(kind: TogetherKind, view: PartyRaid | PartyRace): RoomEnd | null {
  if (kind === 'raid') {
    const r = view as PartyRaid;
    return r.state === 'won' || r.state === 'escaped' ? { at: r.at!, outcome: r.state } : null;
  }
  const r = view as PartyRace;
  return r.state === 'finished' ? { at: r.at!, outcome: 'finished', places: r.places } : null;
}

/** A new room's shared part. */
export function roomData(kind: TogetherKind, now: number, id: string, race?: { length: RaceLength; open: boolean }): RoomData {
  if (kind === 'raid') return { seed: `${id}:${now}`, days: RAID_DAYS, boss: bossOfWeek(now) };
  const length = race?.length ?? 'day';
  return { seed: `${id}:${now}`, days: raceLengthOf(length).days, length, open: Boolean(race?.open) };
}

export const bossName = (id: EnemyId) => ENEMIES[id].name;
