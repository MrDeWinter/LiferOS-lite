import React, { useEffect, useRef, useState } from 'react';
import { onTempleOpen } from '../../lib/temple/open';
import { AlertTriangle, BarChart3, ChevronRight, Flame, Gem, Repeat, Sparkles, Table2, TrendingUp } from 'lucide-react';
import type { Person } from '../../lib/people';
import { daysIntoWeek, startOfWeek, weekdayNames } from '../../lib/region';
import { revealElements, useCountUp, useGSAP } from '../../lib/motion';
import { ATTRIBUTES, attributeColor, levelOf, type AttributeKey } from '../../lib/temple/attributes';
import { addDays, dayKey } from '../../lib/temple/days';
import { lastDays, lastWeeks, latestEntries, numbersOf, xpOnDay, xpStreak, type DayPoint } from '../../lib/temple/derive';
import { isDone, isDue } from '../../lib/temple/habits';
import { questProgress } from '../../lib/temple/quests';
import type { EveningReview, MorningPreview, TempleDeck, TempleGoal, TempleHabit, TempleQuest, TempleVice } from '../../lib/temple/record';
import { useTemple } from '../../lib/temple/store';
import { deckToday } from '../../lib/temple/cards';
import { SegmentedControl } from '../ui/SegmentedControl';
import { AttributeIcon } from '../temple/AttributeIcon';
import { ActivityCalendar, AttributeRadar, TemplePanel, TipHost, XpChart, XpTable } from '../temple/TempleCharts';
import { AttributeDetail } from '../temple/AttributeDetail';
import { HabitsPanel } from '../temple/HabitsPanel';
import { LatestPanel } from '../temple/LatestPanel';
import { QuestsSection } from '../temple/QuestsSection';
import { HabitDialog, QuestDialog } from '../temple/TempleDialogs';
import { TodayStrip } from '../temple/TodayStrip';
import { BodyView } from '../temple/BodyView';
import { TrainingView } from '../temple/TrainingView';
import { FoodView } from '../temple/FoodView';
import { ComputerPanel } from '../temple/ComputerPanel';
import { JournalView } from '../temple/JournalView';
import { GoalsView } from '../temple/GoalsView';
import { openAcademyView } from '../../lib/academyView';
import { EveningDialog, MorningDialog } from '../temple/ReviewDialogs';
import { longDate, monthName, plural, shortDate } from '../temple/format';
import '../temple/temple.css';

const WEEKS_SHOWN = 12;

type TempleTab = 'overview' | 'body' | 'food' | 'training' | 'journal' | 'goals';
const TAB_KEY = 'liferos.temple.tab';
const TABS: TempleTab[] = ['overview', 'body', 'food', 'training', 'journal', 'goals'];

/** The tab last open in this browser (a convenience; nothing depends on it). */
function savedTab(): TempleTab {
  try {
    const saved = localStorage.getItem(TAB_KEY) as TempleTab | null;
    return saved && TABS.includes(saved) ? saved : 'overview';
  } catch {
    return 'overview';
  }
}

/**
 * The Temple: your character sheet. A status window (your level and the five
 * attributes, each opening its own detail), how you're doing at a glance,
 * habits, what earned XP lately, XP over time and the days it came, and your
 * quests. The record behind it is lib/temple; its look is temple.css (neon on
 * glass over a night sky, scoped to this wing like Odin's own skin).
 */
