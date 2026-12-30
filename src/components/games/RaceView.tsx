import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Anchor, CalendarClock, Coins, Flag, Ghost, Link2, LogOut, Shield, Sparkles, Timer, Zap, type LucideIcon } from 'lucide-react';
import { confirmAction } from '../../lib/confirm';
import { gsap, prefersReducedMotion } from '../../lib/motion';
import { usePeople } from '../../lib/people';
import { dateLocale } from '../../lib/region';
import { difficultyOf } from '../../lib/games/enemies';
import { leftText } from '../../lib/games/common';
import type { GamesData } from '../../lib/games/data';
import { leaveRace, lookAtRace, markRaceReplaySeen, startTheRace, useItemInRace } from '../../lib/games/play';
import { powerName, powerSays } from '../../lib/games/powers';
import { RACE_ITEMS, canUseItem, raceLengthOf, raceReward, type Race, type RaceEvent, type RaceItem } from '../../lib/games/race';
import { sharesText } from '../../lib/games/feed';
import { anyLifeRule } from '../../lib/games/strikeRules';
import { Bubble, ReplayHead, useReplayQueue } from './Replay';
import { raceSound } from '../../lib/games/sounds';

/**
 * The Foot Race alone: you and your ghost (last week's you, or a pacer) on one track, the item in your hand, and the
 * time left. What happened while away plays back on the track: your moves rise over your lane, your ghost's over its
 * own, and a stumble shakes the screen.
 */

const MINUTE = 60_000;

const ITEM_ICON: Record<RaceItem, LucideIcon> = { overdrive: Zap, portal: Sparkles, lasso: Link2, treadmill: Timer, snare: Anchor, shield: Shield, gold: Coins };

const EFFECTS: { key: keyof Race['effects']; label: string }[] = [
  { key: 'overdrive', label: 'Overdrive ready' },
  { key: 'lasso', label: 'Lasso tied' },
  { key: 'snare', label: 'Snare set' },
  { key: 'treadmill', label: 'Treadmill set' },
  { key: 'shield', label: 'Shield up' },
];

const timeText = (ms: number) => {
  const d = new Date(ms);
  return new Date().toDateString() === d.toDateString() ? d.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' }) : d.toLocaleString(dateLocale(), { weekday: 'short', hour: '2-digit', minute: '2-digit' });
};

/** Re-draws once a minute while the race is on screen, never otherwise. */
function useMinute(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const t = window.setInterval(() => document.visibilityState === 'visible' && setNow(Date.now()), MINUTE);
    return () => window.clearInterval(t);
  }, [on]);
  return now;
}

const sideOf = (e: RaceEvent): 'you' | 'ghost' => (e.kind === 'ghost' || e.kind === 'lost' ? 'ghost' : 'you');

const amountText = (e: RaceEvent): string | null => {
  if (e.kind === 'run' || e.kind === 'boost') return e.amount ? `+${e.amount}` : null;
  if (e.kind === 'ghost') return e.amount ? (e.amount > 0 ? `+${e.amount}` : `${e.amount}`) : '0';
  if (e.kind === 'stumble') return e.amount ? `−${e.amount}` : null;
  if (e.kind === 'blocked') return 'blocked';
  if (e.kind === 'won') return e.amount ? `+${e.amount} gold` : null;
  return null;
};

