import React, { useEffect, useRef, useState } from 'react';
import { WritingGoals } from './WritingGoals';
import { BookOpen, FileUp, ImagePlus, Plus, Trash2 } from 'lucide-react';
import { CrmDialog, DialogButtons, FormField, TextArea, TextInput } from '../crm/forms';
import { usePeople } from '../../lib/people';
import { confirmAction } from '../../lib/confirm';
import { coverPicture, imageToDataUrl } from '../../lib/images';
import { FONTSHARE_FONTS } from '../../data/fontshareFonts';
import { fontStack, loadFont } from '../../lib/fonts';
import { mapId } from '../../lib/worlds/maps';
import { openStory, setWorldsNav } from '../../lib/worlds/nav';
import { deleteStory, saveChapter, saveStory } from '../../lib/worlds/store';
import * as W from '../../lib/worlds/writing';
import type { OpenWorld } from '../../lib/worlds/useWorld';
import { Book3D } from './Book3D';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A story's typeface as CSS (one of the three built in, or a Fontshare font loaded on demand). */
export function storyFont(story: Pick<W.Story, 'font'> | undefined): string {
  const f = story?.font ?? 'book';
  if (W.BUILTIN_FONTS[f]) return W.BUILTIN_FONTS[f].stack;
  loadFont(f);
  return fontStack(f) ?? W.BUILTIN_FONTS.book!.stack;
}

/** A story's cover: its picture, or its name set on the world's colour. */
export const StoryCover: React.FC<{ story: W.Story; hue: number; size?: number }> = ({ story, hue, size = 120 }) => (
  <span className="world-cover-book" style={{ width: size, height: size * 1.5, ['--world-hue' as string]: String(hue), fontFamily: storyFont(story) }} aria-hidden="true">
    {story.cover ? <img src={story.cover} alt="" /> : <span className="world-cover-book__name" style={{ fontSize: Math.max(10, size / 8) }}>{story.name}</span>}
  </span>
);

/** The world's stories on a shelf. */
export const StoriesView: React.FC<{ ow: OpenWorld }> = ({ ow }) => {
  const [making, setMaking] = useState(false);
  const [importing, setImporting] = useState(false);
  return (
    <div className="world-pad">
      {!ow.stories.length ? (
        <section className="world-firststeps">
          <h2 className="world-section__title">Writing</h2>
          <WritingGoals />
          <div className="world-emptymap surface-card">
            <BookOpen size={22} aria-hidden="true" />
            <strong>Start writing</strong>
            <span className="t-subheadline">A story in this world, chapter by chapter. The world’s names link by themselves as you write, the cards a chapter names gather beside it, and each chapter keeps its drafts.</span>
            <div className="world-map__row">
              <button type="button" className="btn-modern-primary" disabled={!ow.canEdit} onClick={() => setMaking(true)}>
                <Plus size={14} /> New story
              </button>
              <button type="button" className="btn-modern-secondary" disabled={!ow.canEdit} onClick={() => setImporting(true)}>
                <FileUp size={14} /> Bring in a manuscript
              </button>
            </div>
          </div>
        </section>
      ) : (
        <>
          <WritingGoals />
          <div className="world-history__head">
            <span className="t-subheadline">{ow.stories.length === 1 ? 'One story' : `${ow.stories.length} stories`}</span>
            {ow.canEdit && (
              <button type="button" className="btn-modern-ghost" onClick={() => setImporting(true)}>
                <FileUp size={13} /> Bring in a manuscript
              </button>
            )}
          </div>
          <div className="world-shelf">
            {ow.stories.map((s) => {
              const chapters = ow.chaptersOf(s.id);
              const words = W.storyWords(chapters);
              return (
                <button key={s.id} type="button" className="world-shelf__book" onClick={() => openStory(s.id)}>
                  {s.jacket ? <Book3D story={s} words={words} worldId={ow.world.id} hue={ow.world.hue} width={118} /> : <StoryCover story={s} hue={ow.world.hue} size={132} />}
                  <strong>{s.name}</strong>
                  <span className="t-footnote">
                    {chapters.length} {chapters.length === 1 ? 'chapter' : 'chapters'} · {words.toLocaleString()} {words === 1 ? 'word' : 'words'}
                  </span>
                </button>
              );
            })}
            {ow.canEdit && (
              <button type="button" className="world-shelf__book world-shelf__book--new" onClick={() => setMaking(true)}>
                <span className="world-cover-book world-cover-book--new" style={{ width: 132, height: 198 }}>
                  <Plus size={20} />
                </span>
                <strong>New story</strong>
              </button>
            )}
          </div>
        </>
      )}
      <NewStoryDialog open={making} onOpenChange={setMaking} ow={ow} />
      <ImportDialog open={importing} onOpenChange={setImporting} ow={ow} />
    </div>
  );
};

