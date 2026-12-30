import React, { useEffect, useState } from 'react';
import { CrmDialog } from '../crm/forms';
import { keptWeight, shownWeight } from '../../lib/training/plan';
import { barOf, platesFor, platesOf, plateChoices, plateText, weightText } from '../../lib/training/progress';
import { saveTraining, useTraining } from '../../lib/training/actions';

/**
 * The plate calculator: which plates go on each side of the bar for a weight, with the
 * person's own bar and the plates their gym has (kept in their training settings, so the phone uses the same).
 */

const typed = (text: string): number | undefined => {
  const n = Number(text.replace(',', '.'));
  return text.trim() && Number.isFinite(n) && n >= 0 ? n : undefined;
};

/** A weight in the person's unit, decimals allowed ("62.5", "62,5"), kept as kg. */
export const WeightBox: React.FC<{ kg: number | undefined; unit: 'kg' | 'lb'; onChange: (kg: number | undefined) => void; label: string; max?: number; className?: string }> = ({ kg, unit, onChange, label, max = 1000, className }) => {
  const shown = kg === undefined ? '' : String(shownWeight(kg, unit));
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  return (
    <span className={`training-weightbox ${className ?? ''}`}>
      <input
        className="crm-input"
        inputMode="decimal"
        aria-label={`${label} (${unit})`}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const n = typed(e.target.value);
          if (n !== undefined && n <= max) onChange(n === 0 ? undefined : keptWeight(n, unit));
          else if (!e.target.value.trim()) onChange(undefined);
        }}
        onBlur={() => setText(shown)}
      />
      <span className="training-weightbox__unit" aria-hidden="true">
        {unit}
      </span>
    </span>
  );
};

/** One side of the bar, as it's loaded: the sleeve, then each plate, heavier ones taller. */
export const BarSide: React.FC<{ plates: number[]; unit: 'kg' | 'lb' }> = ({ plates, unit }) => {
  const heaviest = Math.max(25, ...plates);
  return (
    <div className="training-bar" role="img" aria-label={plates.length ? `Each side: ${plates.map((p) => plateText(p, unit)).join(' + ')} ${unit}` : 'The bar alone'}>
      <span className="training-bar__collar" aria-hidden="true" />
      {plates.map((p, i) => (
        <span key={i} className="training-bar__plate" style={{ height: `${Math.round(28 + 72 * Math.sqrt(p / heaviest))}%` }} aria-hidden="true">
          <span>{plateText(p, unit)}</span>
        </span>
      ))}
      <span className="training-bar__sleeve" aria-hidden="true" />
    </div>
  );
};

/** What a weight takes, in words. */
export function plateWords(kg: number, barKg: number, plates: readonly number[], unit: 'kg' | 'lb'): { side: number[]; line: string; exact: boolean } {
  const load = platesFor(kg, barKg, plates);
  if (load.belowBar) return { side: [], line: `That’s less than the bar (${weightText(barKg, unit)}).`, exact: false };
  if (!load.side.length) return { side: [], line: `The bar alone (${weightText(barKg, unit)}).`, exact: load.exact };
  const each = `Each side: ${load.side.map((p) => plateText(p, unit)).join(' + ')} ${unit}.`;
  return { side: load.side, line: load.exact ? each : `${each} That makes ${weightText(load.madeKg, unit)}, the nearest your plates can make.`, exact: load.exact };
}

const BAR_CHOICES = { kg: [20, 15, 10, 0], lb: [45, 35, 15, 0] } as const;

export const PlatesDialog: React.FC<{ open: boolean; kg?: number; onClose: () => void }> = ({ open, kg, onClose }) => {
  const training = useTraining();
  const unit = training.unit;
  const [weight, setWeight] = useState<number | undefined>(kg);
  useEffect(() => {
    if (open) setWeight(kg ?? (unit === 'lb' ? keptWeight(135, 'lb') : 60));
  }, [open, kg, unit]);
  const bar = barOf(training);
  const plates = platesOf(training);
  const togglePlate = (p: number) => {
    const has = plates.some((x) => Math.abs(x - p) < 0.01);
    const next = has ? plates.filter((x) => Math.abs(x - p) >= 0.01) : [...plates, p];
    saveTraining({ platesKg: next.length ? next : undefined });
  };
  const words = weight !== undefined ? plateWords(weight, bar, plates, unit) : null;
  return (
    <CrmDialog open={open} onOpenChange={(o) => !o && onClose()} title="Plates" description="Which plates go on each side of the bar. Your bar and plates are kept for every device." width={560} onSubmit={onClose} footer={<button type="submit" className="btn-modern-primary">Done</button>}>
      <label className="crm-form__field" data-wide="">
        <span className="crm-form__label">Weight on the bar</span>
        <WeightBox kg={weight} unit={unit} onChange={setWeight} label="Weight on the bar" />
      </label>
      {words && (
        <div className="crm-form__field training-plates__result" data-wide="" role="status">
          <BarSide plates={words.side} unit={unit} />
          <p className={words.exact ? 'training-plates__line' : 'training-plates__line training-plates__line--near'}>{words.line}</p>
        </div>
      )}
      <fieldset className="crm-form__field" data-wide="">
        <legend className="crm-form__label">Your bar</legend>
        <div className="temple-days training-plates__chips">
          {BAR_CHOICES[unit].map((b) => {
            const value = keptWeight(b, unit);
            return (
              <button key={b} type="button" className="temple-days__day" aria-pressed={Math.abs(bar - value) < 0.02} onClick={() => saveTraining({ barKg: value })}>
                {b === 0 ? 'No bar' : `${b} ${unit}`}
              </button>
            );
          })}
        </div>
      </fieldset>
      <fieldset className="crm-form__field" data-wide="">
        <legend className="crm-form__label">Plates your gym has</legend>
        <div className="temple-days training-plates__chips">
          {plateChoices(unit).map((p) => (
            <button key={p} type="button" className="temple-days__day" aria-pressed={plates.some((x) => Math.abs(x - p) < 0.01)} onClick={() => togglePlate(p)}>
              {plateText(p, unit)} {unit}
            </button>
          ))}
        </div>
        {(training.platesKg || training.barKg !== undefined) && (
          <button type="button" className="training-link training-plates__reset" onClick={() => saveTraining({ barKg: undefined, platesKg: undefined })}>
            Back to the usual bar and plates
          </button>
        )}
      </fieldset>
    </CrmDialog>
  );
};
