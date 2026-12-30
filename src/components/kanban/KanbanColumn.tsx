// From the original Intuitive Kanban by Bonsu-tech (github.com/Bonsu-tech/Intuitive-Kanban),
// adapted for LiferOS.
import React, { useState, useEffect } from 'react';
import { Plus, AlertTriangle, CheckCircle2, Flame, Layers, Edit3, Check, X, MoreVertical, ArrowLeft, ArrowRight, Trash2, ShieldCheck } from 'lucide-react';
import { ColumnConfig, KanbanCard, Partner, ColumnId } from '../../types/kanban';
import { CardItem } from './CardItem';
import { clickOnEnter } from '../../lib/press';

interface KanbanColumnProps {
  column: ColumnConfig;
  cards: KanbanCard[];
  partners: Partner[];
  highlightBottlenecks: boolean;
  tagStyles?: Record<string, { emoji?: string; colorKey?: string }>;
  onOpenCard: (card: KanbanCard) => void;
  onMoveCardQuick: (cardId: string, direction: 'prev' | 'next') => void;
  onReorderCardInColumn?: (columnId: string, cardId: string, direction: 'up' | 'down') => void;
  onOpenNewCardInColumn: (columnId: string) => void;
  onDragStartCard: (e: React.DragEvent, cardId: string) => void;
  onDropCardOnColumn: (e: React.DragEvent, columnId: string) => void;
  onDropCardOnCard: (
    e: React.DragEvent,
    targetCardId: string,
    columnId: string,
    position?: 'top' | 'bottom'
  ) => void;
  onContextMenu?: (e: React.MouseEvent, card: KanbanCard) => void;
  onArchiveCard?: (card: KanbanCard) => void;
  onUpdateColumn?: (columnId: ColumnId, updates: Partial<ColumnConfig>) => void;
  onUpdateCard?: (cardId: string, updates: Partial<KanbanCard>) => void;
  // LiferOS: boards can have their own columns, so a column can be moved,
  // limited, gated or removed from its menu.
  columns?: ColumnConfig[];
  onMoveColumn?: (columnId: ColumnId, direction: 'left' | 'right') => void;
  onDeleteColumn?: (columnId: ColumnId, moveCardsTo: ColumnId) => void;
  /** LiferOS: who has each card open right now. */
  viewersByCard?: Record<string, Partner[]>;
}