const NewStoryDialog: React.FC<{ open: boolean; onOpenChange: (o: boolean) => void; ow: OpenWorld }> = ({ open, onOpenChange, ow }) => {
  const { me } = usePeople();
  const [name, setName] = useState('');
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (open) {
      setName('');
      setProblem('');
    }
  }, [open]);
  return (
    <CrmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="New story"
      width={440}
      onSubmit={async () => {
        if (!name.trim()) return;
        try {
          const at = new Date().toISOString();
          const story = W.newStory({ id: mapId('story'), worldId: ow.world.id, name: name.trim(), by: me.id, at });
          const first = W.newChapter({ id: mapId('chapter'), worldId: ow.world.id, storyId: story.id, title: 'The beginning', by: me.id, at });
          await saveChapter(first);
          await saveStory({ ...story, chapterIds: [first.id] });
          onOpenChange(false);
          openStory(story.id, first.id);
        } catch (e) {
          setProblem(errorText(e));
        }
      }}
      footer={<DialogButtons onCancel={() => onOpenChange(false)} submitLabel="Start writing" disabled={!name.trim()} />}
    >
      <FormField label="Its title" wide>
        <TextInput autoFocus value={name} maxLength={W.WRITING_LIMITS.name} placeholder="The Salt Road" onChange={(e) => setName(e.target.value)} />
      </FormField>
      {problem && <p className="world-problem">{problem}</p>}
    </CrmDialog>
  );
};

/**
 * A manuscript brought in: a Word file (its headings and pictures come across), or plain text or Markdown, cut into
 * chapters at its biggest headings (or at lines like "Chapter 3" and "Prologue"). Shown first, chapter by chapter,
 * then made a new story or added to the end of one.
 */
export const ImportDialog: React.FC<{ open: boolean; onOpenChange: (o: boolean) => void; ow: OpenWorld; into?: W.Story }> = ({ open, onOpenChange, ow, into }) => {
  const { me } = usePeople();
  const [parts, setParts] = useState<W.ManuscriptChapter[] | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) {
      setParts(null);
      setName('');
      setProblem('');
      setBusy(false);
    }
  }, [open]);
  const read = async (file: File | undefined) => {
    if (!file) return;
    setProblem('');
    setBusy(true);
    try {
      let source: string;
      if (/\.docx$/i.test(file.name)) {
        const { pageFromDocx } = await import('../../lib/pageFiles');
        source = (await pageFromDocx(await file.arrayBuffer(), file.name, imageToDataUrl)).html;
      } else if (/\.html?$/i.test(file.name)) source = await file.text();
      else if (/\.(txt|md|markdown)$/i.test(file.name) || file.type.startsWith('text/')) source = W.textToHtml(await file.text());
      else throw new Error('LiferOS reads Word (.docx), plain text, Markdown and web pages. Save an RTF or a Pages file as Word first.');
      const found = W.splitManuscript(source);
      if (!found.length) throw new Error('There’s no writing in that file.');
      setParts(found);
      if (!name) setName(file.name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').trim());
    } catch (e) {
      setProblem(errorText(e));
    }
    setBusy(false);
  };
  const total = parts?.reduce((s, p) => s + W.wordsIn(p.html), 0) ?? 0;
  return (
    <CrmDialog
      open={open}
      onOpenChange={(o) => !busy && onOpenChange(o)}
      title={into ? `Bring writing into ${into.name}` : 'Bring in a manuscript'}
      description="A Word file, plain text or Markdown, cut into chapters at its headings (or at lines like “Chapter 3” and “Prologue”). Check the chapters before they come in."
      width={620}
      onSubmit={async () => {
        if (!parts?.length || (!into && !name.trim())) return;
        setBusy(true);
        try {
          const at = new Date().toISOString();
          const story = into ?? W.newStory({ id: mapId('story'), worldId: ow.world.id, name: name.trim(), by: me.id, at });
          const ids: string[] = [];
          for (const p of parts) {
            const c = W.newChapter({ id: mapId('chapter'), worldId: ow.world.id, storyId: story.id, title: p.title, label: p.label, html: p.html, by: me.id, at });
            await saveChapter(c);
            ids.push(c.id);
          }
          await saveStory({ ...story, chapterIds: [...story.chapterIds, ...ids] });
          onOpenChange(false);
          openStory(story.id, ids[0]);
        } catch (e) {
          setProblem(errorText(e));
          setBusy(false);
        }
      }}
      footer={<DialogButtons onCancel={() => onOpenChange(false)} submitLabel={busy ? 'Working…' : parts ? `Bring in ${parts.length} ${parts.length === 1 ? 'chapter' : 'chapters'}` : 'Bring it in'} disabled={busy || !parts?.length || (!into && !name.trim())} />}
    >
      <div className="world-mapdrop" onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()} onDrop={(e) => { e.preventDefault(); void read(e.dataTransfer.files[0]); }}>
        <span className="t-subheadline">{busy ? 'Reading it…' : 'Drop the manuscript here, or'}</span>
        <button type="button" className="btn-modern-secondary" onClick={() => input.current?.click()} disabled={busy}>
          <FileUp size={13} /> Choose a file
        </button>
        <input ref={input} type="file" accept=".docx,.txt,.md,.markdown,.html,.htm,text/plain" hidden aria-label="The manuscript" onChange={(e) => void read(e.target.files?.[0])} />
      </div>
      {!into && parts && (
        <FormField label="The story’s title" wide>
          <TextInput value={name} maxLength={W.WRITING_LIMITS.name} onChange={(e) => setName(e.target.value)} />
        </FormField>
      )}
      {parts && (
        <div className="world-import__list" data-wide="">
          <div className="t-footnote">{parts.length} {parts.length === 1 ? 'chapter' : 'chapters'}, {total.toLocaleString()} words</div>
          {parts.map((p, i) => (
            <div key={i} className="world-import__row">
              <span className="t-subheadline">{p.label ?? `#${parts.slice(0, i + 1).filter((x) => !x.label).length}`}</span>
              <strong>{p.title}</strong>
              <span className="t-footnote">{W.wordsIn(p.html).toLocaleString()} words</span>
            </div>
          ))}
        </div>
      )}
      {problem && <p className="world-problem">{problem}</p>}
    </CrmDialog>
  );
};

