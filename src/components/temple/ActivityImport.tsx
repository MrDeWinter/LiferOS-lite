import React, { useMemo, useRef, useState } from 'react';
import { CheckCircle2, FileUp, Undo2 } from 'lucide-react';
import { CrmDialog } from '../crm/forms';
import { dateLocale } from '../../lib/region';
import { confirmAction } from '../../lib/confirm';
import { deleteWorkouts, workoutsState } from '../../lib/training/workoutStore';
import { syncTrainingXp } from '../../lib/training/sync';
import { SPORT_WORDS, distanceWords, durationWords } from '../../lib/training/activity';
import { metresBetween, SPORTS, type Sport } from '../../lib/training/track';
import { bringIn, planImports, readActivityFiles, type ImportDone } from '../../lib/training/activityImport';
import type { FoundActivity, PlannedImport } from '../../lib/training/activityFiles';
import { IMPORTED_XP_DAYS } from '../../lib/training/xp';

/**
 * Bringing in runs, walks, hikes and rides: GPX, TCX and FIT files, and Strava's or
 * Garmin's export as it comes (a .zip), read on this device. Every activity found is shown with what it was and came
 * to; the ones LiferOS has already and the ones that aren't runs, walks, hikes or rides are left out (a sport can be
 * picked for those), and the person brings in what's ticked. The whole import can be taken back.
 */

type Step = 'pick' | 'reading' | 'check' | 'saving' | 'done';
const SHOWN = 300;

/** About how far it went, for the list (the whole working-out comes when it's brought in). */
function roughMetres(f: FoundActivity): number {
  if (f.totals?.distanceM) return f.totals.distanceM;
  let m = 0;
  for (let i = 1; i < f.points.length; i++) {
    const a = f.points[i - 1];
    const b = f.points[i];
    if (a.lat !== undefined && b.lat !== undefined) m += metresBetween(a.lat, a.lng!, b.lat, b.lng!);
  }
  return m || (f.points[f.points.length - 1]?.d ?? 0);
}

