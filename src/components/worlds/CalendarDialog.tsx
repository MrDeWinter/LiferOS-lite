import React, { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { CrmDialog, DialogButtons, FormField } from '../crm/forms';
import { SegmentedControl } from '../ui/SegmentedControl';
import * as C from '../../lib/worlds/calendar';
import { mapId } from '../../lib/worlds/maps';
import { saveWorld } from '../../lib/worlds/store';
import type { OpenWorld } from '../../lib/worlds/useWorld';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * The world's calendar, set once for all its timelines: like Earth's, simple (12 months of 30 days), or the
 * author's own (months and their days, hours in a day, how years are counted and named, eras). Dates already on
 * timelines keep their place in the count; they're shown in the new calendar's words.
 */
export const CalendarDialog: React.FC<{ open: boolean; onOpenChange: (o: boolean) => void; ow: OpenWorld; first?: boolean; onDone?: () => void }> = ({ open, onOpenChange, ow, first, onDone }) => {
  const [cal, setCal] = useState<C.WorldCalendar>(ow.calendar);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (open) {
      setCal(ow.calendar);
      setProblem('');
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (preset: C.WorldCalendar['preset']) => setCal(preset === 'own' ? { ...cal, preset: 'own' } : C.CALENDAR_PRESETS[preset]);
  const setMonth = (i: number, patch: Partial<C.CalendarMonth>) => setCal({ ...cal, preset: 'own', months: cal.months.map((m, j) => (j === i ? { ...m, ...patch } : m)) });
  const setEra = (i: number, patch: Partial<C.Era>) => setCal({ ...cal, preset: 'own', eras: cal.eras.map((e, j) => (j === i ? { ...e, ...patch } : e)) });
  const example = C.dateName(cal, { y: 411, m: Math.min(2, cal.months.length - 1), d: 2 });
  return (
    <CrmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={first ? 'How does time pass in this world?' : 'The world’s calendar'}
      description={first ? 'Set once for every timeline in this world; change it any time.' : 'For every timeline in this world. Dates already on them keep their place and are written in the new calendar’s words.'}
      width={640}
      readOnly={!ow.canEdit}
      onSubmit={async () => {
        const clean = C.cleanCalendar(cal);
        try {
          await saveWorld({ ...ow.world, calendar: clean });
          onOpenChange(false);
          onDone?.();
        } catch (e) {
          setProblem(errorText(e));
        }
      }}
      footer={ow.canEdit ? <DialogButtons onCancel={() => onOpenChange(false)} submitLabel={first ? 'Use this calendar' : 'Save'} /> : <button type="button" className="btn-modern-secondary" onClick={() => onOpenChange(false)}>Close</button>}
    >
      <FormField label="Start from" wide>
        <SegmentedControl
          ariaLabel="Calendar"
          value={cal.preset}
          onChange={pick}
          options={[
            { value: 'earth', label: 'Like Earth' },
            { value: 'simple', label: 'Simple: 12 months of 30 days' },
            { value: 'own', label: 'My own' },
          ]}
        />
      </FormField>
      {cal.preset === 'own' && (
        <>
          <FormField label="Months" wide hint={`${C.daysInYear(cal)} days a year. Every year is the same length.`}>
            <div className="world-cal__months">
              {cal.months.map((m, i) => (
                <div key={i} className="world-map__row">
                  <input className="crm-input" aria-label={`Month ${i + 1}’s name`} value={m.name} maxLength={40} onChange={(e) => setMonth(i, { name: e.target.value })} style={{ flex: 1, minWidth: 0 }} />
                  <input className="crm-input world-map__num" inputMode="numeric" aria-label={`${m.name}: days`} value={String(m.days)} onChange={(e) => setMonth(i, { days: Math.max(1, Math.min(1000, Number(e.target.value) || 1)) })} />
                  <span className="t-footnote">days</span>
                  {cal.months.length > 1 && (
                    <button type="button" className="icon-btn" aria-label={`Remove ${m.name}`} onClick={() => setCal({ ...cal, months: cal.months.filter((_, j) => j !== i) })}>
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              ))}
              {cal.months.length < 40 && (
                <button type="button" className="btn-modern-ghost" onClick={() => setCal({ ...cal, months: [...cal.months, { name: `Month ${cal.months.length + 1}`, days: 30 }] })}>
                  <Plus size={13} /> Another month
                </button>
              )}
            </div>
          </FormField>
          <FormField label="Hours in a day">
            <input className="crm-input world-map__num" inputMode="numeric" value={String(cal.hoursPerDay)} onChange={(e) => setCal({ ...cal, hoursPerDay: Math.max(1, Math.min(200, Number(e.target.value) || 1)) })} />
          </FormField>
          <FormField label="Years are counted">
            <select className="crm-input crm-select" value={cal.yearZero ? 'zero' : 'one'} onChange={(e) => setCal({ ...cal, yearZero: e.target.value === 'zero' })}>
              <option value="one">From year 1 (no year zero)</option>
              <option value="zero">From year 0</option>
            </select>
          </FormField>
          <FormField label="After years, from the start" hint="Like AD. Leave empty for none.">
            <input className="crm-input" value={cal.after} maxLength={12} placeholder="AS" onChange={(e) => setCal({ ...cal, after: e.target.value })} />
          </FormField>
          <FormField label="After years before it" hint="Like BC. Empty shows them as −20.">
            <input className="crm-input" value={cal.before} maxLength={12} placeholder="BS" onChange={(e) => setCal({ ...cal, before: e.target.value })} />
          </FormField>
          <FormField label="Eras" wide hint="Each era counts its own years from where it starts in the whole count (“412 SA”). Without eras, years run on from the start.">
            <div className="world-cal__months">
              {cal.eras.map((e, i) => (
                <div key={e.id} className="world-map__row">
                  <input className="crm-input" aria-label="Era’s name" value={e.name} maxLength={60} placeholder="The Second Age" onChange={(ev) => setEra(i, { name: ev.target.value })} style={{ flex: 1, minWidth: 0 }} />
                  <input className="crm-input world-map__num" aria-label={`${e.name}: suffix`} value={e.suffix} maxLength={12} placeholder="SA" onChange={(ev) => setEra(i, { suffix: ev.target.value })} />
                  <span className="t-footnote">starts in year</span>
                  <input className="crm-input world-map__num" inputMode="numeric" aria-label={`${e.name}: starts in year`} value={String(e.start + (cal.yearZero ? 0 : 1))} onChange={(ev) => setEra(i, { start: (Number(ev.target.value) || 0) - (cal.yearZero ? 0 : 1) })} />
                  <button type="button" className="icon-btn" aria-label={`Remove ${e.name}`} onClick={() => setCal({ ...cal, eras: cal.eras.filter((_, j) => j !== i) })}>
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
              {cal.eras.length < 40 && (
                <button type="button" className="btn-modern-ghost" onClick={() => setCal({ ...cal, preset: 'own', eras: [...cal.eras, { id: mapId('era'), name: '', suffix: '', start: (cal.eras[cal.eras.length - 1]?.start ?? -1) + 1 }] })}>
                  <Plus size={13} /> An era
                </button>
              )}
            </div>
          </FormField>
        </>
      )}
      <FormField label="A date in it" wide>
        <span className="t-callout">{example}</span>
      </FormField>
      {problem && <p className="world-problem">{problem}</p>}
    </CrmDialog>
  );
};
