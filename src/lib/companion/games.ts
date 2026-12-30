import { useEffect } from 'react';
import type { PersonId } from '../../types';
import { actionSound, feedSound, raceSound, togetherSound } from '../games/sounds';
import { ATTRIBUTES, levelOf, type AttributeKey } from '../temple/attributes';
import { GAME_ATTRS, type GameAttr } from '../games/attrs';
import { numbersOf } from '../temple/derive';
import { ROUNDED, raidWeakness, tagWords, traitLines, traitsOf, traitsSummary, weaknessText, type Traits } from '../games/traits';
import { templeState } from '../temple/store';
import { dayKey } from '../temple/days';
import { DIFFICULTIES, ENEMIES, difficultyOf, enemyPicture, poseForMoment, type Difficulty, type EnemyId } from '../games/enemies';
import { sharesText, type FeedEvent } from '../games/feed';
import { leftText } from '../games/common';
import { cleanPower, dayShare, MIX_KINDS, paceOf, powerName, powerSays } from '../games/powers';
import { cleanRules, LIFE_RULES, PRESETS, SIZES, presetOf, anyLifeRule, type StrikeRules } from '../games/strikeRules';
import {
  acceptSuggestion,
  chooseDifficulty,
  dismissSuggestion,
  leaveRace,
  leaveRaid,
  lookAtEverything,
  markRaceReplaySeen,
  markRaidReplaySeen,
  saveSetup,
  startTheRace,
  startTheRaid,
  useItemInRace,
} from '../games/play';
import { RACE_ITEMS, RACE_LENGTHS, canUseItem, raceGold, raceLengthOf, raceReward, raceWords, type Race, type RaceEvent, type RaceLength } from '../games/race';
import { RAID_DAYS, RAID_GOLD, bossOfWeek, neededPerDay, raidHp, raidReward, raidWeak, raidWords, wornDown, type Raid } from '../games/raid';
import { changeGames, gamesData, onGamesChange } from '../games/store';
import { PARTY_ITEMS, PLAYERS_MAX, ROLES, raidPay, racePay, type Mine, type PartyRace, type PartyRaid, type Room, type TogetherKind } from '../games/together';
import { declineTogether, inviteMore, joinTogether, leaveTogether, markTogetherSeen, setUpTogether, startTogether, togetherLevelWords, useTogetherItem, viewOf } from '../games/togetherPlay';
import { onTogetherChange, roomById, togetherState } from '../games/togetherStore';
import { wordsOf } from '../games/togetherWords';
import { personBoards } from '../games/world';
import type { GamesData } from '../games/data';
import { firstTime } from './workspace';
import { isCompanionHost, tellPhoneHere } from './host';
import type { CompanionJob } from './answers';
import type { Everyone } from './chat';
import { glowOf, maxDurability, pieceName, rarityWord, type Piece } from '../games/gear/piece';
import { allPieces } from '../games/gear/stash';
import { doGearAct, gearPart } from './gear';

/**
 * The Academy's games on LiferCompanion (the phone's Games tab, ui/GamesScreen.kt).
 * This window describes each screen as plain data (bars, pills, panels with their words and the
 * buttons they offer, the replay's moments) and does what a button asks through the games' own steps (play.ts,
 * togetherPlay.ts), so the phone draws only what LiferOS says and the rules live in one place. Each button sent from
 * the phone carries its own id and is done once, whatever the connection does.
 */

export const GAMES_OPS = new Set(['home', 'act', 'seen', 'setup', 'together-setup']);

type Tone = 'good' | 'hurt' | 'gold' | 'info';
interface Pill {
  text: string;
  tone?: Tone;
  icon?: string;
}
interface Bar {
  label: string;
  value: number;
  max: number;
  tone: 'you' | 'enemy';
}
interface Act {
  id: string;
  value?: string;
  label: string;
  style: 'primary' | 'secondary' | 'ghost';
  icon?: string;
  enabled?: boolean;
  why?: string;
  confirm?: { title: string; text: string; yes: string };
  /** The sound the phone plays when it's pressed (added to every button by `withSounds`). */
  sound?: string;
}
interface Row {
  title: string;
  detail?: string;
  icon?: string;
  act?: Act;
  /** A piece of gear drawn as its tile (its picture over its rarity's glow) in place of the icon. */
  piece?: PieceTile;
}
/** What the phone needs to draw a piece's tile: its kind's picture, its rarity's glow and word, and how worn it is. */
interface PieceTile {
  kind: string;
  glow: string;
  rarity: string;
  d: number;
  max: number;
}
interface Panel {
  kicker?: string;
  title: string;
  picture?: string;
  body?: string[];
  bars?: Bar[];
  notes?: string[];
  rows?: Row[];
  actions?: Act[];
  beaten?: boolean;
  /** Drawn under the track: something to keep in mind, not what's in front of the person now. */
  below?: boolean;
}
interface Moment {
  mark: string;
  kind: string;
  side: 'you' | 'foe' | 'both';
  who: string;
  verb: string;
  cause: string;
  amount: string | null;
  critical: boolean;
  shake: 'foe' | 'screen' | null;
  at: number;
  /**
   * `picture` is the enemy as it stands (its still; the phone plays `<picture>-idle` where it has it), `pose` the moving
   * pose the moment lands in (hit, striking), played once, with `<pose>-still` beside it for "Remove animations"
   * (scripts/games-enemies.mjs). No `pose` when the moment leaves the enemy as it stands.
   */
  foe?: { name: string; picture: string; pose?: string; hp: [number, number]; max: number };
  /** In a race: the lane that moved (its id), and where it was before and after, on a track this long. */
  lane?: { id: string; before: number; after: number; length: number };
  /** What it sounds like when it lands (sounds.ts): the phone plays public/games/sounds/<sound>.ogg. */
  sound?: string | null;
  /** A hit's attribute (drawn in its colour, with its icon and name) and what it did to the boss ("its weak spot"). */
  attr?: AttributeKey;
  note?: string;
  /** A piece that dropped (it rises from the beaten boss) or broke. */
  piece?: { kind: string; glow: string; rarity: string; name: string };
}
interface Screen {
  game: 'raid' | 'race' | 'raid-together' | 'race-together';
  state: 'lobby' | 'on' | 'ended';
  title: string;
  subtitle?: string;
  bars: Bar[];
  pills: Pill[];
  track?: { length: number; lanes: { id: string; name: string; avatar: string; person: string; pos: number; label: string; me: boolean; ghost: boolean }[]; traps: number[] };
  panels: Panel[];
  log: { at: number; text: string; tone: string }[];
  replay: Moment[];
  actions: Act[];
}

const REPLAY_SENT = 15;
const pic = (path: string) => path.split('/').pop()!.replace(/\.webp$/, '');
const nameOf = (id: EnemyId) => ENEMIES[id].name;
const levelLabel = (l: Difficulty) => difficultyOf(l).label;
const tileOf = (p: Piece): PieceTile => ({ kind: p.k, glow: glowOf(p), rarity: rarityWord(p), d: p.d, max: maxDurability(p) });

function timeText(ms: number): string {
  const d = new Date(ms);
  const same = new Date().toDateString() === d.toDateString();
  return same ? d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : d.toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
}

