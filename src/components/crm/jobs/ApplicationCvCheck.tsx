import React, { useMemo, useState } from 'react';
import { FileCheck2, FileText, Mail, Palette, Sparkles } from 'lucide-react';
import type { Application, CvDesign, CvLetter, CvReview, JobCv } from '../../../types/crm';
import { updateJobSearch, updateRecord } from '../../../lib/crm/store';
import { formatRelative } from '../../../lib/crm/format';
import { confirmAction } from '../../../lib/confirm';
import { activeRegion } from '../../../lib/region';
import { usePeople } from '../../../lib/people';
import { checkCv, checkJobOf } from '../../../lib/jobs/cvCheck';
import { coachSettingsOf } from '../../../lib/jobs/careerCoach';
import { dropReview, jobProfileOf, jobSearchOf, saveCvOnProfile, saveReview } from '../../../lib/jobs/jobSearch';
import { TAILOR_LEVELS } from '../../../lib/jobs/cvReview';
import { CvReviewDialog } from './CvReviewDialog';
import { Loader2 } from 'lucide-react';
import { cvForApplication, sentCopy } from '../../../lib/jobs/sent';
import { cvHtml, designOf, letterClosing, letterGreeting, letterHtml } from '../../../lib/jobs/cvDesign';
import { cvDocx, downloadPdf, downloadText, letterDocx } from '../../../lib/jobs/cvFiles';
import { downloadBlob } from '../../../lib/csv';
import { languageOf } from '../../../lib/jobs/resume';
import { recordTitle } from '../../../lib/crm/schema';
import { useCrm } from '../CrmContext';
import { CvCheckReport, CvScore } from './CvCheckView';
import { CvDesigner, LetterDialog, lettersResume } from './CvDocuments';
import './jobs.css';
import './cvDocuments.css';

/**
 * An application's CV & letter: the CV for this job (designed and downloaded), its cover letter in the same
 * look, a copy of exactly what was sent (kept when it's marked Applied), and the CV check against this job,
 * by rules only.
 */

/** A letter's first two paragraphs, with "…" only when there's more. */
function letterStart(body: string): string {
  const all = body.trim();
  const start = all.split(/\n{2,}/).slice(0, 2).join('\n\n').slice(0, 400);
  return start.length < all.length ? `${start.trimEnd()}…` : start;
}

/** The CV the tab starts on: the one chosen for this job, else the coach's pick, else the one that reads best for it. */
export function startingCv(application: Application, cvs: JobCv[]): JobCv | undefined {
  return cvForApplication(application, cvs);
}

