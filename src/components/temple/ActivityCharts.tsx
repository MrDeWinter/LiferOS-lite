import React, { useMemo, useRef } from 'react';
import type { ChartSample } from '../../lib/training/track';
import { MILE, distanceWords, durationWords } from '../../lib/training/activity';

/**
 * An activity's graphs: one measure each over the distance (never two on one scale), a 2-wide
 * line, the elevation with a light wash under it, hairline guides, and one place picked on all of them at once by the
 * pointer or the arrow keys (said in words above each graph, and marked on the map). Colours are the Temple's
 * attribute colours, checked as a set for colour-blind readers; every graph has its title, so none relies on colour.
 * The splits table, and "Show as a table", are their table views.
 */

export interface Metric {
  key: string;
  title: string;
  value: (s: ChartSample) => number | undefined;
  words: (v: number) => string;
  colour: string;
  /** Smaller is better and drawn higher (pace). */
  invert?: boolean;
  area?: boolean;
}

/** The measures an activity has, in the order they're drawn. */
export function metricsFor(samples: readonly ChartSample[], sport: string, unit: 'km' | 'mi', powerEstimated: boolean): Metric[] {
  const per = unit === 'mi' ? MILE : 1000;
  const pace = (s: number) => {
    const r = Math.round(s);
    return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, '0')} /${unit}`;
  };
  const out: Metric[] = [];
  if (sport === 'ride') out.push({ key: 'speed', title: 'Speed', value: (s) => (s.speed !== undefined ? s.speed * 3.6 * (unit === 'mi' ? 1000 / MILE : 1) : undefined), words: (v) => `${v.toFixed(1)} ${unit === 'mi' ? 'mph' : 'km/h'}`, colour: 'var(--attr-knowledge)' });
  else if (samples.some((s) => s.pace !== undefined)) out.push({ key: 'pace', title: 'Pace', value: (s) => (s.pace !== undefined ? (s.pace * per) / 1000 : undefined), words: pace, colour: 'var(--attr-knowledge)', invert: true });
  if (samples.some((s) => s.hr !== undefined)) out.push({ key: 'hr', title: 'Heart rate', value: (s) => s.hr, words: (v) => `${Math.round(v)} bpm`, colour: 'var(--attr-vitality)' });
  if (samples.some((s) => s.alt !== undefined)) out.push({ key: 'alt', title: 'Elevation', value: (s) => s.alt, words: (v) => `${Math.round(v)} m`, colour: 'var(--attr-endurance)', area: true });
  if (samples.some((s) => s.cad !== undefined)) out.push({ key: 'cad', title: 'Cadence', value: (s) => (s.cad ? s.cad : undefined), words: (v) => `${Math.round(v)} ${sport === 'ride' ? 'rpm' : 'steps a min'}`, colour: 'var(--attr-spirit)' });
  if (samples.some((s) => s.pw !== undefined)) out.push({ key: 'pw', title: powerEstimated ? 'Power (estimated)' : 'Power', value: (s) => s.pw, words: (v) => `${Math.round(v)} W`, colour: 'var(--attr-dexterity)' });
  return out;
}

const W = 1000;
const H = 120;

/** A workout that goes nowhere is drawn along its time (its samples come every so often on the clock). */
const byTime = (samples: readonly ChartSample[]) => (samples[samples.length - 1]?.d ?? 0) <= 100;
const alongOf = (samples: readonly ChartSample[]) => (byTime(samples) ? (s: ChartSample) => s.t : (s: ChartSample) => s.d);

const MetricChart: React.FC<{ metric: Metric; samples: readonly ChartSample[]; picked: number | null; onPick: (i: number | null) => void; unit: 'km' | 'mi' }> = ({ metric, samples, picked, onPick, unit }) => {
  const box = useRef<HTMLDivElement>(null);
  const values = useMemo(() => samples.map(metric.value), [samples, metric]);
  const known = values.filter((v): v is number => v !== undefined && Number.isFinite(v));
  const scale = useMemo(() => {
    const sorted = [...known].sort((a, b) => a - b);
    const low = sorted[Math.floor(sorted.length * 0.02)] ?? 0;
    // A pace's slowest moments (a stop) would flatten everything else: its scale leaves out the slowest 5%.
    const high = sorted[Math.floor((sorted.length - 1) * (metric.invert ? 0.95 : 1))] ?? 1;
    const pad = Math.max((high - low) * 0.08, metric.invert ? 5 : 1);
    return { lo: low - pad, hi: high + pad };
  }, [known, metric.invert]);
  if (known.length < 2) return null;
  // Along the distance, or along the time for a workout that goes nowhere (strength, yoga…: track.ts chartSamples).
  const along = alongOf(samples);
  const total = along(samples[samples.length - 1]) || 1;
  const x = (i: number) => (along(samples[i]) / total) * W;
  const y = (v: number) => {
    const share = (Math.min(scale.hi, Math.max(scale.lo, v)) - scale.lo) / Math.max(1e-6, scale.hi - scale.lo);
    return metric.invert ? share * H : H - share * H;
  };
  // The line, broken where there's no reading.
  let path = '';
  let open = false;
  let first = -1;
  let last = -1;
  values.forEach((v, i) => {
    if (v === undefined || !Number.isFinite(v)) {
      open = false;
      return;
    }
    path += `${open ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
    open = true;
    if (first < 0) first = i;
    last = i;
  });
  const average = known.reduce((a, b) => a + b, 0) / known.length;
  const at = picked !== null ? Math.max(0, Math.min(samples.length - 1, picked)) : null;
  const atValue = at !== null ? values[at] : undefined;
  const pick = (clientX: number) => {
    const rect = box.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const d = ((clientX - rect.left) / rect.width) * total;
    let best = 0;
    for (let i = 1; i < samples.length; i++) if (Math.abs(along(samples[i]) - d) < Math.abs(along(samples[best]) - d)) best = i;
    onPick(best);
  };
  return (
    <div className="activity-chart">
      <div className="activity-chart__head">
        <span className="activity-chart__title">
          <span className="activity-chart__key" style={{ background: metric.colour }} aria-hidden="true" />
          {metric.title}
        </span>
        <span className="activity-chart__read" aria-live="polite">
          {at !== null ? `${atValue !== undefined ? metric.words(atValue) : '—'} at ${byTime(samples) ? durationWords(samples[at].t) : distanceWords(samples[at].d, unit)}` : `Average ${metric.words(average)}`}
        </span>
      </div>
      <div
        ref={box}
        className="activity-chart__plot"
        tabIndex={0}
        role="img"
        aria-label={`${metric.title} over the distance. Average ${metric.words(average)}. Use the arrow keys to read it along the way.`}
        onPointerMove={(e) => pick(e.clientX)}
        onPointerDown={(e) => pick(e.clientX)}
        onPointerLeave={() => onPick(null)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault();
            const step = e.shiftKey ? 10 : 1;
            onPick(Math.max(0, Math.min(samples.length - 1, (at ?? (e.key === 'ArrowRight' ? -1 : samples.length)) + (e.key === 'ArrowRight' ? step : -step))));
          } else if (e.key === 'Escape') onPick(null);
        }}
        onBlur={() => onPick(null)}
      >
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
          {[0, 0.5, 1].map((k) => (
            <line key={k} x1={0} x2={W} y1={k * H} y2={k * H} className="activity-chart__guide" />
          ))}
          {metric.area && first >= 0 && <path d={`${path}L${x(last).toFixed(1)},${H}L${x(first).toFixed(1)},${H}Z`} fill={metric.colour} fillOpacity={0.1} stroke="none" />}
          <path d={path} fill="none" stroke={metric.colour} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" />
          {at !== null && <line x1={x(at)} x2={x(at)} y1={0} y2={H} className="activity-chart__cross" vectorEffect="non-scaling-stroke" />}
        </svg>
        {at !== null && atValue !== undefined && <span className="activity-chart__dot" style={{ left: `${(x(at) / W) * 100}%`, top: `${(y(atValue) / H) * 100}%`, background: metric.colour }} />}
      </div>
      <div className="activity-chart__axis">
        <span>0</span>
        <span>{byTime(samples) ? durationWords(total) : distanceWords(total, unit)}</span>
      </div>
    </div>
  );
};

