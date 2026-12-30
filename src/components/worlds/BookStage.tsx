import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, BookMarked, Download, FileText, ImagePlus, Trash2, X } from 'lucide-react';
import { SegmentedControl } from '../ui/SegmentedControl';
import { mapPicture } from '../../lib/images';
import { bookDocx, bookEpub, bookHtml, bookPdfDirect, downloadBookPdf, draftFor, frontCover, saveBlob, type BookInput } from '../../lib/worlds/book';
import { openStory } from '../../lib/worlds/nav';
import { changeStory, putWorldFile, removeWorldFile } from '../../lib/worlds/store';
import type { OpenWorld } from '../../lib/worlds/useWorld';
import * as W from '../../lib/worlds/writing';
import { Book3D } from './Book3D';

/**
 * Making a story into a book: on the left how it's made (the page size and margins, the type, how
 * paragraphs and scene breaks look, drop caps and small capitals, the title page, dedication, rights and contents,
 * running heads and page numbers, which drafts go in) and its jacket (hardcover, paperback or paper cover; one
 * picture across back, spine and front, moved and zoomed, or a colour and texture), the book turning in 3D above it;
 * on the right the pages as they'll look; at the top the PDF, EPUB and Word files.
 */

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const SWATCHES = ['#2E3B4E', '#5B2A2A', '#2F4A3A', '#1F1A14', '#6B4E2E', '#3E2F5B', '#E8DFC8', '#B33A3A'];

