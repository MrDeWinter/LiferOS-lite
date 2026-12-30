// From the original Intuitive Kanban by Bonsu-tech (github.com/Bonsu-tech/Intuitive-Kanban),
// adapted for LiferOS.
import React, { useState } from 'react';
import {
  Zap,
  Coffee,
  Cookie,
  AlertTriangle,
  Radio,
  History,
  Plus,
  LayoutGrid,
  ListFilter,
  CheckCircle2,
  Users,
  Search,
  Sparkles,
  Layers,
  RotateCcw,
  LogOut,
  LogIn,
  KeyRound,
  Shield,
  Archive,
  CalendarDays,
  Sun,
  Moon,
  Edit3,
  Check,
  X,
} from 'lucide-react';
import { EnergyLevel, KanbanCard, Partner, ColumnId, BoardMeta, AppViewMode } from '../../types/kanban';
import { BOARD_COLUMNS } from '../../data/kanbanConstants';
import { clickOnEnter } from '../../lib/press';

interface HeaderBarProps {
  cards: KanbanCard[];
  partners: Partner[];
  currentPartner: Partner;
  onlinePartnerIds: string[];
  isConnected: boolean;
  isFirebaseConnected?: boolean;
  activeEnergyFilter: EnergyLevel | 'all';
  onSelectEnergyFilter: (energy: EnergyLevel | 'all') => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  viewMode: AppViewMode;
  onToggleViewMode: (mode: AppViewMode) => void;
  archivedCount?: number;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  onOpenNewCardModal: () => void;
  onToggleHandoverDrawer: () => void;
  onSwitchPartner: (partnerId: string) => void;
  highlightBottlenecks: boolean;
  onToggleHighlightBottlenecks: () => void;
  onResetDemo: () => void;
  onOpenLoginModal?: () => void;
  onLogout?: () => void;
  isAuthenticated?: boolean;
  boardMeta?: BoardMeta;
  onUpdateBoardMeta?: (updates: Partial<BoardMeta>) => void;
  // LiferOS: the board picker sits by the title, and board-level actions
  // (share, add column, …) sit with the other header buttons.
  boardSwitcher?: React.ReactNode;
  extraActions?: React.ReactNode;
  /** LiferOS: the people on the board (BoardPeople). */
  peopleSlot?: React.ReactNode;
}

