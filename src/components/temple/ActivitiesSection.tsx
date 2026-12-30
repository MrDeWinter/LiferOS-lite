import React, { useEffect, useMemo, useState } from 'react';
import { timeAt } from './format';
import { FileUp, Pencil, Plus, Smartphone, Target } from 'lucide-react';
import { CrmDialog, DialogButtons, FormField, SelectInput, TextArea, TextInput } from '../crm/forms';
import { SegmentedControl } from '../ui/SegmentedControl';
import { useTemple, saveItem, deleteItem } from '../../lib/temple/store';
import { newTempleId } from '../../lib/temple/actions';
import { addDays, dateOf, dayKey } from '../../lib/temple/days';
import { dateLocale, startOfWeek } from '../../lib/region';
import { confirmAction } from '../../lib/confirm';
import { saveTraining, useTraining } from '../../lib/training/actions';
import { useWorkouts } from '../../lib/training/workoutStore';
import { xpOfWorkout } from '../../lib/training/sync';
import { DEFAULT_GOAL_SPORTS, GEAR_WORDS, MILE, SHOES_REPLACE_AT_M, SPORT_WORDS, cleanGear, distanceWords, durationWords, gearDistances, gearWornOut, previewPoints, rateWords, type GearType, type TempleGear } from '../../lib/training/activity';
import { DISTANCE_SPORTS, isDistanceSport, type Sport } from '../../lib/training/track';
import type { Workout } from '../../lib/training/workout';
import { ActivityPage, sportIcon } from './ActivityPage';
import { HistoryFitness, HistoryHeatmap, HistoryLog, HistoryRecords, HistoryTotals } from './ActivityHistory';
import { actsOf, gearHistory, type GearHistory } from '../../lib/training/history';
import { ACTIVITIES_VIEW_KEY, onTempleOpen } from '../../lib/temple/open';
import { useTip, TipHost } from './TempleCharts';
import { ActivityImportDialog } from './ActivityImport';
import { SharingCard } from './SharingCard';
import './activities.css';

/**
 * Runs, walks, hikes and rides in the Temple's Training tab: this week's distance
 * against the person's own weekly distance (30 XP for reaching it), km or miles, their own highest heart rate (for the
 * zones), every activity with its route's shape, and their shoes and bikes with the distance done. They're recorded
 * with LiferCompanion on the phone; an activity's page is ActivityPage.tsx. Stage 2 adds the history beside Recent:
 * the training log, totals, records, fitness and the heatmap (ActivityHistory.tsx), and each piece of gear's distance
 * month by month.
 */