const lines = <T extends { at: number; text: string; tone: string }>(log: T[]) => log.slice(-20).map((l) => ({ at: l.at, text: l.text, tone: l.tone }));

// ---- The replay's moments ------------------------------------------------------------------------------------

const feedSide = (e: FeedEvent): Moment['side'] => (e.kind === 'hit' || e.kind === 'rally' || e.kind === 'escaped' || e.kind === 'drop' ? 'foe' : e.kind === 'broke' ? 'you' : 'both');

function feedAmount(e: FeedEvent): string | null {
  if (!e.amount) return null;
  if (e.kind === 'hit') return `−${e.amount}`;
  if (e.kind === 'rally') return `+${e.amount} HP`;
  if (e.kind === 'won') return `+${e.amount} gold`;
  return null;
}

/** The moving pose a moment lands the enemy in, by the picture's name, or nothing when it stays as it stands. */
function poseOf(enemy: EnemyId, kind: string): string | undefined {
  const pose = poseForMoment(kind);
  return pose === 'idle' ? undefined : pic(enemyPicture(enemy, pose, true));
}

function feedMoment(e: FeedEvent): Moment {
  const shake = e.kind === 'hit' ? 'foe' : e.kind === 'rally' ? 'screen' : null;
  return {
    mark: `seq:${e.seq}`,
    kind: e.kind,
    side: feedSide(e),
    who: e.who,
    verb: e.verb,
    cause: e.cause,
    amount: feedAmount(e),
    critical: Boolean(e.critical),
    shake,
    at: e.at,
    sound: feedSound(e),
    ...(e.attr ? { attr: e.attr } : {}),
    ...(e.tag ? { note: tagWords(e.tag) } : {}),
    ...(e.piece ? { piece: { kind: e.piece.k, glow: glowOf(e.piece), rarity: rarityWord(e.piece), name: e.piece.name } } : {}),
    ...(e.foe ? { foe: { name: nameOf(e.foe.enemy), picture: pic(ENEMIES[e.foe.enemy].picture), pose: poseOf(e.foe.enemy, e.kind), hp: e.foe.hp, max: e.foe.maxHp } } : {}),
  };
}

function raceMoment(race: Race, e: RaceEvent): Moment {
  const ghost = e.kind === 'ghost' || e.kind === 'lost';
  const amount = e.kind === 'run' || e.kind === 'boost' ? (e.amount ? `+${e.amount}` : null) : e.kind === 'ghost' ? (e.amount ? (e.amount > 0 ? `+${e.amount}` : `${e.amount}`) : '0') : e.kind === 'stumble' ? (e.amount ? `−${e.amount}` : null) : e.kind === 'blocked' ? 'blocked' : e.kind === 'won' && e.amount ? `+${e.amount} gold` : null;
  const pos = ghost ? e.ghost : e.you;
  return {
    mark: `seq:${e.seq}`,
    kind: e.kind,
    side: ghost ? 'foe' : 'you',
    who: e.who,
    verb: e.verb,
    cause: e.cause,
    amount,
    critical: Boolean(e.critical),
    shake: e.kind === 'stumble' ? 'screen' : null,
    at: e.at,
    sound: raceSound(e),
    lane: { id: ghost ? 'ghost' : 'you', before: pos[0], after: pos[1], length: race.track },
  };
}

// ---- The Temple's traits -------------------------------------------------------------------------------------------

/** The traits as rows: each with its attribute's icon in its colour (`attr:<key>`), what it does, and its signature. */
function traitsPanel(t: Traits, footnote: string): Panel {
  return {
    below: true,
    title: 'Your traits',
    body: [traitsSummary(t)],
    rows: [
      ...traitLines(t).map((l) => ({ title: l.title, detail: l.signature ? `${l.says} Signature: ${l.signature}` : l.says, icon: `attr:${l.attr}` })),
      ...(t.rounded ? [{ title: ROUNDED.name, detail: ROUNDED.says, icon: 'sparkles' }] : []),
    ],
    notes: [footnote],
  };
}

/** What the person's Temple gives a new raid now (none while the Temple isn't read). */
function traitsPanelNow(): Panel[] {
  const s = templeState();
  if (s.status !== 'ready') return [];
  const attributes = numbersOf(s.days, s.totals).attributes;
  const t = traitsOf(Object.fromEntries(GAME_ATTRS.map((k) => [k, levelOf(attributes[k]).level])) as Record<AttributeKey, number>);
  return [traitsPanel(t, 'Each attribute gives a trait, as strong as its level against your own average. Read when a raid starts and kept for it; every hit carries its attribute, and each week’s boss is weak to one and resists another.')];
}

/** What the party's roles do (a raid together): each with its attribute's icon, those in the party first. */
function rolesPanel(roles: AttributeKey[]): Panel {
  return {
    title: 'Roles',
    body: ['Each person’s strongest attribute gives the party a role; the room shows each person’s role and nothing else of their Temple.'],
    rows: [...GAME_ATTRS]
      .sort((a, b) => Number(roles.includes(b)) - Number(roles.includes(a)))
      .map((k) => {
        const n = roles.filter((r) => r === k).length;
        return { title: `${ROLES[k].name} · ${ATTRIBUTES.find((a) => a.key === k)?.label}${n > 1 ? ` ×${n}` : ''}${n ? '' : ' (nobody)'}`, detail: ROLES[k].says, icon: `attr:${k}` };
      }),
  };
}

// ---- The Boss Raid and the Foot Race alone ---------------------------------------------------------------------

function raidLobby(d: GamesData, now: number): Screen {
  const boss = ENEMIES[bossOfWeek(now)];
  const pace = paceOf(templeState().days, d.setup.power, dayKey(new Date(now)));
  const hp = raidHp(pace, d.setup.difficulty);
  return {
    game: 'raid',
    state: 'lobby',
    title: 'Boss Raid',
    bars: [],
    pills: [],
    panels: [
      {
        kicker: 'This week’s boss',
        title: boss.name,
        picture: pic(boss.picture),
        body: [`One big boss and ${RAID_DAYS} days to bring it down. Its health is ${hp.toLocaleString()}: ${dayShare(hp, pace)} of ${powerName(d.setup.power).toLowerCase()}. Your misses make it rally; a day with nothing missed is a bonus hit.`],
        notes: [`${weaknessText(raidWeakness(now))}.`, `${raidWords(d.setup.difficulty)} A win at ${levelLabel(d.setup.difficulty)} pays ${RAID_GOLD[d.setup.difficulty]} gold; if it gets away, you keep some for what you wore down.`],
        actions: [{ id: 'raid-start', label: 'Start the raid', style: 'primary', icon: 'swords' }],
      },
      ...traitsPanelNow(),
    ],
    log: [],
    replay: [],
    actions: [],
  };
}

/** What a raid dropped that still waits in the stash, to put on from there. */
function foundPanel(d: GamesData, raid: Raid): Panel[] {
  const dropped = new Set(raid.feed.filter((e) => e.kind === 'drop' && e.piece).map((e) => e.piece!.id));
  const found = d.gear.stash.filter((p) => dropped.has(p.id));
  if (!found.length) return [];
  return [{ below: true, title: 'Found in this raid', rows: found.map((p) => ({ title: pieceName(p), detail: rarityWord(p), piece: tileOf(p), act: { id: 'gear-on', value: p.id, label: 'Put on', style: 'secondary' as const, icon: 'shirt' } })) }];
}

