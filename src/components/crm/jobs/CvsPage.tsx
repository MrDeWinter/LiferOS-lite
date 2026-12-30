import React, { useCallback, useMemo, useRef, useState } from 'react';
import { FileText, Loader2, Mail, MoreHorizontal, Palette, Pencil, Plus, Scissors, Sparkles, Trash2, Upload, Copy, Linkedin, FileJson } from 'lucide-react';
import type { CvDesign, CvFileFacts, CvReview, JobCv, JobProfile, ProfileLetter } from '../../../types/crm';
import { recordsInSpace, updateJobSearch, newId, nowIso, useCrmState } from '../../../lib/crm/store';
import { formatRelative } from '../../../lib/crm/format';
import { confirmAction } from '../../../lib/confirm';
import { cvWithSkills, dropReview, jobProfileOf, jobSearchOf, recordProfileCoachRequest, saveCvOnProfile, saveReview } from '../../../lib/jobs/jobSearch';
import { buildCvPayload, buildSearchPayload, coachSettingsOf, sendCoachRequest } from '../../../lib/jobs/careerCoach';
import { cleanResume, emptyResume, languageOf, mainCvOf, resumeText, toJsonResume, withMain, withTextFromParts } from '../../../lib/jobs/resume';
import { splitCv } from '../../../lib/jobs/cvSplit';
import { CV_LANGUAGES } from '../../../lib/jobs/cvSections';
import { letterClosing, resignationStart } from '../../../lib/jobs/cvDesign';
import { readCvImport } from '../../../lib/jobs/cvImport';
import { checkCv } from '../../../lib/jobs/cvCheck';
import { downloadBlob } from '../../../lib/csv';
import { usePeople } from '../../../lib/people';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../../ui/dropdown-menu';
import { CrmDialog, DialogButtons, FormField, TextArea, TextInput } from '../forms';
import { CVS_ICON } from '../icons';
import { useCrm } from '../CrmContext';
import { CvCheckDialog, CvScore } from './CvCheckView';
import { CvEditor } from './CvEditor';
import { CvDesigner, LetterDialog, lettersResume } from './CvDocuments';
import { CvReviewDialog } from './CvReviewDialog';
import './jobs.css';
import './cvDocuments.css';
import './cvReview.css';
import './cvsPage.css';

/**
 * CVs & letters: everything about the person's CVs in one place. Each CV is a card with its CV check, what it's
 * for and which jobs it goes to, and its main actions in plain view (edit, design and download, split into parts,
 * a new variant), the rest in its menu (main CV, JSON Resume, the Career coach's better points and translation,
 * delete). Below them, the letters: each application's cover letter and the resignation letters. Adding a CV
 * starts here too: a file, LinkedIn's own data download, a JSON Resume, pasted text, or part by part.
 */

const withSkills = (cv: JobCv) => cvWithSkills(cv);