type View = 'recent' | 'log' | 'totals' | 'records' | 'fitness' | 'heatmap';
const VIEWS: { value: View; label: string }[] = [
  { value: 'recent', label: 'Recent' },
  { value: 'log', label: 'Log' },
  { value: 'totals', label: 'Totals' },
  { value: 'records', label: 'Records' },
  { value: 'fitness', label: 'Fitness' },
  { value: 'heatmap', label: 'Heatmap' },
];
const isView = (v: unknown): v is View => VIEWS.some((x) => x.value === v);
function savedView(): View {
  try {
    const v = localStorage.getItem(ACTIVITIES_VIEW_KEY);
    return isView(v) ? v : 'recent';
  } catch {
    return 'recent';
  }
}
export const ActivitiesSection: React.FC<{ openId: string | null; onOpen: (id: string | null) => void }> = ({ openId, onOpen }) => {
  const workouts = useWorkouts((s) => s.workouts);
  const training = useTraining();
  const items = useTemple((s) => s.items);
  useTemple((s) => s.days);
  const activities = useMemo(() => workouts.filter((w) => w.activity), [workouts]);
  const gear = useMemo(() => items.filter((i): i is TempleGear => i.kind === 'gear'), [items]);
  const [goalOpen, setGoalOpen] = useState(false);
  const [editingGear, setEditingGear] = useState<TempleGear | 'new' | null>(null);
  const [importing, setImporting] = useState(false);
  const unit = training.distanceUnit === 'mi' ? 'mi' : 'km';
  const personId = useTemple((s) => s.personId) ?? '';
  const acts = useMemo(() => actsOf(workouts), [workouts]);
  const [view, setViewState] = useState<View>(savedView);
  const setView = (next: View) => {
    setViewState(next);
    try {
      localStorage.setItem(ACTIVITIES_VIEW_KEY, next);
    } catch {
      /* remembered for this visit */
    }
  };
  useEffect(() => onTempleOpen((o) => isView(o.view) && setViewState(o.view)), []);
  const today = dayKey();
  const gearMonths = useMemo(() => new Map(gearHistory(gear, acts, today, 12).map((h) => [h.id, h])), [gear, acts, today]);

  const open = openId ? workouts.find((w) => w.id === openId && w.activity) : undefined;
  if (open) return <ActivityPage workout={open} onBack={() => onOpen(null)} />;

  const views = (
    <div className="activities-views">
      <SegmentedControl ariaLabel="Activities" size="small" value={view} onChange={setView} options={VIEWS} />
    </div>
  );
  if (view !== 'recent')
    return (
      <div className="activities">
        {views}
        {view === 'log' && <HistoryLog acts={acts} unit={unit} onOpen={(id) => onOpen(id)} />}
        {view === 'totals' && <HistoryTotals acts={acts} unit={unit} />}
        {view === 'records' && <HistoryRecords acts={acts} unit={unit} onOpen={(id) => onOpen(id)} />}
        {view === 'fitness' && <HistoryFitness acts={acts} personId={personId} />}
        {view === 'heatmap' && <HistoryHeatmap acts={acts} personId={personId} />}
      </div>
    );

  const weekFrom = dayKey(startOfWeek(dateOf(today)));
  const weekTo = addDays(weekFrom, 6);
  const goalSports = training.weekGoal?.sports ?? DEFAULT_GOAL_SPORTS;
  const weekMetres = activities.filter((w) => w.day >= weekFrom && w.day <= weekTo && goalSports.includes(w.activity!.sport)).reduce((m, w) => m + w.activity!.distanceM, 0);
  const goalM = (training.weekGoal?.km ?? 0) * 1000;
  const distances = gearDistances(gear, activities);

  return (
    <div className="activities">
      {views}
      <div className="temple-glass activities-week">
        <div className="activities-week__top">
          <div>
            <h4 className="temple-panel__title">This week</h4>
            <p className="activities-week__value">
              {distanceWords(weekMetres, unit, 1)}
              {training.weekGoal && <span> of {(goalM / (unit === 'mi' ? MILE : 1000)).toLocaleString('en-GB', { maximumFractionDigits: 1 })} {unit}</span>}
            </p>
            <p className="temple-panel__sub">
              {training.weekGoal ? `${goalSports.map((s) => SPORT_WORDS[s].plural.toLowerCase()).join(', ')}. Reaching it earns 30 XP.` : 'Set a weekly distance: reaching it earns 30 XP, on the day you pass it.'}
            </p>
          </div>
          <button type="button" className="temple-btn temple-btn--outline temple-small-btn" onClick={() => setGoalOpen(true)}>
            <Target size={12} /> {training.weekGoal ? 'Change' : 'Set a weekly distance'}
          </button>
        </div>
        {training.weekGoal && (
          <div className="activities-week__track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round((weekMetres / goalM) * 100))} aria-label="This week’s distance against your weekly distance">
            <span style={{ width: `${Math.min(100, (weekMetres / goalM) * 100)}%` }} />
          </div>
        )}
        <div className="activities-week__settings">
          <SegmentedControl ariaLabel="Distances in" shape="capsule" value={unit} onChange={(v) => saveTraining({ distanceUnit: v === 'mi' ? 'mi' : undefined })} options={[{ value: 'km', label: 'Kilometres' }, { value: 'mi', label: 'Miles' }]} />
          <MaxHeartRate value={training.maxHr} onChange={(maxHr) => saveTraining({ maxHr })} />
        </div>
        <fieldset className="activities-lookups">
          <legend>Looked up for each new activity</legend>
          <label>
            <input type="checkbox" checked={training.lookups?.weather !== false} onChange={(e) => saveTraining({ lookups: { ...training.lookups, weather: e.target.checked ? undefined : false } })} /> The weather when it started <span>(where it started, to about a kilometre, and the hour go to Open-Meteo)</span>
          </label>
          <label>
            <input type="checkbox" checked={Boolean(training.lookups?.ground)} onChange={(e) => saveTraining({ lookups: { ...training.lookups, ground: e.target.checked || undefined } })} /> Climbing from a map of the ground, when the phone has no barometer <span>(the route’s points go to Open-Meteo)</span>
          </label>
        </fieldset>
      </div>

      <div className="temple-glass activities-list">
        <div className="activities-gear__head">
          <h4 className="temple-panel__title">Activities</h4>
          <button type="button" className="temple-btn temple-btn--outline temple-small-btn" onClick={() => setImporting(true)}>
            <FileUp size={12} /> Bring in from files, Strava or Garmin
          </button>
        </div>
        {!activities.length && (
          <p className="temple-empty">
            <Smartphone size={13} aria-hidden="true" /> None yet. Record a workout with LiferCompanion on your phone (the Temple → Train → Record a workout): runs, walks, hikes and rides come here with their route; strength, intervals, yoga, swims and sport with their time and heart rate.
          </p>
        )}
        <ul>
          {activities.slice(0, 40).map((w) => (
            <ActivityRow key={w.id} workout={w} onOpen={() => onOpen(w.id)} />
          ))}
        </ul>
      </div>

      <div className="temple-glass activities-gear">
        <div className="activities-gear__head">
          <h4 className="temple-panel__title">Shoes and bikes</h4>
          <button type="button" className="temple-btn temple-btn--outline temple-small-btn" onClick={() => setEditingGear('new')}>
            <Plus size={12} /> Add
          </button>
        </div>
        {!gear.length && <p className="temple-empty">Add your shoes to see how far they’ve gone and when it’s time for new ones. On the phone, you pick them when you save an activity.</p>}
        <ul>
          {[...gear]
            .sort((a, b) => Number(Boolean(a.retired)) - Number(Boolean(b.retired)) || a.title.localeCompare(b.title))
            .map((g) => {
              const metres = distances.get(g.id) ?? 0;
              const worn = gearWornOut(g, metres) && !g.retired;
              return (
                <li key={g.id} className="activities-gear__row" data-retired={g.retired ? '' : undefined}>
                  <span className="activities-gear__what">
                    <span className="activities-gear__name">
                      {g.title}
                      {g.isDefault && !g.retired && <span className="activities-gear__tag">default</span>}
                      {g.retired && <span className="activities-gear__tag">retired</span>}
                    </span>
                    <span className="activities-gear__meta">
                      {GEAR_WORDS[g.type]} · {g.sports.map((s) => SPORT_WORDS[s].plural.toLowerCase()).join(', ')} · {distanceWords(metres, unit, 0)}
                      {g.replaceAtM ? ` of ${distanceWords(g.replaceAtM, unit, 0)}` : ''}
                    </span>
                    {g.replaceAtM && !g.retired && (
                      <span className="activities-gear__track" data-worn={worn ? '' : undefined} aria-hidden="true">
                        <span style={{ width: `${Math.min(100, (metres / g.replaceAtM) * 100)}%` }} />
                      </span>
                    )}
                    {worn && <span className="activities-gear__worn">They’ve reached the distance you set: time to think about new ones.</span>}
                    {gearMonths.get(g.id) && !g.retired && <GearMonths history={gearMonths.get(g.id)!} unit={unit} name={g.title} />}
                  </span>
                  <button type="button" className="icon-btn" onClick={() => setEditingGear(g)} aria-label={`Change ${g.title}`} title="Change">
                    <Pencil size={13} />
                  </button>
                </li>
              );
            })}
        </ul>
      </div>

      <SharingCard onOpen={(id) => onOpen(id)} />

      <GoalDialog open={goalOpen} onClose={() => setGoalOpen(false)} />
      <ActivityImportDialog open={importing} personId={personId} unit={unit} onClose={() => setImporting(false)} />
      <GearDialog gear={editingGear} unit={unit} onClose={() => setEditingGear(null)} />
    </div>
  );
};

