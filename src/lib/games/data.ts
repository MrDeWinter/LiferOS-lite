import { DIFFICULTIES, ENEMIES, STARTING_GOLD, type Difficulty } from './enemies';
import { levelShares, rewardLevel, sharesText } from './feed';
import { DEFAULT_POWER, cleanPower, powerName, type Power } from './powers';
import { cleanTraits, cleanWeakness } from './traits';
import { isGameAttr } from './attrs';
import { NEW_GEAR, cleanGear, type GearState } from './gear/stash';
import { DEFAULT_RULES, cleanRules, type StrikeRules } from './strikeRules';
import { RACE_LENGTHS, raceLengthOf, type Race } from './race';
import type { Raid } from './raid';
import type { Mine, TogetherKind } from './together';
import { stableJson } from '../jsonText';

/**
 * Everything the games keep for a person: their gold, setup (what fights, what costs them, how hard), the open games,
 * their gear, their best games and rules the Gamemaster suggested. Kept in this browser per person, or online beside
 * their Academy progress (ws_progress, which holds 64 KB a person: the games keep themselves small).
 */

export interface BestRun {
  game: 'raid' | 'race';
  /** Played together, with this many people. */
  party?: number;
  /** A raid's boss or a race's length, in words. */
  name: string;
  difficulty: Difficulty;
  /** The levels it was played at, by time ("Normal 70%, Hell 30%"), when more than one. */
  mix?: string;
  power: string;
  /** A raid's boss that got away, a race lost. */
  outcome: 'won' | 'escaped' | 'lost';
  score: number;
  /** How long it took (hours). */
  hours: number;
  at: number;
}

export interface RulesSuggestion {
  rules: StrikeRules;
  /** The agent's name. */
  by: string;
  why: string;
  at: string;
}

export interface Setup {
  power: Power;
  difficulty: Difficulty;
  rules: StrikeRules;
}

export interface GamesData {
  gold: number;
  /** The starting gold has been given (once per person). */
  given: boolean;
  setup: Setup;
  suggestion: RulesSuggestion | null;
  /** The Boss Raid alone: this week's boss. */
  raid: Raid | null;
  /** The Foot Race alone: you against last week's you. */
  race: Race | null;
  /** The person's own side of their games together (one raid and one race at a time): what their record did. */
  together: Record<TogetherKind, Mine | null>;
  /** Their gear: what they wear, their stash, the Found shelf, shards (the raid uses it, alone and together). */
  gear: GearState;
  best: BestRun[];
  updatedAt: string;
}

export const BEST_KEPT = 12;
/** The games' share of the person's ws_progress row. */
export const SIZE_LIMIT = 40_000;

export const NEW_GAMES: GamesData = {
  gold: STARTING_GOLD,
  given: true,
  setup: { power: DEFAULT_POWER, difficulty: 'normal', rules: DEFAULT_RULES },
  suggestion: null,
  raid: null,
  race: null,
  together: { raid: null, race: null },
  gear: NEW_GEAR,
  best: [],
  updatedAt: '',
};

const num = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const isDifficulty = (v: unknown): v is Difficulty => DIFFICULTIES.some((d) => d.id === v);
/** What gear was worn when, as saved (the games wrote it: kept as it is once its shape checks out). */
const cleanGearLog = (v: unknown) => (Array.isArray(v) ? v.filter((e) => e && typeof e.at === 'number' && e.b && typeof e.b === 'object').slice(-8) : undefined);

/** What the traits have done, as saved: numbers by key. */
const cleanMarks = (v: unknown): Record<string, number> => (v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k, n]) => typeof n === 'number' && k.length < 120)) : {});

const OUTCOMES: BestRun['outcome'][] = ['won', 'escaped', 'lost'];
const LOG_TONES = ['hit', 'hurt', 'good', 'info'];
const isLevels = (v: unknown): v is { level: Difficulty; from: number }[] => Array.isArray(v) && v.length > 0 && v.every((l) => l && isDifficulty(l.level) && typeof l.from === 'number');
const linesOf = <T extends { at: number; text: string; tone: string }>(v: unknown): T[] => (Array.isArray(v) ? v.filter((l) => l && typeof l.at === 'number' && typeof l.text === 'string' && LOG_TONES.includes(l.tone)) : []) as T[];