/** The track: two lanes, each runner where they are (in the replay, where the moment put them). */
const Track: React.FC<{ race: Race; you: number; ghost: number; moment: RaceEvent | null; landed: boolean }> = ({ race, you, ghost, moment, landed }) => {
  const { me } = usePeople();
  const youBox = useRef<HTMLSpanElement>(null);
  const ghostBox = useRef<HTMLSpanElement>(null);
  const at = (d: number) => `${Math.max(0, Math.min(100, (d / Math.max(1, race.track)) * 100))}%`;
  const side = moment ? sideOf(moment) : null;

  useEffect(() => {
    if (!moment || !landed || prefersReducedMotion()) return;
    const box = side === 'ghost' ? ghostBox.current : youBox.current;
    if (!box) return;
    if (moment.kind === 'run' || moment.kind === 'ghost' || moment.kind === 'boost') gsap.fromTo(box, { y: -6 }, { y: 0, duration: 0.45, ease: 'bounce.out' });
    if (moment.kind === 'stumble') gsap.fromTo(box, { rotate: -18 }, { rotate: 0, duration: 0.55, ease: 'elastic.out(1.2, 0.3)' });
  }, [moment?.seq, landed]);

  const lane = (who: 'you' | 'ghost', d: number) => (
    <div className="games-lane" data-who={who}>
      <span className="games-lane__name t-footnote">{who === 'you' ? me.name || 'You' : race.pacer ? 'The pacer' : 'Your ghost'}</span>
      <div className="games-lane__track">
        <span className="games-lane__done" style={{ width: at(d) }} />
        <span className="games-lane__runner" style={{ left: at(d) }} data-align={d / Math.max(1, race.track) < 0.25 ? 'start' : d / Math.max(1, race.track) > 0.75 ? 'end' : undefined}>
          {who === 'you' ? (
            <span className="person-avatar games-lane__avatar" data-person={me.id} ref={youBox} aria-hidden="true">
              {me.avatar}
            </span>
          ) : (
            <span className="games-lane__ghost" ref={ghostBox} aria-hidden="true">
              <Ghost size={18} />
            </span>
          )}
          {moment && side === who && <Bubble key={moment.seq} e={moment} side={who === 'you' ? 'you' : 'foe'} amount={amountText(moment)} />}
        </span>
        <span className="games-lane__flag" aria-hidden="true">
          <Flag size={14} />
        </span>
      </div>
      <span className="games-lane__distance tabular t-footnote">
        {Math.round(d).toLocaleString()} / {race.track.toLocaleString()}
      </span>
    </div>
  );

  return (
    <div className="games-track" role="img" aria-label={`You ${Math.round((you / race.track) * 100)}% of the way, ${race.pacer ? 'the pacer' : 'your ghost'} ${Math.round((ghost / race.track) * 100)}%`}>
      {lane('you', you)}
      {lane('ghost', ghost)}
    </div>
  );
};

