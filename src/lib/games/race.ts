import { dayKey } from '../temple/days';
import { DIFFICULTIES, difficultyOf, type Difficulty } from './enemies';
import { forgetSettled, freshHits, goodDayWord, readMisses, seenAtStart, struckAtStart, type Hit } from './common';
import { CRITICAL, hitOf, isCritical, paceOf, type Power } from './powers';
import { pick } from './rng';
import { blend, levelShares, sharesText, type LevelShare, type GameWorld, type Struck } from './feed';
import { sinceFor, sizeTimes, type LifeRuleId, type StrikeRules } from './strikeRules';

/**
 * The Foot Race alone: you against your own ghost, which runs what you did over the
 * same hours last week (each entry, a week later, at the same time of day). What you do moves you forward; the ghost
 * moves as last week did. The track is sized to your own pace, so it's a fair race at any pace. Items come
 * by place: behind the ghost, Overdrive, Portal and Lasso; ahead, Treadmill, Snare, Shield and
 * a gold coin. Your life rules trip you up (a miss is a stumble back), and a day with nothing missed is a boost.
 * Worked out from timestamps.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

export type RaceLength = 'day' | 'three' | 'week';
export const RACE_LENGTHS: { id: RaceLength; days: number; label: string; says: string; goldTimes: number }[] = [
  { id: 'day', days: 1, label: 'A day', says: '24 hours against the same 24 hours last week.', goldTimes: 0.5 },
  { id: 'three', days: 3, label: 'Three days', says: 'Three days against the same three days last week.', goldTimes: 1 },
  { id: 'week', days: 7, label: 'A week', says: 'A whole week against your last one.', goldTimes: 1.5 },
];
export const raceLengthOf = (id: RaceLength) => RACE_LENGTHS.find((l) => l.id === id) ?? RACE_LENGTHS[0];

/** A normal miss sets you back this share of the track (before its size and the difficulty). */
export const STUMBLE_SHARE = 0.04;
/** A day with nothing missed moves you this share of the track. */
export const BOOST_SHARE = 0.02;
/** An item comes each time you've run this share of the track. */
export const ITEM_EVERY = 0.2;
export const GOLD_COIN = 25;
/** Without enough of last week to race (a new person), the ghost is a pacer at this share of a usual day. */
export const PACER_SHARE = 0.85;
/** Last week's window must hold this share of the track for the ghost to be your own. */
const OWN_GHOST_SHARE = 0.25;
const MOVES_KEPT = 400;
export const RACE_FEED_KEPT = 30;
const LOG_KEPT = 40;

export type RaceItem = 'overdrive' | 'portal' | 'lasso' | 'treadmill' | 'snare' | 'shield' | 'gold';

export const RACE_ITEMS: Record<RaceItem, { name: string; says: string; behindOnly?: boolean }> = {
  overdrive: { name: 'Overdrive', says: 'Your next move goes twice as far.' },
  portal: { name: 'Portal', says: 'Swap places with your ghost.', behindOnly: true },
  lasso: { name: 'Lasso', says: 'Tie yourself to your ghost: its next move pulls you half as far.', behindOnly: true },
  treadmill: { name: 'Treadmill', says: 'Your ghost’s next move goes backwards, half as far.' },
  snare: { name: 'Snare', says: 'Your ghost’s next move doesn’t count.' },
  shield: { name: 'Shield', says: 'Blocks your next stumble.' },
  gold: { name: 'Gold coin', says: `${GOLD_COIN} gold for the games. No speed.` },
};
/** What comes by place (the last get the catching-up items, the first the defending ones). */
const BEHIND_ITEMS: RaceItem[] = ['overdrive', 'portal', 'lasso'];
const AHEAD_ITEMS: RaceItem[] = ['treadmill', 'snare', 'shield', 'gold'];

export interface RaceEvent {
  seq: number;
  at: number;
  kind: 'run' | 'ghost' | 'stumble' | 'blocked' | 'boost' | 'item' | 'use' | 'won' | 'lost' | 'note';
  who: string;
  verb: string;
  cause: string;
  amount?: number;
  critical?: boolean;
  /** Both runners' distance before and after. */
  you: [number, number];
  ghost: [number, number];
}

export interface RaceLine {
  at: number;
  text: string;
  tone: 'hit' | 'hurt' | 'good' | 'info';
}