export const TempleWing: React.FC<{ currentUser: Person }> = ({ currentUser: me }) => {
  const status = useTemple((s) => s.status);
  const problem = useTemple((s) => s.problem);
  const persistent = useTemple((s) => s.persistent);
  const days = useTemple((s) => s.days);
  const totals = useTemple((s) => s.totals);
  const items = useTemple((s) => s.items);
  const journal = useTemple((s) => s.journal);
  const cards = useTemple((s) => s.cards);

  const [tab, setTabState] = useState<TempleTab>(savedTab);
  // Opened on a tab from elsewhere (a notification about shoes, say).
  useEffect(() => onTempleOpen((o) => TABS.includes(o.tab) && setTabState(o.tab)), []);
  const setTab = (next: TempleTab) => {
    setTabState(next);
    try {
      localStorage.setItem(TAB_KEY, next);
    } catch {
      // Remembered for this visit only.
    }
  };
  const [morning, setMorning] = useState<{ day: string; draft?: Omit<MorningPreview, 'at'> } | null>(null);
  const [evening, setEvening] = useState<{ day: string; draft?: Omit<EveningReview, 'at'> } | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  // A tab's sections ease in when it opens (not on the first show: the wing's own entrance does that).
  const shownTab = useRef(tab);
  useGSAP(
    () => {
      if (shownTab.current === tab || !bodyRef.current) return;
      shownTab.current = tab;
      revealElements(Array.from(bodyRef.current.children), { y: 10, stagger: 0.04 });
    },
    { dependencies: [tab], scope: bodyRef, revertOnUpdate: true },
  );

  const [range, setRange] = useState<'days' | 'weeks'>('days');
  const [xpView, setXpView] = useState<'chart' | 'table'>('chart');
  const [detail, setDetail] = useState<AttributeKey | null>(null);
  const [questDialog, setQuestDialog] = useState<{ quest: TempleQuest | null } | null>(null);
  const [habitDialog, setHabitDialog] = useState<{ kind: 'habit' | 'vice'; item: TempleHabit | TempleVice | null } | null>(null);

  const today = dayKey();
  const thisWeek = dayKey(startOfWeek(new Date()));
  const numbers = numbersOf(days, totals);
  const character = numbers.character;
  const quests = items.filter((i): i is TempleQuest => i.kind === 'quest');
  const habits = items.filter((i): i is TempleHabit => i.kind === 'habit').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const vices = items.filter((i): i is TempleVice => i.kind === 'vice').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const goals = items.filter((i): i is TempleGoal => i.kind === 'goal');
  const decks = items.filter((i): i is TempleDeck => i.kind === 'deck').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const cardsDue = decks.reduce((n, d) => n + deckToday(d, cards).queue.length, 0);

  const earnedToday = xpOnDay(days[today]);
  const streak = xpStreak(days, today);
  const [lastWeek, nowWeek] = lastWeeks(days, 2, thisWeek);

  // This week so far against last week up to the same day (a week just begun isn't behind).
  const weekDelta = (() => {
    let lastByNow = 0;
    for (let d = 0; d <= daysIntoWeek(new Date()); d++) lastByNow += xpOnDay(days[addDays(lastWeek.key, d)]);
    if (lastByNow > 0) {
      const change = Math.round(((nowWeek.xp - lastByNow) / lastByNow) * 100);
      if (change === 0) return { text: 'Same as last week by now', up: false };
      return { text: `${Math.abs(change)}% ${change > 0 ? 'more' : 'less'} than last week by now`, up: change > 0 };
    }
    return { text: nowWeek.xp > 0 ? 'Last week had none by now' : 'Nothing yet this week', up: false };
  })();

  const dueToday = habits.filter((h) => isDue(h, today));
  const habitsDone = dueToday.filter((h) => isDone(h, today)).length;
  const questsOpen = quests.filter((q) => !q.suggested && !questProgress(q, days, today).done).length;
  const questsFinished = Object.values(days)
    .filter((d) => d.day >= addDays(today, -29))
    .reduce((n, d) => n + Object.values(d.entries).filter((e) => e.kind === 'quest-done').length, 0);

  // The character card's two facts: where you're strongest and what to work on.
  const ranked = [...ATTRIBUTES].sort((a, b) => numbers.attributes[b.key] - numbers.attributes[a.key]);
  const strongest = ranked[0];
  const weakest = ranked[ranked.length - 1];
  const anyXp = numbers.total > 0;

  const points = range === 'days' ? lastDays(days, 28, today) : lastWeeks(days, WEEKS_SHOWN, thisWeek);
  const pointLabel = (p: DayPoint) => shortDate(p.date);
  const pointTitle = (p: DayPoint) => (range === 'days' ? longDate(p.date) : `Week of ${shortDate(p.date)}`);
  const noXpYet = points.every((p) => p.xp === 0);

  return (
    <div className="citadel-wing temple">
      <div className="temple__sky" aria-hidden="true" />

      {tab !== 'overview' && (
        <header className="temple-glass temple-bar">
          <h2 className="temple-status__title temple-bar__title">The Temple</h2>
          <span className="person-avatar temple-bar__avatar" data-person={me.id}>
            {me.avatar}
          </span>
          <span className="temple-bar__level">
            <span className="tabular">Level {character.level}</span>
            <span className="temple-meter temple-meter--xp temple-bar__meter" role="progressbar" aria-label={`XP toward level ${character.level + 1}`} aria-valuemin={0} aria-valuemax={character.need} aria-valuenow={character.into}>
              <span style={{ width: `${character.share * 100}%` }} />
            </span>
          </span>
          <span className="temple-chip temple-chip--glow" data-on={earnedToday > 0 ? '' : undefined}>
            <Sparkles size={13} aria-hidden="true" />
            {earnedToday > 0 ? `+${earnedToday.toLocaleString()} XP today` : 'No XP yet today'}
          </span>
          <TempleTabs tab={tab} onTab={setTab} />
        </header>
      )}

      {tab === 'overview' && (
      <section className="temple-status" aria-label="Your character">
        <header className="temple-status__head">
          <div>
            <div className="temple-status__titles">
              <h2 className="temple-status__title">The Temple</h2>
              <span className="temple-chip temple-chip--glow" data-on={earnedToday > 0 ? '' : undefined}>
                <Sparkles size={13} aria-hidden="true" />
                {earnedToday > 0 ? `+${earnedToday.toLocaleString()} XP today` : 'No XP yet today'}
              </span>
            </div>
            <p className="temple-status__lede">
              Your real life, played as a game. What you do in LiferOS and in your day earns XP across five attributes. Open one to see what grows it.
            </p>
          </div>
          <TempleTabs tab={tab} onTab={setTab} />
        </header>

        {(status === 'error' || problem || !persistent) && (
          <p className="temple-problem" role="status">
            <AlertTriangle size={14} aria-hidden="true" />
            {status === 'error'
              ? `Your Temple couldn’t be opened: ${problem}`
              : problem
                ? `Not saved yet (it tries again by itself): ${problem}`
                : 'This browser keeps nothing for LiferOS, so your Temple lasts only until this tab closes.'}
          </p>
        )}

        <div className="temple-status__body">
          <div className="temple-glass temple-hero">
            <div className="temple-portrait">
              <svg className="temple-portrait__ring" viewBox="0 0 120 120" aria-hidden="true">
                <defs>
                  <linearGradient id="temple-ring" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" className="temple-portrait__stop-a" />
                    <stop offset="55%" className="temple-portrait__stop-b" />
                    <stop offset="100%" className="temple-portrait__stop-c" />
                  </linearGradient>
                </defs>
                <circle className="temple-portrait__track" cx="60" cy="60" r="54" />
                {character.share > 0 && (
                  <circle
                    className="temple-portrait__progress"
                    cx="60"
                    cy="60"
                    r="54"
                    stroke="url(#temple-ring)"
                    pathLength={100}
                    strokeDasharray={`${(character.share * 100).toFixed(2)} 100`}
                  />
                )}
              </svg>
              <span className="person-avatar temple-portrait__avatar" data-person={me.id}>
                {me.avatar}
              </span>
              <span className="temple-portrait__level">Level {character.level}</span>
            </div>
            <h3 className="temple-hero__name">{me.name}</h3>
            {(me.role || me.title) && <p className="temple-hero__title">{[me.role, me.title].filter(Boolean).join(' · ')}</p>}

            <dl className="temple-hero__facts">
              {anyXp ? (
                <>
                  <div>
                    <dt>Strongest</dt>
                    <dd>
                      <AttributeIcon attribute={strongest.key} size={13} /> {strongest.label}
                    </dd>
                  </div>
                  <div>
                    <dt>To work on</dt>
                    <dd>
                      <AttributeIcon attribute={weakest.key} size={13} /> {weakest.label}
                    </dd>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <dt>Earn XP</dt>
                    <dd>Work, quests, habits</dd>
                  </div>
                  <div>
                    <dt>Each attribute</dt>
                    <dd>Levels up on its own</dd>
                  </div>
                </>
              )}
            </dl>

            <div className="temple-xp">
              <div className="temple-xp__row">
                <span>XP</span>
                <span className="tabular">
                  {character.into.toLocaleString()} / {character.need.toLocaleString()}
                </span>
              </div>
              <div
                className="temple-meter temple-meter--xp"
                role="progressbar"
                aria-label={`XP toward level ${character.level + 1}`}
                aria-valuemin={0}
                aria-valuemax={character.need}
                aria-valuenow={character.into}
              >
                <span style={{ width: `${character.share * 100}%` }} />
              </div>
              <p className="temple-xp__left">
                {(character.need - character.into).toLocaleString()} XP to level {character.level + 1}
              </p>
            </div>
          </div>

          <TipHost>
            <AttributeRadar xp={numbers.attributes} onOpen={setDetail} />
          </TipHost>

          <ul className="temple-attrs" aria-label="Attributes">
            {ATTRIBUTES.map(a => {
              const level = levelOf(numbers.attributes[a.key]);
              return (
                <li key={a.key}>
                  <button type="button" className="temple-attr" style={{ '--attr': attributeColor(a.key) } as React.CSSProperties} onClick={() => setDetail(a.key)}>
                    <span className="temple-attr__icon">
                      <AttributeIcon attribute={a.key} size={16} />
                    </span>
                    <span className="temple-attr__text">
                      <span className="temple-attr__row">
                        <span className="temple-attr__name">{a.label}</span>
                        <span className="temple-attr__value tabular">
                          Lv {level.level}
                          <span>
                            {' '}
                            · {level.into.toLocaleString()} / {level.need.toLocaleString()}
                          </span>
                        </span>
                      </span>
                      <span
                        className="temple-meter temple-meter--attr"
                        role="progressbar"
                        aria-label={`${a.label}: XP toward level ${level.level + 1}`}
                        aria-valuemin={0}
                        aria-valuemax={level.need}
                        aria-valuenow={level.into}
                      >
                        <span style={{ width: `${level.share * 100}%` }} />
                      </span>
                      <span className="temple-attr__about">{a.about}</span>
                    </span>
                    <ChevronRight size={15} className="temple-attr__go" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </section>
      )}

      <div ref={bodyRef} className="temple-body">
      {tab === 'overview' && (
      <>
      {/* At a glance */}
      <section className="temple-tiles" aria-label="At a glance">
        <Tile
          icon={<Flame size={16} />}
          tone="amber"
          label="Streak"
          value={streak}
          unit={streak === 1 ? 'day' : 'days'}
          detail={streak > 0 ? (earnedToday > 0 ? 'Days in a row with XP' : 'Earn XP today to keep it going') : 'Earn XP on days in a row'}
        />
        <Tile icon={<TrendingUp size={16} />} tone="cyan" label="XP this week" value={nowWeek.xp} detail={weekDelta.text} detailTone={weekDelta.up ? 'up' : undefined} />
        <Tile
          icon={<Repeat size={16} />}
          tone="violet"
          label="Habits today"
          value={habitsDone}
          unit={`of ${dueToday.length}`}
          detail={habits.length ? (dueToday.length ? (habitsDone === dueToday.length ? 'All kept today' : `${dueToday.length - habitsDone} to go`) : 'None due today') : 'Add a habit below'}
        />
        <Tile
          icon={<Gem size={16} />}
          tone="pink"
          label="Quests done"
          value={questsFinished}
          unit="in 30 days"
          detail={quests.length ? `${plural(questsOpen, 'quest', 'quests')} open` : 'Add a quest below'}
        />
      </section>

      <TodayStrip
        day={days[today]}
        journal={journal[today]}
        cardsDue={cardsDue}
        hasDecks={decks.length > 0}
        onMorning={() => setMorning({ day: today })}
        onEvening={() => setEvening({ day: today })}
        onJournal={() => setTab('journal')}
        onCards={() => openAcademyView('cards')}
        onBody={() => setTab('body')}
      />

      {/* Habits, and what earned XP lately */}
      <div className="temple-row">
        <HabitsPanel
          habits={habits}
          vices={vices}
          today={today}
          thisWeek={thisWeek}
          onNew={(kind) => setHabitDialog({ kind, item: null })}
          onEdit={(item) => setHabitDialog({ kind: item.kind === 'habit' ? 'habit' : 'vice', item })}
        />
        <LatestPanel entries={latestEntries(days, 8)} today={today} />
      </div>

      {/* Focus sessions (from the clock in the top bar) and where their time went */}
      <ComputerPanel personId={me.id} />

      {/* XP over time and the days it came */}
      <div className="temple-row">
        <TemplePanel
          title="XP over time"
          subtitle={range === 'days' ? 'Each day of the last 4 weeks' : `Each of the last ${WEEKS_SHOWN} weeks`}
          controls={
            <div className="temple-panel__controls">
              <SegmentedControl
                size="small"
                ariaLabel="Show XP by"
                value={range}
                onChange={setRange}
                options={[
                  { value: 'days', label: '4 weeks' },
                  { value: 'weeks', label: '12 weeks' },
                ]}
              />
              {!noXpYet && (
                <SegmentedControl
                  size="small"
                  ariaLabel="Show XP over time as"
                  value={xpView}
                  onChange={setXpView}
                  options={[
                    { value: 'chart', label: <BarChart3 size={13} />, title: 'Chart' },
                    { value: 'table', label: <Table2 size={13} />, title: 'Table' },
                  ]}
                />
              )}
            </div>
          }
        >
          {noXpYet ? (
            <p className="temple-empty">Your XP shows up here, day by day.</p>
          ) : xpView === 'chart' ? (
            <XpChart points={points} label={pointLabel} title={pointTitle} ariaLabel={range === 'days' ? 'XP earned each day of the last 4 weeks' : `XP earned each of the last ${WEEKS_SHOWN} weeks`} />
          ) : (
            <XpTable points={points} label={pointTitle} />
          )}
        </TemplePanel>

        <TemplePanel title="Activity" subtitle="The days you earned XP">
          <ActivityCalendar
            xpOn={(day) => xpOnDay(days[day])}
            today={today}
            thisWeek={thisWeek}
            weeks={WEEKS_SHOWN}
            weekdays={weekdayNames('narrow')}
            dayLabel={longDate}
            monthLabel={monthName}
          />
        </TemplePanel>
      </div>

      <QuestsSection quests={quests} days={days} today={today} onNew={() => setQuestDialog({ quest: null })} onEdit={(quest) => setQuestDialog({ quest })} />
      </>
      )}

      {tab === 'body' && <BodyView />}
      {tab === 'food' && <FoodView />}
      {tab === 'training' && <TrainingView />}
      {tab === 'journal' && <JournalView onMorning={(day, draft) => setMorning({ day, draft })} onEvening={(day, draft) => setEvening({ day, draft })} />}
      {tab === 'goals' && <GoalsView goals={goals} quests={quests} days={days} today={today} />}
      </div>

      <MorningDialog day={morning?.day ?? null} draft={morning?.draft} onClose={() => setMorning(null)} />
      <EveningDialog day={evening?.day ?? null} draft={evening?.draft} onClose={() => setEvening(null)} />
      <AttributeDetail attribute={detail} onClose={() => setDetail(null)} xp={numbers.attributes} subs={numbers.subs} days={days} today={today} />
      <QuestDialog open={questDialog !== null} onOpenChange={(open) => !open && setQuestDialog(null)} quest={questDialog?.quest ?? null} />
      <HabitDialog open={habitDialog !== null} onOpenChange={(open) => !open && setHabitDialog(null)} kind={habitDialog?.kind ?? 'habit'} item={habitDialog?.item ?? null} />
    </div>
  );
};

/** The Temple's views: the overview, the body (health from the phone), food, training, the journal and goals (flashcards are the Academy's). */
const TempleTabs: React.FC<{ tab: TempleTab; onTab: (tab: TempleTab) => void }> = ({ tab, onTab }) => (
  <SegmentedControl
    className="temple-tabs"
    ariaLabel="The Temple’s views"
    value={tab}
    onChange={onTab}
    shape="capsule"
    options={[
      { value: 'overview', label: 'Overview' },
      { value: 'body', label: 'Body' },
      { value: 'food', label: 'Food' },
      { value: 'training', label: 'Training' },
      { value: 'journal', label: 'Journal' },
      { value: 'goals', label: 'Goals' },
    ]}
  />
);

interface TileProps {
  icon: React.ReactNode;
  tone: 'amber' | 'cyan' | 'violet' | 'pink';
  label: string;
  value: number;
  unit?: string;
  detail: string;
  detailTone?: 'up';
}

/** A stat tile: what it is, the number (gliding to new values), and a line of context. */
const Tile: React.FC<TileProps> = ({ icon, tone, label, value, unit, detail, detailTone }) => {
  const shown = useCountUp(value);
  return (
    <div className="temple-glass temple-tile" data-tone={tone}>
      <div className="temple-tile__head">
        <span className="temple-tile__label">{label}</span>
        <span className="temple-tile__icon" aria-hidden="true">
          {icon}
        </span>
      </div>
      <div className="temple-tile__value">
        {shown.toLocaleString()}
        {unit && <span className="temple-tile__unit"> {unit}</span>}
      </div>
      <p className="temple-tile__detail" data-tone={detailTone}>
        {detail}
      </p>
    </div>
  );
};
