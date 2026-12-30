// From the original Intuitive Kanban by Bonsu-tech (github.com/Bonsu-tech/Intuitive-Kanban),
// adapted for LiferOS.
import React, { useState, useMemo } from 'react';
import {
  Archive,
  RotateCcw,
  Trash2,
  AlertTriangle,
  Clock,
  Search,
  CheckCircle2,
  Calendar,
  Sparkles,
  ArrowRight,
  ExternalLink,
} from 'lucide-react';
import { ArchivedCard, ColumnId, ColumnConfig, Partner } from '../../types/kanban';
import {
  BOARD_COLUMNS,
  ENERGY_CONFIG,
  getTagColor,
  formatDeadlineStatus,
} from '../../data/kanbanConstants';
import { dateLocale } from '../../lib/region';

interface ArchiveViewProps {
  archivedCards: ArchivedCard[];
  partners: Partner[];
  columns?: ColumnConfig[];
  tagStyles?: Record<string, { emoji?: string; colorKey?: string }>;
  onRestoreCard: (cardId: string, toColumnId?: ColumnId) => void;
  onPermanentlyDeleteCard: (cardId: string) => void;
  onEmptyArchive: () => void;
  onOpenCard?: (card: ArchivedCard) => void;
}

export const ArchiveView: React.FC<ArchiveViewProps> = ({
  archivedCards,
  partners,
  columns = BOARD_COLUMNS,
  tagStyles,
  onRestoreCard,
  onPermanentlyDeleteCard,
  onEmptyArchive,
  onOpenCard,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedColumnFilter, setSelectedColumnFilter] = useState<string>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isConfirmingEmpty, setIsConfirmingEmpty] = useState(false);
  const [restoredCardTitle, setRestoredCardTitle] = useState<string | null>(null);

  const activeColumns = columns || BOARD_COLUMNS;

  // Filter archived cards
  const filteredCards = useMemo(() => {
    return archivedCards.filter((card) => {
      // Column filter
      if (selectedColumnFilter !== 'all' && card.originalColumnId !== selectedColumnFilter) {
        return false;
      }
      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesTitle = card.title.toLowerCase().includes(q);
        const matchesNotes = card.notes?.toLowerCase().includes(q);
        const matchesTags = card.categoryTags?.some((t) => t.toLowerCase().includes(q));
        if (!matchesTitle && !matchesNotes && !matchesTags) {
          return false;
        }
      }
      return true;
    });
  }, [archivedCards, selectedColumnFilter, searchQuery]);

  const handleRestore = (card: ArchivedCard, targetColumn?: ColumnId) => {
    onRestoreCard(card.id, targetColumn);
    setRestoredCardTitle(card.title);
    setTimeout(() => {
      setRestoredCardTitle(null);
    }, 4000);
  };

  // 7-day expiration calculation
  const getExpirationInfo = (archivedAtStr: string) => {
    const archivedTime = new Date(archivedAtStr).getTime();
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    const expiresAt = archivedTime + sevenDaysMs;
    const timeLeftMs = Math.max(0, expiresAt - Date.now());

    const daysLeft = Math.floor(timeLeftMs / (24 * 60 * 60 * 1000));
    const hoursLeft = Math.floor((timeLeftMs % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));

    if (daysLeft >= 2) {
      return {
        label: `Auto-purges in ${daysLeft} days`,
        sublabel: `${daysLeft}d ${hoursLeft}h left`,
        badgeClass: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
        progress: Math.min(100, Math.round(((sevenDaysMs - timeLeftMs) / sevenDaysMs) * 100)),
      };
    } else if (daysLeft === 1) {
      return {
        label: `Auto-purges in 1 day`,
        sublabel: `24h - 48h left`,
        badgeClass: 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800',
        progress: 80,
      };
    } else {
      return {
        label: hoursLeft > 0 ? `Auto-purges in ${hoursLeft}h` : 'Purging soon today',
        sublabel: 'Final day before deletion',
        badgeClass: 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800 font-semibold',
        progress: 95,
      };
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Top Banner / Information Card */}
      <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 p-5 sm:p-6 shadow-xs space-y-4 transition-colors">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-stone-100 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-stone-800 dark:text-stone-200 flex items-center justify-center shrink-0 shadow-2xs">
              <Archive className="w-5 h-5 text-stone-700 dark:text-stone-300" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100 tracking-tight">
                  Archived & Deleted Projects
                </h2>
                <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 border border-stone-200 dark:border-stone-700">
                  {archivedCards.length} {archivedCards.length === 1 ? 'card' : 'cards'}
                </span>
              </div>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                Cards here are safely preserved for <strong>7 days</strong>. If you mistakenly deleted a card, you can re-generate it back to the active board anytime.
              </p>
            </div>
          </div>

          {/* 7-day auto-purge guarantee badge */}
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-300 text-xs self-start sm:self-auto shrink-0 shadow-2xs">
            <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <div>
              <span className="font-semibold block text-[11px] leading-tight">7-Day Auto-Purge Policy</span>
              <span className="text-[10px] text-amber-700/80 dark:text-amber-400/80">Permanent removal after 7 days</span>
            </div>
          </div>
        </div>

        {/* Success toast if card just re-generated */}
        {restoredCardTitle && (
          <div className="flex items-center justify-between px-3.5 py-2.5 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs text-emerald-900 dark:text-emerald-200 animate-in fade-in slide-in-from-top-2 duration-200">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>
                Card <strong>&quot;{restoredCardTitle}&quot;</strong> has been successfully re-generated back to the active board!
              </span>
            </div>
          </div>
        )}

        {/* Filter controls strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-stone-100 dark:border-stone-800">
          <div className="flex items-center flex-wrap gap-2.5">
            {/* Search */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500" />
              <input
                aria-label="Search archived cards"
                type="text"
                placeholder="Search archived cards..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-8 pr-3 py-1.5 text-xs bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg w-44 sm:w-56 focus:outline-hidden focus:ring-1 focus:ring-stone-400 dark:focus:ring-stone-500 focus:bg-white dark:focus:bg-stone-900 text-stone-800 dark:text-stone-100"
              />
            </div>

            {/* Column origin filter */}
            <select
              aria-label="Filter by column"
              value={selectedColumnFilter}
              onChange={(e) => setSelectedColumnFilter(e.target.value)}
              className="text-xs px-2.5 py-1.5 bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg text-stone-700 dark:text-stone-200 focus:outline-hidden focus:ring-1 focus:ring-stone-400"
            >
              <option value="all">All Original Stages</option>
              {activeColumns.map((col) => (
                <option key={col.id} value={col.id}>
                  From: {col.title}
                </option>
              ))}
            </select>
          </div>

          {/* Empty Archive action button */}
          {archivedCards.length > 0 && (
            <div>
              {isConfirmingEmpty ? (
                <div className="flex items-center gap-2 bg-rose-50 dark:bg-rose-950/60 px-3 py-1 rounded-xl border border-rose-200 dark:border-rose-800">
                  <span className="text-xs font-semibold text-rose-800 dark:text-rose-200">Permanently empty all?</span>
                  <button
                    type="button"
                    onClick={() => {
                      onEmptyArchive();
                      setIsConfirmingEmpty(false);
                    }}
                    className="px-2.5 py-1 text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white rounded-lg transition-colors"
                  >
                    Yes, Empty
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsConfirmingEmpty(false)}
                    className="px-2 py-1 text-xs text-stone-600 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-stone-800 rounded-lg transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsConfirmingEmpty(true)}
                  className="px-3 py-1.5 text-xs text-stone-500 dark:text-stone-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg border border-stone-200 dark:border-stone-700 hover:border-rose-200 dark:hover:border-rose-800 transition-colors flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Empty Archive</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Archived Cards List */}
      {filteredCards.length === 0 ? (
        <div className="bg-white dark:bg-stone-900 rounded-2xl border border-dashed border-stone-300 dark:border-stone-800 p-12 text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-400 dark:text-stone-500 mx-auto flex items-center justify-center">
            <Archive className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="font-semibold text-stone-900 dark:text-stone-100 text-sm">
              {archivedCards.length === 0 ? 'Recycle bin is clean' : 'No matching archived cards'}
            </h3>
            <p className="text-xs text-stone-500 dark:text-stone-400 max-w-sm mx-auto">
              {archivedCards.length === 0
                ? 'Whenever you delete a project card from a column or the list, it is safely stored here for 7 days so you can re-generate it if needed.'
                : 'Try adjusting your search terms or origin stage filter.'}
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredCards.map((card) => {
            const energy = ENERGY_CONFIG[card.energy] || ENERGY_CONFIG['coffee'];
            const originalCol =
              activeColumns.find((c) => c.id === card.originalColumnId) || activeColumns[0] || BOARD_COLUMNS[0];
            const expiration = getExpirationInfo(card.archivedAt);
            const assignee = partners.find((p) => p.id === card.assigneeId);
            const isConfirmingSingleDelete = confirmDeleteId === card.id;
            const formattedArchivedDate = new Date(card.archivedAt).toLocaleDateString(dateLocale(), {
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            });

            return (
              <div
                key={card.id}
                className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 p-4 sm:p-5 shadow-xs hover:shadow-md transition flex flex-col justify-between space-y-4"
              >
                {/* Card Top: Origin Stage & Expiration Pill */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    {/* Origin Column Badge */}
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 border border-stone-200 dark:border-stone-700">
                        {originalCol.emoji} {originalCol.title}
                      </span>
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${energy.badgeBg} ${energy.badgeText} ${energy.borderColor}`}
                      >
                        <energy.icon aria-hidden="true" className="inline w-3 h-3 mr-1 align-[-2px]" />{energy.label}
                      </span>
                    </div>

                    {/* Expiration Pill */}
                    <div
                      className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2.5 py-0.5 rounded-full border ${expiration.badgeClass}`}
                      title={expiration.sublabel}
                    >
                      <Clock className="w-3 h-3 shrink-0" />
                      <span>{expiration.label}</span>
                    </div>
                  </div>

                  {/* Title & Preview */}
                  <div>
                    <h3 className="font-bold text-stone-900 dark:text-stone-100 text-base leading-snug line-clamp-2">
                      {card.title}
                    </h3>
                    {card.notes && (
                      <p className="text-xs text-stone-500 dark:text-stone-400 line-clamp-2 mt-1">
                        {card.notes}
                      </p>
                    )}
                  </div>

                  {/* Category Tags */}
                  {card.categoryTags && card.categoryTags.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1 pt-1">
                      {card.categoryTags.map((tag) => {
                        const tagStyle = getTagColor(tag, tagStyles);
                        return (
                          <span
                            key={tag}
                            className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-md border ${tagStyle.bg}`}
                          >
                            {tagStyle.emoji && <span>{tagStyle.emoji}</span>}
                            <span>{tagStyle.label}</span>
                          </span>
                        );
                      })}
                    </div>
                  )}

                  {/* Archive Metadata: When it was deleted */}
                  <div className="text-[11px] text-stone-400 dark:text-stone-500 flex items-center justify-between pt-1 border-t border-stone-100 dark:border-stone-800">
                    <span>Archived on {formattedArchivedDate}</span>
                    {assignee && <span>Owner: {assignee.name}</span>}
                  </div>
                </div>

                {/* Card Action Controls: Re-generate vs Permanent Delete */}
                <div className="pt-3 border-t border-stone-100 dark:border-stone-800 flex items-center justify-between gap-2">
                  {/* Re-generate / Restore Button */}
                  <button
                    type="button"
                    onClick={() => handleRestore(card)}
                    className="px-3.5 py-2 text-xs font-bold bg-stone-900 dark:bg-stone-100 hover:bg-stone-800 dark:hover:bg-white text-white dark:text-stone-950 rounded-xl shadow-xs transition-colors flex items-center gap-1.5"
                    title={`Re-generate card back to ${originalCol.title}`}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Re-generate Card</span>
                  </button>

                  {/* Re-generate to custom column dropdown or direct options */}
                  <div className="flex items-center gap-1">
                    {isConfirmingSingleDelete ? (
                      <div className="flex items-center gap-1.5 bg-rose-50 dark:bg-rose-950/60 p-1 rounded-lg border border-rose-200 dark:border-rose-800">
                        <span className="text-[11px] font-bold text-rose-700 dark:text-rose-300">Delete forever?</span>
                        <button
                          type="button"
                          onClick={() => {
                            onPermanentlyDeleteCard(card.id);
                            setConfirmDeleteId(null);
                          }}
                          className="px-2 py-1 text-[10px] font-bold bg-rose-600 hover:bg-rose-700 text-white rounded transition-colors"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-1.5 py-1 text-[10px] text-stone-600 dark:text-stone-400 hover:bg-stone-200 dark:hover:bg-stone-800 rounded transition-colors"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(card.id)}
                        className="p-2 text-stone-400 dark:text-stone-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg border border-transparent hover:border-rose-200 dark:hover:border-rose-800 transition-colors"
                        title="Permanently delete now (bypasses 7-day holding period)"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
