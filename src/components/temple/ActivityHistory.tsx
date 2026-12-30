import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, ChevronDown, Table2 } from 'lucide-react';
import { SegmentedControl } from '../ui/SegmentedControl';
import { SelectInput } from '../crm/forms';
import { TemplePanel, useTip } from './TempleCharts';
import { sportIcon } from './ActivityPage';
import { dateLocale, weekStartDay, weekdayNames } from '../../lib/region';
import { dateOf, dayKey } from '../../lib/temple/days';
import { HR_ZONE_WORDS, zoneEdges, type Sport } from '../../lib/training/track';
import { MILE, SPORT_WORDS, distanceWords, durationWords, paceWords, speedWords } from '../../lib/training/activity';
import { athleteFor } from '../../lib/training/activityView';
import { updateHeat, useHeat, type HeatLine } from '../../lib/training/heatStore';
import { useSharing } from '../../lib/training/sharingStore';
import { usePeople } from '../../lib/people';
import { MEASURES, bestRecords, fitnessSeries, formWords, measureOf, sportRecords, totalOf, totalsBy, trainingLog, zonesByWeek, type Act, type Measure, type Period, type PeriodTotal } from '../../lib/training/history';

/**
 * Runs, walks, hikes and rides over time on the computer: the training log, totals by
 * week, month and year back to the first activity, best times and the biggest days, and fitness, fatigue and form
 * with time in heart-rate zones. Every chart has its table, a tooltip on hover and keyboard focus, one measure on one
 * scale, and the Temple's attribute colours (checked as a set for colour-blind readers). The phone's history draws the
 * same numbers (src/lib/companion/training.ts).
 */

type Look = 'chart' | 'table';
const LOOK_OPTIONS = [
  { value: 'chart' as const, label: <BarChart3 size={13} />, title: 'Chart' },
  { value: 'table' as const, label: <Table2 size={13} />, title: 'Table' },
];

function useWidth(ref: React.RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

/** Steps that read well as times: seconds, then whole minutes, then hours. */
const TIME_STEPS = [5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200];

/** Round steps covering lo…hi (lo may be under 0); `time`: in seconds, stepped as a clock reads. */
function niceTicks(lo: number, hi: number, time = false): number[] {
  const span = hi - lo;
  if (!(span > 0)) return lo === 0 && hi === 0 ? [0, 1] : [Math.min(0, lo), Math.max(0, hi) || 1];
  const rough = span / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = time ? (TIME_STEPS.find((s) => s >= rough) ?? Math.ceil(rough / 3600) * 3600) : ([1, 2, 2.5, 5, 10].find((m) => m * power >= rough) ?? 10) * power;
  const out: number[] = [];
  for (let v = Math.floor(lo / step) * step; v < hi + step - 1e-9; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}

const short = (day: string) => dateOf(day).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' });
const long = (day: string) => dateOf(day).toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const unitM = (unit: 'km' | 'mi') => (unit === 'mi' ? MILE : 1000);
/** "12 h 5 min", "45 min". */
export function hoursWords(seconds: number): string {
  const m = Math.round(seconds / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
}

// ---- Bars -----------------------------------------------------------------------------------------------------------------------

interface Bar {
  key: string;
  /** Each part, bottom up (one part: a plain bar). */
  parts: number[];
  label: string;
  title: string;
  lines: string[];
}

/** Bars by period, from a common baseline; several parts stack with a 2 px gap; rounded tops; hover and arrow keys. */
const BarsChart: React.FC<{ bars: Bar[]; ariaLabel: string; tick: (v: number) => string; partColour: (i: number) => { fill: string; opacity?: number }; height?: number; onPick?: (i: number) => void }> = ({ bars, ariaLabel, tick, partColour, height = 220, onPick }) => {
  const ref = useRef<HTMLDivElement>(null);
  const width = useWidth(ref);
  const { api } = useTip();
  const [active, setActive] = useState<number | null>(null);
  const n = bars.length;
  const totals = bars.map((b) => b.parts.reduce((s, v) => s + v, 0));
  const ticks = niceTicks(0, Math.max(...totals, 0));
  const top = ticks[ticks.length - 1] || 1;
  const m = { top: 12, right: 8, bottom: 26, left: 48 };
  const innerW = Math.max(0, width - m.left - m.right);
  const innerH = height - m.top - m.bottom;
  const slot = n ? innerW / n : innerW;
  const barW = Math.max(2, Math.min(36, slot - 2));
  const x = (i: number) => m.left + i * slot + (slot - barW) / 2;
  const y = (v: number) => m.top + innerH - (v / top) * innerH;
  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(innerW / 64))));
  const showAt = (i: number) => {
    setActive(i);
    const box = ref.current?.getBoundingClientRect();
    if (box) api.show(box.left + x(i) + barW / 2, box.top + y(totals[i]), { title: bars[i].title, lines: bars[i].lines });
  };
  const clear = () => {
    setActive(null);
    api.hide();
  };
  const focus = active ?? n - 1;
  // Other bars (weeks to months, another measure): nothing picked, no tooltip left from before.
  const shape = `${n}:${bars[0]?.key}:${bars[n - 1]?.key}:${totals.join(',')}`;
  useEffect(() => {
    setActive(null);
    api.hide();
  }, [shape, api]);
  const topRounded = (x0: number, y0: number, w: number, h: number) => {
    const r = Math.min(4, w / 2, h);
    return `M${x0},${y0 + h}V${y0 + r}Q${x0},${y0} ${x0 + r},${y0}H${x0 + w - r}Q${x0 + w},${y0} ${x0 + w},${y0 + r}V${y0 + h}Z`;
  };
  return (
    <div ref={ref} className="temple-chart activity-bars">
      {width > 0 && n > 0 && (
        <svg
          width={width}
          height={height}
          role="group"
          tabIndex={0}
          aria-label={`${ariaLabel}. Use the arrow keys to step through the ${n} bars.`}
          onFocus={() => showAt(focus)}
          onBlur={clear}
          onKeyDown={(e) => {
            const next = e.key === 'ArrowLeft' ? focus - 1 : e.key === 'ArrowRight' ? focus + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : null;
            if (e.key === 'Enter' && onPick) {
              onPick(focus);
              return;
            }
            if (next === null) return;
            e.preventDefault();
            showAt(Math.min(n - 1, Math.max(0, next)));
          }}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line className={t === 0 ? 'temple-chart__baseline' : 'temple-chart__grid'} x1={m.left} x2={m.left + innerW} y1={y(t)} y2={y(t)} />
              <text className="temple-chart__axis" x={m.left - 8} y={y(t)} textAnchor="end" dominantBaseline="middle">
                {tick(t)}
              </text>
            </g>
          ))}
          {bars.map((b, i) => {
            let base = 0;
            const last = b.parts.reduce((k, v, j) => (v > 0 ? j : k), -1);
            return (
              <g key={b.key} opacity={active === null || active === i ? 1 : 0.55}>
                {b.parts.map((v, j) => {
                  if (!(v > 0)) return null;
                  const y1 = y(base + v);
                  const y0 = y(base);
                  base += v;
                  // A 2 px gap of the panel between stacked parts.
                  const h = Math.max(0, y0 - y1 - (j === 0 ? 0 : 2));
                  const { fill, opacity } = partColour(j);
                  return j === last ? <path key={j} d={topRounded(x(i), y1, barW, h)} fill={fill} opacity={opacity} /> : <rect key={j} x={x(i)} y={y1} width={barW} height={h} fill={fill} opacity={opacity} />;
                })}
              </g>
            );
          })}
          {bars.map((b, i) =>
            (n - 1 - i) % every === 0 ? (
              <text key={b.key} className="temple-chart__axis" x={x(i) + barW / 2} y={height - 8} textAnchor={n > 1 && i === 0 ? 'start' : i === n - 1 && n > 1 ? 'end' : 'middle'}>
                {b.label}
              </text>
            ) : null,
          )}
          <rect
            x={m.left}
            y={m.top}
            width={innerW}
            height={innerH}
            fill="transparent"
            style={onPick ? { cursor: 'pointer' } : undefined}
            onPointerMove={(e) => {
              const box = ref.current?.getBoundingClientRect();
              if (box) showAt(Math.min(n - 1, Math.max(0, Math.floor((e.clientX - box.left - m.left) / slot))));
            }}
            onPointerLeave={clear}
            onClick={() => active !== null && onPick?.(active)}
          />
        </svg>
      )}
    </div>
  );
};

