// From the original Intuitive Kanban by Bonsu-tech (github.com/Bonsu-tech/Intuitive-Kanban),
// adapted for LiferOS.
import React, { useEffect, useRef } from 'react';
import {
  Trash2,
  ExternalLink,
  ChevronRight,
  ChevronLeft,
  Archive,
  Zap,
} from 'lucide-react';
import { KanbanCard, ColumnId, ColumnConfig } from '../../types/kanban';
import { BOARD_COLUMNS, ENERGY_CONFIG } from '../../data/kanbanConstants';

interface CardContextMenuProps {
  card: KanbanCard | null;
  position: { x: number; y: number } | null;
  onClose: () => void;
  onOpenCard: (card: KanbanCard) => void;
  onArchiveCard: (card: KanbanCard) => void;
  onMoveCardQuick?: (cardId: string, direction: 'prev' | 'next') => void;
  /** The board's columns in order (LiferOS boards can have their own). */
  columns?: ColumnConfig[];
}

export const CardContextMenu: React.FC<CardContextMenuProps> = ({
  card,
  position,
  onClose,
  onOpenCard,
  onArchiveCard,
  onMoveCardQuick,
  columns = BOARD_COLUMNS,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    const handleScroll = () => {
      onClose();
    };

    window.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScroll, true);

    return () => {
      window.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [onClose]);

  if (!card || !position) return null;

  // Calculate coordinates to prevent screen clipping
  const menuWidth = 230;
  const menuHeight = 220;
  const screenW = window.innerWidth;
  const screenH = window.innerHeight;

  const left = position.x + menuWidth > screenW ? Math.max(10, position.x - menuWidth) : position.x;
  const top = position.y + menuHeight > screenH ? Math.max(10, position.y - menuHeight) : position.y;

  const colIdx = columns.findIndex((c) => c.id === card.columnId);
  const currentColumn = columns[colIdx] || columns[0];
  const canMovePrev = colIdx > 0;
  const canMoveNext = colIdx < columns.length - 1;
  const energy = ENERGY_CONFIG[card.energy] || ENERGY_CONFIG['coffee'];

  return (
    <div
      ref={menuRef}
      id="card-context-menu"
      style={{ left: `${left}px`, top: `${top}px` }}
      className="fixed z-50 w-56 bg-white/98 dark:bg-stone-900/98 backdrop-blur-md rounded-xl border border-stone-200/90 dark:border-stone-700/90 shadow-xl overflow-hidden py-1 text-xs select-none animate-in fade-in zoom-in-95 duration-100 ring-1 ring-black/5 dark:ring-white/10"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Header with Card Title & Column context */}
      <div className="px-3 py-2 border-b border-stone-100 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-800/70">
        <div className="flex items-center gap-1.5 mb-1">
          <span className="text-[11px] font-semibold px-1.5 py-0.2 rounded bg-stone-200/70 dark:bg-stone-700 text-stone-700 dark:text-stone-300">
            {currentColumn.emoji} {currentColumn.title}
          </span>
          <energy.icon role="img" aria-label={energy.label} className={`w-3 h-3 shrink-0 ${energy.badgeText}`} />
        </div>
        <p className="font-semibold text-stone-900 dark:text-stone-100 text-xs truncate" title={card.title}>
          {card.title}
        </p>
      </div>

      {/* Action items */}
      <div className="py-1">
        <button
          type="button"
          id="context-menu-open-card"
          onClick={() => {
            onClose();
            onOpenCard(card);
          }}
          className="w-full px-3 py-2 text-left hover:bg-stone-100/80 dark:hover:bg-stone-800/80 flex items-center gap-2 text-stone-700 dark:text-stone-300 hover:text-stone-950 dark:hover:text-stone-100 font-medium transition-colors"
        >
          <ExternalLink className="w-3.5 h-3.5 text-stone-500 dark:text-stone-400" />
          <span>Open Card Details</span>
        </button>

        {onMoveCardQuick && (canMovePrev || canMoveNext) && (
          <div className="border-t border-stone-100 dark:border-stone-800 my-1 py-1">
            {canMoveNext && (
              <button
                type="button"
                id="context-menu-advance-stage"
                onClick={() => {
                  onClose();
                  onMoveCardQuick(card.id, 'next');
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-stone-100/80 dark:hover:bg-stone-800/80 flex items-center justify-between text-stone-700 dark:text-stone-300 hover:text-stone-950 dark:hover:text-stone-100 font-medium transition-colors"
              >
                <span className="flex items-center gap-2">
                  <ChevronRight className="w-3.5 h-3.5 text-stone-500 dark:text-stone-400" />
                  <span>Advance to {columns[colIdx + 1]?.title}</span>
                </span>
              </button>
            )}
            {canMovePrev && (
              <button
                type="button"
                id="context-menu-prev-stage"
                onClick={() => {
                  onClose();
                  onMoveCardQuick(card.id, 'prev');
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-stone-100/80 dark:hover:bg-stone-800/80 flex items-center justify-between text-stone-700 dark:text-stone-300 hover:text-stone-950 dark:hover:text-stone-100 font-medium transition-colors"
              >
                <span className="flex items-center gap-2">
                  <ChevronLeft className="w-3.5 h-3.5 text-stone-500 dark:text-stone-400" />
                  <span>Move back to {columns[colIdx - 1]?.title}</span>
                </span>
              </button>
            )}
          </div>
        )}

        <div className="border-t border-stone-100 dark:border-stone-800 my-1" />

        {/* Delete / Archive Card - Highlighted prominently */}
        <button
          type="button"
          id="context-menu-delete-card"
          onClick={() => {
            onClose();
            onArchiveCard(card);
          }}
          className="w-full px-3 py-2 text-left hover:bg-rose-50 dark:hover:bg-rose-950/50 flex items-start gap-2 text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 transition-colors group"
        >
          <Trash2 className="w-4 h-4 text-rose-600 dark:text-rose-400 mt-0.5 shrink-0 group-hover:scale-105 transition-transform" />
          <div>
            <div className="font-semibold text-rose-700 dark:text-rose-300 text-xs">Delete / Archive Card</div>
            <div className="text-[10px] text-rose-500 dark:text-rose-400/80 font-normal">
              Safe in 7-day Archive bin
            </div>
          </div>
        </button>
      </div>
    </div>
  );
};
