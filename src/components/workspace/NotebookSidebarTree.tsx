import React, { useEffect, useState, type CSSProperties } from 'react';
import {
  Plus,
  Search,
  X,
  FolderPlus,
  Folder,
  ChevronRight,
  ArrowUp,
  ArrowDown,
  Pencil,
  Trash2,
  FileText,
  Table,
  Presentation,
  MoreHorizontal,
  Smile,
  Copy,
  Download,
  Users
} from 'lucide-react';
import { Chapter, DocumentNote, Notebook } from '../../types';
import { createNewDocument } from '../../lib/documents';
import { chapterOf, moveByOne, moveNextTo, newChapter, orderedNotebooks } from '../../lib/notebooks';
import { caseDocument, isCase, newCase } from '../../lib/osint/cases';
import { openOrDownload } from '../../lib/openFile';
import { openInvestigation } from './InvestigateDialog';
import { confirmAction } from '../../lib/confirm';
import { usePeople } from '../../lib/people';
import { pageAccess, removePageWording } from '../../lib/pageAccess';
import { shortName } from '../../lib/kanbanPartners';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '../ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { IconChoiceGrid } from './IconChoiceGrid';
import { FullName } from './FullName';
import { MoveToNotebook } from './MoveToNotebook';
import '../BranchedMenu.css';
import { clickOnEnter } from '../../lib/press';

interface NotebookSidebarTreeProps {
  documents: DocumentNote[];
  notebooks: Notebook[];
  activeDocId: string | undefined;
  onSelectDoc: (docId: string) => void;
  onAddDoc: (doc: DocumentNote) => void;
  onDeleteDoc: (docId: string) => void;
  onAddNotebook: (notebook: Notebook) => void;
  onUpdateNotebook: (notebookId: string, patch: Partial<Omit<Notebook, 'id'>>) => void;
  onDeleteNotebook: (notebookId: string) => void;
  /** Puts a page in a notebook (and one of its chapters), or, with no notebook, in Unfiled. */
  onMoveDoc: (docId: string, notebookId: string | undefined, chapterId?: string) => void;
  /** The person's own order of their notebooks, as ids. */
  onReorderNotebooks: (orderedIds: string[]) => void;
  /** Takes a chapter out of a notebook; its pages stay in the notebook. */
  onDeleteChapter: (notebookId: string, chapterId: string) => void;
  /** Why pages couldn't be opened from the account (LiferOS keeps trying): said in place of an empty list. */
  problem?: string | null;
  color?: string;
  accentColor?: string;
  lineColor?: string;
}

const NOTEBOOK_ICONS = ['📓', '🏛️', '🌐', '🧪', '💼', '🎯', '📚', '🛰️'];

/** What the sidebar's tree draws inside a notebook: its chapters (folded or open) and the pages. */
type Row =
  | { kind: 'chapter'; notebook: Notebook; chapter: Chapter; count: number; open: boolean }
  | { kind: 'page'; doc: DocumentNote; depth: 0 | 1 };

const PAGE_TYPE = 'application/x-liferos-page';
const NOTEBOOK_TYPE = 'application/x-liferos-notebook';

// Mirrors BranchedMenu's own row geometry so the notebook tree draws the
// identical curved-branch look with the same CSS custom properties.
const ROW_HEIGHT = 36;
const PAD = 6;
const TRUNK = 14;
const RADIUS = 10;
const INDENT = 40;
// A page inside a chapter hangs one step further out than a page loose in the notebook.
const CHAPTER_STEP = 16;

const rowY = (k: number) => PAD + k * ROW_HEIGHT + ROW_HEIGHT / 2;
const branchPath = (k: number, r: number, endX: number) =>
  `M ${TRUNK} ${rowY(k) - r} A ${r} ${r} 0 0 0 ${TRUNK + r} ${rowY(k)} H ${endX}`;
const reachPath = (k: number, r: number, endX: number) =>
  `M ${TRUNK} 0 V ${rowY(k) - r} A ${r} ${r} 0 0 0 ${TRUNK + r} ${rowY(k)} H ${endX}`;
const pathLength = (k: number, r: number, endX: number) =>
  rowY(k) - r + (Math.PI * r) / 2 + (endX - TRUNK - r);

