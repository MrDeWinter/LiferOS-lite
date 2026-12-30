import React, { useEffect, useState } from 'react';
import { CalendarDays, Clock, Network, Plus } from 'lucide-react';
import { CrmDialog, DialogButtons, FormField, TextInput } from '../crm/forms';
import { SegmentedControl } from '../ui/SegmentedControl';
import { usePeople } from '../../lib/people';
import * as C from '../../lib/worlds/calendar';
import { mapId } from '../../lib/worlds/maps';
import { openTimeline, openTree } from '../../lib/worlds/nav';
import { saveTimeline, saveTree } from '../../lib/worlds/store';
import * as TL from '../../lib/worlds/timelines';
import * as T from '../../lib/worlds/trees';
import type { OpenWorld } from '../../lib/worlds/useWorld';
import { CalendarDialog } from './CalendarDialog';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The world's timelines as a list; the first one asks for the world's calendar in one step. */
export const TimelinesView: React.FC<{ ow: OpenWorld }> = ({ ow }) => {
  const [making, setMaking] = useState(false);
  const [calendar, setCalendar] = useState<null | 'first' | 'edit'>(null);
  const start = () => (ow.calendarSet ? setMaking(true) : setCalendar('first'));
  return (
    <div className="world-pad">
      {!ow.timelines.length ? (
        <section className="world-firststeps">
          <h2 className="world-section__title">Timelines</h2>
          <div className="world-emptymap surface-card">
            <Clock size={22} aria-hidden="true" />
            <strong>Start a timeline</strong>
            <span className="t-subheadline">The world’s history in its own calendar: ages as long spans, events with the cards they’re about, in lanes for a kingdom, a family or the book’s own beats.</span>
            <button type="button" className="btn-modern-primary" disabled={!ow.canEdit} onClick={start}>
              <Plus size={14} /> New timeline
            </button>
          </div>
        </section>
      ) : (
        <>
          <div className="world-history__head">
            <span className="t-subheadline">
              <CalendarDays size={13} /> {ow.calendarSet ? `The world’s calendar: ${C.daysInYear(ow.calendar)} days a year${ow.calendar.eras.length ? `, ${ow.calendar.eras.length} eras` : ''}` : 'No calendar set yet: the simple one (12 months of 30 days)'}
            </span>
            <button type="button" className="btn-modern-ghost" onClick={() => setCalendar('edit')}>
              Calendar…
            </button>
          </div>
          <div className="world-maps">
            {ow.timelines.map((t) => {
              const span = TL.timelineSpan(ow.calendar, t);
              const first = t.events.length || t.ages.length ? [...t.events.map((e) => e.at), ...t.ages.map((a) => a.start)].sort((a, b) => C.toHours(ow.calendar, a) - C.toHours(ow.calendar, b))[0] : undefined;
              return (
                <button key={t.id} type="button" className="world-mapcard surface-card world-historycard" onClick={() => openTimeline(t.id)}>
                  <span className="world-historycard__icon" aria-hidden="true">
                    <Clock size={18} />
                  </span>
                  <span className="world-mapcard__text">
                    <strong>{t.name}</strong>
                    <span className="t-footnote">
                      {t.events.length} {t.events.length === 1 ? 'event' : 'events'} · {t.ages.length} {t.ages.length === 1 ? 'age' : 'ages'}
                      {first ? ` · from ${C.yearName(ow.calendar, first.y)}` : ''}
                      {span && t.events.length + t.ages.length > 1 ? `, ${C.spanName(ow.calendar, span.to - span.from)}` : ''}
                    </span>
                  </span>
                </button>
              );
            })}
            {ow.canEdit && (
              <button type="button" className="world-mapcard world-mapcard--new" onClick={start}>
                <Plus size={18} /> New timeline
              </button>
            )}
          </div>
        </>
      )}
      <CalendarDialog open={calendar !== null} first={calendar === 'first'} onOpenChange={(o) => !o && setCalendar(null)} ow={ow} onDone={() => calendar === 'first' && setMaking(true)} />
      <NewTimelineDialog open={making} onOpenChange={setMaking} ow={ow} />
    </div>
  );
};

