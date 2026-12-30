import { addDays, dateOf, dayKey } from '../temple/days';
import { DIFFICULTIES, ENEMIES, difficultyOf, type Difficulty, type EnemyId } from './enemies';
import { forgetSettled, freshHits, goodDayWord, readMisses, seenAtStart, struckAtStart, type Hit } from './common';
import { paceOf, type Power } from './powers';
import { blend, feedPiece, forgetMarks, levelShares, sharesText, traitsKept, type FeedEvent, type FeedFoe, type LevelShare, type GameWorld, type Struck } from './feed';
import type { AttributeKey } from '../temple/attributes';
import {
  RAID_ROUNDED_SHARE,
  RAID_SLEEP_SHARE,
  againstWeakness,
  attrBit,
  bitsCount,
  calmTimes,
  goodDayTimes,
  goodNight,
  has,
  longRitual,
  raidWeakness,
  shapeHit,
  tagWords,
  traitsOf,
  type HitTag,
  type Traits,
  type Weakness,
} from './traits';
import { bonusAt, bonusOf, critTimes, gearHit, gearMoments, gearRallyTimes, hasLegendary, hasSet, logGear, traitsWithGear, type GearBonus, type GearLog } from './gear/effects';
import { dropsFor } from './gear/loot';
import { pieceName } from './gear/piece';
import { addPieces, countRaid, wearArmour, wearWeapon, type GearState, type WearNote } from './gear/stash';
import { chance } from './rng';
import { sinceFor, sizeTimes, type LifeRuleId, type StrikeRules } from './strikeRules';

/**
 * The Boss Raid alone: one big boss a week, sized to a week of the person's own pace in their Power, and they have the
 * week to bring it down. What they do hits it; their life rules make it rally (each miss heals it), so the screen shakes
 * and its HP climbs; a day with nothing missed lands a bonus hit. When the week runs out the boss gets away. Worked out
 * from timestamps, so a raid looked at late comes out as one watched all along.
 */

const HOUR = 3_600_000;
export const RAID_DAYS = 7;
/** A boss takes this much of a usual week (before the difficulty). */
export const RAID_WEEK_SHARE = 0.9;
/** A normal miss heals the boss this share of its health (before its size and the difficulty). */
export const RALLY_SHARE = 0.04;
/** A day with nothing missed hits for this share of its health. */
export const GOOD_DAY_SHARE = 0.03;
/** What a win pays, by level. */
export const RAID_GOLD: Record<Difficulty, number> = { gentle: 40, easy: 75, normal: 150, hard: 225, hell: 300 };
/** A boss that gets away still leaves this share of the gold for the share of it you wore down. */
export const ESCAPED_SHARE = 0.4;
export const RAID_FEED_KEPT = 30;
const LOG_KEPT = 40;

/** The bosses take turns, a week each. */
export const RAID_BOSSES: EnemyId[] = ['king-slime', 'goblin-king', 'hobgoblin', 'abyssal-sentinel', 'wolf-rider', 'slime-soldier', 'goblin-sentry'];

/** This week's boss: by the week a raid starts in (Monday to Sunday, the same for everyone). */
export function bossOfWeek(now: number): EnemyId {
  const week = Math.floor((now / HOUR / 24 + 3) / 7);
  return RAID_BOSSES[((week % RAID_BOSSES.length) + RAID_BOSSES.length) % RAID_BOSSES.length];
}

export interface RaidLine {
  at: number;
  text: string;
  tone: 'hit' | 'hurt' | 'good' | 'info';
}