function raidScreen(d: GamesData, raid: Raid, now: number): Screen {
  const boss = ENEMIES[raid.boss];
  const need = neededPerDay(raid, now);
  const reward = raidReward(raid, now);
  const won = raid.ended?.outcome === 'won';
  return {
    game: 'raid',
    state: raid.ended ? 'ended' : 'on',
    title: `Boss Raid: ${boss.name}`,
    subtitle: `Powered by ${powerName(raid.power).toLowerCase()}`,
    bars: [{ label: `${boss.name}’s health`, value: raid.hp, max: raid.maxHp, tone: 'enemy' }],
    pills: [
      { text: `${d.gold} gold`, icon: 'coins', tone: 'gold' },
      ...(raid.ended ? [] : [{ text: `${leftText(raid.endsAt - now)} left`, icon: 'calendar-clock' }]),
      { text: anyLifeRule(raid.rules) ? 'Misses make it rally' : 'Calm: it never rallies' },
      { text: powerName(raid.power) },
      { text: levelLabel(raid.difficulty) },
      ...(raid.ward && !raid.ended ? [{ text: 'Next rally fails', tone: 'good' as const, icon: 'sparkles' }] : []),
    ],
    panels: raid.ended
      ? [
          {
            title: won ? `You brought down ${boss.name}` : `${boss.name} got away`,
            picture: pic(boss.picture),
            beaten: won,
            body: [won ? `Score ${raid.ended.score.toLocaleString()}. You earned ${raid.ended.gold} gold (${sharesText(raidReward(raid).shares)}).` : `You wore it down ${Math.round(wornDown(raid) * 100)}% in ${RAID_DAYS} days.${raid.ended.gold ? ` You keep ${raid.ended.gold} gold for it.` : ''}`],
            actions: [
              { id: 'raid-start', label: `Raid ${ENEMIES[bossOfWeek(now)].name}`, style: 'primary', icon: 'swords' },
              { id: 'raid-leave', label: 'Back to the games', style: 'secondary' },
            ],
          },
          ...foundPanel(d, raid),
        ]
      : [
          {
            kicker: 'This week’s boss',
            title: boss.name,
            picture: pic(boss.picture),
            bars: [{ label: 'Its health', value: raid.hp, max: raid.maxHp, tone: 'enemy' }],
            body: [`To bring it down by ${new Date(raid.endsAt).toLocaleDateString(undefined, { weekday: 'long' })}: about ${need.perDay.toLocaleString()} a day, ${dayShare(need.perDay, raid.pace)} of ${powerName(raid.power).toLowerCase()}.`],
            rows: [
              { title: 'You hit', detail: raid.stats.damage.toLocaleString() },
              { title: 'It rallied', detail: raid.stats.healed ? `+${raid.stats.healed.toLocaleString()}` : '0' },
              { title: 'Good days', detail: String(raid.stats.goodDays) },
              { title: 'A win pays', detail: `${reward.gold} gold` },
            ],
            notes: [...(raidWeak(raid) ? [`${weaknessText(raidWeak(raid)!)}: those hits land harder, and the ones it resists lighter.`] : []), `${powerSays(raid.power)} ${anyLifeRule(raid.rules) ? 'Each miss of your rules makes it rally; a day with nothing missed is a bonus hit.' : 'Nothing makes it rally.'}`],
          },
          ...(raid.traits ? [traitsPanel(raid.traits, 'Read from your Temple when this raid began, and kept for it.')] : []),
        ],
    log: lines(raid.log),
    replay: raid.feed.filter((e) => e.seq > raid.seenSeq).slice(-REPLAY_SENT).map(feedMoment),
    actions: raid.ended ? [] : [{ id: 'raid-leave', label: 'Give up', style: 'ghost', icon: 'log-out', confirm: { title: `Give up the raid on ${boss.name}?`, text: 'The raid ends and pays nothing. You can start a new one at once.', yes: 'Give up' } }],
  };
}

function raceLobby(d: GamesData): Screen {
  return {
    game: 'race',
    state: 'lobby',
    title: 'Foot Race',
    bars: [],
    pills: [],
    panels: [
      ...RACE_LENGTHS.map((l) => ({
        title: l.label,
        body: [`${l.says} Your ghost runs what you did then, at the same times of day; the track is your usual ${l.days === 1 ? 'day' : `${l.days} days`}.`],
        notes: [`A win pays ${raceGold(d.setup.difficulty, l.id as RaceLength)} gold at ${levelLabel(d.setup.difficulty)}.`],
        actions: [{ id: 'race-start', value: l.id, label: 'Start the race', style: 'primary' as const, icon: 'flag' }],
      })),
      { title: 'Items', body: ['Items come by place: behind, Overdrive, Portal and Lasso; ahead, Treadmill, Snare, Shield and a gold coin. With nothing from last week to race, you race a pacer.'] },
    ],
    log: [],
    replay: [],
    actions: [],
  };
}

function raceScreen(d: GamesData, race: Race, me: { name: string; avatar: string; id: string }, now: number): Screen {
  const length = raceLengthOf(race.length);
  const ghost = race.pacer ? 'The pacer' : 'Your ghost';
  const lead = Math.round(race.you - race.ghost);
  const effects: [keyof Race['effects'], string][] = [
    ['overdrive', 'Overdrive ready'],
    ['lasso', 'Lasso tied'],
    ['snare', 'Snare set'],
    ['treadmill', 'Treadmill set'],
    ['shield', 'Shield up'],
  ];
  const panels: Panel[] = [];
  if (race.ended) {
    panels.push({
      title: race.ended.outcome === 'won' ? `You won${race.ended.by === 'finish' ? ' at the line' : ' on time'}` : `${ghost} won${race.ended.by === 'finish' ? ' at the line' : ' on time'}`,
      body: [race.ended.outcome === 'won' ? `${race.ended.gold} gold, score ${race.ended.score.toLocaleString()} (${sharesText(raceReward(race).shares)}).` : `You got ${Math.round((race.you / race.track) * 100)}% of the way.`],
      actions: [
        { id: 'race-start', value: race.length, label: 'Race again', style: 'primary', icon: 'flag' },
        { id: 'race-leave', label: 'Back to the games', style: 'secondary' },
      ],
    });
  } else {
    const usable = canUseItem(race);
    panels.push(
      race.item
        ? {
            kicker: 'In your hand',
            title: RACE_ITEMS[race.item].name,
            body: [RACE_ITEMS[race.item].says],
            actions: [{ id: 'race-item', label: 'Use it', style: 'primary', enabled: usable, why: usable ? undefined : `Only when you’re behind ${ghost.toLowerCase()}` }],
          }
        : { title: 'No item in hand', body: ['An item comes each time you run a fifth of the track: catching-up ones when you’re behind, defending ones when you’re ahead.'] },
    );
    panels.push({ title: race.pacer ? 'Against a pacer' : 'Against your ghost', body: [race.pacer ? 'There wasn’t enough of last week to race, so a pacer runs at your usual pace.' : `What you did over the same hours last week, at ${Math.round(difficultyOf(race.difficulty).hp * 100)}% of its speed.`, `${powerSays(race.power)} ${anyLifeRule(race.rules) ? 'A miss of your rules is a stumble back; a day with nothing missed, a boost.' : ''} Ends ${timeText(race.endsAt)}. A win pays ${raceReward(race, now).gold} gold.`] });
  }
  return {
    game: 'race',
    state: race.ended ? 'ended' : 'on',
    title: `${length.label} race`,
    subtitle: `Powered by ${powerName(race.power).toLowerCase()}`,
    bars: [],
    pills: [
      { text: `${d.gold} gold`, icon: 'coins', tone: 'gold' },
      ...(race.ended ? [] : [{ text: `${leftText(race.endsAt - now)} left`, icon: 'calendar-clock' }, { text: lead === 0 ? 'Level' : lead > 0 ? `${lead.toLocaleString()} ahead` : `${(-lead).toLocaleString()} behind`, tone: (lead >= 0 ? 'good' : 'hurt') as Tone }]),
      { text: powerName(race.power) },
      { text: levelLabel(race.difficulty) },
      ...effects.filter(([k]) => race.effects[k]).map(([, text]) => ({ text, tone: 'good' as const })),
    ],
    track: {
      length: race.track,
      lanes: [
        { id: 'you', name: me.name || 'You', avatar: me.avatar, person: me.id, pos: race.you, label: `${Math.round(race.you).toLocaleString()} / ${race.track.toLocaleString()}`, me: true, ghost: false },
        { id: 'ghost', name: ghost, avatar: '', person: '', pos: race.ghost, label: `${Math.round(race.ghost).toLocaleString()} / ${race.track.toLocaleString()}`, me: false, ghost: true },
      ],
      traps: [],
    },
    panels,
    log: lines(race.log),
    replay: race.feed.filter((e) => e.seq > race.seenSeq).slice(-REPLAY_SENT).map((e) => raceMoment(race, e)),
    actions: race.ended ? [] : [{ id: 'race-leave', label: 'Give up', style: 'ghost', icon: 'log-out', confirm: { title: 'Give up the race?', text: 'The race ends and pays nothing. You can start a new one at once.', yes: 'Give up' } }],
  };
}

