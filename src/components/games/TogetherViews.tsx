import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Anchor, CalendarClock, Check, Cloud, Coins, Crown, Flag, Link2, LogOut, Shield, Sparkles, Swords, Timer, UserPlus, Users, Zap, type LucideIcon } from 'lucide-react';
import { confirmAction } from '../../lib/confirm';
import { gsap, prefersReducedMotion } from '../../lib/motion';
import { usePeople, type Person } from '../../lib/people';
import { dateLocale } from '../../lib/region';
import { ENEMIES, difficultyOf, poseForMoment } from '../../lib/games/enemies';
import { EnemyArt } from './EnemyArt';
import { leftText } from '../../lib/games/common';
import type { GamesData } from '../../lib/games/data';
import { powerName } from '../../lib/games/powers';
import { RACE_LENGTHS, raceGold, raceLengthOf, type RaceLength } from '../../lib/games/race';
import { RAID_GOLD, bossOfWeek } from '../../lib/games/raid';
import { hashText } from '../../lib/games/rng';
import { PARTY_ITEMS, PLAYERS_MAX, ROLES, raidPay, racePay, type Mine, type PartyItem, type PartyRace, type PartyRaid, type Room, type TogetherEvent, type TogetherKind } from '../../lib/games/together';
import { declineTogether, inviteMore, joinTogether, leaveTogether, markTogetherSeen, setUpTogether, startTogether, togetherLevelWords, togetherProblem, useTogetherItem, viewOf } from '../../lib/games/togetherPlay';
import { useTogether } from '../../lib/games/togetherStore';
import { wordsOf } from '../../lib/games/togetherWords';
import { Bubble, ReplayHead, StageBar, useReplayQueue } from './Replay';
import { AttrChip, WeaknessLine } from './Traits';
import { PieceTile } from './GearDialog';
import { GAME_ATTRS, type GameAttr } from '../../lib/games/attrs';
import { allPieces } from '../../lib/games/gear/stash';
import { togetherSound } from '../../lib/games/sounds';

/**
 * The Boss Raid and the Foot Race together: invitations, setting a game up with
 * people in this LiferOS, its lobby, and the game itself, worked out from everyone's numbers (lib/games/together.ts).
 * Others see numbers only: what someone did shows as their name and how much, and only the person's own moves say
 * what earned them.
 */

const MINUTE = 60_000;
const ITEM_ICON: Record<PartyItem, LucideIcon> = { overdrive: Zap, portal: Sparkles, emp: Zap, lasso: Link2, snare: Anchor, smokescreen: Cloud, treadmill: Timer, shield: Shield, gold: Coins };

/** Re-draws once a minute while a game is on screen, never otherwise. */
function useMinute(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const t = window.setInterval(() => document.visibilityState === 'visible' && setNow(Date.now()), MINUTE);
    return () => window.clearInterval(t);
  }, [on]);
  return now;
}

const timeText = (ms: number) => {
  const d = new Date(ms);
  return new Date().toDateString() === d.toDateString() ? d.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' }) : d.toLocaleString(dateLocale(), { weekday: 'short', hour: '2-digit', minute: '2-digit' });
};

export function usePersonOf() {
  const { people, me } = usePeople();
  return useMemo(() => {
    const byId = new Map(people.map((p) => [p.id, p]));
    return (id: string): { id: string; name: string; avatar: string; me: boolean } => {
      const p = byId.get(id);
      return { id, name: id === me.id ? 'You' : p?.name || 'Someone', avatar: p?.avatar ?? '•', me: id === me.id };
    };
  }, [people, me.id]);
}

export const Avatar: React.FC<{ id: string; avatar: string; size?: 'small' }> = ({ id, avatar, size }) => (
  <span className={`person-avatar games-party__avatar${size ? ' is-small' : ''}`} data-person={id} aria-hidden="true">
    {avatar}
  </span>
);

/** Why there's nothing to show: games together need the online account, and its setup. */
export const TogetherUnavailable: React.FC = () => {
  const store = useTogether();
  if (store.status === 'off') return <p className="t-footnote games-together__note">Games together need LiferOS online: sign in with the online account, and you can play with the people in it.</p>;
  if (store.status === 'missing' || store.status === 'error') return <p className="t-footnote games-together__note" role="status">{store.problem}</p>;
  return null;
};

