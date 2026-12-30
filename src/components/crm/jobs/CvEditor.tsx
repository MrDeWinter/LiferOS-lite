import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Eye, EyeOff, FileText, Plus, Sparkles, Trash2 } from 'lucide-react';
import type { CvBasics, CvDate, CvResume, CvSectionId, JobCv } from '../../../types/crm';
import { dateLocale } from '../../../lib/region';
import { CV_LANGUAGES, DEFAULT_TITLES } from '../../../lib/jobs/cvSections';
import { LIST_IDS, SECTION_IDS, cleanResume, hasContent, headingOf, isHidden, languageOf, newOwnSection, partId, resumeText, sectionOrder } from '../../../lib/jobs/resume';
import { checkCv } from '../../../lib/jobs/cvCheck';
import { CrmDialog } from '../forms';
import { CvScore } from './CvCheckView';
import './cvEditor.css';

/**
 * A CV in parts, to check and change: who you are and how to reach you, then each section in the order it's
 * shown (move it, hide it, rename its heading), each entry with its own fields, sections of your own, and the
 * CV as the text everything reads, with its CV check. Opened after a CV is split into parts (by rules or by the
 * Career coach), imported from LinkedIn or JSON Resume, made as a variant, or to edit a CV in parts.
 */

type ListId = (typeof LIST_IDS)[number];
type FieldType = 'text' | 'area' | 'date' | 'end' | 'lines' | 'words';
interface Field {
  key: string;
  label: string;
  type: FieldType;
  wide?: boolean;
  placeholder?: string;
}

const FIELDS: Record<ListId, Field[]> = {
  work: [
    { key: 'position', label: 'Job title', type: 'text', placeholder: 'Head of customer success' },
    { key: 'name', label: 'Employer', type: 'text', placeholder: 'Northwind Software' },
    { key: 'startDate', label: 'From', type: 'date' },
    { key: 'endDate', label: 'To', type: 'end' },
    { key: 'location', label: 'Where', type: 'text', placeholder: 'Stockholm' },
    { key: 'url', label: 'Website', type: 'text' },
    { key: 'summary', label: 'About the job', type: 'area', wide: true, placeholder: 'A line or two, if it needs saying' },
    { key: 'highlights', label: 'What you did, one point per line', type: 'lines', wide: true, placeholder: 'Grew net revenue retention from 98% to 114%' },
  ],
  education: [
    { key: 'institution', label: 'School', type: 'text', placeholder: 'Stockholm University' },
    { key: 'studyType', label: 'Degree', type: 'text', placeholder: 'BSc' },
    { key: 'area', label: 'Field', type: 'text', placeholder: 'Business administration' },
    { key: 'score', label: 'Grade', type: 'text' },
    { key: 'startDate', label: 'From', type: 'date' },
    { key: 'endDate', label: 'To', type: 'date' },
    { key: 'courses', label: 'Courses, separated by commas', type: 'words', wide: true },
  ],
  skills: [
    { key: 'name', label: 'Skill, or a group of them', type: 'text', placeholder: 'CRM' },
    { key: 'keywords', label: 'In the group, separated by commas', type: 'words', placeholder: 'Salesforce, HubSpot' },
    { key: 'level', label: 'Level', type: 'text' },
  ],
  languages: [
    { key: 'language', label: 'Language', type: 'text', placeholder: 'Swedish' },
    { key: 'fluency', label: 'How well', type: 'text', placeholder: 'Native' },
  ],
  certificates: [
    { key: 'name', label: 'Certificate', type: 'text' },
    { key: 'issuer', label: 'From', type: 'text' },
    { key: 'date', label: 'When', type: 'date' },
    { key: 'url', label: 'Link', type: 'text' },
  ],
  projects: [
    { key: 'name', label: 'Project', type: 'text' },
    { key: 'url', label: 'Link', type: 'text' },
    { key: 'startDate', label: 'From', type: 'date' },
    { key: 'endDate', label: 'To', type: 'end' },
    { key: 'description', label: 'What it was', type: 'area', wide: true },
    { key: 'highlights', label: 'What you did, one point per line', type: 'lines', wide: true },
    { key: 'keywords', label: 'Tools and skills, separated by commas', type: 'words', wide: true },
  ],
  volunteer: [
    { key: 'position', label: 'Role', type: 'text' },
    { key: 'organization', label: 'Organisation', type: 'text' },
    { key: 'startDate', label: 'From', type: 'date' },
    { key: 'endDate', label: 'To', type: 'end' },
    { key: 'summary', label: 'About it', type: 'area', wide: true },
    { key: 'highlights', label: 'What you did, one point per line', type: 'lines', wide: true },
  ],
  awards: [
    { key: 'title', label: 'Award', type: 'text' },
    { key: 'awarder', label: 'From', type: 'text' },
    { key: 'date', label: 'When', type: 'date' },
    { key: 'summary', label: 'For what', type: 'area', wide: true },
  ],
  publications: [
    { key: 'name', label: 'Title', type: 'text' },
    { key: 'publisher', label: 'Published by', type: 'text' },
    { key: 'releaseDate', label: 'When', type: 'date' },
    { key: 'url', label: 'Link', type: 'text' },
    { key: 'summary', label: 'About it', type: 'area', wide: true },
  ],
  interests: [
    { key: 'name', label: 'Interest', type: 'text' },
    { key: 'keywords', label: 'More about it, separated by commas', type: 'words' },
  ],
  references: [
    { key: 'name', label: 'Name', type: 'text' },
    { key: 'reference', label: 'Who they are, how to reach them, or what they said', type: 'area', wide: true },
  ],
};

