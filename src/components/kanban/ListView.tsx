// From the original Intuitive Kanban by Bonsu-tech (github.com/Bonsu-tech/Intuitive-Kanban),
// adapted for LiferOS.
import React, { useState, useEffect } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Zap,
  Coffee,
  Cookie,
  CheckSquare,
  AlertTriangle,
  ChevronLeft,
  ChevronRight as ArrowRightIcon,
  Plus,
  Calendar,
  Bell,
  Trash2,
  Edit3,
  Check,
  X,
  MessageSquare,
} from 'lucide-react';
import { ColumnId, ColumnConfig, KanbanCard, Partner } from '../../types/kanban';
import {
  BOARD_COLUMNS,
  ENERGY_CONFIG,
  TAG_COLORS,
  getTagColor,
  formatDeadlineStatus,
} from '../../data/kanbanConstants';
import { clickOnEnter } from '../../lib/press';

interface ListViewProps {
  cards: KanbanCard[];
  partners: Partner[];
  columns?: ColumnConfig[];
  tagStyles?: Record<string, { emoji?: string; colorKey?: string }>;
  onOpenCard: (card: KanbanCard) => void;
  onMoveCardQuick: (cardId: string, direction: 'prev' | 'next') => void;
  onOpenNewCardInColumn: (columnId: string) => void;
  onContextMenu?: (e: React.MouseEvent, card: KanbanCard) => void;
  onArchiveCard?: (card: KanbanCard) => void;
  onUpdateColumn?: (columnId: ColumnId, updates: Partial<ColumnConfig>) => void;
  onUpdateCard?: (cardId: string, updates: Partial<KanbanCard>) => void;
}

interface ListCardItemProps {
  card: KanbanCard;
  partners: Partner[];
  tagStyles?: Record<string, { emoji?: string; colorKey?: string }>;
  canMovePrev: boolean;
  canMoveNext: boolean;
  onOpenCard: (card: KanbanCard) => void;
  onMoveCardQuick: (cardId: string, direction: 'prev' | 'next') => void;
  onContextMenu?: (e: React.MouseEvent, card: KanbanCard) => void;
  onArchiveCard?: (card: KanbanCard) => void;
  onUpdateCard?: (cardId: string, updates: Partial<KanbanCard>) => void;
}

