import React, { useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { usePeople, type DateOrder, type PersonRegion, type WeekStart } from '../../lib/people';
import { SegmentedControl } from '../ui/SegmentedControl';
import { CountrySelect, CurrencySelect } from '../account/ProfileFields';
import { SectionHead } from './SectionHead';

const SAMPLE_DAY = new Date(2026, 11, 31);
const DATE_LOCALE: Record<DateOrder, string | undefined> = { auto: undefined, dmy: 'en-GB', mdy: 'en-US', ymd: 'en-CA' };
const example = (order: DateOrder) => SAMPLE_DAY.toLocaleDateString(DATE_LOCALE[order], { year: 'numeric', month: '2-digit', day: '2-digit' });

const DATE_ORDERS: { value: DateOrder; label: string }[] = [
  { value: 'auto', label: `Automatic (${example('auto')})` },
  { value: 'dmy', label: `Day, month, year (${example('dmy')})` },
  { value: 'mdy', label: `Month, day, year (${example('mdy')})` },
  { value: 'ymd', label: `Year, month, day (${example('ymd')})` },
];

/**
 * Settings → Language & region: where you live, the currency you think in,
 * and how dates and weeks are shown. Follows your account to every device.
 */
export const RegionSection: React.FC = () => {
  const { me, mode, updateMe } = usePeople();
  const [problem, setProblem] = useState<string | null>(null);
  const region = me.region;

  const change = async (patch: Partial<PersonRegion>) => {
    setProblem(await updateMe({ region: { ...region, ...patch } }));
  };

  return (
    <>
      <SectionHead
        title="Language & region"
        scope={mode === 'online' ? 'Follows you to every device' : 'On this computer'}
        intro="Money in the CRM, where you live for the job search, and how dates and calendars look across LiferOS. Times use this computer’s clock."
      />
      <section className="settings-card">
        <div className="settings-row">
          <div>
            <div className="t-headline">Where you live</div>
            <div className="t-footnote">New job searches start from it, so remote jobs only open to other countries can be left out.</div>
          </div>
          <CountrySelect className="settings-input" value={region.country} onChange={(country) => void change({ country })} />
        </div>
        <div className="settings-row">
          <div>
            <div className="t-headline">Currency</div>
            <div className="t-footnote">New CRM spaces, deals and salary amounts start in it. Amounts already saved keep their own currency.</div>
          </div>
          <CurrencySelect className="settings-input" value={region.currency} onChange={(currency) => void change({ currency })} />
        </div>
      </section>
      <section className="settings-card">
        <div className="settings-row">
          <div>
            <div className="t-headline">First day of the week</div>
            <div className="t-footnote">For calendars, the board’s week and planner views, and weekly charts.</div>
          </div>
          <SegmentedControl<WeekStart>
            ariaLabel="First day of the week"
            value={region.weekStart}
            onChange={(weekStart) => void change({ weekStart })}
            options={[
              { value: 'monday', label: 'Monday' },
              { value: 'sunday', label: 'Sunday' },
              { value: 'saturday', label: 'Saturday' },
            ]}
          />
        </div>
        <div className="settings-row">
          <div>
            <div className="t-headline">Dates</div>
            <div className="t-footnote">The order of day, month and year. Automatic follows this browser’s language.</div>
          </div>
          <select className="settings-input" value={region.dateOrder} onChange={(e) => void change({ dateOrder: e.target.value as DateOrder })} aria-label="Date format">
            {DATE_ORDERS.map((d) => (
              <option key={d.value} value={d.value}>
                {d.label}
              </option>
            ))}
          </select>
        </div>
      </section>
      {problem && (
        <p className="settings-note" data-tone="error">
          <AlertCircle size={13} /> {problem}
        </p>
      )}
    </>
  );
};