/** Fields every entry has, kept even when empty. */
const ALWAYS = new Set(['name', 'position', 'institution', 'organization', 'title', 'language']);

/** Sections drawn as rows of inputs rather than cards. */
const COMPACT = new Set<ListId>(['skills', 'languages', 'interests', 'certificates']);

const blank = (id: ListId): Record<string, unknown> => ({ id: partId(id), ...(['work', 'projects', 'volunteer'].includes(id) ? { highlights: [] } : {}), ...Object.fromEntries(FIELDS[id].filter((f) => f.type === 'text').map((f) => [f.key, ''])) });

const entryLabel = (id: ListId, e: Record<string, unknown>): string => {
  const s = (k: string) => (typeof e[k] === 'string' ? (e[k] as string).trim() : '');
  switch (id) {
    case 'work':
      return [s('position'), s('name')].filter(Boolean).join(', ') || 'A job';
    case 'education':
      return [s('studyType'), s('area'), s('institution')].filter(Boolean).join(' ') || 'A school';
    case 'volunteer':
      return [s('position'), s('organization')].filter(Boolean).join(', ') || 'Volunteering';
    case 'projects':
      return s('name') || 'A project';
    case 'awards':
      return s('title') || 'An award';
    case 'publications':
      return s('name') || 'A publication';
    case 'references':
      return s('name') || 'A reference';
    default:
      return '';
  }
};

// ---- Fields ---------------------------------------------------------------------------------------------