export const CvsPage: React.FC = () => {
  const { personId, space, canEdit, navigate } = useCrm();
  const crm = useCrmState();
  const profile = jobProfileOf(space);
  const [cvDialog, setCvDialog] = useState<{ cv: JobCv | null } | null>(null);
  const [checking, setChecking] = useState<JobCv | null>(null);
  /** A CV in parts being checked or changed: after splitting, importing, making a variant, or to edit. */
  const [editing, setEditing] = useState<{ cv: JobCv; notice?: string; clearsSplit?: boolean; askCoach?: boolean; reviewId?: string } | null>(null);
  /** Asking the Career coach for better points, a translation, or a resignation letter. */
  const [asking, setAsking] = useState<{ kind: 'improve-points' | 'translate-cv' | 'resignation-letter'; cv?: JobCv } | null>(null);
  const [askLanguage, setAskLanguage] = useState('en');
  const [askNote, setAskNote] = useState('');
  const [askError, setAskError] = useState<string | null>(null);
  const [askSending, setAskSending] = useState(false);
  const [reviewing, setReviewing] = useState<CvReview | null>(null);
  const [cvError, setCvError] = useState<string | null>(null);
  const [designing, setDesigning] = useState<JobCv | null>(null);
  const [letter, setLetter] = useState<ProfileLetter | null>(null);
  const me = usePeople().me;
  const letters = profile.letters ?? [];
  const saveDesign = (id: string, design: CvDesign) => {
    const latest = jobProfileOf(space);
    updateJobSearch(personId, space.id, { jobProfile: { ...latest, cvs: latest.cvs.map((c) => (c.id === id ? { ...c, design } : c)) } });
  };
  const saveLetter = (l: ProfileLetter) => {
    const latest = jobProfileOf(space);
    const list = latest.letters ?? [];
    updateJobSearch(personId, space.id, { jobProfile: { ...latest, letters: list.some((x) => x.id === l.id) ? list.map((x) => (x.id === l.id ? l : x)) : [...list, l] } });
  };
  /** A resignation letter to start from: to the employer of the job they have now (on the main CV), in its language. */
  const newResignation = (): ProfileLetter => {
    const cv = mainCvOf(profile.cvs);
    const resume = lettersResume(cv, me.name);
    const lang = languageOf(resume);
    const now = resume.work.find((w) => w.startDate && !w.endDate) ?? resume.work[0];
    return {
      id: newId('letter'),
      name: now?.name ? `Resignation letter to ${now.name}` : 'Resignation letter',
      kind: 'resignation',
      cvId: cv?.id,
      to: now?.name || undefined,
      subject: lang === 'sv' ? 'Uppsägning' : 'Resignation',
      greeting: lang === 'sv' ? 'Hej [namn],' : 'Dear [name],',
      body: resignationStart(lang, now?.position, now?.name),
      closing: letterClosing(lang),
      updatedAt: nowIso(),
    };
  };
  const search = jobSearchOf(space);
  const settings = coachSettingsOf(space);
  const coachReady = canEdit && settings.enabled && Boolean(settings.companyId && settings.agentId);
  const mainCv = mainCvOf(profile.cvs);
  const cvNames = Object.fromEntries(profile.cvs.map((c) => [c.id, c.name]));

  /** Saves a CV on the profile: its text from its parts, its skills found, added or put in its place. */
  const saveCv = async (raw: JobCv, clearsSplit?: boolean) => {
    const cv = await withSkills(withTextFromParts(raw));
    const latest = jobProfileOf(space);
    const exists = latest.cvs.some((c) => c.id === cv.id);
    updateJobSearch(personId, space.id, {
      jobProfile: { ...latest, cvs: exists ? latest.cvs.map((c) => (c.id === cv.id ? cv : c)) : [...latest.cvs, cv] },
      ...(clearsSplit ? { jobSearch: { ...jobSearchOf(space), cvSplit: undefined } } : {}),
    });
  };
  const openCv = (cv: JobCv) => (cv.resume ? setEditing({ cv }) : setCvDialog({ cv }));
  const splitByRules = (cv: JobCv) => {
    const { resume, unplaced } = splitCv(cv.text);
    const left = unplaced ? ` ${unplaced} line${unplaced === 1 ? '' : 's'} it couldn’t place ${unplaced === 1 ? 'is' : 'are'} under “Not placed” at the end: move ${unplaced === 1 ? 'it' : 'them'} where ${unplaced === 1 ? 'it belongs' : 'they belong'}, or delete ${unplaced === 1 ? 'it' : 'them'}.` : '';
    setEditing({ cv: { ...cv, resume }, notice: `${RULES_NOTICE}${left}`, askCoach: true });
  };
  const makeVariant = (cv: JobCv) => {
    const copy: JobCv = {
      ...cv,
      id: newId('cv'),
      name: `${cv.name} (variant)`,
      purpose: undefined,
      main: undefined,
      file: undefined,
      from: cv.id,
      resume: cv.resume ? cleanResume(JSON.parse(JSON.stringify(cv.resume))) : undefined,
      updatedAt: nowIso(),
    };
    if (copy.resume) setEditing({ cv: copy, notice: `A copy of “${cv.name}” to change for one kind of job. Say what it’s for; the original stays as it is.` });
    else setCvDialog({ cv: copy });
  };
  const downloadJsonResume = (cv: JobCv) => {
    if (!cv.resume) return;
    downloadBlob(new Blob([JSON.stringify(toJsonResume(cv.resume), null, 2)], { type: 'application/json' }), `${cv.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'CV'}.json`);
  };
  const pendingFor = (kind: string, cvId?: string) => (search.coachRequests ?? []).some((r) => r.kind === kind && r.status === 'sent' && (!cvId || r.cvId === cvId));
  const openReviews = (cvId: string) => (search.cvReviews ?? []).filter((r) => r.cvId === cvId && !r.done && (r.kind === 'points' || r.kind === 'translate'));
  const openTranslation = (r: CvReview, base: JobCv) => {
    if (!r.resume) return;
    const label = CV_LANGUAGES.find((l) => l.value === r.language)?.label ?? r.language ?? '';
    setEditing({
      cv: { id: newId('cv'), name: `${base.name} (${label})`, from: base.id, ...(base.purpose ? { purpose: base.purpose } : {}), ...(base.design ? { design: base.design } : {}), resume: r.resume, text: resumeText(r.resume), updatedAt: nowIso() },
      notice: `The Career coach (AI) translated “${base.name}” into ${label}. Check each part before you save: it’s kept as a new CV, and “${base.name}” stays as it is.`,
      reviewId: r.id,
    });
  };
  const askCoach = async () => {
    if (!asking || !settings.companyId || !settings.agentId) return;
    setAskSending(true);
    setAskError(null);
    try {
      const cv = asking.cv;
      const now = cv?.resume?.work.find((w) => w.startDate && !w.endDate) ?? cv?.resume?.work[0];
      const payload = buildSearchPayload(asking.kind, profile, cv ? [cv] : [], askNote, {
        ...(asking.kind === 'translate-cv' ? { language: askLanguage } : {}),
        ...(asking.kind === 'resignation-letter' && now ? { leaving: { position: now.position || undefined, employer: now.name || undefined } } : {}),
      });
      const task = await sendCoachRequest(settings.companyId, settings.agentId, payload);
      recordProfileCoachRequest(personId, space, { id: newId('coach'), kind: asking.kind, issueId: task.issueId, identifier: task.identifier, status: 'sent', sentAt: nowIso(), ...(cv ? { cvId: cv.id } : {}), ...(asking.kind === 'translate-cv' ? { language: askLanguage } : {}) });
      setAsking(null);
    } catch (e) {
      setAskError(e instanceof Error ? e.message : String(e));
    } finally {
      setAskSending(false);
    }
  };

  /** Asks the Career coach to split a CV (its text only) instead of the rules, after saying what it gets. */
  const askCoachToSplit = async (cv: JobCv) => {
    if (!settings.companyId || !settings.agentId) return;
    const ok = await confirmAction({
      title: `Ask the Career coach to split “${cv.name}”?`,
      description: 'It gets this CV’s text, and nothing else, as a task in The Business, and answers with the parts for you to check here. Nothing changes until you save them.',
      confirmLabel: 'Send to the Career coach',
    });
    if (!ok) return;
    setCvError(null);
    try {
      const text = { ...cv, resume: undefined };
      if (!jobProfileOf(space).cvs.some((c) => c.id === cv.id)) await saveCv(text);
      const task = await sendCoachRequest(settings.companyId, settings.agentId, { ...buildCvPayload(profile, text), kind: 'split-cv' });
      recordProfileCoachRequest(personId, space, { id: newId('coach'), kind: 'split-cv', issueId: task.issueId, identifier: task.identifier, status: 'sent', sentAt: nowIso(), cvId: cv.id });
      setEditing(null);
    } catch (e) {
      setCvError(e instanceof Error ? e.message : String(e));
    }
  };
  const checks = useMemo(() => new Map(profile.cvs.map((cv) => [cv.id, checkCv({ text: cv.text, file: cv.file })])), [profile.cvs]);
  const change = useCallback((patch: Partial<JobProfile>) => updateJobSearch(personId, space.id, { jobProfile: { ...jobProfileOf(space), ...patch } }), [personId, space]);
  const disabled = !canEdit;

  const removeCv = async (cv: JobCv) => {
    const ok = await confirmAction({ title: `Delete “${cv.name}”?`, description: 'Only the copy saved in LiferOS is deleted. The file on your computer isn’t touched.', confirmLabel: 'Delete CV' });
    if (ok) change({ cvs: profile.cvs.filter((c) => c.id !== cv.id) });
  };

  const applications = recordsInSpace(crm, personId, space.id, 'application');
  const withLetters = applications.filter((a) => a.coverLetter);
  /** The jobs a CV is the one for (chosen on the application). */
  const jobsFor = (cv: JobCv) => applications.filter((a) => a.cvId === cv.id);
  const startAdding = () => setCvDialog({ cv: null });

  return (
    <div className="crm-view cvs-page">
      <header className="crm-page-header">
        <nav className="crm-breadcrumbs" aria-label="Breadcrumb">
          <span className="crm-breadcrumbs__root" data-static="">
            <span aria-hidden="true">{CVS_ICON}</span>
            CVs &amp; letters
          </span>
          <span className="crm-breadcrumbs__count">
            {profile.cvs.length} CV{profile.cvs.length === 1 ? '' : 's'}
            {letters.length + withLetters.length ? ` · ${letters.length + withLetters.length} letter${letters.length + withLetters.length === 1 ? '' : 's'}` : ''}
          </span>
        </nav>
        {canEdit && profile.cvs.length > 0 && (
          <button type="button" className="btn-modern-primary job-profile__add cvs-page__add" onClick={startAdding}>
            <Plus size={13} /> Add a CV
          </button>
        )}
      </header>
      <div className="crm-view__body crm-view__body--padded">
        <div className="cvs">
          <p className="cvs__intro">
            Your main CV and its variants, one for each kind of job. Each has a CV check out of 100, by rules only. A CV in parts can be designed and downloaded as a PDF or Word file, tailored by the Career coach change by change, and kept as a JSON Resume.
          </p>

          {profile.cvs.length === 0 ? (
            <section className="cvs__start" aria-label="Add your first CV">
              <h2 className="cvs__h">Add your first CV</h2>
              <div className="cvs__ways">
                <button type="button" className="cvs__way" onClick={startAdding} disabled={!canEdit}>
                  <Upload size={18} aria-hidden="true" />
                  <strong>Import a file</strong>
                  <span>PDF, Word or text. LiferOS reads its text, and can split it into parts for you to check.</span>
                </button>
                <button type="button" className="cvs__way" onClick={startAdding} disabled={!canEdit}>
                  <Linkedin size={18} aria-hidden="true" />
                  <strong>From LinkedIn</strong>
                  <span>LinkedIn’s own download of your data (Settings &amp; Privacy → Get a copy of your data), imported in parts.</span>
                </button>
                <button type="button" className="cvs__way" onClick={startAdding} disabled={!canEdit}>
                  <FileJson size={18} aria-hidden="true" />
                  <strong>JSON Resume or by hand</strong>
                  <span>A .json file from another tool, pasted text, or filled in part by part.</span>
                </button>
              </div>
            </section>
          ) : (
            <ul className="cvs__grid" aria-label="Your CVs">
              {profile.cvs.map((cv) => {
                const isMain = mainCv?.id === cv.id;
                const split = search.cvSplit?.cvId === cv.id ? search.cvSplit : undefined;
                const splitting = (search.coachRequests ?? []).some((r) => r.kind === 'split-cv' && r.status === 'sent' && r.cvId === cv.id);
                const jobs = jobsFor(cv);
                const meta = [
                  cv.resume ? 'In parts' : 'As text',
                  `${cv.text.split(/\s+/).filter(Boolean).length.toLocaleString()} words`,
                  `updated ${formatRelative(cv.updatedAt)}`,
                ];
                return (
                  <li key={cv.id} className="job-cv-item cv-card" data-main={isMain && profile.cvs.length > 1 ? '' : undefined}>
                    <div className="job-cv cv-card__top">
                      <FileText size={18} aria-hidden="true" className="cv-card__icon" />
                      <span className="job-cv__text">
                        <span className="job-cv__name">
                          {cv.name}
                          {isMain && profile.cvs.length > 1 && <span className="job-cv__badge">Main</span>}
                        </span>
                        {(cv.purpose || (cv.from && cvNames[cv.from])) && (
                          <span className="cv-card__purpose">{[cv.purpose && `For ${cv.purpose}`, cv.from && cvNames[cv.from] && `variant of “${cvNames[cv.from]}”`].filter(Boolean).join(' · ')}</span>
                        )}
                        <span className="job-cv__meta">{meta.join(' · ')}</span>
                      </span>
                      {canEdit && (
                        <DropdownMenu>
                          <DropdownMenuTrigger render={<button type="button" className="crm-icon-btn" aria-label={`More for ${cv.name}`} title="More" />}>
                            <MoreHorizontal size={14} />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" style={{ minWidth: 240 }}>
                            {!isMain && <DropdownMenuItem onClick={() => change({ cvs: withMain(profile.cvs, cv.id) })}>Make it your main CV</DropdownMenuItem>}
                            <DropdownMenuItem onClick={() => makeVariant(cv)}>New variant of it…</DropdownMenuItem>
                            {!cv.resume && <DropdownMenuItem onClick={() => splitByRules(cv)}>Split into parts…</DropdownMenuItem>}
                            {cv.resume && <DropdownMenuItem onClick={() => setDesigning(cv)}>Design and download…</DropdownMenuItem>}
                            {cv.resume && <DropdownMenuItem onClick={() => downloadJsonResume(cv)}>Download as JSON Resume</DropdownMenuItem>}
                            {cv.resume && coachReady && (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem onClick={() => { setAskNote(''); setAskError(null); setAsking({ kind: 'improve-points', cv }); }}>Better points (Career coach)…</DropdownMenuItem>
                                <DropdownMenuItem onClick={() => { setAskNote(''); setAskError(null); setAskLanguage(cv.resume?.language === 'sv' ? 'en' : 'sv'); setAsking({ kind: 'translate-cv', cv }); }}>Translate it (Career coach)…</DropdownMenuItem>
                              </>
                            )}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onClick={() => removeCv(cv)}>Delete…</DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </div>

                    {checks.get(cv.id) && (
                      <button type="button" className="job-cv__check cv-card__score" onClick={() => setChecking(cv)} aria-label={`CV check of ${cv.name}: ${checks.get(cv.id)!.score} of 100. See every check`}>
                        <span className="cv-card__score-label">CV check</span>
                        <CvScore check={checks.get(cv.id)!} label />
                      </button>
                    )}

                    {jobs.length > 0 && (
                      <p className="cv-card__jobs">
                        The CV for{' '}
                        {jobs.slice(0, 3).map((a, i) => (
                          <React.Fragment key={a.id}>
                            {i ? ', ' : ''}
                            <button type="button" className="job-link" onClick={() => navigate({ page: 'record', type: 'application', id: a.id, tab: 'cvcheck' })}>
                              {a.title}
                            </button>
                          </React.Fragment>
                        ))}
                        {jobs.length > 3 ? ` and ${jobs.length - 3} more` : ''}
                      </p>
                    )}

                    <div className="cv-card__actions">
                      <button type="button" className="btn-modern-secondary" onClick={() => openCv(cv)} aria-label={`${canEdit ? 'Edit' : 'Read'} ${cv.name}`}>
                        <Pencil size={13} /> {canEdit ? 'Edit' : 'Read'}
                      </button>
                      {cv.resume ? (
                        <button type="button" className="btn-modern-secondary" onClick={() => setDesigning(cv)}>
                          <Palette size={13} /> Design &amp; download
                        </button>
                      ) : (
                        canEdit && (
                          <button type="button" className="btn-modern-secondary" onClick={() => splitByRules(cv)} title="Jobs, dates, points, education and skills, each in its place: needed to design it and for the coach’s changes">
                            <Scissors size={13} /> Split into parts
                          </button>
                        )
                      )}
                      {canEdit && (
                        <button type="button" className="btn-modern-ghost" onClick={() => makeVariant(cv)}>
                          <Copy size={13} /> New variant
                        </button>
                      )}
                    </div>

                    {(pendingFor('improve-points', cv.id) || pendingFor('translate-cv', cv.id)) && (
                      <p className="job-cv__split">
                        <Loader2 size={12} className="job-spin" aria-hidden="true" /> The Career coach is {pendingFor('translate-cv', cv.id) ? 'translating it' : 'writing better points for it'}. You’ll check them here.
                      </p>
                    )}
                    {openReviews(cv.id).map((r) => (
                      <p key={r.id} className="job-cv__split">
                        <Sparkles size={12} aria-hidden="true" />{' '}
                        {r.kind === 'translate'
                          ? `The Career coach translated it into ${CV_LANGUAGES.find((l) => l.value === r.language)?.label ?? r.language} ${formatRelative(r.at)}.`
                          : `The Career coach suggested ${r.changes.length} better point${r.changes.length === 1 ? '' : 's'} ${formatRelative(r.at)}.`}
                        {canEdit && (
                          <>
                            <button type="button" className="btn-modern-secondary" onClick={() => (r.kind === 'translate' ? openTranslation(r, cv) : setReviewing(r))}>
                              {r.kind === 'translate' ? 'Check it' : 'Check them'}
                            </button>
                            <button type="button" className="btn-modern-ghost" onClick={() => dropReview(personId, space.id, r.id)}>
                              Not now
                            </button>
                          </>
                        )}
                      </p>
                    ))}
                    {splitting && (
                      <p className="job-cv__split">
                        <Loader2 size={12} className="job-spin" aria-hidden="true" /> The Career coach is splitting it into parts. You’ll check them here.
                      </p>
                    )}
                    {split && canEdit && (
                      <p className="job-cv__split">
                        <Sparkles size={12} aria-hidden="true" /> The Career coach split it into parts {formatRelative(split.at)}.
                        <button type="button" className="btn-modern-secondary" onClick={() => setEditing({ cv: { ...cv, resume: split.resume }, notice: COACH_SPLIT_NOTICE, clearsSplit: true })}>
                          Check the parts
                        </button>
                        <button type="button" className="btn-modern-ghost" onClick={() => updateJobSearch(personId, space.id, { jobSearch: { ...jobSearchOf(space), cvSplit: undefined } })}>
                          Discard
                        </button>
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {cvError && (
            <p className="job-error" role="alert">
              {cvError}
            </p>
          )}

          <section className="cvs__section" aria-label="Letters">
            <header className="cvs__section-head">
              <h2 className="cvs__h">Letters</h2>
              <p className="job-profile__hint">In the look of one of your CVs, as a PDF, a Word file or text.</p>
            </header>

            <h3 className="cvs__sub">Cover letters</h3>
            {withLetters.length ? (
              <ul className="job-cvs">
                {withLetters.map((a) => (
                  <li key={a.id} className="job-cv-item">
                    <div className="job-cv">
                      <Mail size={16} aria-hidden="true" />
                      <span className="job-cv__text">
                        <span className="job-cv__name">{a.title}</span>
                        <span className="job-cv__meta">
                          {a.companyName ? `${a.companyName} · ` : ''}changed {formatRelative(a.coverLetter!.updatedAt)}
                          {a.sent?.letter ? ' · sent' : ''}
                        </span>
                      </span>
                      <button type="button" className="btn-modern-ghost" onClick={() => navigate({ page: 'record', type: 'application', id: a.id, tab: 'cvcheck' })}>
                        Open
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="job-profile__hint" style={{ margin: 0 }}>
                Each application has its own, under its CV &amp; letter tab, written by you or by the Career coach.
              </p>
            )}

            <h3 className="cvs__sub">Resignation letters</h3>
            {letters.length > 0 && (
              <ul className="job-cvs">
                {letters.map((l) => (
                  <li key={l.id} className="job-cv-item">
                    <div className="job-cv">
                      <Mail size={16} aria-hidden="true" />
                      <span className="job-cv__text">
                        <span className="job-cv__name">{l.name}</span>
                        <span className="job-cv__meta">
                          {l.kind === 'resignation' ? 'Resignation letter' : 'Letter'} · changed {formatRelative(l.updatedAt)}
                        </span>
                      </span>
                      <button type="button" className="crm-icon-btn" onClick={() => setLetter(l)} aria-label={`${canEdit ? 'Edit' : 'Read'} ${l.name}`} title={canEdit ? 'Edit and download' : 'Read and download'}>
                        <Pencil size={13} />
                      </button>
                      {canEdit && (
                        <button
                          type="button"
                          className="crm-icon-btn"
                          aria-label={`Delete ${l.name}`}
                          title="Delete"
                          onClick={async () => {
                            if (await confirmAction({ title: `Delete “${l.name}”?`, description: 'Only the letter kept in LiferOS. Files you downloaded aren’t touched.', confirmLabel: 'Delete letter' })) {
                              const latest = jobProfileOf(space);
                              updateJobSearch(personId, space.id, { jobProfile: { ...latest, letters: (latest.letters ?? []).filter((x) => x.id !== l.id) } });
                            }
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {pendingFor('resignation-letter') && (
              <p className="job-cv__split" style={{ marginLeft: 0 }}>
                <Loader2 size={12} className="job-spin" aria-hidden="true" /> The Career coach is writing a resignation letter. It shows up here.
              </p>
            )}
            {canEdit && (
              <span className="job-docs__row">
                <button type="button" className="btn-modern-secondary job-profile__add" onClick={() => setLetter(newResignation())}>
                  <Plus size={13} /> Write a resignation letter
                </button>
                {coachReady && (
                  <button type="button" className="btn-modern-ghost job-profile__add" onClick={() => { setAskNote(''); setAskError(null); setAsking({ kind: 'resignation-letter', cv: mainCvOf(profile.cvs) }); }}>
                    <Sparkles size={13} /> Ask the Career coach to write one
                  </button>
                )}
              </span>
            )}
          </section>
        </div>
      </div>

      <CvCheckDialog open={checking !== null} onOpenChange={(o) => !o && setChecking(null)} title={checking ? `CV check: ${checking.name}` : ''} check={checking ? checks.get(checking.id) ?? null : null} />

      <CvDialog
        open={cvDialog !== null}
        cv={cvDialog?.cv ?? null}
        known={Boolean(cvDialog?.cv && profile.cvs.some((c) => c.id === cvDialog.cv!.id))}
        readOnly={disabled}
        onOpenChange={(o) => !o && setCvDialog(null)}
        onSave={async (raw) => {
          await saveCv(raw);
          setCvDialog(null);
        }}
        onSplit={(cv) => {
          setCvDialog(null);
          splitByRules(cv);
        }}
        onParts={(cv, from) => {
          setCvDialog(null);
          setEditing({ cv, notice: from === 'linkedin' ? LINKEDIN_NOTICE : from === 'json' ? JSON_NOTICE : undefined });
        }}
      />

      <CvDesigner open={designing !== null} cv={designing} readOnly={disabled} onOpenChange={(o) => !o && setDesigning(null)} onSave={(design) => designing && saveDesign(designing.id, design)} />

      <LetterDialog
        open={letter !== null}
        letter={letter}
        cv={letter ? (profile.cvs.find((c) => c.id === letter.cvId) ?? mainCvOf(profile.cvs)) : undefined}
        title={letter?.name ?? 'Letter'}
        readOnly={disabled}
        hint={<p className="job-note" style={{ margin: 0 }}>Fill in what’s in [brackets], and make it your own. Check your contract for your notice period.</p>}
        onOpenChange={(o) => !o && setLetter(null)}
        onSave={(l) => {
          if (letter) saveLetter({ ...letter, ...l });
          setLetter(null);
        }}
      />

      <CvEditor
        open={editing !== null}
        cv={editing?.cv ?? null}
        notice={editing?.notice}
        readOnly={disabled}
        cvNames={cvNames}
        onOpenChange={(o) => !o && setEditing(null)}
        onAskCoach={editing?.askCoach && coachReady ? () => void askCoachToSplit(editing.cv) : undefined}
        onSave={async (cv) => {
          await saveCv(cv, editing?.clearsSplit);
          const review = editing?.reviewId ? (jobSearchOf(space).cvReviews ?? []).find((r) => r.id === editing.reviewId) : undefined;
          if (review) saveReview(personId, space.id, { ...review, done: { cvId: cv.id, at: nowIso() } });
          setEditing(null);
        }}
      />

      <CvReviewDialog
        open={reviewing !== null}
        review={reviewing}
        cv={reviewing ? profile.cvs.find((c) => c.id === reviewing.cvId) : undefined}
        readOnly={disabled}
        onOpenChange={(o) => !o && setReviewing(null)}
        onProgress={(r) => saveReview(personId, space.id, r)}
        onSave={async ({ cv, review }) => {
          await saveCvOnProfile(personId, space.id, cv);
          saveReview(personId, space.id, review);
          setReviewing(null);
        }}
      />

      <CrmDialog
        open={asking !== null}
        onOpenChange={(o) => !o && setAsking(null)}
        title={asking?.kind === 'translate-cv' ? `Translate “${asking.cv?.name}”?` : asking?.kind === 'improve-points' ? `Better points for “${asking?.cv?.name}”?` : 'Ask the Career coach for a resignation letter?'}
        description="This goes to the Career coach in The Business as a task. Here’s everything it will see:"
        width={560}
        onSubmit={askCoach}
        footer={<DialogButtons onCancel={() => setAsking(null)} submitLabel={askSending ? 'Sending…' : 'Send to the Career coach'} disabled={askSending} />}
      >
        <ul className="job-coach__sends" data-wide="">
          {asking?.cv && (
            <li>
              <strong>Your CV:</strong> “{asking.cv.name}”{asking.cv.resume ? ', with its parts' : ''}
            </li>
          )}
          <li>
            <strong>Your profile:</strong> roles, skills, where and how you want to work
          </li>
          {asking?.kind === 'improve-points' && <li><strong>What the CV check found:</strong> the score and what to fix first</li>}
          {asking?.kind === 'resignation-letter' && <li><strong>The job you’re leaving:</strong> from your main CV</li>}
        </ul>
        {asking?.kind === 'translate-cv' && (
          <label className="cv-field" data-wide="">
            <span className="crm-form__label">Into</span>
            <select className="crm-input crm-select" value={askLanguage} onChange={(e) => setAskLanguage(e.target.value)}>
              {CV_LANGUAGES.filter((l) => l.value !== (asking.cv?.resume?.language ?? 'en')).map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {asking && (
          <label className="cv-field" data-wide="">
            <span className="crm-form__label">{asking.kind === 'resignation-letter' ? 'What it should say (your last day, your notice, anything to thank them for)' : 'Anything to add (optional)'}</span>
            <textarea className="crm-input crm-textarea" rows={3} value={askNote} onChange={(e) => setAskNote(e.target.value)} />
          </label>
        )}
        {asking?.kind === 'improve-points' && <p className="job-note" data-wide="">Its points come as changes to keep or refuse one by one. Where a number would help and only you know it, it asks you for it rather than guessing.</p>}
        {askError && (
          <p className="job-error" role="alert" data-wide="">
            {askError}
          </p>
        )}
      </CrmDialog>
    </div>
  );
};

const RULES_NOTICE = 'LiferOS split your CV by rules. Check each part before you save: rules can mix up a job title and an employer, or miss a date.';
const COACH_SPLIT_NOTICE = 'The Career coach (AI) split your CV into parts. Check each one before you save: it was told to copy your words as they are, but it can misread.';
const LINKEDIN_NOTICE = 'From your LinkedIn data. Check each part before you save; LinkedIn’s job descriptions often have no points, so add what you achieved in each job.';
const JSON_NOTICE = 'From your JSON Resume file. Check each part before you save.';

function CvDialog({
  open,
  cv,
  known,
  readOnly,
  onOpenChange,
  onSave,
  onSplit,
  onParts,
}: {
  open: boolean;
  cv: JobCv | null;
  /** Whether it's already on the profile (else it's being added). */
  known: boolean;
  readOnly: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (cv: JobCv) => void;
  /** Split this text into parts, to check them. */
  onSplit: (cv: JobCv) => void;
  /** A CV in parts came in (a JSON Resume, LinkedIn's data, or starting from nothing). */
  onParts: (cv: JobCv, from: 'json' | 'linkedin' | 'empty') => void;
}) {
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [reading, setReading] = useState(false);
  /** What the file imported in this dialog showed (pages, columns, tables), for the CV check. */
  const [facts, setFacts] = useState<CvFileFacts | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (open) {
      setName(cv?.name ?? '');
      setText(cv?.text ?? '');
      setFacts(cv?.file);
      setError(null);
    }
  }, [open, cv]);

  /** The CV as it stands in the dialog (keeping what it was: its id, what it's for, what it was made from). */
  const current = (): JobCv => ({ ...(cv ?? {}), id: cv?.id ?? newId('cv'), name: name.trim(), text: text.trim(), ...(facts ? { file: facts } : {}), updatedAt: nowIso() }) as JobCv;

  const importFiles = async (list: FileList | null) => {
    const files = list ? [...list] : [];
    if (!files.length) return;
    setReading(true);
    setError(null);
    try {
      const got = await readCvImport(files);
      if (got.kind === 'parts') {
        const named = name.trim() || got.name;
        onParts({ ...(cv ?? {}), id: cv?.id ?? newId('cv'), name: named, text: resumeText(got.resume), resume: got.resume, updatedAt: nowIso() } as JobCv, got.from);
        return;
      }
      if (!got.text) throw new Error('No text was found in that file. If it’s a scanned image, paste the text instead.');
      setText(got.text);
      setFacts(got.facts);
      if (!name.trim()) setName(got.name);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setReading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <CrmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={readOnly ? cv?.name ?? 'CV' : known ? 'Edit CV' : cv?.from ? 'New variant' : 'Add a CV'}
      description={readOnly ? undefined : 'Import a file, or paste the text. Keep one CV per focus, e.g. “Sales” and “Customer success”.'}
      width={680}
      readOnly={readOnly}
      onSubmit={() => name.trim() && text.trim() && onSave(current())}
      footer={
        readOnly ? (
          <button type="button" className="btn-modern-secondary" onClick={() => onOpenChange(false)}>
            Close
          </button>
        ) : (
          <>
            <button type="button" className="btn-modern-ghost" onClick={() => onSplit({ ...current(), name: name.trim() || 'My CV' })} disabled={!text.trim() || reading} title="Jobs, dates, points, education and skills, each in its place, for you to check">
              Split into parts…
            </button>
            <DialogButtons onCancel={() => onOpenChange(false)} submitLabel={known ? 'Save' : 'Add CV'} disabled={!name.trim() || !text.trim() || reading} />
          </>
        )
      }
    >
      <FormField label="Name" wide>
        <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sales CV 2026" />
      </FormField>
      {!readOnly && (
        <div className="job-cv-import" data-wide="">
          <input
            ref={fileRef}
            type="file"
            multiple
            accept=".pdf,.docx,.txt,.md,.json,.zip,.csv,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,application/json,application/zip,text/csv"
            hidden
            onChange={(e) => importFiles(e.target.files)}
          />
          <button type="button" className="btn-modern-secondary" onClick={() => fileRef.current?.click()} disabled={reading}>
            <Upload size={13} /> {reading ? 'Reading…' : 'Import a file'}
          </button>
          <span className="job-profile__hint">
            PDF, Word (.docx), text, a JSON Resume (.json), or LinkedIn’s own download of your data (the .zip from Settings &amp; Privacy → Get a copy of your data). Only the text and its parts are kept.
          </span>
          {!known && !text.trim() && (
            <button type="button" className="btn-modern-ghost" onClick={() => onParts({ ...(cv ?? {}), id: cv?.id ?? newId('cv'), name: name.trim() || 'My CV', text: '', resume: emptyResume(), updatedAt: nowIso() } as JobCv, 'empty')}>
              Or fill it in part by part
            </button>
          )}
        </div>
      )}
      {error && (
        <p className="job-error" data-wide="" role="alert">
          {error}
        </p>
      )}
      <FormField label="Text" wide>
        <TextArea value={text} onChange={(e) => setText(e.target.value)} rows={14} placeholder="Paste your CV here" />
      </FormField>
    </CrmDialog>
  );
}