/** Invitations to a game of this kind, with Join and No thanks. */
export const Invitations: React.FC<{ kind: TogetherKind; data: GamesData }> = ({ kind, data }) => {
  const store = useTogether();
  const personOf = usePersonOf();
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const rooms = store.rooms.filter((r) => r.kind === kind && store.me && r.invitedIds.includes(store.me) && r.data.startedAt === undefined);
  if (!rooms.length) return null;
  const inOne = Boolean(data.together[kind] && !data.together[kind]!.paid);
  const act = async (id: string, fn: () => Promise<void>) => {
    setBusy(id);
    setProblem(null);
    try {
      await fn();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="games-invites">
      {rooms.map((room) => {
        const from = personOf(room.createdBy);
        return (
          <article key={room.id} className="surface-card games-invite" data-room={room.id}>
            <Avatar id={from.id} avatar={from.avatar} />
            <div className="games-invite__body">
              <span className="t-headline">
                {from.name} invites you to {kind === 'raid' ? `a raid on ${ENEMIES[room.data.boss ?? bossOfWeek(Date.now())].name}` : `a ${raceLengthOf(room.data.length ?? 'day').label.toLowerCase()} race`}
              </span>
              <span className="t-footnote">
                With {room.memberIds.map((id) => personOf(id).name).join(', ')}
                {kind === 'race' ? (room.data.open ? '; raw XP over one track' : '; each at their own pace') : ''}. You play with your own Power ({powerName(data.setup.power).toLowerCase()}), rules and level ({difficultyOf(data.setup.difficulty).label}).
              </span>
              {problem && busy === null && <span className="t-footnote games-together__problem">{problem}</span>}
            </div>
            <div className="games-row">
              <button type="button" className="btn-modern-primary" disabled={busy !== null || inOne} title={inOne ? `You’re already in a ${kind} together` : undefined} onClick={() => void act(room.id, () => joinTogether(room.id))}>
                <Check size={15} /> Join
              </button>
              <button type="button" className="btn-modern-ghost" disabled={busy !== null} onClick={() => void act(room.id, () => declineTogether(room.id))}>
                No thanks
              </button>
            </div>
          </article>
        );
      })}
    </div>
  );
};

/** Choosing people in this LiferOS to play with (up to three others, or `max`). */
export const PeoplePicker: React.FC<{ chosen: string[]; onChange: (ids: string[]) => void; leave?: string[]; max?: number }> = ({ chosen, onChange, leave = [], max }) => {
  const { people, me } = usePeople();
  const others = people.filter((p: Person) => p.id !== me.id && !leave.includes(p.id));
  if (!others.length) return <p className="t-footnote">Nobody else is in this LiferOS yet. The owner invites people in Settings → People.</p>;
  const room = max ?? PLAYERS_MAX - 1 - leave.length;
  return (
    <div className="games-people" role="group" aria-label="Who to play with">
      {others.map((p) => {
        const on = chosen.includes(p.id);
        return (
          <button
            key={p.id}
            type="button"
            className="games-people__chip"
            aria-pressed={on}
            disabled={!on && chosen.length >= room}
            onClick={() => onChange(on ? chosen.filter((x) => x !== p.id) : [...chosen, p.id])}
          >
            <Avatar id={p.id} avatar={p.avatar} size="small" />
            {p.name || 'Someone'}
          </button>
        );
      })}
    </div>
  );
};

/** Setting a game up with people: who, and for a race how long and how it's counted. */
export const TogetherCard: React.FC<{ kind: TogetherKind; data: GamesData }> = ({ kind, data }) => {
  const store = useTogether();
  const [chosen, setChosen] = useState<string[]>([]);
  const [length, setLength] = useState<RaceLength>('day');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (store.status === 'off' || store.status === 'missing') return <TogetherUnavailable />;
  const boss = ENEMIES[bossOfWeek(Date.now())];
  const go = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await setUpTogether(kind, chosen, kind === 'race' ? { length, open } : undefined);
      setChosen([]);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <article className="surface-card games-together" data-mode={`${kind}-together`}>
      <div className="games-mode__icon" aria-hidden="true">
        <Users size={22} />
      </div>
      <div className="games-quest__body">
        <h2 className="t-title2">{kind === 'raid' ? 'Raid together' : 'Race together'}</h2>
        <p className="t-subheadline">
          {kind === 'raid'
            ? `Two to four of you against ${boss.name}, for a week. Each of you fights with your own Power; the boss is everyone’s week added up, and anyone’s miss makes it rally.`
            : 'Two to four of you on one track. A fair race sizes each of you to your own pace; an open race counts raw XP. Items come by place.'}
        </p>
        <PeoplePicker chosen={chosen} onChange={setChosen} />
        {kind === 'race' && (
          <div className="games-together__options">
            <div className="games-row" role="radiogroup" aria-label="How long">
              {RACE_LENGTHS.map((l) => (
                <button key={l.id} type="button" role="radio" aria-checked={length === l.id} className="games-people__chip" onClick={() => setLength(l.id)}>
                  {l.label}
                </button>
              ))}
            </div>
            <div className="games-row" role="radiogroup" aria-label="How it’s counted">
              <button type="button" role="radio" aria-checked={!open} className="games-people__chip" onClick={() => setOpen(false)}>
                Fair: each at their own pace
              </button>
              <button type="button" role="radio" aria-checked={open} className="games-people__chip" onClick={() => setOpen(true)}>
                Open: raw XP
              </button>
            </div>
          </div>
        )}
        <p className="t-footnote">
          {togetherLevelWords(kind, data.setup.difficulty)} A win at {difficultyOf(data.setup.difficulty).label} pays you {kind === 'raid' ? RAID_GOLD[data.setup.difficulty] : raceGold(data.setup.difficulty, length)} gold. The others see your numbers, never what earned them.
        </p>
        {problem && <p className="t-footnote games-together__problem">{problem}</p>}
        <button type="button" className="btn-modern-primary" disabled={busy || !chosen.length} onClick={() => void go()}>
          <UserPlus size={15} /> Invite and set it up
        </button>
      </div>
    </article>
  );
};

