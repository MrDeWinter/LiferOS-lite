import React, { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, BarChart3, Dumbbell, Footprints, HeartPulse, Minus, Moon, Smartphone, Table2 } from 'lucide-react';
import { dateLocale, startOfWeek } from '../../lib/region';
import { dateOf, dayKey } from '../../lib/temple/days';
import { bodyView, type BodyDay, type BodyView as Body } from '../../lib/temple/body';
import { HEALTH_KINDS, hoursAndMinutes, STEPS_FLOOR, STEPS_PER_XP, WORKOUT_MIN_MINUTES } from '../../lib/temple/health';
import { bodyItemId, useHealth } from '../../lib/temple/healthStore';
import type { TempleBody } from '../../lib/temple/record';
import { useTemple } from '../../lib/temple/store';
import { useWorkouts } from '../../lib/training/workoutStore';
import type { DayPoint } from '../../lib/temple/derive';
import { openSettings } from '../../lib/settings';
import { SegmentedControl } from '../ui/SegmentedControl';
import { TemplePanel, XpChart, XpTable } from './TempleCharts';
import { BodyYou } from './BodyYou';
import { dayWords, shortDate, timeAt } from './format';

/**
 * The Temple's Body tab: the health data the person's phone brings from Health Connect (LiferCompanion), worked out
 * in lib/temple/body.ts the same way the phone shows it. Energy with why, today against their own normal, last night,
 * workouts, and the last 30 days. Before anything has come in, how to connect the phone and what happens to the data.
 */

const weekStartOf = (day: string) => dayKey(startOfWeek(dateOf(day)));
const clock = (minutes: number) => {
  const d = new Date();
  d.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  return d.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' });
};
const n = (v: number, digits = 0) => v.toLocaleString(dateLocale(), { maximumFractionDigits: digits });

