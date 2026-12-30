import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CalendarClock, Coins, Crown, LogOut, Shield, Sparkles, Swords } from 'lucide-react';
import { confirmAction } from '../../lib/confirm';
import { dateLocale } from '../../lib/region';
import { ENEMIES, difficultyOf } from '../../lib/games/enemies';
import { leftText } from '../../lib/games/common';
import type { GamesData } from '../../lib/games/data';
import { leaveRaid, lookAtRaid, markRaidReplaySeen, putOnGear, startTheRaid } from '../../lib/games/play';
import { dayShare, powerName, powerSays } from '../../lib/games/powers';
import { RAID_DAYS, bossOfWeek, neededPerDay, raidReward, raidWeak, wornDown, type Raid } from '../../lib/games/raid';
import { anyLifeRule } from '../../lib/games/strikeRules';
import { sharesText } from '../../lib/games/feed';
import { actionSound, playSound } from '../../lib/games/sounds';
import { ReplayStage, StageBar, useReplay } from './Replay';
import { EnemyArt } from './EnemyArt';
import { PieceTile } from './GearDialog';
import { TraitsList, WeaknessLine } from './Traits';

/**
 * The Boss Raid alone: this week's boss, its health against what you do, the time left, and what it would take a day
 * to bring it down. What happened while away plays back first (Replay.tsx); misses make the boss rally.
 */

