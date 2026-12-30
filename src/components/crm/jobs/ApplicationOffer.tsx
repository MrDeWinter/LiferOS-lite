import React, { useEffect, useState } from 'react';
import { currencyChoices } from '../../../lib/region';
import type { Application, JobOffer, SalaryPeriod } from '../../../types/crm';
import { saveOffer } from '../../../lib/crm/store';
import { SALARY_PERIODS } from '../../../lib/crm/schema';
import { formatMoney } from '../../../lib/crm/format';
import { yearly } from '../../../lib/jobs/match';
import { jobProfileOf } from '../../../lib/jobs/jobSearch';
import { CURRENCIES } from '../dialogs';
import { TextArea, TextInput } from '../forms';
import { useCrm } from '../CrmContext';
import './jobs.css';

/**
 * An offer: what's on the table, how it compares with your minimum and with
 * what the job advertised, and the things to check before saying yes. Saves
 * when you leave a field. (Negotiation scripts come from the Career coach.)
 */

const CHECKLIST: { id: string; label: string }[] = [
  { id: 'contract', label: 'Kind of contract, and how long the probation period is' },
  { id: 'notice', label: 'Notice period, for you and for them' },
  { id: 'hours', label: 'Working hours, and whether overtime is paid' },
  { id: 'place', label: 'Where you’ll work: office days, remote, travel' },
  { id: 'holidays', label: 'Holidays, and how they’re counted' },
  { id: 'pension', label: 'Pension, insurance and other benefits' },
  { id: 'bonus', label: 'How bonus or commission is earned and paid' },
  { id: 'clauses', label: 'Non-compete or other clauses that limit you afterwards' },
  { id: 'start', label: 'Start date, and what the first weeks look like' },
];

function comparison(amount: number | undefined, period: SalaryPeriod | undefined, currency: string | undefined, application: Application, minimum: ReturnType<typeof jobProfileOf>['minSalary']): string[] {
  if (amount === undefined || !currency) return [];
  const lines: string[] = [];
  const perYear = yearly(amount, period) ?? amount;
  const money = (n: number) => formatMoney({ amount: Math.round(n), currency });
  if (minimum) {
    if (minimum.currency !== currency) lines.push(`Your minimum is in ${minimum.currency}, so it isn’t compared.`);
    else if (perYear >= minimum.amount) lines.push(`${money(perYear - minimum.amount)} a year above the least you’d accept.`);
    else lines.push(`${money(minimum.amount - perYear)} a year below the least you’d accept.`);
  }
  const low = application.salaryMin?.currency === currency ? yearly(application.salaryMin.amount, application.salaryPeriod) : undefined;
  const high = application.salaryMax?.currency === currency ? yearly(application.salaryMax.amount, application.salaryPeriod) : undefined;
  if (high !== undefined && perYear > high) lines.push('Above the range the job advertised.');
  else if (low !== undefined && perYear < low) lines.push(`Below the range the job advertised (from ${money(low)} a year).`);
  else if (low !== undefined || high !== undefined) lines.push('Within the range the job advertised.');
  if (period && period !== 'year') lines.push(`That’s about ${money(perYear)} a year.`);
  return lines;
}

export const ApplicationOffer: React.FC<{ application: Application }> = ({ application }) => {
  const { personId, people, space, canEdit } = useCrm();
  const [offer, setOffer] = useState<JobOffer>(application.offer ?? {});
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!dirty) setOffer(application.offer ?? {});
  }, [application.offer, dirty]);

  const set = (patch: Partial<JobOffer>) => {
    setDirty(true);
    setOffer((o) => ({ ...o, ...patch }));
  };
  const save = (next = offer) => {
    saveOffer(personId, application.id, next, people);
    setDirty(false);
  };
  const currency = offer.salary?.currency ?? application.salaryMin?.currency ?? space.currency;
  const lines = comparison(offer.salary?.amount, offer.salaryPeriod ?? 'year', offer.salary?.currency, application, jobProfileOf(space).minSalary);
  const checked = new Set(offer.checked ?? []);

  return (
    <div
      className="job-offer"
      onBlur={(e) => {
        if (dirty && !e.currentTarget.contains(e.relatedTarget as Node)) save();
      }}
    >
      <fieldset className="crm-form__fieldset" disabled={!canEdit}>
        <div className="job-offer__grid">
          <label className="crm-form__field">
            <span className="crm-form__label">Pay offered</span>
            <span className="crm-input-group">
              <TextInput
                type="number"
                min="0"
                step="any"
                value={offer.salary?.amount ?? ''}
                onChange={(e) => {
                  const amount = Number(e.target.value);
                  set({ salary: e.target.value && Number.isFinite(amount) ? { amount, currency } : undefined });
                }}
                aria-label="Pay offered"
              />
              <select className="crm-input crm-select" value={currency} onChange={(e) => set({ salary: offer.salary ? { ...offer.salary, currency: e.target.value } : undefined })} aria-label="Currency">
                {currencyChoices(CURRENCIES).map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
              <select className="crm-input crm-select" value={offer.salaryPeriod ?? 'year'} onChange={(e) => set({ salaryPeriod: e.target.value as SalaryPeriod })} aria-label="Paid">
                {SALARY_PERIODS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </span>
          </label>
          <label className="crm-form__field">
            <span className="crm-form__label">Bonus, commission, shares</span>
            <TextInput value={offer.extras ?? ''} onChange={(e) => set({ extras: e.target.value })} placeholder="In their words" />
          </label>
          <label className="crm-form__field">
            <span className="crm-form__label">Start date</span>
            <TextInput type="date" value={offer.startDate ?? ''} onChange={(e) => set({ startDate: e.target.value || undefined })} />
          </label>
          <label className="crm-form__field">
            <span className="crm-form__label">Answer by</span>
            <TextInput type="date" value={offer.answerBy ?? ''} onChange={(e) => set({ answerBy: e.target.value || undefined })} />
          </label>
        </div>

        {lines.length > 0 && (
          <ul className="job-offer__compare" aria-label="How it compares">
            {lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        )}

        <label className="crm-form__field">
          <span className="crm-form__label">Notes</span>
          <TextArea value={offer.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} rows={3} placeholder="Anything else they said" />
        </label>

        <section className="job-offer__check" aria-label="Before you say yes">
          <h3 className="job-detail__h">
            Before you say yes <span className="job-offer__count">{checked.size} of {CHECKLIST.length} checked</span>
          </h3>
          <ul>
            {CHECKLIST.map((item) => (
              <li key={item.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={checked.has(item.id)}
                    onChange={(e) => {
                      const next = { ...offer, checked: e.target.checked ? [...checked, item.id] : [...checked].filter((x) => x !== item.id) };
                      setOffer(next);
                      save(next);
                    }}
                  />
                  {item.label}
                </label>
              </li>
            ))}
          </ul>
        </section>
      </fieldset>
      {dirty && <p className="t-footnote" style={{ margin: 0 }}>Saves when you leave the field.</p>}
    </div>
  );
};
