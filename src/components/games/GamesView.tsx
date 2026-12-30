import React, { useEffect, useState } from 'react';
import { Bot, Coins, Crown, Flag, Ghost, Settings2, Shield, Swords, Trophy, Users } from 'lucide-react';
import { SegmentedControl } from '../ui/SegmentedControl';
import { useTemple } from '../../lib/temple/store';
import { useHealth } from '../../lib/temple/healthStore';
import { useMeals } from '../../lib/food/mealStore';
import { DIFFICULTIES, ENEMIES, difficultyOf } from '../../lib/games/enemies';
import type { GamesData } from '../../lib/games/data';
import { acceptSuggestion, chooseDifficulty, dismissSuggestion, lookAtEverything, saveSetup, startTheRace, startTheRaid } from '../../lib/games/play';
import { dayShare, paceOf, powerName, powerSays } from '../../lib/games/powers';
import { RACE_LENGTHS, raceGold, raceWords, type RaceLength } from '../../lib/games/race';
import { RAID_DAYS, RAID_GOLD, bossOfWeek, raidHp, raidWords } from '../../lib/games/raid';
import { changeGames, useGames } from '../../lib/games/store';
import { LIFE_RULES, PRESETS, anyLifeRule, presetOf, type StrikeRules } from '../../lib/games/strikeRules';
import { dayKey } from '../../lib/temple/days';
import { DIFFICULTY_OPTIONS, DifficultyDialog, PowerDialog, RulesDialog, type GameKind } from './GameDialogs';
import { SoundToggle } from './SoundToggle';
import { RaceView } from './RaceView';
import { RaidView } from './RaidView';
import { Invitations, TogetherCard, TogetherRace, TogetherRaid } from './TogetherViews';
import { onGamesTabRequest, readGamesTab, saveGamesTab } from '../../lib/games/tab';
import { useTogether } from '../../lib/games/togetherStore';
import { TraitsCard, WeaknessLine } from './Traits';
import { GearDialog } from './GearDialog';
import { PLACES } from '../../lib/games/gear/defs';
import { raidWeakness } from '../../lib/games/traits';
import '../crm/crm.css';
import '../academy/flashcards.css';
import './games.css';

const rulesSummary = (rules: StrikeRules): string => {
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
};

const TABS: { value: GameKind; label: string }[] = [
  { value: 'raid', label: 'Boss Raid' },
  { value: 'race', label: 'Foot Race' },
];

const gameTitle = (game: GameKind, data: GamesData) => {
  if (game === 'raid') return data.raid ? `Boss Raid: ${ENEMIES[data.raid.boss].name}` : 'Boss Raid';
  return data.race ? `Foot Race: ${RACE_LENGTHS.find((l) => l.id === data.race!.length)?.label.toLowerCase()}` : 'Foot Race';
};

/**
 * The Academy's games: the Boss Raid and the Foot Race, both powered by what the person does in LiferOS, each in its
 * own tab and both can be played at once. Brings the open games up to now whenever what they read changes (the
 * Temple, health, food); nothing runs while they're off screen.
 */