export const BookStage: React.FC<{ ow: OpenWorld; story: W.Story }> = ({ ow, story }) => {
  const chapters = ow.chaptersOf(story.id);
  const [book, setBook] = useState<W.BookSettings>(story.book ?? { ...W.DEFAULT_BOOK, author: '' });
  const [jacket, setJacket] = useState<W.BookJacket>(story.jacket ?? W.DEFAULT_JACKET);
  const [busy, setBusy] = useState<null | 'pdf' | 'epub' | 'word' | 'picture'>(null);
  const [said, setSaid] = useState('');
  const [problem, setProblem] = useState('');
  const pictureInput = useRef<HTMLInputElement>(null);

  // Saved a moment after a change, from what's stored then.
  const timer = useRef<number | undefined>(undefined);
  const save = (next: { book?: W.BookSettings; jacket?: W.BookJacket }) => {
    if (next.book) setBook(next.book);
    if (next.jacket) setJacket(next.jacket);
    window.clearTimeout(timer.current);
    const b = next.book ?? book;
    const j = next.jacket ?? jacket;
    timer.current = window.setTimeout(() => {
      if (!ow.canEdit) return;
      void changeStory(story.id, (s) => ({ ...s, book: b, jacket: j })).catch((e) => setProblem(errorText(e)));
    }, 500);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const setB = <K extends keyof W.BookSettings>(key: K, value: W.BookSettings[K]) => save({ book: { ...book, [key]: value } });
  const setJ = <K extends keyof W.BookJacket>(key: K, value: W.BookJacket[K]) => save({ jacket: { ...jacket, [key]: value } });

  const shown: W.Story = { ...story, book, jacket };
  const input: BookInput = { story: shown, chapters, book };
  const words = chapters.reduce((s, c) => s + draftFor(c, book).words, 0);
  const pages = W.pagesFor(words, book);
  const ideal = W.jacketPixels(book, jacket, pages);

  // The pages as they'll look, drawn again a moment after a change.
  const [preview, setPreview] = useState('');
  const shownKey = JSON.stringify([book, story.name, story.font, chapters.map((c) => [c.id, c.title, c.label, draftFor(c, book).updatedAt])]);
  useEffect(() => {
    const t = window.setTimeout(() => setPreview(bookHtml(input, { forPrint: false })), 250);
    return () => window.clearTimeout(t);
  }, [shownKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (what: 'pdf' | 'epub' | 'word') => {
    setBusy(what);
    setProblem('');
    setSaid('');
    try {
      if (what === 'pdf') {
        const how = await downloadBookPdf(input);
        setSaid(how === 'saved' ? 'The PDF is in your downloads.' : 'Choose “Save as PDF” in the print window. (The desktop app makes it directly, with page numbers in the contents.)');
      } else if (what === 'epub') {
        const cover = await frontCover(input, ow.world.id, ow.world.hue);
        saveBlob(await bookEpub(input, cover), story.name, 'epub');
        setSaid('The EPUB is in your downloads: it opens in Apple Books, Kobo and other e-readers.');
      } else {
        saveBlob(await bookDocx(input), story.name, 'docx');
        setSaid('The Word file is in your downloads. Its paragraph styles (Book Text, Chapter Title, Scene Break, Letter…) map into a typesetting app; Word fills in the contents when it opens.');
      }
    } catch (e) {
      setProblem(errorText(e));
    }
    setBusy(null);
  };

  const pickPicture = async (file: File | undefined) => {
    if (!file) return;
    setBusy('picture');
    setProblem('');
    try {
      const pic = await mapPicture(file, 7200, 60_000);
      const fileId = await putWorldFile(ow.world.id, pic.blob);
      const old = jacket.picture?.fileId;
      save({ jacket: { ...jacket, picture: { fileId, width: pic.width, height: pic.height, type: pic.blob.type }, zoom: 1, x: 0, y: 0 } });
      if (old) void removeWorldFile(ow.world.id, old);
    } catch (e) {
      setProblem(errorText(e));
    }
    setBusy(null);
  };

  const trims = useMemo(() => Object.entries(W.TRIMS) as [W.Trim, (typeof W.TRIMS)[W.Trim]][], []);

  return (
    <div className="world-bookstage">
      <aside className="world-bookstage__settings" aria-label="How the book is made">
        <button type="button" className="btn-modern-ghost" onClick={() => openStory(story.id)}>
          <ArrowLeft size={13} /> Back to writing
        </button>
        <div className="world-bookstage__turn">
          <Book3D story={shown} words={words} worldId={ow.world.id} hue={ow.world.hue} width={150} />
          <span className="t-footnote">
            About {pages} pages · {words.toLocaleString()} words
          </span>
        </div>

        <fieldset className="world-bookstage__group" disabled={!ow.canEdit}>
          <legend>The cover</legend>
          <SegmentedControl ariaLabel="The book" size="small" value={jacket.kind} onChange={(kind) => setJ('kind', kind)} options={[{ value: 'hardcover', label: 'Hardcover' }, { value: 'paperback', label: 'Paperback' }, { value: 'paper', label: 'Paper cover' }]} />
          <div className="world-map__row">
            <button type="button" className="btn-modern-secondary" disabled={busy === 'picture'} onClick={() => pictureInput.current?.click()}>
              <ImagePlus size={13} /> {busy === 'picture' ? 'Bringing it in…' : jacket.picture ? 'Another picture' : 'A picture across it all'}
            </button>
            {jacket.picture && (
              <button
                type="button"
                className="icon-btn"
                aria-label="No picture"
                onClick={() => {
                  const old = jacket.picture!.fileId;
                  const { picture: _gone, ...rest } = jacket;
                  save({ jacket: rest as W.BookJacket });
                  void removeWorldFile(ow.world.id, old);
                }}
              >
                <Trash2 size={13} />
              </button>
            )}
            <input ref={pictureInput} type="file" accept="image/*" hidden aria-label="The jacket’s picture" onChange={(e) => void pickPicture(e.target.files?.[0] ?? undefined).finally(() => (e.target.value = ''))} />
          </div>
          <p className="t-footnote" style={{ margin: 0 }}>
            One picture across the back, spine and front. For print it wants {ideal.width.toLocaleString()} × {ideal.height.toLocaleString()} px (300 dots an inch){jacket.picture && jacket.picture.width < ideal.width * 0.7 ? `; yours is ${jacket.picture.width.toLocaleString()} px across, which prints soft` : ''}.
          </p>
          {jacket.picture ? (
            <>
              <Slider label="Zoom" value={jacket.zoom} min={1} max={3} step={0.05} onChange={(v) => setJ('zoom', v)} />
              <Slider label="Across" value={jacket.x} min={-1} max={1} step={0.02} onChange={(v) => setJ('x', v)} />
              <Slider label="Up, down" value={jacket.y} min={-1} max={1} step={0.02} onChange={(v) => setJ('y', v)} />
            </>
          ) : (
            <>
              <div className="world-map__field">
                <span>Colour</span>
                <div className="world-map__swatches" role="radiogroup" aria-label="The jacket’s colour">
                  {SWATCHES.map((c) => (
                    <button key={c} type="button" role="radio" aria-checked={jacket.color === c} aria-label={c} className="world-map__swatch" style={{ background: c }} onClick={() => setJ('color', c)} />
                  ))}
                  <label className="world-map__swatch world-map__swatch--own" title="Your own colour">
                    <input type="color" value={jacket.color} aria-label="Your own colour" onChange={(e) => setJ('color', e.target.value.toUpperCase())} />
                  </label>
                </div>
              </div>
              <label className="world-map__field">
                <span>Texture</span>
                <select className="world-plain-select" value={jacket.texture} onChange={(e) => setJ('texture', e.target.value as W.JacketTexture)}>
                  <option value="none">Smooth</option>
                  <option value="linen">Linen</option>
                  <option value="cloth">Cloth</option>
                  <option value="leather">Leather</option>
                  <option value="paper">Paper</option>
                </select>
              </label>
            </>
          )}
          <Check label="Title and author on the front and spine" value={jacket.lettering} onChange={(v) => setJ('lettering', v)} />
        </fieldset>

        <fieldset className="world-bookstage__group" disabled={!ow.canEdit}>
          <legend>Pages</legend>
          <label className="world-map__field">
            <span>Size</span>
            <select className="world-plain-select" value={book.trim} onChange={(e) => setB('trim', e.target.value as W.Trim)}>
              {trims.map(([k, t]) => (
                <option key={k} value={k}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <div className="world-map__field">
            <span>Margins</span>
            <SegmentedControl ariaLabel="Margins" size="small" value={book.margins} onChange={(v) => setB('margins', v)} options={[{ value: 'narrow', label: 'Narrow' }, { value: 'normal', label: 'Normal' }, { value: 'wide', label: 'Wide' }]} />
          </div>
          <Check label="Chapters start on a right-hand page" value={book.chaptersOnRight} onChange={(v) => setB('chaptersOnRight', v)} />
          <Check label="Page numbers" value={book.pageNumbers} onChange={(v) => setB('pageNumbers', v)} />
          <Check label="Running heads (the title and the chapter at the top)" value={book.runningHeads} onChange={(v) => setB('runningHeads', v)} />
        </fieldset>

        <fieldset className="world-bookstage__group" disabled={!ow.canEdit}>
          <legend>Text</legend>
          <Slider label="Size" value={book.fontSize} min={8} max={16} step={0.5} unit="pt" onChange={(v) => setB('fontSize', v)} />
          <Slider label="Line" value={book.lineHeight} min={1.1} max={2} step={0.05} onChange={(v) => setB('lineHeight', v)} />
          <div className="world-map__field">
            <span>Paragraphs</span>
            <SegmentedControl ariaLabel="Paragraphs" size="small" value={book.paragraphs} onChange={(v) => setB('paragraphs', v)} options={[{ value: 'indented', label: 'Indented' }, { value: 'spaced', label: 'Spaced' }]} />
          </div>
          <Check label="A drop cap opens each chapter" value={book.dropCaps} onChange={(v) => setB('dropCaps', v)} />
          <Check label="Its first line in small capitals" value={book.smallCaps} onChange={(v) => setB('smallCaps', v)} />
          <label className="world-map__field">
            <span>Scene breaks</span>
            <select className="world-plain-select" value={book.sceneBreak} onChange={(e) => setB('sceneBreak', e.target.value as W.SceneBreak)}>
              <option value="stars">* * *</option>
              <option value="asterism">⁂</option>
              <option value="fleuron">❧</option>
              <option value="dash">—</option>
              <option value="line">A short line</option>
              <option value="space">A blank line</option>
            </select>
          </label>
          <p className="t-footnote" style={{ margin: 0 }}>A scene break is a line on its own of * * *, # or ~ (or a horizontal line) in a chapter. Select a passage and choose Set apart to make it a letter, a text message, an email, verse or centred.</p>
          <div className="world-map__field">
            <span>Drafts</span>
            <SegmentedControl ariaLabel="Which drafts" size="small" value={book.draft} onChange={(v) => setB('draft', v)} options={[{ value: 'readers', label: 'Readers’ drafts' }, { value: 'writing', label: 'The ones being written' }]} />
          </div>
        </fieldset>

        <fieldset className="world-bookstage__group" disabled={!ow.canEdit}>
          <legend>Before the story</legend>
          <Check label="A title page" value={book.titlePage} onChange={(v) => setB('titlePage', v)} />
          <TextField label="Author" value={book.author} placeholder="The name on the cover" onChange={(v) => setB('author', v)} />
          <TextField label="Subtitle" value={book.subtitle ?? ''} placeholder="Book one of the Salt Coast" onChange={(v) => setB('subtitle', v || undefined)} />
          <TextField label="Dedication" value={book.dedication ?? ''} placeholder="For…" multiline onChange={(v) => setB('dedication', v || undefined)} />
          <TextField label="Rights" value={book.rights ?? ''} placeholder={`© ${new Date().getFullYear()} ${book.author || 'the author'}. All rights reserved.`} multiline onChange={(v) => setB('rights', v || undefined)} />
          <Check label="A contents page" value={book.contents} onChange={(v) => setB('contents', v)} />
        </fieldset>
      </aside>

      <main className="world-bookstage__main">
        <div className="world-bookstage__bar">
          <BookMarked size={15} aria-hidden="true" />
          <strong>{story.name}</strong>
          <span className="t-footnote">{chapters.length} {chapters.length === 1 ? 'chapter' : 'chapters'}</span>
          <span style={{ flex: 1 }} />
          <button type="button" className="btn-modern-primary" disabled={!!busy || !chapters.length} onClick={() => void run('pdf')} title={bookPdfDirect() ? 'A PDF typeset for print' : 'Through the print window: Save as PDF'}>
            <Download size={13} /> {busy === 'pdf' ? 'Typesetting…' : 'PDF'}
          </button>
          <button type="button" className="btn-modern-secondary" disabled={!!busy || !chapters.length} onClick={() => void run('epub')}>
            <Download size={13} /> {busy === 'epub' ? 'Making it…' : 'EPUB'}
          </button>
          <button type="button" className="btn-modern-secondary" disabled={!!busy || !chapters.length} onClick={() => void run('word')}>
            <FileText size={13} /> {busy === 'word' ? 'Making it…' : 'Word'}
          </button>
        </div>
        {(said || problem) && (
          <div className={problem ? 'world-map__problem world-bookstage__note' : 'world-bookstage__note world-banner'} role={problem ? 'alert' : 'status'}>
            <span>{problem || said}</span>
            <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => (setSaid(''), setProblem(''))}>
              <X size={12} />
            </button>
          </div>
        )}
        <iframe className="world-bookstage__preview" title="The book’s pages" sandbox="" srcDoc={preview} />
        <p className="t-footnote world-bookstage__hint">The pages as they’ll look; the PDF breaks them into pages of {W.TRIMS[book.trim].name.toLowerCase()} with the page numbers and running heads.</p>
      </main>
    </div>
  );
};

const Check: React.FC<{ label: string; value: boolean; onChange: (v: boolean) => void }> = ({ label, value, onChange }) => (
  <label className="world-bookstage__check">
    <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
    <span>{label}</span>
  </label>
);

const Slider: React.FC<{ label: string; value: number; min: number; max: number; step: number; unit?: string; onChange: (v: number) => void }> = ({ label, value, min, max, step, unit, onChange }) => (
  <label className="world-map__field">
    <span>{label}</span>
    <input type="range" min={min} max={max} step={step} value={value} aria-label={label} onChange={(e) => onChange(Number(e.target.value))} />
    <span className="t-footnote" style={{ minWidth: 38, textAlign: 'right' }}>
      {Number.isInteger(value) ? value : value.toFixed(2).replace(/0$/, '')}
      {unit ?? ''}
    </span>
  </label>
);

const TextField: React.FC<{ label: string; value: string; placeholder?: string; multiline?: boolean; onChange: (v: string) => void }> = ({ label, value, placeholder, multiline, onChange }) => {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const done = () => draft !== value && onChange(draft.trim());
  return (
    <label className="world-bookstage__text">
      <span>{label}</span>
      {multiline ? (
        <textarea className="crm-input crm-textarea" rows={2} value={draft} placeholder={placeholder} onChange={(e) => setDraft(e.target.value)} onBlur={done} />
      ) : (
        <input className="crm-input" value={draft} placeholder={placeholder} onChange={(e) => setDraft(e.target.value)} onBlur={done} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
      )}
    </label>
  );
};