// ---- A game together ------------------------------------------------------------------------------------------

/** The moments the person hasn't seen yet, played one at a time (each keyed by who, when and what). */
function useTogetherReplay(kind: TogetherKind, room: Room, feed: TogetherEvent[], mine: Mine) {
  const seen = useMemo(() => new Set(mine.seenKeys), [mine.seenKeys]);
  const moments = useMemo(() => feed.filter((e) => !seen.has(e.key)).map((e) => ({ ...e, seq: hashText(e.key) || 1 })), [feed, seen]);
  const source = { id: room.id, seq: moments.length ? hashText(moments.map((m) => m.key).join('|')) : 0, seenSeq: 0, feed: moments };
  const latest = useRef(moments);
  latest.current = moments;
  return useReplayQueue(
    source,
    (seq) => {
      const list = latest.current;
      const i = list.findIndex((m) => m.seq === seq);
      markTogetherSeen(kind, (i >= 0 ? list.slice(0, i + 1) : list).map((m) => m.key));
    },
    kind === 'raid' ? { hits: ['hit', 'good'], strikes: ['rally'] } : { hits: ['run', 'boost', 'lassoed'], strikes: ['stumble', 'treadmill', 'snared'] },
    (e) => togetherSound(e.kind),
  );
}

function useTogetherGame(kind: TogetherKind, data: GamesData) {
  const store = useTogether();
  const mine = data.together[kind];
  const room = mine ? store.rooms.find((r) => r.id === mine.roomId) ?? null : null;
  const live = Boolean(room && !room.data.ended);
  // Redrawn each minute while it's on, and whenever the room changes: either way, as of this moment.
  useMinute(live);
  const now = Date.now();
  const view = room ? viewOf(room, now) : null;
  return { store, mine, room, view, now };
}

