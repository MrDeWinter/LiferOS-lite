import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { compareTexts, type ComparePart } from '../../lib/worlds/compare';
import { BookMarked, BookOpen, Check, ChevronDown, Columns2, Eye, FileUp, GripVertical, History, Maximize, Minimize, MoreHorizontal, Music, Pause, Play, Plus, Repeat, Settings2, Trash2, Volume2, X } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { CrmDialog, DialogButtons, FormField, TextInput } from '../crm/forms';
import { SegmentedControl } from '../ui/SegmentedControl';
import { confirmAction } from '../../lib/confirm';
import { cursorColor } from '../../lib/collab/usePageRoom';
import { usePeople } from '../../lib/people';
import { noteChapterWords, noteWordsWritten } from '../../lib/temple/sources';
import { dateName } from '../../lib/worlds/calendar';
import { textOf } from '../../lib/worlds/backlinks';
import { mapId } from '../../lib/worlds/maps';
import { typeOf } from '../../lib/worlds/model';
import { findNames } from '../../lib/worlds/names';
import { openBeside, openBook, openStory, setWorldsNav, useWorldsNav } from '../../lib/worlds/nav';
import { changeChapter, changeStory, deleteWorldItem, putWorldFile, removeWorldFile, saveChapter, worldFileUrl } from '../../lib/worlds/store';
import type { OpenWorld } from '../../lib/worlds/useWorld';
import { useWorldRoom } from '../../lib/worlds/useWorldRoom';
import { localRoomsOn } from '../../lib/collab/transports';
import * as W from '../../lib/worlds/writing';
import { CardEditor } from './CardEditor';
import { DateBox } from './TimelineStage';
import { CardFace } from './WorldIcon';
import { ImportDialog, StoryCover, StorySettingsDialog, storyFont } from './WritingViews';