/** A raid as saved (the games wrote it): taken as it is once its shape checks out. */
function cleanRaid(v: unknown): Raid | null {
  const r = v as Partial<Raid> | null;
  if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !r.boss || !(r.boss in ENEMIES) || !isDifficulty(r.difficulty)) return null;
  if (typeof r.hp !== 'number' || typeof r.maxHp !== 'number' || typeof r.startedAt !== 'number' || typeof r.endsAt !== 'number' || typeof r.processedAt !== 'number') return null;
  return {
    ...(r as Raid),
    power: cleanPower(r.power),
    rules: cleanRules(r.rules),
    ruleSince: r.ruleSince && typeof r.ruleSince === 'object' ? r.ruleSince : {},
    seen: r.seen && typeof r.seen === 'object' ? r.seen : {},
    struck: r.struck && typeof r.struck === 'object' ? r.struck : {},
    log: linesOf(r.log),
    feed: Array.isArray(r.feed) ? r.feed : [],
    seq: num(r.seq),
    seenSeq: num(r.seenSeq),
    levels: isLevels(r.levels) ? r.levels : [{ level: r.difficulty, from: r.startedAt }],
    stats: { hits: 0, damage: 0, rallies: 0, healed: 0, goodDays: 0, ...(r.stats ?? {}) },
    traits: cleanTraits(r.traits),
    weak: cleanWeakness(r.weak),
    marks: cleanMarks(r.marks),
    ward: r.ward === true,
    gear: cleanGearLog(r.gear),
    blocks: Math.max(0, Math.min(3, typeof r.blocks === 'number' ? r.blocks : 0)),
    soften: Math.max(0, Math.min(100, typeof r.soften === 'number' ? r.soften : 0)),
  };
}

/** A race as saved: taken as it is once its shape checks out. */
function cleanRace(v: unknown): Race | null {
  const r = v as Partial<Race> | null;
  if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !RACE_LENGTHS.some((l) => l.id === r.length) || !isDifficulty(r.difficulty) || typeof r.seed !== 'string') return null;
  if (typeof r.track !== 'number' || typeof r.you !== 'number' || typeof r.ghost !== 'number' || typeof r.startedAt !== 'number' || typeof r.endsAt !== 'number' || typeof r.processedAt !== 'number' || !Array.isArray(r.moves)) return null;
  return {
    ...(r as Race),
    power: cleanPower(r.power),
    rules: cleanRules(r.rules),
    ruleSince: r.ruleSince && typeof r.ruleSince === 'object' ? r.ruleSince : {},
    moves: r.moves.filter((m): m is [number, number] => Array.isArray(m) && typeof m[0] === 'number' && typeof m[1] === 'number'),
    movesDone: num(r.movesDone),
    effects: r.effects && typeof r.effects === 'object' ? r.effects : {},
    seen: r.seen && typeof r.seen === 'object' ? r.seen : {},
    struck: r.struck && typeof r.struck === 'object' ? r.struck : {},
    log: linesOf(r.log),
    feed: Array.isArray(r.feed) ? r.feed : [],
    seq: num(r.seq),
    seenSeq: num(r.seenSeq),
    levels: isLevels(r.levels) ? r.levels : [{ level: r.difficulty, from: r.startedAt }],
    stats: { moves: 0, stumbles: 0, items: 0, lost: 0, ...(r.stats ?? {}) },
  };
}