// ---- Together -------------------------------------------------------------------------------------------------

function togetherScreen(kind: TogetherKind, d: GamesData, mine: Mine, room: Room, everyone: Everyone, me: string, now: number): Screen {
  const game = kind === 'raid' ? 'raid-together' : 'race-together';
  const name = (id: string) => (id === me ? 'You' : everyone[id]?.name || 'Someone');
  const avatar = (id: string) => everyone[id]?.avatar ?? '•';
  const view = viewOf(room, now);
  const players = togetherState().players[room.id] ?? [];
  const leaveAct: Act = { id: 'together-leave', value: kind, label: room.createdBy === me && view.state === 'lobby' ? 'Call it off' : 'Leave', style: 'ghost', icon: 'log-out', confirm: view.state === 'lobby' ? (room.createdBy === me ? { title: 'Call the game off?', text: 'Everyone in it and everyone invited loses it.', yes: 'Call it off' } : { title: 'Leave this game?', text: 'You can be invited again before it starts.', yes: 'Leave' }) : { title: kind === 'raid' ? 'Leave the raid?' : 'Leave the race?', text: 'What you did stays in it, and it pays you nothing.', yes: 'Leave' } };
  const base = { game, bars: [] as Bar[], log: [] as Screen['log'], replay: [] as Moment[] } as const;

  if (view.state === 'lobby') {
    const others = Object.keys(everyone).filter((id) => id !== me && !room.memberIds.includes(id) && !room.invitedIds.includes(id));
    const full = room.memberIds.length + room.invitedIds.length >= PLAYERS_MAX;
    return {
      ...base,
      state: 'lobby',
      title: kind === 'raid' ? `Raid on ${ENEMIES[room.data.boss ?? 'king-slime'].name}, together` : `${raceLengthOf(room.data.length ?? 'day').label} race, together`,
      subtitle: room.createdBy === me ? 'Start it when everyone’s in: it runs from then.' : `${name(room.createdBy)} starts it when everyone’s in.`,
      pills: [{ text: `${d.gold} gold`, icon: 'coins', tone: 'gold' }],
      panels: [
        {
          title: 'Who’s in',
          rows: [
            ...room.memberIds.map((id) => {
              const n = players.find((p) => p.id === id)?.numbers;
              return { title: name(id), icon: `person:${id}:${avatar(id)}`, detail: n ? `${n.power} · ${levelLabel(n.level)}${kind === 'raid' ? ` · ${n.share.toLocaleString()} of the boss${n.role ? ` · ${ROLES[n.role].name} (${ATTRIBUTES.find((a) => a.key === n.role)?.label})` : ''}` : ''}` : 'Joining…' };
            }),
            ...room.invitedIds.map((id) => ({ title: name(id), icon: `person:${id}:${avatar(id)}`, detail: 'Invited' })),
          ],
          notes: [
            `You play with your own Power (${powerName(mine.power).toLowerCase()}), rules and level (${levelLabel(mine.level)}), as they were when you joined.${kind === 'raid' && mine.gearOn ? ' Your traits and the gear you wear count, as in a raid alone.' : ''}`,
            kind === 'race' ? (room.data.open ? 'Raw XP over one track.' : 'Each of you at your own pace.') : 'For a week.',
          ],
          actions: [
            ...(room.createdBy === me ? [{ id: 'together-start', value: kind, label: 'Start it', style: 'primary' as const, icon: 'flag', enabled: room.memberIds.length >= 2, why: room.memberIds.length < 2 ? 'Someone has to join first' : undefined }] : []),
            leaveAct,
          ],
        },
        ...(kind === 'raid' ? [rolesPanel(room.memberIds.map((id) => players.find((p) => p.id === id)?.numbers.role).filter((r): r is GameAttr => Boolean(r)))] : []),
        ...(!full && others.length ? [{ title: 'Invite more', rows: others.map((id) => ({ title: everyone[id]?.name || 'Someone', icon: `person:${id}:${avatar(id)}`, act: { id: 'together-invite', value: `${room.id}/${id}`, label: 'Invite', style: 'secondary' as const, icon: 'user-plus' } })) }] : []),
      ],
      actions: [],
    };
  }

  const seen = new Set(mine.seenKeys);
  const moments = view.feed.filter((e) => !seen.has(e.key)).slice(-REPLAY_SENT);
  const logOf = view.feed.map((e) => {
    const w = wordsOf(e, mine, name, kind);
    const tone = e.kind === 'rally' || e.kind === 'stumble' || e.kind === 'treadmill' || e.kind === 'snared' || e.kind === 'escaped' ? 'hurt' : e.kind === 'won' || e.kind === 'finished' || e.kind === 'good' || e.kind === 'boost' ? 'good' : e.kind === 'hit' || e.kind === 'run' ? 'hit' : 'info';
    return { at: e.at, text: `${w.who} ${w.verb}${w.amount && w.amount !== 'blocked' ? ` ${w.amount}` : ''}${w.cause ? `: ${w.cause}` : ''}.`, tone };
  });
  const endsAt = room.data.endsAt ?? now;

  if (kind === 'raid') {
    const raid = view as PartyRaid;
    const boss = ENEMIES[raid.boss];
    const ended = raid.state === 'won' || raid.state === 'escaped';
    const pay = raidPay(raid, me, endsAt);
    const daysLeft = Math.max(1 / 24, (endsAt - now) / 86_400_000);
    return {
      ...base,
      state: ended || raid.state === 'counting' ? 'ended' : 'on',
      title: `${boss.name}, together`,
      subtitle: `${raid.players.length} of you · powered by ${powerName(mine.power).toLowerCase()}`,
      bars: [{ label: `${boss.name}’s health`, value: raid.hp, max: raid.maxHp, tone: 'enemy' }],
      pills: [{ text: `${d.gold} gold`, icon: 'coins', tone: 'gold' }, ...(!ended ? [{ text: raid.state === 'counting' ? 'Time’s up' : `${leftText(endsAt - now)} left`, icon: 'calendar-clock' }] : []), { text: `${raid.players.length} together`, icon: 'users' }, { text: powerName(mine.power) }, { text: levelLabel(mine.level) }],
      panels: [
        ended || raid.state === 'counting'
          ? {
              title: raid.state === 'counting' ? 'Time’s up: counting' : raid.state === 'won' ? `The party brought down ${boss.name}` : `${boss.name} got away`,
              picture: pic(boss.picture),
              beaten: raid.state === 'won',
              body: [
                raid.state === 'counting'
                  ? `Waiting for ${raid.waitingFor.map(name).join(' and ')} to open LiferOS: their numbers still count, until ${timeText(endsAt + 12 * 3_600_000)} at the latest.`
                  : mine.paid
                    ? raid.state === 'won'
                      ? `Score ${mine.paid.score.toLocaleString()}. You earned ${mine.paid.gold} gold.`
                      : `You wore it down ${Math.round((1 - raid.hp / Math.max(1, raid.maxHp)) * 100)}% together.${mine.paid.gold ? ` You keep ${mine.paid.gold} gold for it.` : ''}`
                    : `It pays you ${pay.gold} gold.`,
              ],
              // Each person's own drops, on their own LiferOS.
              ...(mine.found?.length
                ? {
                    rows: mine.found.map((f) => {
                      const p = allPieces(d.gear).find((x) => x.id === f.id);
                      return { title: f.name, detail: `${rarityWord(f)} · your drop`, ...(p ? { piece: tileOf(p) } : {}) };
                    }),
                    notes: ['Your drops are yours alone: each of you gets their own.'],
                  }
                : {}),
              actions: raid.state === 'counting' ? [] : [{ id: 'together-leave', value: 'raid', label: 'Back to the games', style: 'secondary' }],
            }
          : {
              kicker: 'A raid together',
              title: boss.name,
              picture: pic(boss.picture),
              bars: [{ label: 'Its health', value: raid.hp, max: raid.maxHp, tone: 'enemy' }],
              body: [`To bring it down by ${new Date(endsAt).toLocaleDateString(undefined, { weekday: 'long' })}: about ${Math.round(raid.hp / daysLeft).toLocaleString()} a day between you.`],
              notes: [
                ...(raid.weak && mine.gearOn ? [`${weaknessText(raid.weak)}${raid.weak2 ? `; the Seer found a second weak spot: ${ATTRIBUTES.find((a) => a.key === raid.weak2)?.label}` : ''}: those hits land harder.`] : []),
                `Each of you hits with your own Power; anyone’s miss makes it rally; a whole day with nothing missed is a bonus hit. A win pays you ${RAID_GOLD[mine.level]} gold.`,
              ],
            },
        {
          title: 'Everyone’s part',
          rows: raid.players.map((p) => ({
            title: name(p.id) + (p.role ? ` · ${ROLES[p.role].name}` : ''),
            icon: `person:${p.id}:${avatar(p.id)}`,
            detail: `−${p.damage.toLocaleString()}${p.healed ? ` · rallies +${p.healed.toLocaleString()}` : ''}${p.saved ? ` · held back ${p.saved.toLocaleString()}` : ''}`,
          })),
        },
        ...(raid.players.some((p) => p.role) ? [{ ...rolesPanel(raid.players.map((p) => p.role).filter((r): r is GameAttr => Boolean(r))), below: true }] : []),
      ],
      log: logOf.slice(-20),
      replay: moments.map((e) => {
        const w = wordsOf(e, mine, name, kind);
        return { mark: `key:${e.key}`, kind: e.kind, side: 'foe' as const, who: w.who, verb: w.verb, cause: w.cause, amount: w.amount, critical: false, shake: e.kind === 'rally' ? ('screen' as const) : e.kind === 'hit' || e.kind === 'good' ? ('foe' as const) : null, at: e.at, sound: togetherSound(e.kind), foe: { name: boss.name, picture: pic(boss.picture), pose: poseOf(raid.boss, e.kind), hp: [e.before, e.after] as [number, number], max: raid.maxHp } };
      }),
      actions: ended ? [] : [leaveAct],
    };
  }

  const race = view as PartyRace;
  const runner = race.runners.find((r) => r.id === me);
  const finished = race.state === 'finished';
  const pay = racePay(race, me, endsAt);
  const place = race.places.indexOf(me) + 1;
  const effects = runner ? [runner.effects.overdrive && 'Overdrive ready', runner.effects.shield && 'Shield up', runner.effects.lasso && `Lassoed to ${name(runner.effects.lasso)}`, runner.effects.snared && 'Snared', runner.effects.smoked && 'In smoke', runner.effects.treadmill && 'On a Treadmill'].filter((x): x is string => Boolean(x)) : [];
  return {
    ...base,
    state: finished || race.state === 'counting' ? 'ended' : 'on',
    title: `${raceLengthOf(race.length).label} race, together`,
    subtitle: finished
      ? `${race.places.map((id, i) => `${i + 1}. ${name(id)}`).join('  ')}. ${mine.paid ? (mine.paid.gold ? `You earned ${mine.paid.gold} gold.` : 'No gold this time.') : pay.gold ? `It pays you ${pay.gold} gold.` : ''}`
      : race.state === 'counting'
        ? `Time’s up. Waiting for ${race.waitingFor.map(name).join(' and ')} to open LiferOS: their moves still count.`
        : race.open
          ? 'Raw XP over one track, as long as your usual stretches together.'
          : 'Each of you on your own pace: the line is your usual stretch.',
    pills: [{ text: `${d.gold} gold`, icon: 'coins', tone: 'gold' }, ...(!finished ? [{ text: race.state === 'counting' ? 'Time’s up' : `${leftText(endsAt - now)} left`, icon: 'calendar-clock' }] : []), { text: `${race.runners.length} runners · ${race.open ? 'open' : 'fair'}`, icon: 'users' }, { text: powerName(mine.power) }, ...(place > 0 && !finished ? [{ text: place === 1 ? 'In the lead' : `In place ${place}`, tone: (place === 1 ? 'good' : 'info') as Tone }] : []), ...effects.map((text) => ({ text, tone: 'good' as const }))],
    track: {
      length: race.track,
      lanes: race.runners.map((r) => ({ id: r.id, name: name(r.id), avatar: avatar(r.id), person: r.id, pos: r.pos, label: r.finishedAt !== null ? `Place ${race.places.indexOf(r.id) + 1}` : `${Math.round((r.pos / race.track) * 100)}%`, me: r.id === me, ghost: false })),
      traps: race.traps.map((t) => t.pos),
    },
    panels: finished
      ? [{ title: 'The race is over', body: [race.places.map((id, i) => `${i + 1}. ${name(id)}`).join('  ')], actions: [{ id: 'together-leave', value: 'race', label: 'Back to the games', style: 'secondary' }] }]
      : race.state === 'counting'
        ? []
        : [
            runner?.item
              ? { kicker: 'In your hand', title: PARTY_ITEMS[runner.item].name, body: [PARTY_ITEMS[runner.item].says], actions: [{ id: 'together-item', label: 'Use it', style: 'primary' }] }
              : { title: 'No item in hand', body: ['An item comes each time you run a fifth of the track, by your place: the leader gets defending ones, the last catching-up ones, the middle the tricks.'] },
            { title: 'The prize', body: [`Ends ${timeText(endsAt)}. First across the line wins ${raceGold(mine.level, race.length)} gold${race.runners.length >= 3 ? '; second, half of it' : ''}.`] },
          ],
    log: logOf.slice(-20),
    replay: moments.map((e) => {
      const w = wordsOf(e, mine, name, kind);
      return { mark: `key:${e.key}`, kind: e.kind, side: e.who === me ? ('you' as const) : ('foe' as const), who: w.who, verb: w.verb, cause: w.cause, amount: w.amount, critical: false, shake: e.kind === 'stumble' || e.kind === 'treadmill' || e.kind === 'snared' ? ('screen' as const) : null, at: e.at, sound: togetherSound(e.kind), lane: { id: e.who, before: e.before, after: e.after, length: race.track } };
    }),
    actions: finished ? [] : [leaveAct],
  };
}