/**
 * Writing a story: its chapters on the left (dragged into order, "Chapter n" or their own label), the
 * chapter in the middle in a book-width column in the story's typeface, and on the right the cards the chapter names,
 * in the order they first appear, with its notes under them. A name clicked opens its card beside, over that list.
 * Each chapter has drafts (one being written, one readers see), each with a short history; a date on the world's
 * calendar; and a sound to write to. Focus (Shift+F) leaves only the page and its word count. In a shared world (or
 * with live editing switched on here) a chapter is written together live, everyone's cursor showing.
 */

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const ago = (iso: string) => {
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (mins < 2) return 'just now';
  if (mins < 60) return `${mins} minutes ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
};

export const StoryStage: React.FC<{ ow: OpenWorld; story: W.Story }> = ({ ow, story }) => {
  const nav = useWorldsNav();
  const { me, mode, client } = usePeople();
  const chapters = ow.chaptersOf(story.id);
  const heads = W.chapterHeads(chapters);
  const chapter = (nav.chapterId && chapters.find((c) => c.id === nav.chapterId)) || chapters[0];
  const [focus, setFocus] = useState(false);
  const [dialog, setDialog] = useState<null | 'story' | 'import' | 'history' | 'draft-name' | 'new-draft' | 'compare'>(null);
  const [problem, setProblem] = useState('');
  const [dragId, setDragId] = useState<string | null>(null);
  const [notesFor, setNotesFor] = useState<'chapter' | 'story'>('chapter');
  const frameRef = useRef<HTMLDivElement>(null);
  const font = storyFont(story);
  const words = W.storyWords(chapters);

  // Focus: only the page and its word count. Shift+F, and Escape to come back.
  useEffect(() => {
    const frame = frameRef.current?.closest('.world-frame');
    frame?.toggleAttribute('data-writing-focus', focus);
    document.documentElement.toggleAttribute('data-worlds-focus', focus);
    return () => {
      frame?.removeAttribute('data-writing-focus');
      document.documentElement.removeAttribute('data-worlds-focus');
    };
  }, [focus]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F' && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const t = e.target as HTMLElement | null;
        if (t?.closest('.world-editor') || !t || !/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) {
          if (t?.isContentEditable) return;
          e.preventDefault();
          setFocus((f) => !f);
        }
      }
      if (e.key === 'Escape' && focus && !document.querySelector('[role="dialog"][aria-modal="true"]')) setFocus(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focus]);

  // The chapter opened last stays the one shown.
  useEffect(() => {
    if (chapter && nav.chapterId !== chapter.id) setWorldsNav({ chapterId: chapter.id });
  }, [chapter?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const addChapter = async () => {
    try {
      const c = W.newChapter({ id: mapId('chapter'), worldId: ow.world.id, storyId: story.id, title: 'Untitled', by: me.id, at: new Date().toISOString() });
      await saveChapter(c);
      await changeStory(story.id, (s) => ({ ...s, chapterIds: [...W.chaptersOf(s, chapters).map((x) => x.id), c.id] }));
      openStory(story.id, c.id);
    } catch (e) {
      setProblem(errorText(e));
    }
  };
  /** Deletes a chapter (after asking), with its drafts, notes and sound; the story opens on the one next to it. */
  const deleteChapter = async (c: W.Chapter) => {
    const words = W.draftOf(c).words;
    const drafts = c.drafts.length;
    if (
      !(await confirmAction({
        title: `Delete “${c.title}”?`,
        description: `${heads.get(c.id)} goes for everyone in this world, with ${drafts === 1 ? 'its draft' : `its ${drafts} drafts`}${words ? ` (${words.toLocaleString()} words)` : ''}, its notes and its sound. Its cards stay.`,
        confirmLabel: 'Delete chapter',
      }))
    )
      return;
    const i = chapters.findIndex((x) => x.id === c.id);
    const next = chapters[i + 1] ?? chapters[i - 1];
    try {
      await changeStory(story.id, (s) => ({ ...s, chapterIds: s.chapterIds.filter((x) => x !== c.id) }));
      await deleteWorldItem(c.id);
      if (c.sound) void removeWorldFile(ow.world.id, c.sound.fileId);
      openStory(story.id, next?.id ?? null);
    } catch (e) {
      setProblem(errorText(e));
    }
  };
  const moveChapter = (id: string, beforeId: string | null) =>
    changeStory(story.id, (s) => {
      const order = chapters.map((c) => c.id).filter((x) => x !== id);
      const at = beforeId ? order.indexOf(beforeId) : order.length;
      order.splice(at < 0 ? order.length : at, 0, id);
      return { ...s, chapterIds: order };
    }).catch((e) => setProblem(errorText(e)));

  return (
    <div ref={frameRef} className="world-story" data-focus={focus ? '' : undefined} data-beside={nav.side.length ? '' : undefined}>
      <aside className="world-story__chapters" aria-label={`${story.name}’s chapters`}>
        <button type="button" className="world-story__book" onClick={() => setDialog('story')} title="The story: title, cover, typeface, timeline">
          <StoryCover story={story} hue={ow.world.hue} size={44} />
          <span>
            <strong>{story.name}</strong>
            <span className="t-footnote">
              {words.toLocaleString()} words · {W.readingTime(words)}
            </span>
          </span>
          <Settings2 size={13} className="world-story__bookgear" />
        </button>
        <ol className="world-story__list">
          {chapters.map((c) => (
            <li
              key={c.id}
              draggable={ow.canEdit}
              data-dragging={dragId === c.id ? '' : undefined}
              onDragStart={(e) => {
                setDragId(c.id);
                e.dataTransfer.setData('application/x-liferos-chapter', c.id);
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragEnd={() => setDragId(null)}
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes('application/x-liferos-chapter')) e.preventDefault();
              }}
              onDrop={(e) => {
                const id = e.dataTransfer.getData('application/x-liferos-chapter');
                if (id && id !== c.id) void moveChapter(id, c.id);
                setDragId(null);
              }}
            >
              <button
                type="button"
                className="world-story__chapter"
                aria-current={c.id === chapter?.id ? 'page' : undefined}
                onClick={() => openStory(story.id, c.id)}
                onKeyDown={(e) => {
                  if (ow.canEdit && (e.key === 'Delete' || (e.key === 'Backspace' && (e.metaKey || e.ctrlKey)))) {
                    e.preventDefault();
                    void deleteChapter(c);
                  }
                }}
                title={ow.canEdit ? 'Drag to move it; Delete to delete it' : undefined}
              >
                {ow.canEdit && <GripVertical size={12} className="world-story__grip" aria-hidden="true" />}
                <span style={{ minWidth: 0, flex: 1 }}>
                  <span className="world-story__head">{heads.get(c.id)}</span>
                  <span className="world-story__title">{c.title}</span>
                </span>
                <span className="t-footnote">{W.draftOf(c).words.toLocaleString()}</span>
              </button>
            </li>
          ))}
          {ow.canEdit && chapters.length > 1 && (
            <li
              className="world-story__dropend"
              onDragOver={(e) => e.dataTransfer.types.includes('application/x-liferos-chapter') && e.preventDefault()}
              onDrop={(e) => {
                const id = e.dataTransfer.getData('application/x-liferos-chapter');
                if (id) void moveChapter(id, null);
                setDragId(null);
              }}
            />
          )}
        </ol>
        <div className="world-story__listfoot world-story__listfoot--book">
          <button type="button" className="btn-modern-secondary" onClick={() => openBook(story.id)} title="Its pages, type and cover; the PDF, EPUB and Word files">
            <BookMarked size={13} /> Make it a book
          </button>
        </div>
        {ow.canEdit && (
          <div className="world-story__listfoot">
            <button type="button" className="btn-modern-ghost" onClick={() => void addChapter()}>
              <Plus size={13} /> Chapter
            </button>
            <button type="button" className="btn-modern-ghost" onClick={() => setDialog('import')} title="Bring writing in from a Word file, text or Markdown">
              <FileUp size={13} /> Bring in
            </button>
          </div>
        )}
      </aside>

      {chapter ? (
        <ChapterPage key={chapter.id} ow={ow} story={story} chapter={chapter} head={heads.get(chapter.id) ?? ''} font={font} focus={focus} onFocus={setFocus} me={me} online={mode === 'online' ? client : null} onProblem={setProblem} onDialog={setDialog} onDelete={() => void deleteChapter(chapter)} />
      ) : (
        <div className="world-story__page world-story__page--empty">
          <p className="t-callout muted">No chapters yet.</p>
          {ow.canEdit && (
            <button type="button" className="btn-modern-primary" onClick={() => void addChapter()}>
              <Plus size={14} /> The first chapter
            </button>
          )}
        </div>
      )}

      {chapter && !nav.side.length && (
        <aside className="world-story__aside" aria-label="In this chapter">
          <InThisChapter ow={ow} chapter={chapter} />
          <div className="world-story__notes">
            <SegmentedControl ariaLabel="Notes on" size="small" value={notesFor} onChange={setNotesFor} options={[{ value: 'chapter', label: `This chapter${chapter.notes.length ? ` · ${chapter.notes.filter((n) => !n.done).length}` : ''}` }, { value: 'story', label: `The story${story.notes.length ? ` · ${story.notes.filter((n) => !n.done).length}` : ''}` }]} />
            <Notes
              ow={ow}
              notes={notesFor === 'chapter' ? chapter.notes : story.notes}
              me={me}
              onChange={(change) =>
                (notesFor === 'chapter' ? changeChapter(chapter.id, (c) => ({ ...c, notes: change(c.notes) })) : changeStory(story.id, (s) => ({ ...s, notes: change(s.notes) }))).catch((e) => setProblem(errorText(e)))
              }
            />
          </div>
        </aside>
      )}

      {problem && (
        <div className="world-map__problem" role="alert" style={{ top: 12 }}>
          {problem}
          <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => setProblem('')}>
            <X size={12} />
          </button>
        </div>
      )}

      <StorySettingsDialog open={dialog === 'story'} onOpenChange={(o) => !o && setDialog(null)} ow={ow} story={story} />
      <ImportDialog open={dialog === 'import'} onOpenChange={(o) => !o && setDialog(null)} ow={ow} into={story} />
      {chapter && <DraftDialogs ow={ow} chapter={chapter} dialog={dialog} onClose={() => setDialog(null)} onProblem={setProblem} onDialog={setDialog} />}
    </div>
  );
};

// ---- The chapter's page ---------------------------------------------------------------------------------------------

const ChapterPage: React.FC<{
  ow: OpenWorld;
  story: W.Story;
  chapter: W.Chapter;
  head: string;
  font: string;
  focus: boolean;
  onFocus: (f: boolean) => void;
  me: { id: string; name: string };
  online: import('@supabase/supabase-js').SupabaseClient | null;
  onProblem: (p: string) => void;
  onDialog: (d: 'history' | 'draft-name' | 'new-draft' | 'compare') => void;
  onDelete: () => void;
}> = ({ ow, story, chapter, head, font, focus, onFocus, me, online, onProblem, onDialog, onDelete }) => {
  const draft = W.draftOf(chapter);
  const [title, setTitle] = useState(chapter.title);
  const [label, setLabel] = useState(chapter.label ?? '');
  const [whenOpen, setWhenOpen] = useState(false);
  useEffect(() => setTitle(chapter.title), [chapter.title]);
  useEffect(() => setLabel(chapter.label ?? ''), [chapter.label]);

  // The draft's text is saved a moment after the last keystroke, and at once when the chapter or draft is left.
  const waiting = useRef<{ html: string; timer: number } | null>(null);
  const flush = useCallback(() => {
    const w = waiting.current;
    if (!w) return;
    window.clearTimeout(w.timer);
    waiting.current = null;
    changeChapter(chapter.id, (c) => W.writeDraft(c, draft.id, w.html, new Date().toISOString())).catch((e) => onProblem(errorText(e)));
  }, [chapter.id, draft.id, onProblem]);
  useEffect(() => flush, [flush]);
  const later = (html: string) => {
    if (waiting.current) window.clearTimeout(waiting.current.timer);
    waiting.current = { html, timer: window.setTimeout(flush, 800) };
  };
  const set = (change: (c: W.Chapter) => W.Chapter) => changeChapter(chapter.id, change).catch((e) => onProblem(errorText(e)));

  // Written together: in a shared world online (the world's room), or between windows here when that's switched on.
  const shared = mode(ow, online);
  const room = useWorldRoom({ worldId: ow.world.id, roomKey: `${chapter.id}:${draft.id}`, enabled: shared && ow.canEdit, user: { id: me.id, name: me.name.split(' ')[0] || me.name, color: cursorColor(me.id) }, client: online });
  const live = room.state === 'ready' && room.room ? { room: room.room, user: { name: me.name.split(' ')[0] || me.name, color: cursorColor(me.id) } } : null;

  return (
    <main className="world-story__page" style={{ ['--world-story-font' as string]: font }}>
      <div className="world-story__bar">
        <DropdownMenu>
          <DropdownMenuTrigger render={<button type="button" className="btn-modern-secondary world-story__draftbtn" aria-label={`Draft: ${draft.name}`} />}>
            {draft.name}
            {chapter.readerDraftId === draft.id && <Eye size={12} aria-label="Readers see this draft" />}
            <ChevronDown size={12} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Drafts of this chapter</DropdownMenuLabel>
              {chapter.drafts.map((d) => (
                <DropdownMenuItem key={d.id} onClick={() => set((c) => ({ ...c, draftId: d.id }))}>
                  {d.id === draft.id ? <Check size={13} /> : <span style={{ width: 13 }} />}
                  <span style={{ flex: 1 }}>{d.name}</span>
                  <span className="menu-item__sub">
                    {d.words.toLocaleString()} words{chapter.readerDraftId === d.id ? ' · readers see it' : ''}
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
            {ow.canEdit && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => onDialog('new-draft')}>
                  <Plus size={13} /> A new draft…
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onDialog('draft-name')}>Rename “{draft.name}”…</DropdownMenuItem>
                {chapter.readerDraftId !== draft.id && (
                  <DropdownMenuItem onClick={() => set((c) => ({ ...c, readerDraftId: draft.id }))}>
                    <Eye size={13} /> Readers see this draft
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={() => onDialog('history')}>
                  <History size={13} /> Earlier versions of this draft…
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onDialog('compare')}>
                  <Columns2 size={13} /> Compare versions side by side…
                </DropdownMenuItem>
                {chapter.drafts.length > 1 && (
                  <DropdownMenuItem
                    onClick={async () => {
                      if (!(await confirmAction({ title: `Delete ${draft.name}?`, description: 'This draft and its earlier versions go. The chapter’s other drafts stay.', confirmLabel: 'Delete draft' }))) return;
                      void set((c) => W.removeDraft(c, draft.id));
                    }}
                  >
                    <Trash2 size={13} /> Delete this draft…
                  </DropdownMenuItem>
                )}
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        <span className="world-story__words" aria-live="polite">
          {draft.words.toLocaleString()} {draft.words === 1 ? 'word' : 'words'}
        </span>
        <span style={{ flex: 1 }} />
        {room.state === 'ready' && (
          <span className="live-pill" data-here={room.peers.length ? '' : undefined} title={room.peers.length ? 'Written together: what you each type shows in the other’s window.' : 'Anyone who opens this chapter now writes it together with you.'}>
            <span className="live-pill__dot" aria-hidden="true" />
            Live{room.peers.length ? ` · ${room.peers.map((p) => p.user.name).join(', ')}` : ''}
          </span>
        )}
        {room.state === 'unavailable' && <span className="t-footnote" title="The online setup for writing together hasn’t been run yet (Settings → Online setup), or the connection dropped. Changes still reach the others as they’re saved.">Not live yet</span>}
        <button type="button" className="btn-modern-ghost world-story__when" onClick={() => setWhenOpen((o) => !o)} aria-expanded={whenOpen} title="When it happens, in the world’s calendar">
          {chapter.when ? dateName(ow.calendar, chapter.when) : 'When?'}
        </button>
        <SoundButton ow={ow} chapter={chapter} editable={ow.canEdit} onProblem={onProblem} />
        <button type="button" className="icon-btn" aria-label={focus ? 'Leave focus' : 'Focus'} title={focus ? 'Leave focus (Esc)' : 'Focus (Shift+F)'} onClick={() => onFocus(!focus)}>
          {focus ? <Minimize size={14} /> : <Maximize size={14} />}
        </button>
        {ow.canEdit && (
          <DropdownMenu>
            <DropdownMenuTrigger render={<button type="button" className="icon-btn" aria-label="More for this chapter" />}>
              <MoreHorizontal size={14} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuGroup>
                <DropdownMenuLabel>{head}: {chapter.title}</DropdownMenuLabel>
                <DropdownMenuItem onClick={onDelete}>
                  <Trash2 size={13} /> Delete this chapter…
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {whenOpen && (
        <div className="world-story__whenbox">
          <DateBox cal={ow.calendar} value={chapter.when ?? { y: 0 }} label="Happens" onChange={(when) => void set((c) => ({ ...c, when }))} />
          {chapter.when && (
            <button type="button" className="btn-modern-ghost" onClick={() => void set((c) => ({ ...c, when: undefined }))}>
              No date
            </button>
          )}
          <span className="t-footnote">{story.timelineId && ow.timelinesById.get(story.timelineId) ? `A beat on ${ow.timelinesById.get(story.timelineId)!.name}.` : 'Choose a timeline in the story’s settings to see its chapters there.'}</span>
        </div>
      )}
      <div className="world-story__scroll">
        <div className="world-story__column">
          <input
            className="world-story__label"
            aria-label="Its label in place of a number (Prologue)"
            placeholder={head}
            value={label}
            readOnly={!ow.canEdit}
            maxLength={W.WRITING_LIMITS.label}
            onChange={(e) => setLabel(e.target.value)}
            onBlur={() => label.trim() !== (chapter.label ?? '') && void set((c) => ({ ...c, label: label.trim() || undefined }))}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            title="Write “Prologue” or “Interlude” to take it out of the count"
          />
          <input
            className="world-story__chaptertitle"
            aria-label="Chapter title"
            value={title}
            readOnly={!ow.canEdit}
            maxLength={W.WRITING_LIMITS.name}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => title.trim() && title.trim() !== chapter.title ? void set((c) => ({ ...c, title: title.trim() })) : setTitle(chapter.title)}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
          {shared && room.state === 'joining' ? (
            <p className="t-footnote">Opening the chapter for writing together…</p>
          ) : (
            <CardEditor
              key={`${chapter.id}:${draft.id}`}
              open={ow}
              card={{ id: `${chapter.id}:${draft.id}`, html: draft.html, unlinked: chapter.unlinked }}
              className="world-story__text"
              placeholder="Begin. Names in this world link by themselves; select words for a note or a new card."
              live={live}
              bookStyles
              onChange={later}
              onUnlinkName={(n) => n.trim() && void set((c) => ({ ...c, unlinked: [...(c.unlinked ?? []), n.trim()] }))}
              onNote={(quote) => void set((c) => ({ ...c, notes: [...c.notes, { id: mapId('note'), text: 'A note', quote, createdAt: new Date().toISOString(), by: me.id, byName: me.name }] }))}
              onWords={(added) => {
                noteWordsWritten(`chapter:${chapter.id}`, chapter.title, added);
                if (added > 0) noteChapterWords(chapter.id, chapter.title, W.draftOf(chapter).words + added);
              }}
            />
          )}
        </div>
      </div>
      {focus && (
        <div className="world-story__focuscount">
          {draft.words.toLocaleString()} words
          <button type="button" className="btn-modern-ghost" onClick={() => onFocus(false)} title="Leave focus (Esc)">
            <Minimize size={12} /> Leave focus
          </button>
        </div>
      )}
    </main>
  );
};

function mode(ow: OpenWorld, online: unknown): boolean {
  return online ? ow.world.members.length > 0 : localRoomsOn();
}

// ---- The cards this chapter names ---------------------------------------------------------------------------------

const InThisChapter: React.FC<{ ow: OpenWorld; chapter: W.Chapter }> = ({ ow, chapter }) => {
  const html = W.draftOf(chapter).html;
  const ids = useMemo(() => {
    const t = textOf(html);
    const plain = new Set((chapter.unlinked ?? []).map((n) => n.toLowerCase()));
    const found = findNames(t.unlinked, ow.index).filter((m) => !plain.has(m.text.toLowerCase()));
    const linked = t.linked.map((id) => ({ cardId: id, at: Math.round((Math.max(0, html.indexOf(`data-card="${id}"`)) / Math.max(1, html.length)) * t.text.length) }));
    return W.cardsInOrder(found, linked).filter((id) => ow.byId.has(id));
  }, [html, ow.index, ow.byId, chapter.unlinked]);
  return (
    <div className="world-story__cards">
      <h2 className="world-section__title">In this chapter</h2>
      {ids.length ? (
        ids.map((id) => {
          const c = ow.byId.get(id)!;
          const type = typeOf(ow.world, c.typeId);
          return (
            <button key={id} type="button" className="world-carry" onClick={() => openBeside(id)}>
              <CardFace card={c} type={type} size={30} />
              <span>
                <span className="t-headline" style={{ display: 'block' }}>{c.name}</span>
                <span className="t-subheadline">{type?.name}</span>
              </span>
            </button>
          );
        })
      ) : (
        <p className="t-subheadline" style={{ margin: 0 }}>The world’s cards this chapter names gather here as you write them.</p>
      )}
    </div>
  );
};

// ---- Notes ----------------------------------------------------------------------------------------------------------

const Notes: React.FC<{ ow: OpenWorld; notes: W.WritingNote[]; me: { id: string; name: string }; onChange: (change: (n: W.WritingNote[]) => W.WritingNote[]) => void }> = ({ ow, notes, me, onChange }) => {
  const [text, setText] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const open = notes.filter((n) => !n.done);
  const done = notes.filter((n) => n.done);
  return (
    <div className="world-story__notelist">
      {[...open, ...done].map((n) => (
        <div key={n.id} className="world-note" data-done={n.done ? '' : undefined}>
          {n.quote && <blockquote>{n.quote}</blockquote>}
          {editing === n.id ? (
            <textarea
              className="crm-input crm-textarea"
              autoFocus
              rows={3}
              value={draft}
              aria-label="The note"
              onChange={(e) => setDraft(e.target.value)}
              onBlur={() => {
                if (draft.trim()) onChange((list) => list.map((x) => (x.id === n.id ? { ...x, text: draft.trim() } : x)));
                setEditing(null);
              }}
            />
          ) : (
            <p onClick={() => ow.canEdit && (setEditing(n.id), setDraft(n.text))} title={ow.canEdit ? 'Click to change it' : undefined}>
              {n.text}
            </p>
          )}
          <div className="world-note__foot">
            <span className="t-footnote">
              {n.byName ?? ''} · {ago(n.createdAt)}
            </span>
            {ow.canEdit && (
              <>
                <button type="button" className="icon-btn" aria-label={n.done ? 'Not done' : 'Done'} title={n.done ? 'Not done' : 'Done'} onClick={() => onChange((list) => list.map((x) => (x.id === n.id ? { ...x, done: !x.done || undefined } : x)))}>
                  <Check size={12} />
                </button>
                <button type="button" className="icon-btn" aria-label="Delete the note" onClick={() => onChange((list) => list.filter((x) => x.id !== n.id))}>
                  <Trash2 size={12} />
                </button>
              </>
            )}
          </div>
        </div>
      ))}
      {!notes.length && <p className="t-subheadline" style={{ margin: 0 }}>Select words in the chapter and choose Note, or write one here.</p>}
      {ow.canEdit && (
        <form
          className="world-note__add"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            onChange((list) => [...list, { id: mapId('note'), text: text.trim(), createdAt: new Date().toISOString(), by: me.id, byName: me.name }]);
            setText('');
          }}
        >
          <textarea className="crm-input crm-textarea" rows={2} placeholder="A note" aria-label="A new note" value={text} maxLength={W.WRITING_LIMITS.note} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && (e.currentTarget.form as HTMLFormElement).requestSubmit()} />
          <button type="submit" className="btn-modern-secondary" disabled={!text.trim()}>
            Add
          </button>
        </form>
      )}
    </div>
  );
};

// ---- A sound to write to ----------------------------------------------------------------------------------------------

const SoundButton: React.FC<{ ow: OpenWorld; chapter: W.Chapter; editable: boolean; onProblem: (p: string) => void }> = ({ ow, chapter, editable, onProblem }) => {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const sound = chapter.sound;
  useEffect(() => {
    return () => {
      audio.current?.pause();
      audio.current = null;
    };
  }, [sound?.fileId]);
  useEffect(() => {
    if (!audio.current || !sound) return;
    audio.current.loop = sound.loop;
    audio.current.volume = sound.volume;
  }, [sound?.loop, sound?.volume]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = async () => {
    if (!sound) return;
    if (playing) {
      audio.current?.pause();
      setPlaying(false);
      return;
    }
    if (!audio.current) {
      const url = await worldFileUrl(ow.world.id, sound.fileId);
      if (!url) return onProblem('That sound hasn’t reached this device yet.');
      const a = new Audio(url);
      a.loop = sound.loop;
      a.volume = sound.volume;
      a.onended = () => setPlaying(false);
      audio.current = a;
    }
    try {
      await audio.current.play();
      setPlaying(true);
    } catch {
      onProblem('The sound couldn’t be played here.');
    }
  };
  const pick = (
    <input
      ref={input}
      type="file"
      accept="audio/*"
      hidden
      aria-label="A sound for this chapter"
      onChange={async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        try {
          const fileId = await putWorldFile(ow.world.id, file);
          const old = chapter.sound?.fileId;
          await changeChapter(chapter.id, (c) => ({ ...c, sound: { fileId, name: file.name.replace(/\.[a-z0-9]+$/i, ''), type: file.type || 'audio/mpeg', loop: true, volume: 0.5 } }));
          if (old) void removeWorldFile(ow.world.id, old);
        } catch (err) {
          onProblem(errorText(err));
        }
      }}
    />
  );
  if (!sound) {
    return editable ? (
      <>
        <button type="button" className="icon-btn" aria-label="A sound to write to" title="A sound to write to (rain, a tavern, the sea)" onClick={() => input.current?.click()}>
          <Music size={14} />
        </button>
        {pick}
      </>
    ) : null;
  }
  return (
    <DropdownMenu>
      <span className="world-story__sound">
        <button type="button" className="icon-btn" aria-label={playing ? `Pause ${sound.name}` : `Play ${sound.name}`} title={sound.name} onClick={() => void toggle()}>
          {playing ? <Pause size={14} /> : <Play size={14} />}
        </button>
        <DropdownMenuTrigger render={<button type="button" className="icon-btn" aria-label="The sound’s settings" />}>
          <Volume2 size={13} />
        </DropdownMenuTrigger>
      </span>
      <DropdownMenuContent align="end">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{sound.name}</DropdownMenuLabel>
          {editable && (
            <>
              <DropdownMenuItem onClick={() => void changeChapter(chapter.id, (c) => ({ ...c, sound: c.sound && { ...c.sound, loop: !c.sound.loop } }))}>
                <Repeat size={13} /> {sound.loop ? 'Plays round and round' : 'Plays once'}
              </DropdownMenuItem>
              {[0.25, 0.5, 0.8].map((v) => (
                <DropdownMenuItem key={v} onClick={() => void changeChapter(chapter.id, (c) => ({ ...c, sound: c.sound && { ...c.sound, volume: v } }))}>
                  {Math.abs(sound.volume - v) < 0.05 ? '✓ ' : ''}
                  {v === 0.25 ? 'Quiet' : v === 0.5 ? 'Softly' : 'Loud'}
                </DropdownMenuItem>
              ))}
              <DropdownMenuItem onClick={() => input.current?.click()}>Another sound…</DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  audio.current?.pause();
                  setPlaying(false);
                  const id = sound.fileId;
                  void changeChapter(chapter.id, (c) => ({ ...c, sound: undefined })).then(() => removeWorldFile(ow.world.id, id));
                }}
              >
                <Trash2 size={13} /> No sound
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuGroup>
      </DropdownMenuContent>
      {pick}
    </DropdownMenu>
  );
};

// ---- Drafts: a new one, renaming, earlier versions --------------------------------------------------------------------

const DraftDialogs: React.FC<{ ow: OpenWorld; chapter: W.Chapter; dialog: string | null; onClose: () => void; onProblem: (p: string) => void; onDialog?: (d: 'compare') => void }> = ({ ow, chapter, dialog, onClose, onProblem, onDialog }) => {
  const draft = W.draftOf(chapter);
  const [name, setName] = useState('');
  const [from, setFrom] = useState<'copy' | 'empty'>('copy');
  const [looking, setLooking] = useState<W.DraftSnapshot | null>(null);
  useEffect(() => {
    if (dialog === 'draft-name') setName(draft.name);
    if (dialog === 'new-draft') {
      setName(`Draft ${chapter.drafts.length + 1}`);
      setFrom('copy');
    }
    if (dialog === 'history') setLooking(null);
  }, [dialog]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (change: (c: W.Chapter) => W.Chapter) => changeChapter(chapter.id, change).catch((e) => onProblem(errorText(e)));
  return (
    <>
      <CrmDialog
        open={dialog === 'new-draft'}
        onOpenChange={(o) => !o && onClose()}
        title="A new draft"
        description="The chapter’s other drafts stay as they are; you can go back to any of them."
        width={440}
        onSubmit={() => {
          void set((c) => W.addDraft(c, { id: mapId('draft'), name, from: from === 'copy' ? draft.id : undefined, at: new Date().toISOString() }));
          onClose();
        }}
        footer={<DialogButtons onCancel={onClose} submitLabel="Make it" />}
      >
        <FormField label="Name" wide>
          <TextInput autoFocus value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </FormField>
        <FormField label="Starts" wide>
          <SegmentedControl ariaLabel="Starts" size="small" value={from} onChange={setFrom} options={[{ value: 'copy', label: `As a copy of “${draft.name}”` }, { value: 'empty', label: 'Empty' }]} />
        </FormField>
      </CrmDialog>
      <CrmDialog
        open={dialog === 'draft-name'}
        onOpenChange={(o) => !o && onClose()}
        title="Rename the draft"
        width={420}
        onSubmit={() => {
          if (name.trim()) void set((c) => ({ ...c, drafts: c.drafts.map((d) => (d.id === draft.id ? { ...d, name: name.trim() } : d)) }));
          onClose();
        }}
        footer={<DialogButtons onCancel={onClose} submitLabel="Rename" disabled={!name.trim()} />}
      >
        <FormField label="Name" wide>
          <TextInput autoFocus value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </FormField>
      </CrmDialog>
      <CrmDialog
        open={dialog === 'history'}
        onOpenChange={(o) => !o && onClose()}
        title={`Earlier versions of “${draft.name}”`}
        description="Kept as you write, one every ten minutes or so, the last eight. Restoring one puts what the draft says now among them."
        width={760}
        footer={<button type="button" className="btn-modern-secondary" onClick={onClose}>Close</button>}
      >
        <div className="world-history" data-wide="">
          <div className="world-history__list">
            {draft.history.length ? (
              draft.history.map((h) => (
                <button key={h.at} type="button" className="world-history__row" aria-pressed={looking?.at === h.at} onClick={() => setLooking(h)}>
                  <strong>{ago(h.at)}</strong>
                  <span className="t-footnote">{h.words.toLocaleString()} words</span>
                </button>
              ))
            ) : (
              <p className="t-subheadline">Nothing earlier yet: versions are kept as the draft changes over time.</p>
            )}
          </div>
          <div className="world-history__look">
            {looking ? (
              <>
                <div className="world-history__text" style={{ fontFamily: 'var(--world-story-font, Georgia, serif)' }} dangerouslySetInnerHTML={{ __html: sanitize(looking.html) }} />
                <div className="world-history__acts">
                  {ow.canEdit && (
                    <button
                      type="button"
                      className="btn-modern-primary"
                      onClick={() => {
                        void set((c) => W.restoreDraft(c, draft.id, looking.at, new Date().toISOString()));
                        onClose();
                      }}
                    >
                      <BookOpen size={13} /> Put this back
                    </button>
                  )}
                  {onDialog && (
                    <button
                      type="button"
                      className="btn-modern-secondary"
                      onClick={() => {
                        compareStart.current = `${draft.id}@${looking.at}`;
                        onDialog('compare');
                      }}
                    >
                      <Columns2 size={13} /> Compare with now
                    </button>
                  )}
                </div>
              </>
            ) : (
              <p className="t-subheadline">Choose one to read it.</p>
            )}
          </div>
        </div>
      </CrmDialog>
      <CompareDialog open={dialog === 'compare'} chapter={chapter} onClose={onClose} />
    </>
  );
};

/** Where the compare dialog starts on its left, when opened from an earlier version (`<draft>@<when>`). */
const compareStart = { current: '' };

/**
 * Two versions of a chapter side by side: any of its drafts as it is now, or any of their earlier versions,
 * each paragraph against the one it became, words taken out struck on the left and words put in marked on the right.
 */
const CompareDialog: React.FC<{ open: boolean; chapter: W.Chapter; onClose: () => void }> = ({ open, chapter, onClose }) => {
  const versions = useMemo(
    () =>
      chapter.drafts.flatMap((d) => [
        { key: `${d.id}@now`, label: `${d.name}, as it is now`, html: d.html, words: d.words },
        ...d.history.map((h) => ({ key: `${d.id}@${h.at}`, label: `${d.name}, ${ago(h.at)}`, html: h.html, words: h.words })),
      ]),
    [chapter],
  );
  const draft = W.draftOf(chapter);
  const [left, setLeft] = useState('');
  const [right, setRight] = useState('');
  useEffect(() => {
    if (!open) return;
    const now = `${draft.id}@now`;
    const earlier = draft.history[0] ? `${draft.id}@${draft.history[0].at}` : versions.find((v) => v.key !== now)?.key ?? now;
    setLeft(compareStart.current && versions.some((v) => v.key === compareStart.current) ? compareStart.current : earlier);
    setRight(now);
    compareStart.current = '';
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const a = versions.find((v) => v.key === left);
  const b = versions.find((v) => v.key === right);
  const result = useMemo(() => (open && a && b ? compareTexts(a.html, b.html) : null), [open, a, b]);
  const pick = (value: string, onChange: (v: string) => void, label: string) => (
    <select className="world-plain-select" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {chapter.drafts.map((d) => (
        <optgroup key={d.id} label={d.name}>
          {versions
            .filter((v) => v.key.startsWith(`${d.id}@`))
            .map((v) => (
              <option key={v.key} value={v.key}>
                {v.label}
              </option>
            ))}
        </optgroup>
      ))}
    </select>
  );
  const part = (p: ComparePart, i: number) => (p.mark ? <mark key={i} data-mark={p.mark}>{p.text}</mark> : <React.Fragment key={i}>{p.text}</React.Fragment>);
  const line = (parts: ComparePart[]) => parts.flatMap((p, i) => (i ? [' ', part(p, i)] : [part(p, i)]));
  return (
    <CrmDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={`Compare versions of “${chapter.title || 'this chapter'}”`}
      description="Any draft as it is now, or one of its earlier versions, against another: words taken out are struck on the left, words put in marked on the right."
      width={1080}
      footer={<button type="button" className="btn-modern-secondary" onClick={onClose}>Close</button>}
    >
      <div className="world-compare" data-wide="">
        <div className="world-compare__picks">
          {pick(left, setLeft, 'The version on the left')}
          <span className="t-footnote">against</span>
          {pick(right, setRight, 'The version on the right')}
        </div>
        {result && (
          <p className="t-footnote world-compare__sum" role="status">
            {left === right
              ? 'The same version on both sides.'
              : !result.gone && !result.added
                ? 'Word for word the same.'
                : `${result.gone.toLocaleString()} ${result.gone === 1 ? 'word' : 'words'} taken out, ${result.added.toLocaleString()} put in; ${result.same.toLocaleString()} ${result.same === 1 ? 'paragraph' : 'paragraphs'} the same.`}
          </p>
        )}
        <div className="world-compare__rows" style={{ fontFamily: 'var(--world-story-font, Georgia, serif)' }}>
          {result?.rows.map((r, i) => (
            <div key={i} className="world-compare__row" data-kind={r.kind}>
              <p className="world-compare__side">{r.left ? line(r.left) : null}</p>
              <p className="world-compare__side">{r.right ? line(r.right) : null}</p>
            </div>
          ))}
          {result && !result.rows.length && <p className="t-subheadline">Both are empty.</p>}
        </div>
      </div>
    </CrmDialog>
  );
};

/** An earlier version shown to read: its text only, nothing that runs. */
function sanitize(html: string): string {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  doc.querySelectorAll('script, style, iframe, object, embed').forEach((n) => n.remove());
  doc.querySelectorAll('*').forEach((el) => {
    for (const a of [...el.attributes]) if (/^on/i.test(a.name) || /javascript:/i.test(a.value)) el.removeAttribute(a.name);
  });
  return doc.body.innerHTML;
}