/** Lines of text as a list, one per line. Typing keeps its own text, so an empty line can be started. */
function LinesField({ value, onChange, placeholder, label, rows = 4, separator = 'line' }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string; label: string; rows?: number; separator?: 'line' | 'comma' }) {
  const toText = (v: string[]) => v.join(separator === 'line' ? '\n' : ', ');
  const toList = (t: string) => (separator === 'line' ? t.split('\n') : t.split(/[,;]/)).map((x) => x.trim()).filter(Boolean);
  const [text, setText] = useState(() => toText(value));
  useEffect(() => {
    // Changed from outside (another entry moved into this place): show it.
    if (toText(toList(text)) !== toText(value)) setText(toText(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value.join('\u0001')]);
  const props = {
    value: text,
    placeholder,
    'aria-label': label,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setText(e.target.value);
      onChange(toList(e.target.value));
    },
  };
  return separator === 'line' ? <textarea className="crm-input crm-textarea" rows={rows} {...props} /> : <input className="crm-input" {...props} />;
}

function DateField({ value, onChange, label, end, ongoingAllowed }: { value: CvDate | undefined; onChange: (v: CvDate | undefined) => void; label: string; end?: boolean; ongoingAllowed?: boolean }) {
  const [year, month] = (value ?? '').split('-');
  const months = useMemo(() => Array.from({ length: 12 }, (_, i) => new Intl.DateTimeFormat(dateLocale(), { month: 'short' }).format(new Date(2020, i, 15))), []);
  const ongoing = ongoingAllowed && !value;
  const set = (y: string, m: string) => onChange(/^\d{4}$/.test(y) ? (m ? `${y}-${m}` : y) : undefined);
  return (
    <span className="cv-date">
      <select className="crm-input crm-select" value={month ?? ''} disabled={ongoing} onChange={(e) => set(year ?? '', e.target.value)} aria-label={`${label}: month`}>
        <option value="">Month</option>
        {months.map((m, i) => (
          <option key={m} value={String(i + 1).padStart(2, '0')}>
            {m}
          </option>
        ))}
      </select>
      <input
        className="crm-input cv-date__year"
        inputMode="numeric"
        maxLength={4}
        placeholder="Year"
        value={year ?? ''}
        disabled={ongoing}
        onChange={(e) => {
          const y = e.target.value.replace(/\D/g, '').slice(0, 4);
          if (!y) onChange(undefined);
          else if (y.length === 4) set(y, month ?? '');
          else onChange(y as CvDate);
        }}
        aria-label={`${label}: year`}
      />
      {end && ongoingAllowed && (
        <label className="cv-date__now">
          <input type="checkbox" checked={Boolean(ongoing)} onChange={(e) => onChange(e.target.checked ? undefined : String(new Date().getFullYear()))} /> Still there
        </label>
      )}
    </span>
  );
}

function FieldInput({ field, value, onChange, hasStart }: { field: Field; value: unknown; onChange: (v: unknown) => void; hasStart: boolean }) {
  switch (field.type) {
    case 'area':
      return <textarea className="crm-input crm-textarea" rows={2} value={(value as string) ?? ''} placeholder={field.placeholder} aria-label={field.label} onChange={(e) => onChange(e.target.value || undefined)} />;
    case 'lines':
      return <LinesField value={(value as string[]) ?? []} onChange={onChange} placeholder={field.placeholder} label={field.label} />;
    case 'words':
      return <LinesField value={(value as string[]) ?? []} onChange={(v) => onChange(v.length ? v : undefined)} placeholder={field.placeholder} label={field.label} separator="comma" />;
    case 'date':
      return <DateField value={value as CvDate | undefined} onChange={onChange} label={field.label} />;
    case 'end':
      return <DateField value={value as CvDate | undefined} onChange={onChange} label={field.label} end ongoingAllowed={hasStart} />;
    default:
      return <input className="crm-input" value={(value as string) ?? ''} placeholder={field.placeholder} aria-label={field.label} onChange={(e) => onChange(e.target.value)} />;
  }
}

// ---- The editor ------------------------------------------------------------------------------------------

export interface CvEditorProps {
  open: boolean;
  cv: JobCv | null;
  /** What to say above it (how it was made, what to check). */
  notice?: string;
  readOnly?: boolean;
  /** Names of the CVs on the profile, by id (for "made from"). */
  cvNames?: Record<string, string>;
  onOpenChange: (open: boolean) => void;
  onSave: (cv: JobCv) => void;
  /** Offered when the Career coach can split the CV instead. */
  onAskCoach?: () => void;
}

export const CvEditor: React.FC<CvEditorProps> = ({ open, cv, notice, readOnly, cvNames = {}, onOpenChange, onSave, onAskCoach }) => {
  const [name, setName] = useState('');
  const [purpose, setPurpose] = useState('');
  const [resume, setResume] = useState<CvResume | null>(null);
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState(false);

  useEffect(() => {
    if (!open || !cv) return;
    setName(cv.name);
    setPurpose(cv.purpose ?? '');
    setResume(cv.resume ?? null);
    setOpened(new Set());
    setPreview(false);
  }, [open, cv]);

  const text = useMemo(() => (resume ? resumeText(resume) : ''), [resume]);
  const check = useMemo(() => (text ? checkCv({ text }) : null), [text]);
  if (!cv || !resume) return null;

  const change = (patch: Partial<CvResume>) => setResume({ ...resume, ...patch });
  const basics = (patch: Partial<CvBasics>) => change({ basics: { ...resume.basics, ...patch } });
  const lang = languageOf(resume);
  const order = sectionOrder(resume);
  const shown = order.filter((id) => hasContent(resume, id) || opened.has(id) || resume.own.some((o) => o.id === id));
  const toAdd = SECTION_IDS.filter((id) => !shown.includes(id));

  const move = (id: string, by: number) => {
    const visible = shown;
    const i = visible.indexOf(id);
    const j = i + by;
    if (i < 0 || j < 0 || j >= visible.length) return;
    const next = [...visible];
    [next[i], next[j]] = [next[j], next[i]];
    change({ order: [...next, ...order.filter((x) => !next.includes(x))] });
  };
  const toggleHidden = (id: string) => change({ hidden: isHidden(resume, id) ? (resume.hidden ?? []).filter((x) => x !== id) : [...(resume.hidden ?? []), id] });
  const setTitle = (id: CvSectionId, title: string) => {
    const titles = { ...(resume.titles ?? {}) };
    if (title.trim() && title.trim() !== DEFAULT_TITLES[lang][id]) titles[id] = title;
    else delete titles[id];
    change({ titles: Object.keys(titles).length ? titles : undefined });
  };
  const list = (id: ListId) => resume[id] as unknown as Record<string, unknown>[];
  const setList = (id: ListId, items: Record<string, unknown>[]) => change({ [id]: items } as Partial<CvResume>);
  // An emptied field is left out, except the ones every entry has (kept as '').
  const setEntry = (id: ListId, at: number, key: string, value: unknown) => setList(id, list(id).map((e, i) => (i === at ? { ...e, [key]: value === '' && !ALWAYS.has(key) ? undefined : value } : e)));
  const moveEntry = (id: ListId, at: number, by: number) => {
    const items = [...list(id)];
    const j = at + by;
    if (j < 0 || j >= items.length) return;
    [items[at], items[j]] = [items[j], items[at]];
    setList(id, items);
  };

  const save = () => {
    if (!name.trim()) return;
    // Cleaned as anything else that claims to be a CV: empty new entries and half-typed years are left out.
    const kept = cleanResume(resume);
    onSave({ ...cv, name: name.trim(), purpose: purpose.trim() || undefined, resume: kept, text: resumeText(kept), updatedAt: new Date().toISOString() });
  };

  const sectionHead = (id: string, title: React.ReactNode, extra?: React.ReactNode) => {
    const i = shown.indexOf(id);
    const hidden = isHidden(resume, id);
    return (
      <header className="cv-section__head">
        {title}
        {!readOnly && (
          <span className="cv-section__tools">
            {extra}
            <button type="button" className="crm-icon-btn" onClick={() => move(id, -1)} disabled={i <= 0} aria-label="Move the section up" title="Move up">
              <ArrowUp size={13} />
            </button>
            <button type="button" className="crm-icon-btn" onClick={() => move(id, 1)} disabled={i === shown.length - 1} aria-label="Move the section down" title="Move down">
              <ArrowDown size={13} />
            </button>
            <button type="button" className="crm-icon-btn" onClick={() => toggleHidden(id)} aria-label={hidden ? 'Show the section on the CV' : 'Hide the section (kept, not shown)'} title={hidden ? 'Show on the CV' : 'Hide from the CV'} aria-pressed={hidden}>
              {hidden ? <EyeOff size={13} /> : <Eye size={13} />}
            </button>
          </span>
        )}
      </header>
    );
  };

  const builtIn = (id: CvSectionId) => {
    const title = (
      <input
        className="crm-input cv-section__title"
        value={resume.titles?.[id] ?? ''}
        placeholder={DEFAULT_TITLES[lang][id]}
        onChange={(e) => setTitle(id, e.target.value)}
        aria-label={`Heading of ${DEFAULT_TITLES.en[id]}`}
        disabled={readOnly}
      />
    );
    if (id === 'summary') {
      return (
        <section key={id} className="cv-section" data-hidden={isHidden(resume, id) || undefined}>
          {sectionHead(id, title)}
          <textarea className="crm-input crm-textarea" rows={3} value={resume.basics.summary ?? ''} onChange={(e) => basics({ summary: e.target.value || undefined })} aria-label="Summary" placeholder="Two or three lines: who you are for the jobs you want." disabled={readOnly} />
        </section>
      );
    }
    const items = list(id);
    const fields = FIELDS[id];
    const compact = COMPACT.has(id);
    return (
      <section key={id} className="cv-section" data-hidden={isHidden(resume, id) || undefined}>
        {sectionHead(id, title)}
        <ol className={compact ? 'cv-rows' : 'cv-entries'}>
          {items.map((entry, at) => (
            <li key={String(entry.id)} className={compact ? 'cv-row' : 'cv-entry'}>
              {!compact && <p className="cv-entry__label">{entryLabel(id, entry)}</p>}
              <div className={compact ? 'cv-row__fields' : 'cv-entry__fields'} style={compact ? { gridTemplateColumns: `repeat(${fields.length}, minmax(0, 1fr))` } : undefined}>
                {fields.map((f) =>
                  compact ? (
                    <span key={f.key} className="cv-row__field">
                      <FieldInput field={f} value={entry[f.key]} hasStart={Boolean(entry.startDate)} onChange={(v) => setEntry(id, at, f.key, v)} />
                    </span>
                  ) : (
                    <label key={f.key} className="cv-field" data-wide={f.wide ? '' : undefined}>
                      <span className="crm-form__label">{f.label}</span>
                      <FieldInput field={f} value={entry[f.key]} hasStart={Boolean(entry.startDate)} onChange={(v) => setEntry(id, at, f.key, v)} />
                    </label>
                  ),
                )}
              </div>
              {!readOnly && (
                <span className="cv-entry__tools">
                  <button type="button" className="crm-icon-btn" onClick={() => moveEntry(id, at, -1)} disabled={at === 0} aria-label="Move up" title="Move up">
                    <ArrowUp size={12} />
                  </button>
                  <button type="button" className="crm-icon-btn" onClick={() => moveEntry(id, at, 1)} disabled={at === items.length - 1} aria-label="Move down" title="Move down">
                    <ArrowDown size={12} />
                  </button>
                  <button type="button" className="crm-icon-btn" onClick={() => setList(id, items.filter((_, i) => i !== at))} aria-label="Remove" title="Remove">
                    <Trash2 size={12} />
                  </button>
                </span>
              )}
            </li>
          ))}
        </ol>
        {compact && items.length > 0 && <p className="cv-section__columns">{fields.map((f) => f.label).join(' · ')}</p>}
        {!readOnly && (
          <button type="button" className="btn-modern-ghost cv-section__add" onClick={() => setList(id, [...items, blank(id)])}>
            <Plus size={12} /> Add {id === 'work' ? 'a job' : id === 'education' ? 'a school' : id === 'skills' ? 'a skill' : id === 'languages' ? 'a language' : 'one'}
          </button>
        )}
      </section>
    );
  };

  const ownSection = (id: string) => {
    const own = resume.own.find((o) => o.id === id)!;
    const setOwn = (patch: Partial<typeof own>) => change({ own: resume.own.map((o) => (o.id === id ? { ...o, ...patch } : o)) });
    return (
      <section key={id} className="cv-section" data-hidden={isHidden(resume, id) || undefined} data-own="">
        {sectionHead(
          id,
          <input className="crm-input cv-section__title" value={own.title} onChange={(e) => setOwn({ title: e.target.value })} aria-label="Heading of your own section" disabled={readOnly} />,
          !readOnly && (
            <button type="button" className="crm-icon-btn" onClick={() => change({ own: resume.own.filter((o) => o.id !== id), order: resume.order?.filter((x) => x !== id) })} aria-label={`Delete the section ${own.title}`} title="Delete the section">
              <Trash2 size={13} />
            </button>
          ),
        )}
        <LinesField value={own.items} onChange={(items) => setOwn({ items })} label={`${own.title}: one line each`} placeholder="One line each" rows={Math.min(8, Math.max(3, own.items.length + 1))} />
      </section>
    );
  };

  const profiles = (resume.basics.profiles ?? []).map((p) => p.url ?? '').filter(Boolean);
  const networkOf = (url: string) => (/linkedin/i.test(url) ? 'LinkedIn' : /github/i.test(url) ? 'GitHub' : /gitlab/i.test(url) ? 'GitLab' : /behance/i.test(url) ? 'Behance' : /dribbble/i.test(url) ? 'Dribbble' : /x\.com|twitter/i.test(url) ? 'X' : 'Website');

  return (
    <CrmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={readOnly ? cv.name : 'Your CV, in parts'}
      description={readOnly ? undefined : 'Each part is kept as it is here. The text matching, the CV check and the Career coach read is written from it when you save.'}
      width={900}
      readOnly={readOnly}
      footer={
        <>
          {check && (
            <span className="cv-editor__score">
              CV check <CvScore check={check} label />
            </span>
          )}
          <button type="button" className="btn-modern-ghost" onClick={() => setPreview((p) => !p)} aria-pressed={preview}>
            <FileText size={13} /> {preview ? 'Back to the parts' : 'See it as text'}
          </button>
          <button type="button" className="btn-modern-secondary" onClick={() => onOpenChange(false)}>
            {readOnly ? 'Close' : 'Cancel'}
          </button>
          {!readOnly && (
            <button type="button" className="btn-modern-primary" onClick={save} disabled={!name.trim()}>
              Save CV
            </button>
          )}
        </>
      }
    >
      <div className="cv-editor" data-wide="">
        {notice && (
          <div className="job-hint cv-editor__notice">
            <Sparkles size={15} aria-hidden="true" />
            <span>{notice}</span>
            {onAskCoach && (
              <button type="button" className="btn-modern-secondary" onClick={onAskCoach}>
                Ask the Career coach to split it
              </button>
            )}
          </div>
        )}

        <div className="cv-editor__top">
          <label className="cv-field">
            <span className="crm-form__label">Name of this CV</span>
            <input className="crm-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Customer success CV" disabled={readOnly} />
          </label>
          <label className="cv-field">
            <span className="crm-form__label">What it’s for</span>
            <input className="crm-input" value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="e.g. Product roles in the Nordics" disabled={readOnly} />
          </label>
          <label className="cv-field">
            <span className="crm-form__label">Written in</span>
            <select className="crm-input crm-select" value={lang} onChange={(e) => change({ language: e.target.value === 'en' ? undefined : e.target.value })} disabled={readOnly} aria-label="The language the CV is written in">
              {CV_LANGUAGES.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {cv.from && cvNames[cv.from] && <p className="job-note" style={{ margin: 0 }}>A variant of “{cvNames[cv.from]}”.</p>}

        {preview ? (
          <pre className="cv-editor__text" aria-label="The CV as text">
            {text}
          </pre>
        ) : (
          <>
            <section className="cv-section">
              <header className="cv-section__head">
                <h3 className="cv-section__fixed">You</h3>
              </header>
              <div className="cv-entry__fields">
                <label className="cv-field">
                  <span className="crm-form__label">Your name</span>
                  <input className="crm-input" value={resume.basics.name} onChange={(e) => basics({ name: e.target.value })} disabled={readOnly} />
                </label>
                <label className="cv-field">
                  <span className="crm-form__label">Headline</span>
                  <input className="crm-input" value={resume.basics.label ?? ''} onChange={(e) => basics({ label: e.target.value || undefined })} placeholder="Customer success manager" disabled={readOnly} />
                </label>
                <label className="cv-field">
                  <span className="crm-form__label">Email</span>
                  <input className="crm-input" type="email" value={resume.basics.email ?? ''} onChange={(e) => basics({ email: e.target.value || undefined })} disabled={readOnly} />
                </label>
                <label className="cv-field">
                  <span className="crm-form__label">Phone</span>
                  <input className="crm-input" type="tel" value={resume.basics.phone ?? ''} onChange={(e) => basics({ phone: e.target.value || undefined })} disabled={readOnly} />
                </label>
                <label className="cv-field">
                  <span className="crm-form__label">City</span>
                  <input className="crm-input" value={resume.basics.location?.city ?? ''} onChange={(e) => basics({ location: { ...resume.basics.location, city: e.target.value || undefined } })} disabled={readOnly} />
                </label>
                <label className="cv-field">
                  <span className="crm-form__label">Region or country</span>
                  <input className="crm-input" value={resume.basics.location?.region ?? ''} onChange={(e) => basics({ location: { ...resume.basics.location, region: e.target.value || undefined } })} disabled={readOnly} />
                </label>
                <label className="cv-field">
                  <span className="crm-form__label">Website</span>
                  <input className="crm-input" value={resume.basics.url ?? ''} onChange={(e) => basics({ url: e.target.value || undefined })} placeholder="https://" disabled={readOnly} />
                </label>
                <label className="cv-field">
                  <span className="crm-form__label">Profiles, one link per line</span>
                  <LinesField
                    value={profiles}
                    rows={2}
                    label="Profiles, one link per line"
                    placeholder="https://linkedin.com/in/…"
                    onChange={(urls) => basics({ profiles: urls.length ? urls.map((url) => ({ network: networkOf(url), url: /^https?:/i.test(url) ? url : `https://${url}` })) : undefined })}
                  />
                </label>
              </div>
            </section>

            {shown.map((id) => ((SECTION_IDS as string[]).includes(id) ? builtIn(id as CvSectionId) : ownSection(id)))}

            {!readOnly && (
              <div className="cv-editor__add">
                <span className="crm-form__label">Add a section</span>
                <span className="cv-editor__add-list">
                  {toAdd.map((id) => (
                    <button key={id} type="button" className="job-chip job-chip--small" onClick={() => setOpened(new Set([...opened, id]))}>
                      <Plus size={11} aria-hidden="true" /> {headingOf(resume, id)}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="job-chip job-chip--small"
                    onClick={() => {
                      const own = newOwnSection('My own section');
                      change({ own: [...resume.own, own] });
                    }}
                  >
                    <Plus size={11} aria-hidden="true" /> One of your own
                  </button>
                </span>
              </div>
            )}
          </>
        )}
      </div>
    </CrmDialog>
  );
};