function togetherPart(kind: TogetherKind, d: GamesData, everyone: Everyone, me: string, now: number) {
  const store = togetherState();
  const mine = d.together[kind];
  const room = mine ? roomById(mine.roomId) : null;
  const screen = mine && room ? togetherScreen(kind, d, mine, room, everyone, me, now) : null;
  const inOne = Boolean(mine && !mine.paid);
  const invitations = store.rooms
    .filter((r) => r.kind === kind && r.invitedIds.includes(me) && r.data.startedAt === undefined)
    .map((r) => ({
      room: r.id,
      from: everyone[r.createdBy]?.name || 'Someone',
      fromId: r.createdBy,
      avatar: everyone[r.createdBy]?.avatar ?? '•',
      title: `${everyone[r.createdBy]?.name || 'Someone'} invites you to ${kind === 'raid' ? `a raid on ${ENEMIES[r.data.boss ?? bossOfWeek(now)].name}` : `a ${raceLengthOf(r.data.length ?? 'day').label.toLowerCase()} race`}`,
      detail: `With ${r.memberIds.map((id) => everyone[id]?.name || 'someone').join(', ')}${kind === 'race' ? (r.data.open ? '; raw XP over one track' : '; each at their own pace') : ''}. You play with your own Power (${powerName(d.setup.power).toLowerCase()}), rules and level (${levelLabel(d.setup.difficulty)}).`,
      canJoin: !inOne,
      why: inOne ? `You’re already in a ${kind} together` : undefined,
    }));
  const available = store.status === 'ready';
  const form = mine
    ? null
    : {
        kind,
        available,
        problem: available ? null : store.status === 'off' ? 'Games together need LiferOS online: sign in with the online account, and you can play with the people in it.' : store.problem ?? 'Opening your games together…',
        people: Object.entries(everyone)
          .filter(([id]) => id !== me)
          .map(([id, p]) => ({ id, name: p.name || 'Someone', avatar: p.avatar ?? '•' })),
        says:
          kind === 'raid'
            ? `Two to four of you against ${ENEMIES[bossOfWeek(now)].name}, for a week. Each of you fights with your own Power; the boss is everyone’s week added up, and anyone’s miss makes it rally.`
            : 'Two to four of you on one track. A fair race sizes each of you to your own pace; an open race counts raw XP. Items come by place.',
        pays: `${togetherLevelWords(kind, d.setup.difficulty)} A win at ${levelLabel(d.setup.difficulty)} pays you ${kind === 'raid' ? RAID_GOLD[d.setup.difficulty] : raceGold(d.setup.difficulty, 'day')} gold${kind === 'race' ? ' for a day race' : ''}. The others see your numbers, never what earned them.`,
        lengths: kind === 'race' ? RACE_LENGTHS.map((l) => ({ id: l.id, label: l.label })) : [],
      };
  return { screen, invitations, form };
}

