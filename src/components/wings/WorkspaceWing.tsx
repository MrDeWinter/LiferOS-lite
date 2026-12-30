import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import ImageExtension from '@tiptap/extension-image';
import { CommentMark, Callout, PageBreak, ParagraphFormat } from '../../lib/tiptap-extensions';
import { DocumentNote, Notebook, UserProfile, DocModuleType, SheetData, SlideData, DocComment, DocVersion, PageSetup } from '../../types';
import { createNewDocument } from '../../lib/documents';
import { confirmAction } from '../../lib/confirm';
import { IconChoiceGrid } from '../workspace/IconChoiceGrid';
import {
  FileText,
  Plus,
  Table,
  LayoutDashboard,
  Columns3,
  Code2,
  GitBranch,
  Globe2,
  X,
  Sparkles,
  ImagePlus,
  FileSearch,
  ListTree,
  MessageSquare,
  History,
  PencilLine,
  Save,
  RotateCcw,
  Presentation,
  LayoutGrid,
  Map as MapIcon,
  Film,
  ChevronUp,
  ChevronDown,
  AlertCircle,
  Info,
} from 'lucide-react';
import { GifPickerDialog } from '../gifs/GifPickerDialog';
import type { GifItem } from '../../lib/giphy';
import { PageFontsDialog } from '../fonts/PageFontsDialog';
import { SelectionFontMenu } from '../fonts/SelectionFontMenu';
import { fontStack, loadFont, loadFontsInHtml } from '../../lib/fonts';
import { useSettings } from '../../lib/settings';
import { PresenceCanvas } from '../workspace/PresenceCanvas';
import { usePresence, PeerPresence } from '../../lib/presence';
import { isChangeOrigin } from '@tiptap/extension-collaboration';
import { usePageRoom, cursorColor } from '../../lib/collab/usePageRoom';
import { localRoomsOn } from '../../lib/collab/transports';
import { shortName } from '../../lib/kanbanPartners';
import { LiveblocksBridge } from '../workspace/LiveblocksBridge';
import { KanbanBlockEmbed } from '../workspace/blocks/KanbanBlockEmbed';
import { SegmentedControl } from '../ui/SegmentedControl';
import { KanbanStudioBoard } from '../kanban/KanbanStudioBoard';
import { ProgressDashboardBlock } from '../workspace/blocks/ProgressDashboardBlock';
import { CodeBlockEmbed } from '../workspace/blocks/CodeBlockEmbed';
import { ArchifyModule } from '../workspace/blocks/ArchifyModule';
import { SheetGrid, type SheetHandle } from '../workspace/SheetGrid';
import { SlideDeckEditor, type SlideDeckHandle, type SlideDeckState } from '../workspace/SlideDeckEditor';
import { evaluateSheet } from '../../lib/spreadsheet';
import { rangeLabel, statsOf, type CellRange } from '../../lib/sheetOps';
import { MenuBar, MenuSearchDialog, ShortcutsDialog, useMenuShortcuts, type MenuDef } from '../workspace/menus/MenuBar';
import { docMenus, sheetMenus, slideMenus, type CommonMenuCtx } from '../workspace/menus/pageMenus';
import { DocToolbar } from '../workspace/DocToolbar';
import { CommentsMargin, AllComments, type PendingComment } from '../workspace/CommentsMargin';
import { GoogleDocsDialog } from '../workspace/GoogleDocsDialog';
import {
  cleanImportedHtml,
  docxFromPage,
  importDocumentFile,
  pageAsHtmlFile,
  pageAsMarkdown,
  pageAsText,
  pageFromDocx,
  pageSetupOf,
  PAPER,
  printPageCss,
  safeFileName,
  sheetAsCsv,
  sheetAsXlsx,
  sheetFromFile,
} from '../../lib/pageFiles';
import { downloadBlob } from '../../lib/csv';
import { dateLocale } from '../../lib/region';
import {
  EditorProvider,
  EditorFloatingMenu,
  EditorBubbleMenu,
  EditorSelector,
  EditorNodeText,
  EditorNodeHeading1,
  EditorNodeHeading2,
  EditorNodeHeading3,
  EditorNodeBulletList,
  EditorNodeOrderedList,
  EditorNodeTaskList,
  EditorNodeQuote,
  EditorNodeCode,
  EditorNodeTable,
  EditorFormatBold,
  EditorFormatItalic,
  EditorFormatUnderline,
  EditorFormatStrike,
  EditorFormatCode,
  EditorLinkSelector,
  EditorClearFormatting,
  EditorTableMenu,
  EditorTableColumnMenu,
  EditorTableRowMenu,
  EditorTableGlobalMenu,
  EditorTableColumnBefore,
  EditorTableColumnAfter,
  EditorTableColumnDelete,
  EditorTableRowBefore,
  EditorTableRowAfter,
  EditorTableRowDelete,
  EditorTableHeaderColumnToggle,
  EditorTableHeaderRowToggle,
  EditorTableMergeCells,
  EditorTableSplitCell,
  EditorTableDelete,
} from '../kibo-ui/editor';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { usePeople } from '../../lib/people';
import { pageAccess, removePageWording } from '../../lib/pageAccess';
import { MoveToNotebook } from '../workspace/MoveToNotebook';
import { PageShareControl } from '../workspace/PageSharing';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '../ui/dialog';
import { imageToDataUrl } from '../../lib/images';
import { noteWordsWritten } from '../../lib/temple/sources';
import '../workspace/office.css';
import { openCardPage, openWorld, openWorldsTab, useWorldsNav } from '../../lib/worlds/nav';
import { useWorldRefPicker, WorldRef, WorldRefPicking, worldRefTarget } from '../../lib/worlds/pageCards';
import { WorldModuleNode } from '../worlds/worldModuleNode';
import type { WorldModule } from '../../lib/worlds/modules';
import { Spot } from '../illustrations/Spot';

const WorldsTab = lazy(() => import('../worlds/WorldsTab').then((m) => ({ default: m.WorldsTab })));
// Choosing a world to put in a page, loaded when first asked.
const ModuleDialog = lazy(() => import('../worlds/WorldModuleView').then((m) => ({ default: m.ModuleDialog })));
const WorldModuleView = lazy(() => import('../worlds/WorldModuleView').then((m) => ({ default: m.WorldModuleView })));

// Pictures added from a file are kept in the page itself, so the editor has to read them back when the page opens.
const PageImage = ImageExtension.configure({ allowBase64: true });
// Made once: the editor re-applies a list that's new each render.
// A world's cards linked with @.
// A world shown live in the page.
const PAGE_EXTENSIONS = [PageImage, CommentMark, Callout, ParagraphFormat, PageBreak, WorldRef, WorldRefPicking, WorldModuleNode];

/** The @ picker of world cards in a page, beside the words being typed. */
const WorldRefPickerHost: React.FC = () => {
  const picker = useWorldRefPicker();
  if (!picker) return null;
  return createPortal(
    <div className="menu-surface page-world-picker" role="listbox" aria-label="Link a world’s card" style={{ left: Math.min(window.innerWidth - 320, picker.rect?.left ?? 0), top: (picker.rect?.bottom ?? 0) + 6 }}>
      {picker.items.length ? (
        picker.items.map((item, i) => (
          <button
            key={item.cardId}
            type="button"
            role="option"
            aria-selected={i === picker.selected}
            className="menu-item"
            data-highlighted={i === picker.selected ? '' : undefined}
            onMouseDown={(e) => {
              e.preventDefault();
              picker.choose(item);
            }}
          >
            <span style={{ flex: 1, minWidth: 0 }}>{item.name}</span>
            <span className="menu-item__sub">{item.hint}</span>
          </button>
        ))
      ) : (
        <div className="menu-label">{picker.query ? `No world’s card is called “${picker.query}”.` : 'Type a card’s name.'}</div>
      )}
    </div>,
    document.body,
  );
};

/** A world card's link in a page opens the card in Pages → Worlds. */
function openWorldRef(el: Element): string | null {
  const target = worldRefTarget(el.getAttribute('data-world-ref'));
  if ('problem' in target) return target.problem;
  openWorld(target.world.id);
  openCardPage(target.card.id);
  return null;
}

interface WorkspaceWingProps {
  documents: DocumentNote[];
  currentUser: UserProfile;
  allUsers: Record<string, UserProfile>;
  activeDocId: string | undefined;
  onSelectDoc: (docId: string) => void;
  onAddDoc: (doc: DocumentNote) => void;
  onDeleteDoc: (docId: string) => void;
  onUpdateDoc: (docId: string, patch: Partial<DocumentNote>) => void;
  /** The notebooks, for the File menu's Move to. */
  notebooks: Notebook[];
  /** Why pages couldn't be opened from the account (LiferOS keeps trying): said in place of "No pages yet". */
  pagesProblem?: string | null;
  /** Asks the account for the pages again at once. */
  onRetryPages?: () => void;
}

/** The editor's own keys (Help → Keyboard shortcuts lists them beside the menus'). */
const EDITOR_KEYS: { keys: string; action: string; group: string }[] = [
  { keys: 'Mod+Shift+Z', action: 'Redo', group: 'Edit' },
  { keys: 'Tab', action: 'Next table cell, or indent a list item', group: 'Editor' },
  { keys: 'Shift+Tab', action: 'Previous table cell, or outdent a list item', group: 'Editor' },
  { keys: 'Shift+Enter', action: 'Line break without a new paragraph', group: 'Editor' },
  { keys: '/', action: 'Commands at the start of a line', group: 'Editor' },
  { keys: 'Enter', action: 'Edit a cell (sheets)', group: 'Sheets' },
  { keys: 'Escape', action: 'Cancel a cell edit (sheets)', group: 'Sheets' },
  { keys: 'Shift+Arrow', action: 'Pick a range (sheets)', group: 'Sheets' },
  { keys: 'Mod+Arrow', action: 'Jump to the sheet’s edge (sheets)', group: 'Sheets' },
  { keys: 'Delete', action: 'Delete what’s chosen (slides)', group: 'Slides' },
  { keys: 'Arrow Left / Right', action: 'Previous / next slide while presenting', group: 'Slides' },
];

/** Keys the editor, the grid or the deck answer themselves when they have the keyboard. */
const TIPTAP_KEYS = new Set(['Mod+Z', 'Mod+Y', 'Mod+Shift+Z', 'Mod+B', 'Mod+I', 'Mod+U', 'Mod+Shift+S', 'Mod+.', 'Mod+,', 'Mod+E', 'Mod+A', 'Mod+X', 'Mod+C', 'Mod+V', 'Mod+Shift+V', 'Mod+Alt+0', 'Mod+Alt+1', 'Mod+Alt+2', 'Mod+Alt+3', 'Mod+Shift+7', 'Mod+Shift+8', 'Mod+Shift+9', 'Mod+Shift+L', 'Mod+Shift+E', 'Mod+Shift+R', 'Mod+Shift+J', 'Mod+]', 'Mod+[', 'Mod+Enter']);
const SHEET_KEYS = new Set(['Mod+Z', 'Mod+Y', 'Mod+Shift+Z', 'Mod+A', 'Mod+B', 'Mod+I', 'Mod+U', 'Mod+C', 'Mod+X', 'Mod+V']);
const SLIDE_KEYS = new Set(['Mod+Z', 'Mod+Y', 'Mod+Shift+Z', 'Mod+D']);
/** Keys that work wherever the page is, even while typing in a box. */
const ANYWHERE_KEYS = new Set(['Alt+/', 'Mod+/', 'Mod+P', 'Mod+S', 'Mod+F', 'Mod+H', 'Mod+Shift+F', 'Mod+Alt+Shift+H', 'Mod+Alt+A', 'Mod+Alt+Shift+A', 'Mod+Shift+C', 'Mod+Alt+=', 'Mod+Alt+-']);

const MODULE_LIBRARY: { type: DocModuleType; label: string; icon: React.ReactNode }[] = [
  { type: 'dashboard', label: 'Progress Dashboard', icon: <LayoutDashboard size={14} /> },
  { type: 'kanban', label: 'Kanban Board', icon: <Columns3 size={14} /> },
  { type: 'code', label: 'Code Sample', icon: <Code2 size={14} /> },
  { type: 'archify', label: 'Archify Architecture Diagram', icon: <GitBranch size={14} /> },
  { type: 'world', label: 'World', icon: <Globe2 size={14} /> },
];

