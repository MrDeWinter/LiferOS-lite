import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Loader2, ChevronDown, Plus, Copy, Trash2, LogOut, Globe, Lock, Columns3, RotateCcw, Check, X, LayoutDashboard, LayoutGrid, List, CalendarDays, Users, Maximize2, Scaling } from 'lucide-react';
import type { UserProfile } from '../../types';
import type { AppViewMode, ColumnId, EnergyLevel, KanbanCard, ReadyChecklistItem } from '../../types/kanban';
import { boardsProblem, retryBoards, useKanbanBoard, useKanbanBoards } from '../../lib/kanbanStore';
import { partnerFromUser } from '../../lib/kanbanPartners';
import { isDemoBoard } from '../../data/defaultKanbanData';
import { HeaderBar } from './HeaderBar';
import { KanbanColumn } from './KanbanColumn';
import { CardModal } from './CardModal';
import { NewCardModal } from './NewCardModal';
import { ReadyCheckPromptModal } from './ReadyCheckPromptModal';
import { HandoverDrawer } from './HandoverDrawer';
import { ListView } from './ListView';
import { CardContextMenu } from './CardContextMenu';
import { ArchiveView } from './ArchiveView';
import { PlannerView } from './PlannerView';
import { AssignmentsView } from './AssignmentsView';
import { ShareBoardModal } from './ShareBoardModal';
import { BoardPeople, timeAgo } from './BoardPeople';
import { EMBED_HEIGHTS, EmbedBoard, EmbedList, EmbedOverview, EmbedPeople, EmbedWeek, type EmbedSize, type EmbedView } from './EmbedViews';
import { SegmentedControl } from '../ui/SegmentedControl';
import { useBoardPresence } from '../../lib/boardPresence';
import { usePeopleOrNull } from '../../lib/people';
import { gsap, EASE, prefersReducedMotion, revealElements, useAnimatedPresence, useFlipOnChange } from '../../lib/motion';
import './kanban.css';

/**
 * Creative Flow Kanban in LiferOS's Workspace.
 *
 * The board itself is the original Intuitive Kanban (Bonsu-tech) — its App
 * component's logic below, and its components — acting as the LiferOS user
 * who is signed in. LiferOS adds several boards (private or shared),
 * custom columns, and embedding a board in a document.
 */
interface KanbanStudioBoardProps {
  currentUser: UserProfile;
  allUsers: Record<string, UserProfile>;
  /** Show this board (document embeds); otherwise the last one opened. */
  boardId?: string;
  isEmbedded?: boolean;
  onOpenInTab?: () => void;
  /** Called when the board picker changes board (document embeds remember it). */
  onBoardChange?: (boardId: string) => void;
  /** Document embeds: which view and size to show (remembered on the document). */
  embedView?: EmbedView;
  embedSize?: EmbedSize;
  onEmbedSettingsChange?: (settings: { view?: EmbedView; size?: EmbedSize }) => void;
}

const EMBED_VIEWS: { value: EmbedView; label: string; icon: React.ReactNode; title: string }[] = [
  { value: 'overview', label: 'Overview', icon: <LayoutDashboard size={13} />, title: 'Where things stand at a glance' },
  { value: 'board', label: 'Board', icon: <LayoutGrid size={13} />, title: 'Cards in their columns' },
  { value: 'list', label: 'List', icon: <List size={13} />, title: 'Every card in one list' },
  { value: 'week', label: 'This week', icon: <CalendarDays size={13} />, title: 'Deadlines day by day' },
  { value: 'people', label: 'People', icon: <Users size={13} />, title: 'Who is working on what' },
];

const EMBED_SIZES: { value: EmbedSize; label: string; hint: string }[] = [
  { value: 'small', label: 'Small', hint: 'A quick glance' },
  { value: 'medium', label: 'Medium', hint: 'Room for a few cards per column' },
  { value: 'large', label: 'Large', hint: 'The full cards, as on the board' },
];

const COLUMN_EMOJIS = ['📌', '💡', '📋', '🎯', '🛠️', '⏳', '✨', '🎉', '🔍', '🧪', '📦', '🎨', '📝', '🚀'];

