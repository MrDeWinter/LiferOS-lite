import React, { useMemo, useState } from 'react';
import { BookOpen, Brain, GraduationCap, Layers, Timer } from 'lucide-react';
import { useTemple } from '../../lib/temple/store';
import { addDays, dateOf, dayKey } from '../../lib/temple/days';
import { lifetimeXp } from '../../lib/temple/record';
import { attributeColor, attributeOfSub, levelOf, subOf, type SubKey } from '../../lib/temple/attributes';
import { duration } from '../../lib/temple/computer';
import { dateLocale, weekStartDay } from '../../lib/region';
import { learningBars, learningDays, learningStreak, learningTotals, type LearningBar, type LearningDay } from '../../lib/temple/learningView';
import { ChartCard, ColumnChart, StackedColumnChart, type StackedColumn, type Tip } from '../crm/DashboardCharts';
import { SegmentedControl } from '../ui/SegmentedControl';
import { AttributeIcon } from '../temple/AttributeIcon';
import '../crm/crm.css';
import './flashcards.css';
import './learning.css';

/**
 * The Academy's Learning view (in place of its coding puzzles): the person's time in
 * learning apps, reading and focused work, and their flashcard reviews, as the Temple counted them, over 4 weeks day by
 * day or 12 weeks week by week; with the levels they grow. The numbers are `learningView.ts`; the charts are the CRM
 * dashboard's (colours checked for colour-blind readers, a tooltip on hover and focus, a table view on every card).
 */

type Period = 'days' | 'weeks';

/** The three kinds of time, bottom first, in the charts' fixed colour order. */
const SERIES = [
  { key: 'learning', label: 'Learning apps', color: 'var(--chart-1)' },
  { key: 'reading', label: 'Reading', color: 'var(--chart-2)' },
  { key: 'focus', label: 'Focus', color: 'var(--chart-3)' },
] as const;

const LEVELS: { sub: SubKey; from: string }[] = [
  { sub: 'knowledge.academy', from: 'Learning apps on your phone, noticed by LiferCompanion' },
  { sub: 'knowledge.reading', from: 'Reading on your phone or another device, and during focus sessions' },
  { sub: 'knowledge.remembering', from: 'Flashcards you review here' },
  { sub: 'dexterity.focus', from: 'Focus sessions on your computer (the clock in the top bar)' },
];

const minutesText = (m: number) => (m > 0 ? duration(m) : '0 min');
const shortDate = (day: string) => dateOf(day).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' });
const longDate = (day: string) => dateOf(day).toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short' });
const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

function barTitle(bar: LearningBar, period: Period, today: string): string {
  if (period === 'days') return bar.day === today ? `Today, ${longDate(bar.day)}` : longDate(bar.day);
  return `Week of ${shortDate(bar.day)}${bar.through === today ? ' (so far)' : ''}`;
}

function timeLines(bar: LearningDay): string[] {
  const lines = [`Learning apps: ${minutesText(bar.learning)}`];
  lines.push(`Reading: ${minutesText(bar.reading)}${bar.readingComputer > 0 && bar.readingComputer < bar.reading ? ` (${duration(bar.readingComputer)} on a computer)` : ''}`);
  lines.push(`Focus: ${minutesText(bar.focus)}${bar.deep ? ` · ${plural(bar.deep, 'Deep focus session', 'Deep focus sessions')} kept clear` : ''}`);
  lines.push(`In all: ${minutesText(bar.learning + bar.reading + bar.focus)}`);
  return lines;
}