export const HeaderBar: React.FC<HeaderBarProps> = ({
  cards,
  partners,
  currentPartner,
  onlinePartnerIds,
  isConnected,
  isFirebaseConnected = false,
  activeEnergyFilter,
  onSelectEnergyFilter,
  searchQuery,
  onSearchChange,
  viewMode,
  onToggleViewMode,
  archivedCount = 0,
  theme = 'light',
  onToggleTheme,
  onOpenNewCardModal,
  onToggleHandoverDrawer,
  onSwitchPartner,
  highlightBottlenecks,
  onToggleHighlightBottlenecks,
  onResetDemo,
  onOpenLoginModal,
  onLogout,
  isAuthenticated = true,
  boardMeta = {
    title: 'Creative Flow Kanban',
    subtitle: 'Energy-aware project vetting & real-time creative collaboration',
    badgeText: 'STUDIO EDITION',
  },
  onUpdateBoardMeta,
  boardSwitcher,
  extraActions,
  peopleSlot,
}) => {
  // Title & Subtitle editing state
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [tempTitle, setTempTitle] = useState(boardMeta.title);

  const [isEditingSubtitle, setIsEditingSubtitle] = useState(false);
  const [tempSubtitle, setTempSubtitle] = useState(boardMeta.subtitle);

  const [isEditingBadge, setIsEditingBadge] = useState(false);
  const [tempBadge, setTempBadge] = useState(boardMeta.badgeText || 'STUDIO EDITION');

  const handleSaveTitle = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = tempTitle.trim();
    if (trimmed && onUpdateBoardMeta) {
      onUpdateBoardMeta({ title: trimmed });
    }
    setIsEditingTitle(false);
  };

  const handleSaveSubtitle = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = tempSubtitle.trim();
    if (onUpdateBoardMeta) {
      onUpdateBoardMeta({ subtitle: trimmed });
    }
    setIsEditingSubtitle(false);
  };

  const handleSaveBadge = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = tempBadge.trim();
    if (onUpdateBoardMeta) {
      onUpdateBoardMeta({ badgeText: trimmed });
    }
    setIsEditingBadge(false);
  };
  // 1. Total Active Projects: everything past the idea stage and not yet done
  // (planning, ready, in progress, blocked, review — and any custom columns).
  const inactiveColumnIds: ColumnId[] = ['idea', 'done'];
  const activeProjectsCount = cards.filter((c) => !inactiveColumnIds.includes(c.columnId)).length;

  // 2. Completion Rate: % cards in "Done" vs total cards created this month
  const now = new Date();
  const currentMonth = now.getMonth();
  const currentYear = now.getFullYear();

  const thisMonthCards = cards.filter((c) => {
    const d = new Date(c.createdAt);
    return d.getMonth() === currentMonth && d.getFullYear() === currentYear;
  });

  const totalThisMonth = thisMonthCards.length > 0 ? thisMonthCards.length : cards.length;
  const doneThisMonth = (thisMonthCards.length > 0 ? thisMonthCards : cards).filter(
    (c) => c.columnId === 'done'
  ).length;
  const completionRate = totalThisMonth > 0 ? Math.round((doneThisMonth / totalThisMonth) * 100) : 0;

  // 3. Energy Balance: Dynamic breakdown across all 3 energy levels in In Progress
  const inProgressCards = cards.filter((c) => c.columnId === 'inprogress');
  const inProgressHighVoltage = inProgressCards.filter(
    (c) => (c.energy || 'coffee') === 'high-voltage'
  ).length;
  const inProgressCoffee = inProgressCards.filter(
    (c) => (c.energy || 'coffee') === 'coffee'
  ).length;
  const inProgressSnacks = inProgressCards.filter(
    (c) => (c.energy || 'coffee') === 'snack'
  ).length;

  // 4. Bottleneck Detector: Highlight columns that have had the same card for >5 days
  const fiveDaysInMs = 5 * 24 * 60 * 60 * 1000;
  const currentTimeMs = Date.now();

  const bottleneckCards = cards.filter((card) => {
    if (card.columnId === 'done') return false; // completed tasks are not bottlenecks
    const movedTime = new Date(card.movedToColumnAt).getTime();
    return currentTimeMs - movedTime > fiveDaysInMs;
  });

  const bottleneckCount = bottleneckCards.length;

  const scheduledTasksCount = cards.filter(
    (c) => c.dueDate && c.dueDate.trim() && c.dueDate !== 'null' && c.dueDate !== 'none'
  ).length;

  const assignedCardsCount = cards.filter((c) => {
    const ids = Array.isArray(c.assigneeIds)
      ? c.assigneeIds
      : c.assigneeId
      ? [c.assigneeId]
      : [];
    return ids.length > 0;
  }).length;

  return (
    <header className="relative z-20 bg-white/95 dark:bg-stone-900/95 backdrop-blur border border-stone-200 dark:border-stone-800 rounded-2xl text-stone-900 dark:text-stone-100 shadow-xs transition-colors duration-200">
      {/* Top tier: Brand & Studio Partner Bar */}
      <div className="w-full px-4 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 dark:border-stone-800/80">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-950 flex items-center justify-center font-bold text-sm tracking-wider shadow-xs">
            CF
          </div>
          {boardSwitcher}
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              {isEditingTitle ? (
                <form onSubmit={handleSaveTitle} className="flex items-center gap-1.5">
                  <input
                    aria-label="Board title"
                    type="text"
                    value={tempTitle}
                    onChange={(e) => setTempTitle(e.target.value)}
                    onBlur={() => handleSaveTitle()}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setTempTitle(boardMeta.title);
                        setIsEditingTitle(false);
                      }
                    }}
                    autoFocus
                    placeholder="Board Title..."
                    className="text-base font-semibold px-2 py-0.5 rounded-lg border border-stone-300 dark:border-stone-600 bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 focus:outline-hidden focus:ring-2 focus:ring-stone-400 dark:focus:ring-stone-500 shadow-2xs"
                  />
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSaveTitle();
                    }}
                    className="p-1 rounded bg-emerald-600 text-white hover:bg-emerald-700 shadow-2xs"
                    title="Save title"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setTempTitle(boardMeta.title);
                      setIsEditingTitle(false);
                    }}
                    className="p-1 rounded bg-stone-200 dark:bg-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-300"
                    title="Cancel"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </form>
              ) : (
                <div
                  role="button"
                  tabIndex={0}
                  onKeyDown={clickOnEnter}
                  onClick={() => {
                    setTempTitle(boardMeta.title);
                    setIsEditingTitle(true);
                  }}
                  className="group flex items-center gap-1.5 cursor-pointer rounded-lg px-2 py-0.5 -mx-2 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
                  title="Click to amend board title"
                >
                  <h1 className="text-base font-semibold tracking-tight text-stone-900 dark:text-stone-100">
                    {boardMeta.title}
                  </h1>
                  <Edit3 className="w-3.5 h-3.5 text-stone-400 dark:text-stone-500 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity" />
                </div>
              )}

              {isEditingBadge ? (
                <form onSubmit={handleSaveBadge} className="flex items-center gap-1">
                  <input
                    aria-label="Edition tag"
                    type="text"
                    value={tempBadge}
                    onChange={(e) => setTempBadge(e.target.value)}
                    onBlur={() => handleSaveBadge()}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setTempBadge(boardMeta.badgeText || 'STUDIO EDITION');
                        setIsEditingBadge(false);
                      }
                    }}
                    autoFocus
                    placeholder="Edition..."
                    className="text-[11px] font-medium uppercase px-2 py-0.5 rounded-full border border-stone-300 dark:border-stone-600 bg-white dark:bg-stone-800 text-stone-700 dark:text-stone-300 w-28 focus:outline-hidden"
                  />
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSaveBadge();
                    }}
                    className="p-0.5 rounded text-emerald-600 dark:text-emerald-400"
                    title="Save badge"
                  >
                    <Check className="w-3 h-3" />
                  </button>
                </form>
              ) : (
                <span
                  role="button"
                  tabIndex={0}
                  onKeyDown={clickOnEnter}
                  onClick={() => {
                    setTempBadge(boardMeta.badgeText || 'STUDIO EDITION');
                    setIsEditingBadge(true);
                  }}
                  className="group cursor-pointer inline-flex items-center gap-1 text-[11px] font-medium tracking-wide uppercase px-2 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 text-stone-600 dark:text-stone-300 border border-stone-200 dark:border-stone-700 transition-colors"
                  title="Click to edit edition tag"
                >
                  <span>{boardMeta.badgeText || 'STUDIO EDITION'}</span>
                  <Edit3 className="w-2.5 h-2.5 text-stone-400 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity" />
                </span>
              )}
            </div>

            {/* Amendable Subtitle */}
            {isEditingSubtitle ? (
              <form onSubmit={handleSaveSubtitle} className="flex items-center gap-1.5 mt-1">
                <input
                  aria-label="Board description"
                  type="text"
                  value={tempSubtitle}
                  onChange={(e) => setTempSubtitle(e.target.value)}
                  onBlur={() => handleSaveSubtitle()}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setTempSubtitle(boardMeta.subtitle);
                      setIsEditingSubtitle(false);
                    }
                  }}
                  autoFocus
                  placeholder="Board description or subtitle..."
                  className="text-xs px-2.5 py-1 rounded-lg border border-stone-300 dark:border-stone-600 bg-white dark:bg-stone-800 text-stone-700 dark:text-stone-200 focus:outline-hidden focus:ring-2 focus:ring-stone-400 dark:focus:ring-stone-500 w-64 sm:w-96 shadow-2xs"
                />
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSaveSubtitle();
                  }}
                  className="p-1 rounded bg-emerald-600 text-white hover:bg-emerald-700 shadow-2xs"
                  title="Save subtitle"
                >
                  <Check className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setTempSubtitle(boardMeta.subtitle);
                    setIsEditingSubtitle(false);
                  }}
                  className="p-1 rounded bg-stone-200 dark:bg-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-300"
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
                  setTempSubtitle(boardMeta.subtitle);
                  setIsEditingSubtitle(true);
                }}
                className="group flex items-center gap-1.5 cursor-pointer rounded px-2 py-0.5 -mx-2 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors mt-0.5"
                title="Click to amend subtitle description"
              >
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  {boardMeta.subtitle}
                </p>
                <Edit3 className="w-3 h-3 text-stone-400 dark:text-stone-500 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity" />
              </div>
            )}
          </div>
        </div>

        {/* Real-time Status, Theme Toggle & Partner Switcher */}
        <div className="flex flex-wrap items-center justify-end gap-2 [&>*]:shrink-0 [&_button]:whitespace-nowrap [&>div]:whitespace-nowrap">
          {/* LiferOS: who is on this board (facepile, live presence, filter by person). */}
          {peopleSlot}

          {/* Theme Toggle (Dark Mode & Bright Mode) */}
          {onToggleTheme && (
            <button
              id="theme-toggle-button"
              type="button"
              onClick={onToggleTheme}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition duration-200 bg-stone-100 hover:bg-stone-200 border-stone-200 text-stone-700 dark:bg-stone-800 dark:hover:bg-stone-700 dark:border-stone-700 dark:text-stone-200 shadow-2xs"
              title={theme === 'dark' ? 'Switch to Bright Mode' : 'Switch to Dark Mode'}
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="w-3.5 h-3.5 text-amber-400 animate-in spin-in-180 duration-200" />
                  <span className="hidden sm:inline font-semibold text-amber-300">Bright</span>
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 text-stone-600 animate-in spin-in-180 duration-200" />
                  <span className="hidden sm:inline font-medium">Dark</span>
                </>
              )}
            </button>
          )}

          {extraActions}

          {/* Handover Activity Log Button */}
          <button
            onClick={onToggleHandoverDrawer}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 border border-stone-200 dark:border-stone-700 transition-colors"
            title="Open Partner Handover History & Activity Stream"
          >
            <History className="w-3.5 h-3.5 text-stone-500 dark:text-stone-400" />
            <span className="hidden sm:inline">Handover Log</span>
          </button>

          {/* New Project CTA */}
          <button
            onClick={onOpenNewCardModal}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 hover:bg-stone-800 dark:hover:bg-stone-200 transition shadow-xs"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Project</span>
          </button>

          {/* Logout button */}
          {onLogout && isAuthenticated && (
            <button
              onClick={onLogout}
              className="p-1.5 text-stone-400 dark:text-stone-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors"
              title="Sign Out of Studio Session"
            >
              <LogOut className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Second tier: Global Analytics Header Bar */}
      <div className="w-full px-4 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-4">
        {/* KPI Metrics Strip */}
        <div className="flex flex-wrap items-center gap-4 text-xs">
          {/* 1. Total Active Projects */}
          <div
            className="flex items-center gap-2 px-3 py-1.5 bg-stone-50 dark:bg-stone-800/80 rounded-lg border border-stone-200 dark:border-stone-700"
            title="Active projects across Planning, Ready, In Progress, Blocked, and Review"
          >
            <Layers className="w-4 h-4 text-stone-500 dark:text-stone-400" />
            <div>
              <span className="text-stone-500 dark:text-stone-400 block text-[10px] font-medium uppercase tracking-wider leading-tight">
                Active Projects
              </span>
              <span className="font-bold text-stone-900 dark:text-stone-100 text-sm leading-none">
                {activeProjectsCount}
              </span>
            </div>
          </div>

          {/* 2. Completion Rate */}
          <div
            className="flex items-center gap-2 px-3 py-1.5 bg-stone-50 dark:bg-stone-800/80 rounded-lg border border-stone-200 dark:border-stone-700"
            title="Percentage of cards in Done vs total cards created this month"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <div>
              <span className="text-stone-500 dark:text-stone-400 block text-[10px] font-medium uppercase tracking-wider leading-tight">
                Completion Rate
              </span>
              <div className="flex items-baseline gap-1">
                <span className="font-bold text-stone-900 dark:text-stone-100 text-sm leading-none">
                  {completionRate}%
                </span>
                <span className="text-[10px] text-stone-400 dark:text-stone-500">({doneThisMonth}/{totalThisMonth})</span>
              </div>
            </div>
          </div>

          {/* 3. Dynamic Energy Balance (In Exec) */}
          <div
            className="flex items-center gap-2.5 px-3 py-1.5 bg-stone-50 dark:bg-stone-800/80 rounded-lg border border-stone-200 dark:border-stone-700"
            title={`Active in In Progress (${inProgressCards.length} total): ${inProgressHighVoltage} High Voltage, ${inProgressCoffee} Coffee, ${inProgressSnacks} Snack`}
          >
            <Zap className="w-4 h-4 text-amber-500 shrink-0" />
            <div>
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-stone-500 dark:text-stone-400 block text-[10px] font-medium uppercase tracking-wider leading-tight">
                  Energy Balance (In Exec)
                </span>
                <span className="text-[10px] font-semibold text-stone-400 dark:text-stone-500 leading-tight">
                  {inProgressCards.length}
                </span>
              </div>
              <div className="flex items-center gap-1.5 font-bold text-stone-900 dark:text-stone-100 text-xs sm:text-sm leading-none mt-0.5">
                <button
                  type="button"
                  className="text-amber-700 dark:text-amber-400 flex items-center gap-0.5 cursor-pointer hover:opacity-80 transition-opacity"
                  onClick={() => onSelectEnergyFilter(activeEnergyFilter === 'high-voltage' ? 'all' : 'high-voltage')}
                  aria-pressed={activeEnergyFilter === 'high-voltage'}
                  aria-label={`High Voltage: ${inProgressHighVoltage} in progress`}
                  title={`High Voltage (Deep focus): ${inProgressHighVoltage} card${inProgressHighVoltage === 1 ? '' : 's'}. Click to filter.`}
                >
                  <Zap aria-hidden="true" className="w-3 h-3 shrink-0" />
                  {inProgressHighVoltage}
                </button>
                <span className="text-stone-300 dark:text-stone-600 font-normal">/</span>
                <button
                  type="button"
                  className="text-stone-700 dark:text-stone-300 flex items-center gap-0.5 cursor-pointer hover:opacity-80 transition-opacity"
                  onClick={() => onSelectEnergyFilter(activeEnergyFilter === 'coffee' ? 'all' : 'coffee')}
                  aria-pressed={activeEnergyFilter === 'coffee'}
                  aria-label={`Coffee: ${inProgressCoffee} in progress`}
                  title={`Coffee (Medium focus): ${inProgressCoffee} card${inProgressCoffee === 1 ? '' : 's'}. Click to filter.`}
                >
                  <Coffee aria-hidden="true" className="w-3 h-3 shrink-0" />
                  {inProgressCoffee}
                </button>
                <span className="text-stone-300 dark:text-stone-600 font-normal">/</span>
                <button
                  type="button"
                  className="text-orange-700 dark:text-orange-400 flex items-center gap-0.5 cursor-pointer hover:opacity-80 transition-opacity"
                  onClick={() => onSelectEnergyFilter(activeEnergyFilter === 'snack' ? 'all' : 'snack')}
                  aria-pressed={activeEnergyFilter === 'snack'}
                  aria-label={`Snack: ${inProgressSnacks} in progress`}
                  title={`Snack (Quick wins): ${inProgressSnacks} card${inProgressSnacks === 1 ? '' : 's'}. Click to filter.`}
                >
                  <Cookie aria-hidden="true" className="w-3 h-3 shrink-0" />
                  {inProgressSnacks}
                </button>
              </div>
            </div>
          </div>

          {/* 4. Bottleneck Detector */}
          <button
            onClick={onToggleHighlightBottlenecks}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border transition text-left ${
              bottleneckCount > 0
                ? highlightBottlenecks
                  ? 'bg-rose-100 dark:bg-rose-950/80 border-rose-400 dark:border-rose-700 text-rose-900 dark:text-rose-200 ring-2 ring-rose-300 dark:ring-rose-800'
                  : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/60'
                : 'bg-stone-50 dark:bg-stone-800/80 border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300'
            }`}
            title="Flags any project card stagnant in its current column for > 5 days. Click to highlight."
          >
            <AlertTriangle
              className={`w-4 h-4 ${bottleneckCount > 0 ? 'text-rose-600 dark:text-rose-400 animate-pulse' : 'text-stone-400 dark:text-stone-500'}`}
            />
            <div>
              <span className="block text-[10px] font-medium uppercase tracking-wider leading-tight">
                Bottlenecks (&gt;5d)
              </span>
              <span className="font-bold text-sm leading-none">
                {bottleneckCount} {bottleneckCount === 1 ? 'card stuck' : 'cards stuck'}
              </span>
            </div>
          </button>
        </div>

        {/* Right side: Speed to Action Energy Filters & View Toggle */}
        <div className="flex items-center flex-wrap gap-2">
          {/* Quick Search */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500" />
            <input
              aria-label="Filter by title or tag"
              type="text"
              placeholder="Filter by title, tag..."
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              className="pl-8 pr-3 py-1.5 text-xs bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg w-36 sm:w-44 focus:outline-hidden focus:ring-1 focus:ring-stone-400 dark:focus:ring-stone-500 focus:bg-white dark:focus:bg-stone-900 text-stone-800 dark:text-stone-100"
            />
          </div>

          {/* Energy Filter Pills (Sub-10 second task selection) */}
          <div className="flex items-center bg-stone-100 dark:bg-stone-800/90 p-0.5 rounded-lg border border-stone-200 dark:border-stone-700">
            <button
              onClick={() => onSelectEnergyFilter('all')}
              aria-pressed={activeEnergyFilter === 'all'}
              className={`px-2 py-1 rounded text-xs font-medium transition ${
                activeEnergyFilter === 'all'
                  ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs font-semibold'
                  : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
              }`}
            >
              All Energy
            </button>
            <button
              onClick={() => onSelectEnergyFilter('high-voltage')}
              aria-pressed={activeEnergyFilter === 'high-voltage'}
              className={`px-2 py-1 rounded text-xs font-medium flex items-center gap-1 transition ${
                activeEnergyFilter === 'high-voltage'
                  ? 'bg-amber-100 dark:bg-amber-950/80 text-amber-900 dark:text-amber-200 shadow-xs font-semibold'
                  : 'text-stone-600 dark:text-stone-400 hover:text-amber-800 dark:hover:text-amber-300'
              }`}
              title="High Voltage: Deep work (3+ hours)"
            >
              <Zap aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden lg:inline">High Voltage</span>
            </button>
            <button
              onClick={() => onSelectEnergyFilter('coffee')}
              aria-pressed={activeEnergyFilter === 'coffee'}
              className={`px-2 py-1 rounded text-xs font-medium flex items-center gap-1 transition ${
                activeEnergyFilter === 'coffee'
                  ? 'bg-orange-100 dark:bg-orange-950/80 text-orange-900 dark:text-orange-200 shadow-xs font-semibold'
                  : 'text-stone-600 dark:text-stone-400 hover:text-orange-800 dark:hover:text-orange-300'
              }`}
              title="Coffee Tasks: Medium focus (1 hour)"
            >
              <Coffee aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden lg:inline">Coffee</span>
            </button>
            <button
              onClick={() => onSelectEnergyFilter('snack')}
              aria-pressed={activeEnergyFilter === 'snack'}
              className={`px-2 py-1 rounded text-xs font-medium flex items-center gap-1 transition ${
                activeEnergyFilter === 'snack'
                  ? 'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-900 dark:text-emerald-200 shadow-xs font-semibold'
                  : 'text-stone-600 dark:text-stone-400 hover:text-emerald-800 dark:hover:text-emerald-300'
              }`}
              title="Snacks: Low energy (15 mins)"
            >
              <Cookie aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden lg:inline">Snacks</span>
            </button>
          </div>

          {/* Board vs List vs Planner vs Archive View Toggle */}
          <div className="flex items-center bg-stone-100 dark:bg-stone-800/90 p-0.5 rounded-lg border border-stone-200 dark:border-stone-700">
            <button
              onClick={() => onToggleViewMode('board')}
              className={`px-2 py-1.5 rounded text-xs font-medium transition flex items-center gap-1.5 ${
                viewMode === 'board'
                  ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs font-semibold'
                  : 'text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
              }`}
              title="Horizontal Scroll Board View"
            >
              <LayoutGrid className="w-4 h-4" />
              <span className="hidden sm:inline">Board</span>
            </button>
            <button
              onClick={() => onToggleViewMode('list')}
              className={`px-2 py-1.5 rounded text-xs font-medium transition flex items-center gap-1.5 ${
                viewMode === 'list'
                  ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs font-semibold'
                  : 'text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
              }`}
              title="Compact Mobile List View"
            >
              <ListFilter className="w-4 h-4" />
              <span className="hidden sm:inline">List</span>
            </button>
            <button
              onClick={() => onToggleViewMode('planner')}
              className={`px-2 py-1.5 rounded text-xs font-medium transition flex items-center gap-1.5 ${
                viewMode === 'planner'
                  ? 'bg-amber-600 text-white shadow-xs font-semibold'
                  : 'text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
              }`}
              title="Studio Milestone Planner & Timeline (Daily, Weekly, Monthly, Custom)"
            >
              <CalendarDays className="w-4 h-4" />
              <span className="hidden sm:inline">Planner</span>
              {scheduledTasksCount > 0 && (
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                    viewMode === 'planner'
                      ? 'bg-white text-amber-900'
                      : 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                  }`}
                >
                  {scheduledTasksCount}
                </span>
              )}
            </button>
            <button
              onClick={() => onToggleViewMode('assignments')}
              className={`px-2 py-1.5 rounded text-xs font-medium transition flex items-center gap-1.5 ${
                viewMode === 'assignments'
                  ? 'bg-indigo-600 text-white shadow-xs font-semibold'
                  : 'text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
              }`}
              title="Assignments: who is working on what"
            >
              <Users className="w-4 h-4" />
              <span className="hidden sm:inline">Assignments</span>
              {assignedCardsCount > 0 && (
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                    viewMode === 'assignments'
                      ? 'bg-white text-indigo-900'
                      : 'bg-indigo-100 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-300'
                  }`}
                >
                  {assignedCardsCount}
                </span>
              )}
            </button>
            <button
              onClick={() => onToggleViewMode('archive')}
              className={`px-2 py-1.5 rounded text-xs font-medium transition flex items-center gap-1.5 ${
                viewMode === 'archive'
                  ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-xs font-semibold'
                  : 'text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
              }`}
              title="7-Day Archive & Deleted Cards Bin"
            >
              <Archive className="w-4 h-4" />
              <span className="hidden sm:inline">Archive</span>
              {archivedCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-stone-200 dark:bg-stone-700 text-stone-700 dark:text-stone-300">
                  {archivedCount}
                </span>
              )}
            </button>
          </div>
        </div>
      </div>
    </header>
  );
};