const NewTimelineDialog: React.FC<{ open: boolean; onOpenChange: (o: boolean) => void; ow: OpenWorld }> = ({ open, onOpenChange, ow }) => {
  const { me } = usePeople();
  const [name, setName] = useState('');
  const [precision, setPrecision] = useState<C.Precision>('year');
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (open) {
      setName(ow.timelines.length ? '' : `The history of ${ow.world.name}`);
      setProblem('');
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <CrmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="New timeline"
      width={460}
      onSubmit={async () => {
        if (!name.trim()) return;
        try {
          const t = TL.newTimeline({ id: mapId('timeline'), worldId: ow.world.id, name: name.trim(), precision, by: me.id, at: new Date().toISOString() });
          await saveTimeline(t);
          onOpenChange(false);
          openTimeline(t.id);
        } catch (e) {
          setProblem(errorText(e));
        }
      }}
      footer={<DialogButtons onCancel={() => onOpenChange(false)} submitLabel="Make the timeline" disabled={!name.trim()} />}
    >
      <FormField label="Name" wide>
        <TextInput autoFocus value={name} maxLength={TL.TIMELINE_LIMITS.name} placeholder="The Salt Wars" onChange={(e) => setName(e.target.value)} />
      </FormField>
      <FormField label="Dates as exact as" wide hint="Centuries of history count in years; one long night counts in hours. You can change it later.">
        <SegmentedControl ariaLabel="Dates as exact as" size="small" value={precision} onChange={setPrecision} options={[{ value: 'year', label: 'Years' }, { value: 'month', label: 'Months' }, { value: 'day', label: 'Days' }, { value: 'hour', label: 'Hours' }]} />
      </FormField>
      {problem && <p className="world-problem">{problem}</p>}
    </CrmDialog>
  );
};

/** The world's relation trees as a list. */
export const TreesView: React.FC<{ ow: OpenWorld }> = ({ ow }) => {
  const [making, setMaking] = useState(false);
  return (
    <div className="world-pad">
      {!ow.trees.length ? (
        <section className="world-firststeps">
          <h2 className="world-section__title">Relations</h2>
          <div className="world-emptymap surface-card">
            <Network size={22} aria-hidden="true" />
            <strong>Start a tree</strong>
            <span className="t-subheadline">A family, a guild, an army or a court: people as portraits, tied by what they are to each other. Every tie between two cards links them across the world.</span>
            <button type="button" className="btn-modern-primary" disabled={!ow.canEdit} onClick={() => setMaking(true)}>
              <Plus size={14} /> New tree
            </button>
          </div>
        </section>
      ) : (
        <div className="world-maps">
          {ow.trees.map((t) => {
            const v = t.versions[0]!;
            return (
              <button key={t.id} type="button" className="world-mapcard surface-card world-historycard" onClick={() => openTree(t.id)}>
                <span className="world-historycard__icon" aria-hidden="true">
                  <Network size={18} />
                </span>
                <span className="world-mapcard__text">
                  <strong>{t.name}</strong>
                  <span className="t-footnote">
                    {T.PRESET_NAMES[t.preset].name} · {v.nodes.length} {v.nodes.length === 1 ? 'person' : 'people'}
                    {t.versions.length > 1 ? ` · ${t.versions.length} versions` : ''}
                  </span>
                </span>
              </button>
            );
          })}
          {ow.canEdit && (
            <button type="button" className="world-mapcard world-mapcard--new" onClick={() => setMaking(true)}>
              <Plus size={18} /> New tree
            </button>
          )}
        </div>
      )}
      <NewTreeDialog open={making} onOpenChange={setMaking} ow={ow} />
    </div>
  );
};

const NewTreeDialog: React.FC<{ open: boolean; onOpenChange: (o: boolean) => void; ow: OpenWorld }> = ({ open, onOpenChange, ow }) => {
  const { me } = usePeople();
  const [name, setName] = useState('');
  const [preset, setPreset] = useState<T.TreePreset>('family');
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (open) {
      setName('');
      setPreset('family');
      setProblem('');
    }
  }, [open]);
  return (
    <CrmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="New tree"
      description="What is it? It sets the names of the ties (parent, partner; reports to; sworn to), which you can change."
      width={520}
      onSubmit={async () => {
        if (!name.trim()) return;
        try {
          const t = T.newTree({ id: mapId('tree'), worldId: ow.world.id, name: name.trim(), preset, by: me.id, at: new Date().toISOString() });
          await saveTree(t);
          onOpenChange(false);
          openTree(t.id);
        } catch (e) {
          setProblem(errorText(e));
        }
      }}
      footer={<DialogButtons onCancel={() => onOpenChange(false)} submitLabel="Make the tree" disabled={!name.trim()} />}
    >
      <FormField label="Name" wide>
        <TextInput autoFocus value={name} maxLength={T.TREE_LIMITS.name} placeholder="The Vells" onChange={(e) => setName(e.target.value)} />
      </FormField>
      <div className="world-tree__presets" data-wide="">
        {T.TREE_PRESETS.map((p) => (
          <button key={p} type="button" className="world-tree__preset" aria-pressed={preset === p} onClick={() => setPreset(p)}>
            <strong>{T.PRESET_NAMES[p].name}</strong>
            <span className="t-footnote">{T.PRESET_NAMES[p].says}</span>
          </button>
        ))}
      </div>
      {problem && <p className="world-problem">{problem}</p>}
    </CrmDialog>
  );
};