/** A person's side of a game together, as saved. */
function cleanMine(v: unknown, kind: TogetherKind): Mine | null {
  const m = v as Partial<Mine> | null;
  if (!m || typeof m !== 'object' || typeof m.roomId !== 'string' || m.kind !== kind || !isDifficulty(m.level) || typeof m.processedAt !== 'number') return null;
  return {
    ...(m as Mine),
    power: cleanPower(m.power),
    rules: cleanRules(m.rules),
    pace: num(m.pace),
    share: Math.max(1, num(m.share, 1)),
    joinedAt: num(m.joinedAt),
    startedAt: typeof m.startedAt === 'number' ? m.startedAt : null,
    endsAt: typeof m.endsAt === 'number' ? m.endsAt : null,
    ruleSince: m.ruleSince && typeof m.ruleSince === 'object' ? m.ruleSince : {},
    seen: m.seen && typeof m.seen === 'object' ? m.seen : {},
    struck: m.struck && typeof m.struck === 'object' ? m.struck : {},
    moves: Array.isArray(m.moves) ? m.moves.filter((x) => Array.isArray(x) && x.length === 3) : [],
    uses: Array.isArray(m.uses) ? m.uses.filter((x) => Array.isArray(x) && x.length === 2) : [],
    labels: m.labels && typeof m.labels === 'object' ? m.labels : {},
    seenKeys: Array.isArray(m.seenKeys) ? m.seenKeys.filter((k) => typeof k === 'string').slice(-200) : [],
    coins: num(m.coins),
    // A raid together: the role, traits and private raid (gear and traits counted as alone).
    gearOn: m.gearOn === true ? true : undefined,
    boss: m.boss && m.boss in ENEMIES ? m.boss : undefined,
    role: isGameAttr(m.role) ? m.role : undefined,
    traits: cleanTraits(m.traits),
    shadow: m.shadow ? (cleanRaid(m.shadow) ?? undefined) : undefined,
    rallies: m.rallies && typeof m.rallies === 'object' ? m.rallies : undefined,
    found: Array.isArray(m.found) ? m.found.filter((p) => p && typeof p === 'object' && typeof p.id === 'string' && typeof p.k === 'string').slice(0, 8) : undefined,
  };
}

function cleanBest(v: unknown): BestRun | null {
  const b = v as Partial<BestRun> | null;
  if (!b || typeof b !== 'object' || !isDifficulty(b.difficulty) || (b.game !== 'raid' && b.game !== 'race')) return null;
  return {
    game: b.game,
    name: typeof b.name === 'string' ? b.name.slice(0, 80) : '',
    ...(typeof b.party === 'number' && b.party > 1 ? { party: Math.min(4, Math.round(b.party)) } : {}),
    difficulty: b.difficulty, ...(typeof b.mix === 'string' && b.mix ? { mix: b.mix.slice(0, 80) } : {}), power: typeof b.power === 'string' ? b.power.slice(0, 80) : '', outcome: OUTCOMES.includes(b.outcome as BestRun['outcome']) ? (b.outcome as BestRun['outcome']) : 'won', score: Math.max(0, Math.round(num(b.score))), hours: Math.max(0, num(b.hours)), at: num(b.at) };
}

function cleanSuggestion(v: unknown): RulesSuggestion | null {
  const s = v as Partial<RulesSuggestion> | null;
  if (!s || typeof s !== 'object' || typeof s.by !== 'string' || !s.rules) return null;
  return { rules: cleanRules(s.rules), by: s.by.slice(0, 80), why: typeof s.why === 'string' ? s.why.slice(0, 500) : '', at: typeof s.at === 'string' ? s.at : new Date().toISOString() };
}

export function cleanGames(value: unknown): GamesData {
  const raw = value as Partial<GamesData> | null;
  if (!raw || typeof raw !== 'object') return NEW_GAMES;
  const setup = (raw.setup ?? {}) as Partial<Setup>;
  return {
    gold: Math.max(0, Math.round(num(raw.gold, STARTING_GOLD))),
    given: true,
    setup: {
      power: cleanPower(setup.power),
      difficulty: isDifficulty(setup.difficulty) ? setup.difficulty : 'normal',
      rules: cleanRules(setup.rules),
    },
    suggestion: cleanSuggestion(raw.suggestion),
    raid: cleanRaid(raw.raid),
    race: cleanRace(raw.race),
    together: { raid: cleanMine(raw.together?.raid, 'raid'), race: cleanMine(raw.together?.race, 'race') },
    gear: cleanGear(raw.gear),
    best: (Array.isArray(raw.best) ? raw.best : []).map(cleanBest).filter((b): b is BestRun => b !== null).slice(0, BEST_KEPT),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
  };
}