export const ActivityImportDialog: React.FC<{ open: boolean; personId: string; unit: 'km' | 'mi'; onClose: () => void }> = ({ open, personId, unit, onClose }) => {
  const [step, setStep] = useState<Step>('pick');
  const [progress, setProgress] = useState('');
  const [plans, setPlans] = useState<PlannedImport[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [sports, setSports] = useState<Record<string, Sport>>({});
  const [done, setDone] = useState<ImportDone | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const reset = () => {
    setStep('pick');
    setPlans([]);
    setProblems([]);
    setTicked(new Set());
    setSports({});
    setDone(null);
    setFailure(null);
  };
  const close = () => {
    reset();
    onClose();
  };

  const read = async (files: File[]) => {
    if (!files.length) return;
    setStep('reading');
    setFailure(null);
    setProgress('Opening…');
    try {
      const result = await readActivityFiles(files, (what, n) => setProgress(`${n} read · ${what.split('/').pop()}`));
      const planned = planImports(result.found);
      setPlans(planned);
      setProblems(result.problems);
      setTicked(new Set(planned.filter((p) => p.status === 'new').map((p) => p.id)));
      setSports(Object.fromEntries(planned.map((p) => [p.id, p.found.sport ?? 'run'])));
      setStep('check');
    } catch {
      setFailure('Those files couldn’t be read. Pick GPX, TCX or FIT files, or the .zip Strava or Garmin sends you.');
      setStep('pick');
    }
  };

  const save = async () => {
    const picked = plans.filter((p) => ticked.has(p.id) && p.status !== 'same').map((plan) => ({ plan, sport: sports[plan.id] ?? plan.found.sport ?? 'run' }));
    if (!picked.length) return;
    setStep('saving');
    setProgress(`0 of ${picked.length}`);
    try {
      const result = await bringIn(personId, picked, (n, total) => setProgress(`${n} of ${total}`));
      setDone(result);
      setStep('done');
    } catch (e) {
      setFailure(`It stopped part of the way: ${e instanceof Error ? e.message : 'something went wrong'}. What came in stays; bring the files in again for the rest (nothing comes in twice).`);
      setStep('check');
    }
  };

  const undo = async () => {
    if (!done) return;
    const ids = workoutsState().workouts.filter((w) => w.imported?.at === done.at).map((w) => w.id);
    if (!(await confirmAction({ title: `Take back ${ids.length} ${ids.length === 1 ? 'activity' : 'activities'}?`, description: 'Everything this import brought in goes, with its routes and any XP it earned. Shoes and bikes it added stay.', confirmLabel: 'Take it back' }))) return;
    await deleteWorkouts(ids);
    syncTrainingXp(personId);
    close();
  };

  const counts = useMemo(() => ({ fresh: plans.filter((p) => p.status === 'new').length, same: plans.filter((p) => p.status === 'same').length, other: plans.filter((p) => p.status === 'other').length }), [plans]);
  const picking = plans.filter((p) => ticked.has(p.id) && p.status !== 'same').length;
  const rows = plans.slice(0, SHOWN);

  return (
    <CrmDialog
      open={open}
      onOpenChange={(o) => !o && step !== 'saving' && close()}
      width={860}
      title="Bring in activities"
      description={step === 'pick' ? 'From GPX, TCX or FIT files, or the export Strava or Garmin sends you (a .zip, as it comes). They’re read on this computer; only what you bring in is kept.' : undefined}
      onSubmit={() => (step === 'check' ? void save() : step === 'done' ? close() : undefined)}
      footer={
        step === 'check' ? (
          <>
            <button type="button" className="btn-modern-secondary" onClick={reset}>
              Pick other files
            </button>
            <button type="submit" className="btn-modern-primary" disabled={!picking}>
              Bring in {picking} {picking === 1 ? 'activity' : 'activities'}
            </button>
          </>
        ) : step === 'done' ? (
          <>
            <button type="button" className="btn-modern-secondary" onClick={() => void undo()}>
              <Undo2 size={13} /> Take this import back
            </button>
            <button type="submit" className="btn-modern-primary">
              Done
            </button>
          </>
        ) : (
          <button type="button" className="btn-modern-secondary" onClick={close} disabled={step === 'saving'}>
            Cancel
          </button>
        )
      }
    >
      <div className="activity-import">
        {failure && (
          <p className="training-note training-note--problem" role="alert">
            {failure}
          </p>
        )}
        {step === 'pick' && (
          <>
            <div
              className="activity-import__drop"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void read([...e.dataTransfer.files]);
              }}
            >
              <FileUp size={22} aria-hidden="true" />
              <p>Drop files here, or</p>
              <button type="button" className="btn-modern-primary" onClick={() => input.current?.click()}>
                Choose files
              </button>
              <input ref={input} type="file" multiple accept=".gpx,.tcx,.fit,.gz,.zip" hidden onChange={(e) => void read([...(e.target.files ?? [])])} aria-label="Files to bring in" />
            </div>
            <ul className="activity-import__how">
              <li>
                <strong>Strava:</strong> Settings → My Account → Download or delete your account → Request your archive. The .zip it emails you comes in whole, with names, gear and routes.
              </li>
              <li>
                <strong>Garmin:</strong> your Garmin account’s Data Management → Export your data. The .zip comes in whole (its FIT files), or bring single activities in as FIT, TCX or GPX from Garmin Connect.
              </li>
              <li>
                <strong>XP:</strong> what you did in the {IMPORTED_XP_DAYS} days before you bring it in earns as if recorded; older history counts for your totals, records, fitness and the heatmap, not XP.
              </li>
            </ul>
          </>
        )}
        {(step === 'reading' || step === 'saving') && (
          <p className="activity-import__progress" role="status" aria-live="polite">
            {step === 'reading' ? 'Reading' : 'Bringing in'}: {progress}
          </p>
        )}
        {step === 'check' && (
          <>
            <p className="activity-import__summary">
              Found {plans.length} {plans.length === 1 ? 'activity' : 'activities'}: {counts.fresh} new{counts.same ? `, ${counts.same} you have already` : ''}
              {counts.other ? `, ${counts.other} of other kinds (pick a sport to bring one in)` : ''}.
            </p>
            {problems.length > 0 && (
              <details className="activity-import__problems">
                <summary>{problems.length} couldn’t be read</summary>
                <ul>
                  {problems.slice(0, 50).map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </details>
            )}
            <div className="activity-import__bulk">
              <button type="button" className="temple-btn temple-btn--outline temple-small-btn" onClick={() => setTicked(new Set(plans.filter((p) => p.status === 'new').map((p) => p.id)))}>
                Tick the new ones
              </button>
              <button type="button" className="temple-btn temple-btn--outline temple-small-btn" onClick={() => setTicked(new Set())}>
                Untick all
              </button>
            </div>
            <div className="temple-table-wrap activity-import__list">
              <table className="temple-table">
                <thead>
                  <tr>
                    <th scope="col">
                      <span className="sr-only">Bring in</span>
                    </th>
                    <th scope="col">When</th>
                    <th scope="col">What</th>
                    <th scope="col">As</th>
                    <th scope="col" data-numeric="">
                      Distance
                    </th>
                    <th scope="col" data-numeric="">
                      Time
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => {
                    const start = new Date(p.found.start);
                    const label = p.found.title || p.found.kind || p.found.file.split('/').pop();
                    return (
                      <tr key={p.id} data-status={p.status}>
                        <td>
                          <input
                            type="checkbox"
                            checked={ticked.has(p.id) && p.status !== 'same'}
                            disabled={p.status === 'same'}
                            onChange={() => setTicked((t) => (t.has(p.id) ? new Set([...t].filter((x) => x !== p.id)) : new Set([...t, p.id])))}
                            aria-label={`Bring in ${label}`}
                          />
                        </td>
                        <td>{start.toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                        <td>
                          <span className="activity-import__title">{label}</span>
                          {p.why && <span className="activity-import__why">{p.why}</span>}
                        </td>
                        <td>
                          <select className="crm-input crm-select" value={sports[p.id] ?? 'run'} disabled={p.status === 'same'} onChange={(e) => setSports((s) => ({ ...s, [p.id]: e.target.value as Sport }))} aria-label={`What ${label} was`}>
                            {SPORTS.map((s) => (
                              <option key={s} value={s}>
                                {SPORT_WORDS[s].name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td data-numeric="">{distanceWords(roughMetres(p.found), unit, 1)}</td>
                        <td data-numeric="">{durationWords(p.found.elapsedS)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {plans.length > SHOWN && <p className="activity-history__note">The newest {SHOWN} are shown; the ticks hold for all {plans.length}.</p>}
          </>
        )}
        {step === 'done' && done && (
          <p className="activity-import__done" role="status">
            <CheckCircle2 size={15} aria-hidden="true" /> Brought in {done.added} {done.added === 1 ? 'activity' : 'activities'}
            {done.gear.length ? `, and ${done.gear.length === 1 ? 'new gear' : 'gear'}: ${done.gear.join(', ')}` : ''}.{done.skipped ? ` ${done.skipped} had nothing LiferOS could work out and stayed out.` : ''} They’re in your log, totals, records and heatmap.
          </p>
        )}
      </div>
    </CrmDialog>
  );
};