/** A piece of gear's distance each month, the last 12 (one bar a month, a tooltip on each). */
const GearMonths: React.FC<{ history: GearHistory; unit: 'km' | 'mi'; name: string }> = ({ history, unit, name }) => {
  const most = Math.max(1, ...history.months.map((m) => m.metres));
  if (!history.months.some((m) => m.metres > 0)) return null;
  return (
    <TipHost className="activities-gear__months-host">
      <GearBars history={history} unit={unit} most={most} name={name} />
    </TipHost>
  );
};
const GearBars: React.FC<{ history: GearHistory; unit: 'km' | 'mi'; most: number; name: string }> = ({ history, unit, most, name }) => {
  const { on } = useTip();
  return (
    <span className="activities-gear__months" role="list" aria-label={`${name}: distance each month, the last 12`}>
      {history.months.map((m) => {
        const words = `${new Date(`${m.month}-15T12:00:00`).toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric' })}: ${distanceWords(m.metres, unit, 1)}`;
        return (
          <span key={m.month} role="listitem" tabIndex={0} aria-label={words} className="activities-gear__month" {...on({ title: words, lines: [] })}>
            <span style={{ height: `${Math.max(m.metres > 0 ? 8 : 0, (m.metres / most) * 100)}%` }} />
          </span>
        );
      })}
    </span>
  );
};

