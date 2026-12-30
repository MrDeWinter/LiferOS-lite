import React, { useEffect, useRef, useState } from 'react';
import { dateLocale } from '../../lib/region';
import type { BodyView } from '../../lib/temple/body';
import { saveBody, type BodyPatch } from '../../lib/temple/healthStore';
import { dateOf } from '../../lib/temple/days';
import { EFFORT_MAX } from '../../lib/temple/bodyStats';
import { TemplePanel } from './TempleCharts';
import '../crm/crm.css';

/**
 * The Body tab's "You": height, weight, sex and birth year as the person gives them (kept privately with their
 * Temple, never in the profile everyone sees), and what follows: BMI, resting calories, and the effort bonus on steps
 * and workouts (bodyStats.ts has the formulas and where they come from). Saved a moment after typing stops.
 */
export const BodyYou: React.FC<{ body: BodyView; personId: string }> = ({ body, personId }) => {
  const you = body.you;
  const [draft, setDraft] = useState({ height: you.heightCm?.toString() ?? '', weight: you.weightFrom === 'you' ? (you.weightKg?.toString() ?? '') : '', year: you.birthYear?.toString() ?? '' });
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const editing = useRef(false);
  // A change from the phone shows here unless something's being typed.
  useEffect(() => {
    if (!editing.current) setDraft({ height: you.heightCm?.toString() ?? '', weight: you.weightFrom === 'you' ? (you.weightKg?.toString() ?? '') : '', year: you.birthYear?.toString() ?? '' });
  }, [you.heightCm, you.weightKg, you.weightFrom, you.birthYear]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const number = (text: string) => {
    const v = Number(text.replace(',', '.'));
    return text.trim() && Number.isFinite(v) ? v : undefined;
  };
  const change = (field: 'height' | 'weight' | 'year', text: string) => {
    const next = { ...draft, [field]: text };
    setDraft(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const patch: BodyPatch = { heightCm: number(next.height), birthYear: number(next.year) };
      // A weight from Health Connect stays unless one is typed here.
      if (next.weight.trim() || you.weightFrom === 'you') patch.weightKg = number(next.weight);
      saveBody(personId, patch);
    }, 700);
  };
  const field = (id: 'height' | 'weight' | 'year', label: string, unit: string, placeholder: string) => (
    <label className="body-you__field">
      <span>{label}</span>
      <span className="body-you__input">
        <input
          className="crm-input"
          inputMode="decimal"
          value={draft[id]}
          placeholder={placeholder}
          aria-label={label}
          onFocus={() => (editing.current = true)}
          onBlur={() => (editing.current = false)}
          onChange={(e) => change(id, e.target.value)}
        />
        {unit && <span className="body-you__unit">{unit}</span>}
      </span>
    </label>
  );

  const weightNote =
    you.weightFrom === 'health' && you.weightKg !== undefined
      ? `${you.weightKg.toLocaleString(dateLocale(), { maximumFractionDigits: 1 })} kg from Health Connect${you.weightDay ? `, ${dateOf(you.weightDay).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' })}` : ''}`
      : null;
  return (
    <TemplePanel title="You" subtitle="Kept with your Temple, for you alone: BMI, resting calories, and your effort bonus">
      <div className="body-you">
        <div className="body-you__fields">
          {field('height', 'Height', 'cm', '175')}
          {field('weight', 'Weight', 'kg', weightNote ? '' : '72')}
          <label className="body-you__field">
            <span>Sex</span>
            <select className="crm-input" value={you.sex ?? ''} aria-label="Sex" onChange={(e) => saveBody(personId, { sex: (e.target.value || undefined) as BodyPatch['sex'] })}>
              <option value="">Not said</option>
              <option value="female">Female</option>
              <option value="male">Male</option>
              <option value="other">Rather not say</option>
            </select>
          </label>
          {field('year', 'Born in', '', '1990')}
        </div>
        {weightNote && <p className="body-note">{weightNote}. A weight typed here counts until a newer one comes from your phone.</p>}
        <dl className="body-facts">
          <div>
            <dt>BMI</dt>
            <dd>{you.bmi === null ? '–' : `${you.bmi.toLocaleString(dateLocale(), { maximumFractionDigits: 1 })}, ${you.bmiWords}`}</dd>
          </div>
          <div>
            <dt>At rest</dt>
            <dd>{you.restingKcal === null ? '–' : `about ${you.restingKcal.toLocaleString(dateLocale())} kcal a day`}</dd>
          </div>
          <div>
            <dt>Effort bonus</dt>
            <dd>{you.missing.length ? '–' : `×${you.effort.toFixed(2)} on steps and workouts`}</dd>
          </div>
          <div>
            <dt>Highest heart rate</dt>
            <dd>{you.maxHr === null ? '–' : `about ${you.maxHr} bpm`}</dd>
          </div>
        </dl>
        <p className="body-note">
          {you.missing.length
            ? `Add ${you.missing.join(', ').replace(/, ([^,]*)$/, ' and $1')} for your effort bonus.`
            : `The same steps take more out of some bodies than others: heavier, older and women’s bodies rest at a lower rate per kilo, so the effort is greater. The 2024 Compendium of Physical Activities corrects for it with your own resting rate (Harris-Benedict); that’s your ×${you.effort.toFixed(2)}, from ×1.00 to ×${EFFORT_MAX.toFixed(2)}. In a workout your watch saw, minutes at vigorous effort (60% of your heart-rate reserve and up, as ACSM counts it) count double, ×2 at most.`}{' '}
          BMI can’t tell muscle from fat, and resting calories (Mifflin-St Jeor) can be a couple of hundred off for one person: rough guides, not measures.
        </p>
      </div>
    </TemplePanel>
  );
};
