import React, { createContext, useContext, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ATTRIBUTES, attributeColor, levelOf, type AttributeKey } from '../../lib/temple/attributes';
import { addDays, dateOf, daysBetween } from '../../lib/temple/days';
import type { DayPoint } from '../../lib/temple/derive';
import { EASE, gsap, prefersReducedMotion, useCountUp, useGSAP } from '../../lib/motion';

/**
 * The Temple's charts, drawn by hand like the CRM dashboard's: thin marks, a
 * hairline grid, a tooltip on hover and on keyboard focus, and the numbers
 * always reachable without the chart (the attribute list, a table view, the
 * calendar's summary). They wear the Temple's neon on its glass panels.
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
function niceTicks(max: number): number[] {
  if (!(max > 0)) return [0, 50, 100];
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, ([1, 2, 5, 10].find((m) => m * power >= rough) ?? 10) * power);
  const ticks: number[] = [];
  for (let v = 0; v < max + step; v += step) ticks.push(v);
  return ticks;
}

/** A smooth line through the points that never overshoots them (monotone cubic). */
function smoothPath(points: [number, number][]): string {
  const n = points.length;
  if (n === 0) return '';
  if (n === 1) return `M${points[0][0]},${points[0][1]}`;
  const dx: number[] = [];
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = points[i + 1][0] - points[i][0];
    slope[i] = (points[i + 1][1] - points[i][1]) / (dx[i] || 1);
  }
  const t: number[] = new Array(n);
  t[0] = slope[0];
  t[n - 1] = slope[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = slope[i - 1] * slope[i] <= 0 ? 0 : (slope[i - 1] + slope[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (slope[i] === 0) {
      t[i] = 0;
      t[i + 1] = 0;
      continue;
    }
    const a = t[i] / slope[i];
    const b = t[i + 1] / slope[i];
    const s = a * a + b * b;
    if (s > 9) {
      const k = 3 / Math.sqrt(s);
      t[i] = k * a * slope[i];
      t[i + 1] = k * b * slope[i];
    }
  }
  const f = (v: number) => v.toFixed(1);
  let d = `M${f(points[0][0])},${f(points[0][1])}`;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[i + 1];
    const h = dx[i] / 3;
    d += `C${f(x0 + h)},${f(y0 + t[i] * h)} ${f(x1 - h)},${f(y1 - t[i + 1] * h)} ${f(x1)},${f(y1)}`;
  }
  return d;
}

// ---- Panel ------------------------------------------------------------------------