export const AcademyGames: React.FC<{ switcher: React.ReactNode }> = ({ switcher }) => {
  const data = useGames();
  const ready = useTemple((s) => s.status === 'ready');
  const days = useTemple((s) => s.days);
  const items = useTemple((s) => s.items);
  const journal = useTemple((s) => s.journal);
  const health = useHealth((s) => s.days);
  const meals = useMeals((s) => s.meals);
  const [tab, setTabState] = useState<GameKind>(readGamesTab);
  const together = useTogether();
  const [alone, setAlone] = useState<Record<GameKind, boolean>>({ raid: false, race: false });
  const [powerOpen, setPowerOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [difficultyOpen, setDifficultyOpen] = useState(false);
  const [gearOpen, setGearOpen] = useState(false);
  const { raid, race } = data;
  const raidOpen = Boolean(raid && !raid.ended);
  const raceOpen = Boolean(race && !race.ended);
  // What happened while the person was away plays before an ended game's last screen.
  const raidReplay = Boolean(raid && raid.feed.some((e) => e.seq > raid.seenSeq));
  const raceReplay = Boolean(race && race.feed.some((e) => e.seq > race.seenSeq));

  const setTab = (t: GameKind) => {
    setTabState(t);
    saveGamesTab(t);
  };
  useEffect(() => onGamesTabRequest(setTabState), []);
  // Invitations waiting, and games together under way, per tab.
  const invited = (kind: GameKind) => together.rooms.some((r) => r.kind === kind && together.me !== null && r.invitedIds.includes(together.me) && r.data.startedAt === undefined);
  const withOthers = (kind: GameKind) => Boolean(data.together[kind]);

  useEffect(() => {
    if (!ready || !(raidOpen || raceOpen)) return;
    lookAtEverything();
  }, [ready, raidOpen, raceOpen, days, items, journal, health, meals]);

  useEffect(() => {
    const seen = () => document.visibilityState === 'visible' && lookAtEverything();
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, []);

  const openFor: Record<GameKind, boolean> = { raid: raidOpen, race: raceOpen };
  const openGame = tab === 'raid' ? (raidOpen ? raid : null) : raceOpen ? race : null;
  const openNames = [raidOpen && 'your raid', raceOpen && 'your race'].filter(Boolean) as string[];
  const firstOpen = (raidOpen ? raid : race)!;
  // The rules dialog starts from the open game on screen (or any open one) and can apply to every open game.
  const current = openNames.length ? { rules: (openGame ?? firstOpen).rules, label: openNames.join(' and ') } : null;
  const news = (game: GameKind) => (game === 'raid' ? raidReplay : raceReplay) || invited(game);
  const dot = (game: GameKind) => news(game) || openFor[game] || withOthers(game);

  return (
    <div className="wing-content-clean cards-wing games">
      <header className="cards-banner">
        <div className="cards-banner__who">
          <span className="cards-banner__icon games-banner__icon" aria-hidden="true">
            <Swords size={16} />
          </span>
          <div>
            <div className="cards-banner__title">{gameTitle(tab, data)}</div>
            <div className="cards-banner__sub">{openGame ? `Powered by ${powerName(openGame.power).toLowerCase()}` : 'What you do in LiferOS fights for you.'}</div>
          </div>
        </div>
        <div className="games-banner__right">
          <SoundToggle />
          {switcher}
        </div>
      </header>

      <div className="games-tabs">
        <SegmentedControl
          ariaLabel="Which game"
          value={tab}
          onChange={setTab}
          options={TABS.map((t) => ({
            ...t,
            badge: dot(t.value) ? <span className="games-tabs__dot" data-new={news(t.value) ? '' : undefined} aria-label={news(t.value) ? 'Something happened' : 'Under way'} /> : undefined,
          }))}
        />
      </div>

      {!ready && <p className="cards-empty">Opening your Temple…</p>}

      {ready && data.suggestion && (
        <div className="games-suggestion surface-card">
          <Bot size={16} aria-hidden="true" />
          <div>
            <strong>{data.suggestion.by} suggests what should hurt you.</strong> {data.suggestion.why} <span className="t-footnote">{rulesSummary(data.suggestion.rules)}</span>
          </div>
          <div className="games-row">
            <button type="button" className="btn-modern-primary" onClick={() => acceptSuggestion(Boolean(current))}>
              Accept
            </button>
            <button type="button" className="btn-modern-ghost" onClick={() => setRulesOpen(true)}>
              See it
            </button>
            <button type="button" className="btn-modern-ghost" onClick={() => dismissSuggestion()}>
              Not now
            </button>
          </div>
        </div>
      )}

      {ready && <Invitations kind={tab} data={data} />}

      {ready && withOthers(tab) && Boolean(tab === 'raid' ? raid : race) && (
        <div className="games-tabs games-tabs--who">
          <SegmentedControl
            size="small"
            ariaLabel="Which game"
            value={alone[tab] ? 'alone' : 'together'}
            onChange={(v) => setAlone((a) => ({ ...a, [tab]: v === 'alone' }))}
            options={[
              { value: 'together', label: 'Together' },
              { value: 'alone', label: 'Alone' },
            ]}
          />
        </div>
      )}

      {ready && tab === 'raid' && (
        <>
          {withOthers('raid') && (!raid || !alone.raid) && <TogetherRaid data={data} />}
          {raid && (raidOpen || raidReplay || raid.ended) && (!withOthers('raid') || alone.raid) && <RaidView data={data} raid={raid} onRules={() => setRulesOpen(true)} onDifficulty={() => setDifficultyOpen(true)} onGear={() => setGearOpen(true)} />}
          {!raid && (
            <Lobby game="raid" data={data} onPower={() => setPowerOpen(true)} onRules={() => setRulesOpen(true)} onGear={() => setGearOpen(true)}>
              <RaidCard data={data} />
              {!withOthers('raid') && <TogetherCard kind="raid" data={data} />}
            </Lobby>
          )}
          {raid && !withOthers('raid') && <TogetherOffer kind="raid" data={data} />}
        </>
      )}

      {ready && tab === 'race' && (
        <>
          {withOthers('race') && (!race || !alone.race) && <TogetherRace data={data} />}
          {race && (raceOpen || raceReplay || race.ended) && (!withOthers('race') || alone.race) && <RaceView data={data} race={race} onRules={() => setRulesOpen(true)} onDifficulty={() => setDifficultyOpen(true)} />}
          {!race && (
            <Lobby game="race" data={data} onPower={() => setPowerOpen(true)} onRules={() => setRulesOpen(true)}>
              <RaceCard data={data} />
              {!withOthers('race') && <TogetherCard kind="race" data={data} />}
            </Lobby>
          )}
          {race && !withOthers('race') && <TogetherOffer kind="race" data={data} />}
        </>
      )}

      <DifficultyDialog
        open={difficultyOpen}
        game={tab}
        level={openGame ? openGame.difficulty : data.setup.difficulty}
        playing={openGame}
        onClose={() => setDifficultyOpen(false)}
        onSave={(level) => {
          chooseDifficulty(level, openGame ? tab : null);
          setDifficultyOpen(false);
        }}
      />
      <PowerDialog
        open={powerOpen}
        power={data.setup.power}
        gameOpen={Boolean(current)}
        onClose={() => setPowerOpen(false)}
        onSave={(power) => {
          changeGames((d) => ({ ...d, setup: { ...d.setup, power } }));
          setPowerOpen(false);
        }}
      />
      <GearDialog open={gearOpen} data={data} onClose={() => setGearOpen(false)} />
      <RulesDialog
        open={rulesOpen}
        setup={data.setup}
        current={current}
        suggestion={data.suggestion}
        onClose={() => setRulesOpen(false)}
        onSave={(rules, forOpen) => {
          saveSetup({ ...data.setup, rules }, forOpen);
          if (data.suggestion && JSON.stringify(data.suggestion.rules) === JSON.stringify(rules)) dismissSuggestion();
          setRulesOpen(false);
        }}
      />
    </div>
  );
};

// ---- The lobby ---------------------------------------------------------------------------------------------

/** A game's cards, then the setup both games share, the wallet and the best games. */
const Lobby: React.FC<{ game: GameKind; data: GamesData; onPower: () => void; onRules: () => void; onGear?: () => void; children: React.ReactNode }> = ({ game, data, onPower, onRules, onGear, children }) => {
  return (
    <div className="games-lobby">
      {children}

      <section className="surface-card games-setup" aria-label="Your setup">
        <div className="games-setup__row">
          <div>
            <span className="t-headline">What fights for you</span>
            <p className="t-subheadline">
              {powerName(data.setup.power)}. {powerSays(data.setup.power)}
            </p>
          </div>
          <button type="button" className="btn-modern-secondary" onClick={onPower}>
            Change
          </button>
        </div>
        <div className="games-setup__row">
          <div>
            <span className="t-headline">What hurts you</span>
            <p className="t-subheadline">
              {anyLifeRule(data.setup.rules) ? rulesSummary(data.setup.rules) : 'Calm: nothing you miss costs you.'}
            </p>
          </div>
          <button type="button" className="btn-modern-secondary" onClick={onRules}>
            <Settings2 size={14} /> Change
          </button>
        </div>
        <div className="games-setup__row">
          <div>
            <span className="t-headline">How hard</span>
            <p className="t-subheadline">
              {game === 'raid' ? raidWords(data.setup.difficulty) : raceWords(data.setup.difficulty)}
            </p>
          </div>
          <SegmentedControl
            size="small"
            ariaLabel="How hard"
            value={data.setup.difficulty}
            onChange={(difficulty) => changeGames((d) => ({ ...d, setup: { ...d.setup, difficulty } }))}
            options={DIFFICULTY_OPTIONS}
          />
        </div>
      </section>

      {game === 'raid' && <TraitsCard />}

      <aside className="games-side">
        <section className="surface-card games-wallet">
          <span className="t-headline">
            <Coins size={14} aria-hidden="true" /> <span className="tabular">{data.gold}</span> gold
          </span>
          <p className="t-footnote">Gold is for the games only: raids and races pay it, and it mends your gear.</p>
          {onGear && (
            <button type="button" className="btn-modern-secondary games-wallet__gear" onClick={onGear}>
              <Shield size={14} /> Your gear
              <span className="t-caption tabular">
                {' '}
                · {PLACES.filter((p) => data.gear.worn[p]).length} worn, {data.gear.stash.length} in the stash
              </span>
            </button>
          )}
        </section>
        <section className="surface-card games-best">
          <span className="t-headline">
            <Trophy size={14} aria-hidden="true" /> Your best games
          </span>
          {data.best.length ? (
            <table>
              <thead>
                <tr>
                  <th scope="col">Game</th>
                  <th scope="col">How</th>
                  <th scope="col" className="num">
                    Score
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.best.map((b) => (
                  <tr key={`${b.at}-${b.game}`} data-outcome={b.outcome}>
                    <td>
                      {b.game === 'raid' ? `${b.name} raid` : b.name}
                      {b.party ? <span className="t-caption"> · {b.party} together</span> : null}
                      <span className="t-caption">
                        {b.outcome === 'won' ? ` · won in ${b.hours < 48 ? `${b.hours} h` : `${Math.round(b.hours / 24)} days`}` : b.outcome === 'escaped' ? ' · got away' : ' · lost'}
                      </span>
                    </td>
                    <td className="t-footnote">
                      {b.mix ?? DIFFICULTIES.find((d) => d.id === b.difficulty)?.label} · {b.power}
                    </td>
                    <td className="num tabular">{b.outcome === 'won' ? b.score.toLocaleString() : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="t-footnote">Finished games show here, best first.</p>
          )}
        </section>
      </aside>
    </div>
  );
};

/** While a game alone is on: setting one up with people too. */
const TogetherOffer: React.FC<{ kind: GameKind; data: GamesData }> = ({ kind, data }) => {
  const [open, setOpen] = useState(false);
  return open ? (
    <TogetherCard kind={kind} data={data} />
  ) : (
    <div className="games-row games-together__offer">
      <button type="button" className="btn-modern-ghost" onClick={() => setOpen(true)}>
        <Users size={14} /> {kind === 'raid' ? 'Set up a raid with people too' : 'Set up a race with people too'}
      </button>
    </div>
  );
};

/** This week's boss, sized to the person's week, and what a win pays. */
const RaidCard: React.FC<{ data: GamesData }> = ({ data }) => {
  const days = useTemple((s) => s.days);
  const now = Date.now();
  const boss = ENEMIES[bossOfWeek(now)];
  const pace = paceOf(days, data.setup.power, dayKey(new Date(now)));
  const hp = raidHp(pace, data.setup.difficulty);
  return (
    <div className="games-quests">
      <article className="surface-card games-quest games-mode" data-mode="raid">
        <img className="games-quest__picture" src={boss.picture} alt="" loading="lazy" />
        <div className="games-quest__body">
          <span className="t-footnote">
            <Crown size={12} aria-hidden="true" /> This week’s boss
          </span>
          <h2 className="t-title2">{boss.name}</h2>
          <WeaknessLine weak={raidWeakness(now)} />
          <p className="t-subheadline">
            One big boss and {RAID_DAYS} days to bring it down. Its health is {hp.toLocaleString()}: {dayShare(hp, pace)} of {powerName(data.setup.power).toLowerCase()}. Your misses make it rally; a day with nothing missed is a bonus hit.
          </p>
          <p className="t-footnote">
            {raidWords(data.setup.difficulty)} A win at {difficultyOf(data.setup.difficulty).label} pays {RAID_GOLD[data.setup.difficulty]} gold; if it gets away, you keep some for what you wore down.
          </p>
          <button type="button" className="btn-modern-primary" onClick={() => startTheRaid()}>
            <Swords size={15} /> Start the raid
          </button>
        </div>
      </article>
    </div>
  );
};

/** The race against last week's you, in three lengths. */
const RaceCard: React.FC<{ data: GamesData }> = ({ data }) => (
  <div className="games-quests games-races">
    {RACE_LENGTHS.map((l) => (
      <article key={l.id} className="surface-card games-quest games-mode" data-mode="race">
        <div className="games-mode__icon" aria-hidden="true">
          {l.id === 'week' ? <Flag size={22} /> : <Ghost size={22} />}
        </div>
        <div className="games-quest__body">
          <h2 className="t-title2">{l.label}</h2>
          <p className="t-subheadline">{l.says} Your ghost runs what you did then, at the same times of day; the track is your usual {l.days === 1 ? 'day' : `${l.days} days`}.</p>
          <p className="t-footnote">A win pays {raceGold(data.setup.difficulty, l.id as RaceLength)} gold at {difficultyOf(data.setup.difficulty).label}.</p>
          <button type="button" className="btn-modern-primary" onClick={() => startTheRace(l.id)}>
            <Flag size={15} /> Start the race
          </button>
        </div>
      </article>
    ))}
    <p className="t-footnote games-races__note">
      Items come by place: behind, Overdrive, Portal and Lasso; ahead, Treadmill, Snare, Shield and a gold coin. With nothing from last week to race, you race a pacer.
    </p>
  </div>
);