export const BodyView: React.FC = () => {
  const days = useHealth((s) => s.days);
  const phone = useHealth((s) => s.phone);
  const status = useHealth((s) => s.status);
  const onlineMissing = useHealth((s) => s.onlineMissing);
  const templeDays = useTemple((s) => s.days);
  const personId = useTemple((s) => s.personId) ?? '';
  const given = useTemple((s) => s.items.find((i): i is TempleBody => i.kind === 'body' && i.id === bodyItemId(s.personId ?? '')));
  // Worked out again when the data changes, and each minute for Energy through the day.
  const [minute, setMinute] = useState(() => Math.floor(Date.now() / 60_000));
  React.useEffect(() => {
    const timer = window.setInterval(() => setMinute(Math.floor(Date.now() / 60_000)), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const workouts = useWorkouts((s) => s.workouts);
  const body = useMemo(() => bodyView(days, templeDays, phone, weekStartOf, new Date(minute * 60_000), given, workouts), [days, templeDays, phone, minute, given, workouts]);

  if (status !== 'ready') return <p className="temple-empty">Opening your health data…</p>;
  if (!body.connected)
    return (
      <>
        <Connect />
        <div className="temple-row temple-row--one">
          <BodyYou body={body} personId={personId} />
        </div>
      </>
    );
  return (
    <>
      <EnergyPanel body={body} />
      <section className="temple-tiles" aria-label="Today">
        <StepsTile body={body} />
        <SleepTile body={body} />
        <WorkoutsTile body={body} />
        <HeartTile body={body} />
      </section>
      <div className="temple-row">
        <History body={body} />
        <MorePanel body={body} />
      </div>
      <div className="temple-row temple-row--one">
        <BodyYou body={body} personId={personId} />
      </div>
      <Source body={body} onlineMissing={onlineMissing} />
    </>
  );
};

// ---- Before anything came in ----------------------------------------------------------------------------------------

const Connect: React.FC = () => (
  <TemplePanel title="Bring in your health from your phone" subtitle="Steps, workouts, sleep, heart and more, from Health Connect on Android">
    <div className="body-connect">
      <ol className="body-connect__steps">
        <li>
          Install LiferCompanion on your phone (Settings → Phone → <button type="button" className="body-link" onClick={() => openSettings('phone')}>Set up a phone</button>).
        </li>
        <li>On the phone, open the Temple, then Body, and tap <strong>Connect Health Connect</strong>. Android asks which data LiferCompanion may read.</li>
        <li>From then on it brings your days in whenever it’s open, and in the background if you allow that too.</li>
      </ol>
      <div className="body-connect__rules">
        <h4>How it earns XP (Vitality)</h4>
        <ul>
          <li>
            <strong>Conditioning:</strong> 1 XP for every {STEPS_PER_XP} steps past {n(STEPS_FLOOR)}; beating your own 30-day average 10 more, and 1 for every 5% above it (20 at most); workouts of {WORKOUT_MIN_MINUTES} minutes or more 2 XP a minute; a week with more workout time than the last 15.
          </li>
          <li>
            <strong>Recovery:</strong> 7 to 9 hours asleep 40 XP (20 within an hour of that); to bed within 45 minutes of your usual time 10.
          </li>
          <li>
            <strong>Fuel:</strong> 2 XP for every 250 ml of water, 20 at most.
          </li>
          <li>
            <strong>Effort:</strong> with your height, weight, sex and birth year (below), steps and workouts count up to ×1.5 for a body they take more out of, and a workout’s vigorous minutes count double.
          </li>
        </ul>
        <p>The first time, your phone brings the last month for your normal and the charts; XP counts from the last 7 days. Only daily totals go online; the hour by hour stays on your devices.</p>
      </div>
    </div>
  </TemplePanel>
);

// ---- Energy -----------------------------------------------------------------------------------------------------------

const EnergyRing: React.FC<{ value: number | null }> = ({ value }) => {
  const r = 52;
  const c = 2 * Math.PI * r;
  const share = value === null ? 0 : Math.max(0, Math.min(1, value / 100));
  return (
    <svg className="body-ring" viewBox="0 0 128 128" role="img" aria-label={value === null ? 'No Energy yet' : `Energy ${value} of 100`}>
      <circle className="body-ring__track" cx="64" cy="64" r={r} />
      <circle className="body-ring__fill" cx="64" cy="64" r={r} strokeDasharray={`${(share * c).toFixed(1)} ${c.toFixed(1)}`} transform="rotate(-90 64 64)" />
      <text className="body-ring__value" x="64" y="62" textAnchor="middle" dominantBaseline="middle">
        {value ?? '–'}
      </text>
      <text className="body-ring__unit" x="64" y="88" textAnchor="middle">
        Energy
      </text>
    </svg>
  );
};

const effectIcon = { up: <ArrowUpRight size={13} />, down: <ArrowDownRight size={13} />, even: <Minus size={13} /> };

const EnergyPanel: React.FC<{ body: Body }> = ({ body }) => {
  const e = body.energy;
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const today = dateOf(body.day);
  const points: DayPoint[] = e.curve.map((p) => {
    const date = new Date(today);
    date.setHours(0, p.minute);
    return { key: `m${p.minute}`, date, xp: p.value };
  });
  const hour = (p: DayPoint) => clock(p.date.getHours() * 60 + p.date.getMinutes());
  return (
    <section className="temple-glass body-energy" aria-label="Energy">
      <div className="body-energy__gauge">
        <EnergyRing value={e.now} />
        <div className="body-energy__words">
          <span className="body-energy__label">{e.now === null ? 'Not enough to go on yet' : e.label}</span>
          {e.morning !== null && e.wokeAt !== null && (
            <span className="body-energy__morning">
              {e.morning} when you woke at {clock(e.wokeAt)}
            </span>
          )}
        </div>
      </div>
      <div className="body-energy__why">
        {e.reasons.length > 0 && (
          <ul className="body-reasons">
            {e.reasons.map((r) => (
              <li key={r.text} data-effect={r.effect}>
                <span aria-hidden="true">{effectIcon[r.effect]}</span>
                {r.text}
              </li>
            ))}
          </ul>
        )}
        {e.missing.map((m) => (
          <p key={m} className="body-note">
            {m}
          </p>
        ))}
        <p className="body-note">An estimate from your sleep, heart and activity, compared with your own normal; not a medical measure.</p>
      </div>
      {points.length > 1 && (
        <div className="body-energy__curve">
          <div className="body-energy__curve-head">
            <span className="temple-panel__sub">Through today</span>
            <SegmentedControl
              size="small"
              ariaLabel="Show Energy through today as"
              value={view}
              onChange={setView}
              options={[
                { value: 'chart', label: <BarChart3 size={13} />, title: 'Chart' },
                { value: 'table', label: <Table2 size={13} />, title: 'Table' },
              ]}
            />
          </div>
          {view === 'chart' ? (
            <XpChart points={points} label={hour} title={hour} ariaLabel="Energy through today" height={150} tone="var(--attr-vitality)" valueText={(p) => `Energy ${p.xp}`} />
          ) : (
            <XpTable points={points} label={hour} valueLabel="Energy" />
          )}
        </div>
      )}
    </section>
  );
};

// ---- Today's tiles --------------------------------------------------------------------------------------------------

const BodyTile: React.FC<{ icon: React.ReactNode; label: string; value: string; unit?: string; detail: string; up?: boolean }> = ({ icon, label, value, unit, detail, up }) => (
  <div className="temple-glass temple-tile body-tile">
    <div className="temple-tile__head">
      <span className="temple-tile__label">{label}</span>
      <span className="temple-tile__icon" aria-hidden="true">
        {icon}
      </span>
    </div>
    <div className="temple-tile__value">
      {value}
      {unit && <span className="temple-tile__unit"> {unit}</span>}
    </div>
    <p className="temple-tile__detail" data-tone={up ? 'up' : undefined} title={detail}>
      {detail}
    </p>
  </div>
);

const StepsTile: React.FC<{ body: Body }> = ({ body }) => {
  const { steps, stepsNormal } = body.today;
  if (steps === undefined) return <BodyTile icon={<Footprints size={16} />} label="Steps" value="–" detail="None from your phone today yet" />;
  const pct = stepsNormal ? Math.round((steps / stepsNormal - 1) * 100) : null;
  return (
    <BodyTile
      icon={<Footprints size={16} />}
      label="Steps"
      value={n(steps)}
      detail={stepsNormal ? (steps >= stepsNormal ? `${pct}% above your normal of ${n(stepsNormal)}` : `${n(stepsNormal - steps)} to your normal of ${n(stepsNormal)}`) : 'Your normal shows after a week'}
      up={Boolean(stepsNormal && steps >= stepsNormal)}
    />
  );
};

const SleepTile: React.FC<{ body: Body }> = ({ body }) => {
  const s = body.sleep;
  if (!s) return <BodyTile icon={<Moon size={16} />} label="Last night" value="–" detail="Wear your watch or ring to bed" />;
  return <BodyTile icon={<Moon size={16} />} label={s.day === body.day ? 'Last night' : 'The night before'} value={hoursAndMinutes(s.asleepMin)} detail={`Asleep ${clock(s.bedtime)} to ${clock(s.wake)}`} up={s.asleepMin >= 420 && s.asleepMin <= 540} />;
};

const WorkoutsTile: React.FC<{ body: Body }> = ({ body }) => {
  const { minutes, lastWeek } = body.week;
  return (
    <BodyTile
      icon={<Dumbbell size={16} />}
      label="Workouts this week"
      value={hoursAndMinutes(minutes)}
      detail={lastWeek ? (minutes > lastWeek ? `More than last week (${hoursAndMinutes(lastWeek)})` : `${hoursAndMinutes(lastWeek - minutes)} to beat last week`) : 'Workouts of 10 minutes or more'}
      up={minutes > lastWeek && minutes > 0}
    />
  );
};

const HeartTile: React.FC<{ body: Body }> = ({ body }) => {
  const { restingHr, restingNormal, hrv, hrvNormal } = body.today;
  if (restingHr === undefined && hrv === undefined) return <BodyTile icon={<HeartPulse size={16} />} label="Heart" value="–" detail="A watch measures resting heart rate" />;
  const detail = [
    restingNormal !== undefined && restingHr !== undefined ? `normal ${restingNormal}` : null,
    hrv !== undefined ? `HRV ${n(hrv)} ms${hrvNormal ? ` (normal ${hrvNormal})` : ''}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return <BodyTile icon={<HeartPulse size={16} />} label="Resting heart rate" value={restingHr !== undefined ? String(restingHr) : '–'} unit={restingHr !== undefined ? 'bpm' : undefined} detail={detail || 'Your normal shows after a few days'} />;
};

// ---- The last 30 days -----------------------------------------------------------------------------------------------

type Metric = 'steps' | 'sleep' | 'energy' | 'heart' | 'workouts' | 'weight';
const METRICS: { value: Metric; label: string; read: (d: BodyDay) => number | undefined; text: (v: number) => string; column: string }[] = [
  { value: 'steps', label: 'Steps', read: (d) => d.steps, text: (v) => `${n(v)} steps`, column: 'Steps' },
  { value: 'sleep', label: 'Sleep', read: (d) => (d.asleepMin === undefined ? undefined : Math.round((d.asleepMin / 60) * 10) / 10), text: (v) => `${hoursAndMinutes(v * 60)} asleep`, column: 'Hours asleep' },
  { value: 'energy', label: 'Energy', read: (d) => d.energy, text: (v) => `Energy ${v} when you woke`, column: 'Energy' },
  { value: 'heart', label: 'Resting heart', read: (d) => d.restingHr, text: (v) => `${v} bpm resting`, column: 'Resting bpm' },
  { value: 'workouts', label: 'Workouts', read: (d) => d.workoutMin, text: (v) => `${hoursAndMinutes(v)} of workouts`, column: 'Minutes' },
  { value: 'weight', label: 'Weight', read: (d) => d.weightKg, text: (v) => `${n(v, 1)} kg`, column: 'kg' },
];

const History: React.FC<{ body: Body }> = ({ body }) => {
  const available = METRICS.filter((m) => body.days.some((d) => m.read(d) !== undefined));
  const [metric, setMetric] = useState<Metric>('steps');
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const chosen = available.find((m) => m.value === metric) ?? available[0];
  if (!chosen) return <TemplePanel title="The last 30 days">{<p className="temple-empty">Your days show here as your phone brings them.</p>}</TemplePanel>;
  const points: DayPoint[] = body.days.flatMap((d) => {
    const v = chosen.read(d);
    return v === undefined ? [] : [{ key: d.day, date: dateOf(d.day), xp: v }];
  });
  const day = (p: DayPoint) => dayWords(p.key, body.day);
  return (
    <TemplePanel
      title="The last 30 days"
      subtitle="Each day your phone brought"
      controls={
        <div className="temple-panel__controls">
          <SegmentedControl size="small" ariaLabel="Show" value={chosen.value} onChange={setMetric} options={available.map((m) => ({ value: m.value, label: m.label }))} />
          <SegmentedControl
            size="small"
            ariaLabel="Show the last 30 days as"
            value={view}
            onChange={setView}
            options={[
              { value: 'chart', label: <BarChart3 size={13} />, title: 'Chart' },
              { value: 'table', label: <Table2 size={13} />, title: 'Table' },
            ]}
          />
        </div>
      }
    >
      {view === 'chart' ? (
        <XpChart points={points} label={(p) => shortDate(p.date)} title={day} ariaLabel={`${chosen.label}, the last 30 days`} tone="var(--attr-vitality)" valueText={(p) => chosen.text(p.xp)} />
      ) : (
        <XpTable points={points} label={day} valueLabel={chosen.column} valueText={(p) => chosen.text(p.xp)} />
      )}
    </TemplePanel>
  );
};

/** The rest of today's numbers, and the week's workouts. */
const MorePanel: React.FC<{ body: Body }> = ({ body }) => {
  const t = body.today;
  const rows: [string, string][] = [];
  if (t.distanceM !== undefined) rows.push(['Distance', `${n(t.distanceM / 1000, 1)} km`]);
  if (t.floors !== undefined) rows.push(['Floors climbed', n(t.floors)]);
  const cal = body.calories;
  if (cal.total !== null) rows.push(['Calories burned', `${cal.totalEstimated ? 'about ' : ''}${n(cal.total)} so far`]);
  if (cal.active !== null) rows.push(['Active calories', `${cal.activeEstimated ? 'about ' : ''}${n(cal.active)}${cal.activeEstimated ? ' (from your steps and body)' : ''}`]);
  if (t.weightKg !== undefined) rows.push(['Weight', `${n(t.weightKg, 1)} kg${t.weightChange ? ` (${t.weightChange > 0 ? '+' : ''}${n(t.weightChange, 1)} in 30 days)` : ''}`]);
  if (t.bodyFatPct !== undefined) rows.push(['Body fat', `${n(t.bodyFatPct, 1)}%`]);
  if (t.waterMl !== undefined) rows.push(['Water', `${n(t.waterMl / 1000, 1)} L`]);
  if (t.kcalEaten !== undefined) rows.push(['Food', `${n(t.kcalEaten)} kcal${t.proteinG !== undefined ? `, ${n(t.proteinG)} g protein` : ''}`]);
  if (t.spo2 !== undefined) rows.push(['Blood oxygen', `${n(t.spo2, 1)}%`]);
  if (t.respiratoryRate !== undefined) rows.push(['Breathing rate', `${n(t.respiratoryRate, 1)} a minute`]);
  if (t.vo2max !== undefined) rows.push(['VO2 max', n(t.vo2max, 1)]);
  const s = body.sleep;
  return (
    <TemplePanel title="Today" subtitle={body.xpToday ? `+${n(body.xpToday)} XP from your body today` : 'And this week’s workouts'}>
      <div className="body-more">
        {s && (s.deepMin !== undefined || s.remMin !== undefined) && (
          <p className="body-note">
            Last night: {[s.deepMin !== undefined && `${hoursAndMinutes(s.deepMin)} deep`, s.lightMin !== undefined && `${hoursAndMinutes(s.lightMin)} light`, s.remMin !== undefined && `${hoursAndMinutes(s.remMin)} dream (REM)`, s.awakeMin && `awake ${hoursAndMinutes(s.awakeMin)}`]
              .filter(Boolean)
              .join(', ')}
            {s.usualBedtime !== null && `. Usually to bed about ${clock(Math.round(s.usualBedtime))}.`}
          </p>
        )}
        {rows.length > 0 && (
          <dl className="body-facts">
            {rows.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        )}
        <h4 className="body-more__title">Workouts, the last 7 days</h4>
        {body.workouts.length === 0 ? (
          <p className="body-note">None yet. Workouts your watch or an app records come in by themselves.</p>
        ) : (
          <ul className="body-workouts">
            {body.workouts.slice(0, 8).map((w) => (
              <li key={`${w.day}-${w.start}`}>
                <span className="body-workouts__what">
                  {w.label}
                  <span className="body-workouts__when">
                    {dayWords(w.day, body.day)}{timeAt(w.start)} · {hoursAndMinutes(w.minutes)}
                    {w.vigorous ? ` · ${w.vigorous} min vigorous` : ''}
                    {w.manual ? ' · added by hand' : ''}
                  </span>
                </span>
                <span className="body-workouts__xp">{w.xp ? `+${n(w.xp)} XP` : 'Under 10 min'}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </TemplePanel>
  );
};

/** Where it comes from, and what the phone may read. */
const Source: React.FC<{ body: Body; onlineMissing: boolean }> = ({ body, onlineMissing }) => {
  const p = body.phone;
  const kinds = p ? HEALTH_KINDS.filter((k) => p.granted.includes(k.key)).map((k) => k.label) : [];
  return (
    <p className="body-source">
      <Smartphone size={13} aria-hidden="true" />
      {p ? (
        <>
          From {p.name}, {new Date(p.at).toLocaleString(dateLocale(), { weekday: 'short', hour: '2-digit', minute: '2-digit' })}
          {kinds.length ? `. It may read ${kinds.join(', ').toLowerCase()}` : ''}
          {p.background ? ', also in the background.' : '; it brings them when it’s open.'}
        </>
      ) : (
        'From your phone.'
      )}{' '}
      {onlineMissing ? 'Online, the latest setup hasn’t been run yet, so this stays on this computer (Settings → Online setup).' : 'Only daily totals go online; the hour by hour stays on your devices.'}
    </p>
  );
};
