import React, { createContext, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, Table2 } from 'lucide-react';
import type { BarItem } from '../../lib/crm/dashboard';
import { SegmentedControl } from '../ui/SegmentedControl';

/**
 * The dashboard's charts, drawn by hand so they wear LiferOS's design: thin
 * marks with rounded data ends, a hairline grid, a tooltip on hover and
 * keyboard focus, and a table view on every card. Colours are CSS variables
 * set on `.crm-dash` (validated for colour-blind readers in light and dark).
 */

export interface Tip {
  title: string;
  lines: string[];
}

interface TipApi {
  show: (clientX: number, clientY: number, tip: Tip) => void;
  hide: () => void;
}

const TipContext = createContext<TipApi>({ show: () => {}, hide: () => {} });

/** Props that give an element (the mark's hit area) a hover and focus tooltip. */
function useTip() {
  const api = useContext(TipContext);
  return (tip: Tip) => ({
    onPointerMove: (e: React.PointerEvent) => api.show(e.clientX, e.clientY, tip),
    onPointerLeave: api.hide,
    onFocus: (e: React.FocusEvent<Element>) => {
      const r = e.currentTarget.getBoundingClientRect();
      api.show(r.left + r.width / 2, r.top, tip);
    },
    onBlur: api.hide,
  });
}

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

/** 0 and 3–5 round steps above the largest value. */
function niceTicks(max: number, integer = false): number[] {
  if (!(max > 0)) return [0, 1];
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const steps = integer ? [1, 2, 5, 10] : [1, 2, 2.5, 5, 10];
  const step = Math.max(integer ? 1 : 0, (steps.find((m) => m * power >= rough) ?? 10) * power);
  const ticks: number[] = [];
  for (let v = 0; v < max + step; v += step) ticks.push(Number(v.toPrecision(12)));
  return ticks;
}

/** A column rounded only at its data end (the top); square where it meets the baseline. */
function columnPath(x: number, y: number, w: number, h: number, r = 4): string {
  const radius = Math.min(r, h, w / 2);
  return `M${x},${y + h}V${y + radius}A${radius},${radius} 0 0 1 ${x + radius},${y}H${x + w - radius}A${radius},${radius} 0 0 1 ${x + w},${y + radius}V${y + h}Z`;
}

// ---- Card ------------------------------------------------------------------------

export interface ChartTable {
  columns: string[];
  rows: string[][];
}

interface ChartCardProps {
  title: string;
  subtitle?: string;
  table: ChartTable;
  /** Shown instead of the chart when there's nothing to draw. */
  empty?: string | null;
  legend?: { label: string; color: string }[];
  footnote?: string;
  /** Something that needs attention, shown under the title (e.g. deals to check). */
  notice?: React.ReactNode;
  wide?: boolean;
  children: React.ReactNode;
}

export function ChartCard({ title, subtitle, table, empty, legend, footnote, notice, wide, children }: ChartCardProps) {
  const [mode, setMode] = useState<'chart' | 'table'>('chart');
  const bodyRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<(Tip & { x: number; y: number }) | null>(null);

  const api = useMemo<TipApi>(
    () => ({
      show: (clientX, clientY, next) => {
        const box = bodyRef.current?.getBoundingClientRect();
        if (box) setTip({ ...next, x: clientX - box.left, y: clientY - box.top });
      },
      hide: () => setTip(null),
    }),
    [],
  );

  // Keep the tooltip inside the card: above the pointer, or below it near the top edge.
  useLayoutEffect(() => {
    const el = tipRef.current;
    const body = bodyRef.current;
    if (!el || !body || !tip) return;
    const left = Math.min(Math.max(tip.x - el.offsetWidth / 2, 0), body.clientWidth - el.offsetWidth);
    const top = tip.y - el.offsetHeight - 12 < -8 ? tip.y + 18 : tip.y - el.offsetHeight - 12;
    el.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }, [tip]);

  const showChart = mode === 'chart' || Boolean(empty);

  return (
    <section className="crm-dash__card" data-wide={wide ? '' : undefined} aria-label={title}>
      <header className="crm-dash__card-head">
        <div className="crm-dash__card-titles">
          <h3 className="crm-dash__card-title">{title}</h3>
          {subtitle && <p className="crm-dash__card-sub">{subtitle}</p>}
        </div>
        {!empty && (
          <SegmentedControl
            size="small"
            ariaLabel={`Show ${title.toLowerCase()} as`}
            value={mode}
            onChange={(next) => {
              setTip(null);
              setMode(next);
            }}
            options={[
              { value: 'chart', label: <BarChart3 size={13} />, title: 'Chart' },
              { value: 'table', label: <Table2 size={13} />, title: 'Table' },
            ]}
          />
        )}
      </header>
      {notice}
      {legend && showChart && !empty && (
        <ul className="crm-dash__legend" aria-label="Key">
          {legend.map((item) => (
            <li key={item.label}>
              <span className="crm-dash__swatch" style={{ background: item.color }} aria-hidden="true" />
              {item.label}
            </li>
          ))}
        </ul>
      )}
      <div className="crm-dash__card-body" ref={bodyRef}>
        {empty ? (
          <p className="crm-dash__empty">{empty}</p>
        ) : showChart ? (
          <TipContext.Provider value={api}>{children}</TipContext.Provider>
        ) : (
          <DataTable {...table} />
        )}
        {tip && showChart && !empty && (
          <div className="crm-dash__tip" role="tooltip" ref={tipRef}>
            <strong>{tip.title}</strong>
            {tip.lines.map((line) => (
              <span key={line}>{line}</span>
            ))}
          </div>
        )}
      </div>
      {footnote && <p className="crm-dash__footnote">{footnote}</p>}
    </section>
  );
}