// ---- The setup ------------------------------------------------------------------------------------------------

function rulesSummary(rules: StrikeRules): string {
  const preset = presetOf(rules);
  if (preset) return PRESETS.find((p) => p.id === preset)!.says;
  const on = LIFE_RULES.filter((r) => rules.life[r.id].on).map((r) => {
    const rule = rules.life[r.id];
    const label = r.label.toLowerCase();
    if (r.id === 'morning' || r.id === 'evening') return `${label} (by ${rule.by})`;
    if (r.id === 'steps') return `${label} (under ${(rule.least ?? 0).toLocaleString()})`;
    if (r.id === 'sleep') return `${label} (under ${rule.hours} h)`;
    if (r.id === 'calories') return `${label} (over ${rule.over}%)`;
    return label;
  });
  return `Counts: ${on.join(', ')}.`;
}

function openGameNames(d: GamesData): string {
  const names = [d.raid && !d.raid.ended && 'your raid', d.race && !d.race.ended && 'your race'].filter(Boolean) as string[];
  return names.join(' and ');
}

function setupOf(d: GamesData, personId: string) {
  return {
    power: { name: powerName(d.setup.power), says: powerSays(d.setup.power), raw: d.setup.power },
    rules: { summary: anyLifeRule(d.setup.rules) ? rulesSummary(d.setup.rules) : 'Calm: nothing you miss costs you.', raw: d.setup.rules },
    level: d.setup.difficulty,
    levels: DIFFICULTIES.map((l) => ({ id: l.id, label: l.label, says: l.says, raid: raidWords(l.id), race: raceWords(l.id) })),
    openGames: openGameNames(d),
    choices: {
      kinds: [
        { kind: 'everything', label: 'Everything' },
        { kind: 'attribute', label: 'An attribute' },
        { kind: 'board', label: 'A board' },
        { kind: 'habits', label: 'Habits' },
        { kind: 'focus', label: 'Focus' },
        { kind: 'body', label: 'Body' },
        { kind: 'mix', label: 'Your own mix' },
      ],
      attributes: ATTRIBUTES.map((a) => ({ key: a.key, label: a.label, subs: a.subs.map((s) => ({ key: s.key, label: s.label })) })),
      boards: personBoards(personId).map((b) => ({ id: b.id, name: b.title })),
      mix: MIX_KINDS,
    },
    lifeRules: LIFE_RULES.map((r) => ({ id: r.id, label: r.label, group: r.group, needs: r.id === 'morning' || r.id === 'evening' ? 'by' : r.id === 'steps' ? 'least' : r.id === 'calories' ? 'over' : r.id === 'sleep' ? 'hours' : null })),
    presets: PRESETS.map((p) => ({ id: p.id, label: p.label, says: p.says, rules: p.rules })),
    sizes: SIZES.map((s) => ({ value: s.value, label: s.label })),
    preset: presetOf(d.setup.rules),
  };
}

