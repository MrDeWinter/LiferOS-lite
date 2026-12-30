import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Barcode, Camera, CheckCircle2, ChevronLeft, ChevronRight, Droplets, Flame, GlassWater, MessageSquareText, Pencil, Plus, RotateCcw, Timer, Trash2, Undo2, Utensils, Wand2 } from 'lucide-react';
import { CrmDialog, SelectInput } from '../crm/forms';
import { SegmentedControl } from '../ui/SegmentedControl';
import { confirmAction } from '../../lib/confirm';
import { dateLocale } from '../../lib/region';
import { useCountUp, prefersReducedMotion } from '../../lib/motion';
import { openSettings } from '../../lib/settings';
import { usePeople } from '../../lib/people';
import { useTemple } from '../../lib/temple/store';
import { addDays, dayKey } from '../../lib/temple/days';
import { useHealth } from '../../lib/temple/healthStore';
import { MEAL_SLOTS, SLOT_LABELS, cleanFoodItem, dayTotals, mealTotals, recentMeals, scaled, slotAt, waterOn, type FoodItem, type Meal, type MealSlot } from '../../lib/food/meal';
import { ACTIVITY, fastHours, followedMeals, planFor, planTotals, type Activity, type FoodGoal, type PlannedMeal, type TempleMealPlan } from '../../lib/food/plan';
import { useMeals } from '../../lib/food/mealStore';
import { targetsOn } from '../../lib/food/sync';
import { acceptMealPlan, dismissMealPlan, endFast, logMeal, newMealId, newMealPlanId, removeMeal, removeMealPlan, saveFood, saveMealPlan, startFast, undoMealPlanChange, useFoodSettings, useMealPlanSuggestions, useMealPlans } from '../../lib/food/actions';
import { NoReader, readFood, useReader, type Reading } from '../../lib/food/reader';
import { OFF_CREDIT, itemOf, lookupBarcode } from '../../lib/food/barcode';
import { shrinkPhoto } from '../../lib/food/photo';
import { weekOrder } from './trainingWords';
import './food.css';

/**
 * The Temple's Food tab: the day's calories, protein, carbs, fat and water
 * against the person's targets; meals logged from a photo (read by their Food reader in The Business), a line of
 * words, a barcode (Open Food Facts), typed in, a meal plan or a recent meal, each checked before it's saved; the meal
 * plan for the day and agents' suggested plans; the targets and how they're worked out; fasting; the week.
 */

const kcalWords = (n: number) => `${Math.round(n).toLocaleString(dateLocale())} kcal`;
const dayWords = (day: string, today: string) =>
  day === today ? 'Today' : day === addDays(today, -1) ? 'Yesterday' : new Date(`${day}T12:00:00`).toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long' });
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' });

export const FoodView: React.FC = () => {
  const today = dayKey();
  const [day, setDay] = useState(today);
  const meals = useMeals((s) => s.meals);
  const status = useMeals((s) => s.status);
  const personId = useTemple((s) => s.personId) ?? '';
  // Targets read the body, the plan and the day's training: worked out again as any of them changes.
  const items = useTemple((s) => s.items);
  const health = useHealth((s) => s.days);
  const targets = useMemo(() => targetsOn(personId, day), [personId, day, items, health]); // eslint-disable-line react-hooks/exhaustive-deps
  const totals = dayTotals(meals, day);
  const water = waterOn(health[day]?.waterMl, meals, day);
  const plans = useMealPlans();
  const plan = planFor(plans, day);
  const [editing, setEditing] = useState<Draft | null>(null);
  // A failed reading's Try again (in the dialog) reads it again through AddMeal's own steps.
  const readAgain = useRef<((r: { photos: string[]; text: string }) => void) | null>(null);

  return (
    <section className="food" aria-labelledby="food-title">
      <header className="temple-quests__head">
        <div>
          <h3 id="food-title" className="temple-quests__title">
            Food
          </h3>
          <p className="temple-quests__sub">What you eat and drink, against your targets. Take a photo on your phone (or here), and check what it read before it’s saved.</p>
        </div>
        <div className="food-days" role="group" aria-label="Day">
          <button type="button" className="icon-btn" onClick={() => setDay(addDays(day, -1))} aria-label="The day before">
            <ChevronLeft size={15} />
          </button>
          <span className="food-days__day">{dayWords(day, today)}</span>
          <button type="button" className="icon-btn" onClick={() => setDay(addDays(day, 1))} disabled={day >= today} aria-label="The day after">
            <ChevronRight size={15} />
          </button>
        </div>
      </header>

      <DayRings totals={totals} targets={targets} water={water} />
      <AddMeal day={day} onDraft={setEditing} reader={readAgain} />
      {status === 'ready' && <DayMeals meals={meals.filter((m) => m.day === day)} onEdit={(m) => setEditing(draftOf(m))} />}
      {plan && <TodayPlan plan={plan} meals={meals} day={day} />}
      <PlanSuggestions plans={plans} />
      <div className="food-grid">
        <TargetsCard reasons={targets.reasons} missing={targets.missing} />
        <FastCard />
      </div>
      <WeekCard meals={meals} today={today} personId={personId} />
      <MealPlans plans={plans} />
      <p className="training-credit">{OFF_CREDIT}</p>
      <MealDialog draft={editing} onClose={() => setEditing(null)} onSaved={setDay} onRetry={(r) => readAgain.current?.(r)} />
    </section>
  );
};

// ---- The day's rings ----------------------------------------------------------------------------------------------

