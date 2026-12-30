import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Check, Sparkles, X } from 'lucide-react';
import type { Application, CvChange, CvReview, JobCv } from '../../../types/crm';
import { checkCv, checkJobOf } from '../../../lib/jobs/cvCheck';
import { TAILOR_LEVELS, applyChanges, changePlace, placeholdersIn, readyToKeep } from '../../../lib/jobs/cvReview';
import { resumeText } from '../../../lib/jobs/resume';
import { newId } from '../../../lib/crm/store';
import { CrmDialog } from '../forms';
import { CvScore } from './CvCheckView';
import './cvReview.css';

/**
 * Going through the Career coach's changes to a CV one by one: where each is, what it says now and what it would
 * say (which the person can edit), why, and a question when a number only they know is missing. Kept changes
 * become a new CV (or, for better points, the CV itself when they choose), the original untouched; the CV check's
 * score now and with what's kept is shown as they go.
 */

const KIND_TITLE: Record<CvReview['kind'], string> = { tailor: 'Tailored for this job', points: 'Better points', translate: 'A translation' };

export interface ReviewSave {
  cv: JobCv;
  review: CvReview;
  /** The CV was changed itself, rather than saved as a new one. */
  replaced: boolean;
}

export const CvReviewDialog: React.FC<{
  open: boolean;
  review: CvReview | null;
  cv: JobCv | undefined;
  application?: Application;
  readOnly?: boolean;
  onOpenChange: (open: boolean) => void;
  /** Keeps the person's keeps, refusals and edits when they close it without saving. */
  onProgress: (review: CvReview) => void;
  onSave: (saved: ReviewSave) => void;
}> = ({ open, review, cv, application, readOnly, onOpenChange, onProgress, onSave }) => {
  const [changes, setChanges] = useState<CvChange[]>([]);
  const [name, setName] = useState('');
  const [replace, setReplace] = useState(false);
  useEffect(() => {
    if (!open || !review || !cv) return;
    setChanges(review.changes);
    setReplace(false);
    setName(review.kind === 'tailor' && application ? `${cv.name} for ${application.title}` : `${cv.name} (better points)`);
  }, [open, review, cv, application]);

  const job = useMemo(() => (application ? checkJobOf(application) : undefined), [application]);
  const before = useMemo(() => (cv ? checkCv({ text: cv.text, job }) : null), [cv, job]);
  const after = useMemo(() => (cv?.resume ? checkCv({ text: resumeText(applyChanges(cv.resume, changes)), job }) : null), [cv, changes, job]);
  if (!review || !cv?.resume || !before || !after) return null;
  const resume = cv.resume;

  const set = (id: string, patch: Partial<CvChange>) => setChanges((list) => list.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const kept = changes.filter((c) => c.status === 'kept').length;
  const open_ = changes.filter((c) => c.status === 'open');
  const level = TAILOR_LEVELS.find((l) => l.value === review.level);
  const consider = review.consider;
  const close = (o: boolean) => {
    if (!o && !readOnly) onProgress({ ...review, changes });
    onOpenChange(o);
  };
  const save = () => {
    const parts = applyChanges(resume, changes);
    const saved: JobCv = replace
      ? { ...cv, resume: parts, text: resumeText(parts), updatedAt: new Date().toISOString() }
      : {
          id: newId('cv'),
          name: name.trim() || cv.name,
          from: cv.id,
          ...(review.kind === 'tailor' && application ? { purpose: application.title } : cv.purpose ? { purpose: cv.purpose } : {}),
          resume: parts,
          text: resumeText(parts),
          ...(cv.design ? { design: cv.design } : {}),
          updatedAt: new Date().toISOString(),
        };
    onSave({ cv: saved, review: { ...review, changes, done: { cvId: saved.id, at: new Date().toISOString() } }, replaced: replace });
  };

  return (
    <CrmDialog
      open={open}
      onOpenChange={close}
      title={`${KIND_TITLE[review.kind]}: “${cv.name}”`}
      description={review.summary || undefined}
      width={900}
      readOnly={readOnly}
      footer={
        readOnly ? (
          <button type="button" className="btn-modern-secondary" onClick={() => close(false)}>
            Close
          </button>
        ) : (
          <>
            {review.kind === 'points' ? (
              <label className="job-toggle cv-review__replace">
                <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> Change “{cv.name}” itself
              </label>
            ) : null}
            {!replace && (
              <input className="crm-input cv-review__name" value={name} onChange={(e) => setName(e.target.value)} aria-label="Name of the new CV" placeholder="Name of the new CV" />
            )}
            <button type="button" className="btn-modern-secondary" onClick={() => close(false)}>
              Later
            </button>
            <button type="button" className="btn-modern-primary" onClick={save} disabled={kept === 0}>
              {replace ? `Change it (${kept})` : `Save as a new CV (${kept})`}
            </button>
          </>
        )
      }
    >
      <div className="cv-review" data-wide="">
        <div className="cv-review__top">
          <span className="cv-review__scores">
            CV check{application ? ' for this job' : ''}: <CvScore check={before} /> <ArrowRight size={13} aria-hidden="true" /> <CvScore check={after} label />
            <span className="job-note" style={{ margin: 0 }}>
              with the {kept} change{kept === 1 ? '' : 's'} kept
            </span>
          </span>
          {level && <span className="cv-review__level">{level.label}</span>}
        </div>
        <p className="job-note" style={{ margin: 0 }}>
          From the Career coach (AI). Each change only rewords, reorders or leaves out what your CV already says; check every line, edit it if you like, then keep it or refuse it. Nothing changes until you save, and “{cv.name}” stays as it is unless you choose otherwise.
        </p>
        {!readOnly && open_.length > 0 && (
          <span className="cv-review__all">
            <button type="button" className="btn-modern-ghost" onClick={() => setChanges((list) => list.map((c) => (c.status === 'open' && readyToKeep(c) ? { ...c, status: 'kept' } : c)))}>
              <Check size={13} /> Keep every one that’s ready
            </button>
            <button type="button" className="btn-modern-ghost" onClick={() => setChanges((list) => list.map((c) => (c.status === 'open' ? { ...c, status: 'refused' } : c)))}>
              <X size={13} /> Refuse the rest
            </button>
          </span>
        )}

        <ol className="cv-changes">
          {changes.map((c) => {
            const waiting = placeholdersIn(c.after);
            const editable = c.field === 'label' || c.field === 'summary' || c.field === 'entry-summary' || c.field === 'point';
            return (
              <li key={c.id} className="cv-change" data-status={c.status}>
                <div className="cv-change__head">
                  <span className="cv-change__place">{changePlace(resume, c)}</span>
                  {!readOnly && (
                    <span className="cv-change__choice">
                      <button type="button" className="cv-change__btn" aria-pressed={c.status === 'kept'} disabled={!readyToKeep(c)} title={readyToKeep(c) ? 'Keep it' : 'Fill in what’s in [brackets] first'} onClick={() => set(c.id, { status: c.status === 'kept' ? 'open' : 'kept' })}>
                        <Check size={12} /> Keep
                      </button>
                      <button type="button" className="cv-change__btn" data-refuse="" aria-pressed={c.status === 'refused'} onClick={() => set(c.id, { status: c.status === 'refused' ? 'open' : 'refused' })}>
                        <X size={12} /> Refuse
                      </button>
                    </span>
                  )}
                </div>
                {c.field === 'drop-point' ? (
                  <p className="cv-change__before" data-dropped="">
                    Leave out: “{c.before}”
                  </p>
                ) : c.field === 'move-point' ? (
                  <p className="cv-change__before">
                    Move up to point {(c.to ?? 0) + 1}: “{c.before}”
                  </p>
                ) : (
                  <>
                    {c.before ? <p className="cv-change__before">{c.before}</p> : <p className="cv-change__before cv-change__before--none">Nothing there yet</p>}
                    {editable ? (
                      <textarea
                        className="crm-input crm-textarea cv-change__after"
                        rows={c.field === 'summary' || c.field === 'entry-summary' ? 3 : 2}
                        value={c.after ?? ''}
                        disabled={readOnly}
                        aria-label={`${changePlace(resume, c)}: what it would say`}
                        onChange={(e) => set(c.id, { after: e.target.value, ...(c.status === 'kept' && placeholdersIn(e.target.value).length ? { status: 'open' as const } : {}) })}
                      />
                    ) : (
                      <p className="cv-change__after-text">{c.after}</p>
                    )}
                  </>
                )}
                {c.needs && waiting.length > 0 && (
                  <p className="cv-change__needs">
                    <Sparkles size={12} aria-hidden="true" /> {c.needs} Fill in {waiting.join(', ')} with the real number, or refuse it.
                  </p>
                )}
                {c.why && <p className="cv-change__why">{c.why}</p>}
              </li>
            );
          })}
        </ol>
        {changes.length === 0 && <p className="job-note">No changes to the CV itself; see what to think about below.</p>}

        {consider && Object.values(consider).some((l) => l.length) && (
          <section className="cv-consider" aria-label="Things to consider">
            <h3 className="job-detail__h">Things to consider</h3>
            {(
              [
                ['forLetter', 'For your cover letter'],
                ['toCheck', 'Check these lines'],
                ['skillsToBuild', 'Skills worth building'],
                ['heldBack', 'Held back: your CV doesn’t show these'],
              ] as const
            ).map(([key, label]) =>
              consider[key].length ? (
                <div key={key} className="cv-consider__group">
                  <h4 className="cv-check__group-h">{label}</h4>
                  <ul>
                    {consider[key].map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                </div>
              ) : null,
            )}
          </section>
        )}
      </div>
    </CrmDialog>
  );
};
