import React, { useEffect, useLayoutEffect, useReducer, useRef } from 'react';
import confetti from 'canvas-confetti';
import { FastForward, Skull, Swords } from 'lucide-react';
import { gsap, prefersReducedMotion, useCountUp } from '../../lib/motion';
import { dateLocale } from '../../lib/region';
import { usePeople } from '../../lib/people';
import { ENEMIES, poseForMoment } from '../../lib/games/enemies';
import { EnemyArt } from './EnemyArt';
import type { FeedEvent, FeedFoe, FeedPiece } from '../../lib/games/feed';
import { feedSound, playSound, type SoundId } from '../../lib/games/sounds';
import type { AttributeKey } from '../../lib/temple/attributes';
import type { HitTag } from '../../lib/games/traits';
import { AttrChip } from './Traits';
import { gearPicture } from '../../lib/games/gear/defs';

/**
 * The replay: while the person is busy doing things, their games go on without them; when they come back, everything
 * since they last looked plays again in order. What they did rises over the boss as it shakes; what made it rally
 * shakes the screen as its health climbs. Things that happen while they watch play the same way, one at a time. Skip ends it; with Reduce Motion nothing shakes or slides, and the bars simply change.
 */

/** How long a moment stays (ms), shorter when many are waiting. */
function stepMs(left: number, reduced: boolean): number {
  if (reduced) return 900;
  if (left > 20) return 450;
  if (left > 8) return 750;
  return 1300;
}
/** How long a moment with an enemy's hit or strike stays, so the pose plays whole (the phone's POSE_MS). */
const POSE_MS = 1600;
/** Nothing lands sooner than this after a game opens : time to see where things stand first. */
const ENTER_MS = 1000;
/** The moment's "before" shows this long, then its "after" lands. */
const LAND_MS = 260;
/** A batch older than this, on arrival, was "while you were away". */
const AWAY_MS = 2 * 60_000;

/** A moment that can be played back (the raid's FeedEvent, the race's RaceEvent). */
export interface Moment {
  seq: number;
  at: number;
  kind: string;
}

/** What a game hands the replay: its feed and how far it's been seen. */
export interface ReplaySource<E extends Moment> {
  id: string;
  seq: number;
  seenSeq: number;
  feed: E[];
}

interface State<E extends Moment> {
  queue: E[];
  index: number;
  landed: boolean;
  away: { since: number; hits: number; strikes: number } | null;
}

type Action<E extends Moment> = { type: 'add'; events: E[]; now: number; hits: string[]; strikes: string[] } | { type: 'land' } | { type: 'next' } | { type: 'done' };

function reduce<E extends Moment>(state: State<E>, action: Action<E>): State<E> {
  switch (action.type) {
    case 'add': {
      const known = new Set(state.queue.map((e) => e.seq));
      const fresh = action.events.filter((e) => !known.has(e.seq));
      if (!fresh.length) return state;
      const playing = state.index < state.queue.length;
      const away = state.away ?? (!playing && action.now - fresh[0].at > AWAY_MS ? { since: fresh[0].at, hits: 0, strikes: 0 } : null);
      const next = { ...state, queue: playing ? [...state.queue, ...fresh] : fresh, index: playing ? state.index : 0, landed: playing ? state.landed : false, away };
      if (next.away && next.away !== state.away) {
        next.away = { ...next.away, hits: next.queue.filter((e) => action.hits.includes(e.kind)).length, strikes: next.queue.filter((e) => action.strikes.includes(e.kind)).length };
      }
      return next;
    }
    case 'land':
      return { ...state, landed: true };
    case 'next':
      return { ...state, index: state.index + 1, landed: false };
    case 'done':
      return { queue: [], index: 0, landed: false, away: null };
  }
}

export interface ReplayQueue<E extends Moment> {
  playing: boolean;
  current: E | null;
  /** Whether the current moment's "after" has landed. */
  landed: boolean;
  step: number;
  total: number;
  away: State<E>['away'];
  skip: () => void;
}

/**
 * Plays a game's unseen moments one at a time: each shows its "before", lands its "after", and moves on; the last one
 * played is marked seen with the game (`onSeen`), so another device doesn't play it again. `kinds` says which count
 * as the person's hits and which as strikes against them, for "While you were away"; `soundOf` what each sounds like
 * when it lands (sounds.ts).
 */