const Ring: React.FC<{ value: number; target: number }> = ({ value, target }) => {
  const share = target > 0 ? Math.min(1.25, value / target) : 0;
  const r = 52;
  const c = 2 * Math.PI * r;
  const over = value > target * 1.1;
  return (
    <svg className="food-ring" viewBox="0 0 120 120" aria-hidden="true">
      <circle className="food-ring__track" cx="60" cy="60" r={r} />
      {share > 0 && <circle className="food-ring__fill" data-over={over ? '' : undefined} cx="60" cy="60" r={r} strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(1, share))} />}
    </svg>
  );
};

const Bar: React.FC<{ label: string; value: number; target: number; unit: string; tone: string; icon?: React.ReactNode }> = ({ label, value, target, unit, tone, icon }) => {
  const shown = useCountUp(Math.round(value));
  return (
    <div className="food-bar" style={{ '--food-tone': tone } as React.CSSProperties}>
      <div className="food-bar__head">
        <span className="food-bar__label">
          {icon}
          {label}
        </span>
        <span className="food-bar__value tabular">
          {shown.toLocaleString(dateLocale())} <span className="food-bar__of">/ {Math.round(target).toLocaleString(dateLocale())} {unit}</span>
        </span>
      </div>
      <div className="food-bar__track" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={target} aria-valuenow={Math.round(value)}>
        <span className="food-bar__fill" style={{ width: `${Math.min(100, target ? (value / target) * 100 : 0)}%` }} />
      </div>
    </div>
  );
};

const DayRings: React.FC<{ totals: ReturnType<typeof dayTotals>; targets: ReturnType<typeof targetsOn>; water?: number }> = ({ totals, targets, water }) => {
  const left = targets.kcal - totals.kcal;
  const shown = useCountUp(Math.abs(Math.round(left)));
  return (
    <div className="temple-glass food-hero">
      <div className="food-hero__ring">
        <Ring value={totals.kcal} target={targets.kcal} />
        <div className="food-hero__middle">
          <span className="food-hero__big tabular">{shown.toLocaleString(dateLocale())}</span>
          <span className="food-hero__small">{left >= 0 ? 'kcal left' : 'kcal over'}</span>
        </div>
      </div>
      <div className="food-hero__bars">
        <Bar label="Calories" value={totals.kcal} target={targets.kcal} unit="kcal" tone="var(--attr-vitality)" icon={<Flame size={12} aria-hidden="true" />} />
        <Bar label="Protein" value={totals.protein} target={targets.protein} unit="g" tone="var(--food-protein)" />
        <Bar label="Carbs" value={totals.carbs} target={targets.carbs} unit="g" tone="var(--food-carbs)" />
        <Bar label="Fat" value={totals.fat} target={targets.fat} unit="g" tone="var(--food-fat)" />
        <Bar label="Water" value={water ?? 0} target={targets.waterMl} unit="ml" tone="var(--food-water)" icon={<Droplets size={12} aria-hidden="true" />} />
        {water === undefined && <p className="training-hint">Drinks you log count with their ml (the drop on each row), and so does water logged in Health Connect on your phone.</p>}
      </div>
    </div>
  );
};

// ---- Adding a meal ------------------------------------------------------------------------------------------------

/** A meal being checked or changed before it's saved. */
interface Draft {
  id?: string;
  day: string;
  at: string;
  slot: MealSlot;
  title: string;
  items: FoodItem[];
  source: Meal['source'];
  by?: string;
  plan?: Meal['plan'];
  note?: string;
  /** What the Food reader said about it (how sure, a note). */
  read?: Pick<Reading, 'sure' | 'note'>;
  /** Being read now (the photos shown with the scan). */
  reading?: string[];
  /** Where the reading is: The Business starting first, or the Food reader at it. */
  stage?: 'starting' | 'reading';
  /** The meal was chosen (by the person, their words or the reader), so a new time doesn't change it. */
  slotSet?: boolean;
  /** What to read again when a reading failed. */
  retry?: { photos: string[]; text: string };
  problem?: string;
}

const draftOf = (m: Meal): Draft => ({ slotSet: true, id: m.id, day: m.day, at: m.at, slot: m.slot, title: m.title, items: m.items, source: m.source, ...(m.by ? { by: m.by } : {}), ...(m.plan ? { plan: m.plan } : {}), ...(m.note ? { note: m.note } : {}) });

/** A new draft for a day: now on today, noon at the slot's usual time on another day. */
function freshDraft(day: string, source: Meal['source'], items: FoodItem[] = [], title = ''): Draft {
  const now = new Date();
  const at = day === dayKey(now) ? now.toISOString() : new Date(`${day}T12:30:00`).toISOString();
  return { day, at, slot: slotAt(new Date(at)), title, items, source };
}