// ---- Lines ----------------------------------------------------------------------------------------------------------------------

interface Series {
  name: string;
  values: (number | undefined)[];
  colour: string;
}

/**
 * Lines over x (days, or any number), one scale; a legend when there are two, and each named at its end; a crosshair
 * with every series' value. `invert`: smaller is better and drawn higher (times).
 */
const LinesChart: React.FC<{ xs: number[]; series: Series[]; ariaLabel: string; xLabel: (i: number) => string; title: (i: number) => string; tick: (v: number) => string; value: (v: number) => string; height?: number; step?: boolean; invert?: boolean; zero?: boolean; dots?: boolean; time?: boolean }> = ({ xs, series, ariaLabel, xLabel, title, tick, value, height = 220, step, invert, zero, dots, time }) => {
  const ref = useRef<HTMLDivElement>(null);
  const width = useWidth(ref);
  const { api } = useTip();
  const [active, setActive] = useState<number | null>(null);
  const n = xs.length;
  const known = series.flatMap((s) => s.values.filter((v): v is number => v !== undefined));
  const lo0 = Math.min(...known, zero ? 0 : Infinity);
  const hi0 = Math.max(...known, zero ? 0 : -Infinity);
  const pad = invert ? (hi0 - lo0) * 0.1 || 5 : 0;
  const ticks = niceTicks(zero ? lo0 : lo0 - pad, hi0 + pad, time);
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const labels = series.length > 1;
  const m = { top: 12, right: labels ? 64 : 14, bottom: 26, left: 52 };
  const innerW = Math.max(0, width - m.left - m.right);
  const innerH = height - m.top - m.bottom;
  const x0 = xs[0] ?? 0;
  const x1 = xs[n - 1] ?? 1;
  const x = (i: number) => m.left + (n <= 1 || x1 === x0 ? innerW / 2 : ((xs[i] - x0) / (x1 - x0)) * innerW);
  const y = (v: number) => {
    const share = (v - lo) / Math.max(1e-9, hi - lo);
    return m.top + (invert ? share : 1 - share) * innerH;
  };
  const path = (values: (number | undefined)[]) => {
    let d = '';
    let prev: number | null = null;
    values.forEach((v, i) => {
      if (v === undefined) {
        prev = null;
        return;
      }
      if (prev === null) d += `M${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      else if (step) d += `H${x(i).toFixed(1)}V${y(v).toFixed(1)}`;
      else d += `L${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      prev = v;
    });
    if (step && prev !== null && n > 0) d += `H${(m.left + innerW).toFixed(1)}`;
    return d;
  };
  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(innerW / 80))));
  const showAt = (i: number) => {
    setActive(i);
    const box = ref.current?.getBoundingClientRect();
    const v = series.map((s) => s.values[i]).find((t) => t !== undefined) ?? lo;
    if (box) api.show(box.left + x(i), box.top + y(v), { title: title(i), lines: series.filter((s) => s.values[i] !== undefined).map((s) => (labels ? `${s.name}: ${value(s.values[i]!)}` : value(s.values[i]!))) });
  };
  const clear = () => {
    setActive(null);
    api.hide();
  };
  const focus = active ?? n - 1;
  const nearest = (px: number) => {
    let best = 0;
    for (let i = 1; i < n; i++) if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    return best;
  };
  return (
    <div ref={ref} className="temple-chart activity-lines">
      {labels && (
        <ul className="activity-legend" aria-label="What the lines are">
          {series.map((s) => (
            <li key={s.name}>
              <span className="activity-legend__swatch" style={{ background: s.colour }} aria-hidden="true" />
              {s.name}
            </li>
          ))}
        </ul>
      )}
      {width > 0 && n > 0 && (
        <svg
          width={width}
          height={height}
          role="group"
          tabIndex={0}
          aria-label={`${ariaLabel}. Use the arrow keys to step through the ${n} points.`}
          onFocus={() => showAt(focus)}
          onBlur={clear}
          onKeyDown={(e) => {
            const next = e.key === 'ArrowLeft' ? focus - 1 : e.key === 'ArrowRight' ? focus + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : null;
            if (next === null) return;
            e.preventDefault();
            showAt(Math.min(n - 1, Math.max(0, next)));
          }}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line className={t === 0 || (!zero && t === lo) ? 'temple-chart__baseline' : 'temple-chart__grid'} x1={m.left} x2={m.left + innerW} y1={y(t)} y2={y(t)} />
              <text className="temple-chart__axis" x={m.left - 8} y={y(t)} textAnchor="end" dominantBaseline="middle">
                {tick(t)}
              </text>
            </g>
          ))}
          {xs.map((_, i) =>
            (n - 1 - i) % every === 0 ? (
              <text key={i} className="temple-chart__axis" x={x(i)} y={height - 8} textAnchor={n > 1 && i === 0 ? 'start' : i === n - 1 && n > 1 ? 'end' : 'middle'}>
                {xLabel(i)}
              </text>
            ) : null,
          )}
          {active !== null && <line className="temple-chart__crosshair" x1={x(active)} x2={x(active)} y1={m.top} y2={m.top + innerH} />}
          {series.map((s) => (
            <path key={s.name} d={path(s.values)} fill="none" stroke={s.colour} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {dots &&
            series.map((s) =>
              s.values.map((v, i) => (v === undefined ? null : <circle key={`${s.name}${i}`} cx={x(i)} cy={y(v)} r={4} fill={s.colour} stroke="var(--temple-dot-ring, #fff)" strokeWidth={2} />)),
            )}
          {labels &&
            series.map((s) => {
              const lastI = s.values.reduce<number>((k, v, i) => (v !== undefined ? i : k), -1);
              if (lastI < 0) return null;
              return (
                <text key={s.name} className="activity-lines__label" x={m.left + innerW + 6} y={y(s.values[lastI]!)} dominantBaseline="middle">
                  {s.name}
                </text>
              );
            })}
          {active !== null &&
            series.map((s) => (s.values[active] === undefined ? null : <circle key={s.name} cx={x(active)} cy={y(s.values[active]!)} r={4.5} fill={s.colour} stroke="var(--temple-dot-ring, #fff)" strokeWidth={2} />))}
          <rect
            x={m.left}
            y={m.top}
            width={innerW}
            height={innerH}
            fill="transparent"
            onPointerMove={(e) => {
              const box = ref.current?.getBoundingClientRect();
              if (box) showAt(nearest(e.clientX - box.left));
            }}
            onPointerLeave={clear}
          />
        </svg>
      )}
    </div>
  );
};