export const ActivityCharts: React.FC<{ samples: readonly ChartSample[]; metrics: readonly Metric[]; picked: number | null; onPick: (i: number | null) => void; unit: 'km' | 'mi' }> = ({ samples, metrics, picked, onPick, unit }) => (
  <div className="activity-charts">
    {metrics.map((m) => (
      <MetricChart key={m.key} metric={m} samples={samples} picked={picked} onPick={onPick} unit={unit} />
    ))}
  </div>
);

/** The graphs as a table: a row every so often along the way (every quarter of a km or mile). */
export const SamplesTable: React.FC<{ samples: readonly ChartSample[]; metrics: readonly Metric[]; unit: 'km' | 'mi' }> = ({ samples, metrics, unit }) => {
  // On the clock: a row a minute.
  const timed = byTime(samples);
  const along = alongOf(samples);
  const step = timed ? 60 : (unit === 'mi' ? MILE : 1000) / 4;
  const rows: ChartSample[] = [];
  let next = 0;
  for (const s of samples) {
    if (along(s) + 1e-6 >= next) {
      rows.push(s);
      next = along(s) + step;
    }
  }
  return (
    <div className="activity-table-wrap">
      <table className="activity-table">
        <thead>
          <tr>
            {!timed && <th scope="col">Distance</th>}
            <th scope="col">Time</th>
            {metrics.map((m) => (
              <th key={m.key} scope="col">
                {m.title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={along(s)}>
              {!timed && <td>{distanceWords(s.d, unit)}</td>}
              <td>{durationWords(s.t)}</td>
              {metrics.map((m) => {
                const v = m.value(s);
                return <td key={m.key}>{v !== undefined ? m.words(v) : '—'}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