/**
 * Keeps the games under their share of the row: the logs and feeds are shortened first, then what each game
 * remembers of the record, oldest days first.
 */
export function fitted(data: GamesData): GamesData {
  const size = (d: GamesData) => JSON.stringify(d).length;
  if (size(data) <= SIZE_LIMIT) return data;
  let out: GamesData = { ...data };
  const short = (keep: number) => {
    if (out.raid) out = { ...out, raid: { ...out.raid, log: out.raid.log.slice(-keep), feed: out.raid.feed.slice(-keep) } };
    if (out.race) out = { ...out, race: { ...out.race, log: out.race.log.slice(-keep), feed: out.race.feed.slice(-keep) } };
    for (const kind of ['raid', 'race'] as const) {
      const mine = out.together[kind];
      if (mine) out = { ...out, together: { ...out.together, [kind]: { ...mine, seenKeys: mine.seenKeys.slice(-keep * 2) } } };
    }
  };
  for (const keep of [24, 12, 6]) {
    short(keep);
    if (size(out) <= SIZE_LIMIT) return out;
  }
  for (const part of ['raid', 'race'] as const) {
    const game = out[part];
    if (!game) continue;
    const seen = { ...game.seen };
    const days = Object.keys(seen).sort();
    while (days.length > 2 && size({ ...out, [part]: { ...game, seen } }) > SIZE_LIMIT) delete seen[days.shift()!];
    out = { ...out, [part]: { ...game, seen } };
    if (size(out) <= SIZE_LIMIT) return out;
  }
  // A game together keeps its own words for its moves only while there's room.
  for (const kind of ['raid', 'race'] as const) {
    const mine = out.together[kind];
    if (!mine) continue;
    out = { ...out, together: { ...out.together, [kind]: { ...mine, labels: {} } } };
    if (size(out) <= SIZE_LIMIT) return out;
  }
  return out;
}

const byBest = (a: BestRun, b: BestRun) => ((a.outcome === 'won') === (b.outcome === 'won') ? b.score - a.score || b.at - a.at : a.outcome === 'won' ? -1 : 1);

export function withBestEntry(data: GamesData, entry: BestRun): GamesData {
  if (data.best.some((b) => b.at === entry.at && b.game === entry.game)) return data;
  return { ...data, best: [...data.best, entry].sort(byBest).slice(0, BEST_KEPT) };
}

const hoursOf = (from: number, to: number) => Math.round(((to - from) / 3_600_000) * 10) / 10;

/** An ended raid goes into the best runs. */
export function withBestRaid(data: GamesData, raid: Raid): GamesData {
  if (!raid.ended) return data;
  const shares = levelShares(raid);
  return withBestEntry(data, {
    game: 'raid',
    name: ENEMIES[raid.boss].name,
    difficulty: rewardLevel(raid),
    ...(shares.length > 1 ? { mix: sharesText(shares) } : {}),
    power: powerName(raid.power),
    outcome: raid.ended.outcome,
    score: raid.ended.score,
    hours: hoursOf(raid.startedAt, raid.ended.at),
    at: raid.ended.at,
  });
}

/** An ended race goes into the best runs. */
export function withBestRace(data: GamesData, race: Race): GamesData {
  if (!race.ended) return data;
  const shares = levelShares(race);
  return withBestEntry(data, {
    game: 'race',
    name: `${raceLengthOf(race.length).label} race`,
    difficulty: rewardLevel(race),
    ...(shares.length > 1 ? { mix: sharesText(shares) } : {}),
    power: powerName(race.power),
    outcome: race.ended.outcome,
    score: race.ended.score,
    hours: hoursOf(race.startedAt, race.ended.at),
    at: race.ended.at,
  });
}

/**
 * The newer of two copies (another window or device saved since). Two copies saved at the same moment are told apart
 * by their contents, so every window keeps the same one whichever it had (keeping its own made two windows answer
 * each other for ever).
 */
export function newer(a: GamesData, b: GamesData): GamesData {
  if (a.updatedAt !== b.updatedAt) return b.updatedAt > a.updatedAt ? b : a;
  return stableJson(b) > stableJson(a) ? b : a;
}
