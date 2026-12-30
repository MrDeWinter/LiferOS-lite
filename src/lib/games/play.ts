import { academyPerson } from '../academyProgress';
import { templeState } from '../temple/store';
import { withBestRace, withBestRaid, type GamesData, type Setup } from './data';
import { advanceRace, changeRaceDifficulty, changeRaceRules, markRaceSeen, startRace, useRaceItem, type RaceLength, type RacePlay } from './race';
import { advanceRaid, changeRaidDifficulty, changeRaidRules, markRaidSeen, raidGearChanged, startRaid, type RaidPlay } from './raid';
import { mend, putOn, reforge, salvage, sell, takeOff, tidy, type GearState } from './gear/stash';
import type { Place } from './gear/defs';
import type { Difficulty } from './enemies';
import type { StrikeRules } from './strikeRules';
import { changeGames, gamesData } from './store';
import { gameWorld } from './world';
import { stableJson } from '../jsonText';

/**
 * The games' steps as the screens take them: each one first brings the game up to now (everything that happened since
 * it was last looked at), then does what was asked, and saves only when something changed.
 */

export const gamesPerson = (): string => templeState().personId ?? academyPerson();

/** The Temple has to be read before a game can be: what's already on the record must never count as a hit. */
export const gamesReady = () => templeState().status === 'ready';

/** Saves the setup for the next game; with `forRun`, the open games take the new rules from now. */
export function saveSetup(setup: Setup, forOpen: boolean): void {
  const now = Date.now();
  if (forOpen) lookAtEverything(now);
  changeGames((d) => {
    let next: GamesData = { ...d, setup };
    const differs = (rules: unknown) => JSON.stringify(rules) !== JSON.stringify(setup.rules);
    if (forOpen && d.raid && !d.raid.ended && differs(d.raid.rules)) next = { ...next, raid: changeRaidRules({ raid: d.raid, gold: d.gold }, setup.rules, now).raid };
    if (forOpen && d.race && !d.race.ended && differs(d.race.rules)) next = { ...next, race: changeRaceRules({ race: d.race, gold: d.gold }, setup.rules, now).race };
    return next;
  });
}

/** Takes the Gamemaster's suggested rules (for the next game, and the open ones when asked). */
export function acceptSuggestion(forOpen: boolean): void {
  const data = gamesData();
  if (!data.suggestion) return;
  const rules: StrikeRules = data.suggestion.rules;
  saveSetup({ ...data.setup, rules }, forOpen);
  changeGames((d) => ({ ...d, suggestion: null }));
}

export const dismissSuggestion = () => changeGames((d) => (d.suggestion ? { ...d, suggestion: null } : d));

/**
 * How hard: for the next game, and with `game` that open game from now (a boss keeps its share of HP, a
 * ghost changes pace; a win pays by how long each level was played).
 */
export function chooseDifficulty(level: Difficulty, game: 'raid' | 'race' | null): void {
  const now = Date.now();
  if (game) lookAtEverything(now);
  changeGames((d) => {
    let next: GamesData = { ...d, setup: { ...d.setup, difficulty: level } };
    if (game === 'raid' && d.raid && !d.raid.ended) next = { ...next, raid: changeRaidDifficulty({ raid: d.raid, gold: d.gold }, level, now).raid };
    if (game === 'race' && d.race && !d.race.ended) next = { ...next, race: changeRaceDifficulty({ race: d.race, gold: d.gold }, level, now).race };
    return next;
  });
}

// ---- The Boss Raid and the Foot Race ------------------------------------------------------------------

