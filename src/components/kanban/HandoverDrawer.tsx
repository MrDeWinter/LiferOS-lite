// From the original Intuitive Kanban by Bonsu-tech (github.com/Bonsu-tech/Intuitive-Kanban),
// adapted for LiferOS.
import React, { useState, useMemo } from 'react';
import {
  X,
  History,
  ArrowRight,
  PlusCircle,
  CheckCircle2,
  Trash2,
  Edit3,
  Sparkles,
  Calendar,
  Clock,
  CheckSquare,
  MessageSquare,
  Link as LinkIcon,
  Paperclip,
  BookmarkCheck,
  UserCheck,
  Archive,
  RotateCcw,
  Search,
  Filter,
  CalendarRange,
  ChevronDown,
  RotateCw,
  Columns3,
  Send,
} from 'lucide-react';
import { ActivityEvent, ColumnConfig, KanbanCard, Partner } from '../../types/kanban';
import { BOARD_COLUMNS } from '../../data/kanbanConstants';
import { deduplicateActivities } from '../../lib/kanbanStore';
import { useEscapeToClose } from '../../lib/escape';

interface HandoverDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  activities: ActivityEvent[];
  partners: Partner[];
  columns?: ColumnConfig[];
  cards?: KanbanCard[];
  /** LiferOS: leave a note for whoever picks the work up next. */
  onAddNote?: (text: string) => void;
}

type ActivityFilterType =
  | 'all'
  | 'deadline'
  | 'subtask'
  | 'comment'
  | 'link_attachment'
  | 'move'
  | 'archive';
type TimeRangePreset = 'all' | '1day' | '7days' | 'this_month' | 'custom';