export interface Race {
  id: string;
  length: RaceLength;
  difficulty: Difficulty;
  power: Power;
  seed: string;
  startedAt: number;
  endsAt: number;
  rules: StrikeRules;
  ruleSince: Partial<Record<LifeRuleId, number>>;
  track: number;
  pace: number;
  you: number;
  ghost: number;
  /** The ghost's moves: [minutes after the start, distance before the ghost's speed]. */
  moves: [number, number][];
  /** The next move the ghost hasn't made. */
  movesDone: number;
  /** The ghost is a pacer (there wasn't enough of last week to race). */
  pacer: boolean;
  /** What last week covered in this window, before the ghost's speed. */
  ghostTotal: number;
  /** How far you've run forward in all (items come from this). */
  ran: number;
  itemsGiven: number;
  item: RaceItem | null;
  effects: { overdrive?: boolean; lasso?: boolean; snare?: boolean; treadmill?: boolean; shield?: boolean };
  seen: Record<string, Record<string, number>>;
  /** Misses that tripped you (dmg: the distance lost). */
  struck: Record<string, Struck>;
  processedAt: number;
  log: RaceLine[];
  feed: RaceEvent[];
  seq: number;
  seenSeq: number;
  levels: { level: Difficulty; from: number }[];
  stats: { moves: number; stumbles: number; items: number; lost: number };
  ended?: { at: number; outcome: 'won' | 'lost'; by: 'finish' | 'time'; score: number; gold: number };
}

export interface RacePlay {
  race: Race;
  gold: number;
}

export type RaceGameEvent = { kind: 'moved'; amount: number } | { kind: 'stumbled'; amount: number } | { kind: 'item' } | { kind: 'won' } | { kind: 'lost' };

const clone = (p: RacePlay): RacePlay => ({ ...p, race: structuredClone(p.race) });

function say(race: Race, at: number, text: string, tone: RaceLine['tone'] = 'info') {
  race.log.push({ at, text, tone });
  if (race.log.length > LOG_KEPT) race.log.splice(0, race.log.length - LOG_KEPT);
}

function feed(race: Race, e: Omit<RaceEvent, 'seq' | 'you' | 'ghost'>, you: [number, number], ghost: [number, number] = [race.ghost, race.ghost]) {
  race.seq += 1;
  race.feed.push({ ...e, you, ghost, seq: race.seq });
  if (race.feed.length > RACE_FEED_KEPT) race.feed.splice(0, race.feed.length - RACE_FEED_KEPT);
}

/** The ghost's speed at a level (the level's enemy health: Gentle's ghost runs at 60%, Hell's at 150%). */
export const ghostSpeed = (level: Difficulty) => difficultyOf(level).hp;

/** How hard, for a race, in plain words. */
export function raceWords(level: Difficulty): string {
  const d = difficultyOf(level);
  return `Your ghost runs at ${Math.round(ghostSpeed(level) * 100)}% of last week; a normal miss sets you back ${Math.round(STUMBLE_SHARE * d.strikes * 100)}% of the track.`;
}

