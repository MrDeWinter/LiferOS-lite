// From the original Intuitive Kanban by Bonsu-tech (github.com/Bonsu-tech/Intuitive-Kanban),
// adapted for LiferOS.
import React, { useState, useMemo } from 'react';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  Plus,
  Search,
  Filter,
  Layers,
  Sparkles,
  ChevronDown,
  CheckCircle2,
  AlertCircle,
  CalendarDays,
  User,
  Zap,
  ArrowRight,
  ExternalLink,
  MoreHorizontal,
  CalendarCheck,
} from 'lucide-react';
import {
  KanbanCard,
  ColumnConfig,
  Partner,
  ColumnId,
  PlannerViewRange,
  CustomPlannerDays,
} from '../../types/kanban';
import {
  BOARD_COLUMNS,
  ENERGY_CONFIG,
  formatDeadlineStatus,
  getTagColor,
} from '../../data/kanbanConstants';
import { dateLocale, daysIntoWeek, weekdayNames } from '../../lib/region';
import { clickOnEnter } from '../../lib/press';

interface PlannerViewProps {
  cards: KanbanCard[];
  columns?: ColumnConfig[];
  partners: Partner[];
  tagStyles?: Record<string, { emoji?: string; colorKey?: string }>;
  onOpenCard: (card: KanbanCard) => void;
  onOpenNewCardModal?: (initialColumnId?: ColumnId, initialDueDate?: string, initialDueTime?: string) => void;
  onUpdateCard?: (cardId: string, updates: Partial<KanbanCard>) => void;
}