export interface Raid {
  id: string;
  boss: EnemyId;
  difficulty: Difficulty;
  power: Power;
  startedAt: number;
  endsAt: number;
  rules: StrikeRules;
  ruleSince: Partial<Record<LifeRuleId, number>>;
  hp: number;
  maxHp: number;
  /** The person's usual day in the Power, when the raid began. */
  pace: number;
  seen: Record<string, Record<string, number>>;
  /** Misses that made it rally (dmg: the HP it healed). */
  struck: Record<string, Struck>;
  processedAt: number;
  log: RaidLine[];
  feed: FeedEvent[];
  seq: number;
  seenSeq: number;
  levels: { level: Difficulty; from: number }[];
  stats: { hits: number; damage: number; rallies: number; healed: number; goodDays: number };
  ended?: { at: number; outcome: 'won' | 'escaped'; score: number; gold: number };
  /** The Temple's traits, read when the raid began (none when the Temple couldn't be read). */
  traits?: Traits;
  /** The boss's weakness this week. */
  weak?: Weakness;
  /** What the traits have already done, so each counts once. */
  marks?: Record<string, number>;
  /** Spirit's signature: the boss's next rally fails. */
  ward?: boolean;
  /** What gear was worn when (each hit uses what was worn at its time). */
  gear?: GearLog;
  /** Rallies the gear makes fail next (the Iron Vow, the Night Lantern, Bellwether). */
  blocks?: number;
  /** Heals from gear soften the boss's next rally (percent off it, up to all of it). */
  soften?: number;
  /**
   * A raid together's private side: the person's own LiferOS works their hits and misses out as a raid alone
   * does (traits, gear, the boss's weakness, wards and blocks), but nothing caps them, nothing ends it and it keeps no
   * words: its events become the person's moves in the room (together.ts).
   */
  shadow?: true;
  /** Only what happened from here counts (a raid together counts from its start, not from joining). */
  countFrom?: number;
  /** What the party's roles give this person's hits (worked out from the room's rows each time; never kept). */
  party?: PartyBoost;
}

/** The party's roles, as they reach one person's hits in a raid together (together.ts `partyBoost`). */
export interface PartyBoost {
  /** Strikers: critical hits land this much harder. */
  crit?: number;
  /** A Seer: the boss is weak to this attribute too. */
  weak2?: AttributeKey;
  /** A Pacer: the days (counted from the start) on which anyone in the party hit. */
  momentum?: { startedAt: number; days: number[] };
}

const DAY_MS = 24 * 3_600_000;
/** A Pacer: each day in a row the party has hit adds 2% to every hit, up to 20%. */
export const PACER_STEP = 0.02;
export const PACER_MAX = 0.2;

function partyMomentum(party: PartyBoost | undefined, at: number): number {
  const m = party?.momentum;
  if (!m) return 1;
  const days = new Set(m.days);
  const today = Math.floor((at - m.startedAt) / DAY_MS);
  let n = 0;
  while (n < 10 && days.has(today - 1 - n)) n += 1;
  return 1 + Math.min(PACER_MAX, n * PACER_STEP);
}

/** The boss's weakness this raid (none for a raid without traits). */
export const raidWeak = (raid: Raid): Weakness | null => (raid.traits ? (raid.weak ?? raidWeakness(raid.startedAt)) : null);

/** What a raid changes outside itself: the person's gold, and their gear. */
export interface RaidPlay {
  raid: Raid;
  gold: number;
  gear?: GearState;
}

/** The gear worn at a moment of the raid. */
const gearAt = (raid: Raid, at: number): GearBonus => bonusAt(raid.gear, at);

/** The person's gear changed while the raid is on: what's worn counts from now. */
export function raidGearChanged(play: RaidPlay, gear: GearState, world: Pick<GameWorld, 'levels'>, now: number): RaidPlay {
  const p = clone(play);
  p.gear = gear;
  if (!p.raid.ended) p.raid.gear = logGear(p.raid.gear, bonusOf(gear, world.levels), now, p.raid.processedAt);
  return p;
}

function noteRaidWear(p: RaidPlay, notes: WearNote[], at: number, levels: GameWorld['levels']) {
  const raid = p.raid;
  for (const n of notes) {
    const name = pieceName(n.piece);
    say(raid, at, n.what === 'broke' ? `Your ${name} breaks. It's gone.` : `Your ${name} is ${n.what}: mend it between raids.`, n.what === 'broke' ? 'hurt' : 'info');
    feed(raid, { at, kind: n.what === 'broke' ? 'broke' : 'note', who: name, verb: n.what === 'broke' ? 'breaks' : `is ${n.what}`, cause: n.what === 'broke' ? 'Worn to nothing: it’s gone' : 'Mend it between raids', piece: feedPiece(n.piece), hp: [raid.hp, raid.hp] });
  }
  if (notes.some((n) => n.what === 'broke') && p.gear) raid.gear = logGear(raid.gear, bonusOf(p.gear, levels), at, Math.min(raid.processedAt, at));
}