export const RaceView: React.FC<{ data: GamesData; race: Race; onRules: () => void; onDifficulty: () => void }> = ({ data, race, onRules, onDifficulty }) => {
  const root = useRef<HTMLDivElement>(null);
  const logEnd = useRef<HTMLOListElement>(null);
  const replay = useReplayQueue<RaceEvent>(race, markRaceReplaySeen, { hits: ['run', 'boost'], strikes: ['stumble'] }, raceSound);
  const now = useMinute(!race.ended);
  const e = replay.current;
  const side = replay.landed ? 1 : 0;
  const length = raceLengthOf(race.length);
  const ghostName = race.pacer ? 'the pacer' : 'your ghost';

  // The ghost's next move, and the race's end, land on screen when they come (within the hour).
  useEffect(() => {
    if (race.ended) return;
    const next = race.moves[race.movesDone];
    const times = [race.endsAt, ...(next ? [race.startedAt + next[0] * MINUTE] : [])];
    const wait = Math.min(...times) - Date.now();
    if (wait > 3_600_000) return;
    const t = window.setTimeout(() => lookAtRace(), Math.max(0, wait) + 500);
    return () => window.clearTimeout(t);
  }, [race.movesDone, race.endsAt, race.ended]);

  // A stumble shakes the screen.
  useEffect(() => {
    if (!e || !replay.landed || e.kind !== 'stumble' || prefersReducedMotion() || !root.current) return;
    gsap.fromTo(root.current, { x: -8, y: 2 }, { x: 0, y: 0, duration: 0.5, ease: 'elastic.out(1.4, 0.2)', clearProps: 'transform' });
  }, [e?.seq, replay.landed]);

  useLayoutEffect(() => {
    logEnd.current?.scrollTo({ top: logEnd.current.scrollHeight });
  }, [race.log.length]);

  const giveUp = async () => {
    const ok = await confirmAction({ title: 'Give up the race?', description: 'The race ends and pays nothing. You can start a new one at once.', confirmLabel: 'Give up' });
    if (ok) leaveRace();
  };

  const you = e ? e.you[side] : race.you;
  const ghost = e ? e.ghost[side] : race.ghost;
  const reward = raceReward(race, now);
  const item = race.item;
  const ItemIcon = item ? ITEM_ICON[item] : null;
  const usable = canUseItem(race);
  const lead = Math.round(race.you - race.ghost);

  return (
    <div className="games-run games-race" ref={root}>
      <header className="games-status surface-card">
        <div className="games-status__facts">
          <span className="games-pill" title="Gold">
            <Coins size={13} aria-hidden="true" /> <span className="tabular">{data.gold}</span> gold
          </span>
          {!race.ended && (
            <span className="games-pill" title={`Ends ${new Date(race.endsAt).toLocaleString(dateLocale())}`}>
              <CalendarClock size={13} aria-hidden="true" /> {leftText(race.endsAt - now)} left
            </span>
          )}
          <button type="button" className="games-pill games-pill--button" onClick={onRules} title="What trips you up">
            {anyLifeRule(race.rules) ? 'What trips you up' : 'Calm: you never stumble'}
          </button>
          <span className="games-pill" title="What moves you">
            {powerName(race.power)}
          </span>
          <button type="button" className="games-pill games-pill--button" onClick={onDifficulty} title="How hard">
            {difficultyOf(race.difficulty).label}
          </button>
          {EFFECTS.filter((x) => race.effects[x.key]).map((x) => (
            <span key={x.key} className="games-pill" data-tone="good">
              {x.label}
            </span>
          ))}
        </div>
        {!race.ended && (
          <button type="button" className="btn-modern-ghost games-status__leave" onClick={giveUp}>
            <LogOut size={14} /> Give up
          </button>
        )}
      </header>

      <section className="games-place surface-card games-race__stage" data-replay={replay.playing ? '' : undefined}>
        {replay.playing && e ? (
          <div className="games-replay games-replay--race" data-kind={e.kind}>
            <ReplayHead queue={replay} current={e} hits={['move', 'moves']} strikes={['stumble', 'stumbles']} />
            <div className="games-race__lanes">
              <Track race={race} you={you} ghost={ghost} moment={e} landed={replay.landed} />
            </div>
            {e.kind === 'stumble' && replay.landed && <div className="games-replay__flash" aria-hidden="true" />}
          </div>
        ) : (
          <>
            <div className="games-race__head">
              <div>
                <h2 className="t-title2">{length.label} race</h2>
                <p className="t-subheadline">
                  {race.ended
                    ? race.ended.outcome === 'won'
                      ? `You won${race.ended.by === 'finish' ? ' at the line' : ' on time'}: ${race.ended.gold} gold, score ${race.ended.score.toLocaleString()} (${sharesText(raceReward(race).shares)}).`
                      : `${race.pacer ? 'The pacer' : 'Your ghost'} won${race.ended.by === 'finish' ? ' at the line' : ' on time'}. You got ${Math.round((race.you / race.track) * 100)}% of the way.`
                    : race.pacer
                      ? `Against a pacer at your usual pace, since there wasn’t enough of last week to race.`
                      : `Against your ghost: what you did over the same hours last week, at ${Math.round(difficultyOf(race.difficulty).hp * 100)}% of its speed.`}
                </p>
              </div>
              {!race.ended && (
                <span className="games-pill" data-tone={lead >= 0 ? 'good' : 'hurt'}>
                  {lead === 0 ? 'Level' : lead > 0 ? `${lead.toLocaleString()} ahead` : `${(-lead).toLocaleString()} behind`}
                </span>
              )}
            </div>
            <div className="games-race__lanes">
              <Track race={race} you={race.you} ghost={race.ghost} moment={null} landed={false} />
            </div>
            {!race.ended && (
              <div className="games-race__bottom">
                <div className="games-race__item" data-empty={item ? undefined : ''}>
                  {item && ItemIcon ? (
                    <>
                      <ItemIcon size={18} aria-hidden="true" />
                      <div>
                        <span className="t-headline">{RACE_ITEMS[item].name}</span>
                        <span className="t-footnote">{RACE_ITEMS[item].says}</span>
                      </div>
                      <button type="button" className="btn-modern-primary" disabled={!usable} onClick={() => useItemInRace()} title={usable ? undefined : `Only when you’re behind ${ghostName}`}>
                        Use it
                      </button>
                    </>
                  ) : (
                    <span className="t-footnote">An item comes each time you run a fifth of the track: catching-up ones when you’re behind, defending ones when you’re ahead.</span>
                  )}
                </div>
                <p className="t-footnote">
                  {powerSays(race.power)} {anyLifeRule(race.rules) ? 'A miss of your rules is a stumble back; a day with nothing missed, a boost.' : ''} Ends {timeText(race.endsAt)}. A win pays {reward.gold} gold.
                </p>
              </div>
            )}
            {race.ended && (
              <div className="games-row games-race__again">
                <button type="button" className="btn-modern-primary" onClick={() => startTheRace(race.length)}>
                  Race again
                </button>
                <button type="button" className="btn-modern-secondary" onClick={() => leaveRace()}>
                  Back to the games
                </button>
              </div>
            )}
          </>
        )}
      </section>

      <section className="games-log surface-card" aria-label="What happened">
        <span className="t-headline">What happened</span>
        <ol ref={logEnd}>
          {race.log.map((l, i) => (
            <li key={`${l.at}-${i}`} data-tone={l.tone}>
              <span className="t-caption tabular">{timeText(l.at)}</span> {l.text}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
};