// ---- Sports picked --------------------------------------------------------------------------------------------------------------

type SportPick = 'all' | Sport;
const SportPicker: React.FC<{ acts: readonly Act[]; value: SportPick; onChange: (v: SportPick) => void }> = ({ acts, value, onChange }) => {
  const done = (['run', 'walk', 'hike', 'ride'] as Sport[]).filter((s) => acts.some((x) => x.a.sport === s));
  if (done.length < 2) return null;
  return <SegmentedControl ariaLabel="Which activities" size="small" shape="capsule" value={value} onChange={onChange} options={[{ value: 'all' as SportPick, label: 'All' }, ...done.map((s) => ({ value: s as SportPick, label: SPORT_WORDS[s].plural }))]} />;
};
const sportsOf = (pick: SportPick): Sport[] | undefined => (pick === 'all' ? undefined : [pick]);

// ---- Totals ---------------------------------------------------------------------------------------------------------------------

const PERIOD_SHOWN: Record<Period, number> = { week: 52, month: 36, year: 100 };

export const HistoryTotals: React.FC<{ acts: readonly Act[]; unit: 'km' | 'mi' }> = ({ acts, unit }) => {
  const [period, setPeriod] = useState<Period>('week');
  const [measure, setMeasure] = useState<Measure>('distance');
  const [pick, setPick] = useState<SportPick>('all');
  const [look, setLook] = useState<Look>('chart');
  const today = dayKey();
  const sports = sportsOf(pick);
  const all = useMemo(() => totalsBy(acts, period, { weekStart: weekStartDay(), today, sports }), [acts, period, today, pick]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = all.slice(-PERIOD_SHOWN[period]);
  const per = unitM(unit);
  const display = (v: number) => (measure === 'distance' ? v / per : measure === 'time' ? v / 3600 : v);
  const words = (t: PeriodTotal) => (measure === 'distance' ? distanceWords(t.metres, unit, 1) : measure === 'time' ? hoursWords(t.movingS) : measure === 'climb' ? `${t.ascentM.toLocaleString()} m up` : measure === 'count' ? `${t.count} ${t.count === 1 ? 'activity' : 'activities'}` : measure === 'effort' ? `${t.effort.toLocaleString()} effort` : `${t.kcal.toLocaleString()} kcal`);
  const label = (t: PeriodTotal) => (period === 'week' ? short(t.from) : period === 'month' ? dateOf(t.from).toLocaleDateString(dateLocale(), { month: 'short', year: '2-digit' }) : t.from.slice(0, 4));
  const longLabel = (t: PeriodTotal) => (period === 'week' ? `Week of ${long(t.from)}` : period === 'month' ? dateOf(t.from).toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric' }) : t.from.slice(0, 4));
  const now = all[all.length - 1];
  const before = all[all.length - 2];
  const year = totalOf(acts, `${today.slice(0, 4)}-01-01`, today, sports);
  const ever = totalOf(acts, undefined, undefined, sports);
  const periodWord = period === 'week' ? 'week' : period === 'month' ? 'month' : 'year';
  const tickWords = (v: number) => (measure === 'distance' ? `${v.toLocaleString()} ${unit}` : measure === 'time' ? `${v.toLocaleString()} h` : measure === 'climb' ? `${v.toLocaleString()} m` : v.toLocaleString());

  return (
    <TemplePanel
      title="Totals"
      subtitle={`Every ${periodWord} back to your first activity${sports ? `, ${SPORT_WORDS[sports[0]].plural.toLowerCase()}` : ''}.`}
      className="activity-history__panel"
      controls={<SegmentedControl ariaLabel="Chart or table" size="small" value={look} onChange={setLook} options={LOOK_OPTIONS} />}
    >
      <div className="activity-history__controls">
        <SegmentedControl ariaLabel="By" size="small" shape="capsule" value={period} onChange={setPeriod} options={[{ value: 'week', label: 'Weeks' }, { value: 'month', label: 'Months' }, { value: 'year', label: 'Years' }]} />
        <SportPicker acts={acts} value={pick} onChange={setPick} />
        <SelectInput value={measure} onChange={(v) => setMeasure(v as Measure)} choices={MEASURES.map((x) => ({ value: x.value, label: x.label }))} aria-label="What to show" />
      </div>
      {now && (
        <dl className="activity-history__tiles">
          <div>
            <dt>This {periodWord}</dt>
            <dd>{words(now)}</dd>
          </div>
          {before && (
            <div>
              <dt>Last {periodWord}</dt>
              <dd>{words(before)}</dd>
            </div>
          )}
          {period !== 'year' && (
            <div>
              <dt>This year</dt>
              <dd>{words(year)}</dd>
            </div>
          )}
          <div>
            <dt>All time</dt>
            <dd>
              {words(ever)}
              <span className="activity-history__tile-sub">
                {ever.count} {ever.count === 1 ? 'activity' : 'activities'} since {short(acts.reduce((m, x) => (x.day < m ? x.day : m), today))}
              </span>
            </dd>
          </div>
        </dl>
      )}
      {!shown.length ? (
        <p className="temple-empty">Nothing recorded yet{sports ? ` for ${SPORT_WORDS[sports[0]].plural.toLowerCase()}` : ''}.</p>
      ) : look === 'chart' ? (
        <BarsChart
          bars={shown.map((t) => ({ key: t.from, parts: [display(measureOf(t, measure))], label: label(t), title: longLabel(t), lines: [words(t), ...(measure !== 'count' ? [`${t.count} ${t.count === 1 ? 'activity' : 'activities'}`] : []), ...(measure !== 'distance' && t.metres ? [distanceWords(t.metres, unit, 1)] : [])] }))}
          ariaLabel={`${MEASURES.find((x) => x.value === measure)!.label} each ${periodWord}`}
          tick={tickWords}
          partColour={() => ({ fill: 'var(--attr-vitality)' })}
        />
      ) : (
        <div className="temple-table-wrap">
          <table className="temple-table">
            <thead>
              <tr>
                <th scope="col">{period === 'week' ? 'Week of' : period === 'month' ? 'Month' : 'Year'}</th>
                <th scope="col" data-numeric="">Distance</th>
                <th scope="col" data-numeric="">Moving time</th>
                <th scope="col" data-numeric="">Climbing</th>
                <th scope="col" data-numeric="">Activities</th>
                <th scope="col" data-numeric="">Effort</th>
                <th scope="col" data-numeric="">Calories</th>
              </tr>
            </thead>
            <tbody>
              {[...all].reverse().map((t) => (
                <tr key={t.from}>
                  <th scope="row">{period === 'week' ? short(t.from) : longLabel(t)}</th>
                  <td data-numeric="">{distanceWords(t.metres, unit, 1)}</td>
                  <td data-numeric="">{hoursWords(t.movingS)}</td>
                  <td data-numeric="">{t.ascentM.toLocaleString()} m</td>
                  <td data-numeric="">{t.count}</td>
                  <td data-numeric="">{t.effort.toLocaleString()}</td>
                  <td data-numeric="">{t.kcal.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </TemplePanel>
  );
};

// ---- The training log ----------------------------------------------------------------------------------------------------------

export const HistoryLog: React.FC<{ acts: readonly Act[]; unit: 'km' | 'mi'; onOpen: (id: string) => void }> = ({ acts, unit, onOpen }) => {
  const [weeks, setWeeks] = useState(12);
  const [pick, setPick] = useState<SportPick>('all');
  const today = dayKey();
  const log = useMemo(() => trainingLog(acts, { weekStart: weekStartDay(), today, weeks, sports: sportsOf(pick) }), [acts, today, weeks, pick]);
  const first = acts.reduce((m, x) => (x.day < m ? x.day : m), today);
  const longest = Math.max(1, ...log.flatMap((w) => w.days.flatMap((d) => d.acts.map((a) => a.metres))));
  const size = (metres: number) => Math.round(22 + 22 * Math.sqrt(metres / longest));
  const names = weekdayNames('short');
  return (
    <TemplePanel title="Training log" subtitle="Week by week: each circle an activity, bigger the further it went." className="activity-history__panel" controls={<SportPicker acts={acts} value={pick} onChange={setPick} />}>
      <div className="activity-log" role="table" aria-label="Training log, newest week first">
        <div className="activity-log__row activity-log__row--head" role="row">
          <span role="columnheader">Week of</span>
          {names.map((d) => (
            <span key={d} role="columnheader">
              {d}
            </span>
          ))}
          <span role="columnheader" className="activity-log__total">
            Week
          </span>
        </div>
        {log.map((w) => (
          <div key={w.from} className="activity-log__row" role="row">
            <span role="rowheader" className="activity-log__week">
              {short(w.from)}
            </span>
            {w.days.map((d) => (
              <span key={d.day} role="cell" className="activity-log__day" data-today={d.day === today ? '' : undefined} data-future={d.day > today ? '' : undefined}>
                {d.acts.map((a) => {
                  const Icon = sportIcon(a.sport);
                  const px = size(a.metres);
                  return (
                    <button
                      key={a.id}
                      type="button"
                      className="activity-log__dot"
                      data-sport={a.sport}
                      style={{ width: px, height: px }}
                      onClick={() => onOpen(a.id)}
                      aria-label={`${a.title}: ${SPORT_WORDS[a.sport].name}, ${distanceWords(a.metres, unit)}, ${durationWords(a.movingS)}, ${long(d.day)}`}
                      title={`${a.title} · ${distanceWords(a.metres, unit)} · ${durationWords(a.movingS)}`}
                    >
                      <Icon size={Math.min(16, px - 10)} aria-hidden="true" />
                    </button>
                  );
                })}
              </span>
            ))}
            <span role="cell" className="activity-log__total">
              {w.total.count ? (
                <>
                  <strong>{distanceWords(w.total.metres, unit, 1)}</strong>
                  <span>{hoursWords(w.total.movingS)}</span>
                </>
              ) : (
                <span className="activity-log__rest">Rest</span>
              )}
            </span>
          </div>
        ))}
      </div>
      {log.length && log[log.length - 1].from > first && (
        <button type="button" className="temple-btn temple-btn--outline temple-small-btn activity-log__more" onClick={() => setWeeks((n) => n + 12)}>
          <ChevronDown size={12} /> Earlier weeks
        </button>
      )}
      <p className="activity-history__note">Runs are filled circles, walks rings; hikes and rides have their own sign.</p>
    </TemplePanel>
  );
};

// ---- Records ------------------------------------------------------------------------------------------------------------------

export const HistoryRecords: React.FC<{ acts: readonly Act[]; unit: 'km' | 'mi'; onOpen: (id: string) => void }> = ({ acts, unit, onOpen }) => {
  const today = dayKey();
  const records = useMemo(() => bestRecords(acts, today), [acts, today]);
  const sports = useMemo(() => sportRecords(acts), [acts]);
  const done = records.filter((r) => r.best);
  const [picked, setPicked] = useState<string | null>(null);
  const shown = done.find((r) => r.key === picked) ?? done.find((r) => r.key === '5k') ?? done[0];
  const [look, setLook] = useState<Look>('chart');
  const clock = (s: number) => durationWords(s);
  const day0 = shown?.progression.length ? Date.parse(`${shown.progression[0].day}T12:00:00`) : 0;
  return (
    <div className="activity-history__stack">
      <TemplePanel title="Best times" subtitle="Your fastest over each distance, from your runs (on the timer, wherever in a run it came)." className="activity-history__panel">
        {!done.length ? (
          <p className="temple-empty">Your best times show here once you’ve run a kilometre or more.</p>
        ) : (
          <div className="temple-table-wrap">
            <table className="temple-table activity-records">
              <thead>
                <tr>
                  <th scope="col">Distance</th>
                  <th scope="col" data-numeric="">Best</th>
                  <th scope="col" data-numeric="">Pace</th>
                  <th scope="col">When</th>
                  <th scope="col" data-numeric="">This year</th>
                  <th scope="col" data-numeric="">Runs</th>
                </tr>
              </thead>
              <tbody>
                {done.map((r) => (
                  <tr key={r.key} data-picked={shown?.key === r.key ? '' : undefined}>
                    <th scope="row">
                      <button type="button" className="activity-records__pick" onClick={() => setPicked(r.key)} aria-pressed={shown?.key === r.key}>
                        {r.label}
                      </button>
                    </th>
                    <td data-numeric="">{clock(r.best!.seconds)}</td>
                    <td data-numeric="">{paceWords(r.best!.seconds, r.metres, unit)}</td>
                    <td>
                      <button type="button" className="activity-records__link" onClick={() => onOpen(r.best!.id)}>
                        {short(r.best!.day)} {r.best!.day.slice(0, 4)}
                      </button>
                    </td>
                    <td data-numeric="">{r.thisYear ? clock(r.thisYear.seconds) : '—'}</td>
                    <td data-numeric="">{r.runs}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </TemplePanel>

      {shown && (
        <TemplePanel
          title={`${shown.label} over time`}
          subtitle={`Each time you beat your best, with your three best: ${shown.top.map((t) => clock(t.seconds)).join(', ')}.`}
          className="activity-history__panel"
          controls={<SegmentedControl ariaLabel="Chart or table" size="small" value={look} onChange={setLook} options={LOOK_OPTIONS} />}
        >
          {look === 'chart' ? (
            <LinesChart
              xs={shown.progression.map((p) => (Date.parse(`${p.day}T12:00:00`) - day0) / 86_400_000)}
              series={[{ name: shown.label, values: shown.progression.map((p) => p.seconds), colour: 'var(--attr-knowledge)' }]}
              ariaLabel={`Your best ${shown.label} over time, faster higher`}
              xLabel={(i) => short(shown.progression[i].day)}
              title={(i) => `${long(shown.progression[i].day)}: ${shown.progression[i].title}`}
              tick={(v) => durationWords(v)}
              value={(v) => `${clock(v)} · ${paceWords(v, shown.metres, unit)}`}
              step
              invert
              dots
              time
            />
          ) : (
            <div className="temple-table-wrap">
              <table className="temple-table">
                <thead>
                  <tr>
                    <th scope="col">When</th>
                    <th scope="col" data-numeric="">Time</th>
                    <th scope="col" data-numeric="">Pace</th>
                  </tr>
                </thead>
                <tbody>
                  {[...shown.progression].reverse().map((p) => (
                    <tr key={p.id}>
                      <th scope="row">
                        <button type="button" className="activity-records__link" onClick={() => onOpen(p.id)}>
                          {long(p.day)}
                        </button>
                      </th>
                      <td data-numeric="">{clock(p.seconds)}</td>
                      <td data-numeric="">{paceWords(p.seconds, shown.metres, unit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="activity-history__note">Faster is higher. A best counts for XP once three earlier runs covered the distance.</p>
        </TemplePanel>
      )}

      <TemplePanel title="Biggest days" subtitle="The longest, the longest time out and the most climbing, for each kind of activity." className="activity-history__panel">
        <div className="activity-biggest">
          {sports.map((s) => {
            const Icon = sportIcon(s.sport);
            return (
              <section key={s.sport} className="activity-biggest__card" aria-label={SPORT_WORDS[s.sport].plural}>
                <h5>
                  <Icon size={14} aria-hidden="true" /> {SPORT_WORDS[s.sport].plural}
                </h5>
                <p className="activity-biggest__all">
                  {s.count} · {s.metres > 0 ? `${distanceWords(s.metres, unit, 0)} · ` : ''}{hoursWords(s.movingS)}
                </p>
                <dl>
                  {s.longest && (
                    <div>
                      <dt>Longest</dt>
                      <dd>
                        <button type="button" className="activity-records__link" onClick={() => onOpen(s.longest!.id)}>
                          {distanceWords(s.longest.metres, unit)}
                        </button>{' '}
                        <span>{short(s.longest.day)}</span>
                      </dd>
                    </div>
                  )}
                  {s.longestTime && (
                    <div>
                      <dt>Longest time</dt>
                      <dd>
                        <button type="button" className="activity-records__link" onClick={() => onOpen(s.longestTime!.id)}>
                          {durationWords(s.longestTime.seconds)}
                        </button>{' '}
                        <span>{short(s.longestTime.day)}</span>
                      </dd>
                    </div>
                  )}
                  {s.mostClimb && (
                    <div>
                      <dt>Most climbing</dt>
                      <dd>
                        <button type="button" className="activity-records__link" onClick={() => onOpen(s.mostClimb!.id)}>
                          {s.mostClimb.metres.toLocaleString()} m
                        </button>{' '}
                        <span>{short(s.mostClimb.day)}</span>
                      </dd>
                    </div>
                  )}
                  {s.fastest && (
                    <div>
                      <dt>Fastest over 10 km</dt>
                      <dd>
                        <button type="button" className="activity-records__link" onClick={() => onOpen(s.fastest!.id)}>
                          {speedWords(1, s.fastest.speed, unit)}
                        </button>{' '}
                        <span>{short(s.fastest.day)}</span>
                      </dd>
                    </div>
                  )}
                </dl>
              </section>
            );
          })}
        </div>
      </TemplePanel>
    </div>
  );
};

// ---- Fitness, fatigue and form; zones by week ---------------------------------------------------------------------------------

const RANGES = [
  { value: '90', label: '3 months' },
  { value: '180', label: '6 months' },
  { value: '365', label: 'A year' },
  { value: 'all', label: 'All' },
];

export const HistoryFitness: React.FC<{ acts: readonly Act[]; personId: string }> = ({ acts, personId }) => {
  const today = dayKey();
  const [range, setRange] = useState('180');
  const [look, setLook] = useState<Look>('chart');
  const [zoneLook, setZoneLook] = useState<Look>('chart');
  const all = useMemo(() => fitnessSeries(acts, today), [acts, today]);
  const series = range === 'all' ? all : all.slice(-Number(range));
  const now = all[all.length - 1];
  const form = now ? formWords(now.form) : null;
  const zones = useMemo(() => zonesByWeek(acts, { weekStart: weekStartDay(), today, weeks: 12 }), [acts, today]);
  const edges = zoneEdges(athleteFor(personId));
  const anyZones = zones.some((w) => w.seconds.some((s) => s > 0));
  const dayX = series.map((_, i) => i);
  const tableRows = series.length > 120 ? series.filter((_, i) => (series.length - 1 - i) % 7 === 0) : series;
  const zoneShade = (i: number) => ({ fill: 'var(--attr-vitality)', opacity: 0.3 + (0.7 * i) / 4 });

  return (
    <div className="activity-history__stack">
      <TemplePanel
        title="Fitness and fatigue"
        subtitle="From your effort scores: fitness follows about the last six weeks, fatigue about the last week. Form is fitness less fatigue: how fresh you start the day."
        className="activity-history__panel"
        controls={<SegmentedControl ariaLabel="Chart or table" size="small" value={look} onChange={setLook} options={LOOK_OPTIONS} />}
      >
        {!all.length ? (
          <p className="temple-empty">This needs effort scores. They come from heart rate (a strap or watch), or from how hard an activity felt when you saved it.</p>
        ) : (
          <>
            <div className="activity-history__controls">
              <SegmentedControl ariaLabel="How far back" size="small" shape="capsule" value={range} onChange={setRange} options={RANGES} />
            </div>
            {now && form && (
              <dl className="activity-history__tiles">
                <div>
                  <dt>Fitness</dt>
                  <dd>{Math.round(now.fitness)}</dd>
                </div>
                <div>
                  <dt>Fatigue</dt>
                  <dd>{Math.round(now.fatigue)}</dd>
                </div>
                <div>
                  <dt>Form</dt>
                  <dd>
                    {Math.round(now.form) > 0 ? '+' : ''}
                    {Math.round(now.form)} · {form.label}
                    <span className="activity-history__tile-sub">{form.words}</span>
                  </dd>
                </div>
              </dl>
            )}
            {look === 'chart' ? (
              <>
                <LinesChart
                  xs={dayX}
                  series={[
                    { name: 'Fitness', values: series.map((d) => d.fitness), colour: 'var(--attr-knowledge)' },
                    { name: 'Fatigue', values: series.map((d) => d.fatigue), colour: 'var(--attr-vitality)' },
                  ]}
                  ariaLabel="Fitness and fatigue each day"
                  xLabel={(i) => short(series[i].day)}
                  title={(i) => long(series[i].day)}
                  tick={(v) => v.toLocaleString()}
                  value={(v) => Math.round(v).toLocaleString()}
                  zero
                />
                <h5 className="activity-history__sub">Form</h5>
                <LinesChart
                  xs={dayX}
                  series={[{ name: 'Form', values: series.map((d) => d.form), colour: 'var(--attr-endurance)' }]}
                  ariaLabel="Form each day, above nothing is fresh, below is training more than usual"
                  xLabel={(i) => short(series[i].day)}
                  title={(i) => `${long(series[i].day)}: ${formWords(series[i].form).label}`}
                  tick={(v) => (v > 0 ? `+${v}` : `${v}`)}
                  value={(v) => `${v > 0 ? '+' : ''}${Math.round(v)}`}
                  height={150}
                  zero
                />
              </>
            ) : (
              <div className="temple-table-wrap">
                <table className="temple-table">
                  <thead>
                    <tr>
                      <th scope="col">Day</th>
                      <th scope="col" data-numeric="">Effort</th>
                      <th scope="col" data-numeric="">Fitness</th>
                      <th scope="col" data-numeric="">Fatigue</th>
                      <th scope="col" data-numeric="">Form</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...tableRows].reverse().map((d) => (
                      <tr key={d.day}>
                        <th scope="row">{long(d.day)}</th>
                        <td data-numeric="">{d.load || '—'}</td>
                        <td data-numeric="">{Math.round(d.fitness)}</td>
                        <td data-numeric="">{Math.round(d.fatigue)}</td>
                        <td data-numeric="">{Math.round(d.form)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="activity-history__note">A model of your own effort scores, not a measure of your body. Form well below nothing for long means easy days are due.</p>
          </>
        )}
      </TemplePanel>

      <TemplePanel
        title="Heart-rate zones by week"
        subtitle="Time in each zone, the last 12 weeks, from activities with heart rate."
        className="activity-history__panel"
        controls={anyZones ? <SegmentedControl ariaLabel="Chart or table" size="small" value={zoneLook} onChange={setZoneLook} options={LOOK_OPTIONS} /> : undefined}
      >
        {!anyZones ? (
          <p className="temple-empty">Zones come from heart rate: a chest strap or a watch that sends it while you record, on the phone.</p>
        ) : zoneLook === 'chart' ? (
          <>
            <ul className="activity-legend" aria-label="Zones, easiest first">
              {HR_ZONE_WORDS.map((w, i) => (
                <li key={w}>
                  <span className="activity-legend__swatch" style={{ background: 'var(--attr-vitality)', opacity: zoneShade(i).opacity }} aria-hidden="true" />
                  {w}
                  {edges ? <span className="activity-legend__sub">{i === 0 ? ` under ${edges[1]}` : ` ${edges[i]}+`}</span> : null}
                </li>
              ))}
            </ul>
            <BarsChart
              bars={zones.map((w) => ({ key: w.from, parts: w.seconds.map((s) => s / 3600), label: short(w.from), title: `Week of ${long(w.from)}`, lines: [...w.seconds.map((s, i) => (s ? `${HR_ZONE_WORDS[i]}: ${hoursWords(s)}` : '')).filter(Boolean), ...(w.noHeart ? [`No heart rate: ${hoursWords(w.noHeart)}`] : [])] }))}
              ariaLabel="Hours in each heart-rate zone each week, easiest at the bottom"
              tick={(v) => `${v} h`}
              partColour={zoneShade}
            />
          </>
        ) : (
          <div className="temple-table-wrap">
            <table className="temple-table">
              <thead>
                <tr>
                  <th scope="col">Week of</th>
                  {HR_ZONE_WORDS.map((w) => (
                    <th key={w} scope="col" data-numeric="">
                      {w}
                    </th>
                  ))}
                  <th scope="col" data-numeric="">No heart rate</th>
                </tr>
              </thead>
              <tbody>
                {[...zones].reverse().map((w) => (
                  <tr key={w.from}>
                    <th scope="row">{short(w.from)}</th>
                    {w.seconds.map((s, i) => (
                      <td key={i} data-numeric="">
                        {s ? hoursWords(s) : '—'}
                      </td>
                    ))}
                    <td data-numeric="">{w.noHeart ? hoursWords(w.noHeart) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </TemplePanel>
    </div>
  );
};

// ---- The heatmap ----------------------------------------------------------------------------------------------------------------

const ActivityHeatmap = React.lazy(() => import('./ActivityHeatmap'));

export const HistoryHeatmap: React.FC<{ acts: readonly Act[]; personId: string }> = ({ acts, personId }) => {
  const [pick, setPick] = useState<SportPick>('all');
  const [when, setWhen] = useState('all');
  const lines = useHeat((s) => (s.personId === personId ? s.lines : EMPTY));
  // One number at a time: a selector must answer the same value while nothing changed (a new object each read loops React).
  const progress = { wanted: useHeat((s) => s.wanted), done: useHeat((s) => s.done), loading: useHeat((s) => s.loading) };
  useEffect(() => {
    void updateHeat(personId, acts);
  }, [personId, acts]);
  const today = dayKey();
  const years = [...new Set(acts.filter((x) => x.a.track && !x.a.indoor).map((x) => x.day.slice(0, 4)))].sort().reverse();
  const yearAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
  const shown = useMemo(() => lines.filter((l) => (pick === 'all' || l.sport === pick) && (when === 'all' || (when === '12m' ? l.day > yearAgo : l.day.startsWith(when)))), [lines, pick, when, yearAgo]);
  // The others who share the heatmap: their routes, outside their privacy zones, in a colour of their own.
  const { people } = usePeople();
  const sharedHeat = useSharing((s) => s.shared);
  const [whose, setWhose] = useState<'mine' | 'all'>('mine');
  const othersShown = useMemo(() => (whose === 'all' ? sharedHeat.filter((h) => (pick === 'all' || h.sport === pick) && (when === 'all' || (when === '12m' ? h.day > yearAgo : h.day.startsWith(when)))).flatMap((h) => h.lines) : []), [whose, sharedHeat, pick, when, yearAgo]);
  const sharers = [...new Set(sharedHeat.map((h) => h.personId))].map((id) => people.find((p) => p.id === id)?.name.split(' ')[0] ?? 'Someone');
  const outdoor = acts.filter((x) => x.a.track && !x.a.indoor);
  return (
    <TemplePanel title="Your heatmap" subtitle="Every route you recorded, drawn see-through: the ways you go most glow brightest. Only you see it." className="activity-history__panel activity-history__panel--map">
      <div className="activity-history__controls">
        <SportPicker acts={outdoor} value={pick} onChange={setPick} />
        <SelectInput value={when} onChange={setWhen} choices={[{ value: 'all', label: 'All time' }, { value: '12m', label: 'The last 12 months' }, ...years.map((y) => ({ value: y, label: y }))]} aria-label="Which time" />
        {sharedHeat.length > 0 && <SegmentedControl ariaLabel="Whose routes" size="small" shape="capsule" value={whose} onChange={setWhose} options={[{ value: 'mine', label: 'Yours' }, { value: 'all', label: 'With others who share' }]} />}
        <span className="activity-history__count" aria-live="polite">
          {progress.loading ? `Reading routes: ${progress.done} of ${progress.wanted}` : `${shown.length} ${shown.length === 1 ? 'route' : 'routes'}`}
          {!progress.loading && progress.wanted > progress.done ? ` (${progress.wanted - progress.done} couldn’t be read here)` : ''}
        </span>
      </div>
      {!outdoor.length ? (
        <p className="temple-empty">Your heatmap starts with your first run, walk, hike or ride recorded outdoors with LiferCompanion.</p>
      ) : (
        <React.Suspense fallback={<div className="activity-map activity-heatmap activity-map--none">Opening the map…</div>}>
          <ActivityHeatmap lines={shown} others={othersShown} label={`A heatmap of ${shown.length} routes${othersShown.length ? ` and ${othersShown.length} stretches others shared` : ''}`} />
        </React.Suspense>
      )}
      {whose === 'all' && othersShown.length > 0 && (
        <ul className="activity-legend activity-heatmap__legend" aria-label="Whose routes are which">
          <li>
            <span className="activity-legend__swatch activity-heatmap__mine" aria-hidden="true" /> Yours
          </li>
          <li>
            <span className="activity-legend__swatch activity-heatmap__others" aria-hidden="true" /> {sharers.join(', ')} (outside their privacy zones)
          </li>
        </ul>
      )}
      <p className="activity-credit">Maps: MapLibre, OpenFreeMap, © OpenStreetMap contributors.</p>
    </TemplePanel>
  );
};
const EMPTY: HeatLine[] = [];
