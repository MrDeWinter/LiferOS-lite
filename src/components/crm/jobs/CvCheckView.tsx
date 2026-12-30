import React from 'react';
import { AlertTriangle, CheckCircle2, Info, MinusCircle, Plus, XCircle } from 'lucide-react';
import { CV_PARTS, LEVEL_LABEL, READY_FROM, WORK_UNDER, type CvCheck, type CvCheckItem, type CvCheckLevel } from '../../../lib/jobs/cvCheck';
import { CrmDialog } from '../forms';
import './cvCheck.css';

/**
 * The CV check drawn: the score out of 100, its four parts, what to fix first,
 * and every check with its reason. Shared by the Profile (a CV on its own), an
 * application (the CV against that job) and Discover.
 */

const SUMMARY: Record<CvCheckLevel, string> = {
  ready: 'Programs and people should read this CV well.',
  close: 'A few fixes would make it ready.',
  work: 'Fix the points below before you send it.',
};

const meterLevel = (level: CvCheckLevel) => (level === 'ready' ? 'high' : level === 'close' ? 'mid' : 'low');
const points = (n: number) => (n >= 9.95 ? Math.round(n).toString() : n.toFixed(1).replace(/\.0$/, ''));

/** The score as a short bar and a number, like the job match beside it. */
export const CvScore: React.FC<{ check: CvCheck; label?: boolean }> = ({ check, label }) => (
  <span className="crm-match cv-score" data-level={meterLevel(check.level)} title={`CV check: ${check.score} of 100, ${LEVEL_LABEL[check.level].toLowerCase()}`}>
    <span className="crm-match__bar" aria-hidden="true">
      <i style={{ width: `${Math.max(4, Math.min(100, check.score))}%` }} />
    </span>
    <span className="crm-cell__number">{check.score}</span>
    {label && <span className="cv-score__label">{LEVEL_LABEL[check.level]}</span>}
  </span>
);

function StateIcon({ item }: { item: CvCheckItem }) {
  if (item.weight === 0) return <Info size={14} className="cv-check__icon" data-state="info" aria-label="To know" />;
  if (item.value === null) return <MinusCircle size={14} className="cv-check__icon" data-state="skipped" aria-label="Not checked" />;
  if (item.value >= 0.85) return <CheckCircle2 size={14} className="cv-check__icon" data-state="good" aria-label="Good" />;
  if (item.value >= 0.4) return <AlertTriangle size={14} className="cv-check__icon" data-state="warn" aria-label="Could be better" />;
  return <XCircle size={14} className="cv-check__icon" data-state="bad" aria-label="Needs fixing" />;
}

interface ReportProps {
  check: CvCheck;
  /** Adds a skill the job asks for to the profile (only offered when the person can edit). */
  onAddSkill?: (name: string) => void;
  /** Skills already on the profile, in lower case (not offered again). */
  haveSkills?: Set<string>;
}

