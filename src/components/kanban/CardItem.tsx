// From the original Intuitive Kanban by Bonsu-tech (github.com/Bonsu-tech/Intuitive-Kanban),
// adapted for LiferOS.
import React, { useState, useEffect } from 'react';
import {
  Zap,
  Coffee,
  Cookie,
  CheckSquare,
  Paperclip,
  ExternalLink,
  ChevronRight,
  ChevronLeft,
  ChevronUp,
  ChevronDown,
  Clock,
  AlertTriangle,
  Flame,
  FileText,
  BookmarkCheck,
  Calendar,
  Bell,
  Trash2,
  Edit3,
  Check,
  X,
  MessageSquare,
} from 'lucide-react';
import { KanbanCard, Partner, ColumnId, ColumnConfig } from '../../types/kanban';
import {
  ENERGY_CONFIG,
  TAG_COLORS,
  BOARD_COLUMNS,
  getTagColor,
  formatDeadlineStatus,
} from '../../data/kanbanConstants';
import { clickOnEnter } from '../../lib/press';

interface CardItemProps {
  card: KanbanCard;
  isPriorityOne?: boolean;
  isBottleneck?: boolean;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  partners: Partner[];
  /** The board's columns in order (LiferOS boards can have their own). */
  columns?: ColumnConfig[];
  tagStyles?: Record<string, { emoji?: string; colorKey?: string }>;
  onOpenCard: (card: KanbanCard) => void;
  onMoveCardQuick: (cardId: string, direction: 'prev' | 'next') => void;
  onReorderInColumn?: (cardId: string, direction: 'up' | 'down') => void;
  onDragStart: (e: React.DragEvent, cardId: string) => void;
  onDragOver: (e: React.DragEvent) => void;
  isDragOver?: boolean;
  onContextMenu?: (e: React.MouseEvent, card: KanbanCard) => void;
  onArchiveCard?: (card: KanbanCard) => void;
  onUpdateCard?: (cardId: string, updates: Partial<KanbanCard>) => void;
  /** LiferOS: people who have this card open right now (other tabs/devices). */
  viewers?: Partner[];
}