export const PlannerView: React.FC<PlannerViewProps> = ({
  cards,
  columns = BOARD_COLUMNS,
  partners,
  tagStyles,
  onOpenCard,
  onOpenNewCardModal,
  onUpdateCard,
}) => {
  // Navigation State
  const [currentDate, setCurrentDate] = useState<Date>(() => new Date());
  const [viewRange, setViewRange] = useState<PlannerViewRange>('week');
  const [customDays, setCustomDays] = useState<CustomPlannerDays>(3);
  const [isCustomDropdownOpen, setIsCustomDropdownOpen] = useState(false);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedColumnFilter, setSelectedColumnFilter] = useState<string>('all');
  const [selectedAssigneeFilter, setSelectedAssigneeFilter] = useState<string>('all');
  const [showUnscheduledDrawer, setShowUnscheduledDrawer] = useState(false);

  // Helper date formatters
  const formatDateKey = (d: Date) => {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const todayKey = formatDateKey(new Date());

  // Cards with deadlines
  const cardsWithDeadlines = useMemo(() => {
    return cards.filter((c) => c.dueDate && c.dueDate.trim() && c.dueDate !== 'null' && c.dueDate !== 'none');
  }, [cards]);

  const cardsWithoutDeadlines = useMemo(() => {
    return cards.filter((c) => !c.dueDate || !c.dueDate.trim() || c.dueDate === 'null' || c.dueDate === 'none');
  }, [cards]);

  // Filtered Cards
  const filteredDeadlineCards = useMemo(() => {
    return cardsWithDeadlines.filter((card) => {
      if (selectedColumnFilter !== 'all' && card.columnId !== selectedColumnFilter) {
        return false;
      }
      if (selectedAssigneeFilter === 'unassigned') {
        const ids = Array.isArray(card.assigneeIds)
          ? card.assigneeIds
          : card.assigneeId
          ? [card.assigneeId]
          : [];
        if (ids.length > 0) {
          return false;
        }
      } else if (selectedAssigneeFilter !== 'all') {
        const ids = Array.isArray(card.assigneeIds)
          ? card.assigneeIds
          : card.assigneeId
          ? [card.assigneeId]
          : [];
        if (!ids.includes(selectedAssigneeFilter)) {
          return false;
        }
      }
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
  }, [cardsWithDeadlines, selectedColumnFilter, selectedAssigneeFilter, searchQuery]);

  // Group filtered cards by date
  const cardsByDate = useMemo(() => {
    const map: Record<string, KanbanCard[]> = {};
    for (const card of filteredDeadlineCards) {
      if (!card.dueDate) continue;
      if (!map[card.dueDate]) {
        map[card.dueDate] = [];
      }
      map[card.dueDate].push(card);
    }

    // Sort cards on each date chronologically by dueTime
    for (const dateKey in map) {
      map[dateKey].sort((a, b) => {
        const timeA = a.dueTime || '23:59';
        const timeB = b.dueTime || '23:59';
        return timeA.localeCompare(timeB);
      });
    }

    return map;
  }, [filteredDeadlineCards]);

  // Navigation Handlers
  const handlePrev = () => {
    const next = new Date(currentDate);
    if (viewRange === 'day') {
      next.setDate(next.getDate() - 1);
    } else if (viewRange === 'week') {
      next.setDate(next.getDate() - 7);
    } else if (viewRange === 'month') {
      next.setMonth(next.getMonth() - 1);
    } else if (viewRange === 'custom') {
      next.setDate(next.getDate() - customDays);
    }
    setCurrentDate(next);
  };

  const handleNext = () => {
    const next = new Date(currentDate);
    if (viewRange === 'day') {
      next.setDate(next.getDate() + 1);
    } else if (viewRange === 'week') {
      next.setDate(next.getDate() + 7);
    } else if (viewRange === 'month') {
      next.setMonth(next.getMonth() + 1);
    } else if (viewRange === 'custom') {
      next.setDate(next.getDate() + customDays);
    }
    setCurrentDate(next);
  };

  const handleToday = () => {
    setCurrentDate(new Date());
  };

  // Compute Active Days for Day, Week, and Custom views
  const activeDaysList = useMemo(() => {
    const days: Date[] = [];
    if (viewRange === 'day') {
      days.push(new Date(currentDate));
    } else if (viewRange === 'week') {
      // The week starts on the person's first day (Settings → Language & region).
      const first = new Date(currentDate);
      first.setDate(currentDate.getDate() - daysIntoWeek(currentDate));

      for (let i = 0; i < 7; i++) {
        const day = new Date(first);
        day.setDate(first.getDate() + i);
        days.push(day);
      }
    } else if (viewRange === 'custom') {
      for (let i = 0; i < customDays; i++) {
        const day = new Date(currentDate);
        day.setDate(currentDate.getDate() + i);
        days.push(day);
      }
    }
    return days;
  }, [currentDate, viewRange, customDays]);

  // Month Calendar Matrix Computation
  const monthMatrix = useMemo(() => {
    if (viewRange !== 'month') return [];

    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();

    const firstDayOfMonth = new Date(year, month, 1);
    const lastDayOfMonth = new Date(year, month + 1, 0);

    // Columns start on the person's first day of the week.
    const startDayOfWeek = daysIntoWeek(firstDayOfMonth);
    const totalDays = lastDayOfMonth.getDate();

    const matrix: { date: Date; isCurrentMonth: boolean; dateKey: string }[][] = [];
    let currentWeek: { date: Date; isCurrentMonth: boolean; dateKey: string }[] = [];

    // Previous month padding
    const prevMonthLastDay = new Date(year, month, 0).getDate();
    for (let i = startDayOfWeek - 1; i >= 0; i--) {
      const d = new Date(year, month - 1, prevMonthLastDay - i);
      currentWeek.push({
        date: d,
        isCurrentMonth: false,
        dateKey: formatDateKey(d),
      });
    }

    // Current month days
    for (let day = 1; day <= totalDays; day++) {
      const d = new Date(year, month, day);
      currentWeek.push({
        date: d,
        isCurrentMonth: true,
        dateKey: formatDateKey(d),
      });

      if (currentWeek.length === 7) {
        matrix.push(currentWeek);
        currentWeek = [];
      }
    }

    // Next month padding
    let nextMonthDay = 1;
    while (currentWeek.length > 0 && currentWeek.length < 7) {
      const d = new Date(year, month + 1, nextMonthDay++);
      currentWeek.push({
        date: d,
        isCurrentMonth: false,
        dateKey: formatDateKey(d),
      });
    }
    if (currentWeek.length > 0) {
      matrix.push(currentWeek);
    }

    return matrix;
  }, [currentDate, viewRange]);

  // Date Range Header Title
  const rangeHeaderTitle = useMemo(() => {
    const monthNames = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December'
    ];
    const shortMonthNames = [
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
    ];

    if (viewRange === 'day') {
      const d = activeDaysList[0] || currentDate;
      const dayName = d.toLocaleDateString(dateLocale(), { weekday: 'long' });
      return `${dayName}, ${monthNames[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
    }

    if (viewRange === 'month') {
      return `${monthNames[currentDate.getMonth()]} ${currentDate.getFullYear()}`;
    }

    if (viewRange === 'week' && activeDaysList.length === 7) {
      const first = activeDaysList[0];
      const last = activeDaysList[6];
      if (first.getMonth() === last.getMonth()) {
        return `${shortMonthNames[first.getMonth()]} ${first.getDate()} – ${last.getDate()}, ${first.getFullYear()}`;
      } else {
        return `${shortMonthNames[first.getMonth()]} ${first.getDate()} – ${shortMonthNames[last.getMonth()]} ${last.getDate()}, ${last.getFullYear()}`;
      }
    }

    if (viewRange === 'custom' && activeDaysList.length > 0) {
      const first = activeDaysList[0];
      const last = activeDaysList[activeDaysList.length - 1];
      if (first.getMonth() === last.getMonth()) {
        return `${shortMonthNames[first.getMonth()]} ${first.getDate()} – ${last.getDate()}, ${first.getFullYear()} (${customDays} Days)`;
      } else {
        return `${shortMonthNames[first.getMonth()]} ${first.getDate()} – ${shortMonthNames[last.getMonth()]} ${last.getDate()}, ${last.getFullYear()} (${customDays} Days)`;
      }
    }

    return `${monthNames[currentDate.getMonth()]} ${currentDate.getFullYear()}`;
  }, [currentDate, viewRange, customDays, activeDaysList]);

  // Quick schedule helper
  const handleQuickScheduleUnscheduledCard = (card: KanbanCard, targetDateKey: string) => {
    if (!onUpdateCard) return;
    onUpdateCard(card.id, {
      dueDate: targetDateKey,
      dueTime: card.dueTime || '12:00',
    });
  };

  // Hourly slots for Daily View (08:00 to 20:00)
  const hourlySlots = useMemo(() => {
    const slots: { hour: number; label: string; timePrefix: string }[] = [];
    for (let h = 8; h <= 20; h++) {
      const hourStr = String(h).padStart(2, '0');
      const displayTime =
        h === 0
          ? '12:00 AM'
          : h < 12
          ? `${h}:00 AM`
          : h === 12
          ? '12:00 PM'
          : `${h - 12}:00 PM`;
      slots.push({
        hour: h,
        label: displayTime,
        timePrefix: `${hourStr}:`,
      });
    }
    return slots;
  }, []);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 space-y-5">
      {/* Top Banner / Toolbar */}
      <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 p-4 sm:p-5 shadow-xs space-y-4 transition-colors">
        {/* Row 1: Header info, Mode Tabs, and Range Navigation */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Title & Count Badge */}
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-stone-100 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-stone-800 dark:text-stone-200 flex items-center justify-center shrink-0 shadow-2xs">
              <CalendarDays className="w-5 h-5 text-amber-600 dark:text-amber-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100 tracking-tight">
                  Studio Schedule & Planner
                </h2>
                <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                  {cardsWithDeadlines.length} scheduled {cardsWithDeadlines.length === 1 ? 'task' : 'tasks'}
                </span>
              </div>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                Timeline visualization for all project milestones and precise deadline hours.
              </p>
            </div>
          </div>

          {/* View Mode Selector Tabs: Daily, Weekly, Monthly, Custom */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center bg-stone-100 dark:bg-stone-800/90 p-0.5 rounded-xl border border-stone-200 dark:border-stone-700">
              {/* Daily */}
              <button
                type="button"
                id="planner-view-day"
                onClick={() => setViewRange('day')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  viewRange === 'day'
                    ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs font-semibold'
                    : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
                }`}
              >
                Daily
              </button>

              {/* Weekly */}
              <button
                type="button"
                id="planner-view-week"
                onClick={() => setViewRange('week')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  viewRange === 'week'
                    ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs font-semibold'
                    : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
                }`}
              >
                Weekly
              </button>

              {/* Monthly */}
              <button
                type="button"
                id="planner-view-month"
                onClick={() => setViewRange('month')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  viewRange === 'month'
                    ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs font-semibold'
                    : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
                }`}
              >
                Monthly
              </button>

              {/* Custom (2-6 Days Dropdown) */}
              <div className="relative">
                <button
                  type="button"
                  id="planner-view-custom-dropdown-btn"
                  onClick={() => setIsCustomDropdownOpen((prev) => !prev)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition flex items-center gap-1.5 ${
                    viewRange === 'custom'
                      ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs font-semibold'
                      : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
                  }`}
                >
                  <span>{viewRange === 'custom' ? `Custom (${customDays}d)` : 'Custom'}</span>
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isCustomDropdownOpen ? 'rotate-180' : ''}`} />
                </button>

                {isCustomDropdownOpen && (
                  <div
                    id="planner-custom-days-menu"
                    className="absolute right-0 mt-1.5 w-40 bg-white dark:bg-stone-900 rounded-xl border border-stone-200 dark:border-stone-700 shadow-lg py-1.5 z-30 animate-in fade-in zoom-in-95 duration-150"
                  >
                    <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-stone-400 dark:text-stone-500">
                      Select Duration
                    </div>
                    {([2, 3, 4, 5, 6] as CustomPlannerDays[]).map((daysCount) => (
                      <button
                        key={daysCount}
                        type="button"
                        onClick={() => {
                          setCustomDays(daysCount);
                          setViewRange('custom');
                          setIsCustomDropdownOpen(false);
                        }}
                        className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between transition-colors ${
                          viewRange === 'custom' && customDays === daysCount
                            ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300 font-semibold'
                            : 'text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800'
                        }`}
                      >
                        <span>{daysCount} Days</span>
                        {viewRange === 'custom' && customDays === daysCount && (
                          <CheckCircle2 className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Unscheduled Tasks Drawer Toggle */}
            <button
              type="button"
              id="planner-unscheduled-drawer-toggle"
              onClick={() => setShowUnscheduledDrawer((prev) => !prev)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium border flex items-center gap-1.5 transition-colors ${
                showUnscheduledDrawer
                  ? 'bg-amber-100 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200'
                  : 'bg-stone-50 dark:bg-stone-800 border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-700/70'
              }`}
              title="View unscheduled cards without deadlines"
            >
              <Clock className="w-3.5 h-3.5 text-stone-500 dark:text-stone-400" />
              <span>Unscheduled</span>
              {cardsWithoutDeadlines.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-stone-200 dark:bg-stone-700 text-stone-700 dark:text-stone-300">
                  {cardsWithoutDeadlines.length}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Row 2: Date Navigation + Filters */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-stone-100 dark:border-stone-800">
          {/* Navigation buttons: Prev, Next, Today, and Title */}
          <div className="flex items-center gap-2">
            <div className="flex items-center bg-stone-100 dark:bg-stone-800 p-0.5 rounded-lg border border-stone-200 dark:border-stone-700">
              <button
                type="button"
                id="planner-nav-prev"
                onClick={handlePrev}
                className="p-1.5 text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-200 dark:hover:bg-stone-700 rounded transition-colors"
                title="Previous range"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                id="planner-nav-today"
                onClick={handleToday}
                className="px-2.5 py-1 text-xs font-semibold text-stone-700 dark:text-stone-300 hover:text-stone-950 dark:hover:text-stone-100 hover:bg-stone-200 dark:hover:bg-stone-700 rounded transition-colors"
                title="Jump to Today"
              >
                Today
              </button>
              <button
                type="button"
                id="planner-nav-next"
                onClick={handleNext}
                className="p-1.5 text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-200 dark:hover:bg-stone-700 rounded transition-colors"
                title="Next range"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="text-sm font-bold text-stone-900 dark:text-stone-100 pl-2">
              {rangeHeaderTitle}
            </div>
          </div>

          {/* Filters & Quick Add */}
          <div className="flex items-center flex-wrap gap-2">
            {/* Search */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500" />
              <input
                aria-label="Search schedule"
                type="text"
                placeholder="Search schedule..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-8 pr-3 py-1.5 text-xs bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg w-36 sm:w-44 focus:outline-hidden focus:ring-1 focus:ring-stone-400 dark:focus:ring-stone-500 focus:bg-white dark:focus:bg-stone-900 text-stone-800 dark:text-stone-100"
              />
            </div>

            {/* Stage filter */}
            <select
              aria-label="Filter by column"
              value={selectedColumnFilter}
              onChange={(e) => setSelectedColumnFilter(e.target.value)}
              className="text-xs px-2.5 py-1.5 bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg text-stone-700 dark:text-stone-200 focus:outline-hidden focus:ring-1 focus:ring-stone-400"
            >
              <option value="all">All Stages</option>
              {columns.map((col) => (
                <option key={col.id} value={col.id}>
                  {col.emoji} {col.title}
                </option>
              ))}
            </select>

            {/* Assignee filter */}
            <select
              aria-label="Filter by person"
              value={selectedAssigneeFilter}
              onChange={(e) => setSelectedAssigneeFilter(e.target.value)}
              className="text-xs px-2.5 py-1.5 bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg text-stone-700 dark:text-stone-200 focus:outline-hidden focus:ring-1 focus:ring-stone-400"
            >
              <option value="all">All Partners</option>
              {partners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
              <option value="unassigned">Unassigned</option>
            </select>

            {/* New Scheduled Card CTA */}
            {onOpenNewCardModal && (
              <button
                type="button"
                id="planner-quick-add-task-btn"
                onClick={() => onOpenNewCardModal('planning', formatDateKey(currentDate), '10:00')}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 hover:bg-stone-800 dark:hover:bg-stone-200 transition-colors shadow-2xs"
                title="Create task with date pre-set"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Add Task</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Planner Canvas & Views */}
      <div className="grid grid-cols-1 gap-6">
        {/* Unscheduled Tasks Drawer Banner */}
        {showUnscheduledDrawer && (
          <div className="bg-amber-50/60 dark:bg-amber-950/30 rounded-2xl border border-amber-200 dark:border-amber-800/80 p-4 shadow-xs animate-in fade-in slide-in-from-top-2 duration-200">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <h3 className="text-xs font-bold text-amber-950 dark:text-amber-200 uppercase tracking-wider">
                  Unscheduled Tasks ({cardsWithoutDeadlines.length})
                </h3>
              </div>
              <span className="text-[11px] text-amber-800 dark:text-amber-400">
                Click any task to open or schedule a deadline
              </span>
            </div>

            {cardsWithoutDeadlines.length === 0 ? (
              <p className="text-xs text-stone-500 dark:text-stone-400 py-2">
                All studio cards currently have scheduled deadlines!
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5 max-h-48 overflow-y-auto pr-1">
                {cardsWithoutDeadlines.map((card) => {
                  const col = columns.find((c) => c.id === card.columnId) || columns[0];
                  const energy = ENERGY_CONFIG[card.energy] || ENERGY_CONFIG['coffee'];
                  return (
                    <div
                      key={card.id}
                      tabIndex={0}
                      onKeyDown={clickOnEnter}
                      onClick={() => onOpenCard(card)}
                      className="bg-white dark:bg-stone-900 rounded-xl border border-stone-200 dark:border-stone-800 p-2.5 shadow-2xs hover:shadow-xs hover:border-amber-400 dark:hover:border-amber-600 transition cursor-pointer group flex flex-col justify-between"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[10px]">
                          <span className="font-semibold text-stone-600 dark:text-stone-400">
                            {col.emoji} {col.title}
                          </span>
                          <energy.icon role="img" aria-label={energy.label} className={`w-3 h-3 shrink-0 ${energy.badgeText}`} />
                        </div>
                        <h4 className="text-xs font-bold text-stone-900 dark:text-stone-100 line-clamp-1 group-hover:text-amber-600 dark:group-hover:text-amber-400">
                          {card.title}
                        </h4>
                      </div>
                      <div className="mt-2 pt-1.5 border-t border-stone-100 dark:border-stone-800 flex items-center justify-between text-[10px] text-stone-500 dark:text-stone-400">
                        <span>No deadline</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleQuickScheduleUnscheduledCard(card, formatDateKey(currentDate));
                          }}
                          className="text-amber-700 dark:text-amber-300 font-semibold hover:underline flex items-center gap-0.5"
                        >
                          + Set to {formatDateKey(currentDate) === todayKey ? 'Today' : 'Active Date'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 1. DAILY VIEW */}
        {viewRange === 'day' && (
          <DailyPlannerView
            currentDate={activeDaysList[0] || currentDate}
            cards={cardsByDate[formatDateKey(activeDaysList[0] || currentDate)] || []}
            hourlySlots={hourlySlots}
            columns={columns}
            partners={partners}
            onOpenCard={onOpenCard}
            onOpenNewCardModal={onOpenNewCardModal}
          />
        )}

        {/* 2. WEEKLY VIEW & CUSTOM MULTI-DAY VIEW (2 to 6 days) */}
        {(viewRange === 'week' || viewRange === 'custom') && (
          <MultiDayPlannerView
            daysList={activeDaysList}
            cardsByDate={cardsByDate}
            columns={columns}
            partners={partners}
            onOpenCard={onOpenCard}
            onOpenNewCardModal={onOpenNewCardModal}
            isCustom={viewRange === 'custom'}
          />
        )}

        {/* 3. MONTHLY VIEW */}
        {viewRange === 'month' && (
          <MonthlyPlannerView
            monthMatrix={monthMatrix}
            cardsByDate={cardsByDate}
            columns={columns}
            onOpenCard={onOpenCard}
            onOpenNewCardModal={onOpenNewCardModal}
          />
        )}
      </div>
    </div>
  );
};

// ==========================================
// Sub-Component: Daily Planner View
// ==========================================
interface DailyPlannerViewProps {
  currentDate: Date;
  cards: KanbanCard[];
  hourlySlots: { hour: number; label: string; timePrefix: string }[];
  columns: ColumnConfig[];
  partners: Partner[];
  onOpenCard: (card: KanbanCard) => void;
  onOpenNewCardModal?: (initialColumnId?: ColumnId, initialDueDate?: string, initialDueTime?: string) => void;
}

const DailyPlannerView: React.FC<DailyPlannerViewProps> = ({
  currentDate,
  cards,
  hourlySlots,
  columns,
  partners,
  onOpenCard,
  onOpenNewCardModal,
}) => {
  const dateKey = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}-${String(
    currentDate.getDate()
  ).padStart(2, '0')}`;

  const isToday =
    new Date().toDateString() === currentDate.toDateString();

  // Cards with specific time vs all-day/unspecified time
  const timedCards = cards.filter((c) => c.dueTime && c.dueTime.trim());
  const allDayCards = cards.filter((c) => !c.dueTime || !c.dueTime.trim());

  return (
    <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 p-5 shadow-xs space-y-6">
      {/* Daily Header Summary */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-stone-100 dark:border-stone-800">
        <div className="flex items-center gap-3">
          <div
            className={`w-12 h-12 rounded-2xl flex flex-col items-center justify-center font-bold border ${
              isToday
                ? 'bg-amber-500 text-white border-amber-600 shadow-sm'
                : 'bg-stone-100 dark:bg-stone-800 text-stone-800 dark:text-stone-200 border-stone-200 dark:border-stone-700'
            }`}
          >
            <span className="text-[10px] uppercase tracking-wider leading-none">
              {currentDate.toLocaleDateString(dateLocale(), { weekday: 'short' })}
            </span>
            <span className="text-lg leading-tight">{currentDate.getDate()}</span>
          </div>
          <div>
            <h3 className="text-base font-bold text-stone-900 dark:text-stone-100">
              {currentDate.toLocaleDateString(dateLocale(), { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
            </h3>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              {cards.length === 0
                ? 'No deadlines scheduled for this day'
                : `${cards.length} scheduled ${cards.length === 1 ? 'task' : 'tasks'} (${timedCards.length} timed, ${allDayCards.length} all-day)`}
            </p>
          </div>
        </div>

        {onOpenNewCardModal && (
          <button
            type="button"
            onClick={() => onOpenNewCardModal('planning', dateKey, '09:00')}
            className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-800 dark:text-stone-200 border border-stone-200 dark:border-stone-700 flex items-center gap-1.5 transition-colors self-start sm:self-auto"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Schedule for this Day</span>
          </button>
        )}
      </div>

      {/* All-Day / Unspecified Time Tasks */}
      {allDayCards.length > 0 && (
        <div className="space-y-2 bg-stone-50/80 dark:bg-stone-800/50/80 rounded-xl p-3 border border-stone-200 dark:border-stone-800">
          <div className="flex items-center gap-1.5 text-xs font-bold text-stone-700 dark:text-stone-300">
            <CalendarIcon className="w-3.5 h-3.5 text-stone-500" />
            <span>All-Day Deadlines ({allDayCards.length})</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
            {allDayCards.map((card) => (
              <PlannerCardItem key={card.id} card={card} columns={columns} partners={partners} onOpenCard={onOpenCard} />
            ))}
          </div>
        </div>
      )}

      {/* Hourly Schedule Timeline */}
      <div className="space-y-3">
        <h4 className="text-xs font-bold uppercase tracking-wider text-stone-400 dark:text-stone-500 flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5" />
          <span>Hourly Time Schedule</span>
        </h4>

        <div className="space-y-2 border-t border-stone-100 dark:border-stone-800 pt-2">
          {hourlySlots.map((slot) => {
            // Find cards whose dueTime starts with this hour
            const slotCards = timedCards.filter((c) => {
              if (!c.dueTime) return false;
              const [hourStr] = c.dueTime.split(':');
              return parseInt(hourStr, 10) === slot.hour;
            });

            return (
              <div
                key={slot.hour}
                className="flex items-start gap-4 p-2 rounded-xl hover:bg-stone-50/70 dark:hover:bg-stone-800/40 transition-colors group"
              >
                {/* Time Indicator */}
                <div className="w-20 shrink-0 text-right pt-1">
                  <span className="text-xs font-bold text-stone-700 dark:text-stone-300 block">
                    {slot.label}
                  </span>
                </div>

                {/* Timeline Content */}
                <div className="flex-1 border-l-2 border-stone-200 dark:border-stone-700 pl-4 py-0.5 space-y-2">
                  {slotCards.length === 0 ? (
                    <div className="flex items-center justify-between text-[11px] text-stone-400 dark:text-stone-600 py-1">
                      <span>No milestones at {slot.label}</span>
                      {onOpenNewCardModal && (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenNewCardModal(
                              'planning',
                              dateKey,
                              `${String(slot.hour).padStart(2, '0')}:00`
                            )
                          }
                          className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-stone-500 hover:text-amber-600 dark:hover:text-amber-400 transition-opacity flex items-center gap-1 text-[10px] font-semibold"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Add milestone</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {slotCards.map((card) => (
                        <PlannerCardItem
                          key={card.id}
                          card={card}
                          columns={columns}
                          partners={partners}
                          onOpenCard={onOpenCard}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

// ==========================================
// Sub-Component: Multi-Day & Weekly Planner View
// ==========================================
interface MultiDayPlannerViewProps {
  daysList: Date[];
  cardsByDate: Record<string, KanbanCard[]>;
  columns: ColumnConfig[];
  partners: Partner[];
  onOpenCard: (card: KanbanCard) => void;
  onOpenNewCardModal?: (initialColumnId?: ColumnId, initialDueDate?: string, initialDueTime?: string) => void;
  isCustom?: boolean;
}

const MultiDayPlannerView: React.FC<MultiDayPlannerViewProps> = ({
  daysList,
  cardsByDate,
  columns,
  partners,
  onOpenCard,
  onOpenNewCardModal,
  isCustom,
}) => {
  const formatDateKey = (d: Date) => {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const todayKey = formatDateKey(new Date());

  return (
    <div
      className={`grid gap-4 ${
        daysList.length <= 2
          ? 'grid-cols-1 md:grid-cols-2'
          : daysList.length === 3
          ? 'grid-cols-1 md:grid-cols-3'
          : daysList.length === 4
          ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
          : daysList.length === 5
          ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-5'
          : daysList.length === 6
          ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6'
          : 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-7'
      }`}
    >
      {daysList.map((day) => {
        const dateKey = formatDateKey(day);
        const dayCards = cardsByDate[dateKey] || [];
        const isToday = dateKey === todayKey;
        const dayName = day.toLocaleDateString(dateLocale(), { weekday: 'short' });
        const monthName = day.toLocaleDateString(dateLocale(), { month: 'short' });

        return (
          <div
            key={dateKey}
            className={`bg-white dark:bg-stone-900 rounded-2xl border ${
              isToday
                ? 'border-amber-400 dark:border-amber-500/80 shadow-md ring-1 ring-amber-400/20'
                : 'border-stone-200 dark:border-stone-800 shadow-xs'
            } flex flex-col min-h-[380px] transition`}
          >
            {/* Column Day Header */}
            <div
              className={`p-3.5 border-b ${
                isToday
                  ? 'bg-amber-50/70 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/80'
                  : 'bg-stone-50/60 dark:bg-stone-800/50 border-stone-100 dark:border-stone-800'
              } rounded-t-2xl flex items-center justify-between`}
            >
              <div className="flex items-center gap-2">
                <span
                  className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs ${
                    isToday
                      ? 'bg-amber-500 text-white shadow-2xs'
                      : 'bg-stone-200 dark:bg-stone-700 text-stone-800 dark:text-stone-200'
                  }`}
                >
                  {day.getDate()}
                </span>
                <div>
                  <span className="font-bold text-xs text-stone-900 dark:text-stone-100 block leading-tight">
                    {dayName}
                  </span>
                  <span className="text-[10px] text-stone-500 dark:text-stone-400 block leading-none">
                    {monthName} {day.getDate()}
                  </span>
                </div>
              </div>

              {/* Task Count Badge */}
              <div className="flex items-center gap-1.5">
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    dayCards.length > 0
                      ? isToday
                        ? 'bg-amber-200 dark:bg-amber-900 text-amber-900 dark:text-amber-200'
                        : 'bg-stone-200 dark:bg-stone-700 text-stone-700 dark:text-stone-300'
                      : 'bg-stone-100 dark:bg-stone-800 text-stone-400 dark:text-stone-500'
                  }`}
                >
                  {dayCards.length}
                </span>

                {onOpenNewCardModal && (
                  <button
                    type="button"
                    onClick={() => onOpenNewCardModal('planning', dateKey, '10:00')}
                    className="p-1 rounded text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-200 dark:hover:bg-stone-700 transition-colors"
                    title={`Add task for ${dayName}, ${monthName} ${day.getDate()}`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Cards List for this day */}
            <div className="p-3 flex-1 flex flex-col space-y-2.5 overflow-y-auto max-h-[500px]">
              {dayCards.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center p-4 border border-dashed border-stone-200 dark:border-stone-800 rounded-xl">
                  <span className="text-[11px] text-stone-400 dark:text-stone-500">
                    No deadlines
                  </span>
                  {onOpenNewCardModal && (
                    <button
                      type="button"
                      onClick={() => onOpenNewCardModal('planning', dateKey, '10:00')}
                      className="mt-2 text-[10px] font-semibold text-amber-600 dark:text-amber-400 hover:underline flex items-center gap-0.5"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add milestone</span>
                    </button>
                  )}
                </div>
              ) : (
                dayCards.map((card) => (
                  <PlannerCardItem
                    key={card.id}
                    card={card}
                    columns={columns}
                    partners={partners}
                    onOpenCard={onOpenCard}
                  />
                ))
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};

// ==========================================
// Sub-Component: Monthly Planner View
// ==========================================
interface MonthlyPlannerViewProps {
  monthMatrix: { date: Date; isCurrentMonth: boolean; dateKey: string }[][];
  cardsByDate: Record<string, KanbanCard[]>;
  columns: ColumnConfig[];
  onOpenCard: (card: KanbanCard) => void;
  onOpenNewCardModal?: (initialColumnId?: ColumnId, initialDueDate?: string, initialDueTime?: string) => void;
}

const MonthlyPlannerView: React.FC<MonthlyPlannerViewProps> = ({
  monthMatrix,
  cardsByDate,
  columns,
  onOpenCard,
  onOpenNewCardModal,
}) => {
  const weekDays = weekdayNames('short');
  const todayKey = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(
    new Date().getDate()
  ).padStart(2, '0')}`;

  return (
    <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 p-4 shadow-xs overflow-hidden">
      {/* Weekday headers */}
      <div className="grid grid-cols-7 gap-1 pb-2 border-b border-stone-100 dark:border-stone-800 text-center">
        {weekDays.map((day) => (
          <div key={day} className="text-xs font-bold text-stone-500 dark:text-stone-400 uppercase tracking-wider py-1">
            {day}
          </div>
        ))}
      </div>

      {/* Month Days Grid */}
      <div className="space-y-1 mt-1">
        {monthMatrix.map((week, wIdx) => (
          <div key={wIdx} className="grid grid-cols-7 gap-1.5">
            {week.map((cell) => {
              const dayCards = cardsByDate[cell.dateKey] || [];
              const isToday = cell.dateKey === todayKey;

              return (
                <div
                  key={cell.dateKey}
                  className={`min-h-[100px] sm:min-h-[120px] rounded-xl border p-1.5 flex flex-col justify-between transition-colors ${
                    isToday
                      ? 'border-amber-400 dark:border-amber-500/80 bg-amber-50/40 dark:bg-amber-950/20'
                      : cell.isCurrentMonth
                      ? 'border-stone-200 dark:border-stone-800 bg-stone-50/40 dark:bg-stone-800/50/40'
                      : 'border-stone-100 dark:border-stone-800/50 bg-stone-50/20 dark:bg-stone-900/40 opacity-40'
                  }`}
                >
                  {/* Cell Header: Date Number + Count */}
                  <div className="flex items-center justify-between mb-1">
                    <span
                      className={`w-5 h-5 rounded-md flex items-center justify-center text-[11px] font-bold ${
                        isToday
                          ? 'bg-amber-500 text-white'
                          : cell.isCurrentMonth
                          ? 'text-stone-800 dark:text-stone-200'
                          : 'text-stone-400 dark:text-stone-600'
                      }`}
                    >
                      {cell.date.getDate()}
                    </span>

                    {dayCards.length > 0 && (
                      <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300">
                        {dayCards.length}
                      </span>
                    )}
                  </div>

                  {/* Tasks in this day */}
                  <div className="space-y-1 overflow-y-auto max-h-20 pr-0.5">
                    {dayCards.slice(0, 3).map((card) => {
                      const col = columns.find((c) => c.id === card.columnId) || columns[0];
                      return (
                        <div
                          key={card.id}
                          tabIndex={0}
                          onKeyDown={clickOnEnter}
                          onClick={() => onOpenCard(card)}
                          className="bg-white dark:bg-stone-800 rounded-md border border-stone-200 dark:border-stone-700 p-1 text-[10px] hover:border-amber-400 cursor-pointer shadow-2xs group truncate flex items-center gap-1"
                          title={`${card.dueTime ? `[${card.dueTime}] ` : ''}${card.title}`}
                        >
                          <span className="font-mono font-bold text-amber-700 dark:text-amber-300 text-[10px] shrink-0">
                            {card.dueTime || 'All-day'}
                          </span>
                          <span className="truncate text-stone-800 dark:text-stone-200 group-hover:text-amber-600 dark:group-hover:text-amber-400">
                            {card.title}
                          </span>
                        </div>
                      );
                    })}
                    {dayCards.length > 3 && (
                      <div className="text-[10px] text-stone-500 dark:text-stone-400 font-semibold text-center">
                        +{dayCards.length - 3} more
                      </div>
                    )}
                  </div>

                  {/* Quick Add CTA */}
                  {onOpenNewCardModal && cell.isCurrentMonth && dayCards.length === 0 && (
                    <button
                      type="button"
                      onClick={() => onOpenNewCardModal('planning', cell.dateKey, '10:00')}
                      className="w-full text-center text-[10px] text-stone-400 hover:text-amber-600 dark:hover:text-amber-400 py-0.5 opacity-0 hover:opacity-100 transition-opacity"
                    >
                      + Add
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
};

// ==========================================
// Reusable Sub-Component: Planner Card Item
// ==========================================
interface PlannerCardItemProps {
  card: KanbanCard;
  columns: ColumnConfig[];
  partners: Partner[];
  onOpenCard: (card: KanbanCard) => void;
}

const PlannerCardItem: React.FC<PlannerCardItemProps> = ({
  card,
  columns,
  partners,
  onOpenCard,
}) => {
  const col = columns.find((c) => c.id === card.columnId) || columns[0];
  const energy = ENERGY_CONFIG[card.energy] || ENERGY_CONFIG['coffee'];
  const assignedPartners: Partner[] = useMemo(() => {
    const ids = Array.isArray(card.assigneeIds)
      ? card.assigneeIds
      : card.assigneeId
      ? [card.assigneeId]
      : [];
    return ids.map((id) => partners.find((p) => p.id === id)).filter(Boolean) as Partner[];
  }, [card.assigneeIds, card.assigneeId, partners]);
  const deadlineStatus = formatDeadlineStatus(card.dueDate, card.dueTime);

  return (
    <div
      tabIndex={0}
      onKeyDown={clickOnEnter}
      onClick={() => onOpenCard(card)}
      className="bg-white dark:bg-stone-900 rounded-xl border border-stone-200 dark:border-stone-800 p-3 shadow-2xs hover:shadow-md hover:border-amber-400 dark:hover:border-amber-500/80 transition cursor-pointer group flex flex-col justify-between space-y-2.5"
    >
      {/* Header: Stage + Time Badge */}
      <div className="flex items-center justify-between gap-1.5 flex-wrap">
        {/* Stage Pill */}
        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 border border-stone-200 dark:border-stone-700">
          {col.emoji} {col.title}
        </span>

        {/* Specific Time Badge */}
        {card.dueTime ? (
          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-800">
            <Clock className="w-3 h-3 text-amber-600 dark:text-amber-400" />
            <span>{card.dueTime}</span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-400 border border-stone-200 dark:border-stone-700">
            <CalendarIcon className="w-3 h-3 text-stone-400" />
            <span>All Day</span>
          </span>
        )}
      </div>

      {/* Title */}
      <div>
        <h4 className="text-xs font-bold text-stone-900 dark:text-stone-100 group-hover:text-amber-600 dark:group-hover:text-amber-400 line-clamp-2 leading-snug">
          {card.title}
        </h4>
        {card.notes && (
          <p className="text-[11px] text-stone-500 dark:text-stone-400 line-clamp-1 mt-0.5">
            {card.notes}
          </p>
        )}
      </div>

      {/* Tags */}
      {card.categoryTags && card.categoryTags.length > 0 && (
        <div className="flex items-center gap-1 flex-wrap">
          {card.categoryTags.slice(0, 2).map((tag) => (
            <span
              key={tag}
              className="text-[10px] font-medium px-1.5 py-0.2 rounded bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300"
            >
              #{tag}
            </span>
          ))}
          {card.categoryTags.length > 2 && (
            <span className="text-[10px] text-stone-400">+{card.categoryTags.length - 2}</span>
          )}
        </div>
      )}

      {/* Footer: Energy + Assignee + Status */}
      <div className="flex items-center justify-between pt-2 border-t border-stone-100 dark:border-stone-800 text-[10px]">
        {/* Energy badge */}
        <span
          className={`font-semibold px-1.5 py-0.2 rounded border ${energy.badgeBg} ${energy.badgeText} ${energy.borderColor}`}
          title={`${energy.label}: ${energy.sublabel}`}
        >
          <energy.icon aria-hidden="true" className="inline w-3 h-3 mr-1 align-[-2px]" />{energy.label}
        </span>

        {/* Assignee Avatar(s) or Indicator */}
        {assignedPartners.length > 0 ? (
          <div
            className="flex items-center gap-1"
            title={`Assigned to ${assignedPartners.map((p) => p.name).join(' & ')}`}
          >
            <div className="flex items-center -space-x-1">
              {assignedPartners.map((p) => (
                <div
                  key={p.id}
                  className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-bold ring-1 ring-white dark:ring-stone-900 ${
                    p.role === 'admin' ? 'bg-indigo-600 text-white' : 'bg-emerald-600 text-white'
                  }`}
                  title={p.name}
                >
                  {p.avatar}
                </div>
              ))}
            </div>
            <span className="font-medium text-stone-700 dark:text-stone-300 text-[10px] truncate max-w-[80px]">
              {assignedPartners.map((p) => p.name.split(' ')[0]).join(' & ')}
            </span>
          </div>
        ) : (
          <span className="text-stone-400 text-[10px]">Unassigned</span>
        )}
      </div>
    </div>
  );
};