export const CvCheckReport: React.FC<ReportProps> = ({ check, onAddSkill, haveSkills }) => {
  const byPart = CV_PARTS.map((p) => ({ ...p, part: check.parts.find((x) => x.id === p.id)!, items: check.checks.filter((c) => c.part === p.id) })).filter((p) => p.items.length);
  return (
    <div className="cv-check" data-wide="">
      <header className="cv-check__head">
        <div className="cv-check__score" data-level={check.level}>
          <strong>{check.score}</strong>
          <span>of 100</span>
        </div>
        <div className="cv-check__head-text">
          <p className="job-coach__verdict">{LEVEL_LABEL[check.level]}</p>
          <p className="job-coach__summary">
            {check.readable ? SUMMARY[check.level] : 'There’s no text to check yet.'} {check.forJob ? 'Checked against this job.' : 'Checked on its own; on an application it’s also checked against that job.'}
          </p>
        </div>
      </header>

      {check.readable && (
        <ul className="cv-check__parts" aria-label="The four parts of the score">
          {CV_PARTS.map((p) => {
            const part = check.parts.find((x) => x.id === p.id)!;
            return (
              <li key={p.id} data-checked={part.checked || undefined}>
                <span className="cv-check__part-name" title={p.hint}>
                  {p.label}
                </span>
                {part.checked ? (
                  <>
                    <span className="cv-check__bar" aria-hidden="true">
                      <i style={{ width: `${part.weight ? (part.earned / part.weight) * 100 : 0}%` }} />
                    </span>
                    <span className="cv-check__part-points">
                      {points(part.earned)} of {points(part.weight)}
                    </span>
                  </>
                ) : (
                  <span className="cv-check__part-points cv-check__part-points--off">{p.id === 'job' ? 'Only against a job' : 'Not checked'}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {check.toFix.length > 0 && (
        <section aria-label="Fix these first">
          <h3 className="job-detail__h">Fix these first</h3>
          <ol className="cv-check__fixes">
            {check.toFix.slice(0, 3).map((c) => (
              <li key={c.id}>
                <span className="cv-check__fix-text">
                  <strong>{c.title}</strong>
                  <span>{c.fix}</span>
                </span>
                <span className="cv-check__worth" title="How many points it could add">
                  up to +{points(c.worth)}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}

      <section aria-label="Every check">
        <h3 className="job-detail__h">Every check</h3>
        {byPart.map((p) => (
          <div key={p.id} className="cv-check__group">
            <h4 className="cv-check__group-h">{p.label}</h4>
            <ul className="cv-check__list">
              {p.items.map((c) => (
                <li key={c.id} className="cv-check__item" data-skipped={c.value === null && c.weight > 0 ? '' : undefined}>
                  <StateIcon item={c} />
                  <div className="cv-check__item-text">
                    <strong>{c.title}</strong>
                    <span className="cv-check__reason">{c.reason}</span>
                    {c.fix && c.value !== null && c.value < 0.85 && <span className="cv-check__fix">{c.fix}</span>}
                    {c.weight === 0 && c.fix && <span className="cv-check__fix">{c.fix}</span>}
                    {c.skills?.length ? (
                      <span className="cv-check__chips">
                        {c.skills.map((s) =>
                          onAddSkill && !haveSkills?.has(s.toLowerCase()) ? (
                            <button key={s} type="button" className="job-chip job-chip--small" onClick={() => onAddSkill(s)} title="You have it? Add it to your skills (it doesn’t change your CV)">
                              <Plus size={11} aria-hidden="true" /> {s}
                            </button>
                          ) : (
                            <span key={s} className="crm-tag crm-tag--more">
                              {s}
                            </span>
                          ),
                        )}
                      </span>
                    ) : c.id === 'job-words' && c.examples?.length ? (
                      <span className="cv-check__chips">
                        {c.examples.map((w) => (
                          <span key={w} className="crm-tag crm-tag--more">
                            {w}
                          </span>
                        ))}
                      </span>
                    ) : c.examples?.length ? (
                      <ul className="cv-check__quotes">
                        {c.examples.map((q) => (
                          <li key={q}>“{q}”</li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                  {c.worth >= 0.5 && <span className="cv-check__worth">+{points(c.worth)}</span>}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      <p className="job-note" style={{ margin: 0 }}>
        Rules only, no AI: nothing leaves this device for it. The parts weigh {CV_PARTS.map((p) => `${p.label.toLowerCase()} ${p.weight}`).join(', ')}; a check that can’t be done is left out and the others share the 100, so what LiferOS can’t see never counts against you. {READY_FROM} and up is ready; under {WORK_UNDER} needs work.
        {check.readable && !check.english ? ' Some checks read English only and were left out for this CV.' : ''}
      </p>
    </div>
  );
};

export const CvCheckDialog: React.FC<{ open: boolean; onOpenChange: (open: boolean) => void; title: string; check: CvCheck | null } & Omit<ReportProps, 'check'>> = ({ open, onOpenChange, title, check, ...rest }) => (
  <CrmDialog
    open={open}
    onOpenChange={onOpenChange}
    title={title}
    width={720}
    footer={
      <button type="button" className="btn-modern-primary" onClick={() => onOpenChange(false)}>
        Done
      </button>
    }
  >
    {check && <CvCheckReport check={check} {...rest} />}
  </CrmDialog>
);