const moduleMeta: Record<DocModuleType, { label: string; icon: React.ReactNode }> = {
  dashboard: { label: 'Progress Dashboard', icon: <LayoutDashboard size={13} /> },
  kanban: { label: 'Kanban Board', icon: <Columns3 size={13} /> },
  code: { label: 'Code Sample', icon: <Code2 size={13} /> },
  archify: { label: 'Architecture Diagram', icon: <GitBranch size={13} /> },
  world: { label: 'World', icon: <Globe2 size={13} /> },
};

const SPECIAL_CHARS = ['©', '®', '™', '§', '¶', '†', '‡', '•', '…', '–', '—', '‰', '€', '£', '¥', '¢', '±', '×', '÷', '≈', '≠', '≤', '≥', '∞', '√', '°', 'µ', '→', '←', '↑', '↓', '↔', '★', '☆', '✓', '✗', '♥', '½', '¼', '¾', '“', '”', '‘', '’', '«', '»'];

const MARGINS: { label: string; value: number }[] = [
  { label: 'Narrow (1.27 cm)', value: 1.27 },
  { label: 'Moderate (1.91 cm)', value: 1.91 },
  { label: 'Normal (2.54 cm)', value: 2.54 },
  { label: 'Wide (3.18 cm)', value: 3.18 },
];

/** Version history keeps the most recent saves (pages are saved whole, online too). */
const MAX_VERSIONS = 20;

const today = () => new Date().toISOString().slice(0, 10);