export type RaidEvent =
  | { kind: 'hit'; amount: number; at?: number; label?: string; good?: boolean }
  | { kind: 'rally'; amount: number; at?: number; key?: string; label?: string }
  | { kind: 'failed'; at: number; label: string }
  | { kind: 'back'; key: string }
  | { kind: 'won' }
  | { kind: 'escaped' };

const theBoss = (raid: Raid) => (ENEMIES[raid.boss].name.startsWith('The ') ? ENEMIES[raid.boss].name : `The ${ENEMIES[raid.boss].name}`);

function say(raid: Raid, at: number, text: string, tone: RaidLine['tone'] = 'info') {
  if (raid.shadow) return;
  raid.log.push({ at, text, tone });
  if (raid.log.length > LOG_KEPT) raid.log.splice(0, raid.log.length - LOG_KEPT);
}

function feed(raid: Raid, e: Omit<FeedEvent, 'seq' | 'foe'> & { hp: [number, number] }) {
  if (raid.shadow) return;
  const { hp, ...rest } = e;
  raid.seq += 1;
  const foe: FeedFoe = { enemy: raid.boss, maxHp: raid.maxHp, hp };
  raid.feed.push({ ...rest, foe, seq: raid.seq });
  if (raid.feed.length > RAID_FEED_KEPT) raid.feed.splice(0, raid.feed.length - RAID_FEED_KEPT);
}

/** A boss's health for a level: a week of the person's pace (RAID_WEEK_SHARE of it) times the level's. */
export const raidHp = (pace: number, level: Difficulty) => Math.max(50, Math.round(pace * RAID_DAYS * RAID_WEEK_SHARE * difficultyOf(level).hp));

/** How hard, for a raid, in plain words. */
export function raidWords(level: Difficulty): string {
  const d = difficultyOf(level);
  const pct = (x: number) => (x === 1 ? 'as made' : `${x < 1 ? '' : '+'}${Math.round((x - 1) * 100)}%`);
  return `The boss’s health ${pct(d.hp)}; a normal miss heals it ${Math.round(RALLY_SHARE * d.strikes * 100)}% of its health.`;
}

export interface RaidChoices {
  difficulty: Difficulty;
  power: Power;
  rules: StrikeRules;
}

/** A fresh raid against this week's boss. What's in the record already, and any miss already there, counts for nothing. */
export function startRaid(choices: RaidChoices, world: GameWorld, now: number, id: string, gear?: GearState): Raid {
  const pace = paceOf(world.days, choices.power, dayKey(new Date(now)));
  const maxHp = raidHp(pace, choices.difficulty);
  const ruleSince = sinceFor(choices.rules, now);
  const raid: Raid = {
    id,
    boss: bossOfWeek(now),
    difficulty: choices.difficulty,
    power: choices.power,
    startedAt: now,
    endsAt: now + RAID_DAYS * 24 * HOUR,
    rules: choices.rules,
    ruleSince,
    hp: maxHp,
    maxHp,
    pace,
    seen: seenAtStart(world.days, choices.power, now),
    struck: struckAtStart(choices.rules, world, ruleSince, now),
    processedAt: now,
    log: [],
    feed: [],
    seq: 0,
    seenSeq: 0,
    levels: [{ level: choices.difficulty, from: now }],
    stats: { hits: 0, damage: 0, rallies: 0, healed: 0, goodDays: 0 },
    ...(world.levels ? { traits: traitsOf(world.levels), weak: raidWeakness(now) } : {}),
    marks: {},
    ...(gear ? { gear: [{ at: now, b: bonusOf(gear, world.levels) }] } : {}),
  };
  say(raid, now, `${theBoss(raid)} is this week’s boss. You have until ${new Date(raid.endsAt).toLocaleDateString(undefined, { weekday: 'long' })} to bring it down.`);
  return raid;
}