export function useReplayQueue<E extends Moment>(source: ReplaySource<E>, onSeen: (seq: number) => void, kinds: { hits: string[]; strikes: string[] }, soundOf?: (e: E) => SoundId | null): ReplayQueue<E> {
  const [state, dispatch] = useReducer(reduce<E>, { queue: [], index: 0, landed: false, away: null } as State<E>);
  const reduced = prefersReducedMotion();
  // When this game opened: nothing lands in its first second (ENTER_MS).
  const openedAt = useRef(Date.now());

  // What the person hasn't seen joins the queue, whenever the game changes.
  useEffect(() => {
    const fresh = source.feed.filter((e) => e.seq > source.seenSeq);
    if (fresh.length) dispatch({ type: 'add', events: fresh, now: Date.now(), ...kinds });
  }, [source.id, source.seq, source.seenSeq]);

  const current = state.index < state.queue.length ? state.queue[state.index] : null;

  useEffect(() => {
    if (!current) {
      if (state.queue.length) {
        onSeen(state.queue[state.queue.length - 1].seq);
        dispatch({ type: 'done' });
      }
      return;
    }
    if (!state.landed) {
      const t = window.setTimeout(() => dispatch({ type: 'land' }), Math.max(reduced ? 0 : LAND_MS, ENTER_MS - (Date.now() - openedAt.current)));
      return () => window.clearTimeout(t);
    }
    // A legendary piece takes longer to rise.
    const legendary = current.kind === 'drop' && (current as unknown as FeedEvent).piece?.r === 'legendary';
    // A hit or a strike on an enemy plays whole (the animations run up to a second and a half) unless a long queue waits.
    const left = state.queue.length - state.index;
    const posed = !reduced && left <= 20 && !!(current as unknown as FeedEvent).foe && poseForMoment(current.kind) !== 'idle';
    const step = Math.max(stepMs(left, reduced), posed ? POSE_MS : 0);
    const t = window.setTimeout(() => dispatch({ type: 'next' }), step * (legendary && !reduced ? 2.2 : 1));
    return () => window.clearTimeout(t);
  }, [current?.seq, state.landed, state.queue.length]);

  // Each moment is heard as it lands, and a win is seen.
  useEffect(() => {
    if (!current || !state.landed) return;
    playSound(soundOf?.(current));
    if (current.kind === 'won') confetti({ particleCount: 140, spread: 90, origin: { y: 0.55 }, disableForReducedMotion: true });
  }, [current?.seq, state.landed]);

  return {
    playing: Boolean(current),
    current,
    landed: state.landed,
    step: state.index + 1,
    total: state.queue.length,
    away: state.away,
    skip: () => {
      if (state.queue.length) onSeen(state.queue[state.queue.length - 1].seq);
      dispatch({ type: 'done' });
    },
  };
}

export interface Replay extends ReplayQueue<FeedEvent> {
  /** What the boss's bar shows while playing (null: the game as it is now). */
  foe: FeedFoe | null;
}

/** The replay of a raid: you against its boss. */
export function useReplay(source: ReplaySource<FeedEvent>, onSeen: (seq: number) => void): Replay {
  const q = useReplayQueue(source, onSeen, { hits: ['hit'], strikes: ['rally'] }, feedSound);
  const lastFoe = useRef<FeedFoe | null>(null);
  const current = q.current;
  if (current?.foe) lastFoe.current = current.foe;
  const side = q.landed ? 1 : 0;
  const foe = current ? (current.foe ?? lastFoe.current) : null;
  return {
    ...q,
    foe: foe ? { ...foe, hp: [foe.hp[0], current?.foe ? foe.hp[side] : foe.hp[1]] as [number, number] } : null,
  };
}

// ---- What a moment looks like ----------------------------------------------------------------------------

/** Which side a moment happens on: what you did lands on the boss; what you missed is yours. */
const sideOf = (e: FeedEvent): 'foe' | 'you' | 'both' => (e.kind === 'hit' || e.kind === 'rally' || e.kind === 'escaped' || e.kind === 'drop' ? 'foe' : e.kind === 'broke' ? 'you' : 'both');