export const WorkspaceWing: React.FC<WorkspaceWingProps> = ({ documents, currentUser, allUsers, activeDocId, onSelectDoc, onAddDoc, onDeleteDoc, onUpdateDoc, notebooks, pagesProblem, onRetryPages }) => {
  // Which of Pages' tabs is open: kept with Worlds' place (lib/worlds/nav.ts), so LiferOS's sidebar can follow it.
  const activeView = useWorldsNav().tab;
  const [worldRefProblem, setWorldRefProblem] = useState('');
  const setActiveView = openWorldsTab;
  const [pageFontsOpen, setPageFontsOpen] = useState(false);
  const appSettings = useSettings();
  // Choosing a GIF for this page's cover or for the document body.
  const [gifPicker, setGifPicker] = useState<null | 'cover' | 'document'>(null);
  useEffect(() => {
    const onOpen = () => setGifPicker('document');
    window.addEventListener('liferos:open-gif-picker', onOpen);
    return () => window.removeEventListener('liferos:open-gif-picker', onOpen);
  }, []);
  // Putting a world in the page: "/" → World and Insert → World….
  // 'inline' puts a block in the text where the cursor is; 'area' is the page's live modules.
  const [worldAsk, setWorldAsk] = useState<null | 'inline' | 'area'>(null);
  useEffect(() => {
    const onOpen = () => setWorldAsk('inline');
    window.addEventListener('liferos:open-world-module', onOpen);
    return () => window.removeEventListener('liferos:open-world-module', onOpen);
  }, []);
  const [wordCount, setWordCount] = useState(0);
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const titleRef = useRef<HTMLTextAreaElement | null>(null);
  const wingRef = useRef<HTMLDivElement | null>(null);
  const [activeEditor, setActiveEditor] = useState<Editor | null>(null);
  // What the open page's editor wrote itself, so a change made elsewhere (another window, someone it's shared with,
  // an AI app working for you) can be told apart from it.
  const editorWrote = useRef<{ docId: string; html: string[] } | null>(null);
  // The page's word count as last seen here, so only words the person types count in the Temple.
  const wordsSeen = useRef<{ docId: string; words: number } | null>(null);
  const [showModules, setShowModules] = useState(true);
  const [find, setFind] = useState<{ open: boolean; replace: boolean; query: string; replacement: string; matchCase: boolean; index: number; count: number | null }>({ open: false, replace: false, query: '', replacement: '', matchCase: false, index: -1, count: null });
  const findInputRef = useRef<HTMLInputElement | null>(null);
  const [docMode, setDocMode] = useState<'editing' | 'viewing'>('editing');
  const [showNonPrinting, setShowNonPrinting] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(100);
  const [activeSidePanel, setActiveSidePanel] = useState<'outline' | 'comments' | 'history' | null>(null);
  const [dialog, setDialog] = useState<null | 'shortcuts' | 'search' | 'special' | 'words' | 'about' | 'details' | 'page-setup' | 'stats'>(null);
  const [pendingComment, setPendingComment] = useState<PendingComment | null>(null);
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);
  const [showCommentsMargin, setShowCommentsMargin] = useState(true);
  const [commentsFilter, setCommentsFilter] = useState<'open' | 'resolved' | 'all'>('open');
  const [spellCheckEnabled, setSpellCheckEnabled] = useState(true);
  const [googleDialog, setGoogleDialog] = useState<null | 'import' | 'export'>(null);
  const [tableDialog, setTableDialog] = useState<{ rows: number; cols: number; header: boolean } | null>(null);
  const [linkDialog, setLinkDialog] = useState<{ text: string; href: string; hadSelection: boolean } | null>(null);
  const [imageUrlDialog, setImageUrlDialog] = useState<string | null>(null);
  const [pageSetupDraft, setPageSetupDraft] = useState<PageSetup | null>(null);
  const [notice, setNotice] = useState<{ text: string; tone?: 'error' } | null>(null);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const sheetRef = useRef<SheetHandle | null>(null);
  const [sheetSel, setSheetSel] = useState<{ range: CellRange; focusId: string }>({ range: { r0: 0, c0: 0, r1: 0, c1: 0 }, focusId: 'A1' });
  const [showFormulaBar, setShowFormulaBar] = useState(true);
  const [showFormulas, setShowFormulas] = useState(false);
  const onSheetSelection = useCallback((range: CellRange, focusId: string) => setSheetSel({ range, focusId }), []);
  const deckRef = useRef<SlideDeckHandle | null>(null);
  const [deckState, setDeckState] = useState<SlideDeckState | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const activeDocRef = useRef<DocumentNote | undefined>(undefined);

  const activeDoc = documents.find((d) => d.id === activeDocId) || documents[0];
  // A page shared with you to view only opens (and stays) in Viewing.
  const { mode: peopleMode, client: onlineClient } = usePeople();
  const access = activeDoc ? pageAccess(activeDoc, currentUser.id, peopleMode) : 'owner';
  const viewOnly = access === 'viewer';
  useEffect(() => {
    setDocMode(viewOnly ? 'viewing' : 'editing');
  }, [viewOnly, activeDoc?.id]);
  activeDocRef.current = activeDoc;
  // Sheets and slide decks don't mount a Tiptap editor, so every Tiptap-only menu item gates on this.
  const isTiptapDoc = !!activeDoc && activeDoc.kind !== 'sheet' && activeDoc.kind !== 'slides';
  const kind: 'doc' | 'sheet' | 'slides' = activeDoc?.kind === 'sheet' ? 'sheet' : activeDoc?.kind === 'slides' ? 'slides' : 'doc';

  // A page more than one person may be in is edited together (src/lib/collab): its owner while it's shared, or anyone it's
  // shared with to edit. Everyone in it merges their typing and sees the others' cursors. A page only its owner can see,
  // a sheet or a deck, and a page open to view only are edited as they always were.
  const onlineNow = peopleMode === 'online' && !!onlineClient;
  const sharedPage = !!activeDoc && ((activeDoc.sharedWith?.length ?? 0) > 0 || access !== 'owner');
  const liveEditing = isTiptapDoc && !viewOnly && (onlineNow ? sharedPage : localRoomsOn());
  const { room, state: roomState, peers: roomPeers } = usePageRoom({
    pageId: activeDoc?.id,
    enabled: liveEditing,
    user: { id: currentUser.id, name: shortName(currentUser.name) || currentUser.name, color: cursorColor(currentUser.id) },
    client: onlineNow ? onlineClient : null,
  });
  /** The room the open page's editor is bound to, once it's ready. */
  const live = liveEditing && roomState === 'ready' ? room : null;
  const pointerSent = useRef(0);

  // This page's fonts: its own, else the default from Settings ('' = system font).
  const docHeadingFont = (activeDoc?.headingFont ?? appSettings.docHeadingFont) || null;
  const docBodyFont = (activeDoc?.bodyFont ?? appSettings.docBodyFont) || null;
  useEffect(() => {
    loadFont(docHeadingFont);
    loadFont(docBodyFont);
    loadFontsInHtml(activeDoc?.content);
    // Content changes as you type; fonts in it only need checking per page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docHeadingFont, docBodyFont, activeDoc?.id]);

  const docPaneRef = useRef<HTMLDivElement | null>(null);
  const { broadcastMove, othersOnThisDoc, allOnline } = usePresence(activeDoc?.id || 'none', currentUser);
  const [localPosition, setLocalPosition] = useState<{ x: number; y: number } | null>(null);
  const [liveblocksPeers, setLiveblocksPeers] = useState<PeerPresence[]>([]);

  // Switching pages always drops back into normal editing (Viewing is per-session, not saved).
  useEffect(() => {
    setDocMode('editing');
    setActiveSidePanel((p) => (p === 'outline' ? p : null));
    setPendingComment(null);
    setActiveCommentId(null);
    setFind((f) => ({ ...f, open: false, count: null, index: -1 }));
    setNotice(null);
  }, [activeDocId]);

  // Sheets don't mount an EditorProvider, so switching to one leaves `activeEditor` pointing at the previous doc's
  // now-destroyed Tiptap instance. Clear it so nothing downstream can reach into a dead editor.
  useEffect(() => {
    if (!isTiptapDoc) setActiveEditor(null);
  }, [isTiptapDoc, activeDoc?.id]);

  // Tiptap's `editable` prop is only read when the editor is first created, not reactively.
  useEffect(() => {
    activeEditor?.setEditable(docMode !== 'viewing');
  }, [activeEditor, docMode]);

  // A page changed elsewhere while it's open here shows the change: the editor otherwise keeps what it opened with,
  // and the next keystroke would save over it. The cursor stays where it was, as far as the page still reaches.
  useEffect(() => {
    const doc = activeDoc;
    const editor = activeEditor;
    const wrote = editorWrote.current;
    // In a live page, the others' typing arrives through the room (a late save from someone's window would only undo it).
    if (live) return;
    if (!doc || !isTiptapDoc || !editor || editor.isDestroyed || !wrote || wrote.docId !== doc.id) return;
    if (wrote.html.includes(doc.content) || editor.getHTML() === doc.content) return;
    try {
      const focused = editor.isFocused;
      const { from, to } = editor.state.selection;
      editor.commands.setContent(doc.content, { emitUpdate: false });
      wordsSeen.current = { docId: doc.id, words: editor.storage.characterCount.words() };
      if (focused) {
        const end = editor.state.doc.content.size;
        editor.commands.setTextSelection({ from: Math.min(from, end), to: Math.min(to, end) });
      }
    } catch {
      // Showing it is all this does (the change itself is saved already), so a hiccup here never stops the Workspace.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeEditor, activeDoc?.id, activeDoc?.content, live]);

  // Version history saves itself every ten minutes while a page changes. Reads the latest doc through a ref, so
  // continued typing never resets the interval.
  useEffect(() => {
    if (!isTiptapDoc || !activeDoc) return;
    const docId = activeDoc.id;
    const interval = setInterval(() => {
      const doc = activeDocRef.current;
      if (!doc || doc.id !== docId) return;
      const versions = doc.versions || [];
      const last = versions[versions.length - 1];
      if (last && last.content === doc.content) return;
      const version: DocVersion = { id: `v-${Date.now()}`, timestamp: new Date().toISOString(), content: doc.content };
      onUpdateDoc(doc.id, { versions: [...versions, version].slice(-MAX_VERSIONS) });
    }, 10 * 60 * 1000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDoc?.id, isTiptapDoc]);

  // Full screen follows the browser (Escape leaves it too).
  useEffect(() => {
    const onChange = () => setIsFullScreen(document.fullscreenElement === wingRef.current && !!wingRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  // Clicking commented words opens their thread in the margin; clicking elsewhere lets it go.
  useEffect(() => {
    const editor = activeEditor;
    if (!editor || editor.isDestroyed) return;
    const dom = editor.view.dom as HTMLElement;
    const onClick = (e: MouseEvent) => {
      const marks = (e.target as HTMLElement).closest?.('[data-comment-id]');
      if (!marks) {
        setActiveCommentId(null);
        return;
      }
      const ids: string[] = [];
      for (let el: Element | null = marks; el && dom.contains(el); el = el.parentElement?.closest('[data-comment-id]') ?? null) ids.push(el.getAttribute('data-comment-id') ?? '');
      const open = (activeDocRef.current?.comments ?? []).filter((c) => !c.resolved);
      const hit = ids.find((id) => open.some((c) => c.id === id));
      if (hit) {
        setActiveCommentId(hit);
        setShowCommentsMargin(true);
      }
    };
    dom.addEventListener('click', onClick);
    return () => dom.removeEventListener('click', onClick);
  }, [activeEditor]);

  const say = useCallback((text: string, tone?: 'error') => setNotice({ text, tone }), []);

  // The title box is as tall as its words, at any width.
  useEffect(() => {
    const box = titleRef.current;
    if (!box) return;
    const fit = () => {
      box.style.height = 'auto';
      box.style.height = `${box.scrollHeight}px`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    return () => observer.disconnect();
  }, [activeDoc?.id, activeDoc?.title, docHeadingFont]);

  const handlePaneMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = docPaneRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    broadcastMove(x, y);
    setLocalPosition({ x, y });
    // The others in a live page see the pointer too (a few times a second).
    if (live && Date.now() - pointerSent.current > 80) {
      pointerSent.current = Date.now();
      live.setPointer({ x, y });
    }
  };

  // Same-device peers (BroadcastChannel) and cross-device peers (Liveblocks, only active once VITE_LIVEBLOCKS_PUBLIC_KEY
  // is set; src/lib/liveblocks.ts) are two independent transports; merge them for rendering.
  const roomPresence: PeerPresence[] = roomPeers.map((p) => ({ sessionId: `room-${p.clientId}`, userId: p.user.id, docId: activeDoc?.id ?? '', x: p.pointer?.x ?? 0, y: p.pointer?.y ?? 0, ts: 0 }));
  const combinedOthersOnThisDoc = [...othersOnThisDoc, ...liveblocksPeers.filter((p) => p.docId === activeDoc?.id), ...roomPresence.filter((_, i) => roomPeers[i].pointer)];
  const combinedAllOnline = [...allOnline, ...liveblocksPeers, ...roomPresence];

  const handleSelectDoc = onSelectDoc;
  const canEdit = !viewOnly;

  const handleNewPage = (notebookId?: string, newKind: 'doc' | 'sheet' | 'slides' = 'doc', chapterId?: string) => {
    const doc = createNewDocument(newKind, notebookId, chapterId);
    onAddDoc(doc);
    handleSelectDoc(doc.id);
  };

  const handlePickIcon = (icon: string) => {
    if (!activeDoc) return;
    onUpdateDoc(activeDoc.id, { icon });
    setIconPickerOpen(false);
  };

  const handleCoverFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeDoc) return;
    const docId = activeDoc.id;
    // Large photos are made smaller first (pages are saved as text, online too).
    void imageToDataUrl(file).then((coverImage) => onUpdateDoc(docId, { coverImage }));
  };

  const addModule = (type: DocModuleType) => {
    if (!activeDoc) return;
    const current = activeDoc.modules || [];
    if (current.includes(type)) return;
    setShowModules(true);
    onUpdateDoc(activeDoc.id, { modules: [...current, type] });
    // A world asks which, and how it's shown (kept beside the page, Stage 24).
    if (type === 'world' && !activeDoc.worldModule) setWorldAsk('area');
  };

  const removeModule = (type: DocModuleType) => {
    if (!activeDoc) return;
    onUpdateDoc(activeDoc.id, { modules: (activeDoc.modules || []).filter((m) => m !== type) });
  };

  const availableToAdd = MODULE_LIBRARY.filter((m) => !(activeDoc?.modules || []).includes(m.type));

  // --- File ------------------------------------------------------------------------------------------------------

  const handleDuplicatePage = () => {
    if (!activeDoc) return;
    const copy: DocumentNote = {
      ...activeDoc,
      id: `doc-${Date.now()}`,
      title: `${activeDoc.title} (Copy)`,
      updatedAt: today(),
      // A copy is yours alone, and makes its own Google copy if it goes there.
      sharedWith: undefined,
      ownerId: undefined,
      googleFile: undefined,
    };
    onAddDoc(copy);
    handleSelectDoc(copy.id);
  };

  // Your own page is deleted; a page shared with you only leaves your list.
  const removeWording = activeDoc ? removePageWording(activeDoc, currentUser.id, peopleMode, Object.values(allUsers)) : null;

  const handleDeleteCurrentPage = async () => {
    if (!activeDoc || !removeWording) return;
    const doc = activeDoc;
    const { title, description, confirmLabel } = removeWording;
    const confirmed = await confirmAction({ title, description, confirmLabel });
    if (!confirmed) return;
    const remaining = documents.filter((d) => d.id !== doc.id);
    onDeleteDoc(doc.id);
    if (remaining.length > 0) handleSelectDoc(remaining[0].id);
  };

  /** What the page holds right now (a document's editor may be ahead of the last save by a keystroke). */
  const currentDoc = (): DocumentNote | undefined => {
    const doc = activeDocRef.current;
    if (!doc) return doc;
    if (isTiptapDoc && activeEditor && !activeEditor.isDestroyed) return { ...doc, content: activeEditor.getHTML() };
    return doc;
  };

  const printWith = (css: string, run: () => void) => {
    let style = document.getElementById('liferos-print-page') as HTMLStyleElement | null;
    if (!style) {
      style = document.createElement('style');
      style.id = 'liferos-print-page';
      document.head.appendChild(style);
    }
    style.textContent = css;
    run();
  };

  const handlePrint = () => {
    if (!activeDoc) return;
    if (kind === 'slides') {
      // A slide a page, landscape, edge to edge.
      printWith('@page { size: 33.867cm 19.05cm; margin: 0; }', () => deckRef.current?.print());
      return;
    }
    printWith(printPageCss(pageSetupOf(activeDoc)), () => window.print());
  };

  const handleDownload: CommonMenuCtx['download'] = async (format) => {
    const doc = currentDoc();
    if (!doc) return;
    const name = safeFileName(doc.title);
    try {
      if (format === 'pdf') {
        say('Choose “Save as PDF” (or “Microsoft Print to PDF”) as the printer to save the page as a PDF.');
        handlePrint();
      } else if (format === 'docx') {
        say('Making the Word file…');
        downloadBlob(await docxFromPage(doc), `${name}.docx`);
        setNotice(null);
      } else if (format === 'html') downloadBlob(new Blob([pageAsHtmlFile(doc)], { type: 'text/html;charset=utf-8' }), `${name}.html`);
      else if (format === 'md') downloadBlob(new Blob([pageAsMarkdown(doc)], { type: 'text/markdown;charset=utf-8' }), `${name}.md`);
      else if (format === 'txt') downloadBlob(new Blob([pageAsText(doc)], { type: 'text/plain;charset=utf-8' }), `${name}.txt`);
      else if (format === 'xlsx') downloadBlob(await sheetAsXlsx(doc.sheetData ?? { rows: 0, cols: 0, cells: {} }, doc.title), `${name}.xlsx`);
      else if (format === 'csv') downloadBlob(new Blob(['﻿' + sheetAsCsv(doc.sheetData ?? { rows: 0, cols: 0, cells: {} })], { type: 'text/csv;charset=utf-8' }), `${name}.csv`);
      else if (format === 'tsv') downloadBlob(new Blob([sheetAsCsv(doc.sheetData ?? { rows: 0, cols: 0, cells: {} }, '\t')], { type: 'text/tab-separated-values;charset=utf-8' }), `${name}.tsv`);
      else if (format === 'outline') {
        const deck = doc.slideData?.slides || [];
        const outline = deck
          .map((slide, i) => {
            const lines = slide.elements.filter((e) => e.type === 'text' && e.text).map((e) => e.text);
            return `Slide ${i + 1}\n${lines.join('\n')}`;
          })
          .join('\n\n');
        downloadBlob(new Blob([outline], { type: 'text/plain;charset=utf-8' }), `${name}.txt`);
      }
    } catch (error) {
      say(`That file couldn’t be made: ${error instanceof Error ? error.message : String(error)}`, 'error');
    }
  };

  /** A new page next to this one (same notebook and chapter), made from an imported file. */
  const addImportedPage = (page: Partial<DocumentNote> & { title: string }, notes: string[]) => {
    const base = createNewDocument(kind, activeDoc?.notebookId, activeDoc?.chapterId);
    const doc: DocumentNote = { ...base, ...page, tags: ['Imported'] };
    onAddDoc(doc);
    handleSelectDoc(doc.id);
    // After the page has opened (switching pages clears the notice).
    window.setTimeout(() => setNotice({ text: [`“${doc.title}” came in as a new page.`, ...notes].join(' ') }), 60);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      say(`Reading ${file.name}…`);
      if (kind === 'sheet') {
        const got = await sheetFromFile(file);
        addImportedPage({ title: got.title, sheetData: got.data, icon: '📊' }, got.notes);
      } else {
        const got = await importDocumentFile(file, imageToDataUrl);
        addImportedPage({ title: got.title, content: got.html, comments: got.comments }, got.notes);
      }
    } catch (error) {
      say(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const handleGoogleImport = async (file: { name: string; data: ArrayBuffer }) => {
    if (kind === 'sheet') {
      const got = await sheetFromFile(new File([file.data], `${file.name}.xlsx`, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      addImportedPage({ title: file.name, sheetData: got.data, icon: '📊' }, []);
    } else {
      const got = await pageFromDocx(file.data, file.name, imageToDataUrl);
      addImportedPage({ title: file.name, content: got.html, comments: got.comments }, got.notes);
    }
  };

  const handleRename = () => {
    titleRef.current?.focus();
    titleRef.current?.select();
  };

  const handleSaveVersion = () => {
    const doc = currentDoc();
    if (!doc || !isTiptapDoc) {
      say('Sheets and presentations keep their changes as you make them; Undo goes back through them.');
      return;
    }
    const version: DocVersion = { id: `v-${Date.now()}`, timestamp: new Date().toISOString(), content: doc.content, label: 'Saved by hand' };
    onUpdateDoc(doc.id, { versions: [...(doc.versions || []), version].slice(-MAX_VERSIONS) });
    say('A version is saved: Version history has it.');
  };

  const toggleFullScreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void wingRef.current?.requestFullscreen?.().catch(() => say('This window can’t go full screen.', 'error'));
  };

  // --- Find and replace (documents) ----------------------------------------------------------------------------------

  const findAllMatches = (editor: Editor, query: string, matchCase: boolean): { from: number; to: number }[] => {
    if (!query) return [];
    const matches: { from: number; to: number }[] = [];
    const needle = matchCase ? query : query.toLowerCase();
    editor.state.doc.descendants((node, pos) => {
      if (!node.isText || !node.text) return;
      const hay = matchCase ? node.text : node.text.toLowerCase();
      let index = hay.indexOf(needle);
      while (index !== -1) {
        matches.push({ from: pos + index, to: pos + index + query.length });
        index = hay.indexOf(needle, index + 1);
      }
    });
    return matches;
  };

  const openFind = (replace: boolean) => {
    if (kind === 'sheet') {
      sheetRef.current?.openFind(replace);
      return;
    }
    if (!isTiptapDoc) return;
    const selected = activeEditor && !activeEditor.state.selection.empty ? activeEditor.state.doc.textBetween(activeEditor.state.selection.from, activeEditor.state.selection.to, ' ').slice(0, 100) : '';
    setFind((f) => ({ ...f, open: true, replace: replace && canEdit, query: selected || f.query, index: -1, count: null }));
    requestAnimationFrame(() => {
      findInputRef.current?.focus();
      findInputRef.current?.select();
    });
  };

  const goToMatch = (dir: 1 | -1) => {
    if (!activeEditor) return;
    const matches = findAllMatches(activeEditor, find.query, find.matchCase);
    const index = matches.length ? (((find.index + dir) % matches.length) + matches.length) % matches.length : -1;
    setFind((f) => ({ ...f, index, count: matches.length }));
    if (index >= 0) {
      activeEditor.chain().setTextSelection(matches[index]).scrollIntoView().run();
      // The find box keeps the keyboard; the editor shows where the match is.
      requestAnimationFrame(() => findInputRef.current?.focus());
    }
  };

  const handleReplaceOne = () => {
    if (!activeEditor || !find.query) return;
    const matches = findAllMatches(activeEditor, find.query, find.matchCase);
    if (!matches.length) return;
    const index = Math.max(0, find.index) % matches.length;
    activeEditor.chain().insertContentAt(matches[index], find.replacement).run();
    const left = findAllMatches(activeEditor, find.query, find.matchCase);
    setFind((f) => ({ ...f, count: left.length, index: index - 1 }));
  };

  const handleReplaceAll = () => {
    if (!activeEditor || !find.query) return;
    // Every match found once, then replaced from the end back, so the ones still to go never move.
    const matches = findAllMatches(activeEditor, find.query, find.matchCase);
    for (let i = matches.length - 1; i >= 0; i--) activeEditor.chain().insertContentAt(matches[i], find.replacement).run();
    setFind((f) => ({ ...f, count: 0, index: -1 }));
    say(`Replaced ${matches.length} ${matches.length === 1 ? 'time' : 'times'}.`);
  };

  // --- Insert (documents) ----------------------------------------------------------------------------------------

  const handleInsertImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeEditor) return;
    void imageToDataUrl(file).then((src) => activeEditor.chain().focus().setImage({ src }).run());
  };

  const handleInsertTableOfContents = () => {
    if (!activeEditor) return;
    const headings: { level: number; text: string }[] = [];
    activeEditor.state.doc.descendants((node) => {
      if (node.type.name === 'heading') headings.push({ level: node.attrs.level, text: node.textContent });
    });
    if (headings.length === 0) {
      say('Add headings first (Format → Paragraph styles): the table of contents lists them.');
      return;
    }
    const escape = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const items = headings.map((h) => `<li>${'&nbsp;&nbsp;'.repeat(Math.max(0, h.level - 1))}${escape(h.text)}</li>`).join('');
    activeEditor.chain().focus().insertContent(`<p><strong>Contents</strong></p><ul data-type="toc">${items}</ul>`).run();
  };

  const handleInsertDate = () => activeEditor?.chain().focus().insertContent(new Date().toLocaleDateString(dateLocale(), { day: 'numeric', month: 'long', year: 'numeric' })).run();

  const openLinkDialog = () => {
    if (!activeEditor) return;
    const { from, to, empty } = activeEditor.state.selection;
    setLinkDialog({ text: empty ? '' : activeEditor.state.doc.textBetween(from, to, ' '), href: String(activeEditor.getAttributes('link').href ?? ''), hadSelection: !empty });
  };

  const applyLink = () => {
    if (!activeEditor || !linkDialog) return;
    const raw = linkDialog.href.trim();
    if (!raw) {
      activeEditor.chain().focus().extendMarkRange('link').unsetLink().run();
      setLinkDialog(null);
      return;
    }
    const href = /^(https?:|mailto:)/i.test(raw) ? raw : /^[\w.+-]+@[\w-]+\.[\w.]+$/.test(raw) ? `mailto:${raw}` : `https://${raw}`;
    if (linkDialog.hadSelection) activeEditor.chain().focus().extendMarkRange('link').setLink({ href }).run();
    else activeEditor.chain().focus().insertContent({ type: 'text', text: linkDialog.text.trim() || raw, marks: [{ type: 'link', attrs: { href } }] }).run();
    setLinkDialog(null);
  };

  const changeCase = (to: 'lower' | 'upper' | 'title' | 'sentence') => {
    const editor = activeEditor;
    if (!editor) return;
    const { from, to: end } = editor.state.selection;
    if (from === end) {
      say('Select the words to change first.');
      return;
    }
    const locale = dateLocale();
    const tr = editor.state.tr;
    let sentenceStart = true;
    editor.state.doc.nodesBetween(from, end, (node, pos) => {
      if (!node.isText || !node.text) return;
      const s = Math.max(from, pos);
      const t = Math.min(end, pos + node.nodeSize);
      const text = node.text.slice(s - pos, t - pos);
      let next = text;
      if (to === 'lower') next = text.toLocaleLowerCase(locale);
      else if (to === 'upper') next = text.toLocaleUpperCase(locale);
      else if (to === 'title') next = text.toLocaleLowerCase(locale).replace(/(^|[\s\-–—(“"'])(\p{L})/gu, (_, a, b) => a + b.toLocaleUpperCase(locale));
      else {
        next = '';
        for (const ch of text.toLocaleLowerCase(locale)) {
          if (sentenceStart && /\p{L}/u.test(ch)) {
            next += ch.toLocaleUpperCase(locale);
            sentenceStart = false;
          } else {
            next += ch;
            if (/[.!?]/.test(ch)) sentenceStart = true;
          }
        }
      }
      if (next !== text) tr.replaceWith(tr.mapping.map(s), tr.mapping.map(t), editor.state.schema.text(next, node.marks));
    });
    if (!tr.docChanged) return;
    tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(from, -1), tr.mapping.map(end)));
    editor.view.dispatch(tr);
    editor.commands.focus();
  };

  // --- Edit: the clipboard ---------------------------------------------------------------------------------------

  const handleExecClipboard = (command: 'cut' | 'copy') => {
    activeEditor?.chain().focus().run();
    try {
      if (!document.execCommand(command)) throw new Error('refused');
    } catch {
      say(`Use ${command === 'cut' ? 'Ctrl+X' : 'Ctrl+C'}: this browser doesn’t let the menu reach the clipboard.`);
    }
  };

  const handlePaste = async (plain: boolean) => {
    if (!activeEditor) return;
    try {
      if (!plain && navigator.clipboard.read) {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          if (item.types.includes('text/html')) {
            const html = await (await item.getType('text/html')).text();
            activeEditor.chain().focus().insertContent(cleanImportedHtml(html)).run();
            return;
          }
        }
      }
      const text = await navigator.clipboard.readText();
      if (text) activeEditor.chain().focus().insertContent(text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\r?\n/g, '<br>')).run();
    } catch {
      say('Use Ctrl+V: this browser didn’t let the menu read what you copied.');
    }
  };

  // --- Outline ---------------------------------------------------------------------------------------------------

  const getHeadings = (): { level: number; text: string; pos: number }[] => {
    if (!activeEditor) return [];
    const headings: { level: number; text: string; pos: number }[] = [];
    activeEditor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'heading') headings.push({ level: node.attrs.level, text: node.textContent || '(untitled heading)', pos });
    });
    return headings;
  };

  const scrollToPos = (pos: number) => {
    activeEditor?.chain().focus().setTextSelection(pos).scrollIntoView().run();
  };

  // --- Comments --------------------------------------------------------------------------------------------------

  const handleStartComment = () => {
    if (!activeEditor || !canEdit) return;
    const { from, to } = activeEditor.state.selection;
    if (from === to) {
      say('Select the words the comment is about, then comment.');
      return;
    }
    const text = activeEditor.state.doc.textBetween(from, to, ' ');
    setPendingComment({ from, to, text });
    setActiveCommentId(null);
    setShowCommentsMargin(true);
  };

  const handleSubmitComment = (text: string) => {
    if (!activeEditor || !activeDoc || !pendingComment) return;
    const commentId = `cm-${Date.now()}`;
    activeEditor.chain().setTextSelection({ from: pendingComment.from, to: pendingComment.to }).setMark('comment', { commentId }).run();
    const comment: DocComment = {
      id: commentId,
      text,
      author: currentUser.name,
      authorId: currentUser.id,
      createdAt: new Date().toISOString(),
      anchorText: pendingComment.text.slice(0, 500),
    };
    onUpdateDoc(activeDoc.id, { comments: [...(activeDoc.comments || []), comment] });
    setPendingComment(null);
    setActiveCommentId(commentId);
  };

  const findCommentRanges = (commentId: string): { from: number; to: number }[] => {
    if (!activeEditor) return [];
    const ranges: { from: number; to: number }[] = [];
    activeEditor.state.doc.descendants((node, pos) => {
      if (!node.isText) return;
      if (node.marks.some((m) => m.type.name === 'comment' && m.attrs.commentId === commentId)) ranges.push({ from: pos, to: pos + node.nodeSize });
    });
    return ranges;
  };

  const anchoredIds = useMemo(() => {
    const ids = new Set<string>();
    for (const m of (activeDoc?.content ?? '').matchAll(/data-comment-id="([^"]+)"/g)) ids.add(m[1]);
    return ids;
  }, [activeDoc?.content]);

  const jumpToComment = (commentId: string) => {
    const ranges = findCommentRanges(commentId);
    if (ranges.length === 0 || !activeEditor) return;
    activeEditor.chain().focus().setTextSelection(ranges[0]).scrollIntoView().run();
    const c = activeDoc?.comments?.find((x) => x.id === commentId);
    if (c && !c.resolved) {
      setShowCommentsMargin(true);
      setActiveCommentId(commentId);
    }
  };

  const setComments = (comments: DocComment[]) => {
    if (activeDoc) onUpdateDoc(activeDoc.id, { comments });
  };

  const handleResolveComment = (commentId: string, resolved: boolean) => {
    if (!activeDoc) return;
    setComments((activeDoc.comments || []).map((c) => (c.id === commentId ? { ...c, resolved, resolvedBy: resolved ? currentUser.name : undefined, resolvedAt: resolved ? new Date().toISOString() : undefined } : c)));
    if (resolved && activeCommentId === commentId) setActiveCommentId(null);
  };

  const handleDeleteComment = async (commentId: string) => {
    if (!activeDoc) return;
    const c = activeDoc.comments?.find((x) => x.id === commentId);
    const replies = c?.replies?.length ?? 0;
    const ok = await confirmAction({
      title: 'Delete this comment?',
      description: replies ? `Its ${replies === 1 ? 'reply goes' : `${replies} replies go`} with it. The words it was about stay on the page.` : 'The words it was about stay on the page.',
      confirmLabel: 'Delete',
    });
    if (!ok) return;
    if (activeEditor) {
      const ranges = findCommentRanges(commentId);
      const commentType = activeEditor.schema.marks.comment;
      if (ranges.length && commentType) {
        const tr = activeEditor.state.tr;
        // Only this comment's mark goes; others on the same words stay.
        for (const r of ranges) tr.removeMark(r.from, r.to, commentType.create({ commentId }));
        activeEditor.view.dispatch(tr);
      }
    }
    const latest = activeDocRef.current;
    onUpdateDoc(activeDoc.id, { comments: (latest?.comments || []).filter((x) => x.id !== commentId) });
    if (activeCommentId === commentId) setActiveCommentId(null);
  };

  // --- Version history -------------------------------------------------------------------------------------------

  const handlePreviewVersion = (version: DocVersion) => activeEditor?.commands.setContent(version.content);
  const handleBackToCurrent = () => {
    if (activeDoc) activeEditor?.commands.setContent(activeDoc.content);
  };
  const handleRestoreVersion = (version: DocVersion) => {
    if (!activeDoc) return;
    activeEditor?.commands.setContent(version.content);
    onUpdateDoc(activeDoc.id, { content: version.content, updatedAt: today() });
  };

  // --- Menus -----------------------------------------------------------------------------------------------------

  const isOwner = access === 'owner';
  // The editor while it's alive: a page going live makes a new one, and the old one is gone a moment before.
  const editorNow = activeEditor && !activeEditor.isDestroyed ? activeEditor : null;
  const common: CommonMenuCtx | null = activeDoc
    ? {
        doc: activeDoc,
        kind,
        canEdit,
        isOwner,
        moveTo: isOwner ? <MoveToNotebook doc={activeDoc} notebooks={notebooks} onMove={(docId, notebookId, chapterId) => onUpdateDoc(docId, { notebookId, chapterId })} /> : null,
        removeLabel: removeWording?.menuLabel ?? 'Delete',
        newPage: (k) => handleNewPage(activeDoc.notebookId, k, activeDoc.chapterId),
        duplicate: handleDuplicatePage,
        rename: handleRename,
        remove: () => void handleDeleteCurrentPage(),
        importFile: () => importInputRef.current?.click(),
        importGoogle: () => setGoogleDialog('import'),
        exportGoogle: () => setGoogleDialog('export'),
        download: (f) => void handleDownload(f),
        print: handlePrint,
        pageSetup: () => {
          setPageSetupDraft(pageSetupOf(activeDoc));
          setDialog('page-setup');
        },
        details: () => setDialog('details'),
        saveVersion: handleSaveVersion,
        versionHistory: () => (isTiptapDoc ? setActiveSidePanel('history') : say('Version history is kept for documents. Sheets and presentations have Undo.')),
        openSearch: () => setDialog('search'),
        openShortcuts: () => setDialog('shortcuts'),
        about: () => setDialog('about'),
        showModules,
        toggleModules: () => setShowModules((v) => !v),
        fullScreen: toggleFullScreen,
        isFullScreen,
        zoom: zoomLevel,
        setZoom: setZoomLevel,
      }
    : null;

  const menus: MenuDef[] = !common
    ? []
    : kind === 'sheet'
      ? sheetMenus({
          ...common,
          sheet: sheetRef.current,
          range: sheetSel.range,
          focusId: sheetSel.focusId,
          showFormulaBar,
          toggleFormulaBar: () => setShowFormulaBar((v) => !v),
          showFormulas,
          toggleFormulas: () => setShowFormulas((v) => !v),
          gridlines: activeDoc?.sheetData?.gridlines !== false,
          toggleGridlines: () => sheetRef.current?.apply((d) => ({ ...d, gridlines: d.gridlines === false ? undefined : false })),
          freeze: (rows, cols) => sheetRef.current?.apply((d) => ({ ...d, ...(rows !== null ? { freezeRows: rows } : {}), ...(cols !== null ? { freezeCols: cols } : {}) })),
          freezeRows: activeDoc?.sheetData?.freezeRows ?? 0,
          freezeCols: activeDoc?.sheetData?.freezeCols ?? 0,
          columnStats: () => setDialog('stats'),
          say,
        })
      : kind === 'slides'
        ? slideMenus({ ...common, deck: deckRef.current, state: deckState })
        : docMenus({
            ...common,
            editor: editorNow,
            mode: docMode,
            setMode: setDocMode,
            viewOnly,
            find: openFind,
            insertImage: () => imageInputRef.current?.click(),
            insertImageUrl: () => setImageUrlDialog(''),
            insertGif: () => setGifPicker('document'),
            insertWorld: () => setWorldAsk('inline'),
            insertTable: (rows, cols) => activeEditor?.chain().focus().insertTable({ rows, cols, withHeaderRow: true }).run(),
            insertTableCustom: () => setTableDialog({ rows: 3, cols: 3, header: true }),
            insertLink: openLinkDialog,
            insertSpecial: () => setDialog('special'),
            insertToc: handleInsertTableOfContents,
            insertDate: handleInsertDate,
            comment: handleStartComment,
            modules: availableToAdd.map((m) => ({ label: m.label, icon: m.icon, add: () => addModule(m.type) })),
            cut: () => handleExecClipboard('cut'),
            copy: () => handleExecClipboard('copy'),
            paste: () => void handlePaste(false),
            pastePlain: () => void handlePaste(true),
            showComments: showCommentsMargin,
            toggleComments: () => setShowCommentsMargin((v) => !v),
            allComments: () => setActiveSidePanel('comments'),
            outlineOpen: activeSidePanel === 'outline',
            toggleOutline: () => setActiveSidePanel((p) => (p === 'outline' ? null : 'outline')),
            nonPrinting: showNonPrinting,
            toggleNonPrinting: () => setShowNonPrinting((v) => !v),
            spellcheck: spellCheckEnabled,
            toggleSpellcheck: () => setSpellCheckEnabled((v) => !v),
            wordCount: () => setDialog('words'),
            fonts: () => setPageFontsOpen(true),
            changeCase,
          });

  const handledElsewhere = (shortcut: string, target: EventTarget | null) => {
    const el = target as HTMLElement | null;
    const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
    const inEditor = !!el?.closest?.('.ProseMirror');
    if (kind === 'doc' && inEditor) return TIPTAP_KEYS.has(shortcut);
    if (typing) return !ANYWHERE_KEYS.has(shortcut);
    if (kind === 'sheet') return !!el?.closest?.('.sheet') && SHEET_KEYS.has(shortcut);
    if (kind === 'slides') return SLIDE_KEYS.has(shortcut);
    return false;
  };
  // Dialogs and the comment boxes have the keyboard to themselves.
  const keysOn = activeView === 'doc' && !!activeDoc && dialog === null && !googleDialog && !tableDialog && !linkDialog && imageUrlDialog === null;
  useMenuShortcuts(menus, keysOn, handledElsewhere);

  const openComments = (activeDoc?.comments ?? []).filter((c) => !c.resolved && anchoredIds.has(c.id));
  const marginShown = isTiptapDoc && showCommentsMargin && (openComments.length > 0 || !!pendingComment);
  const setup = activeDoc ? pageSetupOf(activeDoc) : null;

  // The chosen comment's words stand out; resolved comments' words look like the rest of the page.
  const commentStyles = (activeDoc?.comments ?? [])
    .map((c) => {
      const sel = `.doc-print-area [data-comment-id="${CSS.escape(c.id)}"]`;
      if (c.resolved) return `${sel}{background:none;border-bottom:0;cursor:text}`;
      if (c.id === activeCommentId) return `${sel}{background:rgba(245,158,11,0.42)}`;
      return '';
    })
    .join('');

  // Tools → Word count, read only while it shows (an editor still being made has no text to read yet).
  const counts = (() => {
    if (dialog !== 'words' || !editorNow) return { characters: 0, withoutSpaces: 0, paragraphs: 0 };
    try {
      const text = editorNow.getText({ blockSeparator: '\n' });
      return { characters: editorNow.storage.characterCount.characters(), withoutSpaces: text.replace(/\s/g, '').length, paragraphs: text.split('\n').filter((l) => l.trim()).length };
    } catch {
      return { characters: 0, withoutSpaces: 0, paragraphs: 0 };
    }
  })();
  const selectionText = dialog === 'words' && editorNow && !editorNow.state.selection.empty ? editorNow.state.doc.textBetween(editorNow.state.selection.from, editorNow.state.selection.to, ' ') : '';
  const sheetStats = kind === 'sheet' && activeDoc?.sheetData ? statsOf(activeDoc.sheetData, { ...sheetSel.range, r0: 0, r1: Math.max(0, (activeDoc.sheetData.rows ?? 1) - 1), c1: sheetSel.range.c0 }, evaluateSheet(activeDoc.sheetData.cells)) : null;

  return (
    <div className="wing-content-clean workspace-wing" ref={wingRef}>
      <style>{commentStyles}</style>
      {/* Top view selector */}
      <div className="workspace-topbar">
        <SegmentedControl
          ariaLabel="Workspace view"
          value={activeView}
          onChange={setActiveView}
          options={[
            { value: 'doc', label: 'Document Canvas', icon: <FileText size={14} /> },
            { value: 'kanban', label: 'Creative Flow Kanban', icon: <LayoutGrid size={14} /> },
            { value: 'worlds', label: 'Worlds', icon: <MapIcon size={14} /> },
          ]}
        />

        {activeView === 'doc' && activeDoc && (
          <div className="workspace-saved">
            {isTiptapDoc && (
              <>
                <button type="button" className="workspace-saved-words" onClick={() => setDialog('words')} title="Word count (Ctrl+Shift+C)">
                  {wordCount} words
                </button>
                <span>·</span>
              </>
            )}
            <span>Saved {activeDoc.updatedAt}</span>
          </div>
        )}
      </div>

      {activeView === 'doc' && activeDoc && (
        <div className="workspace-menubar-row">
          <MenuBar menus={menus} onSearch={() => setDialog('search')} />

          <div className="workspace-menubar-right">
            <PageShareControl doc={activeDoc} onUpdateDoc={onUpdateDoc} />
            {isTiptapDoc && (
              <>
                <button type="button" className="btn-modern-ghost" onClick={() => setPageFontsOpen(true)} title="Fonts for this page" style={{ fontSize: '0.75rem', padding: '0.25rem 0.6rem' }}>
                  <span style={{ fontFamily: fontStack(docHeadingFont) ?? 'inherit', fontWeight: 600, fontSize: '0.9375rem' }}>Aa</span> Fonts
                </button>
                {live && (
                  <span className="live-pill" data-here={roomPeers.length > 0 ? '' : undefined} title={roomPeers.length > 0 ? 'You’re editing this page together: what you each type shows in the other’s window.' : 'Anyone who opens this page now edits it together with you.'}>
                    <span className="live-pill__dot" aria-hidden="true" />
                    {roomPeers.length > 0 ? `Live · ${roomPeers.map((p) => p.user.name).join(', ')}` : 'Live'}
                  </span>
                )}
                {liveEditing && roomState === 'unavailable' && onlineNow && (
                  <span className="t-footnote" style={{ color: 'var(--text-faint)' }} title="Live editing needs the latest online setup (Settings → Online setup, the owner runs it). Until then, changes reach the others as they’re saved, every few seconds.">
                    Not live yet
                  </span>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger render={<button type="button" className="workspace-mode" title="Editing or viewing" />}>
                    <PencilLine size={12} /> {docMode === 'editing' ? 'Editing' : 'Viewing'}
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem disabled={viewOnly} onClick={() => setDocMode('editing')}>
                      {docMode === 'editing' ? '✓ ' : ''}Editing{viewOnly ? ' (shared with you to view)' : ''}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setDocMode('viewing')}>{docMode === 'viewing' ? '✓ ' : ''}Viewing (read only)</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            )}
          </div>
        </div>
      )}

      {activeView === 'doc' && activeDoc && isTiptapDoc && activeEditor && !activeEditor.isDestroyed && <DocToolbar editor={activeEditor} disabled={docMode === 'viewing' || viewOnly} onLink={openLinkDialog} onComment={handleStartComment} onImage={() => imageInputRef.current?.click()} onPrint={handlePrint} />}

      <input ref={importInputRef} type="file" hidden accept={kind === 'sheet' ? '.xlsx,.xlsm,.csv,.tsv,.txt' : '.docx,.html,.htm,.md,.markdown,.txt'} onChange={(e) => void handleImportFile(e)} />

      {notice && activeView === 'doc' && (
        <div className="workspace-notice" data-tone={notice.tone} role={notice.tone === 'error' ? 'alert' : 'status'}>
          {notice.tone === 'error' ? <AlertCircle size={14} /> : <Info size={14} />}
          <span>{notice.text}</span>
          <button type="button" className="btn-modern-ghost" aria-label="Close" onClick={() => setNotice(null)}>
            <X size={12} />
          </button>
        </div>
      )}

      {find.open && isTiptapDoc && activeView === 'doc' && (
        <div className="surface-panel workspace-find" role="search">
          <FileSearch size={13} style={{ color: 'var(--text-faint)' }} />
          <input
            ref={findInputRef}
            className="office-input"
            aria-label="Find"
            value={find.query}
            onChange={(e) => setFind((f) => ({ ...f, query: e.target.value, count: null, index: -1 }))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                goToMatch(e.shiftKey ? -1 : 1);
              } else if (e.key === 'Escape') {
                setFind((f) => ({ ...f, open: false }));
                activeEditor?.commands.focus();
              }
            }}
            placeholder="Find in page"
          />
          {find.replace && <input className="office-input" aria-label="Replace with" value={find.replacement} onChange={(e) => setFind((f) => ({ ...f, replacement: e.target.value }))} placeholder="Replace with" />}
          <span className="workspace-find-count">{find.count === null ? '' : find.count === 0 ? 'No matches' : `${find.index + 1} of ${find.count}`}</span>
          <button type="button" className="btn-modern-ghost workspace-find-btn" onClick={() => goToMatch(-1)} aria-label="Previous match" title="Previous (Shift+Enter)">
            <ChevronUp size={13} />
          </button>
          <button type="button" className="btn-modern-ghost workspace-find-btn" onClick={() => goToMatch(1)} aria-label="Next match" title="Next (Enter)">
            <ChevronDown size={13} />
          </button>
          <label className="workspace-find-case">
            <input type="checkbox" checked={find.matchCase} onChange={(e) => setFind((f) => ({ ...f, matchCase: e.target.checked, count: null, index: -1 }))} /> Match case
          </label>
          {find.replace && (
            <>
              <button type="button" className="btn-modern-ghost workspace-find-btn" onClick={handleReplaceOne}>
                Replace
              </button>
              <button type="button" className="btn-modern-ghost workspace-find-btn" onClick={handleReplaceAll}>
                Replace all
              </button>
            </>
          )}
          {!find.replace && canEdit && (
            <button type="button" className="btn-modern-ghost workspace-find-btn" onClick={() => setFind((f) => ({ ...f, replace: true }))}>
              Replace…
            </button>
          )}
          <button aria-label="Close find" className="btn-modern-ghost workspace-find-btn" style={{ marginLeft: 'auto' }} onClick={() => setFind((f) => ({ ...f, open: false }))}>
            <X size={12} />
          </button>
        </div>
      )}

      {activeView === 'doc' && (
        <div className="workspace-body">
          {!activeDoc && pagesProblem && (
            // The account couldn't be read: never "No pages yet", which looks as if everything were gone.
            <div className="workspace-empty" data-tone="problem" role="alert">
              <p style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem', marginBottom: '0.5rem', color: 'var(--text-primary)' }}>
                <AlertCircle size={15} style={{ color: 'var(--amber)' }} /> Your pages couldn’t be opened
              </p>
              <p style={{ marginBottom: '1rem' }}>{pagesProblem.replace(/^Your \w+ couldn’t be opened from your account\. /, '')}</p>
              {onRetryPages && (
                <button type="button" className="btn-modern-secondary" onClick={onRetryPages}>
                  <RotateCcw size={14} /> Try again now
                </button>
              )}
            </div>
          )}
          {!activeDoc && !pagesProblem && (
            <div className="workspace-empty">
              <Spot kind="pages" />
              <p style={{ marginBottom: '1rem' }}>No pages yet. Start one:</p>
              <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center', flexWrap: 'wrap' }}>
                <button type="button" className="btn-modern-secondary" onClick={() => handleNewPage(undefined, 'doc')}>
                  <FileText size={14} /> Document
                </button>
                <button type="button" className="btn-modern-secondary" onClick={() => handleNewPage(undefined, 'sheet')}>
                  <Table size={14} /> Spreadsheet
                </button>
                <button type="button" className="btn-modern-secondary" onClick={() => handleNewPage(undefined, 'slides')}>
                  <Presentation size={14} /> Presentation
                </button>
              </div>
            </div>
          )}
          {activeDoc && (
            <div ref={docPaneRef} onMouseMove={handlePaneMouseMove} className="workspace-pane" data-kind={kind}>
              <PresenceCanvas users={allUsers} currentUserId={currentUser.id} othersOnThisDoc={combinedOthersOnThisDoc} allOnline={combinedAllOnline} />
              <LiveblocksBridge docId={activeDoc.id} currentUser={currentUser} localPosition={localPosition} onPeersChange={setLiveblocksPeers} />

              {/* Page cover */}
              <div className="doc-hero" style={activeDoc.coverImage ? { backgroundImage: `url(${activeDoc.coverImage})`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined}>
                <div className="doc-hero-actions">
                  <button type="button" onClick={() => coverInputRef.current?.click()} className="btn-modern-ghost" style={{ fontSize: '0.75rem', padding: '0.3rem 0.6rem' }} disabled={!canEdit}>
                    <ImagePlus size={13} /> {activeDoc.coverImage ? 'Change cover' : 'Add cover'}
                  </button>
                  <button type="button" onClick={() => setGifPicker('cover')} className="btn-modern-ghost" style={{ fontSize: '0.75rem', padding: '0.3rem 0.6rem' }} disabled={!canEdit}>
                    <Film size={13} /> GIF cover
                  </button>
                  {activeDoc.coverImage && canEdit && (
                    <button type="button" onClick={() => onUpdateDoc(activeDoc.id, { coverImage: undefined })} className="btn-modern-ghost" style={{ fontSize: '0.75rem', padding: '0.3rem 0.5rem' }} title="Remove cover" aria-label="Remove cover">
                      <X size={13} />
                    </button>
                  )}
                </div>
                <input ref={coverInputRef} type="file" accept="image/*" onChange={handleCoverFileChange} style={{ display: 'none' }} />
                <input ref={imageInputRef} type="file" accept="image/*" onChange={handleInsertImage} style={{ display: 'none' }} />
              </div>

              <div
                className="doc-typeset"
                style={{ padding: '0 2rem 3rem', ['--doc-heading-font' as string]: fontStack(docHeadingFont), ['--doc-body-font' as string]: fontStack(docBodyFont) } as React.CSSProperties}
              >
                <Popover open={iconPickerOpen} onOpenChange={setIconPickerOpen}>
                  <PopoverTrigger render={<button type="button" className="doc-icon-badge" title="Change icon" disabled={!canEdit} />}>{activeDoc.icon || '📄'}</PopoverTrigger>
                  <PopoverContent align="start" className="w-auto">
                    <IconChoiceGrid selected={activeDoc.icon || '📄'} onPick={handlePickIcon} />
                  </PopoverContent>
                </Popover>

                {/* A long title wraps onto more lines rather than being cut off; Enter goes on to the page. */}
                <textarea
                  ref={titleRef}
                  aria-label="Page title"
                  className="doc-title-input"
                  rows={1}
                  value={activeDoc.title}
                  readOnly={!canEdit}
                  onChange={(e) => onUpdateDoc(activeDoc.id, { title: e.target.value.replace(/[\r\n]+/g, ' ') })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (isTiptapDoc) activeEditor?.commands.focus('start');
                    }
                  }}
                />

                {/* What it is and its tags */}
                <div className="doc-meta-row">
                  <span className="badge-clean badge-indigo" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                    {kind === 'sheet' ? (
                      <>
                        <Table size={11} /> SHEET
                      </>
                    ) : kind === 'slides' ? (
                      <>
                        <Presentation size={11} /> SLIDES
                      </>
                    ) : (
                      <>
                        <FileText size={11} /> DOCUMENT
                      </>
                    )}
                  </span>
                  {activeDoc.tags.map((tag, i) => (
                    <span key={tag} className={`badge-clean ${['badge-emerald', 'badge-amber', 'badge-violet'][i % 3]}`}>
                      {tag}
                    </span>
                  ))}
                  {activeDoc.googleFile && (
                    <a className="doc-google-link" href={activeDoc.googleFile.url} target="_blank" rel="noreferrer" title="The copy in Google, made from this page">
                      In {activeDoc.googleFile.kind === 'spreadsheet' ? 'Google Sheets' : 'Google Docs'}
                    </a>
                  )}
                  {activeDoc.slopScore != null && <span style={{ fontSize: '0.75rem', color: 'var(--accent-emerald)', marginLeft: 'auto' }}>no-ai-slop: {activeDoc.slopScore}% human-grade</span>}
                </div>

                {worldAsk === 'area' && (
                  <Suspense fallback={null}>
                    <ModuleDialog open initial={activeDoc.worldModule ?? null} onOpenChange={(o) => !o && setWorldAsk(null)} onSave={(worldModule: WorldModule) => onUpdateDoc(activeDoc.id, { worldModule, updatedAt: today() })} />
                  </Suspense>
                )}
                {/* Live modules: shown by default, so what's there is never hidden behind a menu; View → Live modules turns them off */}
                {showModules && (
                  <div style={{ marginBottom: '1.5rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.6rem' }}>
                      <span style={{ fontSize: '0.6875rem', color: 'var(--text-faint)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                        <Sparkles size={12} /> Live Modules
                      </span>
                      <DropdownMenu>
                        <DropdownMenuTrigger render={<button className="btn-modern-ghost" style={{ fontSize: '0.75rem', padding: '0.2rem 0.5rem' }} disabled={!canEdit} />}>
                          <Plus size={12} /> Add Module
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {availableToAdd.length === 0 && <DropdownMenuItem disabled>All modules added</DropdownMenuItem>}
                          {availableToAdd.map((m) => (
                            <DropdownMenuItem key={m.type} onClick={() => addModule(m.type)}>
                              {m.icon} {m.label}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>

                    {(!activeDoc.modules || activeDoc.modules.length === 0) && (
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-faint)', padding: '0.75rem', border: '1px dashed var(--border-medium)', borderRadius: 'var(--radius-sm)', textAlign: 'center' }}>
                        No live modules on this page yet — add a progress dashboard, kanban board, code sample, architecture diagram or one of your worlds.
                      </div>
                    )}

                    {(activeDoc.modules || []).map((type) => (
                      <div key={type} style={{ position: 'relative', marginBottom: '0.75rem' }} className="workspace-module-card">
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.35rem' }}>
                          <span style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                            {moduleMeta[type].icon} {moduleMeta[type].label}
                          </span>
                          {canEdit && (
                            <button onClick={() => removeModule(type)} className="workspace-module-remove" title="Remove module" aria-label="Remove module">
                              <X size={12} />
                            </button>
                          )}
                        </div>
                        {type === 'dashboard' && <ProgressDashboardBlock user={currentUser} />}
                        {type === 'kanban' && (
                          <KanbanBlockEmbed
                            key={activeDoc.id}
                            currentUser={currentUser}
                            allUsers={allUsers}
                            boardId={activeDoc.kanbanBoardId}
                            onSelectBoard={(pickedId) => onUpdateDoc(activeDoc.id, { kanbanBoardId: pickedId, updatedAt: today() })}
                            onOpenInTab={() => setActiveView('kanban')}
                            view={activeDoc.kanbanView}
                            size={activeDoc.kanbanSize}
                            onChangeSettings={(settings) =>
                              onUpdateDoc(activeDoc.id, {
                                ...(settings.view ? { kanbanView: settings.view } : {}),
                                ...(settings.size ? { kanbanSize: settings.size } : {}),
                              })
                            }
                          />
                        )}
                        {type === 'code' && <CodeBlockEmbed filename="citadel-theme.scss" language="scss" code={'.example {\n  color: var(--accent-primary);\n}'} />}
                        {type === 'archify' && <ArchifyModule />}
                        {type === 'world' &&
                          (activeDoc.worldModule ? (
                            <Suspense fallback={<div className="world-module-pending">{activeDoc.worldModule.label}</div>}>
                              <WorldModuleView module={activeDoc.worldModule} editable={canEdit} grip={false} onChange={(worldModule) => onUpdateDoc(activeDoc.id, { worldModule, updatedAt: today() })} />
                            </Suspense>
                          ) : (
                            <button type="button" className="btn-modern-secondary" disabled={!canEdit} onClick={() => setWorldAsk('area')}>
                              <Globe2 size={13} /> Choose a world…
                            </button>
                          ))}
                      </div>
                    ))}
                  </div>
                )}

                {kind === 'sheet' ? (
                  <div className="doc-print-area doc-print-area--sheet">
                    <SheetGrid
                      key={activeDoc.id}
                      ref={sheetRef}
                      data={activeDoc.sheetData || { rows: 12, cols: 8, cells: {} }}
                      readOnly={!canEdit}
                      showFormulaBar={showFormulaBar}
                      showFormulas={showFormulas}
                      zoom={zoomLevel}
                      onSelectionChange={onSheetSelection}
                      onChange={(sheetData: SheetData) => onUpdateDoc(activeDoc.id, { sheetData, updatedAt: today() })}
                    />
                  </div>
                ) : kind === 'slides' ? (
                  <SlideDeckEditor
                    key={activeDoc.id}
                    ref={deckRef}
                    data={activeDoc.slideData || { slides: [], theme: 'obsidian' }}
                    onStateChange={setDeckState}
                    onChange={(slideData: SlideData) => onUpdateDoc(activeDoc.id, { slideData, updatedAt: today() })}
                  />
                ) : (
                  /* The page's rich text */
                  <div
                    className="doc-print-area"
                    spellCheck={spellCheckEnabled}
                    style={{ zoom: `${zoomLevel}%` } as React.CSSProperties}
                    onClick={(e) => {
                      // A world card's link: opened when reading, or with Ctrl or ⌘ while writing.
                      const ref = (e.target as Element).closest?.('[data-world-ref]');
                      if (!ref || (docMode !== 'viewing' && !e.ctrlKey && !e.metaKey)) return;
                      e.preventDefault();
                      const problem = openWorldRef(ref);
                      if (problem) setWorldRefProblem(problem);
                    }}
                    onMouseOver={(e) => {
                      const ref = (e.target as Element).closest?.('[data-world-ref]') as HTMLElement | null;
                      if (!ref || ref.title) return;
                      const t = worldRefTarget(ref.getAttribute('data-world-ref'));
                      ref.title = 'problem' in t ? t.problem : `${t.card.name} in ${t.world.name} · ${docMode === 'viewing' ? 'click' : 'Ctrl+click'} to open its card`;
                    }}
                  >
                    <WorldRefPickerHost />
                    {worldAsk === 'inline' && (
                      <Suspense fallback={null}>
                        <ModuleDialog
                          open
                          onOpenChange={(o) => !o && setWorldAsk(null)}
                          onSave={(m: WorldModule) => {
                            if (activeEditor && !activeEditor.isDestroyed) activeEditor.chain().focus().insertContent({ type: 'worldModule', attrs: m }).run();
                          }}
                        />
                      </Suspense>
                    )}
                    {worldRefProblem && (
                      <div className="page-world-problem" role="status">
                        {worldRefProblem}{' '}
                        <button type="button" className="btn-modern-ghost" onClick={() => setWorldRefProblem('')}>
                          OK
                        </button>
                      </div>
                    )}
                    {liveEditing && roomState === 'joining' ? (
                      <div className="t-footnote" style={{ padding: '1.5rem 0', color: 'var(--text-muted)' }}>
                        Opening the page for editing together…
                      </div>
                    ) : (
                      <EditorProvider
                        key={`${activeDoc.id}${live ? ':live' : ''}`}
                        content={live ? undefined : activeDoc.content}
                        collaboration={live ? { doc: live.doc, awareness: live.awareness, user: { name: shortName(currentUser.name) || currentUser.name, color: cursorColor(currentUser.id) } } : undefined}
                        editable={docMode !== 'viewing'}
                        className={showNonPrinting ? 'show-pilcrows' : undefined}
                        extensions={PAGE_EXTENSIONS}
                        placeholder="Start writing, or press '/' for commands..."
                        onCreate={({ editor }) => {
                          // The first one in a live page puts the saved text in; everyone after opens on it.
                          if (live?.needsSeed) {
                            editor.commands.setContent(activeDoc.content, { emitUpdate: false });
                            live.markSeeded();
                          }
                          setWordCount(editor.storage.characterCount.words());
                          wordsSeen.current = { docId: activeDoc.id, words: editor.storage.characterCount.words() };
                          editorWrote.current = { docId: activeDoc.id, html: [] };
                          setActiveEditor(editor);
                        }}
                        onUpdate={({ editor, transaction }) => {
                          const count = editor.storage.characterCount.words();
                          setWordCount(count);
                          // Words typed here count in the Temple (Dexterity · Output); pastes, restored versions and what
                          // the others type in a live page don't.
                          const seen = wordsSeen.current;
                          if (seen?.docId === activeDoc.id && !(live && isChangeOrigin(transaction))) noteWordsWritten(activeDoc.id, activeDoc.title, count - seen.words);
                          wordsSeen.current = { docId: activeDoc.id, words: count };
                          const html = editor.getHTML();
                          const wrote = editorWrote.current;
                          if (wrote?.docId === activeDoc.id) wrote.html = [...wrote.html.slice(-29), html];
                          onUpdateDoc(activeDoc.id, { content: html, updatedAt: today() });
                        }}
                      >
                        <EditorFloatingMenu>
                          <EditorNodeHeading1 hideName />
                          <EditorNodeHeading2 hideName />
                          <EditorNodeBulletList hideName />
                          <EditorNodeOrderedList hideName />
                          <EditorNodeTaskList hideName />
                          <EditorNodeQuote hideName />
                          <EditorNodeCode hideName />
                          <EditorNodeTable hideName />
                        </EditorFloatingMenu>
                        <EditorBubbleMenu>
                          <EditorSelector title="Text">
                            <EditorNodeText />
                            <EditorNodeHeading1 />
                            <EditorNodeHeading2 />
                            <EditorNodeHeading3 />
                            <EditorNodeBulletList />
                            <EditorNodeOrderedList />
                            <EditorNodeTaskList />
                            <EditorNodeQuote />
                          </EditorSelector>
                          <SelectionFontMenu />
                          {/* hideName: this is a compact horizontal bar, not the vertical dropdown list EditorSelector's
                              items above are meant for; without it each button renders at w-full. */}
                          <EditorFormatBold hideName />
                          <EditorFormatItalic hideName />
                          <EditorFormatUnderline hideName />
                          <EditorFormatStrike hideName />
                          <EditorFormatCode hideName />
                          <EditorLinkSelector />
                          {canEdit && (
                            <button type="button" className="flex gap-2" onClick={handleStartComment} title="Comment (Ctrl+Alt+M)" aria-label="Comment" style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', display: 'flex', alignItems: 'center', padding: '0.35rem 0.5rem' }}>
                              <MessageSquare size={14} />
                            </button>
                          )}
                          <EditorClearFormatting />
                        </EditorBubbleMenu>
                        {createPortal(
                          <EditorTableMenu>
                            <EditorTableColumnMenu>
                              <EditorTableColumnBefore />
                              <EditorTableColumnAfter />
                              <EditorTableColumnDelete />
                            </EditorTableColumnMenu>
                            <EditorTableRowMenu>
                              <EditorTableRowBefore />
                              <EditorTableRowAfter />
                              <EditorTableRowDelete />
                            </EditorTableRowMenu>
                            <EditorTableGlobalMenu>
                              <EditorTableHeaderColumnToggle />
                              <EditorTableHeaderRowToggle />
                              <EditorTableMergeCells />
                              <EditorTableSplitCell />
                              <EditorTableDelete />
                            </EditorTableGlobalMenu>
                          </EditorTableMenu>,
                          document.body,
                        )}
                      </EditorProvider>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {marginShown && activeDoc && (
            <CommentsMargin
              editor={activeEditor}
              comments={activeDoc.comments ?? []}
              activeId={activeCommentId}
              onActivate={setActiveCommentId}
              pending={pendingComment}
              onCancelPending={() => setPendingComment(null)}
              onSubmitPending={handleSubmitComment}
              me={{ id: currentUser.id, name: currentUser.name }}
              people={allUsers}
              canComment={canEdit}
              isPageOwner={isOwner}
              onChange={setComments}
              onDelete={(id) => void handleDeleteComment(id)}
              layoutKey={`${zoomLevel}|${showModules}|${docBodyFont}|${docHeadingFont}|${activeSidePanel}|${isFullScreen}`}
            />
          )}

          {isTiptapDoc && (
            <div className="workspace-side">
              <div className="workspace-rail">
                <button className="btn-modern-ghost" data-on={activeSidePanel === 'outline' ? '' : undefined} title="Document outline" aria-label="Document outline" onClick={() => setActiveSidePanel((p) => (p === 'outline' ? null : 'outline'))}>
                  <ListTree size={15} />
                </button>
                <button className="btn-modern-ghost" data-on={activeSidePanel === 'comments' ? '' : undefined} title="All comments" aria-label="All comments" onClick={() => setActiveSidePanel((p) => (p === 'comments' ? null : 'comments'))}>
                  <MessageSquare size={15} />
                  {(activeDoc?.comments ?? []).some((c) => !c.resolved) && <span className="workspace-rail-count">{(activeDoc?.comments ?? []).filter((c) => !c.resolved).length}</span>}
                </button>
                <button className="btn-modern-ghost" data-on={activeSidePanel === 'history' ? '' : undefined} title="Version history" aria-label="Version history" onClick={() => setActiveSidePanel((p) => (p === 'history' ? null : 'history'))}>
                  <History size={15} />
                </button>
              </div>

              {activeSidePanel && activeDoc && (
                <div className="surface-panel workspace-panel">
                  {activeSidePanel === 'outline' && (
                    <div>
                      <div className="workspace-panel-title">Outline</div>
                      {getHeadings().length === 0 && <div className="workspace-panel-empty">No headings yet. Add a heading (Format → Paragraph styles) to build an outline.</div>}
                      {getHeadings().map((h, i) => (
                        <button key={i} onClick={() => scrollToPos(h.pos)} className="sidebar-doc-link" style={{ paddingLeft: `${0.6 + (h.level - 1) * 0.75}rem`, fontSize: h.level === 1 ? '0.82rem' : '0.76rem', fontWeight: h.level === 1 ? 600 : 400 }}>
                          {h.text}
                        </button>
                      ))}
                    </div>
                  )}

                  {activeSidePanel === 'comments' && (
                    <div>
                      <div className="workspace-panel-title">All comments</div>
                      <AllComments
                        comments={activeDoc.comments ?? []}
                        anchored={anchoredIds}
                        filter={commentsFilter}
                        setFilter={setCommentsFilter}
                        onJump={jumpToComment}
                        onReopen={(id) => handleResolveComment(id, false)}
                        onResolve={(id) => handleResolveComment(id, true)}
                        onDelete={(id) => void handleDeleteComment(id)}
                        canComment={canEdit}
                        people={allUsers}
                      />
                    </div>
                  )}

                  {activeSidePanel === 'history' && (
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.6rem' }}>
                        <span className="workspace-panel-title" style={{ marginBottom: 0 }}>
                          Version history
                        </span>
                        <button onClick={handleSaveVersion} className="btn-modern-ghost" style={{ fontSize: '0.6875rem', padding: '0.15rem 0.4rem' }} disabled={!canEdit}>
                          <Save size={11} /> Save
                        </button>
                      </div>
                      <div style={{ fontSize: '0.6875rem', color: 'var(--text-faint)', marginBottom: '0.5rem' }}>Versions save themselves every ten minutes while you write, and whenever you press Save (Ctrl+S).</div>
                      {(!activeDoc.versions || activeDoc.versions.length === 0) && <div className="workspace-panel-empty">No saved versions yet.</div>}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                        {(activeDoc.versions || [])
                          .slice()
                          .reverse()
                          .map((v) => (
                            <div key={v.id} className="surface-panel" style={{ padding: '0.5rem 0.6rem' }}>
                              <div style={{ fontSize: '0.75rem', color: 'var(--text-main)', marginBottom: '0.3rem' }}>
                                {new Date(v.timestamp).toLocaleString(dateLocale())} {v.label ? `— ${v.label}` : ''}
                              </div>
                              <div style={{ display: 'flex', gap: '0.3rem' }}>
                                <button onClick={() => handlePreviewVersion(v)} className="btn-modern-ghost" style={{ fontSize: '0.6875rem', padding: '0.15rem 0.4rem' }}>
                                  Preview
                                </button>
                                <button onClick={() => handleRestoreVersion(v)} className="btn-modern-ghost" style={{ fontSize: '0.6875rem', padding: '0.15rem 0.4rem' }} disabled={!canEdit}>
                                  <RotateCcw size={11} /> Restore
                                </button>
                              </div>
                            </div>
                          ))}
                      </div>
                      <button onClick={handleBackToCurrent} className="btn-modern-ghost" style={{ fontSize: '0.6875rem', padding: '0.2rem 0.4rem', marginTop: '0.5rem', width: '100%' }}>
                        Back to current
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {activeDoc && (
        <PageFontsDialog
          open={pageFontsOpen}
          onClose={() => setPageFontsOpen(false)}
          pageTitle={activeDoc.title}
          heading={activeDoc.headingFont}
          body={activeDoc.bodyFont}
          onChange={({ heading, body }) => onUpdateDoc(activeDoc.id, { headingFont: heading, bodyFont: body, updatedAt: today() })}
        />
      )}

      <GifPickerDialog
        open={gifPicker !== null}
        purpose={gifPicker === 'cover' ? 'cover' : 'document'}
        currentUserId={currentUser.id}
        onClose={() => setGifPicker(null)}
        onPick={(gif: GifItem) => {
          if (!activeDoc) return;
          if (gifPicker === 'cover') onUpdateDoc(activeDoc.id, { coverImage: gif.url, updatedAt: today() });
          else activeEditor?.chain().focus().setImage({ src: gif.url, alt: gif.title, title: gif.title }).run();
        }}
      />

      {activeView === 'worlds' && (
        <Suspense fallback={<div className="hud-panel" style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>Opening your worlds…</div>}>
          <WorldsTab />
        </Suspense>
      )}

      {activeView === 'kanban' && (
        <div style={{ width: '100%' }}>
          <KanbanStudioBoard currentUser={currentUser} allUsers={allUsers} />
        </div>
      )}

      {activeDoc && (
        <GoogleDocsDialog
          open={googleDialog !== null}
          onClose={() => setGoogleDialog(null)}
          mode={googleDialog ?? 'import'}
          kind={kind === 'sheet' ? 'spreadsheet' : 'document'}
          personId={currentUser.id}
          pageTitle={activeDoc.title}
          existing={activeDoc.googleFile}
          makeFile={async () => {
            const doc = currentDoc()!;
            return kind === 'sheet' ? sheetAsXlsx(doc.sheetData ?? { rows: 0, cols: 0, cells: {} }, doc.title) : docxFromPage(doc);
          }}
          onExported={(googleFile) => onUpdateDoc(activeDoc.id, { googleFile })}
          onImport={handleGoogleImport}
        />
      )}

      <MenuSearchDialog open={dialog === 'search'} onClose={() => setDialog(null)} menus={menus} />
      <ShortcutsDialog open={dialog === 'shortcuts'} onClose={() => setDialog(null)} menus={menus} extra={EDITOR_KEYS} />

      <Dialog open={dialog === 'about'} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>The Workspace</DialogTitle>
            <DialogDescription>
              Documents, spreadsheets and presentations in LiferOS. Pages open and save Word, Excel, Google Docs and Google Sheets files, print and save as PDF, and keep comments, versions and live editing with the people you share them with. They’re
              yours until you share them.
            </DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === 'words'} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Word count</DialogTitle>
          </DialogHeader>
          <div className="office-stats">
            {selectionText && (
              <>
                <span>Words in the selection</span>
                <span>{(selectionText.match(/\S+/g) ?? []).length}</span>
              </>
            )}
            <span>Words</span>
            <span>{wordCount}</span>
            <span>Characters</span>
            <span>{counts.characters}</span>
            <span>Characters without spaces</span>
            <span>{counts.withoutSpaces}</span>
            <span>Paragraphs</span>
            <span>{counts.paragraphs}</span>
            <span>Reading time</span>
            <span>about {Math.max(1, Math.round(wordCount / 230))} min</span>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === 'details'} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Details</DialogTitle>
          </DialogHeader>
          {activeDoc && (
            <div className="office-stats">
              <span>Name</span>
              <span>{activeDoc.title || 'Untitled'}</span>
              <span>Kind</span>
              <span>{kind === 'sheet' ? 'Spreadsheet' : kind === 'slides' ? 'Presentation' : 'Document'}</span>
              <span>Notebook</span>
              <span>{notebooks.find((n) => n.id === activeDoc.notebookId)?.name ?? 'Unfiled'}</span>
              <span>Owner</span>
              <span>{activeDoc.ownerId ? (allUsers[activeDoc.ownerId]?.name ?? 'Someone else') : isOwner ? 'You' : '—'}</span>
              <span>Shared with</span>
              <span>{activeDoc.sharedWith?.length ? activeDoc.sharedWith.map((s) => `${allUsers[s.personId]?.name ?? 'Someone'} (${s.role === 'editor' ? 'can edit' : 'can view'})`).join(', ') : 'No one'}</span>
              <span>Last changed</span>
              <span>{activeDoc.updatedAt}</span>
              {kind === 'doc' && (
                <>
                  <span>Words</span>
                  <span>{wordCount}</span>
                  <span>Comments</span>
                  <span>{(activeDoc.comments ?? []).filter((c) => !c.resolved).length} open, {(activeDoc.comments ?? []).filter((c) => c.resolved).length} resolved</span>
                  <span>Versions kept</span>
                  <span>{activeDoc.versions?.length ?? 0}</span>
                  <span>Page setup</span>
                  <span>{setup ? `${PAPER[setup.paper].label}, ${setup.orientation === 'landscape' ? 'landscape' : 'portrait'}, ${setup.margin} cm margins` : ''}</span>
                </>
              )}
              {kind === 'sheet' && activeDoc.sheetData && (
                <>
                  <span>Size</span>
                  <span>
                    {activeDoc.sheetData.rows} rows × {activeDoc.sheetData.cols} columns, {Object.keys(activeDoc.sheetData.cells).length} filled
                  </span>
                </>
              )}
              {kind === 'slides' && (
                <>
                  <span>Slides</span>
                  <span>{activeDoc.slideData?.slides.length ?? 0}</span>
                </>
              )}
              {activeDoc.googleFile && (
                <>
                  <span>In Google</span>
                  <span>
                    <a href={activeDoc.googleFile.url} target="_blank" rel="noreferrer" className="office-inline-link">
                      Open the copy
                    </a>{' '}
                    (sent {new Date(activeDoc.googleFile.at).toLocaleString(dateLocale())})
                  </span>
                </>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === 'stats'} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Column stats</DialogTitle>
            <DialogDescription>Column {rangeLabel({ ...sheetSel.range, r0: 0, r1: 0, c1: sheetSel.range.c0 }).replace(/\d+/g, '')}, every row.</DialogDescription>
          </DialogHeader>
          {sheetStats && (
            <div className="office-stats">
              <span>Cells filled</span>
              <span>{sheetStats.filled}</span>
              <span>Numbers</span>
              <span>{sheetStats.count}</span>
              <span>Sum</span>
              <span>{sheetStats.count ? sheetStats.sum.toLocaleString(dateLocale()) : '–'}</span>
              <span>Average</span>
              <span>{sheetStats.average === null ? '–' : sheetStats.average.toLocaleString(dateLocale(), { maximumFractionDigits: 4 })}</span>
              <span>Smallest</span>
              <span>{sheetStats.min === null ? '–' : sheetStats.min.toLocaleString(dateLocale())}</span>
              <span>Largest</span>
              <span>{sheetStats.max === null ? '–' : sheetStats.max.toLocaleString(dateLocale())}</span>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === 'page-setup'} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Page setup</DialogTitle>
            <DialogDescription>For printing, PDF, Word and Google Docs.</DialogDescription>
          </DialogHeader>
          {pageSetupDraft && (
            <div className="office-dialog-body">
              <label className="office-field">
                <span>Paper</span>
                <select className="office-input" value={pageSetupDraft.paper} onChange={(e) => setPageSetupDraft({ ...pageSetupDraft, paper: e.target.value as PageSetup['paper'] })}>
                  {(Object.keys(PAPER) as PageSetup['paper'][]).map((p) => (
                    <option key={p} value={p}>
                      {PAPER[p].label}
                    </option>
                  ))}
                </select>
              </label>
              <fieldset className="office-choice office-choice--row">
                <legend>Orientation</legend>
                {(['portrait', 'landscape'] as const).map((o) => (
                  <label key={o}>
                    <input type="radio" name="orientation" checked={pageSetupDraft.orientation === o} onChange={() => setPageSetupDraft({ ...pageSetupDraft, orientation: o })} />
                    <span>{o === 'portrait' ? 'Portrait' : 'Landscape'}</span>
                  </label>
                ))}
              </fieldset>
              <label className="office-field">
                <span>Margins</span>
                <select className="office-input" value={MARGINS.some((m) => m.value === pageSetupDraft.margin) ? pageSetupDraft.margin : 'custom'} onChange={(e) => e.target.value !== 'custom' && setPageSetupDraft({ ...pageSetupDraft, margin: Number(e.target.value) })}>
                  {MARGINS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                  {!MARGINS.some((m) => m.value === pageSetupDraft.margin) && <option value="custom">{pageSetupDraft.margin} cm</option>}
                </select>
              </label>
              <DialogFooter>
                <button type="button" className="btn-modern-ghost" onClick={() => setDialog(null)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn-modern-primary"
                  onClick={() => {
                    if (activeDoc) onUpdateDoc(activeDoc.id, { pageSetup: pageSetupDraft, updatedAt: today() });
                    setDialog(null);
                  }}
                >
                  Save
                </button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === 'special'} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Special characters</DialogTitle>
          </DialogHeader>
          <div className="office-chars">
            {SPECIAL_CHARS.map((char) => (
              <button key={char} type="button" onClick={() => activeEditor?.chain().focus().insertContent(char).run()} className="btn-modern-ghost" title={`Insert ${char}`}>
                {char}
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!tableDialog} onOpenChange={(o) => !o && setTableDialog(null)}>
        <DialogContent className="sm:max-w-xs">
          <DialogHeader>
            <DialogTitle>Insert a table</DialogTitle>
          </DialogHeader>
          {tableDialog && (
            <div className="office-dialog-body">
              <div className="office-dialog-row">
                <label className="office-field">
                  <span>Rows</span>
                  <input className="office-input" type="number" min={1} max={50} value={tableDialog.rows} onChange={(e) => setTableDialog({ ...tableDialog, rows: Math.max(1, Math.min(50, Number(e.target.value) || 1)) })} />
                </label>
                <label className="office-field">
                  <span>Columns</span>
                  <input className="office-input" type="number" min={1} max={12} value={tableDialog.cols} onChange={(e) => setTableDialog({ ...tableDialog, cols: Math.max(1, Math.min(12, Number(e.target.value) || 1)) })} />
                </label>
              </div>
              <label className="office-check">
                <input type="checkbox" checked={tableDialog.header} onChange={(e) => setTableDialog({ ...tableDialog, header: e.target.checked })} /> First row is a header
              </label>
              <DialogFooter>
                <button type="button" className="btn-modern-ghost" onClick={() => setTableDialog(null)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn-modern-primary"
                  onClick={() => {
                    activeEditor?.chain().focus().insertTable({ rows: tableDialog.rows, cols: tableDialog.cols, withHeaderRow: tableDialog.header }).run();
                    setTableDialog(null);
                  }}
                >
                  Insert
                </button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!linkDialog} onOpenChange={(o) => !o && setLinkDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{linkDialog?.href ? 'Change the link' : 'Insert a link'}</DialogTitle>
          </DialogHeader>
          {linkDialog && (
            <form
              className="office-dialog-body"
              onSubmit={(e) => {
                e.preventDefault();
                applyLink();
              }}
            >
              {!linkDialog.hadSelection && (
                <label className="office-field">
                  <span>Text</span>
                  <input className="office-input" value={linkDialog.text} onChange={(e) => setLinkDialog({ ...linkDialog, text: e.target.value })} placeholder="The words to show" />
                </label>
              )}
              <label className="office-field">
                <span>Address</span>
                <input className="office-input" autoFocus value={linkDialog.href} onChange={(e) => setLinkDialog({ ...linkDialog, href: e.target.value })} placeholder="https://… or an email address" />
              </label>
              <DialogFooter>
                {linkDialog.href && linkDialog.hadSelection && (
                  <button
                    type="button"
                    className="btn-modern-ghost"
                    onClick={() => {
                      activeEditor?.chain().focus().extendMarkRange('link').unsetLink().run();
                      setLinkDialog(null);
                    }}
                  >
                    Remove link
                  </button>
                )}
                <button type="button" className="btn-modern-ghost" onClick={() => setLinkDialog(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn-modern-primary" disabled={!linkDialog.href.trim() && !linkDialog.hadSelection}>
                  Apply
                </button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={imageUrlDialog !== null} onOpenChange={(o) => !o && setImageUrlDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Insert a picture by address</DialogTitle>
            <DialogDescription>The picture stays where it is on the web; the page shows it from there.</DialogDescription>
          </DialogHeader>
          {imageUrlDialog !== null && (
            <form
              className="office-dialog-body"
              onSubmit={(e) => {
                e.preventDefault();
                const src = imageUrlDialog.trim();
                if (!/^https:\/\//i.test(src)) return;
                activeEditor?.chain().focus().setImage({ src }).run();
                setImageUrlDialog(null);
              }}
            >
              <input className="office-input" autoFocus value={imageUrlDialog} onChange={(e) => setImageUrlDialog(e.target.value)} placeholder="https://…/picture.png" aria-label="Picture address" />
              {imageUrlDialog && !/^https:\/\//i.test(imageUrlDialog.trim()) && <p className="office-dialog-note">Only https addresses are shown.</p>}
              <DialogFooter>
                <button type="button" className="btn-modern-ghost" onClick={() => setImageUrlDialog(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn-modern-primary" disabled={!/^https:\/\//i.test(imageUrlDialog.trim())}>
                  Insert
                </button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};