const clone = (p: RaidPlay): RaidPlay => ({ ...p, raid: structuredClone(p.raid) });

export interface RaidReward {
  gold: number;
  score: number;
  shares: LevelShare[];
}

/** What a win pays, blended by how long each level was played. */
export function raidReward(raid: Raid, at = raid.ended?.at ?? Date.now()): RaidReward {
  const shares = levelShares(raid, at);
  return { gold: Math.round(blend(shares, (l) => RAID_GOLD[l])), score: Math.round(blend(shares, (l) => difficultyOf(l).score)), shares };
}

/** The share of the boss worn down (0 to 1). */
export const wornDown = (raid: Raid) => Math.max(0, Math.min(1, 1 - raid.hp / Math.max(1, raid.maxHp)));

function win(p: RaidPlay, at: number, events: RaidEvent[]) {
  const raid = p.raid;
  const r = raidReward(raid, at);
  const b = gearAt(raid, at);
  const gold = Math.round(r.gold * (1 + (b.gold ?? 0) / 100) * (hasSet(b, 'hoard', 2) ? 1.25 : 1));
  const hoursLeft = Math.max(0, (raid.endsAt - at) / HOUR);
  const score = Math.round(1000 + r.score + hoursLeft * 5 + raid.stats.goodDays * 100);
  raid.ended = { at, outcome: 'won', score, gold };
  p.gold += gold;
  say(raid, at, `${theBoss(raid)} is down, with ${Math.round(hoursLeft)} hours to spare. You earn ${gold} gold.`, 'good');
  feed(raid, { at, kind: 'won', who: 'You', verb: 'bring it down', cause: `${gold} gold · ${sharesText(r.shares)}`, amount: gold, hp: [0, 0] });
  events.push({ kind: 'won' });
  // A raid boss drops four pieces on a win; legendaries only for what was played at Hell.
  if (p.gear) {
    const hellShare = r.shares.find((s) => s.level === 'hell')?.share ?? 0;
    const { pieces, pity } = dropsFor({ seed: `${raid.id}:win`, level: raid.difficulty, boss: raid.boss, hellShare, at, src: `${theBoss(raid)} raid, ${difficultyOf(raid.difficulty).label}` }, p.gear);
    p.gear = addPieces({ ...p.gear, pity }, pieces);
    for (const piece of pieces) {
      say(raid, at, `${theBoss(raid)} dropped ${pieceName(piece)}.`, 'good');
      feed(raid, { at, kind: 'drop', who: theBoss(raid), verb: 'drops', cause: pieceName(piece), piece: feedPiece(piece), hp: [0, 0] });
    }
  }
}

function escape(p: RaidPlay, at: number, events: RaidEvent[]) {
  const raid = p.raid;
  const r = raidReward(raid, at);
  const share = wornDown(raid);
  const gold = Math.round(r.gold * share * ESCAPED_SHARE);
  raid.ended = { at, outcome: 'escaped', score: 0, gold };
  p.gold += gold;
  say(raid, at, `The week is over and ${theBoss(raid).replace(/^The /, 'the ')} got away, ${Math.round(share * 100)}% worn down.${gold ? ` You keep ${gold} gold for it.` : ''}`, 'hurt');
  feed(raid, { at, kind: 'escaped', who: theBoss(raid), verb: 'gets away', cause: `${Math.round(share * 100)}% worn down${gold ? ` · ${gold} gold for it` : ''}`, hp: [raid.hp, raid.hp] });
  events.push({ kind: 'escaped' });
}