const amountText = (e: FeedEvent) => {
  if (!e.amount) return null;
  if (e.kind === 'hit') return `−${e.amount}`;
  if (e.kind === 'rally') return `+${e.amount} HP`;
  return null;
};

const ICON: Partial<Record<FeedEvent['kind'], React.ReactNode>> = {
  hit: <Swords size={13} />,
  rally: <Skull size={13} />,
};

export const momentTime = (at: number) => {
  const d = new Date(at);
  const today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' }) : d.toLocaleString(dateLocale(), { weekday: 'long', hour: '2-digit', minute: '2-digit' });
};

/** A moment as a bubble: who did what (and how much), and why. */
export const Bubble: React.FC<{ e: Moment & { who: string; verb: string; cause: string; critical?: boolean; attr?: AttributeKey; tag?: HitTag }; side: 'foe' | 'you' | 'both'; amount: string | null; icon?: React.ReactNode }> = ({ e, side, amount, icon }) => {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!ref.current || prefersReducedMotion()) return;
    const from = side === 'foe' ? 18 : side === 'you' ? -18 : 8;
    gsap.fromTo(ref.current, { y: from, opacity: 0, scale: 0.94 }, { y: 0, opacity: 1, scale: 1, duration: 0.32, ease: 'back.out(1.6)' });
  }, [e.seq]);
  return (
    <div ref={ref} className="games-bubble" data-kind={e.kind} data-side={side} role="status">
      <div className="games-bubble__head">
        {icon}
        <span>
          {e.who} {e.verb}
        </span>
        {amount && <span className={`games-bubble__amount${e.critical ? ' is-critical' : ''}`}>{e.critical ? `${amount} critical` : amount}</span>}
      </div>
      {e.cause && <div className="games-bubble__cause">{e.cause}</div>}
      {e.attr && (
        <div className="games-bubble__attr">
          <AttrChip attr={e.attr} tag={e.tag} small />
        </div>
      )}
    </div>
  );
};

/** A piece of gear rising from the beaten enemy over its rarity's glow (still, with Reduce Motion). */
const DropArt: React.FC<{ piece: FeedPiece; seq: number }> = ({ piece, seq }) => {
  const ref = useRef<HTMLDivElement>(null);
  const glow = piece.set && piece.r !== 'legendary' ? 'set' : piece.r;
  useLayoutEffect(() => {
    if (!ref.current || prefersReducedMotion()) return;
    const long = piece.r === 'legendary';
    gsap.fromTo(ref.current, { y: 40, opacity: 0, scale: 0.6 }, { y: 0, opacity: 1, scale: 1, duration: long ? 0.9 : 0.45, ease: long ? 'power2.out' : 'back.out(1.8)' });
  }, [seq]);
  return (
    <div className="games-drop" ref={ref} aria-hidden="true">
      <span className="gear-tile" data-glow={glow}>
        <span className="gear-tile__art" data-glow={glow}>
          <img src={gearPicture(piece.k)} alt="" />
        </span>
      </span>
    </div>
  );
};

export const StageBar: React.FC<{ value: number; max: number; tone: 'you' | 'enemy'; label: string }> = ({ value, max, tone, label }) => {
  const shown = useCountUp(value, 0.35);
  return (
    <div className="games-bar" data-tone={tone}>
      <div className="games-bar__head">
        <span className="t-footnote">{label}</span>
        <span className="tabular t-footnote">
          {Math.round(shown)} / {max}
        </span>
      </div>
      <div className="games-bar__track" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
        <div className="games-bar__fill" style={{ width: `${Math.max(0, Math.min(100, (value / Math.max(1, max)) * 100))}%` }} />
      </div>
    </div>
  );
};