/** The lobby: who's in, who's invited, more to invite, and Start (for who set it up). */
const Lobby: React.FC<{ kind: TogetherKind; room: Room; mine: Mine }> = ({ kind, room, mine }) => {
  const store = useTogether();
  const personOf = usePersonOf();
  const players = store.players[room.id] ?? [];
  const [more, setMore] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const mineMade = room.createdBy === store.me;
  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    try {
      await fn();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const leave = async () => {
    const ok = await confirmAction(
      mineMade
        ? { title: 'Call the game off?', description: 'Everyone in it and everyone invited loses it.', confirmLabel: 'Call it off' }
        : { title: 'Leave this game?', description: 'You can be invited again before it starts.', confirmLabel: 'Leave' },
    );
    if (ok) await act(() => leaveTogether(kind));
  };
  const full = room.memberIds.length + room.invitedIds.length >= PLAYERS_MAX;
  return (
    <section className="surface-card games-together-lobby" data-room={room.id}>
      <header className="games-race__head">
        <div>
          <h2 className="t-title2">{kind === 'raid' ? `Raid on ${ENEMIES[room.data.boss ?? 'king-slime'].name}, together` : `${raceLengthOf(room.data.length ?? 'day').label} race, together`}</h2>
          <p className="t-subheadline">
            {mineMade ? 'Start it when everyone’s in: it runs from then.' : `${personOf(room.createdBy).name} starts it when everyone’s in.`}{' '}
            {kind === 'race' ? (room.data.open ? 'Raw XP over one track.' : 'Each of you at your own pace.') : 'For a week.'}
          </p>
        </div>
      </header>
      <ul className="games-party">
        {room.memberIds.map((id) => {
          const p = personOf(id);
          const n = players.find((x) => x.id === id)?.numbers;
          return (
            <li key={id} className="games-party__row" data-person-row={id}>
              <Avatar id={id} avatar={p.avatar} />
              <span className="t-headline">{p.name}</span>
              <span className="t-footnote">{n ? `${n.power} · ${difficultyOf(n.level).label}${kind === 'raid' ? ` · ${n.share.toLocaleString()} of the boss` : ''}` : 'Joining…'}</span>
              {kind === 'raid' && n?.role && <RoleChip role={n.role} />}
            </li>
          );
        })}
        {room.invitedIds.map((id) => {
          const p = personOf(id);
          return (
            <li key={id} className="games-party__row" data-invited="">
              <Avatar id={id} avatar={p.avatar} />
              <span className="t-headline">{p.name}</span>
              <span className="t-footnote">Invited</span>
            </li>
          );
        })}
      </ul>
      {!full && (
        <div className="games-together__more">
          <span className="t-footnote">Invite more</span>
          <PeoplePicker chosen={more} onChange={setMore} leave={[...room.memberIds, ...room.invitedIds]} />
          {more.length > 0 && (
            <button type="button" className="btn-modern-secondary" disabled={busy} onClick={() => void act(async () => (await inviteMore(room.id, more), setMore([])))}>
              <UserPlus size={14} /> Invite
            </button>
          )}
        </div>
      )}
      {problem && <p className="t-footnote games-together__problem">{problem}</p>}
      <div className="games-row">
        {mineMade && (
          <button type="button" className="btn-modern-primary" disabled={busy || room.memberIds.length < 2} title={room.memberIds.length < 2 ? 'Someone has to join first' : undefined} onClick={() => void act(() => startTogether(kind))}>
            <Flag size={15} /> Start it
          </button>
        )}
        <button type="button" className="btn-modern-ghost" disabled={busy} onClick={() => void leave()}>
          <LogOut size={14} /> {mineMade ? 'Call it off' : 'Leave'}
        </button>
      </div>
      {kind === 'raid' && <PartyRoles roles={room.memberIds.map((id) => players.find((x) => x.id === id)?.numbers.role).filter((r): r is GameAttr => Boolean(r))} />}
      <p className="t-footnote">
        You play with your own Power ({powerName(mine.power).toLowerCase()}), rules and level ({difficultyOf(mine.level).label}), as they were when you joined.
        {kind === 'raid' && mine.gearOn ? ' Your traits and the gear you wear count, as in a raid alone.' : ''}
      </p>
    </section>
  );
};

/** A person's role in a raid together: their strongest attribute, as everyone sees it. */
const RoleChip: React.FC<{ role: GameAttr }> = ({ role }) => (
  <span className="games-role" title={ROLES[role].says}>
    {ROLES[role].name} · <AttrChip attr={role} small />
  </span>
);

/** What the party's roles do, those in it first: each person's strongest attribute gives the party something. */
const PartyRoles: React.FC<{ roles: GameAttr[] }> = ({ roles }) => (
  <div className="games-roles">
    <span className="t-footnote">Roles come from each person’s strongest attribute; the room shows each person’s role and nothing else of their Temple.</span>
    <ul>
      {[...GAME_ATTRS].sort((a, b) => Number(roles.includes(b)) - Number(roles.includes(a))).map((k) => (
        <li key={k} data-in={roles.includes(k) ? '' : undefined}>
          <AttrChip attr={k} small /> <strong>{ROLES[k].name}</strong> {ROLES[k].says}
          {roles.filter((r) => r === k).length > 1 ? ` (×${roles.filter((r) => r === k).length})` : ''}
        </li>
      ))}
    </ul>
  </div>
);

/** How the game ended for the person, and putting it away. */
const Ended: React.FC<{ kind: TogetherKind; mine: Mine; title: string; text: string; data?: GamesData }> = ({ kind, mine, title, text, data }) => (
  <div className="games-ended" data-outcome={mine.paid ? 'paid' : 'counting'}>
    <div className="games-fight__body">
      <h2 className="t-title2">{title}</h2>
      <p className="t-body">{text}</p>
      {mine.found && mine.found.length > 0 && (
        <div className="games-found" aria-label="Your drops">
          <span className="t-headline">Your drops (yours alone: each of you gets their own)</span>
          {mine.found.map((f) => {
            const piece = data ? allPieces(data.gear).find((p) => p.id === f.id) : undefined;
            return piece ? <PieceTile key={f.id} piece={piece} /> : <span key={f.id} className="t-footnote">{f.name}</span>;
          })}
        </div>
      )}
      <div className="games-row">
        <button type="button" className="btn-modern-secondary" onClick={() => void leaveTogether(kind)}>
          Back to the games
        </button>
      </div>
    </div>
  </div>
);

/** The raid together: the boss, everyone's part in it, and what happened. */
export const TogetherRaid: React.FC<{ data: GamesData }> = ({ data }) => {
  const root = useRef<HTMLDivElement>(null);
  const bossBox = useRef<HTMLDivElement>(null);
  const { store, mine, room, view, now } = useTogetherGame('raid', data);
  const personOf = usePersonOf();
  const raid = view as PartyRaid | null;
  const replay = useTogetherReplay('raid', room ?? ({ id: '' } as Room), raid?.feed ?? [], mine ?? ({ seenKeys: [] } as unknown as Mine));
  const e = replay.current as (TogetherEvent & { seq: number }) | null;

  useEffect(() => {
    if (!e || !replay.landed || prefersReducedMotion()) return;
    if ((e.kind === 'hit' || e.kind === 'good') && bossBox.current) gsap.fromTo(bossBox.current, { x: -9, rotate: -1.5 }, { x: 0, rotate: 0, duration: 0.55, ease: 'elastic.out(1.2, 0.25)' });
    if (e.kind === 'rally' && root.current) gsap.fromTo(root.current, { x: -7, y: 2 }, { x: 0, y: 0, duration: 0.5, ease: 'elastic.out(1.4, 0.2)', clearProps: 'transform' });
  }, [e?.seq, replay.landed]);

  if (!mine) return null;
  if (!room || !raid) return <p className="cards-empty">{store.status === 'ready' ? 'This raid isn’t there any more.' : 'Opening your games together…'}</p>;
  if (raid.state === 'lobby') return <Lobby kind="raid" room={room} mine={mine} />;
  const boss = ENEMIES[raid.boss];
  const hp = e && replay.playing ? (replay.landed ? e.after : e.before) : raid.hp;
  const name = (id: string) => personOf(id).name;
  const pay = raidPay(raid, store.me ?? '', room.data.endsAt ?? now);
  const ended = raid.state === 'won' || raid.state === 'escaped';
  const words = e ? wordsOf(e, mine, name, 'raid') : null;
  const daysLeft = Math.max(1 / 24, ((room.data.endsAt ?? now) - now) / 86_400_000);
  const problem = togetherProblem();

  return (
    <div className="games-run games-raid games-raid--together" ref={root}>
      <header className="games-status surface-card">
        <div className="games-status__you">
          <StageBar value={hp} max={raid.maxHp} tone="enemy" label={`${boss.name}’s health`} />
        </div>
        <div className="games-status__facts">
          <span className="games-pill" title="Gold">
            <Coins size={13} aria-hidden="true" /> <span className="tabular">{data.gold}</span> gold
          </span>
          {!ended && room.data.endsAt && (
            <span className="games-pill">
              <CalendarClock size={13} aria-hidden="true" /> {raid.state === 'counting' ? 'Time’s up' : `${leftText(room.data.endsAt - now)} left`}
            </span>
          )}
          <span className="games-pill">
            <Users size={13} aria-hidden="true" /> {raid.players.length} together
          </span>
          <span className="games-pill">{powerName(mine.power)}</span>
          <span className="games-pill">{difficultyOf(mine.level).label}</span>
        </div>
        {!ended && (
          <button
            type="button"
            className="btn-modern-ghost games-status__leave"
            onClick={async () => (await confirmAction({ title: 'Leave the raid?', description: 'What you did stays in it, and it pays you nothing.', confirmLabel: 'Leave' })) && void leaveTogether('raid')}
          >
            <LogOut size={14} /> Leave
          </button>
        )}
      </header>

      <section className="games-place surface-card" data-replay={replay.playing ? '' : undefined}>
        {replay.playing && e && words ? (
          <div className="games-replay" data-kind={e.kind} data-landed={replay.landed ? '' : undefined}>
            <ReplayHead queue={replay} current={e} hits={['hit', 'hits']} strikes={['rally', 'rallies']} />
            <div className="games-replay__arena">
              <div className="games-replay__side" data-side="you">
                <div className="games-party__stack">
                  {raid.players.map((p) => (
                    <span key={p.id} data-acting={p.id === e.who ? '' : undefined}>
                      <Avatar id={p.id} avatar={personOf(p.id).avatar} />
                    </span>
                  ))}
                </div>
                <span className="t-headline">The party</span>
              </div>
              <div className="games-replay__vs" aria-hidden="true">
                {e.kind === 'rally' ? '←' : '→'}
              </div>
              <div className="games-replay__side" data-side="foe">
                <div className="games-portrait games-replay__portrait" ref={bossBox} data-beaten={hp <= 0 && replay.landed ? '' : undefined}>
                  <EnemyArt enemy={raid.boss} pose={replay.landed ? poseForMoment(e.kind) : 'idle'} poses play={e.seq} />
                </div>
                <span className="t-headline">{boss.name}</span>
                <StageBar value={hp} max={raid.maxHp} tone="enemy" label="Its health" />
                <Bubble key={e.seq} e={{ ...e, ...words }} side="foe" amount={words.amount} icon={e.kind === 'rally' ? <Crown size={13} /> : <Swords size={13} />} />
              </div>
            </div>
            {e.kind === 'rally' && replay.landed && <div className="games-replay__flash" aria-hidden="true" />}
          </div>
        ) : ended || raid.state === 'counting' ? (
          <Ended
            kind="raid"
            mine={mine}
            data={data}
            title={raid.state === 'counting' ? 'Time’s up: counting' : raid.state === 'won' ? `The party brought down ${boss.name}` : `${boss.name} got away`}
            text={
              raid.state === 'counting'
                ? `Waiting for ${raid.waitingFor.map(name).join(' and ')} to open LiferOS: their numbers still count, until ${timeText((room.data.endsAt ?? now) + 12 * 3_600_000)} at the latest.`
                : mine.paid
                  ? raid.state === 'won'
                    ? `Score ${mine.paid.score.toLocaleString()}. You earned ${mine.paid.gold} gold.`
                    : `You wore it down ${Math.round((1 - raid.hp / Math.max(1, raid.maxHp)) * 100)}% together.${mine.paid.gold ? ` You keep ${mine.paid.gold} gold for it.` : ''}`
                  : `It pays you ${pay.gold} gold.`
            }
          />
        ) : (
          <div className="games-fight">
            <div className="games-portrait games-raid__portrait" ref={bossBox}>
              <EnemyArt enemy={raid.boss} />
            </div>
            <div className="games-fight__body">
              <span className="t-footnote games-raid__kicker">
                <Users size={12} aria-hidden="true" /> A raid together
              </span>
              <h2 className="t-title2">{boss.name}</h2>
              <StageBar value={raid.hp} max={raid.maxHp} tone="enemy" label="Its health" />
              <p className="t-subheadline">
                To bring it down by {new Date(room.data.endsAt ?? now).toLocaleDateString(dateLocale(), { weekday: 'long' })}: about {Math.round(raid.hp / daysLeft).toLocaleString()} a day between you.
              </p>
              <PartyBars raid={raid} name={name} avatar={(id) => personOf(id).avatar} />
              {raid.weak && mine.gearOn && (
                <>
                  <WeaknessLine weak={raid.weak} />
                  {raid.weak2 && (
                    <p className="games-weakness t-footnote">
                      The Seer found a second weak spot: <AttrChip attr={raid.weak2} small />.
                    </p>
                  )}
                </>
              )}
              <p className="t-footnote">Each of you hits with your own Power; anyone’s miss makes it rally; a whole day with nothing missed is a bonus hit. A win pays you {RAID_GOLD[mine.level]} gold.</p>
            </div>
          </div>
        )}
      </section>
      {problem && <p className="t-footnote games-together__problem">{problem}</p>}
      <TogetherLog feed={raid.feed} mine={mine} name={name} kind="raid" />
    </div>
  );
};

/** Everyone's part: how much each brought the boss down, and how much their misses healed it. */
const PartyBars: React.FC<{ raid: PartyRaid; name: (id: string) => string; avatar: (id: string) => string }> = ({ raid, name, avatar }) => {
  const most = Math.max(1, ...raid.players.map((p) => p.damage));
  return (
    <ul className="games-party games-party--bars" aria-label="Everyone’s part">
      {raid.players.map((p) => (
        <li key={p.id} className="games-party__row" data-person-row={p.id}>
          <Avatar id={p.id} avatar={avatar(p.id)} size="small" />
          <span className="games-party__who">
            <span className="t-subheadline">{name(p.id)}</span>
            {p.role && <RoleChip role={p.role} />}
          </span>
          <span className="games-party__bar" aria-hidden="true">
            <span style={{ width: `${(p.damage / most) * 100}%` }} />
          </span>
          <span className="t-footnote tabular">
            −{p.damage.toLocaleString()}
            {p.healed ? ` · rallies +${p.healed.toLocaleString()}` : ''}
            {p.saved ? ` · held back ${p.saved.toLocaleString()}` : ''}
          </span>
        </li>
      ))}
    </ul>
  );
};

/** What happened, newest last, in plain words (only the person's own moves say what earned them). */
const TogetherLog: React.FC<{ feed: TogetherEvent[]; mine: Mine; name: (id: string) => string; kind: TogetherKind }> = ({ feed, mine, name, kind }) => {
  const box = useRef<HTMLOListElement>(null);
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [feed.length]);
  return (
    <section className="games-log surface-card" aria-label="What happened">
      <span className="t-headline">What happened</span>
      <ol ref={box}>
        {feed.length === 0 && <li data-tone="info">Nothing yet. What any of you does lands here.</li>}
        {feed.map((e) => {
          const w = wordsOf(e, mine, name, kind);
          const tone = e.kind === 'rally' || e.kind === 'stumble' || e.kind === 'treadmill' || e.kind === 'snared' || e.kind === 'escaped' ? 'hurt' : e.kind === 'won' || e.kind === 'finished' || e.kind === 'good' || e.kind === 'boost' ? 'good' : e.kind === 'hit' || e.kind === 'run' ? 'hit' : 'info';
          return (
            <li key={e.key} data-tone={tone}>
              <span className="t-caption tabular">{timeText(e.at)}</span> {w.who} {w.verb}
              {w.amount && w.amount !== 'blocked' ? ` ${w.amount}` : ''}
              {w.cause ? `: ${w.cause}` : ''}.
            </li>
          );
        })}
      </ol>
    </section>
  );
};