function hit(p: RaidPlay, h: Hit & { attr?: AttributeKey | null; tag?: HitTag; notes?: string[]; good?: boolean }, events: RaidEvent[]) {
  const raid = p.raid;
  if (raid.ended || h.amount <= 0) return;
  const before = raid.hp;
  // A raid together's private side isn't capped: the room adds everyone's hits up.
  if (!raid.shadow) raid.hp = Math.max(0, raid.hp - h.amount);
  const dealt = raid.shadow ? h.amount : before - raid.hp;
  raid.stats.hits += 1;
  raid.stats.damage += dealt;
  events.push({ kind: 'hit', amount: dealt, at: h.at, label: h.label, ...(h.good ? { good: true } : {}) });
  // Gear: the raid counts toward the first-raids gate once it has landed a hit, and the weapon wears once a day with one.
  if (p.gear && h.day) {
    if (raid.stats.hits === 1) p.gear = countRaid(p.gear, raid.id);
    const marks = (raid.marks ??= {});
    if (!marks[`weapon:${h.day}`]) {
      marks[`weapon:${h.day}`] = 1;
      const notes: WearNote[] = [];
      p.gear = wearWeapon(p.gear, 1, raid.id, `weapon:${h.day}`, notes);
      noteRaidWear(p, notes, h.at, undefined);
    }
  }
  const notes = [...(h.critical ? ['critical'] : []), ...(h.tag ? [tagWords(h.tag)] : []), ...(h.notes ?? [])];
  say(raid, h.at, `${h.label}: you hit for ${dealt}${notes.length ? ` (${notes.join(', ')})` : ''}.`, 'hit');
  feed(raid, { at: h.at, kind: 'hit', who: 'You', verb: 'hit', cause: h.label, amount: dealt, critical: h.critical || undefined, ...(h.attr ? { attr: h.attr } : {}), ...(h.tag ? { tag: h.tag } : {}), hp: [before, raid.hp] });
  if (!raid.shadow && raid.hp <= 0) win(p, h.at, events);
}

/** A bonus hit of a share of the boss's health (a good night, a rounded day). */
const bonusHit = (p: RaidPlay, at: number, share: number, label: string, events: RaidEvent[]) => hit(p, { at, amount: Math.max(1, Math.round(p.raid.maxHp * share)), critical: false, label }, events);

type Happening = { at: number; order: number; apply: (events: RaidEvent[]) => void };

/**
 * Everything since the raid was last looked at, in order: hits from the record, misses that make the boss rally (and
 * rallies taken back when the record catches up), good days, and the week's end. Nothing after the week counts.
 */