export const NotebookSidebarTree: React.FC<NotebookSidebarTreeProps> = ({
  documents,
  notebooks,
  activeDocId,
  onSelectDoc,
  onAddDoc,
  onDeleteDoc,
  onAddNotebook,
  onUpdateNotebook,
  onDeleteNotebook,
  onMoveDoc,
  onReorderNotebooks,
  onDeleteChapter,
  problem,
  color = '#c4c9c1',
  accentColor = '#95e8a5',
  lineColor = '#3f3f46'
}) => {
  const { me, mode, people } = usePeople();
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  // Notebooks and chapters start folded, so the list stays short: the person opens the one they want.
  const [openNotebooks, setOpenNotebooks] = useState<Record<string, boolean>>({});
  const [openChapters, setOpenChapters] = useState<Record<string, boolean>>({});
  const searching = search.trim() !== '';
  const chapterKey = (notebookId: string, chapterId: string) => `${notebookId}/${chapterId}`;

  const closeSearch = () => {
    setSearchOpen(false);
    setSearch('');
  };
  const [renamingNotebookId, setRenamingNotebookId] = useState<string | null>(null);
  const [renamingChapter, setRenamingChapter] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  // Which notebook's ⋯ menu / icon picker is open (right-click opens the menu too), and which chapter's menu.
  const [menuNotebookId, setMenuNotebookId] = useState<string | null>(null);
  const [menuChapter, setMenuChapter] = useState<string | null>(null);
  const [iconPickerNotebookId, setIconPickerNotebookId] = useState<string | null>(null);
  // A page being dragged onto a notebook, a chapter or Unfiled, and which one it's over.
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);
  // A notebook being dragged to another place in the list, and the line showing where it would go.
  const [draggingNotebook, setDraggingNotebook] = useState<string | null>(null);
  const [notebookDrop, setNotebookDrop] = useState<{ id: string; side: 'before' | 'after' } | null>(null);

  // A page opened from anywhere (a click, search, ⌘K, an AI app) shows where it is: its notebook and chapter open.
  const activeDoc = documents.find((d) => d.id === activeDocId);
  const activeNotebook = activeDoc?.notebookId ? notebooks.find((n) => n.id === activeDoc.notebookId) : undefined;
  const activeChapter = activeDoc ? chapterOf(activeDoc, activeNotebook)?.id : undefined;
  useEffect(() => {
    if (!activeNotebook) return;
    setOpenNotebooks((prev) => (prev[activeNotebook.id] ? prev : { ...prev, [activeNotebook.id]: true }));
    if (activeChapter) setOpenChapters((prev) => (prev[chapterKey(activeNotebook.id, activeChapter)] ? prev : { ...prev, [chapterKey(activeNotebook.id, activeChapter)]: true }));
  }, [activeDocId, activeNotebook?.id, activeChapter]); // eslint-disable-line react-hooks/exhaustive-deps

  const filteredDocs = documents.filter(d => d.title.toLowerCase().includes(search.toLowerCase()));

  const notebookIds = new Set(notebooks.map(n => n.id));
  const docsByNotebook = new Map<string, DocumentNote[]>();
  const unfiledDocs: DocumentNote[] = [];
  // Pages are shared one at a time and notebooks stay their owner's, so a page someone
  // shared with you sits under who shared it rather than in Unfiled.
  const sharedByOwner = new Map<string, DocumentNote[]>();
  for (const doc of filteredDocs) {
    if (doc.ownerId && pageAccess(doc, me.id, mode) !== 'owner') {
      sharedByOwner.set(doc.ownerId, [...(sharedByOwner.get(doc.ownerId) ?? []), doc]);
    } else if (doc.notebookId && notebookIds.has(doc.notebookId)) {
      const list = docsByNotebook.get(doc.notebookId) || [];
      list.push(doc);
      docsByNotebook.set(doc.notebookId, list);
    } else {
      unfiledDocs.push(doc);
    }
  }

  const toggleNotebook = (id: string) => {
    setOpenNotebooks(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleChapter = (notebookId: string, chapterId: string) => {
    const key = chapterKey(notebookId, chapterId);
    setOpenChapters(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const handleNewPage = (notebookId?: string, kind: 'doc' | 'sheet' | 'slides' = 'doc', chapterId?: string) => {
    const doc = createNewDocument(kind, notebookId, chapterId);
    onAddDoc(doc);
    onSelectDoc(doc.id);
  };

  // Chapters are kept in the notebook itself, in the order they're shown.
  const handleNewChapter = (nb: Notebook) => {
    const chapter = newChapter();
    onUpdateNotebook(nb.id, { chapters: [...(nb.chapters ?? []), chapter] });
    setOpenNotebooks(prev => ({ ...prev, [nb.id]: true }));
    setRenamingChapter(chapterKey(nb.id, chapter.id));
    setRenameDraft(chapter.name);
  };

  const startRenameChapter = (nb: Notebook, chapter: Chapter) => {
    setRenamingChapter(chapterKey(nb.id, chapter.id));
    setRenameDraft(chapter.name);
  };

  const commitRenameChapter = (nb: Notebook, chapter: Chapter) => {
    const name = renameDraft.trim();
    if (renamingChapter === chapterKey(nb.id, chapter.id) && name && name !== chapter.name) {
      onUpdateNotebook(nb.id, { chapters: (nb.chapters ?? []).map(c => (c.id === chapter.id ? { ...c, name } : c)) });
    }
    setRenamingChapter(null);
  };

  const moveChapter = (nb: Notebook, chapter: Chapter, step: -1 | 1) => {
    const chapters = nb.chapters ?? [];
    const order = moveByOne(chapters.map(c => c.id), chapter.id, step);
    onUpdateNotebook(nb.id, { chapters: order.map(id => chapters.find(c => c.id === id)!) });
  };

  const handleDeleteChapter = async (nb: Notebook, chapter: Chapter) => {
    const count = documents.filter(d => d.notebookId === nb.id && d.chapterId === chapter.id).length;
    const confirmed = await confirmAction({
      title: `Delete the chapter "${chapter.name}"?`,
      description: count > 0
        ? `Its ${count} page${count === 1 ? '' : 's'} won't be deleted — ${count === 1 ? 'it stays' : 'they stay'} in ${nb.name}, outside any chapter.`
        : 'This chapter is empty.',
      confirmLabel: 'Delete Chapter'
    });
    if (confirmed) onDeleteChapter(nb.id, chapter.id);
  };

  // An investigation: a notebook with Sources, Findings and Timeline, a summary page and a log. Named at once.
  const handleNewCase = () => {
    const { notebook, pages } = newCase('');
    onAddNotebook(notebook);
    // Pages are added on top, so the summary goes in last.
    [...pages].reverse().forEach(onAddDoc);
    setOpenNotebooks(prev => ({ ...prev, [notebook.id]: true }));
    setRenamingNotebookId(notebook.id);
    setRenameDraft(notebook.name);
    onSelectDoc(pages[0].id);
  };

  // The whole case as one Markdown document.
  const handleExportCase = (nb: Notebook) => {
    const name = nb.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'investigation';
    openOrDownload(new Blob([caseDocument(nb, documents)], { type: 'text/markdown' }), 'text/markdown', `${name}.md`, true);
  };

  const handleNewNotebook = () => {
    const icon = NOTEBOOK_ICONS[notebooks.length % NOTEBOOK_ICONS.length];
    const notebook: Notebook = { id: `nb-${Date.now()}`, name: 'Untitled Notebook', icon };
    onAddNotebook(notebook);
  };

  const startRenameNotebook = (nb: Notebook) => {
    setRenamingNotebookId(nb.id);
    setRenameDraft(nb.name);
  };

  const commitRenameNotebook = () => {
    if (renamingNotebookId && renameDraft.trim()) {
      onUpdateNotebook(renamingNotebookId, { name: renameDraft.trim() });
    }
    setRenamingNotebookId(null);
  };

  const handleDeleteNotebook = async (nb: Notebook) => {
    // Count every page in it, not just the ones the search is showing.
    const docCount = documents.filter(d => d.notebookId === nb.id).length;
    const confirmed = await confirmAction({
      title: `Delete "${nb.name}"?`,
      description: docCount > 0
        ? `Its ${docCount} page${docCount === 1 ? '' : 's'} won't be deleted — ${docCount === 1 ? 'it moves' : 'they move'} to Unfiled.`
        : 'This notebook is empty.',
      confirmLabel: 'Delete Notebook'
    });
    if (confirmed) onDeleteNotebook(nb.id);
  };

  // Right-click on a page row: the same actions as the page's File menu,
  // without opening the page first.
  const handleDuplicateDoc = (doc: DocumentNote) => {
    const copy: DocumentNote = {
      ...doc,
      id: `doc-${Date.now()}`,
      title: `${doc.title} (Copy)`,
      updatedAt: new Date().toISOString().slice(0, 10)
    };
    onAddDoc(copy);
    onSelectDoc(copy.id);
  };

  const removeWording = (doc: DocumentNote) => removePageWording(doc, me.id, mode, people);

  const handleDeleteDoc = async (doc: DocumentNote) => {
    const { title, description, confirmLabel } = removeWording(doc);
    const confirmed = await confirmAction({ title, description, confirmLabel });
    if (!confirmed) return;
    if (doc.id === activeDocId) {
      const next = documents.find(d => d.id !== doc.id);
      if (next) onSelectDoc(next.id);
    }
    onDeleteDoc(doc.id);
  };

  /** Your own pages move between notebooks; one shared with you stays under who shared it. */
  const movable = (doc: DocumentNote) => pageAccess(doc, me.id, mode) === 'owner';
  /** Only your own notebooks have your order (one someone shared with you stays after them). */
  const reorderable = (nb: Notebook) => !nb.ownerId || nb.ownerId === me.id;
  const shownNotebooks = orderedNotebooks(notebooks, me.id);
  const ownIds = shownNotebooks.filter(reorderable).map(n => n.id);

  /** A notebook's head, a chapter's row (or Unfiled's) as a place to drop a page: `target` is 'unfiled', the notebook's id, or `<notebook>/<chapter>`. */
  const dropProps = (target: string) => ({
    'data-drop': dropOn === target ? '' : undefined,
    onDragOver: (e: React.DragEvent) => {
      if (!dragging || !e.dataTransfer.types.includes(PAGE_TYPE)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (dropOn !== target) setDropOn(target);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropOn((now) => (now === target ? null : now));
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      const docId = e.dataTransfer.getData(PAGE_TYPE);
      setDropOn(null);
      setDragging(null);
      const doc = documents.find((d) => d.id === docId);
      if (!doc || !movable(doc)) return;
      const [notebookId, chapterId] = target === 'unfiled' ? [undefined, undefined] : target.split('/');
      if ((doc.notebookId ?? undefined) !== notebookId || (doc.chapterId ?? undefined) !== chapterId) onMoveDoc(doc.id, notebookId, chapterId);
      if (notebookId) setOpenNotebooks((prev) => ({ ...prev, [notebookId]: true }));
      if (notebookId && chapterId) setOpenChapters((prev) => ({ ...prev, [chapterKey(notebookId, chapterId)]: true }));
    },
  });

  /** A notebook's head takes a page (put in the notebook) or another notebook (put before or after it). */
  const headDropProps = (nb: Notebook) => {
    const pages = dropProps(nb.id);
    const sideOf = (e: React.DragEvent): 'before' | 'after' => {
      const box = e.currentTarget.getBoundingClientRect();
      return e.clientY < box.top + box.height / 2 ? 'before' : 'after';
    };
    return {
      'data-drop': pages['data-drop'],
      'data-drop-side': notebookDrop?.id === nb.id ? notebookDrop.side : undefined,
      onDragOver: (e: React.DragEvent) => {
        if (e.dataTransfer.types.includes(NOTEBOOK_TYPE)) {
          if (!draggingNotebook || draggingNotebook === nb.id || !reorderable(nb)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          const side = sideOf(e);
          setNotebookDrop((now) => (now?.id === nb.id && now.side === side ? now : { id: nb.id, side }));
          return;
        }
        pages.onDragOver(e);
      },
      onDragLeave: (e: React.DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setNotebookDrop((now) => (now?.id === nb.id ? null : now));
        pages.onDragLeave(e);
      },
      onDrop: (e: React.DragEvent) => {
        if (e.dataTransfer.types.includes(NOTEBOOK_TYPE)) {
          e.preventDefault();
          const id = e.dataTransfer.getData(NOTEBOOK_TYPE) || draggingNotebook;
          const side = sideOf(e);
          setDraggingNotebook(null);
          setNotebookDrop(null);
          if (id && id !== nb.id && reorderable(nb) && ownIds.includes(id)) onReorderNotebooks(moveNextTo(ownIds, id, nb.id, side));
          return;
        }
        pages.onDrop(e);
      },
    };
  };

  const r = Math.min(RADIUS, ROW_HEIGHT / 2 - 2);
  const endX = INDENT - 8;

  /** What a notebook shows: its chapters first (folded, or open with their pages), then the pages in no chapter. */
  const rowsOf = (nb: Notebook, docs: DocumentNote[]): Row[] => {
    const rows: Row[] = [];
    const chapters = nb.chapters ?? [];
    const known = new Set(chapters.map(c => c.id));
    for (const chapter of chapters) {
      const inChapter = docs.filter(d => d.chapterId === chapter.id);
      // A search shows only the chapters that have a match, open.
      if (searching && inChapter.length === 0) continue;
      const open = searching || !!openChapters[chapterKey(nb.id, chapter.id)];
      rows.push({ kind: 'chapter', notebook: nb, chapter, count: inChapter.length, open });
      if (open) inChapter.forEach(doc => rows.push({ kind: 'page', doc, depth: 1 }));
    }
    docs.filter(d => !d.chapterId || !known.has(d.chapterId)).forEach(doc => rows.push({ kind: 'page', doc, depth: 0 }));
    return rows;
  };

  const pageRows = (docs: DocumentNote[]): Row[] => docs.map(doc => ({ kind: 'page', doc, depth: 0 }));

  const renderPageRow = (doc: DocumentNote, depth: 0 | 1) => (
    <ContextMenu key={doc.id}>
      <ContextMenuTrigger
        render={
          <button
            type="button"
            onClick={() => onSelectDoc(doc.id)}
            className="branched-menu__item"
            style={depth ? { paddingLeft: INDENT + depth * CHAPTER_STEP } : undefined}
            data-active={doc.id === activeDocId ? '' : undefined}
            data-dragging={dragging === doc.id ? '' : undefined}
            draggable={movable(doc)}
            onDragStart={(e) => {
              e.dataTransfer.setData(PAGE_TYPE, doc.id);
              e.dataTransfer.effectAllowed = 'move';
              setDragging(doc.id);
            }}
            onDragEnd={() => {
              setDragging(null);
              setDropOn(null);
            }}
          />
        }
      >
        <span className="branched-menu__icon" aria-hidden="true">{doc.icon || '📄'}</span>
        <FullName className="branched-menu__label" text={doc.title} />
      </ContextMenuTrigger>
      <ContextMenuContent>
        <DropdownMenuItem onClick={() => handleDuplicateDoc(doc)}>
          <Copy size={13} /> Duplicate
        </DropdownMenuItem>
        {movable(doc) && <MoveToNotebook doc={doc} notebooks={notebooks} onMove={onMoveDoc} />}
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={() => handleDeleteDoc(doc)}>
          <Trash2 size={13} /> {removeWording(doc).menuLabel}
        </DropdownMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );

  const renderChapterRow = (row: Extract<Row, { kind: 'chapter' }>) => {
    const { notebook: nb, chapter, count, open } = row;
    const key = chapterKey(nb.id, chapter.id);
    const isRenaming = renamingChapter === key;
    const chapters = nb.chapters ?? [];
    const place = chapters.findIndex(c => c.id === chapter.id);
    return (
      <div
        key={`chapter-${key}`}
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onKeyDown={clickOnEnter}
        onClick={() => toggleChapter(nb.id, chapter.id)}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenuChapter(key);
        }}
        className="branched-menu__item chapter-row"
        data-menu-open={menuChapter === key ? '' : undefined}
        style={{ paddingRight: 4 }}
        {...dropProps(key)}
      >
        <ChevronRight size={11} className="tree-chevron" data-open={open ? '' : undefined} aria-hidden="true" />
        <Folder size={13} aria-hidden="true" style={{ flex: 'none' }} />
        {isRenaming ? (
          <input
            aria-label="Chapter name"
            autoFocus
            value={renameDraft}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setRenameDraft(e.target.value)}
            onClick={(e) => e.stopPropagation()}
            onBlur={() => commitRenameChapter(nb, chapter)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
              if (e.key === 'Escape') setRenamingChapter(null);
            }}
            style={{
              flex: 1,
              minWidth: 0,
              background: 'var(--bg-input)',
              border: '1px solid var(--border-active)',
              borderRadius: 'var(--radius-xs)',
              color: 'var(--text-main)',
              fontSize: 'inherit',
              padding: '0.05rem 0.25rem',
              outline: 'none'
            }}
          />
        ) : (
          <FullName
            className="branched-menu__label"
            style={{ flex: 1, minWidth: 0 }}
            onDoubleClick={(e) => { e.stopPropagation(); startRenameChapter(nb, chapter); }}
            text={chapter.name}
          />
        )}
        {!isRenaming && (
          <span onClick={(e) => e.stopPropagation()} style={{ display: 'inline-flex' }}>
            <DropdownMenu open={menuChapter === key} onOpenChange={(o) => setMenuChapter(o ? key : null)}>
              <DropdownMenuTrigger
                render={<button type="button" className="btn-modern-ghost chapter-more-btn" style={{ padding: '0.05rem 0.15rem' }} title="Chapter options" aria-label={`Options for ${chapter.name}`} />}
              >
                <MoreHorizontal size={12} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => startRenameChapter(nb, chapter)}>
                  <Pencil size={13} /> Rename
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => { setOpenChapters(prev => ({ ...prev, [key]: true })); handleNewPage(nb.id, 'doc', chapter.id); }}>
                  <FileText size={13} /> New Document
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => { setOpenChapters(prev => ({ ...prev, [key]: true })); handleNewPage(nb.id, 'sheet', chapter.id); }}>
                  <Table size={13} /> New Spreadsheet
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => { setOpenChapters(prev => ({ ...prev, [key]: true })); handleNewPage(nb.id, 'slides', chapter.id); }}>
                  <Presentation size={13} /> New Presentation
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={place <= 0} onClick={() => moveChapter(nb, chapter, -1)}>
                  <ArrowUp size={13} /> Move Up
                </DropdownMenuItem>
                <DropdownMenuItem disabled={place < 0 || place >= chapters.length - 1} onClick={() => moveChapter(nb, chapter, 1)}>
                  <ArrowDown size={13} /> Move Down
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={() => handleDeleteChapter(nb, chapter)}>
                  <Trash2 size={13} /> Delete Chapter
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </span>
        )}
        <span style={{ fontSize: '0.625rem', color: 'var(--text-faint)' }}>{count}</span>
      </div>
    );
  };

  const renderBranch = (rows: Row[], isOpen: boolean) => {
    const bodyH = PAD * 2 + rows.length * ROW_HEIGHT;
    // A page in a chapter hangs one step further out; the line to it is longer by that step.
    const reachX = (row: Row) => endX + (row.kind === 'page' ? row.depth * CHAPTER_STEP : 0);
    const rowKey = (row: Row) => (row.kind === 'page' ? row.doc.id : `chapter-${chapterKey(row.notebook.id, row.chapter.id)}`);
    return (
      // A folded notebook's rows are out of reach of the keyboard until it opens.
      <div className="branched-menu__body" {...(isOpen ? {} : ({ inert: '' } as Record<string, string>))}>
        <div className="branched-menu__fold">
          <div className="branched-menu__tree" style={{ height: bodyH }}>
            <svg className="branched-menu__lines" width={INDENT} height={bodyH} aria-hidden="true">
              <path className="branched-menu__base" d={`M ${TRUNK} 0 V ${rowY(rows.length - 1) - r}`} />
              {rows.map((row, k) => (
                <path key={rowKey(row)} className="branched-menu__base" d={branchPath(k, r, reachX(row))} />
              ))}
              {rows.map((row, k) => (
                <path
                  key={rowKey(row)}
                  className="branched-menu__reach"
                  d={reachPath(k, r, reachX(row))}
                  style={{
                    strokeDasharray: pathLength(k, r, reachX(row)),
                    strokeDashoffset: row.kind === 'page' && row.doc.id === activeDocId ? 0 : pathLength(k, r, reachX(row))
                  }}
                />
              ))}
            </svg>
            {rows.map(row => (row.kind === 'chapter' ? renderChapterRow(row) : renderPageRow(row.doc, row.depth)))}
          </div>
        </div>
      </div>
    );
  };

  return (
    <nav
      className="branched-menu"
      style={{
        '--bm-w': '210px',
        '--bm-ink': color,
        '--bm-accent': accentColor,
        '--bm-line': lineColor,
        '--bm-indent': `${INDENT}px`,
        marginTop: '0.4rem'
      } as CSSProperties}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '9px 0' }}>
        <span style={{ fontSize: '15px', fontWeight: 500, color: 'var(--bm-muted)' }}>Notebooks</span>
        <div style={{ display: 'flex', gap: '0.1rem' }}>
          <button
            onClick={() => setSearchOpen(o => !o)}
            className="btn-modern-ghost"
            style={{ padding: '0.1rem 0.3rem' }}
            title="Search pages"
          >
            <Search size={12} />
          </button>
          <button onClick={handleNewNotebook} className="btn-modern-ghost" style={{ padding: '0.1rem 0.3rem' }} title="New notebook">
            <FolderPlus size={12} />
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger render={<button className="btn-modern-ghost" style={{ padding: '0.1rem 0.3rem' }} title="New page" />}>
              <Plus size={12} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => handleNewPage(undefined, 'doc')}>
                <FileText size={13} /> New Document
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => handleNewPage(undefined, 'sheet')}>
                <Table size={13} /> New Spreadsheet
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => handleNewPage(undefined, 'slides')}>
                <Presentation size={13} /> New Presentation
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={handleNewCase}>
                <Search size={13} /> New Investigation
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {searchOpen && (
        <div style={{ position: 'relative', margin: '0 0 0.5rem var(--bm-indent)' }}>
          <Search size={11} style={{ position: 'absolute', left: '0.4rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-faint)' }} />
          <input
            aria-label="Search pages"
            autoFocus
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') closeSearch(); }}
            placeholder="Search pages..."
            style={{
              width: '100%',
              background: 'transparent',
              border: '1px solid var(--bm-line)',
              borderRadius: 'var(--radius-xs)',
              padding: '0.3rem 1.6rem 0.3rem 1.4rem',
              fontSize: '0.75rem',
              color: 'var(--text-main)',
              outline: 'none'
            }}
          />
          <button
            onClick={closeSearch}
            className="btn-modern-ghost"
            title="Close search"
            style={{ position: 'absolute', right: '0.15rem', top: '50%', transform: 'translateY(-50%)', padding: '0.15rem' }}
          >
            <X size={11} />
          </button>
        </div>
      )}

      <div style={{ maxHeight: '360px', overflowY: 'auto' }}>
        {shownNotebooks.map((nb) => {
          const nbDocs = docsByNotebook.get(nb.id) || [];
          if (search && nbDocs.length === 0) return null;
          const rows = rowsOf(nb, nbDocs);
          const isOpen = rows.length > 0 && (searching || !!openNotebooks[nb.id]);
          const isRenaming = renamingNotebookId === nb.id;
          // Your own notebooks go where you drag them (or Move Up / Down); while searching the list is filtered, so they stay put.
          const place = ownIds.indexOf(nb.id);
          const canReorder = reorderable(nb) && !searching;
          return (
            <div key={nb.id} className="branched-menu__section" data-open={isOpen ? '' : undefined}>
              <div
                role="button"
                tabIndex={0}
                aria-expanded={isOpen}
                onKeyDown={clickOnEnter}
                className="branched-menu__head notebook-head"
                data-menu-open={menuNotebookId === nb.id || iconPickerNotebookId === nb.id ? '' : undefined}
                data-notebook-dragging={draggingNotebook === nb.id ? '' : undefined}
                draggable={canReorder && !isRenaming}
                onDragStart={(e) => {
                  if (e.target !== e.currentTarget) return;
                  e.dataTransfer.setData(NOTEBOOK_TYPE, nb.id);
                  e.dataTransfer.effectAllowed = 'move';
                  setDraggingNotebook(nb.id);
                }}
                onDragEnd={() => {
                  setDraggingNotebook(null);
                  setNotebookDrop(null);
                }}
                {...headDropProps(nb)}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}
                onClick={() => toggleNotebook(nb.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMenuNotebookId(nb.id);
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', minWidth: 0, flex: 1 }}>
                  <ChevronRight size={11} className="tree-chevron" data-open={isOpen ? '' : undefined} aria-hidden="true" style={{ visibility: rows.length > 0 ? 'visible' : 'hidden' }} />
                  <span onClick={(e) => e.stopPropagation()} style={{ display: 'inline-flex' }}>
                    <Popover
                      open={iconPickerNotebookId === nb.id}
                      onOpenChange={(open) => setIconPickerNotebookId(open ? nb.id : null)}
                    >
                      <PopoverTrigger
                        render={<button type="button" className="notebook-icon-btn" title="Change icon" aria-label={`Change icon for ${nb.name}`} />}
                      >
                        {nb.icon || '📓'}
                      </PopoverTrigger>
                      <PopoverContent align="start" className="w-auto">
                        <IconChoiceGrid
                          selected={nb.icon}
                          onPick={(icon) => {
                            onUpdateNotebook(nb.id, { icon });
                            setIconPickerNotebookId(null);
                          }}
                        />
                      </PopoverContent>
                    </Popover>
                  </span>
                  {isRenaming ? (
                    <input
                      aria-label="Notebook name"
                      autoFocus
                      onFocus={(e) => e.currentTarget.select()}
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onClick={(e) => e.stopPropagation()}
                      onBlur={commitRenameNotebook}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur();
                        if (e.key === 'Escape') setRenamingNotebookId(null);
                      }}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        background: 'var(--bg-input)',
                        border: '1px solid var(--border-active)',
                        borderRadius: 'var(--radius-xs)',
                        color: 'var(--text-main)',
                        fontSize: 'inherit',
                        fontWeight: 500,
                        padding: '0.05rem 0.25rem',
                        outline: 'none'
                      }}
                    />
                  ) : (
                    <FullName
                      onDoubleClick={(e) => { e.stopPropagation(); startRenameNotebook(nb); }}
                      text={nb.name}
                    />
                  )}
                </span>
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                  {!isRenaming && (
                    <span onClick={(e) => e.stopPropagation()} style={{ display: 'inline-flex' }}>
                      <DropdownMenu
                        open={menuNotebookId === nb.id}
                        onOpenChange={(open) => setMenuNotebookId(open ? nb.id : null)}
                      >
                        <DropdownMenuTrigger
                          render={<button type="button" className="btn-modern-ghost notebook-more-btn" style={{ padding: '0.05rem 0.15rem' }} title="Notebook options" aria-label={`Options for ${nb.name}`} />}
                        >
                          <MoreHorizontal size={12} />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => startRenameNotebook(nb)}>
                            <Pencil size={13} /> Rename
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => {
                            // Let the menu finish closing before the popover takes focus.
                            setTimeout(() => setIconPickerNotebookId(nb.id), 0);
                          }}>
                            <Smile size={13} /> Change Icon
                          </DropdownMenuItem>
                          {isCase(nb) && (
                            <>
                              <DropdownMenuItem onClick={() => openInvestigation(nb.id)}>
                                <Search size={13} /> Look Something Up…
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => handleExportCase(nb)}>
                                <Download size={13} /> Export Case
                              </DropdownMenuItem>
                            </>
                          )}
                          <DropdownMenuItem onClick={() => handleNewChapter(nb)}>
                            <Folder size={13} /> New Chapter
                          </DropdownMenuItem>
                          {canReorder && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem disabled={place <= 0} onClick={() => onReorderNotebooks(moveByOne(ownIds, nb.id, -1))}>
                                <ArrowUp size={13} /> Move Up
                              </DropdownMenuItem>
                              <DropdownMenuItem disabled={place < 0 || place >= ownIds.length - 1} onClick={() => onReorderNotebooks(moveByOne(ownIds, nb.id, 1))}>
                                <ArrowDown size={13} /> Move Down
                              </DropdownMenuItem>
                            </>
                          )}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem variant="destructive" onClick={() => handleDeleteNotebook(nb)}>
                            <Trash2 size={13} /> Delete Notebook
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </span>
                  )}
                  <span style={{ fontSize: '0.625rem', color: 'var(--text-faint)' }}>{nbDocs.length}</span>
                  <span onClick={(e) => e.stopPropagation()} style={{ display: 'inline-flex' }}>
                    <DropdownMenu>
                      <DropdownMenuTrigger render={<button className="btn-modern-ghost" style={{ padding: '0.05rem 0.15rem' }} title={`New page in ${nb.name}`} />}>
                        <Plus size={11} style={{ color: 'var(--text-faint)' }} />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {isCase(nb) && (
                          <>
                            <DropdownMenuItem onClick={() => openInvestigation(nb.id)}>
                              <Search size={13} /> Look Something Up…
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                          </>
                        )}
                        <DropdownMenuItem onClick={() => handleNewPage(nb.id, 'doc')}>
                          <FileText size={13} /> New Document
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => handleNewPage(nb.id, 'sheet')}>
                          <Table size={13} /> New Spreadsheet
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => handleNewPage(nb.id, 'slides')}>
                          <Presentation size={13} /> New Presentation
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={() => handleNewChapter(nb)}>
                          <Folder size={13} /> New Chapter
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </span>
                </span>
              </div>
              {rows.length > 0 && renderBranch(rows, isOpen)}
            </div>
          );
        })}

        {/* Unfiled shows while a page is dragged, so a page can be taken out of its notebook. */}
        {(unfiledDocs.length > 0 || dragging) && (
          <div className="branched-menu__section" data-open="">
            <div className="branched-menu__head" style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', cursor: 'default' }} {...dropProps('unfiled')}>
              <Folder size={11} />
              <span>Unfiled</span>
            </div>
            {unfiledDocs.length > 0 && renderBranch(pageRows(unfiledDocs), true)}
          </div>
        )}

        {[...sharedByOwner].map(([ownerId, docs]) => (
          <div key={ownerId} className="branched-menu__section" data-open="">
            <div className="branched-menu__head" style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', cursor: 'default' }}>
              <Users size={11} />
              <span>Shared by {shortName(people.find((p) => p.id === ownerId)?.name ?? '') || 'someone'}</span>
              <span style={{ fontSize: '0.625rem', color: 'var(--text-faint)' }}>{docs.length}</span>
            </div>
            {renderBranch(pageRows(docs), true)}
          </div>
        ))}

        {filteredDocs.length === 0 && (
          <div style={{ fontSize: '0.6875rem', color: problem && !searching ? 'var(--amber)' : 'var(--text-faint)', padding: '0.4rem 0 0.4rem var(--bm-indent)' }} role={problem && !searching ? 'status' : undefined}>
            {searching ? `No pages match "${search}"` : problem ? 'Your pages couldn’t be opened. LiferOS keeps trying.' : 'No pages yet'}
          </div>
        )}
      </div>
    </nav>
  );
};