export const LearningView: React.FC<{ switcher: React.ReactNode }> = ({ switcher }) => {
  const days = useTemple((s) => s.days);
  const totals = useTemple((s) => s.totals);
  const ready = useTemple((s) => s.status === 'ready');
  const [period, setPeriod] = useState<Period>('days');
  const today = dayKey();
  const weekStart = weekStartDay();

  const view = useMemo(() => {
    // 4 weeks: the last 28 days. 12 weeks: this week and the 11 before it (the record keeps 100 days).
    const thisWeek = addDays(today, -((dateOf(today).getDay() - weekStart + 7) % 7));
    const from = period === 'days' ? addDays(today, -27) : addDays(thisWeek, -77);
    const list = learningDays(days, from, today);
    const bars = learningBars(list, period === 'days' ? 'day' : 'week', weekStart);
    const lastWeek = learningTotals(learningDays(days, addDays(thisWeek, -7), addDays(thisWeek, -1)));
    const nowWeek = learningTotals(learningDays(days, thisWeek, today));
    return { list, bars, total: learningTotals(list), lastWeek, nowWeek, streak: learningStreak(learningDays(days, addDays(today, -99), today)) };
  }, [days, today, period, weekStart]);

  const xp = useMemo(() => lifetimeXp(totals, days), [totals, days]);
  const { bars, total, lastWeek, nowWeek, streak } = view;
  const anyTime = total.learning + total.reading + total.focus > 0;
  const periodWords = period === 'days' ? 'the last 4 weeks' : 'the last 12 weeks';
  const labelAt = (i: number) => (period === 'days' ? (bars.length - 1 - i) % 7 === 0 : (bars.length - 1 - i) % 2 === 0);

  const stacked: StackedColumn[] = bars.map((bar) => ({
    key: bar.day,
    label: shortDate(bar.day),
    values: [bar.learning, bar.reading, bar.focus],
  }));
  const barByKey = new Map(bars.map((bar) => [bar.day, bar]));
  const timeTip = (item: StackedColumn): Tip => {
    const bar = barByKey.get(item.key)!;
    return { title: barTitle(bar, period, today), lines: timeLines(bar) };
  };

  const tiles = [
    { key: 'learning', label: 'Learning apps', icon: <GraduationCap size={13} />, color: SERIES[0].color, value: minutesText(total.learning), now: minutesText(nowWeek.learning), before: minutesText(lastWeek.learning) },
    { key: 'reading', label: 'Reading', icon: <BookOpen size={13} />, color: SERIES[1].color, value: minutesText(total.reading), now: minutesText(nowWeek.reading), before: minutesText(lastWeek.reading) },
    { key: 'focus', label: 'Focus', icon: <Timer size={13} />, color: SERIES[2].color, value: minutesText(total.focus), now: minutesText(nowWeek.focus), before: minutesText(lastWeek.focus) },
    { key: 'cards', label: 'Flashcards reviewed', icon: <Layers size={13} />, color: '', value: total.cards.toLocaleString(), now: nowWeek.cards.toLocaleString(), before: lastWeek.cards.toLocaleString() },
  ];

  return (
    <div className="wing-content-clean cards-wing learning-view">
      <header className="cards-banner">
        <div className="cards-banner__who">
          <span className="cards-banner__icon" aria-hidden="true">
            <Brain size={16} />
          </span>
          <div>
            <div className="cards-banner__title">Learning</div>
            <div className="cards-banner__sub">Your time in learning apps, reading and focused work, and your flashcards, as the Temple counted them.</div>
          </div>
        </div>
        {switcher}
      </header>

      {!ready ? (
        <p className="cards-empty">Opening your learning…</p>
      ) : (
        <div className="crm-dash learning-view__body">
          <div className="learning-view__bar">
            <p className="learning-view__summary">
              {total.activeDays
                ? `${plural(total.activeDays, 'day', 'days')} with learning in ${periodWords}${streak > 1 ? ` · ${plural(streak, 'day', 'days')} in a row` : ''}`
                : `Nothing counted in ${periodWords} yet`}
            </p>
            <SegmentedControl
              size="small"
              ariaLabel="How far back"
              value={period}
              onChange={setPeriod}
              options={[
                { value: 'days', label: '4 weeks' },
                { value: 'weeks', label: '12 weeks' },
              ]}
            />
          </div>

          <div className="learning-view__tiles">
            {tiles.map((tile) => (
              <div key={tile.key} className="crm-dash__tile">
                <span className="crm-dash__tile-label learning-view__tile-label">
                  {tile.color && <span className="learning-view__swatch" style={{ background: tile.color }} aria-hidden="true" />}
                  {tile.icon}
                  {tile.label}
                </span>
                <span className="crm-dash__tile-value">{tile.value}</span>
                <span className="crm-dash__tile-detail">
                  This week {tile.now} · last week {tile.before}
                </span>
              </div>
            ))}
          </div>

          <div className="crm-dash__grid">
            <ChartCard
              wide
              title={period === 'days' ? 'Time each day' : 'Time each week'}
              subtitle={`Learning apps, reading and focus in ${periodWords}`}
              legend={SERIES.map((s) => ({ label: s.label, color: s.color }))}
              empty={
                anyTime
                  ? null
                  : 'Nothing yet. Learning apps on your phone and Reading in LiferCompanion count here, and so do focus sessions on your computer.'
              }
              table={{
                columns: [period === 'days' ? 'Day' : 'Week of', 'Learning apps', 'Reading', 'Focus', 'In all'],
                rows: [...bars].reverse().map((bar) => [
                  period === 'days' ? longDate(bar.day) : `${shortDate(bar.day)}${bar.through === today ? ' (so far)' : ''}`,
                  minutesText(bar.learning),
                  minutesText(bar.reading),
                  minutesText(bar.focus),
                  minutesText(bar.learning + bar.reading + bar.focus),
                ]),
              }}
              footnote="Deep focus sessions are part of focus time; the tooltip says how many were kept clear."
            >
              <StackedColumnChart
                items={stacked}
                series={SERIES.map((s) => ({ label: s.label, color: s.color }))}
                axisLabel={(m) => (m === 0 ? '0' : m >= 60 && m % 60 === 0 ? `${m / 60} h` : `${m} min`)}
                tip={timeTip}
                ariaLabel={`Minutes of learning apps, reading and focus ${period === 'days' ? 'each day' : 'each week'}`}
                labelAt={labelAt}
              />
            </ChartCard>

            <ChartCard
              title="Flashcards reviewed"
              subtitle={`Reviews ${period === 'days' ? 'each day' : 'each week'}`}
              empty={total.cards ? null : 'No reviews in this time. Flashcards are the Academy’s second view.'}
              table={{
                columns: [period === 'days' ? 'Day' : 'Week of', 'Reviews'],
                rows: [...bars].reverse().map((bar) => [period === 'days' ? longDate(bar.day) : shortDate(bar.day), bar.cards.toLocaleString()]),
              }}
            >
              <ColumnChart
                items={bars.map((bar) => ({ key: bar.day, label: shortDate(bar.day), value: bar.cards }))}
                color="var(--text-secondary)"
                integer
                axisLabel={(v) => v.toLocaleString()}
                tip={(item) => ({ title: barTitle(barByKey.get(item.key)!, period, today), lines: [plural(item.value, 'review', 'reviews')] })}
                ariaLabel={`Flashcards reviewed ${period === 'days' ? 'each day' : 'each week'}`}
                labelAt={(i) => (period === 'days' ? (bars.length - 1 - i) % 7 === 0 : (bars.length - 1 - i) % 3 === 0)}
              />
            </ChartCard>

            <section className="crm-dash__card" aria-label="Your levels">
              <header className="crm-dash__card-head">
                <div className="crm-dash__card-titles">
                  <h3 className="crm-dash__card-title">Your levels</h3>
                  <p className="crm-dash__card-sub">What this grows in the Temple, since you started</p>
                </div>
              </header>
              <ul className="learning-levels">
                {LEVELS.map(({ sub, from }) => {
                  const attribute = attributeOfSub(sub);
                  const level = levelOf(xp[sub] ?? 0);
                  const name = subOf(sub).label;
                  return (
                    <li key={sub} className="learning-levels__row">
                      <span className="learning-levels__icon" aria-hidden="true">
                        <AttributeIcon attribute={attribute} size={14} color={attributeColor(attribute)} />
                      </span>
                      <div className="learning-levels__text">
                        <div className="learning-levels__name">
                          {name} <span>Level {level.level}</span>
                        </div>
                        <div
                          className="learning-levels__track"
                          role="progressbar"
                          aria-label={`${name}: level ${level.level}`}
                          aria-valuemin={0}
                          aria-valuemax={level.need}
                          aria-valuenow={level.into}
                          aria-valuetext={`${level.into.toLocaleString()} of ${level.need.toLocaleString()} XP to level ${level.level + 1}`}
                        >
                          <span style={{ width: `${Math.round(level.share * 100)}%`, background: attributeColor(attribute) }} />
                        </div>
                        <div className="learning-levels__from">
                          {(level.need - level.into).toLocaleString()} XP to level {level.level + 1} · {from}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          </div>
        </div>
      )}
    </div>
  );
};