export const HandoverDrawer: React.FC<HandoverDrawerProps> = ({
  isOpen,
  onClose,
  activities,
  partners,
  columns = BOARD_COLUMNS,
  cards = [],
  onAddNote,
}) => {
  const [noteDraft, setNoteDraft] = useState('');
  const [filterType, setFilterType] = useState<ActivityFilterType>('all');
  const [timeRange, setTimeRange] = useState<TimeRangePreset>('all');
  const [customStartDate, setCustomStartDate] = useState<string>('');
  const [customEndDate, setCustomEndDate] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');

  useEscapeToClose(onClose, isOpen);

  if (!isOpen) return null;

  const activeCols = columns || BOARD_COLUMNS;

  const getColumnName = (colId?: string) => {
    const col = activeCols.find((c) => c.id === colId);
    return col ? `${col.emoji} ${col.title}` : colId || '';
  };

  const getActivityBadge = (act: ActivityEvent) => {
    const action = act.action;
    const details = (act.details || '').toLowerCase();

    if (action === 'deadline') {
      if (details.includes('removed')) {
        return {
          icon: <Calendar className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />,
          bg: 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300',
          label: 'Deadline Removed',
        };
      }
      return {
        icon: <Calendar className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />,
        bg: 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900/60 text-amber-700 dark:text-amber-300',
        label: 'Deadline Scheduled',
      };
    }

    if (action === 'subtask') {
      if (details.includes('completed')) {
        return {
          icon: <CheckSquare className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />,
          bg: 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-300',
          label: 'Subtask Done',
        };
      }
      if (details.includes('reopened')) {
        return {
          icon: <CheckSquare className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />,
          bg: 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900/60 text-amber-700 dark:text-amber-300',
          label: 'Subtask Reopened',
        };
      }
      if (details.includes('removed')) {
        return {
          icon: <Trash2 className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />,
          bg: 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300',
          label: 'Subtask Removed',
        };
      }
      return {
        icon: <CheckSquare className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />,
        bg: 'bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-900/60 text-indigo-700 dark:text-indigo-300',
        label: 'Subtask Added',
      };
    }

    if (action === 'comment') {
      return {
        icon: <MessageSquare className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />,
        bg: 'bg-violet-50 dark:bg-violet-950/40 border-violet-200 dark:border-violet-900/60 text-violet-700 dark:text-violet-300',
        label: 'Card Comment',
      };
    }

    if (action === 'link') {
      return {
        icon: <LinkIcon className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />,
        bg: 'bg-cyan-50 dark:bg-cyan-950/40 border-cyan-200 dark:border-cyan-900/60 text-cyan-700 dark:text-cyan-300',
        label: 'Reference Link',
      };
    }

    if (action === 'attachment') {
      return {
        icon: <Paperclip className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />,
        bg: 'bg-purple-50 dark:bg-purple-950/40 border-purple-200 dark:border-purple-900/60 text-purple-700 dark:text-purple-300',
        label: 'Attachment',
      };
    }

    if (action === 'vetting') {
      return {
        icon: <BookmarkCheck className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />,
        bg: 'bg-teal-50 dark:bg-teal-950/40 border-teal-200 dark:border-teal-900/60 text-teal-700 dark:text-teal-300',
        label: 'Vetting Checklist',
      };
    }

    if (action === 'assignee') {
      // Whoever on the board is named in the entry.
      const named = partners.filter((p) => details.includes(p.name.toLowerCase()));
      const isUnassigned = details.includes('unassigned');

      return {
        icon: <UserCheck className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />,
        bg: 'bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-900/60 text-indigo-700 dark:text-indigo-300',
        label:
          named.length > 1
            ? 'Shared Assignment'
            : named.length === 1
            ? `${named[0].name} Assigned`
            : isUnassigned
            ? 'Unassigned'
            : 'Assignee Updated',
      };
    }

    if (action === 'handover') {
      return {
        icon: <History className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />,
        bg: 'bg-violet-50 dark:bg-violet-950/40 border-violet-200 dark:border-violet-900/60 text-violet-700 dark:text-violet-300',
        label: 'Handover Note',
      };
    }

    if (action === 'column') {
      return {
        icon: <Columns3 className="w-3.5 h-3.5 text-stone-600 dark:text-stone-400" />,
        bg: 'bg-stone-100 dark:bg-stone-800 border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300',
        label: 'Board Columns',
      };
    }

    if (action === 'archive') {
      return {
        icon: <Archive className="w-3.5 h-3.5 text-stone-600 dark:text-stone-400" />,
        bg: 'bg-stone-100 dark:bg-stone-800 border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300',
        label: 'Archived',
      };
    }

    if (action === 'restore') {
      return {
        icon: <RotateCcw className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />,
        bg: 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-300',
        label: 'Restored',
      };
    }

    if (action === 'create') {
      return {
        icon: <PlusCircle className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />,
        bg: 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-900/60 text-blue-700 dark:text-blue-300',
        label: 'Created Card',
      };
    }

    if (action === 'move') {
      return {
        icon: <ArrowRight className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />,
        bg: 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900/60 text-amber-700 dark:text-amber-300',
        label: 'Column Move',
      };
    }

    if (action === 'delete') {
      return {
        icon: <Trash2 className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />,
        bg: 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300',
        label: 'Deleted',
      };
    }

    return {
      icon: <Edit3 className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />,
      bg: 'bg-purple-50 dark:bg-purple-950/40 border-purple-200 dark:border-purple-900/60 text-purple-700 dark:text-purple-300',
      label: 'Card Update',
    };
  };

  const formatRelativeTime = (timestamp: string) => {
    const diffMs = Date.now() - new Date(timestamp).getTime();
    const diffMin = Math.floor(diffMs / (1000 * 60));
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

    if (diffMin < 1) return 'Just now';
    if (diffMin < 60) return `${diffMin}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    return `${diffDays}d ago`;
  };

  const uniqueActivities = useMemo(() => {
    return deduplicateActivities(activities);
  }, [activities]);

  const filteredActivities = useMemo(() => {
    const now = Date.now();
    let startTime: number | null = null;
    let endTime: number | null = null;

    if (timeRange === '1day') {
      startTime = now - 24 * 60 * 60 * 1000;
    } else if (timeRange === '7days') {
      startTime = now - 7 * 24 * 60 * 60 * 1000;
    } else if (timeRange === 'this_month') {
      const d = new Date();
      startTime = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
    } else if (timeRange === 'custom') {
      if (customStartDate) {
        const s = new Date(customStartDate);
        s.setHours(0, 0, 0, 0);
        startTime = s.getTime();
      }
      if (customEndDate) {
        const e = new Date(customEndDate);
        e.setHours(23, 59, 59, 999);
        endTime = e.getTime();
      }
    }

    return uniqueActivities.filter((act) => {
      // Exclude activities for deleted cards if cardId exists and cards array is present
      if (cards && cards.length > 0 && act.cardId && filterType !== 'archive') {
        const cardExists = cards.some((c) => c.id === act.cardId);
        if (!cardExists) return false;
      }

      // 1. Time range filter
      const actTime = new Date(act.timestamp || 0).getTime();
      if (startTime !== null && actTime < startTime) return false;
      if (endTime !== null && actTime > endTime) return false;

      // 2. Type filter
      if (filterType === 'deadline' && act.action !== 'deadline') return false;
      if (filterType === 'subtask' && act.action !== 'subtask') return false;
      if (filterType === 'comment' && act.action !== 'comment') return false;
      if (
        filterType === 'link_attachment' &&
        act.action !== 'link' &&
        act.action !== 'attachment'
      )
        return false;
      if (filterType === 'move' && act.action !== 'move') return false;
      if (
        filterType === 'archive' &&
        act.action !== 'archive' &&
        act.action !== 'restore' &&
        act.action !== 'delete'
      )
        return false;

      // 3. Search query
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const titleMatch = (act.cardTitle || '').toLowerCase().includes(query);
        const partnerMatch = (act.partnerName || '').toLowerCase().includes(query);
        const detailsMatch = (act.details || '').toLowerCase().includes(query);
        if (!titleMatch && !partnerMatch && !detailsMatch) return false;
      }

      return true;
    });
  }, [uniqueActivities, cards, filterType, timeRange, customStartDate, customEndDate, searchQuery]);

  const getTimeRangeLabel = () => {
    switch (timeRange) {
      case '1day':
        return 'Past 24 Hours';
      case '7days':
        return 'Last 7 Days';
      case 'this_month':
        return 'This Month';
      case 'custom':
        if (customStartDate && customEndDate) {
          return `${customStartDate} → ${customEndDate}`;
        }
        if (customStartDate) return `Since ${customStartDate}`;
        if (customEndDate) return `Until ${customEndDate}`;
        return 'Custom Date Range';
      default:
        return 'All Time';
    }
  };

  const isFilterActive =
    filterType !== 'all' ||
    timeRange !== 'all' ||
    Boolean(searchQuery.trim());

  const resetAllFilters = () => {
    setFilterType('all');
    setTimeRange('all');
    setCustomStartDate('');
    setCustomEndDate('');
    setSearchQuery('');
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-stone-900/40 dark:bg-stone-950/60 backdrop-blur-2xs animate-fadeIn">
      <div role="dialog" aria-modal="true" aria-labelledby="handover-title" className="w-full max-w-lg bg-white dark:bg-stone-900 h-full shadow-2xl border-l border-stone-200 dark:border-stone-800 flex flex-col">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between bg-stone-50 dark:bg-stone-900/90">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-950 flex items-center justify-center font-bold shadow-xs">
              <History className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 id="handover-title" className="text-sm font-bold text-stone-900 dark:text-stone-100">
                  Partner Handover Stream
                </h2>
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-stone-200 dark:bg-stone-800 text-stone-700 dark:text-stone-300">
                  {filteredActivities.length}
                </span>
              </div>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Audit trail with custom time range & granular activity filters
              </p>
            </div>
          </div>
          <button
            aria-label="Close"
            onClick={onClose}
            className="p-1.5 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 rounded-lg hover:bg-stone-200 dark:hover:bg-stone-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Collaborating Partners List */}
        <div className="py-2.5 px-5 bg-stone-100/70 dark:bg-stone-800/40 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between text-xs">
          <span className="font-semibold text-stone-600 dark:text-stone-400">Collaborators:</span>
          <div className="flex items-center gap-2">
            {partners.map((p) => (
              <span
                key={p.id}
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-stone-800 dark:text-stone-200 font-medium shadow-2xs"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                <span>{p.name}</span>
                <span className="text-[10px] uppercase font-bold text-stone-400 dark:text-stone-500">
                  ({p.role})
                </span>
              </span>
            ))}
          </div>
        </div>

        {/* LiferOS: handover note composer */}
        {onAddNote && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!noteDraft.trim()) return;
              onAddNote(noteDraft.trim());
              setNoteDraft('');
            }}
            className="px-5 py-2.5 border-b border-stone-200 dark:border-stone-800 bg-violet-50/40 dark:bg-violet-950/10 flex items-center gap-2"
          >
            <input
              aria-label="Handover note"
              type="text"
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              placeholder="Leave a handover note for whoever picks this up next…"
              className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-1 focus:ring-violet-500"
            />
            <button
              type="submit"
              disabled={!noteDraft.trim()}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-violet-600 text-white hover:bg-violet-700 disabled:opacity-40"
            >
              <Send className="w-3 h-3" /> Post
            </button>
          </form>
        )}

        {/* Search, Time Range & Category Filters bar */}
        <div className="p-3 border-b border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 space-y-2.5">
          {/* Search Input */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
            <input
              aria-label="Search activities"
              type="text"
              placeholder="Search activities by card, partner, or change..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-8 pr-7 py-1.5 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800/60 text-stone-900 dark:text-stone-100 placeholder-stone-400 focus:outline-none focus:ring-1 focus:ring-stone-400 dark:focus:ring-stone-600"
            />
            {searchQuery && (
              <button
                aria-label="Clear the search"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600 dark:hover:text-stone-200 text-xs"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Time Range Selector */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-stone-500 dark:text-stone-400 font-medium px-0.5">
              <span className="flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-stone-400" />
                Time Range:
              </span>
              <span className="font-semibold text-stone-800 dark:text-stone-200">
                {getTimeRangeLabel()}
              </span>
            </div>

            <div className="flex items-center gap-1 overflow-x-auto pb-0.5 text-[11px] no-scrollbar">
              <button
                onClick={() => setTimeRange('all')}
                className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors ${
                  timeRange === 'all'
                    ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-950 shadow-2xs'
                    : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-400 hover:bg-stone-200 dark:hover:bg-stone-700'
                }`}
              >
                All Time
              </button>
              <button
                onClick={() => setTimeRange('1day')}
                className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors flex items-center gap-1 ${
                  timeRange === '1day'
                    ? 'bg-amber-600 text-white shadow-2xs'
                    : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-400 hover:bg-stone-200 dark:hover:bg-stone-700'
                }`}
              >
                1 Day
              </button>
              <button
                onClick={() => setTimeRange('7days')}
                className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors flex items-center gap-1 ${
                  timeRange === '7days'
                    ? 'bg-indigo-600 text-white shadow-2xs'
                    : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-400 hover:bg-stone-200 dark:hover:bg-stone-700'
                }`}
              >
                Last Week
              </button>
              <button
                onClick={() => setTimeRange('this_month')}
                className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors flex items-center gap-1 ${
                  timeRange === 'this_month'
                    ? 'bg-teal-600 text-white shadow-2xs'
                    : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-400 hover:bg-stone-200 dark:hover:bg-stone-700'
                }`}
              >
                This Month
              </button>
              <button
                onClick={() => setTimeRange('custom')}
                className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors flex items-center gap-1 ${
                  timeRange === 'custom'
                    ? 'bg-purple-600 text-white shadow-2xs'
                    : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-400 hover:bg-stone-200 dark:hover:bg-stone-700'
                }`}
              >
                <CalendarRange className="w-3 h-3" />
                Custom Range
              </button>
            </div>

            {/* Custom Date Range Pickers */}
            {timeRange === 'custom' && (
              <div className="p-2.5 bg-stone-50 dark:bg-stone-800/60 rounded-lg border border-stone-200 dark:border-stone-700 flex flex-wrap items-center gap-2 text-xs animate-fadeIn">
                <div className="flex items-center gap-1.5 flex-1 min-w-[130px]">
                  <span className="text-[10px] uppercase font-bold text-stone-400 dark:text-stone-500">
                    From:
                  </span>
                  <input
                    aria-label="From"
                    type="date"
                    value={customStartDate}
                    onChange={(e) => setCustomStartDate(e.target.value)}
                    className="w-full px-2 py-1 text-xs rounded border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-800 dark:text-stone-200 focus:outline-none focus:ring-1 focus:ring-purple-500"
                  />
                </div>
                <div className="flex items-center gap-1.5 flex-1 min-w-[130px]">
                  <span className="text-[10px] uppercase font-bold text-stone-400 dark:text-stone-500">
                    To:
                  </span>
                  <input
                    aria-label="To"
                    type="date"
                    value={customEndDate}
                    onChange={(e) => setCustomEndDate(e.target.value)}
                    className="w-full px-2 py-1 text-xs rounded border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-800 dark:text-stone-200 focus:outline-none focus:ring-1 focus:ring-purple-500"
                  />
                </div>
                {(customStartDate || customEndDate) && (
                  <button
                    onClick={() => {
                      setCustomStartDate('');
                      setCustomEndDate('');
                    }}
                    className="px-2 py-1 text-[11px] rounded bg-stone-200 dark:bg-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-300 dark:hover:bg-stone-600 transition-colors"
                  >
                    Clear dates
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Category Filter Pills */}
          <div className="pt-1 border-t border-stone-100 dark:border-stone-800 space-y-2">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-[11px] no-scrollbar">
              <button
                onClick={() => setFilterType('all')}
                className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors ${
                  filterType === 'all'
                    ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-950 shadow-2xs'
                    : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-400 hover:bg-stone-200 dark:hover:bg-stone-700'
                }`}
              >
                All Events
              </button>
              <button
                onClick={() => setFilterType('deadline')}
                className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors flex items-center gap-1 ${
                  filterType === 'deadline'
                    ? 'bg-amber-600 text-white shadow-2xs'
                    : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-400 hover:bg-stone-200 dark:hover:bg-stone-700'
                }`}
              >
                <Calendar className="w-3 h-3" />
                Deadlines
              </button>
              <button
                onClick={() => setFilterType('subtask')}
                className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors flex items-center gap-1 ${
                  filterType === 'subtask'
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-400 hover:bg-stone-200 dark:hover:bg-stone-700'
                }`}
              >
                <CheckSquare className="w-3 h-3" />
                Subtasks
              </button>
              <button
                onClick={() => setFilterType('comment')}
                className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors flex items-center gap-1 ${
                  filterType === 'comment'
                    ? 'bg-violet-600 text-white shadow-2xs'
                    : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-400 hover:bg-stone-200 dark:hover:bg-stone-700'
                }`}
              >
                <MessageSquare className="w-3 h-3" />
                Comments
              </button>
              <button
                onClick={() => setFilterType('link_attachment')}
                className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors flex items-center gap-1 ${
                  filterType === 'link_attachment'
                    ? 'bg-cyan-600 text-white shadow-2xs'
                    : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-400 hover:bg-stone-200 dark:hover:bg-stone-700'
                }`}
              >
                <LinkIcon className="w-3 h-3" />
                Links & Media
              </button>
              <button
                onClick={() => setFilterType('move')}
                className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors flex items-center gap-1 ${
                  filterType === 'move'
                    ? 'bg-blue-600 text-white shadow-2xs'
                    : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-400 hover:bg-stone-200 dark:hover:bg-stone-700'
                }`}
              >
                <ArrowRight className="w-3 h-3" />
                Moves
              </button>
              <button
                onClick={() => setFilterType('archive')}
                className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors flex items-center gap-1 ${
                  filterType === 'archive'
                    ? 'bg-stone-700 text-white dark:bg-stone-300 dark:text-stone-900 shadow-2xs'
                    : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-400 hover:bg-stone-200 dark:hover:bg-stone-700'
                }`}
              >
                <Archive className="w-3 h-3" />
                Archive/Bin
              </button>
            </div>
          </div>

          {/* Active Filter reset banner if filtered */}
          {isFilterActive && (
            <div className="flex items-center justify-between text-[11px] px-2 py-1 bg-stone-100/90 dark:bg-stone-800/60 rounded border border-stone-200/60 dark:border-stone-700/60 text-stone-600 dark:text-stone-400">
              <span>
                Filtered: <strong className="text-stone-800 dark:text-stone-200">{filteredActivities.length}</strong> of {uniqueActivities.length} activities
              </span>
              <button
                onClick={resetAllFilters}
                className="text-stone-800 dark:text-stone-200 hover:underline font-semibold flex items-center gap-1"
              >
                <RotateCw className="w-2.5 h-2.5" />
                Reset all filters
              </button>
            </div>
          )}
        </div>

        {/* Activity Feed */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 column-scrollbar">
          {filteredActivities.length === 0 ? (
            <div className="text-center py-16 text-stone-400 dark:text-stone-500">
              <History className="w-9 h-9 mx-auto mb-2 opacity-30" />
              <p className="text-xs font-medium">
                No matching activities found for this time range.
              </p>
              {isFilterActive ? (
                <button
                  onClick={resetAllFilters}
                  className="mt-2 text-[11px] text-stone-600 dark:text-stone-400 underline hover:text-stone-900 dark:hover:text-stone-200"
                >
                  Clear all time and category filters
                </button>
              ) : null}
            </div>
          ) : (
            filteredActivities.map((act) => {
              const partner = partners.find((p) => p.id === act.partnerId);
              const badge = getActivityBadge(act);
              const isAssigneeAct = act.action === 'assignee';
              const actDetailsLower = (act.details || '').toLowerCase();
              const namedPartners = partners.filter((p) => actDetailsLower.includes(p.name.toLowerCase()));
              const isUnassigned = actDetailsLower.includes('unassigned');
              const dotColor: Record<string, string> = {
                indigo: 'bg-indigo-600',
                emerald: 'bg-emerald-600',
                amber: 'bg-amber-600',
                rose: 'bg-rose-600',
                cyan: 'bg-cyan-600',
                violet: 'bg-violet-600',
                teal: 'bg-teal-600',
              };

              return (
                <div
                  key={act.id}
                  className={`flex items-start gap-3 p-3.5 rounded-xl border transition-colors text-xs shadow-2xs group ${
                    isAssigneeAct
                      ? 'border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/20 dark:bg-indigo-950/20 hover:border-indigo-300 dark:hover:border-indigo-800'
                      : 'border-stone-200/80 dark:border-stone-800 bg-white dark:bg-stone-900/70 hover:border-stone-300 dark:hover:border-stone-700'
                  }`}
                >
                  {/* Collaborator Avatar */}
                  <div className="w-7 h-7 rounded-full bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-950 font-bold text-[11px] flex items-center justify-center shrink-0 shadow-2xs">
                    {partner?.avatar || act.partnerName.slice(0, 2).toUpperCase() || 'CF'}
                  </div>

                  {/* Activity Details */}
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex items-center justify-between gap-1">
                      <div className="flex items-center gap-1.5 truncate">
                        <span className="font-bold text-stone-900 dark:text-stone-100 truncate">
                          {act.partnerName}
                        </span>
                        {/* Action badge */}
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold border ${badge.bg}`}
                        >
                          {badge.icon}
                          {badge.label}
                        </span>
                      </div>
                      <span
                        className="text-[10px] text-stone-400 dark:text-stone-500 shrink-0 font-mono"
                        title={new Date(act.timestamp).toLocaleString()}
                      >
                        {formatRelativeTime(act.timestamp)}
                      </span>
                    </div>

                    {/* Card Title */}
                    <div className="text-stone-900 dark:text-stone-100 font-semibold text-[13px] leading-snug break-words">
                      {act.cardTitle}
                    </div>

                    {/* Column transition if applicable */}
                    {act.fromColumn && act.toColumn && (
                      <div className="text-[11px] text-stone-500 dark:text-stone-400 flex items-center gap-1.5 pt-0.5">
                        <span className="px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 font-medium">
                          {getColumnName(act.fromColumn)}
                        </span>
                        <ArrowRight className="w-3 h-3 text-stone-400 shrink-0" />
                        <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 font-bold border border-amber-200 dark:border-amber-900/60">
                          {getColumnName(act.toColumn)}
                        </span>
                      </div>
                    )}

                    {/* Specialized Assignee Box or General Detailed Change Notes */}
                    {isAssigneeAct ? (
                      <div className="flex items-center gap-2.5 p-2 rounded-lg bg-white dark:bg-stone-800/80 border border-indigo-100 dark:border-indigo-900/60 mt-1 shadow-2xs">
                        <div className="flex items-center -space-x-1 shrink-0">
                          {namedPartners.length > 0 ? (
                            namedPartners.map((p) => (
                              <div
                                key={p.id}
                                className={`w-5 h-5 rounded-full ${dotColor[p.color] || 'bg-indigo-600'} text-white flex items-center justify-center text-[10px] font-bold ring-1.5 ring-white dark:ring-stone-800 shadow-2xs`}
                                title={`${p.name} (${p.role === 'admin' ? 'Admin' : 'Editor'})`}
                              >
                                {p.avatar && p.avatar.length <= 3 ? p.avatar : p.name.charAt(0)}
                              </div>
                            ))
                          ) : isUnassigned ? (
                            <div className="w-5 h-5 rounded-full bg-stone-300 dark:bg-stone-700 text-stone-600 dark:text-stone-300 flex items-center justify-center text-[10px] font-bold">
                              —
                            </div>
                          ) : (
                            <div className="w-5 h-5 rounded-full bg-indigo-600 text-white flex items-center justify-center text-[10px] font-bold">
                              <UserCheck className="w-3 h-3" />
                            </div>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <span className="text-[11px] font-semibold text-stone-800 dark:text-stone-200 block">
                            {act.details}
                          </span>
                        </div>
                      </div>
                    ) : (
                      act.details && (
                        <div className="text-[11px] text-stone-600 dark:text-stone-300 bg-stone-50 dark:bg-stone-800/50 p-2 rounded-lg border border-stone-100 dark:border-stone-800/80 break-words mt-1">
                          {act.details}
                        </div>
                      )
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Stream Status Footer */}
        <div className="p-3 border-t border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-900 flex items-center justify-between text-xs text-stone-500 dark:text-stone-400">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span>Real-time handover stream active</span>
          </div>
          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-stone-800 font-medium transition-colors"
          >
            Close Stream
          </button>
        </div>
      </div>
    </div>
  );
};