function DataTable({ columns, rows }: ChartTable) {
  return (
    <div className="crm-dash__table-wrap">
      <table className="crm-table crm-dash__table">
        <thead>
          <tr>
            {columns.map((column, i) => (
              <th key={column} scope="col" data-numeric={i > 0 ? '' : undefined}>
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r}>
              {row.map((cell, c) =>
                c === 0 ? (
                  <th key={c} scope="row">
                    {cell}
                  </th>
                ) : (
                  <td key={c} data-numeric="">
                    {cell}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---- Horizontal bars --------------------------------------------------------------

interface HBarChartProps {
  items: BarItem[];
  /** The label at the bar's tip. */
  valueLabel: (item: BarItem, index: number) => string;
  tip: (item: BarItem, index: number) => Tip;
  /** One colour per bar (an ordered ramp); one series colour when left out. */
  colors?: string[];
}

export function HBarChart({ items, valueLabel, tip, colors }: HBarChartProps) {
  const bind = useTip();
  const max = Math.max(0, ...items.map((i) => i.value));
  return (
    <ul className="crm-dash__hbars">
      {items.map((item, i) => {
        const label = valueLabel(item, i);
        const ratio = max ? item.value / max : 0;
        return (
          <li key={item.key} className="crm-dash__hbar" tabIndex={0} aria-label={`${item.label}: ${label}`} {...bind(tip(item, i))}>
            <span className="crm-dash__hbar-label" title={item.label}>
              {item.label}
            </span>
            <span className="crm-dash__hbar-track">
              <span
                className="crm-dash__hbar-fill"
                style={{
                  width: item.value > 0 ? `max(2px, calc((100% - 5.5rem) * ${ratio}))` : 0,
                  background: colors?.[i] ?? 'var(--chart-1)',
                }}
              />
              <span className="crm-dash__hbar-value">{label}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

// ---- Columns ---------------------------------------------------------------------

interface ColumnChartProps {
  items: BarItem[];
  axisLabel: (value: number) => string;
  tip: (item: BarItem) => Tip;
  ariaLabel: string;
  height?: number;
  /** The columns' colour (the first series colour when left out). */
  color?: string;
  /** Whether the column at this index prints its label (thinned out when there are many). */
  labelAt?: (index: number) => boolean;
  /** Keeps the scale's ticks to whole numbers (counts). */
  integer?: boolean;
}

export function ColumnChart({ items, axisLabel, tip, ariaLabel, height = 210, color = 'var(--chart-1)', labelAt, integer }: ColumnChartProps) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useWidth(ref);
  const bind = useTip();
  const ticks = niceTicks(Math.max(0, ...items.map((i) => i.value)), integer);
  const top = ticks[ticks.length - 1];
  const m = { top: 10, right: 6, bottom: 26, left: 56 };
  const innerW = Math.max(0, width - m.left - m.right);
  const innerH = height - m.top - m.bottom;
  const y = (v: number) => m.top + innerH - (v / top) * innerH;
  const slot = items.length ? innerW / items.length : 0;
  const barW = Math.min(24, slot * 0.55);

  return (
    <div ref={ref} className="crm-dash__svg">
      {width > 0 && (
        <svg width={width} height={height} role="group" aria-label={ariaLabel}>
          {ticks.map((t) => (
            <g key={t}>
              <line className={t === 0 ? 'crm-dash__baseline' : 'crm-dash__gridline'} x1={m.left} x2={width - m.right} y1={y(t)} y2={y(t)} />
              <text className="crm-dash__axis" x={m.left - 8} y={y(t)} textAnchor="end" dominantBaseline="middle">
                {axisLabel(t)}
              </text>
            </g>
          ))}
          {items.map((item, i) => {
            const cx = m.left + slot * i + slot / 2;
            const h = (item.value / top) * innerH;
            return (
              <g key={item.key} className="crm-dash__mark" tabIndex={0} aria-label={`${item.label}: ${tip(item).lines.join(', ')}`} {...bind(tip(item))}>
                <rect x={m.left + slot * i} y={m.top} width={slot} height={innerH + m.bottom} fill="transparent" />
                {h > 0 && <path d={columnPath(cx - barW / 2, y(item.value), barW, Math.max(h, 2))} fill={color} />}
                {(labelAt?.(i) ?? true) && (
                  <text className="crm-dash__axis" x={cx} y={height - 8} textAnchor="middle">
                    {item.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

// ---- Stacked columns -------------------------------------------------------------

export interface StackedColumn {
  key: string;
  label: string;
  /** One value per series, in the series' order (bottom first). */
  values: number[];
}

interface StackedColumnChartProps {
  items: StackedColumn[];
  /** The series, bottom first, with their colours in fixed order. */
  series: { label: string; color: string }[];
  axisLabel: (value: number) => string;
  tip: (item: StackedColumn) => Tip;
  ariaLabel: string;
  height?: number;
  /** Whether the column at this index prints its label (thinned out when there are many). */
  labelAt?: (index: number) => boolean;
}

/**
 * Columns made of each series' part, the parts parted by a 2px gap of the surface, each column rounded only at its
 * top. One scale; every column has its tooltip, on hover and keyboard focus.
 */
export function StackedColumnChart({ items, series, axisLabel, tip, ariaLabel, height = 220, labelAt }: StackedColumnChartProps) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useWidth(ref);
  const bind = useTip();
  const totals = items.map((item) => item.values.reduce((n, v) => n + Math.max(0, v), 0));
  const ticks = niceTicks(Math.max(0, ...totals));
  const top = ticks[ticks.length - 1];
  const m = { top: 10, right: 6, bottom: 26, left: 56 };
  const innerW = Math.max(0, width - m.left - m.right);
  const innerH = height - m.top - m.bottom;
  const y = (v: number) => m.top + innerH - (v / top) * innerH;
  const slot = items.length ? innerW / items.length : 0;
  const barW = Math.max(3, Math.min(24, slot * 0.6));
  const GAP = 2;

  return (
    <div ref={ref} className="crm-dash__svg">
      {width > 0 && (
        <svg width={width} height={height} role="group" aria-label={ariaLabel}>
          {ticks.map((t) => (
            <g key={t}>
              <line className={t === 0 ? 'crm-dash__baseline' : 'crm-dash__gridline'} x1={m.left} x2={width - m.right} y1={y(t)} y2={y(t)} />
              <text className="crm-dash__axis" x={m.left - 8} y={y(t)} textAnchor="end" dominantBaseline="middle">
                {axisLabel(t)}
              </text>
            </g>
          ))}
          {items.map((item, i) => {
            const cx = m.left + slot * i + slot / 2;
            const x = cx - barW / 2;
            const parts = item.values.map((v, s) => ({ v: Math.max(0, v), s })).filter((p) => p.v > 0);
            const last = parts[parts.length - 1]?.s;
            const t = tip(item);
            let below = 0;
            return (
              <g key={item.key} className="crm-dash__mark" tabIndex={0} aria-label={`${t.title}: ${t.lines.join(', ')}`} {...bind(t)}>
                <rect x={m.left + slot * i} y={m.top} width={slot} height={innerH + m.bottom} fill="transparent" />
                {parts.map(({ v, s }) => {
                  const bottom = y(below);
                  below += v;
                  // A part above the first leaves a gap of the surface under it.
                  const lift = below === v ? 0 : GAP;
                  const h = Math.max(1, bottom - y(below) - lift);
                  const color = series[s]?.color ?? 'var(--chart-1)';
                  return s === last ? (
                    <path key={s} d={columnPath(x, bottom - lift - h, barW, h)} fill={color} />
                  ) : (
                    <rect key={s} x={x} y={bottom - lift - h} width={barW} height={h} fill={color} />
                  );
                })}
                {(labelAt?.(i) ?? true) && (
                  <text className="crm-dash__axis" x={cx} y={height - 8} textAnchor="middle">
                    {item.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

// ---- Lines -----------------------------------------------------------------------

export interface LineSeries {
  key: string;
  /** The short name printed at the line's end. */
  label: string;
  color: string;
  values: number[];
}

interface LineChartProps {
  labels: string[];
  series: LineSeries[];
  ariaLabel: string;
  height?: number;
}

export function LineChart({ labels, series, ariaLabel, height = 230 }: LineChartProps) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useWidth(ref);
  const api = useContext(TipContext);
  const [active, setActive] = useState<number | null>(null);
  const ticks = niceTicks(Math.max(0, ...series.flatMap((s) => s.values)), true);
  const top = ticks[ticks.length - 1];
  const m = { top: 12, right: 108, bottom: 26, left: 34 };
  const innerW = Math.max(0, width - m.left - m.right);
  const innerH = height - m.top - m.bottom;
  const n = labels.length;
  const x = (i: number) => m.left + (n <= 1 ? innerW / 2 : (innerW * i) / (n - 1));
  const y = (v: number) => m.top + innerH - (v / top) * innerH;

  // Label every k-th bucket, counted back from the latest so it's always labelled.
  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(innerW / 70))));

  // End labels, nudged apart so they never overlap.
  const ends = series
    .map((s) => ({ key: s.key, label: s.label, color: s.color, value: s.values[n - 1] ?? 0, y: y(s.values[n - 1] ?? 0) }))
    .sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 15);
  const overflow = (ends[ends.length - 1]?.y ?? 0) - (m.top + innerH);
  if (overflow > 0) ends.forEach((e) => (e.y -= overflow));

  const tipFor = (i: number): Tip => ({ title: labels[i], lines: series.map((s) => `${s.label}: ${s.values[i]}`) });
  const showAt = (i: number) => {
    setActive(i);
    const box = ref.current?.getBoundingClientRect();
    if (box) api.show(box.left + x(i), box.top + Math.min(...series.map((s) => y(s.values[i]))), tipFor(i));
  };
  const clear = () => {
    setActive(null);
    api.hide();
  };

  return (
    <div ref={ref} className="crm-dash__svg">
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="group"
          aria-label={`${ariaLabel}. Use the arrow keys to step through the ${n} periods.`}
          tabIndex={0}
          className="crm-dash__line-svg"
          onFocus={() => showAt(active ?? n - 1)}
          onBlur={clear}
          onKeyDown={(e) => {
            const current = active ?? n - 1;
            const next = e.key === 'ArrowLeft' ? current - 1 : e.key === 'ArrowRight' ? current + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : null;
            if (next === null) return;
            e.preventDefault();
            showAt(Math.min(n - 1, Math.max(0, next)));
          }}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line className={t === 0 ? 'crm-dash__baseline' : 'crm-dash__gridline'} x1={m.left} x2={m.left + innerW} y1={y(t)} y2={y(t)} />
              <text className="crm-dash__axis" x={m.left - 8} y={y(t)} textAnchor="end" dominantBaseline="middle">
                {t}
              </text>
            </g>
          ))}
          {labels.map((label, i) =>
            (n - 1 - i) % every === 0 ? (
              <text key={label + i} className="crm-dash__axis" x={x(i)} y={height - 8} textAnchor={n > 1 && i === 0 ? 'start' : 'middle'}>
                {label}
              </text>
            ) : null,
          )}
          {active !== null && <line className="crm-dash__crosshair" x1={x(active)} x2={x(active)} y1={m.top} y2={m.top + innerH} />}
          {series.map((s) => (
            <path key={s.key} className="crm-dash__line" d={s.values.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join('')} stroke={s.color} />
          ))}
          {series.map((s) => (
            <g key={s.key}>
              {(active === null ? [n - 1] : [active]).map((i) => (
                <circle key={i} className="crm-dash__dot" cx={x(i)} cy={y(s.values[i] ?? 0)} r={4} fill={s.color} />
              ))}
            </g>
          ))}
          {ends.map((e) => (
            <g key={e.key} className="crm-dash__end">
              <line x1={x(n - 1) + 8} x2={x(n - 1) + 18} y1={e.y} y2={e.y} stroke={e.color} strokeWidth={2} strokeLinecap="round" />
              <text x={x(n - 1) + 24} y={e.y} dominantBaseline="middle">
                {e.label} <tspan className="crm-dash__end-value">{e.value}</tspan>
              </text>
            </g>
          ))}
          <rect
            x={m.left}
            y={m.top}
            width={innerW}
            height={innerH}
            fill="transparent"
            onPointerMove={(e) => {
              const box = ref.current?.getBoundingClientRect();
              if (!box || n === 0) return;
              const step = n <= 1 ? innerW : innerW / (n - 1);
              showAt(Math.min(n - 1, Math.max(0, Math.round((e.clientX - box.left - m.left) / step))));
            }}
            onPointerLeave={clear}
          />
        </svg>
      )}
    </div>
  );
}
