import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Download, FileText, Printer } from 'lucide-react';
import type { CvDesign, CvLetter, CvResume, CvTemplateId, JobCv } from '../../../types/crm';
import { FONT_PAIRINGS } from '../../../data/fontshareFonts';
import { activeRegion } from '../../../lib/region';
import { usePeople } from '../../../lib/people';
import { CV_ACCENTS, CV_TEMPLATES, cvHtml, designOf, letterHtml, letterText } from '../../../lib/jobs/cvDesign';
import { cvDocx, downloadPdf, downloadText, letterDocx, pdfDirect } from '../../../lib/jobs/cvFiles';
import { downloadBlob } from '../../../lib/csv';
import { resumeText } from '../../../lib/jobs/resume';
import { splitCv } from '../../../lib/jobs/cvSplit';
import { CrmDialog } from '../forms';
import './cvDocuments.css';

/**
 * Designing a CV in parts and downloading it, and writing a letter in the same look: the controls beside a
 * live preview of the very page the PDF is made from. The preview is a sandboxed frame (no scripts run).
 */

/** The page as it'll print, shrunk to fit beside the controls. */
export function PagePreview({ html, paper, label }: { html: string; paper: 'a4' | 'letter'; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);
  const width = paper === 'letter' ? 816 : 794;
  const height = paper === 'letter' ? 1056 : 1123;
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(Math.min(1, el.clientWidth / width));
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [width]);
  return (
    <div className="cv-preview" ref={box} style={{ height: height * scale }}>
      <iframe title={label} srcDoc={html} sandbox="" style={{ width, height, transform: `scale(${scale})` }} />
    </div>
  );
}

/** The person's own photo, for designs that show it. */
const usePhoto = () => usePeople().me.picture;