// ---- The answer --------------------------------------------------------------------------------------------------

function bestRows(d: GamesData) {
  return d.best.map((b) => ({
    game: `${b.game === 'raid' ? `${b.name} raid` : b.name}${b.party ? ` · ${b.party} together` : ''}`,
    how: `${b.outcome === 'won' ? `won in ${b.hours < 48 ? `${b.hours} h` : `${Math.round(b.hours / 24)} days`}` : b.outcome === 'escaped' ? 'got away' : 'lost'} · ${b.mix ?? levelLabel(b.difficulty)} · ${b.power}`,
    score: b.outcome === 'won' ? b.score.toLocaleString() : '—',
    won: b.outcome === 'won',
  }));
}

function home(personId: PersonId, everyone: Everyone) {
  const now = Date.now();
  lookAtEverything(now);
  const d = gamesData();
  const meP = { id: personId, name: everyone[personId]?.name ?? '', avatar: everyone[personId]?.avatar ?? '' };
  const raidT = togetherPart('raid', d, everyone, personId, now);
  const raceT = togetherPart('race', d, everyone, personId, now);
  const raid = d.raid ? raidScreen(d, d.raid, now) : null;
  const race = d.race ? raceScreen(d, d.race, meP, now) : null;
  const news = (s: Screen | null) => Boolean(s && s.replay.length);
  return withSounds({
    gold: d.gold,
    music: 'The music plays on the computer and the website.',
    suggestion: d.suggestion ? { by: d.suggestion.by, why: d.suggestion.why, summary: rulesSummary(d.suggestion.rules), forOpen: Boolean(openGameNames(d)) } : null,
    setup: setupOf(d, personId),
    best: bestRows(d),
    raid: { together: raidT.screen, alone: raid, lobby: raid ? null : raidLobby(d, now), invitations: raidT.invitations, form: raidT.form },
    race: { together: raceT.screen, alone: race, lobby: race ? null : raceLobby(d), invitations: raceT.invitations, form: raceT.form },
    gear: gearPart(d, personId, everyone[personId]?.picture),
    tabs: {
      raid: { on: Boolean((d.raid && !d.raid.ended) || d.together.raid), news: news(raid) || news(raidT.screen) || raidT.invitations.length > 0 },
      race: { on: Boolean((d.race && !d.race.ended) || d.together.race), news: news(race) || news(raceT.screen) || raceT.invitations.length > 0 },
    },
  });
}

/** Every button's sound, wherever it is in the answer (a button is anything with an id, a label and a style). */
function withSounds<T>(x: T): T {
  if (Array.isArray(x)) return x.map(withSounds) as T;
  if (!x || typeof x !== 'object') return x;
  const o = Object.fromEntries(Object.entries(x).map(([k, v]) => [k, withSounds(v)])) as Record<string, unknown>;
  if (typeof o.id === 'string' && typeof o.label === 'string' && typeof o.style === 'string') {
    const sound = actionSound(o.id);
    if (sound) o.sound = sound;
  }
  return o as T;
}

/** What Today shows of the games: one line a game that's on (and invitations). */
export function gamesGlance(personId: PersonId): { lines: { tab: string; title: string; text: string; tone: string }[] } | null {
  if (templeState().personId !== personId || templeState().status !== 'ready') return null;
  const now = Date.now();
  lookAtEverything(now);
  const d = gamesData();
  const out: { tab: string; title: string; text: string; tone: string }[] = [];
  if (d.raid && !d.raid.ended) out.push({ tab: 'raid', title: `Boss Raid: ${ENEMIES[d.raid.boss].name}`, text: `${d.raid.hp.toLocaleString()}/${d.raid.maxHp.toLocaleString()} · ${leftText(d.raid.endsAt - now)} left`, tone: 'info' });
  if (d.race && !d.race.ended) out.push({ tab: 'race', title: `${raceLengthOf(d.race.length).label} race`, text: `${Math.round((d.race.you / d.race.track) * 100)}% against ${Math.round((d.race.ghost / d.race.track) * 100)}% · ${leftText(d.race.endsAt - now)} left${d.race.item ? ` · ${RACE_ITEMS[d.race.item].name} in hand` : ''}`, tone: d.race.you >= d.race.ghost ? 'good' : 'hurt' });
  for (const kind of ['raid', 'race'] as const) {
    const mine = d.together[kind];
    const room = mine ? roomById(mine.roomId) : null;
    if (mine && room && !mine.paid) {
      const view = viewOf(room, now);
      if (kind === 'raid') {
        const v = view as PartyRaid;
        out.push({ tab: 'raid', title: `${ENEMIES[v.boss].name}, together`, text: v.state === 'lobby' ? 'In the lobby' : `${v.hp.toLocaleString()}/${v.maxHp.toLocaleString()} · ${v.players.length} of you`, tone: 'info' });
      } else {
        const v = view as PartyRace;
        const place = v.places.indexOf(personId) + 1;
        out.push({ tab: 'race', title: `${raceLengthOf(v.length).label} race, together`, text: v.state === 'lobby' ? 'In the lobby' : `${place === 1 ? 'In the lead' : `Place ${place} of ${v.runners.length}`}`, tone: place === 1 ? 'good' : 'info' });
      }
    }
  }
  const store = togetherState();
  const invites = store.rooms.filter((r) => r.invitedIds.includes(personId) && r.data.startedAt === undefined);
  if (invites.length) out.push({ tab: invites[0].kind, title: invites.length === 1 ? 'An invitation to play together' : `${invites.length} invitations to play together`, text: 'Join or say no thanks', tone: 'good' });
  return out.length ? { lines: out.slice(0, 5) } : null;
}

// ---- What a button does ------------------------------------------------------------------------------------------

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

async function doAct(id: string, value: string, personId: string): Promise<string | null> {
  const now = Date.now();
  const d = gamesData();
  if (doGearAct(id, value)) return null;
  switch (id) {
    case 'raid-start':
      startTheRaid(now);
      return null;
    case 'raid-leave':
      leaveRaid();
      return null;
    case 'race-start':
      if (!RACE_LENGTHS.some((l) => l.id === value)) throw new Error('That race isn’t one of the three.');
      startTheRace(value as RaceLength, now);
      return null;
    case 'race-item':
      useItemInRace(now);
      return null;
    case 'race-leave':
      leaveRace();
      return null;
    case 'suggestion-accept':
      acceptSuggestion(value === 'open');
      return null;
    case 'suggestion-dismiss':
      dismissSuggestion();
      return null;
    case 'level': {
      const [game, level] = value.split('/');
      if (!DIFFICULTIES.some((l) => l.id === level)) throw new Error('That isn’t one of the five levels.');
      const open = game === 'raid' ? d.raid && !d.raid.ended : game === 'race' ? d.race && !d.race.ended : false;
      chooseDifficulty(level as Difficulty, open ? (game as 'raid' | 'race') : null);
      return null;
    }
    case 'together-join':
      await joinTogether(value);
      return null;
    case 'together-decline':
      await declineTogether(value);
      return null;
    case 'together-leave':
      if (value !== 'raid' && value !== 'race') throw new Error('Which game?');
      await leaveTogether(value);
      return null;
    case 'together-start':
      if (value !== 'raid' && value !== 'race') throw new Error('Which game?');
      await startTogether(value);
      return null;
    case 'together-invite': {
      const [room, person] = value.split('/');
      await inviteMore(room, [person]);
      return null;
    }
    case 'together-item':
      useTogetherItem(now);
      return null;
  }
  void personId;
  throw new Error('LiferOS doesn’t know that button. Update LiferCompanion or LiferOS.');
}