export const KanbanColumn: React.FC<KanbanColumnProps> = ({
  column,
  cards,
  partners,
  highlightBottlenecks,
  tagStyles,
  onOpenCard,
  onMoveCardQuick,
  onReorderCardInColumn,
  onOpenNewCardInColumn,
  onDragStartCard,
  onDropCardOnColumn,
  onDropCardOnCard,
  onContextMenu,
  onArchiveCard,
  onUpdateColumn,
  onUpdateCard,
  columns,
  onMoveColumn,
  onDeleteColumn,
  viewersByCard,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const otherColumns = (columns || []).filter((c) => c.id !== column.id);
  const [moveCardsTo, setMoveCardsTo] = useState<ColumnId>(otherColumns[0]?.id || '');
  const colIndex = (columns || []).findIndex((c) => c.id === column.id);
  const [isDragOver, setIsDragOver] = useState(false);
  const [dragOverCardTarget, setDragOverCardTarget] = useState<{
    cardId: string;
    position: 'top' | 'bottom';
  } | null>(null);

  // Column Title & Description Editing state
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [tempTitle, setTempTitle] = useState(column.title);

  const [isEditingDesc, setIsEditingDesc] = useState(false);
  const [tempDesc, setTempDesc] = useState(column.description || '');

  const [isEditingEmoji, setIsEditingEmoji] = useState(false);
  const [tempEmoji, setTempEmoji] = useState(column.emoji);

  // Sync temp values if column prop changes
  useEffect(() => {
    setTempTitle(column.title);
    setTempDesc(column.description || '');
    setTempEmoji(column.emoji);
  }, [column.title, column.description, column.emoji]);

  const handleSaveTitle = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = tempTitle.trim();
    if (trimmed && onUpdateColumn) {
      onUpdateColumn(column.id, { title: trimmed });
    }
    setIsEditingTitle(false);
  };

  const handleSaveDesc = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = tempDesc.trim();
    if (onUpdateColumn) {
      onUpdateColumn(column.id, { description: trimmed });
    }
    setIsEditingDesc(false);
  };

  const handleSaveEmoji = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = tempEmoji.trim();
    if (trimmed && onUpdateColumn) {
      onUpdateColumn(column.id, { emoji: trimmed });
    }
    setIsEditingEmoji(false);
  };

  // WIP limit alert check
  const isWipExceeded = column.wipLimit !== undefined && cards.length > column.wipLimit;

  // Check bottleneck cards
  const fiveDaysInMs = 5 * 24 * 60 * 60 * 1000;
  const now = Date.now();

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    // Only unset if leaving the column element itself
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    onDropCardOnColumn(e, column.id);
  };

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`flex flex-col w-80 shrink-0 bg-stone-100/80 dark:bg-stone-900/70 rounded-2xl border transition duration-200 ${
        isDragOver
          ? 'border-stone-400 dark:border-stone-500 bg-stone-200/50 dark:bg-stone-800/80 ring-2 ring-stone-400/20'
          : isWipExceeded
          ? 'border-amber-300 dark:border-amber-700/80 ring-1 ring-amber-200 dark:ring-amber-900/40'
          : 'border-stone-200/80 dark:border-stone-800'
      }`}
    >
      {/* Column Header */}
      <div className="p-3.5 pb-2 border-b border-stone-200/70 dark:border-stone-800">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 flex-1 min-w-0">
            {/* Column Emoji click-to-edit */}
            {isEditingEmoji ? (
              <form onSubmit={handleSaveEmoji} className="inline-flex items-center gap-1">
                <input
                  aria-label="Column emoji"
                  type="text"
                  value={tempEmoji}
                  onChange={(e) => setTempEmoji(e.target.value)}
                  onBlur={() => handleSaveEmoji()}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setTempEmoji(column.emoji);
                      setIsEditingEmoji(false);
                    }
                  }}
                  autoFocus
                  className="w-8 text-center text-sm px-1 py-0.5 rounded border border-stone-300 dark:border-stone-600 bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 focus:outline-hidden"
                />
              </form>
            ) : (
              <span
                role="button"
                tabIndex={0}
                onKeyDown={clickOnEnter}
                onClick={() => {
                  setTempEmoji(column.emoji);
                  setIsEditingEmoji(true);
                }}
                className="text-base select-none cursor-pointer hover:scale-110 transition-transform"
                title="Click to edit emoji"
              >
                {column.emoji}
              </span>
            )}

            {/* Column Title click-to-edit */}
            {isEditingTitle ? (
              <form onSubmit={handleSaveTitle} className="flex items-center gap-1 flex-1 min-w-0">
                <input
                  aria-label="Stage title"
                  type="text"
                  value={tempTitle}
                  onChange={(e) => setTempTitle(e.target.value)}
                  onBlur={() => handleSaveTitle()}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setTempTitle(column.title);
                      setIsEditingTitle(false);
                    }
                  }}
                  autoFocus
                  placeholder="Stage title..."
                  className="text-xs font-semibold px-2 py-1 rounded-md border border-stone-300 dark:border-stone-600 bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 focus:outline-hidden focus:ring-1 focus:ring-stone-400 w-full"
                />
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSaveTitle();
                  }}
                  className="p-1 rounded bg-emerald-600 text-white hover:bg-emerald-700"
                  title="Save title"
                >
                  <Check className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setTempTitle(column.title);
                    setIsEditingTitle(false);
                  }}
                  className="p-1 rounded bg-stone-200 dark:bg-stone-700 text-stone-600 dark:text-stone-300"
                  title="Cancel"
                >
                  <X className="w-3 h-3" />
                </button>
              </form>
            ) : (
              <div
                role="button"
                tabIndex={0}
                onKeyDown={clickOnEnter}
                onClick={() => {
                  setTempTitle(column.title);
                  setIsEditingTitle(true);
                }}
                className="group flex items-center gap-1 cursor-pointer rounded px-1.5 py-0.5 -mx-1 hover:bg-stone-200/70 dark:hover:bg-stone-800/80 transition-colors min-w-0"
                title="Click to edit column title"
              >
                <h2 className="font-semibold text-stone-900 dark:text-stone-100 text-sm tracking-tight truncate">
                  {column.title}
                </h2>
                <Edit3 className="w-3 h-3 text-stone-400 dark:text-stone-500 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity shrink-0" />
              </div>
            )}

            <span
              className={`text-xs px-2 py-0.5 rounded-full font-semibold shrink-0 ${
                isWipExceeded
                  ? 'bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 font-bold'
                  : 'bg-stone-200 dark:bg-stone-800 text-stone-700 dark:text-stone-300'
              }`}
            >
              {cards.length}
            </span>
          </div>

          {/* Quick Add Button */}
          <button
            onClick={() => onOpenNewCardInColumn(column.id)}
            className="p-1 rounded-md text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-200/80 dark:hover:bg-stone-800 transition-colors shrink-0"
            title={`Add new card to ${column.title}`}
          >
            <Plus className="w-4 h-4" />
          </button>

          {/* LiferOS: column options */}
          {columns && (
            <div className="relative shrink-0">
              <button
                onClick={() => setMenuOpen((v) => !v)}
                className="p-1 rounded-md text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-200/80 dark:hover:bg-stone-800 transition-colors"
                title="Column options"
                aria-label={`Options for ${column.title}`}
              >
                <MoreVertical className="w-4 h-4" />
              </button>
              {menuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => {
                      setMenuOpen(false);
                      setConfirmDelete(false);
                    }}
                  />
                  <div className="absolute right-0 top-full mt-1 z-40 w-64 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 shadow-xl p-1.5 text-xs text-stone-700 dark:text-stone-200">
                    <div className="flex gap-1 p-1">
                      <button
                        disabled={colIndex <= 0}
                        onClick={() => onMoveColumn?.(column.id, 'left')}
                        className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-md hover:bg-stone-100 dark:hover:bg-stone-800 disabled:opacity-40"
                      >
                        <ArrowLeft className="w-3 h-3" /> Move left
                      </button>
                      <button
                        disabled={colIndex === -1 || colIndex >= (columns?.length || 0) - 1}
                        onClick={() => onMoveColumn?.(column.id, 'right')}
                        className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-md hover:bg-stone-100 dark:hover:bg-stone-800 disabled:opacity-40"
                      >
                        Move right <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>
                    <label className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-md hover:bg-stone-100 dark:hover:bg-stone-800">
                      <span>WIP limit (blank = none)</span>
                      <input
                        type="number"
                        min={1}
                        value={column.wipLimit ?? ''}
                        onChange={(e) =>
                          onUpdateColumn?.(column.id, { wipLimit: e.target.value ? Math.max(1, Number(e.target.value)) : undefined })
                        }
                        className="w-14 px-1.5 py-0.5 rounded border border-stone-300 dark:border-stone-600 bg-white dark:bg-stone-800 text-right"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-md hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer">
                      <span className="flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 shrink-0" /> Cards need their Definition of Ready ticked to move on
                      </span>
                      <input
                        type="checkbox"
                        checked={Boolean(column.requiresReadyCheck)}
                        onChange={(e) => onUpdateColumn?.(column.id, { requiresReadyCheck: e.target.checked })}
                      />
                    </label>
                    <div className="border-t border-stone-200 dark:border-stone-700 my-1" />
                    {!confirmDelete ? (
                      <button
                        disabled={otherColumns.length === 0}
                        onClick={() => {
                          setMoveCardsTo(otherColumns[0]?.id || '');
                          setConfirmDelete(true);
                        }}
                        className="w-full flex items-center gap-1.5 px-2 py-1.5 rounded-md text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-40"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Delete column
                      </button>
                    ) : (
                      <div className="p-2 space-y-2">
                        <p className="font-semibold text-rose-600 dark:text-rose-400">Delete “{column.title}”?</p>
                        {cards.length > 0 && (
                          <label className="block">
                            <span className="text-stone-500 dark:text-stone-400">
                              Move its {cards.length} card{cards.length === 1 ? '' : 's'} to
                            </span>
                            <select
                              value={moveCardsTo}
                              onChange={(e) => setMoveCardsTo(e.target.value)}
                              className="mt-1 w-full px-2 py-1 rounded border border-stone-300 dark:border-stone-600 bg-white dark:bg-stone-800"
                            >
                              {otherColumns.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.emoji} {c.title}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                        <div className="flex gap-1.5">
                          <button onClick={() => setConfirmDelete(false)} className="flex-1 py-1 rounded-md bg-stone-100 dark:bg-stone-800">
                            Cancel
                          </button>
                          <button
                            onClick={() => {
                              onDeleteColumn?.(column.id, moveCardsTo);
                              setMenuOpen(false);
                              setConfirmDelete(false);
                            }}
                            className="flex-1 py-1 rounded-md bg-rose-600 text-white font-semibold"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* Subtitle / Workflow Description (Click to amend) */}
        {isEditingDesc ? (
          <form onSubmit={handleSaveDesc} className="flex items-center gap-1 mt-1.5">
            <input
              aria-label="Stage description"
              type="text"
              value={tempDesc}
              onChange={(e) => setTempDesc(e.target.value)}
              onBlur={() => handleSaveDesc()}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setTempDesc(column.description || '');
                  setIsEditingDesc(false);
                }
              }}
              autoFocus
              placeholder="Stage description / guidelines..."
              className="text-[11px] px-2 py-0.5 rounded border border-stone-300 dark:border-stone-600 bg-white dark:bg-stone-800 text-stone-700 dark:text-stone-200 focus:outline-hidden focus:ring-1 focus:ring-stone-400 w-full"
            />
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                handleSaveDesc();
              }}
              className="p-0.5 rounded text-emerald-600 dark:text-emerald-400"
              title="Save description"
            >
              <Check className="w-3 h-3" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                setTempDesc(column.description || '');
                setIsEditingDesc(false);
              }}
              className="p-0.5 rounded text-stone-400 hover:text-stone-600"
              title="Cancel"
            >
              <X className="w-3 h-3" />
            </button>
          </form>
        ) : (
          <div
            role="button"
            tabIndex={0}
            onKeyDown={clickOnEnter}
            onClick={() => {
              setTempDesc(column.description || '');
              setIsEditingDesc(true);
            }}
            className="group flex items-center justify-between gap-1 cursor-pointer rounded px-1.5 py-0.5 -mx-1 hover:bg-stone-200/70 dark:hover:bg-stone-800/80 transition-colors mt-1"
            title="Click to edit column description"
          >
            <p className="text-[11px] text-stone-500 dark:text-stone-400 leading-snug line-clamp-1 italic">
              {column.description || 'Click to add column description...'}
            </p>
            <Edit3 className="w-2.5 h-2.5 text-stone-400 dark:text-stone-500 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity shrink-0" />
          </div>
        )}

        {/* WIP Limit Alert Banner (Mandatory Requirement for In Progress) */}
        {isWipExceeded && (
          <div className="mt-2.5 px-2.5 py-1.5 rounded-lg bg-amber-100 dark:bg-amber-950/70 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-1.5 animate-fadeIn">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold">WIP Limit Exceeded!</span>
              <p className="text-[11px] text-amber-800 dark:text-amber-300 leading-tight mt-0.5">
                {cards.length} of {column.wipLimit} max cards. Finish active work before pulling more.
              </p>
            </div>
          </div>
        )}

        {/* Definition of Ready Note in Planning Column */}
        {column.requiresReadyCheck && (
          <div className="mt-2 px-2 py-1 rounded bg-stone-200/60 dark:bg-stone-800/80 text-stone-600 dark:text-stone-300 text-[11px] flex items-center gap-1.5">
            <CheckCircle2 className="w-3 h-3 text-stone-500 dark:text-stone-400 shrink-0" />
            <span>Must pass "Definition of Ready" to queue</span>
          </div>
        )}

        {/* Priority Lane Callout for Ready to Start */}
        {column.id === 'ready' && (
          <div className="mt-2 px-2 py-1 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-300 text-[11px] flex items-center justify-between">
            <span className="flex items-center gap-1 font-medium">
              <Flame className="w-3 h-3 text-amber-600 dark:text-amber-400" />
              <span>Priority Queue (Ranked)</span>
            </span>
            <span className="text-[10px] text-amber-700 dark:text-amber-400">Top card first</span>
          </div>
        )}
      </div>

      {/* Cards Scrollable Container */}
      <div className="p-2.5 flex-1 overflow-y-auto column-scrollbar space-y-2.5 min-h-[140px] max-h-[calc(100dvh-230px)]">
        {cards.length === 0 ? (
          <div className="h-28 border-2 border-dashed border-stone-200 dark:border-stone-800 rounded-xl flex flex-col items-center justify-center text-center p-3 text-stone-400 dark:text-stone-500">
            <Layers className="w-5 h-5 mb-1 stroke-1" />
            <span className="text-xs">No projects here</span>
            <button
              onClick={() => onOpenNewCardInColumn(column.id)}
              className="mt-1 text-[11px] text-stone-600 dark:text-stone-300 font-medium hover:underline flex items-center gap-1"
            >
              <Plus className="w-3 h-3" />
              <span>Drop or add card</span>
            </button>
          </div>
        ) : (
          <>
            {/* Top Drop Indicator / Slot (to place card at the very top of column) */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (cards.length > 0) {
                  setDragOverCardTarget({ cardId: cards[0].id, position: 'top' });
                }
              }}
              onDragLeave={(e) => {
                if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                setDragOverCardTarget((prev) => (prev?.cardId === cards[0]?.id && prev.position === 'top' ? null : prev));
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setDragOverCardTarget(null);
                if (cards.length > 0) {
                  onDropCardOnCard(e, cards[0].id, column.id, 'top');
                }
              }}
              className={`transition-[height,margin,opacity,background-color] duration-150 rounded-full ${
                dragOverCardTarget?.cardId === cards[0]?.id && dragOverCardTarget?.position === 'top'
                  ? 'h-2 bg-stone-900 dark:bg-stone-100 ring-2 ring-stone-200 dark:ring-stone-800 my-1'
                  : 'h-1 -my-0.5 opacity-0'
              }`}
            />

            {cards.map((card, index) => {
              const isPriorityOne = column.id === 'ready' && index === 0;
              const movedTime = new Date(card.movedToColumnAt).getTime();
              const isBottleneck =
                column.id !== 'done' &&
                now - movedTime > fiveDaysInMs &&
                highlightBottlenecks;

              const isDragTargetTop =
                dragOverCardTarget?.cardId === card.id && dragOverCardTarget?.position === 'top';
              const isDragTargetBottom =
                dragOverCardTarget?.cardId === card.id && dragOverCardTarget?.position === 'bottom';

              return (
                <div
                  key={card.id}
                  className="relative transition"
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const rect = e.currentTarget.getBoundingClientRect();
                    const relY = e.clientY - rect.top;
                    const position = relY < rect.height / 2 ? 'top' : 'bottom';
                    setDragOverCardTarget({ cardId: card.id, position });
                  }}
                  onDragLeave={(e) => {
                    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                    setDragOverCardTarget((prev) => (prev?.cardId === card.id ? null : prev));
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const position = dragOverCardTarget?.cardId === card.id ? dragOverCardTarget.position : 'top';
                    setDragOverCardTarget(null);
                    onDropCardOnCard(e, card.id, column.id, position);
                  }}
                >
                  {/* Visual Insertion Line (Above) */}
                  {isDragTargetTop && (
                    <div className="absolute -top-1.5 left-0 right-0 z-20 flex items-center gap-1 pointer-events-none">
                      <div className="w-2 h-2 rounded-full bg-stone-900 dark:bg-stone-100 ring-2 ring-white dark:ring-stone-900" />
                      <div className="flex-1 h-0.5 bg-stone-900 dark:bg-stone-100 rounded-full" />
                    </div>
                  )}

                  <CardItem
                    card={card}
                    isPriorityOne={isPriorityOne}
                    isBottleneck={isBottleneck}
                    canMoveUp={index > 0}
                    canMoveDown={index < cards.length - 1}
                    partners={partners}
                    columns={columns}
                    tagStyles={tagStyles}
                    onOpenCard={onOpenCard}
                    onMoveCardQuick={onMoveCardQuick}
                    onReorderInColumn={(cardId, direction) =>
                      onReorderCardInColumn?.(column.id, cardId, direction)
                    }
                    onDragStart={onDragStartCard}
                    onDragOver={(e) => e.preventDefault()}
                    onContextMenu={onContextMenu}
                    onArchiveCard={onArchiveCard}
                    onUpdateCard={onUpdateCard}
                    viewers={viewersByCard?.[card.id]}
                  />

                  {/* Visual Insertion Line (Below) */}
                  {isDragTargetBottom && (
                    <div className="absolute -bottom-1.5 left-0 right-0 z-20 flex items-center gap-1 pointer-events-none">
                      <div className="w-2 h-2 rounded-full bg-stone-900 dark:bg-stone-100 ring-2 ring-white dark:ring-stone-900" />
                      <div className="flex-1 h-0.5 bg-stone-900 dark:bg-stone-100 rounded-full" />
                    </div>
                  )}
                </div>
              );
            })}
          </>
        )}
      </div>

      {/* Column Footer: Quick "+ Add Project" */}
      <div className="p-2 pt-0">
        <button
          onClick={() => onOpenNewCardInColumn(column.id)}
          className="w-full py-2 px-3 rounded-xl border border-transparent hover:border-stone-200 dark:hover:border-stone-700 hover:bg-white dark:hover:bg-stone-800 text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 text-xs font-medium flex items-center justify-center gap-1.5 transition shadow-2xs"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add card</span>
        </button>
      </div>
    </div>
  );
};