function useDownloads() {
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (what: () => Promise<'saved' | 'print' | void>) => {
    setBusy(true);
    setNote(null);
    try {
      const how = await what();
      if (how === 'print') setNote('The print window opened: choose “Save as PDF” as the printer to get the file. The text stays text, so programs can read it.');
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return { note, busy, run };
}

function DownloadButtons({ onPdf, onWord, onText, busy }: { onPdf: () => void; onWord: () => void; onText: () => void; busy: boolean }) {
  return (
    <span className="cv-downloads">
      <button type="button" className="btn-modern-secondary" onClick={onPdf} disabled={busy} title={pdfDirect() ? 'Saves a PDF' : 'Opens the print window, where you choose “Save as PDF”'}>
        {pdfDirect() ? <Download size={13} /> : <Printer size={13} />} PDF
      </button>
      <button type="button" className="btn-modern-secondary" onClick={onWord} disabled={busy}>
        <Download size={13} /> Word
      </button>
      <button type="button" className="btn-modern-ghost" onClick={onText} disabled={busy}>
        <FileText size={13} /> Text
      </button>
    </span>
  );
}

function DesignControls({ design, onChange, hasPhoto }: { design: CvDesign; onChange: (d: CvDesign) => void; hasPhoto: boolean }) {
  const template = CV_TEMPLATES.find((t) => t.id === design.template)!;
  return (
    <div className="cv-design">
      <fieldset className="cv-design__group">
        <legend className="crm-form__label">Look</legend>
        <div className="cv-templates" role="radiogroup" aria-label="Look">
          {CV_TEMPLATES.map((t) => (
            <button key={t.id} type="button" role="radio" aria-checked={design.template === t.id} className="cv-template" onClick={() => onChange({ ...design, template: t.id as CvTemplateId, accent: design.template === t.id ? design.accent : t.accent, fonts: design.template === t.id ? design.fonts : t.fonts })}>
              <span className="cv-template__name">
                {t.name}
                <span className="cv-template__tag" data-safe={t.machineSafe || undefined}>
                  {t.machineSafe ? 'Safe for programs' : 'For people'}
                </span>
              </span>
              <span className="cv-template__about">{t.description}</span>
            </button>
          ))}
        </div>
      </fieldset>
      {!template.machineSafe && <p className="cv-design__warn">Send this one to people. Where you apply through a website, choose a one-column look: many of the programs behind those sites read across both columns and mix them up.</p>}

      <fieldset className="cv-design__group">
        <legend className="crm-form__label">Colour</legend>
        <span className="cv-swatches">
          {CV_ACCENTS.map((a) => (
            <button key={a.value} type="button" className="cv-swatch" style={{ background: a.value }} aria-pressed={design.accent === a.value} aria-label={a.name} title={a.name} onClick={() => onChange({ ...design, accent: a.value })} />
          ))}
        </span>
      </fieldset>

      <label className="cv-field">
        <span className="crm-form__label">Fonts</span>
        <select className="crm-input crm-select" value={design.fonts} onChange={(e) => onChange({ ...design, fonts: e.target.value })}>
          {FONT_PAIRINGS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
          <option value="system">The computer’s own</option>
        </select>
      </label>

      <label className="job-toggle">
        <input type="checkbox" checked={Boolean(design.photo) && hasPhoto} disabled={!hasPhoto} onChange={(e) => onChange({ ...design, photo: e.target.checked })} /> Show my profile photo
      </label>
      {!hasPhoto ? (
        <p className="job-note" style={{ margin: 0 }}>Add a photo in Settings → Profile to use it here.</p>
      ) : design.photo ? (
        <p className="job-note" style={{ margin: 0 }}>Programs that read CVs skip photos, and in some countries (the UK, the US, Ireland) employers ask you to leave it out.</p>
      ) : null}

      <div className="cv-design__pair">
        <fieldset className="cv-design__group">
          <legend className="crm-form__label">Paper</legend>
          <span className="cv-seg">
            {(['a4', 'letter'] as const).map((p) => (
              <button key={p} type="button" aria-pressed={design.paper === p} onClick={() => onChange({ ...design, paper: p })}>
                {p === 'a4' ? 'A4' : 'Letter'}
              </button>
            ))}
          </span>
        </fieldset>
        <fieldset className="cv-design__group">
          <legend className="crm-form__label">Spacing</legend>
          <span className="cv-seg">
            {(['normal', 'compact'] as const).map((s) => (
              <button key={s} type="button" aria-pressed={design.size === s} onClick={() => onChange({ ...design, size: s })}>
                {s === 'normal' ? 'Normal' : 'Compact'}
              </button>
            ))}
          </span>
        </fieldset>
      </div>
      <p className="job-note" style={{ margin: 0 }}>Word files use fonts every computer has, and are always one column.</p>
    </div>
  );
}

/** Design a CV in parts and download it. The design is kept on the CV. */
export const CvDesigner: React.FC<{ open: boolean; cv: JobCv | null; readOnly?: boolean; onOpenChange: (open: boolean) => void; onSave: (design: CvDesign) => void }> = ({ open, cv, readOnly, onOpenChange, onSave }) => {
  const photo = usePhoto();
  const [design, setDesign] = useState<CvDesign>(() => designOf(cv?.design, activeRegion().country));
  useEffect(() => {
    if (open && cv) setDesign(designOf(cv.design, activeRegion().country));
  }, [open, cv]);
  const html = useMemo(() => (cv?.resume ? cvHtml(cv.resume, design, { photo, title: cv.name }) : ''), [cv, design, photo]);
  const { note, busy, run } = useDownloads();
  if (!cv?.resume) return null;
  const resume = cv.resume;
  const keep = () => {
    if (!readOnly) onSave(design);
  };
  return (
    <CrmDialog
      open={open}
      onOpenChange={(o) => {
        if (!o) keep();
        onOpenChange(o);
      }}
      title={`Design “${cv.name}”`}
      description="Pick a look; the preview is the page your PDF is made from."
      width={1080}
      footer={
        <>
          <DownloadButtons
            busy={busy}
            onPdf={() => run(async () => (keep(), downloadPdf(html, cv.name, design.paper ?? 'a4')))}
            onWord={() => run(async () => (keep(), downloadBlob(await cvDocx(resume, design), `${cv.name}.docx`)))}
            onText={() => run(async () => (keep(), downloadText(resumeText(resume), cv.name)))}
          />
          <button
            type="button"
            className="btn-modern-primary"
            onClick={() => {
              keep();
              onOpenChange(false);
            }}
          >
            Done
          </button>
        </>
      }
    >
      <div className="cv-docs" data-wide="">
        <DesignControls design={design} onChange={setDesign} hasPhoto={Boolean(photo)} />
        <div className="cv-docs__preview">
          <PagePreview html={html} paper={design.paper ?? 'a4'} label={`${cv.name}, as it will print`} />
          {note && (
            <p className="job-note" role="status">
              {note}
            </p>
          )}
        </div>
      </div>
    </CrmDialog>
  );
};

/** The CV's parts for a letter's header: its own parts, or what LiferOS reads from its text (only the header is used). */
export const lettersResume = (cv: JobCv | undefined, fallbackName: string): CvResume => cv?.resume ?? (cv ? splitCv(cv.text).resume : { ...splitCv('').resume, basics: { name: fallbackName } });

/** Write a letter in a CV's look, and download it. */
export const LetterDialog: React.FC<{
  open: boolean;
  letter: CvLetter | null;
  cv: JobCv | undefined;
  title: string;
  readOnly?: boolean;
  /** Said under the letter (e.g. that the Career coach can write one). */
  hint?: React.ReactNode;
  onOpenChange: (open: boolean) => void;
  onSave: (letter: CvLetter) => void;
}> = ({ open, letter, cv, title, readOnly, hint, onOpenChange, onSave }) => {
  const photo = usePhoto();
  const people = usePeople();
  const [draft, setDraft] = useState<CvLetter | null>(letter);
  useEffect(() => {
    if (open) setDraft(letter);
  }, [open, letter]);
  const resume = useMemo(() => lettersResume(cv, people.me.name), [cv, people.me.name]);
  const design = useMemo(() => designOf(cv?.design, activeRegion().country), [cv]);
  const html = useMemo(() => (draft ? letterHtml(draft, resume, design, { photo }) : ''), [draft, resume, design, photo]);
  const { note, busy, run } = useDownloads();
  if (!draft) return null;
  const set = (patch: Partial<CvLetter>) => setDraft({ ...draft, ...patch, updatedAt: new Date().toISOString() });
  const name = `${title}${resume.basics.name ? ` – ${resume.basics.name}` : ''}`;
  return (
    <CrmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={cv ? `In the look of your CV “${cv.name}”, with its name and contact details.` : 'With your name. Add a CV for your contact details and its look.'}
      width={1080}
      readOnly={readOnly}
      footer={
        <>
          <DownloadButtons
            busy={busy || !draft.body.trim()}
            onPdf={() => run(() => downloadPdf(html, name, design.paper ?? 'a4'))}
            onWord={() => run(async () => downloadBlob(await letterDocx(draft, resume, design), `${name}.docx`))}
            onText={() => run(async () => downloadText(letterText(draft, resume, design.paper), name))}
          />
          <button type="button" className="btn-modern-secondary" onClick={() => onOpenChange(false)}>
            {readOnly ? 'Close' : 'Cancel'}
          </button>
          {!readOnly && (
            <button type="button" className="btn-modern-primary" onClick={() => onSave(draft)} disabled={!draft.body.trim()}>
              Save letter
            </button>
          )}
        </>
      }
    >
      <div className="cv-docs" data-wide="">
        <div className="cv-letter">
          <label className="cv-field">
            <span className="crm-form__label">To, a line each</span>
            <textarea className="crm-input crm-textarea" rows={3} value={draft.to ?? ''} onChange={(e) => set({ to: e.target.value || undefined })} placeholder={'Name\nCompany\nAddress'} disabled={readOnly} />
          </label>
          <div className="cv-design__pair">
            <label className="cv-field">
              <span className="crm-form__label">Date</span>
              <input className="crm-input" type="date" value={draft.date ?? ''} onChange={(e) => set({ date: e.target.value || undefined })} disabled={readOnly} aria-describedby="letter-date-hint" />
            </label>
            <label className="cv-field">
              <span className="crm-form__label">Subject</span>
              <input className="crm-input" value={draft.subject ?? ''} onChange={(e) => set({ subject: e.target.value || undefined })} disabled={readOnly} />
            </label>
          </div>
          <span id="letter-date-hint" className="job-note" style={{ margin: 0 }}>
            No date: the day you download it.
          </span>
          <label className="cv-field">
            <span className="crm-form__label">Greeting</span>
            <input className="crm-input" value={draft.greeting ?? ''} onChange={(e) => set({ greeting: e.target.value || undefined })} disabled={readOnly} />
          </label>
          <label className="cv-field">
            <span className="crm-form__label">The letter (a blank line between paragraphs)</span>
            <textarea className="crm-input crm-textarea" rows={12} value={draft.body} onChange={(e) => set({ body: e.target.value })} disabled={readOnly} />
          </label>
          <label className="cv-field">
            <span className="crm-form__label">Closing</span>
            <input className="crm-input" value={draft.closing ?? ''} onChange={(e) => set({ closing: e.target.value || undefined })} disabled={readOnly} />
          </label>
          {hint}
        </div>
        <div className="cv-docs__preview">
          <PagePreview html={html} paper={design.paper ?? 'a4'} label={`${title}, as it will print`} />
          {note && (
            <p className="job-note" role="status">
              {note}
            </p>
          )}
        </div>
      </div>
    </CrmDialog>
  );
};
