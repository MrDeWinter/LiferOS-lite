import type { PersonId } from '../../types/crm';
import { DIFFICULTIES, ENEMIES } from '../games/enemies';
import { lookAtEverything } from '../games/play';
import { RACE_ITEMS, raceLengthOf } from '../games/race';
import { neededPerDay, raidWeak } from '../games/raid';
import { powerName, powerSays } from '../games/powers';
import { ROUNDED, traitLines, weaknessText, type Traits } from '../games/traits';
import { PLACES, PLACE_NAMES, legendaryOf, setOf } from '../games/gear/defs';
import { maxDurability, needOf, pieceName, propText, propsOf, rarityWord, wearWord, type Piece } from '../games/gear/piece';
import { changeGames, gamesData } from '../games/store';
import { LIFE_RULES, PRESETS, cleanRules, ruleText, type LifeRuleId, type StrikeRules } from '../games/strikeRules';
import { PARTY_ITEMS, ROLES, bossName, type PartyRace, type PartyRaid } from '../games/together';
import { viewOf } from '../games/togetherPlay';
import { togetherState } from '../games/togetherStore';
import { Refused, clean, type ConnectorJob } from './shared';

/**
 * The Academy's games for AI apps (area `temple`, part `games`; tools in tools/temple.mjs): an agent reads the
 * person's raid, race and setup, and may suggest what hurts them (the life rules), which waits for the person's Accept.
 * Agents never play for the person and never change their setup, gold or games.
 */

type Args = Record<string, unknown>;
type Answer = { result: unknown; summary: string };

const GAME_TOOLS = new Set(['temple_games', 'temple_suggest_game_rules']);

function rulesInWords(rules: StrikeRules) {
  return {
    lifeRules: LIFE_RULES.filter(({ id }) => rules.life[id].on).map(({ id, label }) => ({ rule: id, label, size: rules.life[id].size, says: ruleText(id, rules.life[id]) })),
  };
}

/**
 * The person's games together: what's on, who with, and the numbers (never what earned anyone's numbers), plus the
 * invitations waiting for them. Their own life stays their own: only their own part says what their rules are.
 */
function togetherOverview(d: ReturnType<typeof gamesData>, now: number) {
  const store = togetherState();
  if (store.status !== 'ready' || !store.me) return null;
  const me = store.me;
  const names = store.names;
  const nameOf = (id: string) => (id === me ? 'they' : names[id] || 'someone in this LiferOS');
  const games = (['raid', 'race'] as const).flatMap((kind): Record<string, unknown>[] => {
    const mine = d.together[kind];
    const room = mine ? store.rooms.find((r) => r.id === mine.roomId) : null;
    if (!mine || !room) return [];
    const view = viewOf(room, now);
    const base = { game: kind === 'raid' ? 'Boss Raid together' : 'Foot Race together', with: room.memberIds.filter((id) => id !== me).map(nameOf), state: view.state, ...(room.data.endsAt ? { endsAt: new Date(room.data.endsAt).toISOString() } : {}), whatFights: powerName(mine.power), difficulty: DIFFICULTIES.find((x) => x.id === mine.level)?.label };
    if (kind === 'raid') {
      const r = view as PartyRaid;
      return [
        {
          ...base,
          boss: bossName(r.boss),
          health: `${r.hp} of ${r.maxHp}`,
          // Each person's role (their strongest attribute: all the room knows of their Temple) and what it held back.
          parts: r.players.map((p) => ({ who: nameOf(p.id), hit: p.damage, rallied: p.healed, ...(p.role ? { role: `${ROLES[p.role].name}: ${ROLES[p.role].says}`, heldBack: p.saved } : {}) })),
          ...(r.weak && mine.gearOn ? { weakness: weaknessText(r.weak) + (r.weak2 ? `; a Seer found a second weak spot: ${r.weak2}` : '') } : {}),
          ...(mine.found?.length ? { yourDrops: mine.found.map((p) => p.name) } : {}),
        },
      ];
    }
    const r = view as PartyRace;
    const you = r.runners.find((x) => x.id === me);
    return [{ ...base, length: raceLengthOf(r.length).label, counted: r.open ? 'raw XP' : 'each at their own pace', places: r.places.map((id) => ({ who: nameOf(id), share: `${Math.round(((r.runners.find((x) => x.id === id)?.pos ?? 0) / r.track) * 100)}%` })), ...(you?.item ? { itemInHand: PARTY_ITEMS[you.item].name } : {}) }];
  });
  const invitations = store.rooms
    .filter((r) => r.invitedIds.includes(me) && r.data.startedAt === undefined)
    .map((r) => ({ game: r.kind === 'raid' ? 'Boss Raid together' : 'Foot Race together', from: nameOf(r.createdBy), ...(r.kind === 'raid' && r.data.boss ? { boss: bossName(r.data.boss) } : { length: raceLengthOf(r.data.length ?? 'day').label }) }));
  return { games, invitations };
}