export const CardItem: React.FC<CardItemProps> = ({
  card,
  isPriorityOne,
  isBottleneck,
  canMoveUp,
  canMoveDown,
  partners,
  columns = BOARD_COLUMNS,
  tagStyles,
  onOpenCard,
  onMoveCardQuick,
  onReorderInColumn,
  onDragStart,
  onDragOver,
  onContextMenu,
  onArchiveCard,
  onUpdateCard,
  viewers = [],
}) => {
  const energy = ENERGY_CONFIG[card.energy] || ENERGY_CONFIG['coffee'];

  // Inline Title Editing state
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [tempTitle, setTempTitle] = useState(card.title);

  useEffect(() => {
    setTempTitle(card.title);
  }, [card.title]);

  const handleSaveTitle = (e?: React.FormEvent | React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const trimmed = tempTitle.trim();
    if (trimmed && onUpdateCard && trimmed !== card.title) {
      onUpdateCard(card.id, { title: trimmed });
    } else {
      setTempTitle(card.title);
    }
    setIsEditingTitle(false);
  };

  const handleCancelTitle = (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    setTempTitle(card.title);
    setIsEditingTitle(false);
  };

  // Calculate subtasks and nested steps progress
  let totalSubtasks = 0;
  let completedSubtasks = 0;
  if (card.subtasks && card.subtasks.length > 0) {
    for (const st of card.subtasks) {
      if (st.steps && st.steps.length > 0) {
        for (const step of st.steps) {
          totalSubtasks++;
          if (step.completed) completedSubtasks++;
        }
        totalSubtasks++;
        if (st.completed) completedSubtasks++;
      } else {
        totalSubtasks++;
        if (st.completed) completedSubtasks++;
      }
    }
  }
  const progressPercent = totalSubtasks > 0 ? Math.round((completedSubtasks / totalSubtasks) * 100) : 0;

  // Calculate Definition of Ready progress
  const totalReady = card.definitionOfReady?.length || 0;
  const completedReady = card.definitionOfReady?.filter((r) => r.completed).length || 0;
  const isReadyComplete = totalReady > 0 && completedReady === totalReady;

  // Calculate days in column
  const movedDate = new Date(card.movedToColumnAt);
  const diffDays = Math.floor((Date.now() - movedDate.getTime()) / (1000 * 60 * 60 * 24));

  // Calculate deadline status
  const deadlineStatus = formatDeadlineStatus(card.dueDate, card.dueTime);

  // Current column index
  const columnIndex = columns.findIndex((col) => col.id === card.columnId);
  const canMovePrev = columnIndex > 0;
  const canMoveNext = columnIndex < columns.length - 1;

  // Multi-Assignee lookup
  const assignedPartners: Partner[] = React.useMemo(() => {
    const ids = Array.isArray(card.assigneeIds)
      ? card.assigneeIds
      : card.assigneeId
      ? [card.assigneeId]
      : [];
    return ids.map((id) => partners.find((p) => p.id === id)).filter(Boolean) as Partner[];
  }, [card.assigneeIds, card.assigneeId, partners]);

  return (
    <div
      tabIndex={0}
      onKeyDown={clickOnEnter}
      data-flip-id={card.id}
      draggable
      onDragStart={(e) => onDragStart(e, card.id)}
      onDragOver={onDragOver}
      onClick={() => onOpenCard(card)}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onContextMenu?.(e, card);
      }}
      className={`group relative bg-white dark:bg-stone-900 rounded-xl border transition duration-150 cursor-pointer overflow-hidden select-none hover:shadow-md ${
        isPriorityOne
          ? 'border-amber-400/90 dark:border-amber-500/90 ring-2 ring-amber-400/30 dark:ring-amber-500/30 shadow-sm'
          : isBottleneck
          ? 'border-rose-300 dark:border-rose-800 ring-1 ring-rose-200 dark:ring-rose-900/50'
          : 'border-stone-200 dark:border-stone-800 hover:border-stone-300 dark:hover:border-stone-700'
      }`}
    >
      {/* Priority #1 "Next Up" Banner for Ready to Start Column */}
      {isPriorityOne && (
        <div className="bg-amber-500 text-stone-950 px-3 py-0.5 text-[11px] font-bold tracking-wide flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Flame className="w-3.5 h-3.5 fill-stone-950 text-stone-950" />
            <span>PRIORITY #1 • NEXT ACTION</span>
          </div>
          <span className="text-[10px] uppercase font-semibold opacity-80">Zero Choice Paralysis</span>
        </div>
      )}

      {/* Visual Cover Image */}
      {card.coverImage && (
        <div className="relative w-full h-32 bg-stone-100 dark:bg-stone-800 overflow-hidden border-b border-stone-100 dark:border-stone-800">
          <img
            src={card.coverImage}
            alt={card.title}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-center group-hover:scale-102 transition-transform duration-300"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/20 via-transparent to-transparent opacity-40" />
        </div>
      )}

      {/* Card Content */}
      <div className="p-3.5 space-y-2.5">
        {/* Top Badges Row: Energy Badge & Category Tags */}
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          {/* Energy Badge */}
          <div
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${energy.badgeBg} ${energy.badgeText} ${energy.borderColor}`}
            title={`${energy.label}: ${energy.sublabel}`}
          >
            <energy.icon aria-hidden="true" className="w-3 h-3 shrink-0" />
            <span>{energy.label}</span>
          </div>

          {/* Bottleneck indicator */}
          {diffDays >= 5 && card.columnId !== 'done' && (
            <div
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 animate-pulse"
              title={`Card has stayed in this column for ${diffDays} days`}
            >
              <AlertTriangle className="w-3 h-3 text-rose-600 dark:text-rose-400" />
              <span>{diffDays}d stuck</span>
            </div>
          )}
        </div>

        {/* Card Title (Click to inline edit, or click elsewhere on card to open modal) */}
        {isEditingTitle ? (
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex items-start gap-1"
          >
            <textarea
              aria-label="Card title"
              value={tempTitle}
              onChange={(e) => setTempTitle(e.target.value)}
              onBlur={() => handleSaveTitle()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSaveTitle();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  handleCancelTitle();
                }
              }}
              autoFocus
              rows={2}
              placeholder="Card title..."
              className="w-full text-sm font-semibold p-1.5 rounded-lg border border-stone-300 dark:border-stone-600 bg-stone-50 dark:bg-stone-800 text-stone-900 dark:text-stone-100 focus:outline-hidden focus:ring-2 focus:ring-stone-400 dark:focus:ring-stone-500 resize-none leading-snug shadow-2xs"
            />
            <div className="flex flex-col gap-1 shrink-0 pt-0.5">
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleSaveTitle();
                }}
                className="p-1 rounded bg-emerald-600 text-white hover:bg-emerald-700 shadow-2xs transition-colors"
                title="Save title (Enter)"
              >
                <Check className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleCancelTitle();
                }}
                className="p-1 rounded bg-stone-200 dark:bg-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-300 dark:hover:bg-stone-600 transition-colors"
                title="Cancel (Esc)"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <div
            role="button"
            tabIndex={0}
            onKeyDown={clickOnEnter}
            onClick={(e) => {
              e.stopPropagation();
              setTempTitle(card.title);
              setIsEditingTitle(true);
            }}
            className="group/title flex items-start justify-between gap-1.5 cursor-pointer rounded-md px-1 py-0.5 -mx-1 hover:bg-stone-100/90 dark:hover:bg-stone-800/80 transition-colors"
            title="Click to edit card title directly (or click elsewhere to open card)"
          >
            <h3 className="font-semibold text-stone-900 dark:text-stone-100 text-sm leading-snug group-hover:text-stone-950 dark:group-hover:text-white line-clamp-2 select-text">
              {card.title}
            </h3>
            <Edit3 className="w-3.5 h-3.5 text-stone-400 dark:text-stone-500 opacity-0 group-hover/title:opacity-100 hover:text-stone-700 dark:hover:text-stone-300 transition-opacity shrink-0 mt-0.5" />
          </div>
        )}

        {/* Category Taxonomy Tags & Deadline Badge */}
        <div className="flex flex-wrap items-center gap-1">
          {card.categoryTags && card.categoryTags.length > 0 &&
            card.categoryTags.map((tag) => {
              const tagStyle = getTagColor(tag, tagStyles);
              return (
                <span
                  key={tag}
                  className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-md border shadow-2xs ${tagStyle.bg}`}
                >
                  {tagStyle.emoji && <span className="text-[11px] leading-none">{tagStyle.emoji}</span>}
                  <span>{tagStyle.label}</span>
                </span>
              );
            })}

          {/* Calendar Deadline Badge */}
          {deadlineStatus && (
            <span
              className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded border ${deadlineStatus.badgeClass}`}
              title={`Due Date: ${card.dueDate}${card.dueTime ? ` at ${card.dueTime}` : ''}${
                card.reminder && card.reminder !== 'none' ? ` • Reminder: ${card.reminder}` : ''
              }`}
            >
              <Calendar className="w-2.5 h-2.5" />
              <span>{deadlineStatus.label}</span>
              {card.reminder && card.reminder !== 'none' && (
                <Bell className="w-2.5 h-2.5 opacity-80" />
              )}
            </span>
          )}
        </div>

        {/* Subtask Progress Bar (if subtasks exist) */}
        {totalSubtasks > 0 && (
          <div className="space-y-1 pt-1">
            <div className="flex items-center justify-between text-[11px] text-stone-500 dark:text-stone-400 font-medium">
              <span className="flex items-center gap-1">
                <CheckSquare className="w-3 h-3 text-stone-400 dark:text-stone-500" />
                <span>Subtasks</span>
              </span>
              <span className="font-semibold text-stone-700 dark:text-stone-300">
                {completedSubtasks}/{totalSubtasks} ({progressPercent}%)
              </span>
            </div>
            <div className="w-full h-1.5 bg-stone-100 dark:bg-stone-800 rounded-full overflow-hidden">
              <div
                className={`h-full transition-[width,background-color] duration-300 rounded-full ${
                  progressPercent === 100
                    ? 'bg-emerald-500'
                    : progressPercent > 50
                    ? 'bg-blue-500'
                    : 'bg-stone-400 dark:bg-stone-500'
                }`}
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>
        )}

        {/* Definition of Ready Status (especially for Planning / Briefing) */}
        {card.columnId === 'planning' && totalReady > 0 && (
          <div
            className={`flex items-center justify-between text-[11px] px-2 py-1 rounded border ${
              isReadyComplete
                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800 font-semibold'
                : 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-800'
            }`}
          >
            <span className="flex items-center gap-1">
              <BookmarkCheck className="w-3 h-3" />
              <span>Ready Check</span>
            </span>
            <span>
              {completedReady}/{totalReady} vetted
            </span>
          </div>
        )}

        {/* Card Footer: Reference Links, Notes Indicator, Assignee, & Column Arrows */}
        <div className="pt-2 border-t border-stone-100 dark:border-stone-800 flex items-center justify-between gap-2 text-stone-400 dark:text-stone-500 text-xs">
          <div className="flex items-center gap-2">
            {/* Reference Links Count */}
            {card.referenceLinks && card.referenceLinks.length > 0 && (
              <div
                className="flex items-center gap-0.5 text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200"
                title={`${card.referenceLinks.length} reference attachments`}
              >
                <Paperclip className="w-3 h-3" />
                <span className="text-[11px] font-medium">{card.referenceLinks.length}</span>
              </div>
            )}

            {/* Notes Indicator */}
            {card.notes && (
              <div
                className="flex items-center gap-0.5 text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200"
                title="Contains project notes"
              >
                <FileText className="w-3 h-3" />
              </div>
            )}

            {/* Comments Indicator */}
            {card.comments && card.comments.length > 0 && (
              <div
                className="flex items-center gap-0.5 text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200"
                title={`${card.comments.length} comment${card.comments.length === 1 ? '' : 's'}`}
              >
                <MessageSquare className="w-3 h-3 text-stone-500 dark:text-stone-400" />
                <span className="text-[11px] font-medium">{card.comments.length}</span>
              </div>
            )}

            {/* Time in column */}
            <div className="flex items-center gap-0.5 text-[10px] text-stone-400 dark:text-stone-500" title={`In this column for ${diffDays} day${diffDays === 1 ? '' : 's'}`}>
              <Clock className="w-2.5 h-2.5" />
              <span>{diffDays === 0 ? 'Today' : `${diffDays}d`}</span>
            </div>
          </div>

          {/* Right side: Assignee Avatar & Quick Advance Arrows */}
          <div className="flex items-center gap-1.5">
            {viewers.length > 0 && (
              <span className="card-viewers" title={`${viewers.map((v) => v.name).join(' and ')} ${viewers.length === 1 ? 'has' : 'have'} this card open`}>
                {viewers.map((v) => (
                  <span key={v.id} className="person-avatar" data-person={v.id}>{v.avatar}</span>
                ))}
              </span>
            )}
            {/* Quick Move Buttons (reveal on card hover) */}
            <div
              className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity flex items-center gap-0.5"
              onClick={(e) => e.stopPropagation()}
            >
              {canMoveUp && onReorderInColumn && (
                <button
                  type="button"
                  onClick={() => onReorderInColumn(card.id, 'up')}
                  className="p-1 hover:bg-stone-100 dark:hover:bg-stone-800 rounded text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 transition-colors"
                  title="Move up in column"
                >
                  <ChevronUp className="w-3.5 h-3.5" />
                </button>
              )}
              {canMoveDown && onReorderInColumn && (
                <button
                  type="button"
                  onClick={() => onReorderInColumn(card.id, 'down')}
                  className="p-1 hover:bg-stone-100 dark:hover:bg-stone-800 rounded text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 transition-colors"
                  title="Move down in column"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
              )}
              {canMovePrev && (
                <button
                  type="button"
                  onClick={() => onMoveCardQuick(card.id, 'prev')}
                  className="p-1 hover:bg-stone-100 dark:hover:bg-stone-800 rounded text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 transition-colors"
                  title="Move to previous column"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
              )}
              {canMoveNext && (
                <button
                  type="button"
                  onClick={() => onMoveCardQuick(card.id, 'next')}
                  className="p-1 hover:bg-stone-100 dark:hover:bg-stone-800 rounded text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 transition-colors"
                  title="Advance to next column"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              )}
              {onArchiveCard && (
                <button
                  type="button"
                  onClick={() => onArchiveCard(card)}
                  className="p-1 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded text-stone-400 dark:text-stone-500 hover:text-rose-600 dark:hover:text-rose-400 transition-colors ml-0.5"
                  title="Delete / Move to 7-day Archive (or right-click)"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Assignee Avatar(s) */}
            {assignedPartners.length > 0 && (
              <div
                className="flex items-center -space-x-1.5"
                title={`Assigned to ${assignedPartners.map((p) => `${p.name} (${p.role})`).join(' & ')}`}
              >
                {assignedPartners.map((p) => (
                  <div
                    key={p.id}
                    className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold tracking-tight shadow-xs ring-1 ring-white dark:ring-stone-900 ${
                      p.role === 'admin'
                        ? 'bg-indigo-600 text-white'
                        : 'bg-emerald-600 text-white'
                    }`}
                    title={`${p.name} (${p.role})`}
                  >
                    {p.avatar}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