export const ApplicationCvCheck: React.FC<{ application: Application; onOpenCoach: () => void }> = ({ application, onOpenCoach }) => {
  const { personId, people, space, canEdit, navigate, ctx } = useCrm();
  const me = usePeople().me;
  const profile = jobProfileOf(space);
  const settings = coachSettingsOf(space);
  const job = useMemo(() => checkJobOf(application), [application]);
  const checks = useMemo(() => new Map(profile.cvs.map((cv) => [cv.id, checkCv({ text: cv.text, file: cv.file, job })])), [profile.cvs, job]);
  const scores = useMemo(() => new Map([...checks].map(([id, c]) => [id, c.score])), [checks]);
  const [designing, setDesigning] = useState(false);
  const [writing, setWriting] = useState<CvLetter | null>(null);
  const [busy, setBusy] = useState(false);
  const [reviewing, setReviewing] = useState<CvReview | null>(null);
  const reviews = (jobSearchOf(space).cvReviews ?? []).filter((r) => r.kind === 'tailor' && r.applicationId === application.id);
  const tailoring = (application.coach ?? []).some((r) => r.kind === 'tailor-cv' && r.status === 'sent');
  const cv = startingCv(application, profile.cvs);
  const check = cv ? checks.get(cv.id) : undefined;
  const have = new Set(profile.skills.map((s) => s.toLowerCase()));
  const coachReady = settings.enabled && Boolean(settings.companyId && settings.agentId);
  const patch = (p: Partial<Application>) => updateRecord(personId, application.id, p as Partial<Application>, people);
  const company = application.organizationId ? ctx.lookup.get(application.organizationId) : undefined;
  const companyName = company ? recordTitle(company) : application.companyName;

  if (!cv || !check) {
    return (
      <div className="job-coach">
        <div className="job-hint">
          <FileText size={15} aria-hidden="true" />
          <span>
            <strong>Add a CV to see how it reads for this job.</strong> The CV check scores it out of 100 by rules only: whether programs can read it, the skills and words this job asks for, results, and length.
          </span>
          <button type="button" className="btn-modern-secondary" onClick={() => navigate({ page: 'cvs' })}>
            Add a CV
          </button>
        </div>
      </div>
    );
  }

  const saveDesign = (design: CvDesign) => {
    const latest = jobProfileOf(space);
    updateJobSearch(personId, space.id, { jobProfile: { ...latest, cvs: latest.cvs.map((c) => (c.id === cv.id ? { ...c, design } : c)) } });
  };
  const newLetter = (): CvLetter => {
    const lang = languageOf(lettersResume(cv, me.name));
    return {
      kind: 'cover',
      to: [companyName].filter(Boolean).join('\n') || undefined,
      subject: application.title,
      greeting: letterGreeting(lang),
      body: '',
      closing: letterClosing(lang),
      updatedAt: new Date().toISOString(),
    };
  };
  const sent = application.sent;
  const download = async (what: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await what();
    } finally {
      setBusy(false);
    }
  };
  const sentDesign = designOf(sent?.cv?.design, activeRegion().country);
  const sentResume = sent?.cv ? (sent.cv.resume ?? lettersResume({ id: sent.cv.id, name: sent.cv.name, text: sent.cv.text, updatedAt: sent.at }, me.name)) : undefined;

  return (
    <div className="job-coach">
      <section className="job-docs" aria-label="Your CV for this job">
        <h3 className="job-detail__h">
          <FileCheck2 size={14} aria-hidden="true" /> Your CV for this job
        </h3>
        <div className="job-docs__row">
          {profile.cvs.length > 1 ? (
            <label className="cv-check-pick">
              CV to send
              <span className="crm-control crm-control--select">
                <select value={cv.id} onChange={(e) => canEdit && patch({ cvId: e.target.value })} disabled={!canEdit} aria-label="CV to send">
                  {profile.cvs.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({scores.get(c.id)} of 100)
                    </option>
                  ))}
                </select>
              </span>
            </label>
          ) : (
            <span>“{cv.name}”</span>
          )}
          <CvScore check={check} label />
        </div>
        {application.cvToSend?.cvId === cv.id && !application.cvId && <p className="job-note" style={{ margin: 0 }}>The Career coach picked this one for this job.</p>}
        <div className="job-docs__row">
          {cv.resume ? (
            <button type="button" className="btn-modern-secondary" onClick={() => setDesigning(true)}>
              <Palette size={13} /> Design and download
            </button>
          ) : (
            <>
              <button type="button" className="btn-modern-secondary" onClick={() => downloadText(cv.text, cv.name)}>
                <FileText size={13} /> Download as text
              </button>
              <span className="job-note" style={{ margin: 0 }}>
                To make it a designed PDF or Word file, split it into parts under{' '}
                <button type="button" className="job-link" onClick={() => navigate({ page: 'cvs' })}>
                  CVs &amp; letters
                </button>
                .
              </span>
            </>
          )}
        </div>
      </section>

      {(reviews.length > 0 || tailoring) && (
        <section className="job-docs" aria-label="Tailored for this job">
          <h3 className="job-detail__h">
            <Sparkles size={14} aria-hidden="true" /> Tailored for this job
          </h3>
          {tailoring && (
            <p className="job-review-line">
              <Loader2 size={13} className="job-spin" aria-hidden="true" /> The Career coach is tailoring your CV for this job. Its changes show up here, to keep or refuse one by one.
            </p>
          )}
          {[...reviews].reverse().map((r) => {
            const base = profile.cvs.find((c) => c.id === r.cvId);
            const made = r.done ? profile.cvs.find((c) => c.id === r.done!.cvId) : undefined;
            const level = TAILOR_LEVELS.find((l) => l.value === r.level)?.label;
            return (
              <div key={r.id} className="job-review-line">
                {r.done ? (
                  <span>
                    Saved {formatRelative(r.done.at)} as “{made?.name ?? 'a CV since deleted'}”{made && application.cvId === made.id ? ', the CV for this job' : ''}.
                  </span>
                ) : (
                  <>
                    <span>
                      {r.changes.length} change{r.changes.length === 1 ? '' : 's'} to “{base?.name ?? 'a CV since deleted'}”{level ? ` (${level.toLowerCase()})` : ''}, suggested {formatRelative(r.at)}.
                    </span>
                    {base?.resume && (
                      <button type="button" className="btn-modern-secondary" onClick={() => setReviewing(r)}>
                        {canEdit ? 'Check them' : 'See them'}
                      </button>
                    )}
                    {canEdit && (
                      <button type="button" className="btn-modern-ghost" onClick={() => dropReview(personId, space.id, r.id)}>
                        Not now
                      </button>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </section>
      )}

      <section className="job-docs" aria-label="Cover letter">
        <h3 className="job-detail__h">
          <Mail size={14} aria-hidden="true" /> Cover letter
        </h3>
        {application.coverLetter ? (
          <>
            <p className="job-docs__quote">{letterStart(application.coverLetter.body)}</p>
            <div className="job-docs__row">
              <button type="button" className="btn-modern-secondary" onClick={() => setWriting(application.coverLetter!)}>
                {canEdit ? 'Edit and download' : 'Read and download'}
              </button>
              <span className="job-note" style={{ margin: 0 }}>
                Changed {formatRelative(application.coverLetter.updatedAt)}, in the look of “{cv.name}”.
              </span>
              {canEdit && (
                <button
                  type="button"
                  className="btn-modern-ghost"
                  onClick={async () => {
                    if (await confirmAction({ title: 'Remove this cover letter?', description: 'Only the letter on this application. Notes the Career coach wrote stay.', confirmLabel: 'Remove letter' })) patch({ coverLetter: undefined });
                  }}
                >
                  Remove
                </button>
              )}
            </div>
          </>
        ) : (
          <div className="job-docs__row">
            {canEdit && (
              <button type="button" className="btn-modern-secondary" onClick={() => setWriting(newLetter())}>
                Write a cover letter
              </button>
            )}
            <span className="job-note" style={{ margin: 0 }}>
              {coachReady ? 'Or ask the Career coach to write one from your CV: it becomes this letter.' : 'In the same look as your CV.'}
            </span>
            {coachReady && (
              <button type="button" className="btn-modern-ghost" onClick={onOpenCoach}>
                <Sparkles size={13} /> Ask the Career coach
              </button>
            )}
          </div>
        )}
      </section>

      <section className="job-docs" aria-label="What you sent">
        <h3 className="job-detail__h">What you sent</h3>
        {sent ? (
          <>
            <p className="job-note" style={{ margin: 0 }}>
              Kept {formatRelative(sent.at)}
              {sent.how === 'applied' ? ', when you marked it Applied' : ''}: {sent.cv ? `your CV “${sent.cv.name}”` : 'no CV'}
              {sent.letter ? ' and the cover letter' : ''}, as they were then. Changing them since doesn’t change this.
            </p>
            <div className="job-docs__row">
              {sent.cv && sentResume && (
                <>
                  <span>The CV:</span>
                  {sent.cv.resume ? (
                    <>
                      <button type="button" className="btn-modern-secondary" disabled={busy} onClick={() => download(() => downloadPdf(cvHtml(sentResume, sentDesign, { photo: me.picture, title: sent.cv!.name }), `${sent.cv!.name} (as sent)`, sentDesign.paper ?? 'a4'))}>
                        PDF
                      </button>
                      <button type="button" className="btn-modern-secondary" disabled={busy} onClick={() => download(async () => downloadBlob(await cvDocx(sentResume, sentDesign), `${sent.cv!.name} (as sent).docx`))}>
                        Word
                      </button>
                    </>
                  ) : null}
                  <button type="button" className="btn-modern-ghost" disabled={busy} onClick={() => downloadText(sent.cv!.text, `${sent.cv!.name} (as sent)`)}>
                    Text
                  </button>
                </>
              )}
              {sent.letter && sentResume && (
                <>
                  <span>The letter:</span>
                  <button type="button" className="btn-modern-secondary" disabled={busy} onClick={() => download(() => downloadPdf(letterHtml(sent.letter!, sentResume, sentDesign, { photo: me.picture }), 'Cover letter (as sent)', sentDesign.paper ?? 'a4'))}>
                    PDF
                  </button>
                  <button type="button" className="btn-modern-secondary" disabled={busy} onClick={() => download(async () => downloadBlob(await letterDocx(sent.letter!, sentResume, sentDesign), 'Cover letter (as sent).docx'))}>
                    Word
                  </button>
                </>
              )}
            </div>
            {canEdit && (
              <button type="button" className="btn-modern-ghost" style={{ alignSelf: 'flex-start' }} onClick={() => patch({ sent: sentCopy(application, profile, 'by-hand') })}>
                Keep what’s here now instead
              </button>
            )}
          </>
        ) : (
          <div className="job-docs__row">
            <span className="job-note" style={{ margin: 0 }}>When you mark it Applied, LiferOS keeps a copy of the CV and cover letter it went with, so you can see later exactly what they have.</span>
            {canEdit && (
              <button type="button" className="btn-modern-ghost" onClick={() => patch({ sent: sentCopy(application, profile, 'by-hand') })}>
                Keep a copy now
              </button>
            )}
          </div>
        )}
      </section>

      <section aria-label="CV check">
        <h3 className="job-detail__h">The CV check, against this job</h3>
        <CvCheckReport check={check} haveSkills={have} onAddSkill={canEdit ? (name) => updateJobSearch(personId, space.id, { jobProfile: { ...profile, skills: [...profile.skills, name] } }) : undefined} />
      </section>

      {check.toFix.length > 0 && (
        <div className="job-hint">
          <Sparkles size={15} aria-hidden="true" />
          <span>
            <strong>Fix it yourself, or ask the Career coach.</strong> Its Tailor my CV starts from what this check found and never adds anything that isn’t true.
          </span>
          <button type="button" className="btn-modern-secondary" onClick={coachReady ? onOpenCoach : () => navigate({ page: 'coach' })}>
            {coachReady ? 'Open the Career coach' : 'Set up the Career coach'}
          </button>
        </div>
      )}

      <CvDesigner open={designing} cv={cv} readOnly={!canEdit} onOpenChange={setDesigning} onSave={saveDesign} />
      <CvReviewDialog
        open={reviewing !== null}
        review={reviewing}
        cv={reviewing ? profile.cvs.find((c) => c.id === reviewing.cvId) : undefined}
        application={application}
        readOnly={!canEdit}
        onOpenChange={(o) => !o && setReviewing(null)}
        onProgress={(r) => saveReview(personId, space.id, r)}
        onSave={async ({ cv: made, review, replaced }) => {
          const saved = await saveCvOnProfile(personId, space.id, made);
          saveReview(personId, space.id, review);
          // The tailored CV is the one this job gets.
          if (!replaced) patch({ cvId: saved.id });
          setReviewing(null);
        }}
      />
      <LetterDialog
        open={writing !== null}
        letter={writing}
        cv={cv}
        title={`Cover letter: ${application.title}`}
        readOnly={!canEdit}
        onOpenChange={(o) => !o && setWriting(null)}
        onSave={(letter) => {
          patch({ coverLetter: letter });
          setWriting(null);
        }}
      />
    </div>
  );
};