function markSeen(game: string, marks: string[]) {
  const seqs = marks.filter((m) => m.startsWith('seq:')).map((m) => Number(m.slice(4))).filter(Number.isFinite);
  const keys = marks.filter((m) => m.startsWith('key:')).map((m) => m.slice(4));
  const top = seqs.length ? Math.max(...seqs) : 0;
  if (game === 'raid' && top) markRaidReplaySeen(top);
  if (game === 'race' && top) markRaceReplaySeen(top);
  if (game === 'raid-together' && keys.length) markTogetherSeen('raid', keys);
  if (game === 'race-together' && keys.length) markTogetherSeen('race', keys);
}

/** Answers the phone's Games tab (area `games`). */
export async function answerGames(job: CompanionJob, personId: PersonId, everyone: Everyone): Promise<unknown> {
  const args = job.args ?? {};
  switch (job.op) {
    case 'home':
      return home(personId, everyone);
    case 'act': {
      const id = text(args.action, 40);
      const value = text(args.value, 200);
      let said: string | null = null;
      if (firstTime(personId, args.opId ? `games:${text(args.opId, 60)}` : '')) said = await doAct(id, value, personId);
      return { ...home(personId, everyone), ...(said ? { said } : {}) };
    }
    case 'seen':
      markSeen(text(args.game, 20), Array.isArray(args.marks) ? args.marks.filter((m): m is string => typeof m === 'string').slice(0, 60) : []);
      return { ok: true };
    case 'setup': {
      const forOpen = args.forOpen === true;
      if (args.power !== undefined) changeGames((g) => ({ ...g, setup: { ...g.setup, power: cleanPower(args.power) } }));
      if (args.rules !== undefined) {
        const rules = cleanRules(args.rules);
        saveSetup({ ...gamesData().setup, rules }, forOpen);
        const s = gamesData().suggestion;
        if (s && JSON.stringify(s.rules) === JSON.stringify(rules)) dismissSuggestion();
      }
      return home(personId, everyone);
    }
    case 'together-setup': {
      const kind = args.kind === 'race' ? 'race' : 'raid';
      const invited = Array.isArray(args.invited) ? args.invited.filter((x): x is string => typeof x === 'string' && x in everyone && x !== personId).slice(0, PLAYERS_MAX - 1) : [];
      if (!invited.length) throw new Error('Pick someone to play with.');
      const length = RACE_LENGTHS.some((l) => l.id === args.length) ? (args.length as RaceLength) : 'day';
      if (firstTime(personId, args.opId ? `games:${text(args.opId, 60)}` : '')) await setUpTogether(kind, invited, kind === 'race' ? { length, open: args.open === true } : undefined);
      return home(personId, everyone);
    }
  }
  throw new Error('LiferOS doesn’t know that request.');
}

// ---- Telling the phone ------------------------------------------------------------------------------------------

interface GameNote {
  key: string;
  kind: 'game';
  id: string;
  title: string;
  text: string;
  at: string;
}

/** What ended, by game: a raid, a race, or a game together that has paid. */
function endings(d: GamesData): Map<string, GameNote> {
  const out = new Map<string, GameNote>();
  const at = new Date().toISOString();
  if (d.raid?.ended) out.set(`end:${d.raid.id}`, { key: `game:end:${d.raid.id}`, kind: 'game', id: 'raid', title: d.raid.ended.outcome === 'won' ? `You brought down ${ENEMIES[d.raid.boss].name}` : `${ENEMIES[d.raid.boss].name} got away`, text: d.raid.ended.gold ? `${d.raid.ended.gold} gold.` : 'No gold this time.', at });
  if (d.race?.ended) out.set(`end:${d.race.id}`, { key: `game:end:${d.race.id}`, kind: 'game', id: 'race', title: d.race.ended.outcome === 'won' ? 'You won the race' : 'You lost the race', text: d.race.ended.gold ? `${d.race.ended.gold} gold.` : 'No gold this time.', at });
  for (const kind of ['raid', 'race'] as const) {
    const mine = d.together[kind];
    if (mine?.paid) out.set(`end:${mine.roomId}`, { key: `game:end:${mine.roomId}`, kind: 'game', id: kind, title: kind === 'raid' ? 'Your raid together is over' : 'Your race together is over', text: mine.paid.gold ? `You earned ${mine.paid.gold} gold.` : 'No gold this time.', at });
  }
  return out;
}

function invitations(personId: string, everyone: Everyone): Map<string, GameNote> {
  const out = new Map<string, GameNote>();
  for (const r of togetherState().rooms) {
    if (!r.invitedIds.includes(personId) || r.data.startedAt !== undefined) continue;
    out.set(`invite:${r.id}`, {
      key: `game:invite:${r.id}`,
      kind: 'game',
      id: r.kind,
      title: `${everyone[r.createdBy]?.name || 'Someone'} invites you to ${r.kind === 'raid' ? 'a Boss Raid' : 'a Foot Race'} together`,
      text: r.kind === 'raid' ? `${ENEMIES[r.data.boss ?? bossOfWeek(Date.now())].name}, for a week.` : `${raceLengthOf(r.data.length ?? 'day').label}, ${r.data.open ? 'in raw XP' : 'each at their own pace'}.`,
      at: new Date().toISOString(),
    });
  }
  return out;
}

/**
 * The phone hears of an invitation to play together and of a game that ended (not of strikes or
 * rallies). What was there when this window started isn't announced again. One window per person does it (the
 * companion's leader), as chat and approvals do.
 */
export function useGameNotices(personId: PersonId, everyone: Everyone, on: boolean): void {
  useEffect(() => {
    if (!on) return;
    let known: Set<string> | null = null;
    const check = () => {
      if (templeState().personId !== personId) return;
      const invited = invitations(personId, everyone);
      const now = new Map([...endings(gamesData()), ...invited]);
      if (!known) {
        known = new Set(now.keys());
        // LiferCompanion's own LiferOS opens now and then to tell what came while nothing was open (NewsJob.kt):
        // an invitation still waiting is news there (the phone shows each once); an ending only as it happens.
        const waiting = isCompanionHost() ? [...invited.values()] : [];
        if (waiting.length) tellPhoneHere(waiting);
        return;
      }
      const notes = [...now].filter(([k]) => !known!.has(k)).map(([, n]) => n);
      known = new Set(now.keys());
      if (notes.length && !tellPhoneHere(notes)) void fetch('/api/liferos/relay/companion-notify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ person: personId, notes }) }).catch(() => undefined);
    };
    check();
    const offs = [onGamesChange(check), onTogetherChange(check)];
    return () => offs.forEach((off) => off());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [personId, on]);
}