/** Re-draws once a minute while the raid is on screen (the time left), never otherwise. */
function useMinute(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const t = window.setInterval(() => document.visibilityState === 'visible' && setNow(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, [on]);
  return now;
}

const timeText = (ms: number) => {
  const d = new Date(ms);
  return new Date().toDateString() === d.toDateString() ? d.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' }) : d.toLocaleString(dateLocale(), { weekday: 'short', hour: '2-digit', minute: '2-digit' });
};

const theName = (raid: Raid) => ENEMIES[raid.boss].name;

export const RaidView: React.FC<{ data: GamesData; raid: Raid; onRules: () => void; onDifficulty: () => void; onGear: () => void }> = ({ data, raid, onRules, onDifficulty, onGear }) => {
  const root = useRef<HTMLDivElement>(null);
  const logEnd = useRef<HTMLOListElement>(null);
  const replay = useReplay(raid, markRaidReplaySeen);
  const now = useMinute(!raid.ended);
  const boss = ENEMIES[raid.boss];
  const weak = raidWeak(raid);
  const [traitsOpen, setTraitsOpen] = useState(false);
  // What the boss dropped and is still in the stash, to put on straight from here.
  const dropped = new Set(raid.feed.filter((e) => e.kind === 'drop').map((e) => e.piece?.id));
  const found = replay.playing ? [] : data.gear.stash.filter((p) => dropped.has(p.id));

  // The week's end lands on screen when it comes.
  useEffect(() => {
    if (raid.ended) return;
    const wait = raid.endsAt - Date.now();
    if (wait > 24 * 3_600_000) return;
    const t = window.setTimeout(() => lookAtRaid(), Math.max(0, wait) + 500);
    return () => window.clearTimeout(t);
  }, [raid.endsAt, raid.ended]);

  useLayoutEffect(() => {
    logEnd.current?.scrollTo({ top: logEnd.current.scrollHeight });
  }, [raid.log.length]);

  const giveUp = async () => {
    const ok = await confirmAction({ title: `Give up the raid on ${theName(raid)}?`, description: 'The raid ends and pays nothing. You can start a new one at once.', confirmLabel: 'Give up' });
    if (ok) leaveRaid();
  };

  const need = neededPerDay(raid, now);
  const reward = raidReward(raid, now);
  const hp = replay.foe && replay.playing ? replay.foe.hp[1] : raid.hp;

  return (
    <div className="games-run games-raid" ref={root}>
      <header className="games-status surface-card">
        <div className="games-status__you">
          <StageBar value={hp} max={raid.maxHp} tone="enemy" label={`${theName(raid)}’s health`} />
        </div>
        <div className="games-status__facts">
          <span className="games-pill" title="Gold">
            <Coins size={13} aria-hidden="true" /> <span className="tabular">{data.gold}</span> gold
          </span>
          {!raid.ended && (
            <span className="games-pill" title={`Ends ${new Date(raid.endsAt).toLocaleString(dateLocale())}`}>
              <CalendarClock size={13} aria-hidden="true" /> {leftText(raid.endsAt - now)} left
            </span>
          )}
          <button type="button" className="games-pill games-pill--button" onClick={onRules} title="What makes the boss rally">
            {anyLifeRule(raid.rules) ? 'What makes it rally' : 'Calm: it never rallies'}
          </button>
          <span className="games-pill" title="What fights for you">
            {powerName(raid.power)}
          </span>
          <button type="button" className="games-pill games-pill--button" onClick={onDifficulty} title="How hard">
            {difficultyOf(raid.difficulty).label}
          </button>
          {raid.ward && !raid.ended && (
            <span className="games-pill" data-tone="good" title="A ritual of 10 minutes or more (Calm’s signature)">
              <Sparkles size={12} aria-hidden="true" /> Next rally fails
            </span>
          )}
          {raid.traits && (
            <button type="button" className="games-pill games-pill--button" aria-expanded={traitsOpen} onClick={() => setTraitsOpen((o) => !o)} title="What your Temple gives you in this raid">
              Your traits
            </button>
          )}
          <button type="button" className="games-pill games-pill--button" onClick={onGear} title="What you wear, and your stash">
            <Shield size={12} aria-hidden="true" /> Gear
          </button>
        </div>
        {!raid.ended && (
          <button type="button" className="btn-modern-ghost games-status__leave" onClick={giveUp}>
            <LogOut size={14} /> Give up
          </button>
        )}
        {traitsOpen && raid.traits && (
          <div className="games-status__traits">
            <TraitsList traits={raid.traits} />
            <p className="t-footnote">Read from your Temple when this raid began, and kept for it.</p>
          </div>
        )}
      </header>

      <section className="games-place surface-card" data-replay={replay.playing ? '' : undefined}>
        {replay.playing ? (
          <ReplayStage replay={replay} shakeRoot={root} />
        ) : raid.ended ? (
          <RaidEnded raid={raid} />
        ) : (
          <div className="games-fight">
            <div className="games-portrait games-raid__portrait">
              <EnemyArt enemy={raid.boss} />
            </div>
            <div className="games-fight__body">
              <span className="t-footnote games-raid__kicker">
                <Crown size={12} aria-hidden="true" /> This week’s boss
              </span>
              <h2 className="t-title2">{boss.name}</h2>
              <StageBar value={raid.hp} max={raid.maxHp} tone="enemy" label="Its health" />
              {weak && <WeaknessLine weak={weak} />}
              <p className="t-subheadline">
                To bring it down by {new Date(raid.endsAt).toLocaleDateString(dateLocale(), { weekday: 'long' })}: about {need.perDay.toLocaleString()} a day, {dayShare(need.perDay, raid.pace)} of {powerName(raid.power).toLowerCase()}.
              </p>
              <dl className="games-score games-raid__facts">
                <div>
                  <dt>You hit</dt>
                  <dd className="tabular">{raid.stats.damage.toLocaleString()}</dd>
                </div>
                <div>
                  <dt>It rallied</dt>
                  <dd className="tabular">{raid.stats.healed ? `+${raid.stats.healed.toLocaleString()}` : '0'}</dd>
                </div>
                <div>
                  <dt>Good days</dt>
                  <dd className="tabular">{raid.stats.goodDays}</dd>
                </div>
                <div>
                  <dt>A win pays</dt>
                  <dd className="tabular">{reward.gold} gold</dd>
                </div>
              </dl>
              <p className="t-footnote">
                {powerSays(raid.power)} {anyLifeRule(raid.rules) ? 'Each miss of your rules makes it rally; a day with nothing missed is a bonus hit.' : 'Nothing makes it rally.'} Started{' '}
                {new Date(raid.startedAt).toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'short' })}.
              </p>
            </div>
          </div>
        )}
      </section>

      <section className="games-log surface-card" aria-label="What happened">
        <span className="t-headline">What happened</span>
        <ol ref={logEnd}>
          {raid.log.map((l, i) => (
            <li key={`${l.at}-${i}`} data-tone={l.tone}>
              <span className="t-caption tabular">{timeText(l.at)}</span> {l.text}
            </li>
          ))}
        </ol>
      </section>
      {found.length > 0 && (
        <section className="games-log surface-card" aria-label="Found in this raid">
          <span className="t-headline">Found in this raid</span>
          <div className="games-found">
            {found.map((piece) => (
              <div key={piece.id}>
                <PieceTile piece={piece} onPick={onGear} />
                <button type="button" className="btn-modern-ghost" onClick={() => putOnGear(piece.id) && playSound(actionSound('gear-on'))}>
                  Put on
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};

const RaidEnded: React.FC<{ raid: Raid }> = ({ raid }) => {
  const won = raid.ended?.outcome === 'won';
  const boss = ENEMIES[raid.boss];
  const shares = raidReward(raid).shares;
  const nextBoss = ENEMIES[bossOfWeek(Date.now())];
  return (
    <div className="games-ended" data-outcome={raid.ended?.outcome}>
      <div className="games-portrait" data-beaten={won ? '' : undefined}>
        <EnemyArt enemy={raid.boss} moving={!won} />
      </div>
      <div className="games-fight__body">
        <h2 className="t-title2">{won ? `You brought down ${boss.name}` : `${boss.name} got away`}</h2>
        <p className="t-body">
          {won
            ? `Score ${raid.ended!.score.toLocaleString()}. You earned ${raid.ended!.gold} gold (${sharesText(shares)}).`
            : `You wore it down ${Math.round(wornDown(raid) * 100)}% in ${RAID_DAYS} days.${raid.ended!.gold ? ` You keep ${raid.ended!.gold} gold for it.` : ''}`}
        </p>
        <div className="games-row">
          <button type="button" className="btn-modern-primary" onClick={() => startTheRaid()}>
            <Swords size={15} /> Raid {nextBoss.name}
          </button>
          <button type="button" className="btn-modern-secondary" onClick={() => leaveRaid()}>
            Back to the games
          </button>
        </div>
      </div>
    </div>
  );
};