export const KanbanStudioBoard: React.FC<KanbanStudioBoardProps> = ({
  currentUser,
  allUsers,
  boardId,
  isEmbedded = false,
  onOpenInTab,
  onBoardChange,
  embedView: embedViewProp,
  embedSize: embedSizeProp,
  onEmbedSettingsChange,
}) => {
  const people = useMemo(() => Object.values(allUsers).map((u) => partnerFromUser(u)), [allUsers]);
  const me = useMemo(() => partnerFromUser(currentUser), [currentUser]);
  const boardsApi = useKanbanBoards(me);
  const visibleRequested = boardId && boardsApi.boards.some((b) => b.id === boardId) ? boardId : null;
  const activeBoardId = visibleRequested ?? boardsApi.activeBoardId;

  // A document embed that hasn't been given a board yet shows the last one
  // opened — record that choice on the document straight away, so the page
  // keeps *its* board instead of following whichever board is opened next.
  useEffect(() => {
    if (isEmbedded && !boardId && activeBoardId && onBoardChange) onBoardChange(activeBoardId);
  }, [isEmbedded, boardId, activeBoardId, onBoardChange]);

  const {
    board,
    cards,
    archivedCards,
    partners,
    activities,
    currentPartner,
    onlinePartnerIds,
    isLoading,
    boardMeta,
    updateBoardMeta,
    columns,
    updateColumn,
    addColumn,
    deleteColumn,
    moveColumn,
    createCard,
    updateCard,
    moveCard,
    deleteCard,
    archiveCard,
    restoreCard,
    permanentlyDeleteCard,
    emptyArchive,
    reorderCards,
    resetBoard,
    availableTags,
    addTag,
    editTag,
    deleteTag,
    tagStyles,
    updateTagStyle,
    addHandoverNote,
    updateSharing,
  } = useKanbanBoard(activeBoardId, me, people);

  // ---- The original App's state -------------------------------------------

  // Filters & Views
  const [activeEnergyFilter, setActiveEnergyFilter] = useState<EnergyLevel | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightBottlenecks, setHighlightBottlenecks] = useState(false);
  const [viewMode, setViewMode] = useState<AppViewMode>('board');

  // Modals, Drawers & Context Menu
  const [editingCard, setEditingCard] = useState<KanbanCard | null>(null);
  const [isNewCardModalOpen, setIsNewCardModalOpen] = useState(false);
  const [newCardTargetColumn, setNewCardTargetColumn] = useState<ColumnId>('idea');
  const [newCardInitialDueDate, setNewCardInitialDueDate] = useState<string>('');
  const [newCardInitialDueTime, setNewCardInitialDueTime] = useState<string>('17:00');
  const [isHandoverDrawerOpen, setIsHandoverDrawerOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ card: KanbanCard; position: { x: number; y: number } } | null>(null);

  // Vetting Gate Prompt Modal state (and where the card was headed)
  const [readyCheckPending, setReadyCheckPending] = useState<{ card: KanbanCard; targetColumnId: ColumnId } | null>(null);

  // Dragging state
  const [draggedCardId, setDraggedCardId] = useState<string | null>(null);

  // ---- LiferOS additions ---------------------------------------------------
  const [boardMenuOpen, setBoardMenuOpen] = useState(false);
  const [newBoardTitle, setNewBoardTitle] = useState('');
  const [newBoardShared, setNewBoardShared] = useState(false);
  const [confirmDeleteBoard, setConfirmDeleteBoard] = useState(false);
  // Online, a board shared with you can be left (on this computer every profile shares the boards).
  const online = usePeopleOrNull()?.mode === 'online';
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [addColumnOpen, setAddColumnOpen] = useState(false);
  const [newColumn, setNewColumn] = useState({ title: '', emoji: '📌', wipLimit: '', requiresReadyCheck: false });
  const [confirmReset, setConfirmReset] = useState(false);
  // Show only one person's cards (from the facepile or the People view).
  const [personFilter, setPersonFilter] = useState<string | null>(null);
  // Document embeds: view and size (kept on the document when it can be).
  const [embedView, setEmbedView] = useState<EmbedView>(embedViewProp ?? 'board');
  const [embedSize, setEmbedSize] = useState<EmbedSize>(embedSizeProp ?? 'medium');
  const [highlightColumn, setHighlightColumn] = useState<string | null>(null);
  const [sizeMenuOpen, setSizeMenuOpen] = useState(false);
  const sizeMenu = useAnimatedPresence<HTMLDivElement>(sizeMenuOpen, { origin: 'top right' });
  useEffect(() => {
    if (embedViewProp) setEmbedView(embedViewProp);
  }, [embedViewProp]);
  useEffect(() => {
    if (embedSizeProp) setEmbedSize(embedSizeProp);
  }, [embedSizeProp]);
  const changeEmbed = (settings: { view?: EmbedView; size?: EmbedSize }) => {
    if (settings.view) setEmbedView(settings.view);
    if (settings.size) setEmbedSize(settings.size);
    onEmbedSettingsChange?.(settings);
  };

  // Live presence: who has this board open, and which cards they have open.
  const presence = useBoardPresence(board?.id, me.id, editingCard?.id ?? null);
  const viewersByCard = useMemo(() => {
    const out: Record<string, typeof partners> = {};
    for (const [cardId, ids] of Object.entries(presence.viewersByCard)) {
      const list = ids.filter((id) => id !== me.id).map((id) => partners.find((p) => p.id === id) || people.find((p) => p.id === id)).filter(Boolean) as typeof partners;
      if (list.length) out[cardId] = list;
    }
    return out;
  }, [presence.viewersByCard, partners, people, me.id]);

  // Cards glide to where they land (moves, reorders, the ready check).
  const flipScopeRef = useRef<HTMLDivElement>(null);
  const captureFlip = useFlipOnChange(flipScopeRef, [cards]);
  const moveCardAnimated = (cardId: string, columnId: ColumnId) => {
    captureFlip();
    moveCard(cardId, columnId);
  };
  const reorderCardsAnimated = (columnId: ColumnId, ids: string[]) => {
    captureFlip();
    reorderCards(columnId, ids);
  };

  // A new view eases in; the embed's frame animates to its new size.
  const viewKey = isEmbedded ? embedView : viewMode;
  const viewMounted = useRef(false);
  useLayoutEffect(() => {
    if (!viewMounted.current) {
      viewMounted.current = true;
      return;
    }
    const first = flipScopeRef.current?.firstElementChild;
    if (first) revealElements(first, { y: 6, duration: 0.32 });
  }, [viewKey]);
  const embedBodyRef = useRef<HTMLDivElement>(null);
  const sizePlaced = useRef(false);
  useLayoutEffect(() => {
    const el = embedBodyRef.current;
    if (!el) return;
    const h = EMBED_HEIGHTS[embedSize];
    if (!sizePlaced.current || prefersReducedMotion()) gsap.set(el, { height: h });
    else gsap.to(el, { height: h, duration: 0.4, ease: EASE.move, overwrite: true });
    sizePlaced.current = true;
  }, [embedSize, isEmbedded, Boolean(board)]);

  // From the Overview legend: bring that column into view on the board.
  useEffect(() => {
    if (!highlightColumn) return;
    const raf = requestAnimationFrame(() => {
      flipScopeRef.current
        ?.querySelector<HTMLElement>(`[data-column="${CSS.escape(highlightColumn)}"]`)
        ?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', inline: 'center', block: 'nearest' });
    });
    const clear = window.setTimeout(() => setHighlightColumn(null), 1600);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(clear);
    };
  }, [highlightColumn]);

  const isOwnerOrAdmin = Boolean(board && (board.ownerId === me.id || currentPartner.role === 'admin'));

  const selectBoard = (id: string) => {
    boardsApi.selectBoard(id);
    onBoardChange?.(id);
    setBoardMenuOpen(false);
    setConfirmDeleteBoard(false);
    setViewMode('board');
  };

  // Filtered cards calculation
  const filteredCards = useMemo(() => {
    return cards.filter((card) => {
      if (activeEnergyFilter !== 'all' && card.energy !== activeEnergyFilter) return false;
      if (personFilter) {
        const ids = Array.isArray(card.assigneeIds) ? card.assigneeIds : card.assigneeId ? [card.assigneeId] : [];
        if (!ids.includes(personFilter)) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesTitle = card.title.toLowerCase().includes(q);
        const matchesNotes = card.notes?.toLowerCase().includes(q);
        const matchesTags = card.categoryTags?.some((t) => t.toLowerCase().includes(q));
        if (!matchesTitle && !matchesNotes && !matchesTags) return false;
      }
      return true;
    });
  }, [cards, activeEnergyFilter, searchQuery, personFilter]);

  /**
   * VETTING GATE (from the original): leaving a column that requires a
   * Definition of Ready (Planning, by default) for a later column needs every
   * checklist item ticked, or the prompt opens.
   */
  const needsReadyCheck = (card: KanbanCard, targetColumnId: ColumnId) => {
    const from = columns.findIndex((c) => c.id === card.columnId);
    const to = columns.findIndex((c) => c.id === targetColumnId);
    if (from === -1 || to <= from || !columns[from].requiresReadyCheck) return false;
    const readyItems = card.definitionOfReady || [];
    return readyItems.length > 0 && readyItems.some((r) => !r.completed);
  };

  // Drag and Drop handlers
  const handleDragStartCard = (e: React.DragEvent, cardId: string) => {
    e.dataTransfer.setData('text/plain', cardId);
    e.dataTransfer.effectAllowed = 'move';
    setDraggedCardId(cardId);
  };

  const handleDropCardOnColumn = (e: React.DragEvent, targetColumnId: string) => {
    e.preventDefault();
    const cardId = e.dataTransfer.getData('text/plain') || draggedCardId;
    setDraggedCardId(null);
    if (!cardId) return;
    const targetCard = cards.find((c) => c.id === cardId);
    if (!targetCard) return;
    if (needsReadyCheck(targetCard, targetColumnId)) {
      setReadyCheckPending({ card: targetCard, targetColumnId });
      return;
    }
    if (targetCard.columnId !== targetColumnId) {
      moveCardAnimated(cardId, targetColumnId);
    } else {
      // Reorder to the bottom of the column if dropped onto column space
      const colCards = cards.filter((c) => c.columnId === targetColumnId && c.id !== cardId).sort((a, b) => a.order - b.order);
      reorderCardsAnimated(targetColumnId, [...colCards.map((c) => c.id), cardId]);
    }
  };

  const handleDropCardOnCard = (e: React.DragEvent, targetCardId: string, targetColumnId: string, position: 'top' | 'bottom' = 'top') => {
    e.preventDefault();
    const cardId = e.dataTransfer.getData('text/plain') || draggedCardId;
    setDraggedCardId(null);
    if (!cardId || cardId === targetCardId) return;
    const draggedCard = cards.find((c) => c.id === cardId);
    if (!draggedCard) return;
    if (needsReadyCheck(draggedCard, targetColumnId)) {
      setReadyCheckPending({ card: draggedCard, targetColumnId });
      return;
    }
    // Reorder inside the column
    const columnCards = cards.filter((c) => c.columnId === targetColumnId && c.id !== cardId).sort((a, b) => a.order - b.order);
    const targetIndex = columnCards.findIndex((c) => c.id === targetCardId);
    const newCardIds = columnCards.map((c) => c.id);
    if (targetIndex !== -1) newCardIds.splice(position === 'bottom' ? targetIndex + 1 : targetIndex, 0, cardId);
    else newCardIds.push(cardId);
    reorderCardsAnimated(targetColumnId, newCardIds);
  };

  // Reorder card up or down within its column
  const handleReorderCardInColumn = (columnId: string, cardId: string, direction: 'up' | 'down') => {
    const colCards = cards.filter((c) => c.columnId === columnId).sort((a, b) => a.order - b.order);
    const index = colCards.findIndex((c) => c.id === cardId);
    if (index === -1) return;
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= colCards.length) return;
    const next = [...colCards];
    const [moved] = next.splice(index, 1);
    next.splice(targetIndex, 0, moved);
    reorderCardsAnimated(columnId, next.map((c) => c.id));
  };

  // Quick arrow movement (in this board's column order)
  const handleMoveCardQuick = (cardId: string, direction: 'prev' | 'next') => {
    const card = cards.find((c) => c.id === cardId);
    if (!card) return;
    const currentIdx = columns.findIndex((col) => col.id === card.columnId);
    const nextIdx = direction === 'next' ? currentIdx + 1 : currentIdx - 1;
    if (nextIdx < 0 || nextIdx >= columns.length) return;
    const nextColumnId = columns[nextIdx].id;
    if (needsReadyCheck(card, nextColumnId)) {
      setReadyCheckPending({ card, targetColumnId: nextColumnId });
      return;
    }
    moveCardAnimated(cardId, nextColumnId);
  };

  // Confirm vetting gate move
  const handleConfirmReadyCheckMove = (updatedItems: ReadyChecklistItem[]) => {
    if (!readyCheckPending) return;
    captureFlip();
    updateCard(readyCheckPending.card.id, { definitionOfReady: updatedItems, columnId: readyCheckPending.targetColumnId });
    setReadyCheckPending(null);
  };

  const handleOpenNewCardInColumn = (columnId: string) => {
    setNewCardTargetColumn(columnId);
    setIsNewCardModalOpen(true);
  };

  const handleCardContextMenu = (e: React.MouseEvent, card: KanbanCard) => {
    e.preventDefault();
    setContextMenu({ card, position: { x: e.clientX, y: e.clientY } });
  };

  const submitNewColumn = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newColumn.title.trim()) return;
    addColumn({
      title: newColumn.title,
      emoji: newColumn.emoji,
      wipLimit: newColumn.wipLimit ? Math.max(1, Number(newColumn.wipLimit)) : undefined,
      requiresReadyCheck: newColumn.requiresReadyCheck,
    });
    setNewColumn({ title: '', emoji: '📌', wipLimit: '', requiresReadyCheck: false });
    setAddColumnOpen(false);
  };

  if (!board) {
    // The account's boards couldn't be read: say so (LiferOS keeps asking) rather than loading forever.
    const problem = boardsProblem();
    if (problem) {
      return (
        <div className="cf-kanban flex flex-col items-center justify-center gap-3 py-24 text-center text-stone-400" role="alert">
          <p className="text-stone-700 dark:text-stone-200">Your boards couldn’t be opened</p>
          <p className="max-w-md text-sm">{problem.replace(/^Your boards couldn’t be opened from your account\. /, '')}</p>
          <button type="button" className="btn-modern-secondary" onClick={() => retryBoards()}>
            <RotateCcw size={14} /> Try again now
          </button>
        </div>
      );
    }
    return (
      <div className="cf-kanban flex items-center justify-center py-24 text-stone-400">
        <Loader2 className="w-6 h-6 animate-spin mr-2" /> Loading your boards…
      </div>
    );
  }

  const menuButton =
    'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 border border-stone-200 dark:border-stone-700 transition-colors';

  // ---- LiferOS: board picker -----------------------------------------------
  const boardSwitcher = (
    <div className="relative">
      <button
        onClick={() => {
          setBoardMenuOpen((v) => !v);
          setConfirmDeleteBoard(false);
        }}
        className={
          isEmbedded
            ? 'embed-board-btn'
            : 'flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 border border-stone-200 dark:border-stone-700'
        }
        title="Switch board, or create one"
        aria-label={isEmbedded ? `Board: ${board.title}. Switch board` : 'Boards'}
        aria-expanded={boardMenuOpen}
      >
        {board.isShared ? <Globe className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
        {isEmbedded ? <span className="embed-board-btn__title">{board.title}</span> : <span className="hidden md:inline">Boards</span>}
        <ChevronDown className="w-3 h-3" />
      </button>
      {boardMenuOpen && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setBoardMenuOpen(false)} />
          <div className="absolute left-0 top-full mt-1.5 z-40 w-80 menu-surface text-xs text-stone-700 dark:text-stone-200">
            <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-stone-400">Your boards</div>
            {boardsApi.boards.map((b) => (
              <button
                key={b.id}
                onClick={() => selectBoard(b.id)}
                className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left ${
                  b.id === board.id ? 'bg-stone-100 dark:bg-stone-800 font-semibold' : 'hover:bg-stone-50 dark:hover:bg-stone-800/60'
                }`}
              >
                {b.isShared ? <Globe className="w-3.5 h-3.5 text-emerald-500 shrink-0" /> : <Lock className="w-3.5 h-3.5 text-stone-400 shrink-0" />}
                <span className="flex-1 truncate">{b.title}</span>
                <span className="text-[10px] text-stone-400">{b.cards.length}</span>
                {b.id === board.id && <Check className="w-3 h-3" />}
              </button>
            ))}
            <div className="border-t border-stone-200 dark:border-stone-700 my-1.5" />
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newBoardTitle.trim()) return;
                const created = boardsApi.createBoard(newBoardTitle, '', newBoardShared);
                onBoardChange?.(created.id);
                setNewBoardTitle('');
                setBoardMenuOpen(false);
              }}
              className="p-1.5 space-y-1.5"
            >
              <input
                aria-label="New board name"
                value={newBoardTitle}
                onChange={(e) => setNewBoardTitle(e.target.value)}
                placeholder="New board name…"
                className="w-full px-2 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100"
              />
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-1.5 text-stone-500 dark:text-stone-400">
                  <input type="checkbox" checked={newBoardShared} onChange={(e) => setNewBoardShared(e.target.checked)} />
                  Shared (you choose who, in Share)
                </label>
                <button type="submit" disabled={!newBoardTitle.trim()} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 font-semibold disabled:opacity-40">
                  <Plus className="w-3 h-3" /> Create
                </button>
              </div>
            </form>
            <div className="border-t border-stone-200 dark:border-stone-700 my-1.5" />
            <button
              onClick={() => {
                const copy = boardsApi.duplicateBoard(board.id);
                if (copy) onBoardChange?.(copy.id);
                setBoardMenuOpen(false);
              }}
              className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-stone-50 dark:hover:bg-stone-800/60"
            >
              <Copy className="w-3.5 h-3.5" /> Duplicate “{board.title}”
            </button>
            {board.ownerId === me.id &&
              (!confirmDeleteBoard ? (
                <button onClick={() => setConfirmDeleteBoard(true)} className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40">
                  <Trash2 className="w-3.5 h-3.5" /> Delete this board
                </button>
              ) : (
                <div className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 space-y-2">
                  <p className="text-rose-700 dark:text-rose-300 font-semibold">
                    Delete “{board.title}” and its {board.cards.length} card{board.cards.length === 1 ? '' : 's'}? This can’t be undone.
                  </p>
                  <div className="flex gap-1.5">
                    <button onClick={() => setConfirmDeleteBoard(false)} className="flex-1 py-1 rounded-md bg-white dark:bg-stone-800">Cancel</button>
                    <button
                      onClick={() => {
                        boardsApi.deleteBoard(board.id);
                        setBoardMenuOpen(false);
                        setConfirmDeleteBoard(false);
                      }}
                      className="flex-1 py-1 rounded-md bg-rose-600 text-white font-semibold"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            {board.ownerId !== me.id && online &&
              (!confirmDeleteBoard ? (
                <button onClick={() => setConfirmDeleteBoard(true)} className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40">
                  <LogOut className="w-3.5 h-3.5" /> Leave this board
                </button>
              ) : (
                <div className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 space-y-2">
                  <p className="text-rose-700 dark:text-rose-300 font-semibold">
                    Leave “{board.title}”? {board.collaborators.find((c) => c.id === board.ownerId)?.name || 'Its owner'} keeps it and can add you again.
                  </p>
                  <div className="flex gap-1.5">
                    <button onClick={() => setConfirmDeleteBoard(false)} className="flex-1 py-1 rounded-md bg-white dark:bg-stone-800">Cancel</button>
                    <button
                      onClick={() => {
                        boardsApi.deleteBoard(board.id);
                        setBoardMenuOpen(false);
                        setConfirmDeleteBoard(false);
                      }}
                      className="flex-1 py-1 rounded-md bg-rose-600 text-white font-semibold"
                    >
                      Leave
                    </button>
                  </div>
                </div>
              ))}
          </div>
        </>
      )}
    </div>
  );

  // ---- LiferOS: board actions ----------------------------------------------
  const extraActions = (
    <>
      {isOwnerOrAdmin && (
        <div className="relative">
          <button onClick={() => setAddColumnOpen((v) => !v)} className={menuButton} title="Add a column to this board">
            <Columns3 className="w-3.5 h-3.5 text-stone-500 dark:text-stone-400" />
            <span className="hidden sm:inline">Add Column</span>
          </button>
          {addColumnOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setAddColumnOpen(false)} />
              <form
                onSubmit={submitNewColumn}
                className="absolute right-0 top-full mt-1.5 z-40 w-72 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 shadow-xl p-3 space-y-2.5 text-xs text-stone-700 dark:text-stone-200"
              >
                <div className="font-semibold text-stone-900 dark:text-stone-100">New column</div>
                <input
                  aria-label="Column name"
                  autoFocus
                  value={newColumn.title}
                  onChange={(e) => setNewColumn({ ...newColumn, title: e.target.value })}
                  placeholder="Column name, e.g. Client Feedback"
                  className="w-full px-2 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800"
                />
                <div className="flex flex-wrap gap-1">
                  {COLUMN_EMOJIS.map((em) => (
                    <button
                      type="button"
                      key={em}
                      onClick={() => setNewColumn({ ...newColumn, emoji: em })}
                      className={`w-7 h-7 rounded-md text-sm ${newColumn.emoji === em ? 'bg-stone-200 dark:bg-stone-700 ring-1 ring-stone-400' : 'hover:bg-stone-100 dark:hover:bg-stone-800'}`}
                    >
                      {em}
                    </button>
                  ))}
                </div>
                <label className="flex items-center justify-between gap-2">
                  <span>WIP limit (optional)</span>
                  <input
                    type="number"
                    min={1}
                    value={newColumn.wipLimit}
                    onChange={(e) => setNewColumn({ ...newColumn, wipLimit: e.target.value })}
                    className="w-16 px-1.5 py-1 rounded border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-right"
                  />
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={newColumn.requiresReadyCheck} onChange={(e) => setNewColumn({ ...newColumn, requiresReadyCheck: e.target.checked })} />
                  <span>Cards need their Definition of Ready ticked to move on</span>
                </label>
                <div className="flex justify-end gap-1.5">
                  <button type="button" onClick={() => setAddColumnOpen(false)} className="px-2.5 py-1 rounded-lg bg-stone-100 dark:bg-stone-800">Cancel</button>
                  <button type="submit" disabled={!newColumn.title.trim()} className="px-2.5 py-1 rounded-lg bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 font-semibold disabled:opacity-40">
                    Add column
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      )}
      {isDemoBoard(board.id) && isOwnerOrAdmin && (
        <div className="relative">
          <button onClick={() => setConfirmReset((v) => !v)} className={menuButton} title="Put the demo cards back">
            <RotateCcw className="w-3.5 h-3.5 text-stone-500 dark:text-stone-400" />
            <span className="hidden xl:inline">Reset Demo</span>
          </button>
          {confirmReset && (
            <div className="absolute right-0 top-full mt-1.5 z-40 w-64 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 shadow-xl p-3 text-xs space-y-2">
              <p className="text-stone-700 dark:text-stone-200">Replace everything on this board with the original demo cards?</p>
              <div className="flex gap-1.5">
                <button onClick={() => setConfirmReset(false)} className="flex-1 py-1 rounded-md bg-stone-100 dark:bg-stone-800">Cancel</button>
                <button
                  onClick={() => {
                    resetBoard();
                    setConfirmReset(false);
                  }}
                  className="flex-1 py-1 rounded-md bg-rose-600 text-white font-semibold"
                >
                  Reset
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );

  const openCard = (card: KanbanCard) => setEditingCard(card);
  const filteredPerson = personFilter ? partners.find((p) => p.id === personFilter) || people.find((p) => p.id === personFilter) : undefined;
  const lastActivity = activities[0];

  const peopleFacepile = (size: 'regular' | 'small') => (
    <BoardPeople
      partners={partners}
      me={currentPartner}
      ownerId={board.ownerId}
      isShared={board.isShared}
      cards={cards}
      activities={activities}
      columns={columns}
      hereIds={presence.hereIds}
      personFilter={personFilter}
      onPersonFilter={setPersonFilter}
      onOpenShare={() => setIsShareOpen(true)}
      size={size}
    />
  );

  const personFilterChip = filteredPerson ? (
    <span className="person-filter-chip">
      <span className="person-avatar" data-person={filteredPerson.id}>{filteredPerson.avatar}</span>
      {filteredPerson.id === me.id ? 'Only your cards' : `Only ${filteredPerson.name}'s cards`}
      <button type="button" onClick={() => setPersonFilter(null)} aria-label="Show everyone's cards" title="Show everyone's cards">
        <X size={11} />
      </button>
    </span>
  ) : null;

  // Her full columns: the whole board, and the Large size of a document embed.
  const fullBoardColumns = (
    <div className={`flex-1 flex gap-4 overflow-x-auto board-scrollbar items-start ${isEmbedded ? 'h-full pb-2' : 'pb-6'}`}>
      {columns.map((column) => {
        const columnCards = filteredCards.filter((c) => c.columnId === column.id).sort((a, b) => a.order - b.order);
        return (
          <KanbanColumn
            key={column.id}
            column={column}
            cards={columnCards}
            partners={partners}
            highlightBottlenecks={highlightBottlenecks}
            tagStyles={tagStyles}
            onOpenCard={openCard}
            onMoveCardQuick={handleMoveCardQuick}
            onOpenNewCardInColumn={handleOpenNewCardInColumn}
            onReorderCardInColumn={handleReorderCardInColumn}
            onDragStartCard={handleDragStartCard}
            onDropCardOnColumn={handleDropCardOnColumn}
            onDropCardOnCard={handleDropCardOnCard}
            onContextMenu={handleCardContextMenu}
            onArchiveCard={(card) => archiveCard(card.id)}
            onUpdateColumn={isOwnerOrAdmin ? updateColumn : undefined}
            onUpdateCard={updateCard}
            columns={isOwnerOrAdmin ? columns : undefined}
            onMoveColumn={moveColumn}
            onDeleteColumn={deleteColumn}
            viewersByCard={viewersByCard}
          />
        );
      })}
    </div>
  );

  const embedCommon = { cards: filteredCards, columns, partners, viewersByCard, onOpenCard: openCard };

  return (
    <div
      className={`cf-kanban flex flex-col text-stone-900 dark:text-stone-100 ${isEmbedded ? 'gap-3' : 'gap-4 min-h-[700px]'} transition-colors duration-200`}
    >
      {isEmbedded ? (
        /* A document embed: just what a page needs — the board, its people,
           a view and a size. Everything else is one click away on the full board. */
        <div className="embed-bar">
          <div className="embed-bar__row">
            {boardSwitcher}
            <div className="embed-bar__actions">
              {peopleFacepile('small')}
              <span className="embed-bar__sep" aria-hidden="true" />
              <button
                type="button"
                className="icon-btn"
                title="Add a card"
                aria-label="Add a card"
                onClick={() => handleOpenNewCardInColumn(columns[0]?.id || 'idea')}
              >
                <Plus size={16} />
              </button>
              <div className="relative">
                <button
                  type="button"
                  className="icon-btn"
                  title="Size in this document"
                  aria-label="Size in this document"
                  aria-haspopup="menu"
                  aria-expanded={sizeMenuOpen}
                  onClick={() => setSizeMenuOpen((v) => !v)}
                >
                  <Scaling size={15} />
                </button>
                {sizeMenu.mounted && (
                  <>
                    <div className="fixed inset-0 z-30" onClick={() => setSizeMenuOpen(false)} />
                    <div ref={sizeMenu.ref} role="menu" className="menu-surface absolute right-0 top-full mt-1.5 z-40 w-64">
                      <div className="menu-label">Size in this document</div>
                      {EMBED_SIZES.map((o) => (
                        <button
                          key={o.value}
                          type="button"
                          role="menuitemradio"
                          aria-checked={o.value === embedSize}
                          className="menu-item"
                          onClick={() => {
                            changeEmbed({ size: o.value });
                            setSizeMenuOpen(false);
                          }}
                        >
                          <span className="embed-size-glyph" data-size={o.value} aria-hidden="true" />
                          <span className="flex flex-col flex-1 min-w-0">
                            <span>{o.label}</span>
                            <span className="menu-item__sub">{o.hint}</span>
                          </span>
                          {o.value === embedSize && <Check size={14} />}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
              {onOpenInTab && (
                <button type="button" className="icon-btn" title="Open the full board" aria-label="Open the full board" onClick={onOpenInTab}>
                  <Maximize2 size={15} />
                </button>
              )}
            </div>
          </div>
          <div className="embed-bar__row">
            <SegmentedControl
              ariaLabel="Board view"
              size="small"
              options={EMBED_VIEWS.map((v) => ({ value: v.value, label: v.label, icon: v.icon, title: v.title }))}
              value={embedView}
              onChange={(v) => changeEmbed({ view: v })}
            />
            {personFilterChip}
            {lastActivity && (
              <span className="embed-bar__summary t-footnote" title={lastActivity.details || undefined}>
                Last change {timeAgo(lastActivity.timestamp)} by {lastActivity.partnerName}
              </span>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Sticky Global Analytics Header Bar */}
          <HeaderBar
            cards={cards}
            partners={partners}
            currentPartner={currentPartner}
            onlinePartnerIds={presence.hereIds}
            isConnected={false}
            isFirebaseConnected={false}
            activeEnergyFilter={activeEnergyFilter}
            onSelectEnergyFilter={setActiveEnergyFilter}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            viewMode={viewMode}
            onToggleViewMode={setViewMode}
            archivedCount={archivedCards.length}
            boardMeta={boardMeta}
            onUpdateBoardMeta={updateBoardMeta}
            onOpenNewCardModal={() => {
              setNewCardTargetColumn(columns[0]?.id || 'idea');
              setIsNewCardModalOpen(true);
            }}
            onToggleHandoverDrawer={() => setIsHandoverDrawerOpen(true)}
            onSwitchPartner={() => {}}
            highlightBottlenecks={highlightBottlenecks}
            onToggleHighlightBottlenecks={() => setHighlightBottlenecks(!highlightBottlenecks)}
            onResetDemo={resetBoard}
            boardSwitcher={boardSwitcher}
            extraActions={extraActions}
            peopleSlot={peopleFacepile('regular')}
          />
          {personFilterChip && <div className="flex -mt-1">{personFilterChip}</div>}
        </>
      )}

      {isEmbedded ? (
        <div ref={embedBodyRef} className="embed-body" data-view={embedView}>
          <div ref={flipScopeRef as React.RefObject<HTMLDivElement>} className="h-full">
            {embedView === 'overview' ? (
              <div className="h-full overflow-y-auto pr-1">
                <EmbedOverview
                  {...embedCommon}
                  size={embedSize}
                  onJumpToColumn={(columnId) => {
                    changeEmbed({ view: 'board' });
                    setHighlightColumn(columnId);
                  }}
                />
              </div>
            ) : embedView === 'board' ? (
              embedSize === 'large' ? (
                fullBoardColumns
              ) : (
                <EmbedBoard
                  {...embedCommon}
                  onDragStartCard={handleDragStartCard}
                  onDropCardOnColumn={handleDropCardOnColumn}
                  onAddCard={handleOpenNewCardInColumn}
                  highlightColumn={highlightColumn}
                />
              )
            ) : embedView === 'list' ? (
              <div className="h-full overflow-y-auto pr-1">
                <EmbedList {...embedCommon} />
              </div>
            ) : embedView === 'week' ? (
              <EmbedWeek {...embedCommon} />
            ) : (
              <div className="h-full overflow-y-auto pr-1">
                <EmbedPeople {...embedCommon} hereIds={presence.hereIds} onShowPerson={(id) => {
                  setPersonFilter(id);
                  changeEmbed({ view: 'board' });
                }} />
              </div>
            )}
          </div>
        </div>
      ) : (
      <main
        ref={flipScopeRef as React.RefObject<HTMLElement>}
        className={`flex-1 flex flex-col ${viewMode === 'assignments' ? 'p-0 rounded-2xl border border-stone-200 dark:border-stone-800 overflow-hidden' : ''} overflow-hidden`}
      >
        {isLoading ? (
          <div className="flex-1 flex flex-col items-center justify-center py-24 text-stone-400">
            <Loader2 className="w-8 h-8 animate-spin mb-3 text-stone-600" />
            <span className="text-sm font-medium">Synchronizing Creative Flow Board...</span>
          </div>
        ) : viewMode === 'archive' ? (
          <ArchiveView
            archivedCards={archivedCards}
            partners={partners}
            columns={columns}
            tagStyles={tagStyles}
            onRestoreCard={restoreCard}
            onPermanentlyDeleteCard={permanentlyDeleteCard}
            onEmptyArchive={emptyArchive}
            onOpenCard={openCard}
          />
        ) : viewMode === 'planner' ? (
          <PlannerView
            cards={filteredCards}
            columns={columns}
            partners={partners}
            tagStyles={tagStyles}
            onOpenCard={openCard}
            onOpenNewCardModal={(colId, date, time) => {
              setNewCardTargetColumn(colId || 'planning');
              setNewCardInitialDueDate(date || '');
              setNewCardInitialDueTime(time || '10:00');
              setIsNewCardModalOpen(true);
            }}
            onUpdateCard={updateCard}
          />
        ) : viewMode === 'assignments' ? (
          <AssignmentsView
            cards={filteredCards}
            partners={partners}
            columns={columns}
            tagStyles={tagStyles}
            onOpenCard={openCard}
            onUpdateCard={updateCard}
            onOpenNewCardModal={(colId) => {
              setNewCardTargetColumn(colId || 'planning');
              setIsNewCardModalOpen(true);
            }}
            currentPartner={currentPartner}
          />
        ) : viewMode === 'board' ? (
          fullBoardColumns
        ) : (
          <ListView
            cards={filteredCards}
            partners={partners}
            columns={columns}
            tagStyles={tagStyles}
            onOpenCard={openCard}
            onMoveCardQuick={handleMoveCardQuick}
            onOpenNewCardInColumn={handleOpenNewCardInColumn}
            onContextMenu={handleCardContextMenu}
            onArchiveCard={(card) => archiveCard(card.id)}
            onUpdateColumn={isOwnerOrAdmin ? updateColumn : undefined}
            onUpdateCard={updateCard}
          />
        )}
      </main>
      )}

      {/* Right-Click Context Menu for Instant Card Deletion & Actions */}
      {contextMenu && (
        <CardContextMenu
          card={contextMenu.card}
          position={contextMenu.position}
          columns={columns}
          onClose={() => setContextMenu(null)}
          onOpenCard={(card) => {
            setEditingCard(card);
            setContextMenu(null);
          }}
          onArchiveCard={(card) => {
            archiveCard(card.id);
            setContextMenu(null);
          }}
          onMoveCardQuick={handleMoveCardQuick}
        />
      )}

      {/* Card Details & Edit Modal */}
      {editingCard && (
        <CardModal
          card={cards.find((c) => c.id === editingCard.id) || editingCard}
          isOpen={!!editingCard}
          onClose={() => setEditingCard(null)}
          onSave={updateCard}
          onDelete={deleteCard}
          partners={partners}
          currentPartner={currentPartner}
          columns={columns}
          availableTags={availableTags}
          onAddTag={addTag}
          onEditTag={editTag}
          onDeleteTag={deleteTag}
          tagStyles={tagStyles}
          onUpdateTagStyle={updateTagStyle}
          activities={activities}
        />
      )}

      {/* Create New Card Modal */}
      {isNewCardModalOpen && (
        <NewCardModal
          isOpen={isNewCardModalOpen}
          defaultColumnId={newCardTargetColumn}
          initialDueDate={newCardInitialDueDate}
          initialDueTime={newCardInitialDueTime}
          onClose={() => {
            setIsNewCardModalOpen(false);
            setNewCardInitialDueDate('');
            setNewCardInitialDueTime('17:00');
          }}
          onCreate={(cardData) => {
            createCard(cardData);
            setNewCardInitialDueDate('');
            setNewCardInitialDueTime('17:00');
          }}
          partners={partners}
          currentPartner={currentPartner}
          columns={columns}
          availableTags={availableTags}
          onAddTag={addTag}
          tagStyles={tagStyles}
          onUpdateTagStyle={updateTagStyle}
        />
      )}

      {/* Definition of Ready Vetting Check Prompt */}
      {readyCheckPending && (
        <ReadyCheckPromptModal
          card={readyCheckPending.card}
          isOpen={!!readyCheckPending}
          onClose={() => setReadyCheckPending(null)}
          onConfirmMove={handleConfirmReadyCheckMove}
          userRole={currentPartner.role === 'viewer' ? 'editor' : currentPartner.role}
        />
      )}

      {/* Partner Handover History Drawer */}
      {isHandoverDrawerOpen && (
        <HandoverDrawer
          isOpen={isHandoverDrawerOpen}
          onClose={() => setIsHandoverDrawerOpen(false)}
          activities={activities}
          partners={partners}
          columns={columns}
          cards={cards}
          onAddNote={addHandoverNote}
        />
      )}

      {/* LiferOS: who can see this board */}
      {isShareOpen && (
        <ShareBoardModal board={board} people={people} me={currentPartner} onClose={() => setIsShareOpen(false)} onUpdateSharing={updateSharing} />
      )}

    </div>
  );
};