const ago = (t: number) => {
  const d = new Date(t);
  return `${d.toLocaleDateString(undefined, { weekday: 'long' })} ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
};

/**
 * The ghost's moves for a race from `start` to `end`: every entry of last week's same window that the Power counts,
 * a week later. Moves close together are joined so a busy week stays small.
 */
export function ghostMoves(world: Pick<GameWorld, 'days'>, power: Power, start: number, end: number): { moves: [number, number][]; total: number } {
  const from = start - WEEK;
  const to = end - WEEK;
  const raw: [number, number][] = [];
  const firstDay = dayKey(new Date(from));
  const lastDay = dayKey(new Date(to));
  for (const day of Object.values(world.days)) {
    if (day.day < firstDay || day.day > lastDay) continue;
    for (const [key, entry] of Object.entries(day.entries)) {
      const v = hitOf(key, entry, power);
      const t = Date.parse(entry.at);
      if (v <= 0 || !Number.isFinite(t) || t < from || t > to) continue;
      raw.push([Math.max(0, Math.round((t + WEEK - start) / MINUTE)), Math.round(v * (isCritical(entry, power) ? CRITICAL : 1))]);
    }
  }
  raw.sort((a, b) => a[0] - b[0]);
  let bucket = 1;
  let moves = raw;
  while (moves.length > MOVES_KEPT) {
    bucket *= 2;
    const joined: [number, number][] = [];
    for (const [m, v] of moves) {
      const last = joined[joined.length - 1];
      if (last && Math.floor(last[0] / bucket) === Math.floor(m / bucket)) last[1] += v;
      else joined.push([m, v]);
    }
    moves = joined;
  }
  return { moves, total: raw.reduce((n, [, v]) => n + v, 0) };
}

/** A pacer's moves: a steady share of the track each waking hour (8:00 to 22:00) of the race. */
export function pacerMoves(track: number, start: number, end: number): [number, number][] {
  const hours: number[] = [];
  for (let t = Math.ceil(start / HOUR) * HOUR; t <= end; t += HOUR) {
    const h = new Date(t).getHours();
    if (h >= 8 && h < 22) hours.push(t);
  }
  if (!hours.length) return [];
  const each = (track * PACER_SHARE) / hours.length;
  let carried = 0;
  return hours.map((t) => {
    carried += each;
    const step = Math.floor(carried);
    carried -= step;
    return [Math.round((t - start) / MINUTE), step] as [number, number];
  }).filter(([, v]) => v > 0);
}

export interface RaceChoices {
  length: RaceLength;
  difficulty: Difficulty;
  power: Power;
  rules: StrikeRules;
}

/** A fresh race. The track is your usual stretch of that length; the ghost is last week's you (or a pacer). */
export function startRace(choices: RaceChoices, world: GameWorld, now: number, id: string): Race {
  const days = raceLengthOf(choices.length).days;
  const endsAt = now + days * DAY;
  const pace = paceOf(world.days, choices.power, dayKey(new Date(now)));
  const track = Math.max(20, Math.round(pace * days));
  const ghost = ghostMoves(world, choices.power, now, endsAt);
  const pacer = ghost.total < track * OWN_GHOST_SHARE;
  const ruleSince = sinceFor(choices.rules, now);
  const race: Race = {
    id,
    length: choices.length,
    difficulty: choices.difficulty,
    power: choices.power,
    seed: `${id}:${now}`,
    startedAt: now,
    endsAt,
    rules: choices.rules,
    ruleSince,
    track,
    pace,
    you: 0,
    ghost: 0,
    moves: pacer ? pacerMoves(track, now, endsAt) : ghost.moves,
    movesDone: 0,
    pacer,
    ghostTotal: pacer ? Math.round(track * PACER_SHARE) : ghost.total,
    ran: 0,
    itemsGiven: 0,
    item: null,
    effects: {},
    seen: seenAtStart(world.days, choices.power, now),
    struck: struckAtStart(choices.rules, world, ruleSince, now),
    processedAt: now,
    log: [],
    feed: [],
    seq: 0,
    seenSeq: 0,
    levels: [{ level: choices.difficulty, from: now }],
    stats: { moves: 0, stumbles: 0, items: 0, lost: 0 },
  };
  say(
    race,
    now,
    pacer
      ? `The race is on. There wasn’t enough of last week to race, so a pacer runs at ${Math.round(PACER_SHARE * 100)}% of your usual pace.`
      : `The race is on: your ghost runs last week’s ${raceLengthOf(choices.length).label.toLowerCase()}, which covered ${Math.round((ghost.total / track) * 100)}% of the track.`,
  );
  return race;
}

export interface RaceReward {
  gold: number;
  score: number;
  shares: LevelShare[];
}

/** What a day's race pays at each level; longer races pay more (`goldTimes`). */
const RACE_GOLD: Record<Difficulty, number> = { gentle: 25, easy: 50, normal: 100, hard: 150, hell: 200 };

/** A level's gold for this race's length. */
export const raceGold = (level: Difficulty, length: RaceLength) => Math.round(RACE_GOLD[level] * raceLengthOf(length).goldTimes);

export function raceReward(race: Race, at = race.ended?.at ?? Date.now()): RaceReward {
  const shares = levelShares(race, at);
  return { gold: Math.round(blend(shares, (l) => raceGold(l, race.length))), score: Math.round(blend(shares, (l) => difficultyOf(l).score)), shares };
}

const ghostName = (race: Race) => (race.pacer ? 'The pacer' : 'Your ghost');

function finish(p: RacePlay, at: number, outcome: 'won' | 'lost', by: 'finish' | 'time', events: RaceGameEvent[]) {
  const race = p.race;
  if (race.ended) return;
  const r = raceReward(race, at);
  const gold = outcome === 'won' ? r.gold : 0;
  // How far ahead, as a share of the track (at most the whole track: overshooting the line adds nothing).
  const margin = Math.min(1, Math.max(0, Math.min(race.you, race.track) - race.ghost) / race.track);
  const early = by === 'finish' && outcome === 'won' ? Math.max(0, (race.endsAt - at) / HOUR) : 0;
  const score = outcome === 'won' ? Math.round(500 + r.score + margin * 500 + early * 5) : 0;
  race.ended = { at, outcome, by, score, gold };
  p.gold += gold;
  const g = ghostName(race);
  if (outcome === 'won') {
    say(race, at, by === 'finish' ? `You crossed the line first and earned ${gold} gold.` : `Time’s up and you’re ahead: you win ${gold} gold.`, 'good');
    feed(race, { at, kind: 'won', who: 'You', verb: by === 'finish' ? 'cross the line' : 'win on time', cause: `${gold} gold · ${sharesText(r.shares)}`, amount: gold }, [race.you, race.you]);
    events.push({ kind: 'won' });
  } else {
    say(race, at, by === 'finish' ? `${g} crossed the line first.` : `Time’s up, and ${g.toLowerCase()} is ahead.`, 'hurt');
    feed(race, { at, kind: 'lost', who: g, verb: by === 'finish' ? 'crosses the line' : 'wins on time', cause: `You got ${Math.round((race.you / race.track) * 100)}% of the way`, amount: 0 }, [race.you, race.you]);
    events.push({ kind: 'lost' });
  }
}

function checkLine(p: RacePlay, at: number, events: RaceGameEvent[]) {
  const race = p.race;
  if (race.ended) return;
  if (race.you >= race.track) finish(p, at, 'won', 'finish', events);
  else if (race.ghost >= race.track) finish(p, at, 'lost', 'finish', events);
}

function giveItems(p: RacePlay, at: number, events: RaceGameEvent[]) {
  const race = p.race;
  const due = Math.floor(race.ran / Math.max(1, race.track * ITEM_EVERY));
  let missed = 0;
  while (race.itemsGiven < due) {
    race.itemsGiven += 1;
    if (race.item) {
      missed += 1;
      continue;
    }
    const behind = race.you < race.ghost;
    const item = pick(behind ? BEHIND_ITEMS : AHEAD_ITEMS, race.seed, `item:${race.itemsGiven}`);
    race.item = item;
    race.stats.items += 1;
    events.push({ kind: 'item' });
    say(race, at, `You picked up ${behind ? 'a catching-up item' : 'an item'}: ${RACE_ITEMS[item].name}.`, 'good');
    feed(race, { at, kind: 'item', who: 'You', verb: 'pick up', cause: `${RACE_ITEMS[item].name}: ${RACE_ITEMS[item].says}` }, [race.you, race.you]);
  }
  if (missed) say(race, at, `You ran past ${missed === 1 ? 'an item' : `${missed} items`} with your hands full: use what you hold to catch the next one.`);
}

function move(p: RacePlay, h: Hit, events: RaceGameEvent[]) {
  const race = p.race;
  if (race.ended || h.amount <= 0) return;
  let amount = h.amount;
  let cause = h.label;
  if (race.effects.overdrive) {
    amount *= 2;
    race.effects.overdrive = false;
    cause = `${cause} · Overdrive: twice as far`;
  }
  const before = race.you;
  race.you += amount;
  race.ran += amount;
  race.stats.moves += 1;
  events.push({ kind: 'moved', amount });
  say(race, h.at, `${h.label}: you run ${amount}.`, 'hit');
  feed(race, { at: h.at, kind: 'run', who: 'You', verb: 'run', cause, amount, critical: h.critical || undefined }, [before, race.you]);
  giveItems(p, h.at, events);
  checkLine(p, h.at, events);
}

function ghostMove(p: RacePlay, at: number, base: number, events: RaceGameEvent[]) {
  const race = p.race;
  if (race.ended || base <= 0) return;
  const amount = Math.max(1, Math.round(base * ghostSpeed(race.difficulty)));
  const g = ghostName(race);
  const was = [race.you, race.ghost] as const;
  const when = race.pacer ? 'its steady pace' : `as you did ${ago(at - WEEK)}`;
  if (race.effects.snare) {
    race.effects.snare = false;
    say(race, at, `${g} is caught in your Snare: its move of ${amount} doesn’t count.`, 'good');
    feed(race, { at, kind: 'ghost', who: g, verb: 'is snared', cause: `Its move of ${amount} doesn’t count`, amount: 0 }, [was[0], was[0]], [was[1], was[1]]);
    return;
  }
  if (race.effects.treadmill) {
    race.effects.treadmill = false;
    const back = Math.min(race.ghost, Math.round(amount / 2));
    race.ghost -= back;
    say(race, at, `${g} hits your Treadmill and goes back ${back}.`, 'good');
    feed(race, { at, kind: 'ghost', who: g, verb: 'hits your Treadmill', cause: `Back ${back} instead of on ${amount}`, amount: -back }, [was[0], was[0]], [was[1], race.ghost]);
    return;
  }
  race.ghost += amount;
  let cause = when;
  if (race.effects.lasso) {
    race.effects.lasso = false;
    const pull = Math.round(amount / 2);
    race.you += pull;
    cause = `${when} · your Lasso pulls you ${pull}`;
  }
  say(race, at, `${g} runs ${amount} (${cause}).`, 'info');
  feed(race, { at, kind: 'ghost', who: g, verb: 'runs', cause, amount }, [was[0], race.you], [was[1], race.ghost]);
  checkLine(p, at, events);
}

type Happening = { at: number; order: number; apply: (events: RaceGameEvent[]) => void };

/**
 * Everything since the race was last looked at, in order: your moves from the record, the ghost's moves as last week
 * made them, stumbles from your life rules (and stumbles taken back), good days' boosts, and the end of time.
 */
export function advanceRace(play: RacePlay, world: GameWorld, now: number): { play: RacePlay; events: RaceGameEvent[] } {
  if (play.race.ended || now <= play.race.processedAt - 1000) return { play, events: [] };
  const p = clone(play);
  const race = p.race;
  const events: RaceGameEvent[] = [];
  const from = race.processedAt;
  const to = Math.min(now, race.endsAt);
  const when = (t: number) => Math.min(to, Math.max(from, t));
  const happenings: Happening[] = [];

  for (const h of freshHits(race.seen, world.days, race.power, from, to, now)) happenings.push({ at: h.at, order: 1, apply: (ev) => move(p, h, ev) });
  for (let i = race.movesDone; i < race.moves.length; i++) {
    const [min, v] = race.moves[i];
    const at = race.startedAt + min * MINUTE;
    if (at > to) break;
    happenings.push({
      at: when(at),
      order: 1.5,
      apply: (ev) => {
        race.movesDone = i + 1;
        ghostMove(p, when(at), v, ev);
      },
    });
  }

  const misses = readMisses(race.rules, world, race.ruleSince, race.struck, to);
  for (const m of misses.fresh) {
    happenings.push({
      at: when(m.at),
      order: 2,
      apply: (ev) => {
        if (race.ended) return;
        const amount = Math.max(1, Math.round(race.track * STUMBLE_SHARE * sizeTimes(m.size) * difficultyOf(race.difficulty).strikes));
        if (race.effects.shield) {
          race.effects.shield = false;
          say(race, when(m.at), `You nearly stumble (${m.reason}), but your Shield holds.`, 'good');
          feed(race, { at: when(m.at), kind: 'blocked', who: 'You', verb: 'nearly stumble', cause: `${m.reason}. Your Shield holds`, amount }, [race.you, race.you]);
          return;
        }
        const before = race.you;
        race.you = Math.max(0, race.you - amount);
        const lost = before - race.you;
        race.struck[m.key].dmg = lost;
        if (!lost) return;
        race.stats.stumbles += 1;
        race.stats.lost += lost;
        ev.push({ kind: 'stumbled', amount: lost });
        say(race, when(m.at), `You stumble: ${m.reason}. Back ${lost}.`, 'hurt');
        feed(race, { at: when(m.at), kind: 'stumble', who: 'You', verb: 'stumble', cause: m.reason, amount: lost }, [before, race.you]);
      },
    });
  }
  for (const [, s] of misses.back) {
    happenings.push({
      at: to,
      order: 3,
      apply: () => {
        if (race.ended) return;
        s.undone = true;
        const before = race.you;
        race.you += s.dmg;
        say(race, to, `Taken back: LiferOS caught up and that miss wasn’t one. You get your ${s.dmg} back.`, 'good');
        feed(race, { at: to, kind: 'boost', who: 'LiferOS', verb: 'takes it back', cause: 'That miss wasn’t one', amount: s.dmg }, [before, race.you]);
      },
    });
  }
  for (const g of misses.good) {
    happenings.push({
      at: when(g.at),
      order: 4,
      apply: (ev) => {
        if (race.ended) return;
        const amount = Math.max(1, Math.round(race.track * BOOST_SHARE));
        const before = race.you;
        race.you += amount;
        say(race, when(g.at), `On point ${goodDayWord(g.day, now)}: nothing missed. A boost of ${amount}.`, 'good');
        feed(race, { at: when(g.at), kind: 'boost', who: 'You', verb: 'get a boost', cause: `On point ${goodDayWord(g.day, now)}: nothing missed`, amount }, [before, race.you]);
        checkLine(p, when(g.at), ev);
      },
    });
  }

  happenings.sort((a, b) => a.at - b.at || a.order - b.order);
  for (const h of happenings) {
    if (race.ended) break;
    h.apply(events);
  }
  if (!race.ended && now >= race.endsAt) finish(p, race.endsAt, race.you >= race.ghost && race.you > 0 ? 'won' : 'lost', 'time', events);
  race.processedAt = now;
  forgetSettled(race.struck, now);
  return { play: p, events };
}

/** Can the item be used now (Portal and Lasso only when behind)? */
export const canUseItem = (race: Race) => Boolean(race.item && !race.ended && (!RACE_ITEMS[race.item].behindOnly || race.you < race.ghost));

/** Uses the item in hand. */
export function useRaceItem(play: RacePlay, now: number): { play: RacePlay; events: RaceGameEvent[] } {
  if (!canUseItem(play.race)) return { play, events: [] };
  const p = clone(play);
  const race = p.race;
  const item = race.item!;
  race.item = null;
  const events: RaceGameEvent[] = [];
  const g = ghostName(race);
  const was: [number, number] = [race.you, race.ghost];
  switch (item) {
    case 'portal':
      [race.you, race.ghost] = [race.ghost, race.you];
      say(race, now, `Portal: you swap places with ${g.toLowerCase()}.`, 'good');
      break;
    case 'gold':
      p.gold += GOLD_COIN;
      say(race, now, `A gold coin: ${GOLD_COIN} gold.`, 'good');
      break;
    default:
      race.effects[item] = true;
      say(race, now, `${RACE_ITEMS[item].name} is ready: ${RACE_ITEMS[item].says.toLowerCase()}`, 'good');
  }
  feed(race, { at: now, kind: 'use', who: 'You', verb: `use ${RACE_ITEMS[item].name}`, cause: item === 'portal' ? `You swap places with ${g.toLowerCase()}` : RACE_ITEMS[item].says }, [was[0], race.you], [was[1], race.ghost]);
  checkLine(p, now, events);
  return { play: p, events };
}

/** Changes how hard, from now: the ghost's speed and the size of a stumble; a win pays each level's share by time. */
export function changeRaceDifficulty(play: RacePlay, level: Difficulty, now: number): RacePlay {
  if (play.race.ended || level === play.race.difficulty) return play;
  const p = clone(play);
  const r = p.race;
  r.levels = [...r.levels, { level, from: now }].slice(-50);
  r.difficulty = level;
  feed(r, { at: now, kind: 'note', who: ghostName(r), verb: 'changes pace', cause: `You chose ${difficultyOf(level).label}: it runs at ${Math.round(ghostSpeed(level) * 100)}%` }, [r.you, r.you]);
  say(r, now, `You chose ${difficultyOf(level).label} from now (so far: ${sharesText(levelShares(r, now))}).`);
  return p;
}

export function changeRaceRules(play: RacePlay, rules: StrikeRules, now: number): RacePlay {
  const p = clone(play);
  p.race.ruleSince = sinceFor(rules, now, p.race.ruleSince, p.race.rules);
  p.race.rules = rules;
  say(p.race, now, 'You changed what trips you up. New rules only count from now.');
  return p;
}

export const markRaceSeen = (race: Race, seq: number): Race => (race.seenSeq >= seq ? race : { ...race, seenSeq: Math.min(seq, race.seq) });
export const unseenRace = (race: Race) => race.feed.filter((e) => e.seq > race.seenSeq);

/** Where the ghost would be at `at` if nothing changed its moves (for the track's "last week by now" mark). */
export function ghostPlanAt(race: Race, at: number): number {
  let d = 0;
  for (const [min, v] of race.moves) {
    if (race.startedAt + min * MINUTE > at) break;
    d += v;
  }
  return Math.round(d * ghostSpeed(race.difficulty));
}

export const RACE_LEVELS = DIFFICULTIES.map((d) => d.id);