/** The replay's header: "While you were away", since when, how many, and Skip. */
export const ReplayHead: React.FC<{ queue: ReplayQueue<Moment>; current: Moment; hits: [string, string]; strikes: [string, string] }> = ({ queue, current, hits, strikes }) => (
  <header className="games-replay__head">
    <div>
      <span className="t-headline">{queue.away ? 'While you were away' : 'Just now'}</span>
      <span className="t-footnote">
        {queue.away
          ? `Since ${momentTime(queue.away.since)}: ${queue.away.hits} ${queue.away.hits === 1 ? hits[0] : hits[1]}, ${queue.away.strikes} ${queue.away.strikes === 1 ? strikes[0] : strikes[1]} · `
          : ''}
        {momentTime(current.at)}
        {queue.total > 1 ? ` · ${queue.step} of ${queue.total}` : ''}
      </span>
    </div>
    <button type="button" className="btn-modern-ghost" onClick={queue.skip}>
      <FastForward size={14} /> Skip
    </button>
  </header>
);

/**
 * The replay's stage: the person against the raid's boss, each moment as a bubble, its bar moving as it lands.
 */
export const ReplayStage: React.FC<{ replay: Replay; shakeRoot: React.RefObject<HTMLElement> }> = ({ replay, shakeRoot }) => {
  const { me } = usePeople();
  const foeBox = useRef<HTMLDivElement>(null);
  const e = replay.current;
  const foe = replay.foe;
  const kindSide = e ? sideOf(e) : 'both';
  // A moment that's both sides' (a win, a note) shows over the enemy when there is one.
  const side: 'you' | 'foe' = kindSide === 'both' ? (replay.foe ? 'foe' : 'you') : kindSide;

  // Each moment lands with a shake: the boss when you hit it, the whole screen when it rallies.
  useEffect(() => {
    if (!e || !replay.landed || prefersReducedMotion()) return;
    if (e.kind === 'hit' && foeBox.current) {
      gsap.fromTo(foeBox.current, { x: e.critical ? -14 : -9, rotate: e.critical ? -3 : -1.5 }, { x: 0, rotate: 0, duration: 0.55, ease: 'elastic.out(1.2, 0.25)' });
    }
    if (e.kind === 'rally' && shakeRoot.current) {
      gsap.fromTo(shakeRoot.current, { x: -7, y: 2 }, { x: 0, y: 0, duration: 0.5, ease: 'elastic.out(1.4, 0.2)', clearProps: 'transform' });
    }
  }, [e?.seq, replay.landed]);

  if (!e) return null;
  const enemy = foe ? ENEMIES[foe.enemy] : null;
  return (
    <div className="games-replay" data-kind={e.kind} data-landed={replay.landed ? '' : undefined}>
      <ReplayHead queue={replay} current={e} hits={['hit', 'hits']} strikes={['rally', 'rallies']} />
      <div className="games-replay__arena">
        <div className="games-replay__side" data-side="you">
          <span className="person-avatar games-replay__avatar" data-person={me.id} aria-hidden="true">
            {me.avatar}
          </span>
          <span className="t-headline">{me.name || 'You'}</span>
          <span className="t-footnote">Your raid</span>
          {side === 'you' && <Bubble key={e.seq} e={e} side={kindSide} amount={amountText(e)} icon={ICON[e.kind]} />}
        </div>
        <div className="games-replay__vs" aria-hidden="true">
          {e.kind === 'hit' ? '→' : e.kind === 'rally' ? '←' : '·'}
        </div>
        <div className="games-replay__side" data-side="foe">
          <div className="games-portrait games-replay__portrait" ref={foeBox} data-beaten={foe && foe.hp[1] <= 0 && replay.landed ? '' : undefined}>
            {foe && <EnemyArt enemy={foe.enemy} pose={replay.landed ? poseForMoment(e.kind) : 'idle'} poses play={e.seq} />}
            {(e.kind === 'drop' || e.kind === 'broke') && e.piece && <DropArt piece={e.piece} seq={e.seq} />}
          </div>
          <span className="t-headline">{enemy ? enemy.name : 'The boss'}</span>
          {foe && <StageBar value={foe.hp[1]} max={foe.maxHp} tone="enemy" label="Its health" />}
          {side === 'foe' && <Bubble key={e.seq} e={e} side={kindSide} amount={amountText(e)} icon={ICON[e.kind]} />}
        </div>
      </div>
      {e.kind === 'rally' && replay.landed && <div className="games-replay__flash" aria-hidden="true" />}
    </div>
  );
};