interface PanelProps {
  title: string;
  subtitle?: string;
  /** Controls on the title's row (a segmented control). */
  controls?: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

/** A glass panel with a title, whose charts can show a tooltip inside it. */
export function TemplePanel({ title, subtitle, controls, footer, className = '', children }: PanelProps) {
  return (
    <section className={`temple-glass temple-panel ${className}`} aria-label={title}>
      <header className="temple-panel__head">
        <div>
          <h3 className="temple-panel__title">{title}</h3>
          {subtitle && <p className="temple-panel__sub">{subtitle}</p>}
        </div>
        {controls}
      </header>
      <TipHost className="temple-panel__body">{children}</TipHost>
      {footer}
    </section>
  );
}

/** The area a chart's tooltip stays inside. */
export function TipHost({ className, children }: { className?: string; children: React.ReactNode }) {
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

  // Keep the tooltip inside: above the pointer, or below it near the top edge.
  useLayoutEffect(() => {
    const el = tipRef.current;
    const body = bodyRef.current;
    if (!el || !body || !tip) return;
    const left = Math.min(Math.max(tip.x - el.offsetWidth / 2, 0), body.clientWidth - el.offsetWidth);
    const top = tip.y - el.offsetHeight - 12 < -8 ? tip.y + 18 : tip.y - el.offsetHeight - 12;
    el.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }, [tip]);

  return (
    <div className={`temple-tip-host ${className ?? ''}`} ref={bodyRef}>
      <TipContext.Provider value={api}>{children}</TipContext.Provider>
      {tip && (
        <div className="temple-tip" role="tooltip" ref={tipRef}>
          <strong>{tip.title}</strong>
          {tip.lines.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </div>
      )}
    </div>
  );
}

/** Props that give an element a hover and focus tooltip. */
export function useTip() {
  const api = useContext(TipContext);
  return {
    api,
    on: (tip: Tip) => ({
      onPointerMove: (e: React.PointerEvent) => api.show(e.clientX, e.clientY, tip),
      onPointerLeave: api.hide,
      onFocus: (e: React.FocusEvent<Element>) => {
        const r = e.currentTarget.getBoundingClientRect();
        api.show(r.left + r.width / 2, r.top, tip);
      },
      onBlur: api.hide,
    }),
  };
}

// ---- Attributes radar ------------------------------------------------------------------

const RADAR = { w: 360, h: 322, cx: 180, cy: 170, r: 112 };

/** A round top for the radar's scale (levels), never under 5. */
function radarTop(max: number): number {
  for (const top of [5, 10, 15, 20, 30, 40, 50, 75, 100]) if (max <= top) return top;
  return Math.ceil(max / 50) * 50;
}

/**
 * The five attributes round a pentagon, by level (with the way to the next one), from the centre out.
 * A later stage shows where you stand against others here instead; the levels stay on the bars.
 */
export function AttributeRadar({ xp, onOpen }: { xp: Record<AttributeKey, number>; onOpen?: (key: AttributeKey) => void }) {
  const { on } = useTip();
  const id = useId().replace(/:/g, '');
  const shapeRef = useRef<SVGGElement>(null);
  // Each value glides to its new size as XP comes in.
  const shownXp: Record<AttributeKey, number> = {
    vitality: useCountUp(xp.vitality),
    knowledge: useCountUp(xp.knowledge),
    spirit: useCountUp(xp.spirit),
    dexterity: useCountUp(xp.dexterity),
    endurance: useCountUp(xp.endurance),
  };
  const levels = Object.fromEntries(ATTRIBUTES.map((a) => [a.key, levelOf(shownXp[a.key])])) as Record<AttributeKey, ReturnType<typeof levelOf>>;
  const values = ATTRIBUTES.map((a) => levels[a.key].level + levels[a.key].share);
  const top = radarTop(Math.max(...values));
  const { cx, cy, r } = RADAR;
  const n = ATTRIBUTES.length;
  const angle = (i: number) => -Math.PI / 2 + (i * 2 * Math.PI) / n;
  const at = (i: number, radius: number): [number, number] => [cx + radius * Math.cos(angle(i)), cy + radius * Math.sin(angle(i))];
  const polygon = (radii: number[]) =>
    radii.map((radius, i) => at(i, radius)).map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('') + 'Z';
  const nothingYet = ATTRIBUTES.every((a) => xp[a.key] <= 0);

  // The shape grows out of the centre when the Temple opens.
  useGSAP(() => {
    if (!shapeRef.current || prefersReducedMotion()) return;
    gsap.from(shapeRef.current, { scale: 0.15, autoAlpha: 0, svgOrigin: `${cx} ${cy}`, duration: 0.7, delay: 0.15, ease: EASE.out });
  }, []);

  const summary = ATTRIBUTES.map((a) => `${a.label} level ${levelOf(xp[a.key]).level}`).join(', ');

  return (
    <div className="temple-radar">
      <svg viewBox={`0 0 ${RADAR.w} ${RADAR.h}`} role="group" aria-label={`Your attributes: ${summary}.`}>
        <defs>
          <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" className="temple-radar__stop-a" />
            <stop offset="100%" className="temple-radar__stop-b" />
          </linearGradient>
          <radialGradient id={`${id}-core`}>
            <stop offset="0%" className="temple-radar__core-a" />
            <stop offset="100%" className="temple-radar__core-b" />
          </radialGradient>
        </defs>
        <circle cx={cx} cy={cy} r={r * 0.9} fill={`url(#${id}-core)`} />
        {[0.2, 0.4, 0.6, 0.8, 1].map((f) => (
          <path key={f} className={f === 1 ? 'temple-radar__rim' : 'temple-radar__ring'} d={polygon(ATTRIBUTES.map(() => r * f))} />
        ))}
        {ATTRIBUTES.map((a, i) => {
          const [x, y] = at(i, r);
          return <line key={a.key} className="temple-radar__spoke" x1={cx} y1={cy} x2={x} y2={y} />;
        })}
        {/* The scale in levels, just outside the rings' edge between the first two corners. */}
        {[0.6, 1].map((f) => {
          const [ax, ay] = at(0, r * f);
          const [bx, by] = at(1, r * f);
          const out = -Math.PI / 2 + Math.PI / n;
          return (
            <text key={f} className="temple-radar__scale" x={(ax + bx) / 2 + 7 * Math.cos(out)} y={(ay + by) / 2 + 7 * Math.sin(out)}>
              Lv {Math.round(top * f)}
            </text>
          );
        })}
        <g ref={shapeRef}>
          <path className="temple-radar__shape" d={polygon(values.map((v) => (r * v) / top))} fill={`url(#${id}-fill)`} />
          {ATTRIBUTES.map((a, i) => {
            const [x, y] = at(i, (r * values[i]) / top);
            return <circle key={a.key} className="temple-radar__dot" cx={x} cy={y} r={4.5} fill={attributeColor(a.key)} />;
          })}
        </g>
        {ATTRIBUTES.map((a, i) => {
          const [x, y] = at(i, r + 24);
          const anchor = x > cx + 6 ? 'start' : x < cx - 6 ? 'end' : 'middle';
          // Top label sits above its corner, the bottom two below theirs.
          const lift = i === 0 ? -10 : y > cy + r * 0.5 ? 8 : 0;
          const level = levels[a.key];
          const tip = { title: `${a.label}: level ${level.level}`, lines: [`${xp[a.key].toLocaleString()} XP in all`, a.about] };
          const [vx, vy] = at(i, (r * values[i]) / top);
          const open = onOpen ? () => onOpen(a.key) : undefined;
          return (
            <g key={a.key}>
              <circle className="temple-radar__hit" cx={vx} cy={vy} r={14} {...on(tip)} onClick={open} />
              <g
                className="temple-radar__label"
                tabIndex={0}
                role={open ? 'button' : undefined}
                aria-label={`${a.label}: level ${level.level}. ${a.about}.${open ? ' Show details.' : ''}`}
                data-clickable={open ? '' : undefined}
                {...on(tip)}
                onClick={open}
                onKeyDown={(e) => {
                  if (open && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    open();
                  }
                }}
              >
                <rect x={anchor === 'start' ? x - 4 : anchor === 'end' ? x - 80 : x - 42} y={y + lift - 20} width={84} height={40} fill="transparent" />
                <text x={x} y={y + lift - 5} textAnchor={anchor} className="temple-radar__name">
                  {a.label}
                </text>
                <text x={x} y={y + lift + 13} textAnchor={anchor} className="temple-radar__value">
                  Lv {level.level}
                </text>
              </g>
            </g>
          );
        })}
      </svg>
      {nothingYet && <p className="temple-radar__empty">Your attributes grow as you earn XP.</p>}
    </div>
  );
}

// ---- XP over time ------------------------------------------------------------------------

interface XpChartProps {
  points: DayPoint[];
  /** The x-axis label of a point. */
  label: (point: DayPoint) => string;
  /** The tooltip's title for a point. */
  title: (point: DayPoint) => string;
  ariaLabel: string;
  height?: number;
  /** One attribute's colour instead of the Temple's violet-to-pink. */
  tone?: string;
  /** What a point's number says in its tooltip ("1,240 XP" unless told otherwise: the Body tab's steps, hours, Energy). */
  valueText?: (point: DayPoint) => string;
  /** Where the scale starts, when not at 0 (bests and bodyweight change little against their size). */
  floor?: number;
}

/** XP earned per day or per week as one smooth glowing line with its wash. */
export function XpChart({ points, label, title, ariaLabel, height = 224, tone, valueText = (p) => `${p.xp.toLocaleString()} XP`, floor = 0 }: XpChartProps) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useWidth(ref);
  const { api } = useTip();
  const id = useId().replace(/:/g, '');
  const [active, setActive] = useState<number | null>(null);
  const n = points.length;
  const ticks = niceTicks(Math.max(0, ...points.map((p) => p.xp - floor))).map((t) => t + floor);
  const top = ticks[ticks.length - 1];
  const m = { top: 14, right: 14, bottom: 28, left: 40 };
  const innerW = Math.max(0, width - m.left - m.right);
  const innerH = height - m.top - m.bottom;
  const x = (i: number) => m.left + (n <= 1 ? innerW / 2 : (innerW * i) / (n - 1));
  const y = (v: number) => m.top + innerH - ((v - floor) / Math.max(1e-9, top - floor)) * innerH;
  const coords = points.map((p, i) => [x(i), y(p.xp)] as [number, number]);
  const line = smoothPath(coords);
  const area = n ? `${line}L${x(n - 1).toFixed(1)},${(m.top + innerH).toFixed(1)}L${x(0).toFixed(1)},${(m.top + innerH).toFixed(1)}Z` : '';
  // Label every k-th point, counted back from the latest so it's always labelled.
  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(innerW / 64))));

  const showAt = (i: number) => {
    setActive(i);
    const box = ref.current?.getBoundingClientRect();
    if (box) api.show(box.left + x(i), box.top + y(points[i].xp), { title: title(points[i]), lines: [valueText(points[i])] });
  };
  const clear = () => {
    setActive(null);
    api.hide();
  };
  const focus = active ?? n - 1;

  return (
    <div ref={ref} className="temple-chart">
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
          <defs>
            <linearGradient id={`${id}-wash`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" className="temple-chart__wash-top" style={tone ? { stopColor: tone } : undefined} />
              <stop offset="100%" className="temple-chart__wash-bottom" style={tone ? { stopColor: tone } : undefined} />
            </linearGradient>
            <linearGradient id={`${id}-stroke`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" className="temple-chart__stroke-a" style={tone ? { stopColor: tone } : undefined} />
              <stop offset="100%" className="temple-chart__stroke-b" style={tone ? { stopColor: tone } : undefined} />
            </linearGradient>
          </defs>
          {ticks.map((t) => (
            <g key={t}>
              <line className={t === floor ? 'temple-chart__baseline' : 'temple-chart__grid'} x1={m.left} x2={m.left + innerW} y1={y(t)} y2={y(t)} />
              <text className="temple-chart__axis" x={m.left - 8} y={y(t)} textAnchor="end" dominantBaseline="middle">
                {t.toLocaleString()}
              </text>
            </g>
          ))}
          {points.map((p, i) =>
            (n - 1 - i) % every === 0 ? (
              <text key={p.key} className="temple-chart__axis" x={x(i)} y={height - 8} textAnchor={n > 1 && i === 0 ? 'start' : i === n - 1 && n > 1 ? 'end' : 'middle'}>
                {label(p)}
              </text>
            ) : null,
          )}
          <path d={area} fill={`url(#${id}-wash)`} />
          {active !== null && <line className="temple-chart__crosshair" x1={x(active)} x2={x(active)} y1={m.top} y2={m.top + innerH} />}
          <path className="temple-chart__line" d={line} stroke={`url(#${id}-stroke)`} />
          <circle className="temple-chart__dot" cx={x(focus)} cy={y(points[focus].xp)} r={4.5} style={tone ? { fill: tone } : undefined} />
          <rect
            x={m.left}
            y={m.top}
            width={innerW}
            height={innerH}
            fill="transparent"
            onPointerMove={(e) => {
              const box = ref.current?.getBoundingClientRect();
              if (!box) return;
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

/** The same points as a table (the chart's twin). */
export function XpTable({ points, label, valueLabel = 'XP', valueText = (p) => p.xp.toLocaleString() }: { points: DayPoint[]; label: (point: DayPoint) => string; valueLabel?: string; valueText?: (point: DayPoint) => string }) {
  return (
    <div className="temple-table-wrap">
      <table className="temple-table">
        <thead>
          <tr>
            <th scope="col">When</th>
            <th scope="col" data-numeric="">
              {valueLabel}
            </th>
          </tr>
        </thead>
        <tbody>
          {[...points].reverse().map((p) => (
            <tr key={p.key}>
              <th scope="row">{label(p)}</th>
              <td data-numeric="">{valueText(p)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---- Activity calendar ------------------------------------------------------------------

interface CalendarProps {
  /** XP on a day (YYYY-MM-DD). */
  xpOn: (day: string) => number;
  today: string;
  /** The first day of this week (the person's own week start). */
  thisWeek: string;
  weeks: number;
  /** Weekday names in week order. */
  weekdays: string[];
  /** A day written out, e.g. "Tue 6 Oct". */
  dayLabel: (date: Date) => string;
  monthLabel: (date: Date) => string;
}

/** A square per day for the last weeks, brighter the more XP it brought. */
export function ActivityCalendar({ xpOn, today, thisWeek, weeks, weekdays, dayLabel, monthLabel }: CalendarProps) {
  const { api } = useTip();
  const gridRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<{ col: number; row: number } | null>(null);
  const firstWeek = addDays(thisWeek, -(weeks - 1) * 7);
  const keyAt = (col: number, row: number) => addDays(firstWeek, col * 7 + row);
  const visible = Array.from({ length: weeks * 7 }, (_, i) => keyAt(Math.floor(i / 7), i % 7)).filter((k) => daysBetween(k, today) >= 0);
  const max = Math.max(0, ...visible.map((k) => xpOn(k)));
  const level = (xp: number) => (xp <= 0 || max <= 0 ? 0 : Math.min(4, Math.max(1, Math.ceil((4 * xp) / max))));
  const activeDays = visible.filter((k) => xpOn(k) > 0).length;

  // A month's name over the week its first day falls in.
  const months = Array.from({ length: weeks }, (_, col) => {
    const start = keyAt(col, 0);
    for (let d = 0; d < 7; d++) {
      const date = dateOf(addDays(start, d));
      if (date.getDate() === 1) return monthLabel(date);
    }
    return col === 0 ? monthLabel(dateOf(start)) : '';
  });
  if (months[0] && months[1]) months[0] = '';

  const tipFor = (key: string): Tip => {
    const xp = xpOn(key);
    return { title: dayLabel(dateOf(key)), lines: [xp > 0 ? `${xp.toLocaleString()} XP` : 'No XP'] };
  };
  const showCell = (col: number, row: number) => {
    const key = keyAt(col, row);
    if (daysBetween(key, today) < 0) return;
    setActive({ col, row });
    const cell = gridRef.current?.querySelector<HTMLElement>(`[data-cell="${col}-${row}"]`);
    const r = cell?.getBoundingClientRect();
    if (r) api.show(r.left + r.width / 2, r.top, tipFor(key));
  };
  const clear = () => {
    setActive(null);
    api.hide();
  };
  const todayCol = Math.floor(daysBetween(firstWeek, today) / 7);
  const todayRow = daysBetween(firstWeek, today) % 7;

  return (
    <div className="temple-cal-wrap">
      <div
        ref={gridRef}
        className="temple-cal"
        style={{ gridTemplateColumns: `1.1rem repeat(${weeks}, minmax(0, 1fr))` }}
        role="group"
        tabIndex={0}
        aria-label={`XP on each of the last ${weeks} weeks' days: XP on ${activeDays} of them. Use the arrow keys to move between days.`}
        onFocus={() => showCell(active?.col ?? todayCol, active?.row ?? todayRow)}
        onBlur={clear}
        onKeyDown={(e) => {
          const at = active ?? { col: todayCol, row: todayRow };
          const move: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
          const step = move[e.key];
          if (!step) return;
          e.preventDefault();
          const col = Math.min(weeks - 1, Math.max(0, at.col + step[0]));
          const row = Math.min(6, Math.max(0, at.row + step[1]));
          showCell(col, row);
        }}
        onPointerLeave={clear}
      >
        <span />
        {months.map((name, col) => (
          <span key={`m${col}`} className="temple-cal__month">
            {name}
          </span>
        ))}
        {weekdays.map((weekday, row) => (
          <React.Fragment key={`r${row}`}>
            <span className="temple-cal__weekday">{weekday}</span>
            {Array.from({ length: weeks }, (_, col) => {
              const key = keyAt(col, row);
              const future = daysBetween(key, today) < 0;
              return (
                <span
                  key={key}
                  data-cell={`${col}-${row}`}
                  className="temple-cal__day"
                  data-level={future ? undefined : level(xpOn(key))}
                  data-future={future ? '' : undefined}
                  data-today={key === today ? '' : undefined}
                  data-active={active?.col === col && active.row === row ? '' : undefined}
                  onPointerMove={future ? undefined : () => showCell(col, row)}
                />
              );
            })}
          </React.Fragment>
        ))}
      </div>
      <div className="temple-cal__foot">
        <span>
          XP on {activeDays} of the last {visible.length} days
        </span>
        <span className="temple-cal__key" aria-hidden="true">
          Less
          {[0, 1, 2, 3, 4].map((l) => (
            <span key={l} className="temple-cal__day" data-level={l} />
          ))}
          More
        </span>
      </div>
    </div>
  );
}