const AddMeal: React.FC<{ day: string; onDraft: (d: Draft | null) => void; reader: React.MutableRefObject<((r: { photos: string[]; text: string }) => void) | null> }> = ({ day, onDraft, reader: again }) => {
  const { me } = usePeople();
  const reader = useReader(me.id);
  const meals = useMeals((s) => s.meals);
  const [mode, setMode] = useState<'none' | 'words' | 'barcode'>('none');
  const [words, setWords] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const recents = useMemo(() => recentMeals(meals, 8), [meals]);

  const read = async (photos: string[], text: string) => {
    const base = freshDraft(day, photos.length ? 'photo' : 'text');
    const showing = { ...base, reading: photos.length ? photos : [''] };
    onDraft({ ...showing, stage: 'reading' });
    try {
      const r = await readFood(me.id, { photos, text, slot: base.slot }, { onStage: (stage) => onDraft({ ...showing, stage }) });
      onDraft({ ...base, ...(r.slot ? { slot: r.slot, slotSet: true } : {}), title: r.title, items: r.items, by: r.by, read: { sure: r.sure, ...(r.note ? { note: r.note } : {}) }, ...(text ? { note: text } : {}) });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      onDraft({ ...base, items: [], ...(text ? { note: text } : {}), retry: { photos, text }, problem: error instanceof NoReader ? `${message} You can type it in meanwhile.` : message });
    }
  };

  again.current = (r) => void read(r.photos, r.text);

  const onPhotos = async (files: FileList | null) => {
    if (!files?.length) return;
    setProblem(null);
    try {
      const photos = await Promise.all([...files].slice(0, 4).map((f) => shrinkPhoto(f)));
      await read(photos, '');
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
  };

  const onBarcode = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const product = await lookupBarcode(code);
      if (!product) throw new Error('Open Food Facts doesn’t have that barcode. Type it in instead.');
      onDraft(freshDraft(day, 'barcode', [itemOf(product)], product.name));
      setCode('');
      setMode('none');
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="temple-glass food-add">
      <div className="food-add__row">
        <button type="button" className="temple-btn" onClick={() => file.current?.click()} title={reader.agent ? `Read by ${reader.agent.name} in The Business` : 'Set up photo reading in Settings → The Temple → Food'}>
          <Camera size={14} /> Photo
        </button>
        <input ref={file} type="file" accept="image/*" multiple hidden onChange={(e) => void onPhotos(e.target.files)} aria-label="Photos of the meal" />
        <button type="button" className="temple-btn temple-btn--outline" aria-pressed={mode === 'words'} onClick={() => setMode(mode === 'words' ? 'none' : 'words')}>
          <MessageSquareText size={14} /> Describe it
        </button>
        <button type="button" className="temple-btn temple-btn--outline" aria-pressed={mode === 'barcode'} onClick={() => setMode(mode === 'barcode' ? 'none' : 'barcode')}>
          <Barcode size={14} /> Barcode
        </button>
        <button type="button" className="temple-btn temple-btn--outline" onClick={() => onDraft({ ...freshDraft(day, 'typed'), items: [{ name: '', kcal: 0, protein: 0, carbs: 0, fat: 0 }] })}>
          <Pencil size={14} /> Type it in
        </button>
      </div>
      {!reader.agent && (
        <p className="training-hint">
          Photos and descriptions are read by a Food reader in The Business.{' '}
          <button type="button" className="training-link" onClick={() => openSettings('temple')}>
            Set it up
          </button>
        </p>
      )}
      {mode === 'words' && (
        <form
          className="food-add__line"
          onSubmit={(e) => {
            e.preventDefault();
            if (!words.trim()) return;
            void read([], words.trim());
            setWords('');
            setMode('none');
          }}
        >
          <input className="crm-input" value={words} onChange={(e) => setWords(e.target.value)} placeholder="A flat white and a croissant" aria-label="What you ate or drank" autoFocus />
          <button type="submit" className="temple-btn temple-small-btn" disabled={!words.trim()}>
            Read it
          </button>
        </form>
      )}
      {mode === 'barcode' && (
        <form
          className="food-add__line"
          onSubmit={(e) => {
            e.preventDefault();
            void onBarcode();
          }}
        >
          <input className="crm-input" inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} placeholder="The digits under the barcode" aria-label="Barcode" autoFocus />
          <button type="submit" className="temple-btn temple-small-btn" disabled={busy || code.replace(/\D/g, '').length < 6}>
            {busy ? 'Looking…' : 'Look it up'}
          </button>
        </form>
      )}
      {recents.length > 0 && (
        <div className="food-again" aria-label="Again">
          <span className="food-again__label">
            <RotateCcw size={11} aria-hidden="true" /> Again:
          </span>
          {recents.map((m) => (
            <button key={m.id} type="button" className="food-chip" onClick={() => onDraft({ ...freshDraft(day, 'again', m.items, m.title), slot: m.slot })}>
              {m.title} <span className="tabular">{mealTotals(m).kcal}</span>
            </button>
          ))}
        </div>
      )}
      {problem && (
        <p className="training-note training-note--problem" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
};

// ---- The day's meals ----------------------------------------------------------------------------------------------

const DayMeals: React.FC<{ meals: Meal[]; onEdit: (m: Meal) => void }> = ({ meals, onEdit }) => {
  const remove = async (m: Meal) => {
    if (await confirmAction({ title: `Delete ${m.title}?`, description: 'The meal goes from your log, and the day’s XP is worked out again.', confirmLabel: 'Delete' })) await removeMeal(m.id);
  };
  if (!meals.length) return <p className="temple-empty food-empty">Nothing logged on this day yet.</p>;
  return (
    <div className="food-slots">
      {MEAL_SLOTS.map((slot) => {
        const these = meals.filter((m) => m.slot === slot).sort((a, b) => a.at.localeCompare(b.at));
        if (!these.length) return null;
        return (
          <div key={slot} className="temple-glass food-slot">
            <h4 className="food-slot__title">
              {SLOT_LABELS[slot]} <span className="tabular">{kcalWords(these.reduce((n, m) => n + mealTotals(m).kcal, 0))}</span>
            </h4>
            <ul>
              {these.map((m) => {
                const t = mealTotals(m);
                const water = m.items.reduce((n, i) => n + (i.drink && i.grams ? i.grams : 0), 0);
                return (
                  <li key={m.id} className="food-meal">
                    <span className="food-meal__what">
                      <span className="food-meal__title">{m.title}</span>
                      <span className="food-meal__meta">
                        {timeOf(m.at)}{water ? ` · ${Math.round(water).toLocaleString(dateLocale())} ml water` : ''} · {t.protein} g protein · {t.carbs} g carbs · {t.fat} g fat{m.by ? ` · read by ${m.by}` : ''}
                      </span>
                    </span>
                    <span className="food-meal__kcal tabular">{t.kcal}</span>
                    <button type="button" className="icon-btn" onClick={() => onEdit(m)} aria-label={`Change ${m.title}`} title="Change">
                      <Pencil size={13} />
                    </button>
                    <button type="button" className="icon-btn" onClick={() => void remove(m)} aria-label={`Delete ${m.title}`} title="Delete">
                      <Trash2 size={13} />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
};

// ---- Checking a meal before it's saved -----------------------------------------------------------------------------

const num = (text: string) => {
  const n = Number(text.replace(',', '.'));
  return text.trim() && Number.isFinite(n) && n >= 0 ? n : undefined;
};

const NumberCell: React.FC<{ value: number | undefined; label: string; onChange: (n: number) => void }> = ({ value, label, onChange }) => {
  const [text, setText] = useState(value === undefined ? '' : String(value));
  // Rewritten only when the number really changed elsewhere (typing "1." keeps its point).
  useEffect(() => setText((t) => (num(t) === value ? t : value === undefined ? '' : String(value))), [value]);
  return (
    <input
      className="crm-input food-num"
      inputMode="decimal"
      aria-label={label}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const n = num(e.target.value);
        if (n !== undefined) onChange(n);
      }}
    />
  );
};

const MealDialog: React.FC<{ draft: Draft | null; onClose: () => void; onSaved?: (day: string) => void; onRetry?: (r: { photos: string[]; text: string }) => void }> = ({ draft, onClose, onSaved, onRetry }) => {
  const [d, setD] = useState<Draft | null>(draft);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Each row's numbers as they were read (or last typed): a new amount scales from these, so rounding never builds up.
  const bases = useRef<FoodItem[]>([]);
  useEffect(() => {
    setD(draft);
    bases.current = draft?.items ?? [];
    setProblem(null);
  }, [draft]);
  const still = prefersReducedMotion();
  if (!d) return <CrmDialog open={false} onOpenChange={() => onClose()} title="" footer={null}>{null}</CrmDialog>;
  const change = (i: number, item: FoodItem, amount = false) => {
    if (!amount) bases.current = d.items.map((x, k) => (k === i ? item : (bases.current[k] ?? x)));
    setD({ ...d, items: d.items.map((x, k) => (k === i ? item : x)) });
  };
  const reamount = (i: number, item: FoodItem, grams: number) => {
    const base = bases.current[i];
    change(i, base?.grams ? scaled(base, grams) : { ...item, grams }, true);
  };
  const t = mealTotals({ items: d.items });
  const reading = Boolean(d.reading);

  const submit = async () => {
    const items = d.items.filter((i) => i.name.trim());
    if (!items.length) return setProblem('Add at least one thing, with its name and calories.');
    // Never left out quietly: a thing whose numbers can't be kept is said by name.
    const odd = items.find((i) => !cleanFoodItem(i));
    if (odd) return setProblem(`“${odd.name}”: its numbers are more than one meal holds (at most 5 kg and 10,000 kcal). Change them, or remove it.`);
    setSaving(true);
    try {
      await logMeal({ id: d.id ?? newMealId(), day: d.day, at: d.at, slot: d.slot, title: d.title.trim() || items.map((i) => i.name).join(', '), items, source: d.source, ...(d.by ? { by: d.by } : {}), ...(d.plan ? { plan: d.plan } : {}), ...(d.note ? { note: d.note } : {}), device: 'pc', updatedAt: new Date().toISOString() });
      // The log shows the day it went on (logged for yesterday from today, it shows yesterday).
      onSaved?.(d.day);
      onClose();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <CrmDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={reading ? 'Reading it…' : d.id ? 'Change the meal' : 'Check it, then save'}
      description={reading ? (d.stage === 'starting' ? 'Starting The Business on your computer first. This can take a minute or two.' : 'The Food reader is looking at it. This takes a few seconds.') : d.read ? `${d.by ?? 'The Food reader'} is ${d.read.sure === 'high' ? 'fairly sure' : d.read.sure === 'low' ? 'not very sure' : 'reasonably sure'} of the amounts. Change anything that’s off.` : undefined}
      width={720}
      onSubmit={() => void submit()}
      footer={
        <>
          <button type="button" className="btn-modern-secondary" onClick={onClose}>
            Cancel
          </button>
          {d.retry && onRetry && (
            <button type="button" className="btn-modern-secondary" onClick={() => onRetry(d.retry!)}>
              <RotateCcw size={13} /> Read it again
            </button>
          )}
          <button type="submit" className="btn-modern-primary" disabled={reading || saving || !d.items.length}>
            {saving ? 'Saving…' : d.id ? 'Save' : `Log ${t.kcal.toLocaleString(dateLocale())} kcal`}
          </button>
        </>
      }
    >
      <div className="temple-scope food-review" data-wide="">
        {d.reading && (
          <div className="food-scan" data-still={still ? '' : undefined} aria-hidden="true">
            {d.reading.filter(Boolean).length ? d.reading.filter(Boolean).map((src, i) => <img key={i} src={src} alt="" />) : <div className="food-scan__words"><Utensils size={28} /></div>}
            <span className="food-scan__line" />
          </div>
        )}
        {!reading && (
          <>
            {d.read?.note && <p className="training-hint">{d.read.note}</p>}
            <div className="food-review__when">
              <label className="training-import__column">
                <span>Day</span>
                <input
                  className="crm-input"
                  type="date"
                  value={d.day}
                  max={dayKey()}
                  onChange={(e) => {
                    const day = e.target.value;
                    if (day.length !== 10 || day > dayKey()) return;
                    // The same time of day, on the day chosen.
                    const was = new Date(d.at);
                    const x = new Date(`${day}T12:00:00`);
                    x.setHours(was.getHours(), was.getMinutes(), 0, 0);
                    setD({ ...d, day, at: x.toISOString() });
                  }}
                />
              </label>
              <label className="training-import__column">
                <span>Meal</span>
                <SelectInput value={d.slot} onChange={(v) => setD({ ...d, slot: v as MealSlot, slotSet: true })} choices={MEAL_SLOTS.map((s) => ({ value: s, label: SLOT_LABELS[s] }))} />
              </label>
              <label className="training-import__column">
                <span>Name</span>
                <input className="crm-input" value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} placeholder="Lunch" />
              </label>
              <label className="training-import__column">
                <span>Time</span>
                <input
                  className="crm-input"
                  type="time"
                  value={(() => {
                    const x = new Date(d.at);
                    return `${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`;
                  })()}
                  onChange={(e) => {
                    const [h, m] = e.target.value.split(':').map(Number);
                    const x = new Date(`${d.day}T12:00:00`);
                    x.setHours(h ?? 12, m ?? 0, 0, 0);
                    // The meal follows the time until it was chosen (by the person, or named in their words).
                    setD({ ...d, at: x.toISOString(), ...(d.slotSet ? {} : { slot: slotAt(x) }) });
                  }}
                />
              </label>
            </div>
            <table className="food-items">
              <thead>
                <tr>
                  <th>What</th>
                  <th>g / ml</th>
                  <th>kcal</th>
                  <th>Protein</th>
                  <th>Carbs</th>
                  <th>Fat</th>
                  <th aria-label="Counts as water, and remove" />
                </tr>
              </thead>
              <tbody>
                {d.items.map((item, i) => (
                  <tr key={i}>
                    <td>
                      <input className="crm-input" value={item.name} onChange={(e) => change(i, { ...item, name: e.target.value })} aria-label="What it is" placeholder="Porridge" />
                      {item.serving && <span className="food-items__serving">{item.serving}</span>}
                    </td>
                    <td>
                      <NumberCell value={item.grams} label={`${item.name} grams`} onChange={(g) => reamount(i, item, g)} />
                    </td>
                    <td>
                      <NumberCell value={item.kcal} label={`${item.name} kcal`} onChange={(n) => change(i, { ...item, kcal: Math.round(n) })} />
                    </td>
                    <td>
                      <NumberCell value={item.protein} label={`${item.name} protein`} onChange={(n) => change(i, { ...item, protein: n })} />
                    </td>
                    <td>
                      <NumberCell value={item.carbs} label={`${item.name} carbs`} onChange={(n) => change(i, { ...item, carbs: n })} />
                    </td>
                    <td>
                      <NumberCell value={item.fat} label={`${item.name} fat`} onChange={(n) => change(i, { ...item, fat: n })} />
                    </td>
                    <td className="food-items__tools">
                      <button
                        type="button"
                        className="icon-btn food-items__drink"
                        data-on={item.drink ? '' : undefined}
                        aria-pressed={Boolean(item.drink)}
                        onClick={() => change(i, { ...item, drink: item.drink ? undefined : true })}
                        aria-label={`${item.name || 'This'} counts as water`}
                        title={item.drink ? 'Counts as water: its ml go on the water bar' : 'A drink? Tap so its ml count as water'}
                      >
                        <GlassWater size={14} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => {
                          bases.current = bases.current.filter((_, k) => k !== i);
                          setD({ ...d, items: d.items.filter((_, k) => k !== i) });
                        }}
                        aria-label={`Remove ${item.name}`}
                      >
                        <Trash2 size={12} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>
                    <button
                      type="button"
                      className="training-link"
                      onClick={() => {
                        const blank = { name: '', kcal: 0, protein: 0, carbs: 0, fat: 0 };
                        bases.current = [...bases.current, blank];
                        setD({ ...d, items: [...d.items, blank] });
                      }}
                    >
                      <Plus size={12} /> Add something
                    </button>
                  </td>
                  <td />
                  <td className="tabular">{t.kcal}</td>
                  <td className="tabular">{t.protein} g</td>
                  <td className="tabular">{t.carbs} g</td>
                  <td className="tabular">{t.fat} g</td>
                  <td />
                </tr>
              </tfoot>
            </table>
            {d.items.some((i) => i.barcode) && <p className="training-hint">{OFF_CREDIT}</p>}
          </>
        )}
        {(problem || d.problem) && (
          <p className="training-note training-note--problem" role="alert">
            {problem ?? d.problem}
          </p>
        )}
      </div>
    </CrmDialog>
  );
};

// ---- The meal plan ---------------------------------------------------------------------------------------------------

const TodayPlan: React.FC<{ plan: TempleMealPlan; meals: Meal[]; day: string }> = ({ plan, meals, day }) => {
  const followed = followedMeals(plan, meals, day);
  const log = async (p: PlannedMeal) => {
    const at = day === dayKey() ? new Date().toISOString() : new Date(`${day}T12:30:00`).toISOString();
    await logMeal({ id: newMealId(), day, at, slot: p.slot, title: p.title, items: p.items?.length ? p.items : [{ name: p.title, kcal: p.kcal, protein: p.protein, carbs: p.carbs, fat: p.fat }], source: 'plan', plan: { id: plan.id, meal: p.id }, device: 'pc', updatedAt: at });
  };
  return (
    <div className="temple-glass food-plan">
      <h4 className="temple-panel__title">
        {plan.title} <span className="food-plan__count">{followed.size} of {plan.meals.length} followed</span>
      </h4>
      <ul>
        {plan.meals.map((p) => {
          const done = followed.get(p.id);
          return (
            <li key={p.id} className="food-plan__meal" data-done={done ? '' : undefined}>
              {done ? <CheckCircle2 size={14} className="food-plan__tick" aria-label="Followed" /> : <span className="food-plan__dot" aria-hidden="true" />}
              <span className="food-meal__what">
                <span className="food-meal__title">
                  {SLOT_LABELS[p.slot]}: {p.title}
                </span>
                <span className="food-meal__meta">
                  {kcalWords(p.kcal)} · {p.protein} g protein{done ? ` · logged “${done.title}”` : ''}
                </span>
              </span>
              {!done && (
                <button type="button" className="temple-btn temple-btn--outline temple-small-btn" onClick={() => void log(p)}>
                  Log it
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <p className="training-hint">A planned meal is followed when you log it with calories within 15% of the plan: 15 XP for a day with all of them.</p>
    </div>
  );
};

const PlanSuggestions: React.FC<{ plans: TempleMealPlan[] }> = ({ plans }) => {
  const suggestions = useMealPlanSuggestions();
  if (!suggestions.length) return null;
  return (
    <div className="temple-suggested" aria-label="Suggested meal plans">
      <p className="temple-suggested__lead">
        <Wand2 size={14} aria-hidden="true" /> Suggested for you. Nothing changes until you accept one.
      </p>
      <div className="training-routine-grid">
        {suggestions.map((s) => {
          const target = s.suggested?.replaces ? plans.find((p) => p.id === s.suggested!.replaces) : undefined;
          const total = planTotals(s);
          return (
            <article key={s.id} className="temple-glass training-routine training-suggestion" data-suggested="">
              <h4 className="training-routine__title">{target ? `A change to ${target.title}` : s.title}</h4>
              <p className="training-suggestion__kind">
                {kcalWords(total.kcal)} · {Math.round(total.protein)} g protein a day{s.days.length ? ` · ${weekOrder().filter(([d]) => s.days.includes(d)).map(([, n]) => n).join(', ')}` : ' · every day'}
              </p>
              {s.suggested?.why && <p className="temple-quest__why">{s.suggested.why}</p>}
              <ul className="training-suggestion__lines">
                {s.meals.map((m) => (
                  <li key={m.id}>
                    {SLOT_LABELS[m.slot]}: {m.title} ({m.kcal} kcal)
                  </li>
                ))}
              </ul>
              <div className="temple-quest__rewards">
                <span className="temple-chip">Suggested by {s.suggested?.by}</span>
              </div>
              <div className="temple-quest__choice">
                <button type="button" className="temple-btn" onClick={() => acceptMealPlan(s.id)}>
                  <CheckCircle2 size={14} aria-hidden="true" /> Accept
                </button>
                <button type="button" className="btn-modern-ghost" onClick={() => dismissMealPlan(s.id)}>
                  Not now
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
};

const MealPlans: React.FC<{ plans: TempleMealPlan[] }> = ({ plans }) => {
  const [editing, setEditing] = useState<TempleMealPlan | 'new' | null>(null);
  return (
    <div className="temple-glass food-plans">
      <div className="training-recent__head">
        <h4 className="temple-panel__title">Meal plans</h4>
        <button type="button" className="temple-btn temple-btn--outline temple-small-btn" onClick={() => setEditing('new')}>
          <Plus size={12} /> New plan
        </button>
      </div>
      {!plans.length && <p className="temple-empty">None yet. Plan a day’s meals, or ask your Training coach to suggest a plan.</p>}
      <ul>
        {plans.map((p) => {
          const total = planTotals(p);
          return (
            <li key={p.id} className="food-meal">
              <span className="food-meal__what">
                <span className="food-meal__title">
                  {p.title}
                  {!p.active ? ' (paused)' : ''}
                </span>
                <span className="food-meal__meta">
                  {p.meals.length} meals · {kcalWords(total.kcal)} · {p.days.length ? weekOrder().filter(([d]) => p.days.includes(d)).map(([, n]) => n).join(', ') : 'every day'}
                </span>
                {p.changedBy && (
                  <span className="training-routine__changed">
                    <Wand2 size={11} aria-hidden="true" /> Changed by {p.changedBy.by}
                    {p.changedBy.why ? `: ${p.changedBy.why}` : ''}{' '}
                    {p.changedBy.before && (
                      <button type="button" className="training-link" onClick={() => undoMealPlanChange(p.id)}>
                        <Undo2 size={11} /> Undo
                      </button>
                    )}
                  </span>
                )}
              </span>
              <button type="button" className="icon-btn" onClick={() => setEditing(p)} aria-label={`Change ${p.title}`} title="Change">
                <Pencil size={13} />
              </button>
            </li>
          );
        })}
      </ul>
      <PlanDialog plan={editing} onClose={() => setEditing(null)} />
    </div>
  );
};

const PlanDialog: React.FC<{ plan: TempleMealPlan | 'new' | null; onClose: () => void }> = ({ plan, onClose }) => {
  const open = plan !== null;
  const start = (): TempleMealPlan =>
    plan && plan !== 'new'
      ? plan
      : { kind: 'mealplan', id: newMealPlanId(), title: 'My day', days: [], meals: [{ id: 'm1', slot: 'breakfast', title: '', kcal: 0, protein: 0, carbs: 0, fat: 0 }], active: true, createdAt: new Date().toISOString() };
  const [p, setP] = useState<TempleMealPlan>(start);
  useEffect(() => {
    if (open) setP(start());
  }, [plan]); // eslint-disable-line react-hooks/exhaustive-deps
  const meal = (i: number, patch: Partial<PlannedMeal>) => setP({ ...p, meals: p.meals.map((m, k) => (k === i ? { ...m, ...patch } : m)) });
  const remove = async () => {
    if (plan === 'new' || !plan) return;
    if (await confirmAction({ title: `Delete ${plan.title}?`, description: 'The plan goes. Meals you logged from it stay.', confirmLabel: 'Delete' })) {
      removeMealPlan(plan.id);
      onClose();
    }
  };
  return (
    <CrmDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={plan === 'new' ? 'New meal plan' : 'Change the meal plan'}
      width={720}
      onSubmit={() => {
        const meals = p.meals.filter((m) => m.title.trim());
        if (!meals.length) return;
        saveMealPlan({ ...p, title: p.title.trim() || 'Meal plan', meals });
        onClose();
      }}
      footer={
        <>
          {plan !== 'new' && (
            <button type="button" className="btn-modern-ghost" onClick={() => void remove()} style={{ marginRight: 'auto' }}>
              <Trash2 size={13} /> Delete
            </button>
          )}
          <button type="button" className="btn-modern-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-modern-primary" disabled={!p.meals.some((m) => m.title.trim())}>
            Save
          </button>
        </>
      }
    >
      <div className="temple-scope food-review" data-wide="">
        <div className="food-review__when">
          <label className="training-import__column">
            <span>Name</span>
            <input className="crm-input" value={p.title} onChange={(e) => setP({ ...p, title: e.target.value })} />
          </label>
          <div className="training-import__column">
            <span>Days (none: every day)</span>
            <div className="training-days">
              {weekOrder().map(([d, name]) => (
                <button key={d} type="button" className="training-days__day" data-on={p.days.includes(d) ? '' : undefined} aria-pressed={p.days.includes(d)} onClick={() => setP({ ...p, days: p.days.includes(d) ? p.days.filter((x) => x !== d) : [...p.days, d].sort() })}>
                  {name}
                </button>
              ))}
            </div>
          </div>
          <label className="crm-custom__check">
            <input type="checkbox" checked={p.active} onChange={(e) => setP({ ...p, active: e.target.checked })} /> Follow it
          </label>
        </div>
        <table className="food-items">
          <thead>
            <tr>
              <th>Meal</th>
              <th>What</th>
              <th>kcal</th>
              <th>Protein</th>
              <th>Carbs</th>
              <th>Fat</th>
              <th aria-label="Remove" />
            </tr>
          </thead>
          <tbody>
            {p.meals.map((m, i) => (
              <tr key={m.id}>
                <td>
                  <SelectInput value={m.slot} onChange={(v) => meal(i, { slot: v as MealSlot })} choices={MEAL_SLOTS.map((s) => ({ value: s, label: SLOT_LABELS[s] }))} />
                </td>
                <td>
                  <input className="crm-input" value={m.title} onChange={(e) => meal(i, { title: e.target.value })} placeholder="Oats with berries" aria-label="What" />
                </td>
                <td>
                  <NumberCell value={m.kcal} label="kcal" onChange={(n) => meal(i, { kcal: Math.round(n) })} />
                </td>
                <td>
                  <NumberCell value={m.protein} label="Protein" onChange={(n) => meal(i, { protein: n })} />
                </td>
                <td>
                  <NumberCell value={m.carbs} label="Carbs" onChange={(n) => meal(i, { carbs: n })} />
                </td>
                <td>
                  <NumberCell value={m.fat} label="Fat" onChange={(n) => meal(i, { fat: n })} />
                </td>
                <td>
                  <button type="button" className="icon-btn" onClick={() => setP({ ...p, meals: p.meals.filter((_, k) => k !== i) })} aria-label="Remove this meal">
                    <Trash2 size={12} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <button type="button" className="training-link" onClick={() => setP({ ...p, meals: [...p.meals, { id: `m${Date.now().toString(36)}`, slot: 'snack', title: '', kcal: 0, protein: 0, carbs: 0, fat: 0 }] })}>
          <Plus size={12} /> Add a meal
        </button>
      </div>
    </CrmDialog>
  );
};

// ---- Targets and fasting ----------------------------------------------------------------------------------------------

const GOALS: { value: FoodGoal; label: string }[] = [
  { value: 'lose', label: 'Lose' },
  { value: 'keep', label: 'Keep' },
  { value: 'gain', label: 'Gain' },
];

const TargetsCard: React.FC<{ reasons: string[]; missing?: string }> = ({ reasons, missing }) => {
  const s = useFoodSettings();
  const own = s.own ?? {};
  const setOwn = (patch: Partial<NonNullable<typeof s.own>>) => {
    const next = { ...own, ...patch };
    for (const k of Object.keys(next) as (keyof typeof next)[]) if (!next[k]) delete next[k];
    saveFood({ own: next });
  };
  return (
    <div className="temple-glass food-targets">
      <h4 className="temple-panel__title">Your targets</h4>
      <div className="training-setting">
        <span className="training-setting__label">Weight</span>
        <SegmentedControl ariaLabel="Your goal" size="small" value={s.goal} onChange={(goal) => saveFood({ goal })} options={GOALS} />
      </div>
      {s.goal !== 'keep' && (
        <div className="training-setting">
          <span className="training-setting__label">A week</span>
          <SegmentedControl ariaLabel="How fast" size="small" value={String(s.paceKg)} onChange={(v) => saveFood({ paceKg: Number(v) })} options={['0.25', '0.5', '0.75'].map((v) => ({ value: v, label: `${v} kg` }))} />
        </div>
      )}
      <label className="training-setting">
        <span className="training-setting__label">How active you are</span>
        <SelectInput value={s.activity} onChange={(v) => saveFood({ activity: v as Activity })} choices={(Object.keys(ACTIVITY) as Activity[]).map((a) => ({ value: a, label: `${ACTIVITY[a].label}: ${ACTIVITY[a].says}` }))} />
      </label>
      <div className="food-own">
        <span className="training-setting__label">Your own numbers (empty: worked out)</span>
        <div className="food-own__row">
          <label>
            kcal <NumberCell value={own.kcal} label="Your own calories" onChange={(n) => setOwn({ kcal: Math.round(n) || undefined })} />
          </label>
          <label>
            Protein g <NumberCell value={own.protein} label="Your own protein" onChange={(n) => setOwn({ protein: Math.round(n) || undefined })} />
          </label>
          <label>
            Water ml <NumberCell value={own.waterMl} label="Your own water goal" onChange={(n) => setOwn({ waterMl: Math.round(n) || undefined })} />
          </label>
        </div>
        {Object.keys(own).length > 0 && (
          <button type="button" className="training-link" onClick={() => saveFood({ own: undefined })}>
            Work them all out again
          </button>
        )}
      </div>
      <ul className="food-reasons">
        {reasons.map((r, i) => (
          <li key={i}>{r}</li>
        ))}
        <li>Water: about 35 ml a kg of bodyweight, 500 ml more on a day you train.</li>
      </ul>
      {missing && (
        <p className="training-hint">
          Add your {missing} on the Body tab, and your targets are worked out from your body. They’re corrected each week from your weight’s real trend.
        </p>
      )}
    </div>
  );
};

const FAST_GOALS = [12, 14, 16, 18, 20, 24];

const FastCard: React.FC = () => {
  const s = useFoodSettings();
  const [, tick] = useState(0);
  // The clock moves once a minute (nothing that moves every second).
  useEffect(() => {
    if (!s.fast) return;
    const id = setInterval(() => tick((n) => n + 1), 60_000);
    return () => clearInterval(id);
  }, [s.fast]);
  const [goal, setGoal] = useState(16);
  const running = s.fast;
  const hours = running ? fastHours(running) : 0;
  return (
    <div className="temple-glass food-fast">
      <h4 className="temple-panel__title">
        <Timer size={14} aria-hidden="true" /> Fasting
      </h4>
      {running ? (
        <>
          <p className="food-fast__now tabular">
            {Math.floor(hours)} h {Math.floor((hours % 1) * 60)} min <span className="food-bar__of">of {running.goalHours} h</span>
          </p>
          <div className="food-bar__track">
            <span className="food-bar__fill" style={{ width: `${Math.min(100, (hours / running.goalHours) * 100)}%`, background: 'var(--food-water)' }} />
          </div>
          <p className="training-hint">
            Since {new Date(running.startedAt).toLocaleString(dateLocale(), { weekday: 'short', hour: '2-digit', minute: '2-digit' })}
            {hours >= running.goalHours ? '. Your goal is reached.' : `. ${Math.ceil(running.goalHours - hours)} h to go.`}
          </p>
          <div className="food-add__row">
            <button type="button" className="temple-btn temple-small-btn" onClick={() => endFast()}>
              End the fast
            </button>
            <button type="button" className="btn-modern-ghost" onClick={() => endFast({ discard: true })}>
              Started by mistake
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="food-add__row">
            <SelectInput value={String(goal)} onChange={(v) => setGoal(Number(v))} choices={FAST_GOALS.map((h) => ({ value: String(h), label: `${h} hours` }))} />
            <button type="button" className="temple-btn temple-small-btn" onClick={() => startFast(goal)}>
              Start a fast now
            </button>
          </div>
          <p className="training-hint">Your phone tells you when it’s reached. Fasting earns no XP of its own.</p>
        </>
      )}
      {(s.fasts ?? []).length > 0 && (
        <ul className="food-fast__past">
          {(s.fasts ?? []).slice(0, 4).map((f) => (
            <li key={f.startedAt}>
              {new Date(f.startedAt).toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short' })}: {Math.round(fastHours(f) * 10) / 10} h of {f.goalHours}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

// ---- The week ---------------------------------------------------------------------------------------------------------

const WeekCard: React.FC<{ meals: Meal[]; today: string; personId: string }> = ({ meals, today, personId }) => {
  const [table, setTable] = useState(false);
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const rows = days.map((d) => ({ day: d, totals: dayTotals(meals, d), target: targetsOn(personId, d).kcal }));
  const most = Math.max(1, ...rows.map((r) => Math.max(r.totals.kcal, r.target)));
  return (
    <div className="temple-glass food-week">
      <div className="training-recent__head">
        <h4 className="temple-panel__title">The last 7 days</h4>
        <SegmentedControl ariaLabel="Show" size="small" value={table ? 'table' : 'chart'} onChange={(v) => setTable(v === 'table')} options={[{ value: 'chart', label: 'Chart' }, { value: 'table', label: 'Table' }]} />
      </div>
      {table ? (
        <table className="food-items">
          <thead>
            <tr>
              <th>Day</th>
              <th>kcal</th>
              <th>Target</th>
              <th>Protein</th>
              <th>Carbs</th>
              <th>Fat</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.day}>
                <td>{new Date(`${r.day}T12:00:00`).toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric' })}</td>
                <td className="tabular">{r.totals.kcal}</td>
                <td className="tabular">{r.target}</td>
                <td className="tabular">{r.totals.protein} g</td>
                <td className="tabular">{r.totals.carbs} g</td>
                <td className="tabular">{r.totals.fat} g</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="food-chart" role="img" aria-label="Calories each day against the target (the table view lists them)">
          {rows.map((r) => (
            <div key={r.day} className="food-chart__day" tabIndex={0} title={`${r.totals.kcal} of ${r.target} kcal`}>
              <div className="food-chart__col">
                <span className="food-chart__target" style={{ bottom: `${(r.target / most) * 100}%` }} />
                <span className="food-chart__bar" data-near={Math.abs(r.totals.kcal - r.target) <= r.target * 0.1 && r.totals.kcal > 0 ? '' : undefined} style={{ height: `${(r.totals.kcal / most) * 100}%` }} />
              </div>
              <span className="food-chart__label">{new Date(`${r.day}T12:00:00`).toLocaleDateString(dateLocale(), { weekday: 'narrow' })}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