export function advanceRaid(play: RaidPlay, world: GameWorld, now: number): { play: RaidPlay; events: RaidEvent[] } {
  if (play.raid.ended || now <= play.raid.processedAt - 1000) return { play, events: [] };
  const p = clone(play);
  const raid = p.raid;
  const events: RaidEvent[] = [];
  const from = raid.processedAt;
  const to = Math.min(now, raid.endsAt);
  const when = (t: number) => Math.min(to, Math.max(from, t));
  const happenings: Happening[] = [];

  const traits = traitsKept(raid);
  const marks = (raid.marks ??= {});
  const weak = raidWeak(raid);
  const today = dayKey(new Date(now));
  // The days the raid had seen nothing on yet: their first hit may be a comeback.
  const quietDays = new Set(Object.keys(world.days).filter((d) => !Object.keys(raid.seen[d] ?? {}).length));
  const seenBefore: Record<string, number> = Object.fromEntries(Object.entries(raid.seen).map(([d, e]) => [d, Object.keys(e).length]));
  const todayCount: Record<string, number> = {};
  let nth = raid.stats.hits;
  for (const h of freshHits(raid.seen, world.days, raid.power, from, to, now, raid.countFrom)) {
    const first = Boolean(h.day && quietDays.delete(h.day));
    const b = gearAt(raid, h.at);
    const worn = traitsWithGear(traits, b);
    const shaped = h.entry && h.day && h.key && h.xp !== undefined ? shapeHit({ day: h.day, key: h.key, entry: h.entry, xp: h.xp, first }, { traits: worn, days: world.days, power: raid.power, seed: raid.id }) : null;
    // A Seer in the party (a raid together): the boss is weak to a second attribute too.
    const weakHere = weak && raid.party?.weak2 && shaped?.attr === raid.party.weak2 ? { ...weak, weak: raid.party.weak2 } : weak;
    const against = againstWeakness(shaped?.attr, weakHere, worn);
    if (h.day) todayCount[h.day] = (todayCount[h.day] ?? seenBefore[h.day] ?? 0) + 1;
    const g = shaped && h.entry && h.day && raid.gear?.length ? gearHit(b, { entry: h.entry, day: h.day, at: h.at, attr: shaped.attr, nth: ++nth, nthToday: todayCount[h.day] }, { days: world.days, power: raid.power, world, startedAt: raid.startedAt }) : { times: 1, notes: [] as string[] };
    const gearCrit = Boolean(shaped && !shaped.critical && (b.crit ?? 0) > 0 && chance(raid.id, `gear-crit:${h.day}:${h.key}:${h.xp}`) < (b.crit ?? 0) / 100);
    const critical = shaped ? shaped.critical || Boolean(g.critical) || gearCrit : h.critical;
    const amount = shaped ? Math.round(shaped.amount * g.times * (critical ? critTimes(b) * (raid.party?.crit ?? 1) : 1) * against.times * partyMomentum(raid.party, h.at)) : h.amount;
    const shapedHit = { ...h, amount, critical, attr: shaped?.attr ?? null, tag: against.tag, notes: [...(shaped?.notes ?? []), ...g.notes] };
    happenings.push({
      at: h.at,
      order: 1,
      apply: (ev) => {
        hit(p, shapedHit, ev);
        // Rounded: a day with hits from three or more attributes is a bonus hit, once.
        if (!traits.rounded || !shapedHit.attr || !h.day || raid.ended) return;
        marks[`attrs:${h.day}`] = (marks[`attrs:${h.day}`] ?? 0) | attrBit(shapedHit.attr);
        if (bitsCount(marks[`attrs:${h.day}`]) < 3 || marks[`rounded:${h.day}`]) return;
        marks[`rounded:${h.day}`] = 1;
        bonusHit(p, h.at, RAID_ROUNDED_SHARE, 'Rounded: hits from three sides of your life today', ev);
      },
    });
  }
  // Spirit's signature: a long ritual done in the raid makes the boss's next rally fail.
  if (has(traits, 'spirit')) {
    for (const day of Object.values(world.days)) {
      for (const [key, entry] of Object.entries(day.entries)) {
        const real = Date.parse(entry.at);
        const mark = `ritual:${day.day}:${key}`;
        if (!longRitual(entry) || !(real >= raid.startedAt) || real > to || marks[mark]) continue;
        marks[mark] = 1;
        const t = when(real);
        happenings.push({
          at: t,
          order: 0,
          apply: () => {
            if (raid.ended || raid.ward) return;
            raid.ward = true;
            say(raid, t, 'Your ritual leaves you calm: the boss’s next rally fails.', 'good');
            feed(raid, { at: t, kind: 'note', who: 'You', verb: 'are calm', cause: 'A ritual of 10 minutes or more: the boss’s next rally fails', attr: 'spirit', hp: [raid.hp, raid.hp] });
          },
        });
      }
    }
  }
  // Vitality's signature: a night of 7 to 9 hours is a bonus hit, the morning after.
  if (has(traits, 'vitality')) {
    const startDay = dayKey(new Date(raid.startedAt));
    for (let d = startDay; d <= today; d = addDays(d, 1)) {
      const t = dateOf(d).getTime() + 9 * HOUR;
      if (marks[`sleep:${d}`] || !goodNight(world.health[d]?.asleepMin) || t > raid.endsAt) continue;
      marks[`sleep:${d}`] = 1;
      happenings.push({ at: when(t), order: 4, apply: (ev) => bonusHit(p, when(t), RAID_SLEEP_SHARE, 'A good night’s sleep (Hardy’s signature)', ev) });
    }
  }

  // What the sets and legendaries do with life as it happens. 
  for (const m of gearMoments(raid.gear, world, raid.startedAt, to, marks)) {
    marks[m.key] = 1;
    const t = when(m.at);
    happenings.push({
      at: t,
      order: 4.5,
      apply: (ev) => {
        if (raid.ended) return;
        if (m.what === 'hit') hit(p, { at: t, amount: Math.max(1, Math.round(raid.pace * m.share)), critical: false, label: m.why }, ev);
        else if (m.what === 'soften') {
          raid.soften = Math.min(100, (raid.soften ?? 0) + m.amount);
          say(raid, t, `${m.why}: the boss’s next rally is ${Math.min(100, raid.soften)}% weaker.`, 'good');
        } else {
          raid.blocks = Math.min(3, (raid.blocks ?? 0) + 1);
          say(raid, t, `${m.why}: the boss’s next rally fails.`, 'good');
          feed(raid, { at: t, kind: 'note', who: 'You', verb: 'are guarded', cause: `${m.why}: the boss’s next rally fails`, hp: [raid.hp, raid.hp] });
        }
      },
    });
  }

  const misses = readMisses(raid.rules, world, raid.ruleSince, raid.struck, Math.min(now, raid.endsAt));
  for (const m of misses.fresh) {
    happenings.push({
      at: when(m.at),
      order: 2,
      apply: (ev) => {
        if (raid.ended) return;
        const at = when(m.at);
        const b = gearAt(raid, at);
        const day = dayKey(new Date(at));
        const fails = (why: string, attr?: 'spirit') => {
          ev.push({ kind: 'failed', at, label: `${m.reason}: ${why}` });
          say(raid, at, `${theBoss(raid)} tries to rally (${m.reason}), but ${why}.`, 'good');
          feed(raid, { at, kind: 'note', who: theBoss(raid), verb: 'fails to rally', cause: `${m.reason}. ${why.charAt(0).toUpperCase()}${why.slice(1)}`, ...(attr ? { attr } : {}), hp: [raid.hp, raid.hp] });
        };
        if (raid.ward) {
          raid.ward = false;
          return fails('your ritual’s calm holds it back', 'spirit');
        }
        if ((raid.blocks ?? 0) > 0) {
          raid.blocks = (raid.blocks ?? 1) - 1;
          return fails('your gear holds it back');
        }
        if (hasSet(b, 'keeper', 5) && !marks[`keeper-block:${day}`]) {
          marks[`keeper-block:${day}`] = 1;
          return fails('the Temple Keeper holds the day’s first rally back');
        }
        if (hasLegendary(b, 'heartstone') && !marks.heartstone) {
          marks.heartstone = 1;
          return fails('your Heartstone holds the raid’s first rally back');
        }
        const soften = Math.min(100, raid.soften ?? 0);
        raid.soften = 0;
        const gearTimes = raid.gear?.length ? gearRallyTimes(b, day, { days: world.days, health: world.health }) : 1;
        const amount = Math.max(1, Math.round(raid.maxHp * RALLY_SHARE * sizeTimes(m.size) * difficultyOf(raid.difficulty).strikes * calmTimes(traitsWithGear(traits, b)) * gearTimes * (1 - soften / 100)));
        if (p.gear) {
          const notes: WearNote[] = [];
          p.gear = wearArmour(p.gear, raid.id, `armour:${m.key}`, notes);
          noteRaidWear(p, notes, at, world.levels);
        }
        const before = raid.hp;
        if (!raid.shadow) raid.hp = Math.min(raid.maxHp, raid.hp + amount);
        const healed = raid.shadow ? amount : raid.hp - before;
        raid.struck[m.key].dmg = healed;
        if (!healed) return;
        raid.stats.rallies += 1;
        raid.stats.healed += healed;
        ev.push({ kind: 'rally', amount: healed, at: when(m.at), key: m.key, label: m.reason });
        say(raid, when(m.at), `${theBoss(raid)} rallies: ${m.reason}. It heals ${healed}.`, 'hurt');
        feed(raid, { at: when(m.at), kind: 'rally', who: theBoss(raid), verb: 'rallies', cause: m.reason, amount: healed, hp: [before, raid.hp] });
      },
    });
  }
  for (const [key, s] of misses.back) {
    happenings.push({
      at: to,
      order: 3,
      apply: (ev) => {
        if (raid.ended) return;
        s.undone = true;
        // Together, the rally's move just goes from the person's row.
        if (raid.shadow) return void ev.push({ kind: 'back', key });
        const before = raid.hp;
        raid.hp = Math.max(1, raid.hp - s.dmg);
        say(raid, to, `Taken back: LiferOS caught up and that miss wasn’t one. The boss loses the ${before - raid.hp} it healed.`, 'good');
        feed(raid, { at: to, kind: 'hit', who: 'LiferOS', verb: 'takes it back', cause: 'That miss wasn’t one', amount: before - raid.hp, hp: [before, raid.hp] });
      },
    });
  }
  for (const g of misses.good) {
    happenings.push({
      at: when(g.at),
      order: 4,
      apply: (ev) => {
        raid.stats.goodDays += 1;
        const b = gearAt(raid, when(g.at));
        hit(p, { at: when(g.at), amount: Math.max(1, Math.round(raid.maxHp * GOOD_DAY_SHARE * goodDayTimes(traitsWithGear(traits, b)) * (1 + (b.goodDay ?? 0) / 100))), critical: false, good: true, label: `On point ${goodDayWord(g.day, now)}: nothing missed` }, ev);
      },
    });
  }

  happenings.sort((a, b) => a.at - b.at || a.order - b.order);
  for (const h of happenings) {
    if (raid.ended) break;
    h.apply(events);
  }
  if (!raid.ended && !raid.shadow && now >= raid.endsAt) escape(p, raid.endsAt, events);
  raid.processedAt = now;
  forgetSettled(raid.struck, now);
  forgetMarks(marks, addDays(today, -10));
  return { play: p, events };
}