/** A story's title, blurb, cover, typeface, the timeline its dated chapters show on, and deleting it. */
export const StorySettingsDialog: React.FC<{ open: boolean; onOpenChange: (o: boolean) => void; ow: OpenWorld; story: W.Story }> = ({ open, onOpenChange, ow, story }) => {
  const [draft, setDraft] = useState(story);
  const [problem, setProblem] = useState('');
  const coverInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) {
      setDraft(story);
      setProblem('');
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const fonts = [...Object.entries(W.BUILTIN_FONTS).map(([slug, f]) => ({ slug, name: f.name })), ...FONTSHARE_FONTS.filter((f) => f.group === 'Serif' || f.group === 'Sans').map((f) => ({ slug: f.slug, name: f.name }))];
  return (
    <CrmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="The story"
      width={580}
      readOnly={!ow.canEdit}
      onSubmit={async () => {
        if (!draft.name.trim()) return;
        try {
          await saveStory({ ...draft, name: draft.name.trim() });
          onOpenChange(false);
        } catch (e) {
          setProblem(errorText(e));
        }
      }}
      footer={ow.canEdit ? <DialogButtons onCancel={() => onOpenChange(false)} submitLabel="Save" disabled={!draft.name.trim()} /> : <button type="button" className="btn-modern-secondary" onClick={() => onOpenChange(false)}>Close</button>}
    >
      <div className="world-story__settings" data-wide="">
        <div className="world-story__coverpick">
          <StoryCover story={draft} hue={ow.world.hue} size={110} />
          {ow.canEdit && (
            <div className="world-map__row">
              <button type="button" className="btn-modern-secondary" onClick={() => coverInput.current?.click()}>
                <ImagePlus size={13} /> {draft.cover ? 'Change' : 'A cover'}
              </button>
              {draft.cover && (
                <button type="button" className="icon-btn" aria-label="Take the cover away" onClick={() => setDraft({ ...draft, cover: undefined })}>
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          )}
          <input
            ref={coverInput}
            type="file"
            accept="image/*"
            hidden
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              try {
                setDraft({ ...draft, cover: await coverPicture(file, W.WRITING_LIMITS.cover) });
              } catch (err) {
                setProblem(errorText(err));
              }
            }}
          />
        </div>
        <div className="crm-form" style={{ flex: 1 }}>
          <FormField label="Title" wide>
            <TextInput value={draft.name} maxLength={W.WRITING_LIMITS.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </FormField>
          <FormField label="What it’s about" wide>
            <TextArea value={draft.blurb ?? ''} maxLength={W.WRITING_LIMITS.blurb} rows={3} onChange={(e) => setDraft({ ...draft, blurb: e.target.value || undefined })} />
          </FormField>
          <FormField label="Its typeface" wide>
            <select className="crm-input crm-select" value={draft.font ?? 'book'} onChange={(e) => setDraft({ ...draft, font: e.target.value })} style={{ fontFamily: storyFont({ font: draft.font }) }}>
              {fonts.map((f) => (
                <option key={f.slug} value={f.slug}>
                  {f.name}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Dated chapters show on" wide hint="Give a chapter a date in the world’s calendar and it shows as a beat in this story’s own lane.">
            <select className="crm-input crm-select" value={draft.timelineId ?? ''} onChange={(e) => setDraft({ ...draft, timelineId: e.target.value || undefined })}>
              <option value="">No timeline</option>
              {ow.timelines.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </FormField>
        </div>
      </div>
      {ow.canEdit && (
        <div data-wide="" style={{ gridColumn: '1 / -1' }}>
          <button
            type="button"
            className="btn-modern-ghost"
            onClick={async () => {
              if (!(await confirmAction({ title: `Delete ${story.name}?`, description: 'The story and all its chapters, drafts and notes go, for everyone in this world. Its cards stay.', confirmLabel: 'Delete story' }))) return;
              await deleteStory(story.id).catch((e) => setProblem(errorText(e)));
              onOpenChange(false);
              setWorldsNav({ view: 'stories', storyId: null, chapterId: null });
            }}
          >
            <Trash2 size={13} /> Delete this story…
          </button>
        </div>
      )}
      {problem && <p className="world-problem">{problem}</p>}
    </CrmDialog>
  );
};