const ListCardItem: React.FC<ListCardItemProps> = ({
  card,
  partners,
  tagStyles,
  canMovePrev,
  canMoveNext,
  onOpenCard,
  onMoveCardQuick,
  onContextMenu,
  onArchiveCard,
  onUpdateCard,
}) => {
  const energy = ENERGY_CONFIG[card.energy] || ENERGY_CONFIG['coffee'];
  const totalSubtasks = card.subtasks?.length || 0;
  const completedSubtasks = card.subtasks?.filter((s) => s.completed).length || 0;
  const assignedPartners: Partner[] = React.useMemo(() => {
    const ids = Array.isArray(card.assigneeIds)
      ? card.assigneeIds
      : card.assigneeId
      ? [card.assigneeId]
      : [];
    return ids.map((id) => partners.find((p) => p.id === id)).filter(Boolean) as Partner[];
  }, [card.assigneeIds, card.assigneeId, partners]);
  const deadlineStatus = formatDeadlineStatus(card.dueDate, card.dueTime);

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

  return (
    <div
      tabIndex={0}
      onKeyDown={clickOnEnter}
      onClick={() => onOpenCard(card)}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onContextMenu?.(e, card);
      }}
      className="p-3.5 sm:px-5 hover:bg-stone-50/70 dark:hover:bg-stone-800/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer transition-colors group"
    >
      {/* Title and tags */}
      <div className="space-y-1.5 min-w-0 flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          <span
            className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${energy.badgeBg} ${energy.badgeText} ${energy.borderColor}`}
          >
            <energy.icon aria-hidden="true" className="inline w-3 h-3 mr-1 align-[-2px]" />{energy.label}
          </span>

          {card.categoryTags?.map((tag) => {
            const tagStyle = getTagColor(tag, tagStyles);
            return (
              <span
                key={tag}
                className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-md border font-semibold shadow-2xs ${tagStyle.bg}`}
              >
                {tagStyle.emoji && <span>{tagStyle.emoji}</span>}
                <span>{tagStyle.label}</span>
              </span>
            );
          })}

          {deadlineStatus && (
            <span
              className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded border ${deadlineStatus.badgeClass}`}
              title={`Due: ${card.dueDate}${card.dueTime ? ` at ${card.dueTime}` : ''}`}
            >
              <Calendar className="w-2.5 h-2.5" />
              <span>{deadlineStatus.label}</span>
              {card.reminder && card.reminder !== 'none' && (
                <Bell className="w-2.5 h-2.5 opacity-80" />
              )}
            </span>
          )}

          {totalSubtasks > 0 && (
            <span className="text-[11px] text-stone-500 dark:text-stone-400 flex items-center gap-0.5">
              <CheckSquare className="w-3 h-3 text-stone-400 dark:text-stone-500" />
              {completedSubtasks}/{totalSubtasks}
            </span>
          )}

          {card.comments && card.comments.length > 0 && (
            <span
              className="text-[11px] text-stone-500 dark:text-stone-400 flex items-center gap-0.5"
              title={`${card.comments.length} comment${card.comments.length === 1 ? '' : 's'}`}
            >
              <MessageSquare className="w-3 h-3 text-stone-400 dark:text-stone-500" />
              {card.comments.length}
            </span>
          )}
        </div>

        {/* Card Title (Click to inline edit, or click elsewhere on row to open card modal) */}
        {isEditingTitle ? (
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex items-center gap-1.5 max-w-xl"
          >
            <input
              aria-label="Card title"
              type="text"
              value={tempTitle}
              onChange={(e) => setTempTitle(e.target.value)}
              onBlur={() => handleSaveTitle()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSaveTitle();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  handleCancelTitle();
                }
              }}
              autoFocus
              placeholder="Card title..."
              className="w-full text-sm font-semibold px-2 py-1 rounded-lg border border-stone-300 dark:border-stone-600 bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 focus:outline-hidden focus:ring-2 focus:ring-stone-400 dark:focus:ring-stone-500 shadow-2xs"
            />
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                handleSaveTitle();
              }}
              className="p-1 rounded bg-emerald-600 text-white hover:bg-emerald-700 shadow-2xs transition-colors shrink-0"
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
              className="p-1 rounded bg-stone-200 dark:bg-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-300 dark:hover:bg-stone-600 transition-colors shrink-0"
              title="Cancel (Esc)"
            >
              <X className="w-3.5 h-3.5" />
            </button>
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
            className="group/title inline-flex items-center gap-1.5 cursor-pointer rounded px-1 py-0.5 -mx-1 hover:bg-stone-200/60 dark:hover:bg-stone-700/60 transition-colors max-w-full"
            title="Click to edit card title directly (or click elsewhere to open card)"
          >
            <h4 className="text-sm font-semibold text-stone-900 dark:text-stone-100 leading-snug truncate">
              {card.title}
            </h4>
            <Edit3 className="w-3 h-3 text-stone-400 dark:text-stone-500 opacity-0 group-hover/title:opacity-100 hover:text-stone-700 dark:hover:text-stone-300 transition-opacity shrink-0" />
          </div>
        )}
      </div>

      {/* Right side: Assignee, Move Controls, and Quick Delete */}
      <div
        className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        {assignedPartners.length > 0 && (
          <div
            className="flex items-center -space-x-1.5"
            title={`Assigned to ${assignedPartners.map((p) => `${p.name} (${p.role})`).join(' & ')}`}
          >
            {assignedPartners.map((p) => (
              <div
                key={p.id}
                className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold ring-1.5 ring-white dark:ring-stone-800/50 shadow-2xs ${
                  p.role === 'admin'
                    ? 'bg-indigo-600 text-white'
                    : 'bg-emerald-600 text-white'
                }`}
                title={`Assigned to ${p.name}`}
              >
                {p.avatar}
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center gap-1 bg-stone-100 dark:bg-stone-800 p-0.5 rounded-lg border border-stone-200 dark:border-stone-700">
          <button
            disabled={!canMovePrev}
            onClick={() => onMoveCardQuick(card.id, 'prev')}
            className={`p-1 rounded text-xs transition-colors ${
              canMovePrev
                ? 'text-stone-700 dark:text-stone-300 hover:bg-white dark:hover:bg-stone-700 hover:text-stone-950 dark:hover:text-white'
                : 'text-stone-300 dark:text-stone-600 cursor-not-allowed'
            }`}
            title="Move to previous stage"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <span className="text-[10px] font-medium text-stone-400 dark:text-stone-500 px-1">
            Stage
          </span>
          <button
            disabled={!canMoveNext}
            onClick={() => onMoveCardQuick(card.id, 'next')}
            className={`p-1 rounded text-xs transition-colors ${
              canMoveNext
                ? 'text-stone-700 dark:text-stone-300 hover:bg-white dark:hover:bg-stone-700 hover:text-stone-950 dark:hover:text-white'
                : 'text-stone-300 dark:text-stone-600 cursor-not-allowed'
            }`}
            title="Advance to next stage"
          >
            <ArrowRightIcon className="w-3.5 h-3.5" />
          </button>
        </div>

        {onArchiveCard && (
          <button
            type="button"
            onClick={() => onArchiveCard(card)}
            className="p-1.5 rounded-lg text-stone-400 dark:text-stone-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors opacity-80 group-hover:opacity-100"
            title="Delete / Move to 7-day Archive (or right-click)"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
};

export const ListView: React.FC<ListViewProps> = ({
  cards,
  partners,
  columns = BOARD_COLUMNS,
  tagStyles,
  onOpenCard,
  onMoveCardQuick,
  onOpenNewCardInColumn,
  onContextMenu,
  onArchiveCard,
  onUpdateColumn,
  onUpdateCard,
}) => {
  // Collapsed columns state
  const [collapsedCols, setCollapsedCols] = useState<Record<string, boolean>>({});

  const toggleCollapse = (colId: string) => {
    setCollapsedCols((prev) => ({ ...prev, [colId]: !prev[colId] }));
  };

  const activeColumns = columns || BOARD_COLUMNS;

  return (
    <div className="max-w-4xl mx-auto px-4 py-6 space-y-4">
      {activeColumns.map((column, colIdx) => {
        const columnCards = cards
          .filter((c) => c.columnId === column.id)
          .sort((a, b) => a.order - b.order);
        const isCollapsed = !!collapsedCols[column.id];

        const canMovePrev = colIdx > 0;
        const canMoveNext = colIdx < activeColumns.length - 1;

        return (
          <div
            key={column.id}
            className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 overflow-hidden shadow-2xs transition"
          >
            {/* Column Accordion Header */}
            <div
              role="button"
              tabIndex={0}
              onKeyDown={clickOnEnter}
              aria-expanded={!isCollapsed}
              onClick={() => toggleCollapse(column.id)}
              className="p-3.5 sm:px-5 flex items-center justify-between cursor-pointer bg-stone-50/70 dark:bg-stone-800/60 hover:bg-stone-100/70 dark:hover:bg-stone-800 border-b border-stone-200/60 dark:border-stone-800"
            >
              <div className="flex items-center gap-2.5">
                <span className="text-stone-400 dark:text-stone-500">
                  {isCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </span>
                <span className="text-base">{column.emoji}</span>
                <h3 className="font-semibold text-stone-900 dark:text-stone-100 text-sm tracking-tight">
                  {column.title}
                </h3>
                <span className="text-xs px-2 py-0.5 rounded-full bg-stone-200 dark:bg-stone-800 text-stone-700 dark:text-stone-300 font-semibold">
                  {columnCards.length}
                </span>
              </div>

              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenNewCardInColumn(column.id);
                }}
                className="p-1 rounded-md text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-200 dark:hover:bg-stone-700 transition-colors"
                title={`Add card to ${column.title}`}
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            {/* Column Cards in List format */}
            {!isCollapsed && (
              <div className="divide-y divide-stone-100 dark:divide-stone-800/80">
                {columnCards.length === 0 ? (
                  <div className="p-4 text-center text-xs text-stone-400 dark:text-stone-500 italic">
                    No projects in this stage.
                  </div>
                ) : (
                  columnCards.map((card) => (
                    <ListCardItem
                      key={card.id}
                      card={card}
                      partners={partners}
                      tagStyles={tagStyles}
                      canMovePrev={canMovePrev}
                      canMoveNext={canMoveNext}
                      onOpenCard={onOpenCard}
                      onMoveCardQuick={onMoveCardQuick}
                      onContextMenu={onContextMenu}
                      onArchiveCard={onArchiveCard}
                      onUpdateCard={onUpdateCard}
                    />
                  ))
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