/** Changes how hard, from now: the boss keeps its share of health; a win pays each level's share by time. */
export function changeRaidDifficulty(play: RaidPlay, level: Difficulty, now: number): RaidPlay {
  if (play.raid.ended || level === play.raid.difficulty) return play;
  const p = clone(play);
  const r = p.raid;
  const before = r.hp;
  const ratio = difficultyOf(level).hp / difficultyOf(r.difficulty).hp;
  r.maxHp = Math.max(50, Math.round(r.maxHp * ratio));
  r.hp = Math.max(1, Math.min(r.maxHp, Math.round(r.hp * ratio)));
  r.levels = [...r.levels, { level, from: now }].slice(-50);
  r.difficulty = level;
  feed(r, { at: now, kind: 'note', who: theBoss(r), verb: ratio > 1 ? 'grows' : 'shrinks', cause: `You chose ${difficultyOf(level).label}`, hp: [before, r.hp] });
  say(r, now, `You chose ${difficultyOf(level).label} from now (so far: ${sharesText(levelShares(r, now))}).`);
  return p;
}

/** Changes what makes the boss rally; a rule switched on or changed only looks from now. */
export function changeRaidRules(play: RaidPlay, rules: StrikeRules, now: number): RaidPlay {
  const p = clone(play);
  p.raid.ruleSince = sinceFor(rules, now, p.raid.ruleSince, p.raid.rules);
  p.raid.rules = rules;
  say(p.raid, now, 'You changed what makes the boss rally. New rules only count from now.');
  return p;
}

export const markRaidSeen = (raid: Raid, seq: number): Raid => (raid.seenSeq >= seq ? raid : { ...raid, seenSeq: Math.min(seq, raid.seq) });

/** About how much a day it takes from now to win, against the person's usual day ("about 1.2 usual days a day"). */
export function neededPerDay(raid: Raid, now: number): { perDay: number; ofPace: number } {
  const days = Math.max(1 / 24, (raid.endsAt - now) / (24 * HOUR));
  const perDay = raid.hp / days;
  return { perDay: Math.round(perDay), ofPace: raid.pace > 0 ? perDay / raid.pace : 1 };
}

export const RAID_LEVELS = DIFFICULTIES.map((d) => d.id);