const newGameId = (kind: string, now: number) => `${kind}-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** Brings the open raid up to now (gold it pays lands at once; an ended raid joins the best runs). */
export function lookAtRaid(now = Date.now()): void {
  if (!gamesReady()) return;
  const d = gamesData();
  if (!d.raid || d.raid.ended) return;
  const { play } = advanceRaid({ raid: d.raid, gold: d.gold, gear: d.gear }, gameWorld(gamesPerson(), now), now);
  saveRaid(d.raid, play);
}

function saveRaid(before: GamesData['raid'], after: RaidPlay) {
  if (stableJson({ ...before, processedAt: 0 }) === stableJson({ ...after.raid, processedAt: 0 }) && after.gold === gamesData().gold && stableJson(after.gear) === stableJson(gamesData().gear)) return;
  changeGames((d) => {
    let next: GamesData = { ...d, raid: after.raid, gold: after.gold, gear: after.gear ?? d.gear };
    if (after.raid.ended) next = withBestRaid(next, after.raid);
    return next;
  });
}

/** Brings the open race up to now. */
export function lookAtRace(now = Date.now()): void {
  if (!gamesReady()) return;
  const d = gamesData();
  if (!d.race || d.race.ended) return;
  const { play } = advanceRace({ race: d.race, gold: d.gold }, gameWorld(gamesPerson(), now), now);
  saveRace(d.race, play);
}

function saveRace(before: GamesData['race'], after: RacePlay) {
  if (stableJson({ ...before, processedAt: 0 }) === stableJson({ ...after.race, processedAt: 0 }) && after.gold === gamesData().gold) return;
  changeGames((d) => {
    let next: GamesData = { ...d, race: after.race, gold: after.gold };
    if (after.race.ended) next = withBestRace(next, after.race);
    return next;
  });
}

/** Every open game up to now. */
export function lookAtEverything(now = Date.now()): void {
  lookAtRaid(now);
  lookAtRace(now);
}

/** Starts a raid against this week's boss with the setup as it is (an open raid is given up). */
export function startTheRaid(now = Date.now()): boolean {
  if (!gamesReady()) return false;
  const d = gamesData();
  const gear = tidy(d.gear, now);
  const raid = startRaid({ difficulty: d.setup.difficulty, power: d.setup.power, rules: d.setup.rules }, gameWorld(gamesPerson(), now), now, newGameId('raid', now), gear);
  changeGames((g) => ({ ...g, raid, gear }));
  return true;
}

/** Gives up the open raid, or puts an ended one away. Nothing is lost but the raid. */
export const leaveRaid = () => changeGames((d) => (d.raid ? { ...d, raid: null } : d));

/** Starts a race against last week's you (an open race is given up). */
export function startTheRace(length: RaceLength, now = Date.now()): boolean {
  if (!gamesReady()) return false;
  const d = gamesData();
  const race = startRace({ length, difficulty: d.setup.difficulty, power: d.setup.power, rules: d.setup.rules }, gameWorld(gamesPerson(), now), now, newGameId('race', now));
  changeGames((g) => ({ ...g, race }));
  return true;
}

export const leaveRace = () => changeGames((d) => (d.race ? { ...d, race: null } : d));

/** Uses the item in hand in the race (brought up to now first). */
export function useItemInRace(now = Date.now()): void {
  lookAtRace(now);
  const d = gamesData();
  if (!d.race || d.race.ended) return;
  const { play } = useRaceItem({ race: d.race, gold: d.gold }, now);
  saveRace(d.race, play);
}

export function markRaidReplaySeen(seq: number): void {
  changeGames((d) => (d.raid && d.raid.seenSeq < seq ? { ...d, raid: markRaidSeen(d.raid, seq) } : d));
}

export function markRaceReplaySeen(seq: number): void {
  changeGames((d) => (d.race && d.race.seenSeq < seq ? { ...d, race: markRaceSeen(d.race, seq) } : d));
}

// ---- Gear --------------------------------------------------------------------------------------------------------

/**
 * Changes the person's gear (brought up to now first, so what's worn counts from this moment): the open raid
 * notes what's worn from now. Answers false when nothing changed.
 */
function gearStep(change: (gear: GearState, d: GamesData) => { gear: GearState; gold?: number } | null): boolean {
  if (!gamesReady()) return false;
  const now = Date.now();
  lookAtEverything(now);
  const d = gamesData();
  const out = change(tidy(d.gear, now), d);
  if (!out) return false;
  const world = gameWorld(gamesPerson(), now);
  changeGames((g) => {
    let next: GamesData = { ...g, gear: out.gear, gold: g.gold + (out.gold ?? 0) };
    if (g.raid && !g.raid.ended) next = { ...next, raid: raidGearChanged({ raid: g.raid, gold: next.gold, gear: out.gear }, out.gear, world, now).raid };
    // A raid together: its private raid counts what's worn from now too.
    const together = g.together.raid;
    if (together?.shadow && !together.paid) next = { ...next, together: { ...next.together, raid: { ...together, shadow: raidGearChanged({ raid: together.shadow, gold: next.gold, gear: out.gear }, out.gear, world, now).raid } } };
    return next;
  });
  return true;
}

export const putOnGear = (id: string, place?: Place) => gearStep((g) => ({ gear: putOn(g, id, place) }));
export const takeOffGear = (place: Place) => gearStep((g) => ({ gear: takeOff(g, place) }));
export const salvageGear = (id: string) => gearStep((g) => ({ gear: salvage(g, id).gear }));
export const sellGear = (id: string) => gearStep((g) => {
  const out = sell(g, id);
  return out.gold ? { gear: out.gear, gold: out.gold } : null;
});
export const reforgeGear = (id: string, index: number) => gearStep((g) => {
  const out = reforge(g, id, index);
  return out ? { gear: out } : null;
});
/** Mends a piece for gold. */
export const mendGear = (id: string) => gearStep((g, d) => {
  const out = mend(g, id, d.gold);
  return out ? { gear: out.gear, gold: -out.cost.gold } : null;
});