/** A raid's traits in words (what the Temple gives it, read when it began). */
function traitsInWords(t: Traits | undefined) {
  if (!t) return undefined;
  return {
    traits: traitLines(t).map((l) => ({ trait: l.title, does: l.says, ...(l.signature ? { signature: l.signature } : {}) })),
    ...(t.rounded ? { rounded: ROUNDED.says } : {}),
  };
}

/** A piece of gear in words: what it is and does, and how worn (agents read gear, never change it). */
function pieceInWords(p: Piece) {
  const legendary = p.r === 'legendary' && !p.set ? legendaryOf(p.k) : undefined;
  return {
    name: pieceName(p),
    rarity: rarityWord(p),
    ...(p.set ? { set: setOf(p.set).name } : {}),
    itemLevel: p.il,
    needs: `${needOf(p).attr} level ${needOf(p).level}`,
    properties: propsOf(p).map(propText),
    ...(legendary ? { power: legendary.power } : {}),
    durability: `${p.d} of ${maxDurability(p)}${wearWord(p) ? ` (${wearWord(p)})` : ''}`,
  };
}

function overview(): Answer {
  lookAtEverything();
  const d = gamesData();
  const now = Date.now();
  return {
    result: {
      gold: d.gold,
      gear: {
        worn: Object.fromEntries(PLACES.filter((p) => d.gear.worn[p]).map((p) => [`${PLACE_NAMES[p]}${p === 'ring2' ? ' (second)' : ''}`, pieceInWords(d.gear.worn[p]!)])),
        stash: d.gear.stash.map((p) => `${pieceName(p)} (${rarityWord(p)}, item level ${p.il})`),
        ...(d.gear.found.length ? { waitingForRoom: d.gear.found.map((p) => pieceName(p)) } : {}),
        shards: d.gear.shards,
      },
      setup: {
        whatFights: `${powerName(d.setup.power)}: ${powerSays(d.setup.power)}`,
        difficulty: DIFFICULTIES.find((x) => x.id === d.setup.difficulty)?.label,
        whatHurts: rulesInWords(d.setup.rules),
      },
      raid: d.raid
        ? {
            boss: ENEMIES[d.raid.boss].name,
            ...(d.raid.ended ? { ended: d.raid.ended.outcome === 'won' ? `Won, score ${d.raid.ended.score}` : 'The boss got away' } : { endsAt: new Date(d.raid.endsAt).toISOString(), neededPerDay: neededPerDay(d.raid, now).perDay }),
            health: `${d.raid.hp} of ${d.raid.maxHp}`,
            whatFights: powerName(d.raid.power),
            difficulty: DIFFICULTIES.find((x) => x.id === d.raid!.difficulty)?.label,
            whatMakesItRally: rulesInWords(d.raid.rules).lifeRules,
            ...(raidWeak(d.raid) ? { weakness: weaknessText(raidWeak(d.raid)!) } : {}),
            ...(d.raid.traits ? { temple: traitsInWords(d.raid.traits) } : {}),
            lately: d.raid.log.slice(-8).map((l) => l.text),
          }
        : null,
      race: d.race
        ? {
            length: raceLengthOf(d.race.length).label,
            against: d.race.pacer ? 'a pacer (not enough of last week to race)' : 'their ghost: what they did over the same hours last week',
            ...(d.race.ended ? { ended: d.race.ended.outcome === 'won' ? `Won, score ${d.race.ended.score}` : 'Lost' } : { endsAt: new Date(d.race.endsAt).toISOString() }),
            you: `${Math.round(d.race.you)} of ${d.race.track}`,
            ghost: `${Math.round(d.race.ghost)} of ${d.race.track}`,
            ...(d.race.item ? { itemInHand: RACE_ITEMS[d.race.item].name } : {}),
            whatFights: powerName(d.race.power),
            difficulty: DIFFICULTIES.find((x) => x.id === d.race!.difficulty)?.label,
            whatTripsThemUp: rulesInWords(d.race.rules).lifeRules,
            lately: d.race.log.slice(-8).map((l) => l.text),
          }
        : null,
      together: togetherOverview(d, now),
      bestGames: d.best.slice(0, 5).map((b) => ({ game: b.game === 'raid' ? `${b.name} raid` : b.name, outcome: b.outcome, score: b.score, difficulty: b.difficulty, whatFought: b.power })),
      ...(d.suggestion ? { suggestionWaiting: { by: d.suggestion.by, why: d.suggestion.why, ...rulesInWords(d.suggestion.rules) } } : {}),
      note: 'The games give no XP: what the person earns in the Temple powers them. Agents never play for the person.',
    },
    summary: 'Read the games',
  };
}