/** The race together: everyone's lane, the item in the person's hand, and what happened. */
export const TogetherRace: React.FC<{ data: GamesData }> = ({ data }) => {
  const root = useRef<HTMLDivElement>(null);
  const { store, mine, room, view, now } = useTogetherGame('race', data);
  const personOf = usePersonOf();
  const race = view as PartyRace | null;
  const replay = useTogetherReplay('race', room ?? ({ id: '' } as Room), race?.feed ?? [], mine ?? ({ seenKeys: [] } as unknown as Mine));
  const e = replay.current as (TogetherEvent & { seq: number }) | null;

  useEffect(() => {
    if (!e || !replay.landed || prefersReducedMotion() || !root.current) return;
    if (e.kind === 'stumble' || e.kind === 'treadmill' || e.kind === 'snared') gsap.fromTo(root.current, { x: -8, y: 2 }, { x: 0, y: 0, duration: 0.5, ease: 'elastic.out(1.4, 0.2)', clearProps: 'transform' });
  }, [e?.seq, replay.landed]);

  if (!mine) return null;
  if (!room || !race) return <p className="cards-empty">{store.status === 'ready' ? 'This race isn’t there any more.' : 'Opening your games together…'}</p>;
  if (race.state === 'lobby') return <Lobby kind="race" room={room} mine={mine} />;
  const name = (id: string) => personOf(id).name;
  const me = race.runners.find((r) => r.id === store.me);
  const finished = race.state === 'finished';
  const pay = racePay(race, store.me ?? '', room.data.endsAt ?? now);
  const words = e ? wordsOf(e, mine, name, 'race') : null;
  const at = (d: number) => `${Math.max(0, Math.min(100, (d / Math.max(1, race.track)) * 100))}%`;
  const ItemIcon = me?.item ? ITEM_ICON[me.item] : null;
  const place = race.places.indexOf(store.me ?? '') + 1;
  const problem = togetherProblem();
  const effects = me
    ? [me.effects.overdrive && 'Overdrive ready', me.effects.shield && 'Shield up', me.effects.lasso && `Lassoed to ${name(me.effects.lasso)}`, me.effects.snared && 'Snared', me.effects.smoked && 'In smoke', me.effects.treadmill && 'On a Treadmill'].filter(Boolean)
    : [];

  return (
    <div className="games-run games-race games-race--together" ref={root}>
      <header className="games-status surface-card">
        <div className="games-status__facts">
          <span className="games-pill" title="Gold">
            <Coins size={13} aria-hidden="true" /> <span className="tabular">{data.gold}</span> gold
          </span>
          {!finished && room.data.endsAt && (
            <span className="games-pill">
              <CalendarClock size={13} aria-hidden="true" /> {race.state === 'counting' ? 'Time’s up' : `${leftText(room.data.endsAt - now)} left`}
            </span>
          )}
          <span className="games-pill">
            <Users size={13} aria-hidden="true" /> {race.runners.length} runners · {race.open ? 'open' : 'fair'}
          </span>
          <span className="games-pill">{powerName(mine.power)}</span>
          {place > 0 && !finished && (
            <span className="games-pill" data-tone={place === 1 ? 'good' : undefined}>
              {place === 1 ? 'In the lead' : `In place ${place}`}
            </span>
          )}
          {effects.map((x) => (
            <span key={String(x)} className="games-pill" data-tone="good">
              {x}
            </span>
          ))}
        </div>
        {!finished && (
          <button
            type="button"
            className="btn-modern-ghost games-status__leave"
            onClick={async () => (await confirmAction({ title: 'Leave the race?', description: 'Your lane stays where it is, and it pays you nothing.', confirmLabel: 'Leave' })) && void leaveTogether('race')}
          >
            <LogOut size={14} /> Leave
          </button>
        )}
      </header>

      <section className="games-place surface-card games-race__stage" data-replay={replay.playing ? '' : undefined}>
        {replay.playing && e && <ReplayHead queue={replay} current={e} hits={['move', 'moves']} strikes={['setback', 'setbacks']} />}
        {!replay.playing && (
          <div className="games-race__head">
            <div>
              <h2 className="t-title2">{raceLengthOf(race.length).label} race, together</h2>
              <p className="t-subheadline">
                {finished
                  ? `${race.places.map((id, i) => `${i + 1}. ${name(id)}`).join('  ')}. ${mine.paid ? (mine.paid.gold ? `You earned ${mine.paid.gold} gold.` : 'No gold this time.') : pay.gold ? `It pays you ${pay.gold} gold.` : ''}`
                  : race.state === 'counting'
                    ? `Time’s up. Waiting for ${race.waitingFor.map(name).join(' and ')} to open LiferOS: their moves still count.`
                    : race.open
                      ? 'Raw XP over one track, as long as your usual stretches together.'
                      : 'Each of you on your own pace: the line is your usual stretch.'}
              </p>
            </div>
          </div>
        )}
        <div className="games-race__lanes">
          <div className="games-track" role="img" aria-label={race.runners.map((r) => `${name(r.id)} ${Math.round((r.pos / race.track) * 100)}%`).join(', ')}>
            {race.runners.map((r) => {
              const pos = e && replay.playing && e.who === r.id ? (replay.landed ? e.after : e.before) : r.pos;
              return (
                <div key={r.id} className="games-lane" data-who={r.id === store.me ? 'you' : 'other'} data-person-lane={r.id}>
                  <span className="games-lane__name t-footnote">{name(r.id)}</span>
                  <div className="games-lane__track">
                    <span className="games-lane__done" style={{ width: at(pos) }} />
                    {race.traps.map((t, i) => (
                      <span key={i} className="games-lane__trap" style={{ left: at(t.pos) }} aria-hidden="true" title={`${name(t.owner)}’s Treadmill`}>
                        <Timer size={11} />
                      </span>
                    ))}
                    <span className="games-lane__runner" style={{ left: at(pos) }} data-align={pos / race.track < 0.25 ? 'start' : pos / race.track > 0.75 ? 'end' : undefined}>
                      <Avatar id={r.id} avatar={personOf(r.id).avatar} />
                      {e && words && replay.playing && e.who === r.id && <Bubble key={e.seq} e={{ ...e, ...words }} side={r.id === store.me ? 'you' : 'foe'} amount={words.amount} />}
                    </span>
                    <span className="games-lane__flag" aria-hidden="true">
                      <Flag size={14} />
                    </span>
                  </div>
                  <span className="games-lane__distance tabular t-footnote">{r.finishedAt !== null ? `Place ${race.places.indexOf(r.id) + 1}` : `${Math.round((r.pos / race.track) * 100)}%`}</span>
                </div>
              );
            })}
          </div>
        </div>
        {!replay.playing && !finished && race.state === 'on' && (
          <div className="games-race__bottom">
            <div className="games-race__item" data-empty={me?.item ? undefined : ''}>
              {me?.item && ItemIcon ? (
                <>
                  <ItemIcon size={18} aria-hidden="true" />
                  <div>
                    <span className="t-headline">{PARTY_ITEMS[me.item].name}</span>
                    <span className="t-footnote">{PARTY_ITEMS[me.item].says}</span>
                  </div>
                  <button type="button" className="btn-modern-primary" onClick={() => useTogetherItem()}>
                    Use it
                  </button>
                </>
              ) : (
                <span className="t-footnote">An item comes each time you run a fifth of the track, by your place: the leader gets defending ones, the last catching-up ones, the middle the tricks.</span>
              )}
            </div>
            <p className="t-footnote">Ends {timeText(room.data.endsAt ?? now)}. First across the line wins {raceGold(mine.level, race.length)} gold{race.runners.length >= 3 ? '; second, half of it' : ''}.</p>
          </div>
        )}
        {finished && !replay.playing && (
          <div className="games-row games-race__again">
            <button type="button" className="btn-modern-secondary" onClick={() => void leaveTogether('race')}>
              Back to the games
            </button>
          </div>
        )}
        {e && (e.kind === 'stumble' || e.kind === 'treadmill') && replay.landed && <div className="games-replay__flash" aria-hidden="true" />}
      </section>
      {problem && <p className="t-footnote games-together__problem">{problem}</p>}
      <TogetherLog feed={race.feed} mine={mine} name={name} kind="race" />
    </div>
  );
};