/** An activity in the list: its route's shape, what it was and came to, its XP. */
const ActivityRow: React.FC<{ workout: Workout; onOpen: () => void }> = ({ workout, onOpen }) => {
  const a = workout.activity!;
  const Icon = sportIcon(a.sport);
  const xp = xpOfWorkout(workout.id, workout.day);
  const points = previewPoints(a);
  return (
    <li>
      <button type="button" className="activities-row" onClick={onOpen}>
        <span className="activities-row__shape" aria-hidden="true">
          {points.length >= 2 ? <RouteShape points={points} /> : <Icon size={20} />}
        </span>
        <span className="activities-row__what">
          <span className="activities-row__title">{workout.title}</span>
          <span className="activities-row__meta">
            {new Date(`${workout.day}T12:00:00`).toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short' })}{timeAt(workout.startedAt)} · {isDistanceSport(a.sport) ? `${distanceWords(a.distanceM, a.splitUnit)} · ` : ''}{durationWords(a.movingS)}
            {a.distanceM >= 100 ? ` · ${rateWords(a.sport, a.movingS, a.distanceM, a.splitUnit)}` : ''}
            {a.ascentM ? ` · ${a.ascentM} m up` : ''}
            {!isDistanceSport(a.sport) && a.avgHr ? ` · ${a.avgHr} bpm` : ''}
          </span>
        </span>
        {xp > 0 && <span className="training-recent__xp">+{xp} XP</span>}
      </button>
    </li>
  );
};

/** A route's shape on its own (north up, in proportion), for lists. */
export const RouteShape: React.FC<{ points: [number, number][] }> = ({ points }) => {
  const lat0 = points.reduce((s, p) => s + p[0], 0) / points.length;
  const k = Math.cos((lat0 * Math.PI) / 180);
  const xs = points.map((p) => p[1] * k);
  const ys = points.map((p) => p[0]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const span = Math.max(Math.max(...xs) - minX, Math.max(...ys) - minY) || 1e-9;
  const offX = (span - (Math.max(...xs) - minX)) / 2;
  const offY = (span - (Math.max(...ys) - minY)) / 2;
  const d = points.map((_, i) => `${i ? 'L' : 'M'}${(((xs[i] - minX + offX) / span) * 40 + 4).toFixed(1)},${(44 - ((ys[i] - minY + offY) / span) * 40).toFixed(1)}`).join('');
  return (
    <svg viewBox="0 0 48 48" width="48" height="48">
      <path d={d} fill="none" stroke="var(--attr-vitality)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
};

/** The person's own highest heart rate (else Tanaka's from their age), for the zones and the effort score. */
const MaxHeartRate: React.FC<{ value: number | undefined; onChange: (v: number | undefined) => void }> = ({ value, onChange }) => {
  const [text, setText] = useState(value ? String(value) : '');
  const commit = () => {
    const n = Number(text);
    if (!text.trim()) onChange(undefined);
    else if (Number.isFinite(n) && n >= 120 && n <= 240) onChange(Math.round(n));
    else setText(value ? String(value) : '');
  };
  return (
    <label className="activities-maxhr">
      <span>Your highest heart rate</span>
      <input className="crm-input" inputMode="numeric" value={text} placeholder="From your age" onChange={(e) => setText(e.target.value.replace(/[^0-9]/g, '').slice(0, 3))} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} aria-describedby="activities-maxhr-hint" />
      <span id="activities-maxhr-hint" className="activities-maxhr__hint">
        bpm, if you’ve measured it; the heart-rate zones start from it.
      </span>
    </label>
  );
};

const GoalDialog: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const training = useTraining();
  const [km, setKm] = useState('');
  const [sports, setSports] = useState<Sport[]>(DEFAULT_GOAL_SPORTS);
  React.useEffect(() => {
    if (!open) return;
    setKm(training.weekGoal ? String(training.weekGoal.km) : '');
    setSports(training.weekGoal?.sports ?? DEFAULT_GOAL_SPORTS);
  }, [open, training.weekGoal]);
  const value = Number(km.replace(',', '.'));
  const valid = Number.isFinite(value) && value >= 0.5 && value <= 2000;
  const save = () => {
    if (!valid) return;
    saveTraining({ weekGoal: { km: Math.round(value * 10) / 10, sports } });
    onClose();
  };
  return (
    <CrmDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="Your weekly distance"
      description="Reaching it in a week (Monday or Sunday to the end of the week, as your region has it) earns 30 XP, on the day you pass it."
      onSubmit={save}
      footer={
        <>
          {training.weekGoal && (
            <button
              type="button"
              className="btn-modern-secondary"
              onClick={() => {
                saveTraining({ weekGoal: undefined });
                onClose();
              }}
            >
              No weekly distance
            </button>
          )}
          <DialogButtons onCancel={onClose} submitLabel="Save" disabled={!valid} />
        </>
      }
    >
      <FormField label="Kilometres a week">
        <TextInput inputMode="decimal" value={km} onChange={(e) => setKm(e.target.value)} placeholder="20" autoFocus />
      </FormField>
      <fieldset className="activities-sports">
        <legend className="crm-form__label">What counts toward it</legend>
        {DISTANCE_SPORTS.map((s) => (
          <label key={s}>
            <input type="checkbox" checked={sports.includes(s)} onChange={() => setSports((list) => (list.includes(s) ? (list.length > 1 ? list.filter((x) => x !== s) : list) : [...list, s]))} /> {SPORT_WORDS[s].plural}
          </label>
        ))}
      </fieldset>
    </CrmDialog>
  );
};

const GearDialog: React.FC<{ gear: TempleGear | 'new' | null; unit: 'km' | 'mi'; onClose: () => void }> = ({ gear, unit, onClose }) => {
  const editing = gear && gear !== 'new' ? gear : null;
  const [title, setTitle] = useState('');
  const [type, setType] = useState<GearType>('shoes');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [sports, setSports] = useState<Sport[]>(['run', 'walk', 'hike']);
  const [isDefault, setDefault] = useState(true);
  const [startKm, setStartKm] = useState('');
  const [replaceKm, setReplaceKm] = useState(String(SHOES_REPLACE_AT_M / 1000));
  const [retired, setRetired] = useState(false);
  const [notes, setNotes] = useState('');
  const items = useTemple((s) => s.items);
  React.useEffect(() => {
    if (!gear) return;
    const g = editing;
    setTitle(g?.title ?? '');
    setType(g?.type ?? 'shoes');
    setBrand(g?.brand ?? '');
    setModel(g?.model ?? '');
    setSports(g?.sports ?? ['run', 'walk', 'hike']);
    setDefault(g ? Boolean(g.isDefault) : !items.some((i) => i.kind === 'gear' && !(i as TempleGear).retired && (i as TempleGear).type === 'shoes'));
    const per = unit === 'mi' ? MILE : 1000;
    setStartKm(g?.startM ? String(Math.round((g.startM / per) * 10) / 10) : '');
    setReplaceKm(g?.replaceAtM ? String(Math.round((g.replaceAtM / per) * 10) / 10) : g ? '' : String(Math.round(SHOES_REPLACE_AT_M / per)));
    setRetired(Boolean(g?.retired));
    setNotes(g?.notes ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gear]);
  const km = (text: string) => {
    const n = Number(text.replace(',', '.'));
    return text.trim() && Number.isFinite(n) && n > 0 ? n * (unit === 'mi' ? MILE : 1000) : undefined;
  };
  const save = () => {
    if (!title.trim()) return;
    const item = cleanGear(
      { kind: 'gear', id: editing?.id ?? newTempleId('gear'), title: title.trim(), type, brand, model, sports, isDefault, startM: km(startKm), replaceAtM: km(replaceKm), retired, notes },
      editing?.createdAt ?? new Date().toISOString(),
    );
    if (!item) return;
    saveItem(item);
    // One default for each sport: another default for the same sports gives way.
    if (item.isDefault) for (const i of items) if (i.kind === 'gear' && i.id !== item.id && (i as TempleGear).isDefault && (i as TempleGear).sports.some((s) => item.sports.includes(s))) saveItem({ ...(i as TempleGear), isDefault: false });
    onClose();
  };
  const remove = async () => {
    if (!editing) return;
    if (!(await confirmAction({ title: `Delete ${editing.title}?`, description: 'Your activities keep their distances; they just won’t name it any more. Retiring it keeps it in your list instead.', confirmLabel: 'Delete' }))) return;
    deleteItem(editing.id);
    onClose();
  };
  return (
    <CrmDialog
      open={gear !== null}
      onOpenChange={(o) => !o && onClose()}
      title={editing ? editing.title : 'New shoes or bike'}
      onSubmit={save}
      footer={
        <>
          {editing && (
            <button type="button" className="btn-modern-destructive" onClick={() => void remove()}>
              Delete
            </button>
          )}
          <DialogButtons onCancel={onClose} submitLabel="Save" disabled={!title.trim()} />
        </>
      }
    >
      <FormField label="What it is">
        <SelectInput value={type} onChange={(v) => {
          const next = v === 'bike' || v === 'other' ? v : 'shoes';
          setType(next);
          if (next === 'bike') setSports(['ride']);
          else if (sports.length === 1 && sports[0] === 'ride') setSports(['run', 'walk', 'hike']);
        }} choices={[{ value: 'shoes', label: 'Shoes' }, { value: 'bike', label: 'Bike' }, { value: 'other', label: 'Other' }]} />
      </FormField>
      <FormField label="Name">
        <TextInput value={title} onChange={(e) => setTitle(e.target.value)} placeholder={type === 'bike' ? 'Road bike' : 'Trail shoes'} autoFocus />
      </FormField>
      <div className="activities-two">
        <FormField label="Brand">
          <TextInput value={brand} onChange={(e) => setBrand(e.target.value)} />
        </FormField>
        <FormField label="Model">
          <TextInput value={model} onChange={(e) => setModel(e.target.value)} />
        </FormField>
      </div>
      <fieldset className="activities-sports">
        <legend className="crm-form__label">Used for</legend>
        {DISTANCE_SPORTS.map((s) => (
          <label key={s}>
            <input type="checkbox" checked={sports.includes(s)} onChange={() => setSports((list) => (list.includes(s) ? (list.length > 1 ? list.filter((x) => x !== s) : list) : [...list, s]))} /> {SPORT_WORDS[s].plural}
          </label>
        ))}
      </fieldset>
      <label className="activities-check">
        <input type="checkbox" checked={isDefault} onChange={(e) => setDefault(e.target.checked)} /> Picked by itself for these
      </label>
      <div className="activities-two">
        <FormField label={`${unit === 'mi' ? 'Miles' : 'Km'} done before LiferOS`} hint="What they had on them already.">
          <TextInput inputMode="decimal" value={startKm} onChange={(e) => setStartKm(e.target.value)} placeholder="0" />
        </FormField>
        <FormField label={`Replace at (${unit === 'mi' ? 'miles' : 'km'})`} hint={unit === 'mi' ? 'Running shoes: often 300 to 500 miles.' : 'Running shoes: often 500 to 800 km.'}>
          <TextInput inputMode="decimal" value={replaceKm} onChange={(e) => setReplaceKm(e.target.value)} />
        </FormField>
      </div>
      {editing && (
        <label className="activities-check">
          <input type="checkbox" checked={retired} onChange={(e) => setRetired(e.target.checked)} /> Retired (kept, no longer picked)
        </label>
      )}
      <FormField label="Notes">
        <TextArea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </FormField>
    </CrmDialog>
  );
};