const HHMM = /^([01]?\d|2[0-3]):[0-5]\d$/;

function suggest(args: Args, agent: string): Answer {
  const why = clean(args.why, 400);
  if (!why) throw new Refused('Say why it fits (why): the person reads it before deciding.');
  const preset = typeof args.preset === 'string' ? PRESETS.find((p) => p.id === args.preset) : undefined;
  if (args.preset !== undefined && !preset) throw new Refused('preset is calm, life or body.');
  const base: StrikeRules = structuredClone(preset?.rules ?? PRESETS[0].rules);
  for (const raw of Array.isArray(args.rules) ? (args.rules as Args[]) : []) {
    const id = raw?.rule as LifeRuleId;
    if (!LIFE_RULES.some((r) => r.id === id)) throw new Refused(`There’s no rule “${String(raw?.rule)}”.`);
    if (raw.by !== undefined && (typeof raw.by !== 'string' || !HHMM.test(raw.by))) throw new Refused(`${id}.by is a time like 09:00.`);
    base.life[id] = { ...base.life[id], on: raw.on !== false, ...(raw.size ? { size: raw.size as StrikeRules['life'][LifeRuleId]['size'] } : {}), ...(raw.by ? { by: raw.by as string } : {}), ...(raw.least !== undefined ? { least: Number(raw.least) } : {}), ...(raw.hours !== undefined ? { hours: Number(raw.hours) } : {}), ...(raw.over !== undefined ? { over: Number(raw.over) } : {}) };
  }
  const rules = cleanRules(base);
  changeGames((d) => ({ ...d, suggestion: { rules, by: agent, why, at: new Date().toISOString() } }));
  return {
    result: { suggested: true, ...rulesInWords(rules), message: 'It waits in the Academy’s games for the person’s Accept or Not now; their setup is unchanged until then.' },
    summary: 'Suggested what hurts the person in the games',
  };
}

/** Runs the games' tools, or answers null for any other tool. */
export async function runGamesTool(_personId: PersonId, job: ConnectorJob, agent: string): Promise<Answer | null> {
  if (!GAME_TOOLS.has(job.tool)) return null;
  return job.tool === 'temple_games' ? overview() : suggest(job.args ?? {}, agent);
}
