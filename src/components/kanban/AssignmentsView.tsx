// From the original Intuitive Kanban by Bonsu-tech (github.com/Bonsu-tech/Intuitive-Kanban),
// adapted for LiferOS.
import React, { useState, useMemo } from 'react';
import {
  Users,
  Search,
  Plus,
  Clock,
  CheckSquare,
  ArrowRight,
  ChevronDown,
  AlertCircle,
  ExternalLink,
  X,
  Zap,
  Coffee,
  Cookie,
} from 'lucide-react';
import { KanbanCard, ColumnConfig, Partner, ColumnId, EnergyLevel } from '../../types/kanban';
import {
  BOARD_COLUMNS,
  ENERGY_CONFIG,
  getTagColor,
  formatDeadlineStatus,
} from '../../data/kanbanConstants';
import { clickOnEnter } from '../../lib/press';

interface AssignmentsViewProps {
  cards: KanbanCard[];
  partners: Partner[];
  columns?: ColumnConfig[];
  tagStyles?: Record<string, { emoji?: string; colorKey?: string }>;
  onOpenCard: (card: KanbanCard) => void;
  onUpdateCard: (cardId: string, updates: Partial<KanbanCard>) => void;
  onOpenNewCardModal?: (targetColumn?: ColumnId, defaultAssigneeIds?: string[]) => void;
  currentPartner?: Partner;
}

// Groups are built for everyone on the board: one per
// person (work they own alone), "Shared" (two or more people) and Unassigned.
type PartnerFilter = 'all' | 'shared' | 'unassigned' | `solo:${string}`;
type GroupMode = 'by_partner' | 'by_stage' | 'flat';

interface EnergyBreakdown {
  highVoltage: number;
  coffee: number;
  snack: number;
}

// Static class names per partner colour (Tailwind only sees full strings).
const PARTNER_THEME: Record<string, { dot: string; card: string; cardActive: string; pill: string; option: string; optionActive: string; count: string }> = {
  indigo: {
    dot: 'bg-indigo-600',
    card: 'hover:border-indigo-300 dark:hover:border-indigo-800',
    cardActive: 'bg-indigo-50/80 dark:bg-indigo-950/40 border-indigo-400 dark:border-indigo-600 ring-2 ring-indigo-400/20 shadow-xs',
    pill: 'bg-indigo-600 text-white font-bold shadow-2xs',
    option: 'hover:bg-indigo-50 dark:hover:bg-indigo-950/40',
    optionActive: 'bg-indigo-100 dark:bg-indigo-950/80 text-indigo-900 dark:text-indigo-200 font-bold border border-indigo-200 dark:border-indigo-800',
    count: 'bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300',
  },
  emerald: {
    dot: 'bg-emerald-600',
    card: 'hover:border-emerald-300 dark:hover:border-emerald-800',
    cardActive: 'bg-emerald-50/80 dark:bg-emerald-950/40 border-emerald-400 dark:border-emerald-600 ring-2 ring-emerald-400/20 shadow-xs',
    pill: 'bg-emerald-600 text-white font-bold shadow-2xs',
    option: 'hover:bg-emerald-50 dark:hover:bg-emerald-950/40',
    optionActive: 'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-900 dark:text-emerald-200 font-bold border border-emerald-200 dark:border-emerald-800',
    count: 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300',
  },
  amber: {
    dot: 'bg-amber-600',
    card: 'hover:border-amber-300 dark:hover:border-amber-800',
    cardActive: 'bg-amber-50/80 dark:bg-amber-950/40 border-amber-400 dark:border-amber-600 ring-2 ring-amber-400/20 shadow-xs',
    pill: 'bg-amber-600 text-white font-bold shadow-2xs',
    option: 'hover:bg-amber-50 dark:hover:bg-amber-950/40',
    optionActive: 'bg-amber-100 dark:bg-amber-950/80 text-amber-900 dark:text-amber-200 font-bold border border-amber-200 dark:border-amber-800',
    count: 'bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300',
  },
  rose: {
    dot: 'bg-rose-600',
    card: 'hover:border-rose-300 dark:hover:border-rose-800',
    cardActive: 'bg-rose-50/80 dark:bg-rose-950/40 border-rose-400 dark:border-rose-600 ring-2 ring-rose-400/20 shadow-xs',
    pill: 'bg-rose-600 text-white font-bold shadow-2xs',
    option: 'hover:bg-rose-50 dark:hover:bg-rose-950/40',
    optionActive: 'bg-rose-100 dark:bg-rose-950/80 text-rose-900 dark:text-rose-200 font-bold border border-rose-200 dark:border-rose-800',
    count: 'bg-rose-100 dark:bg-rose-900/60 text-rose-700 dark:text-rose-300',
  },
  cyan: {
    dot: 'bg-cyan-600',
    card: 'hover:border-cyan-300 dark:hover:border-cyan-800',
    cardActive: 'bg-cyan-50/80 dark:bg-cyan-950/40 border-cyan-400 dark:border-cyan-600 ring-2 ring-cyan-400/20 shadow-xs',
    pill: 'bg-cyan-600 text-white font-bold shadow-2xs',
    option: 'hover:bg-cyan-50 dark:hover:bg-cyan-950/40',
    optionActive: 'bg-cyan-100 dark:bg-cyan-950/80 text-cyan-900 dark:text-cyan-200 font-bold border border-cyan-200 dark:border-cyan-800',
    count: 'bg-cyan-100 dark:bg-cyan-900/60 text-cyan-700 dark:text-cyan-300',
  },
  violet: {
    dot: 'bg-violet-600',
    card: 'hover:border-violet-300 dark:hover:border-violet-800',
    cardActive: 'bg-violet-50/80 dark:bg-violet-950/40 border-violet-400 dark:border-violet-600 ring-2 ring-violet-400/20 shadow-xs',
    pill: 'bg-violet-600 text-white font-bold shadow-2xs',
    option: 'hover:bg-violet-50 dark:hover:bg-violet-950/40',
    optionActive: 'bg-violet-100 dark:bg-violet-950/80 text-violet-900 dark:text-violet-200 font-bold border border-violet-200 dark:border-violet-800',
    count: 'bg-violet-100 dark:bg-violet-900/60 text-violet-700 dark:text-violet-300',
  },
  teal: {
    dot: 'bg-teal-600',
    card: 'hover:border-teal-300 dark:hover:border-teal-800',
    cardActive: 'bg-teal-50/80 dark:bg-teal-950/40 border-teal-400 dark:border-teal-600 ring-2 ring-teal-400/20 shadow-xs',
    pill: 'bg-teal-600 text-white font-bold shadow-2xs',
    option: 'hover:bg-teal-50 dark:hover:bg-teal-950/40',
    optionActive: 'bg-teal-100 dark:bg-teal-950/80 text-teal-900 dark:text-teal-200 font-bold border border-teal-200 dark:border-teal-800',
    count: 'bg-teal-100 dark:bg-teal-900/60 text-teal-700 dark:text-teal-300',
  },
};
const themeOf = (p: Partner) => PARTNER_THEME[p.color] || PARTNER_THEME.indigo;

/** A partner's badge: their emoji/initial on their colour. */
const PartnerDot: React.FC<{ partner: Partner; size?: 'sm' | 'md' }> = ({ partner, size = 'sm' }) => (
  <span
    className={`${size === 'md' ? 'w-5 h-5 text-[10px]' : 'w-4 h-4 text-[10px]'} rounded-full ${themeOf(partner).dot} text-white font-bold flex items-center justify-center ring-1 ring-white dark:ring-stone-900 shrink-0`}
    title={partner.name}
  >
    {partner.avatar && partner.avatar.length <= 3 ? partner.avatar : partner.name.charAt(0)}
  </span>
);

const PartnerStack: React.FC<{ partners: Partner[]; size?: 'sm' | 'md' }> = ({ partners, size }) => (
  <div className="flex -space-x-1 items-center">
    {partners.slice(0, 4).map((p) => (
      <PartnerDot key={p.id} partner={p} size={size} />
    ))}
  </div>
);

const EnergyChips: React.FC<{ energies: EnergyBreakdown; trailing?: React.ReactNode }> = ({ energies, trailing }) => (
  <div className="flex items-center gap-1 mt-2.5 flex-wrap">
    <span
      className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60"
      title={`High Voltage: ${energies.highVoltage} deep work cards`}
    >
      <Zap aria-hidden="true" className="w-3 h-3 shrink-0" />
      <span>{energies.highVoltage}</span>
      <span className="opacity-70 text-[10px]">focus</span>
    </span>
    <span
      className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 border border-stone-200 dark:border-stone-700"
      title={`Coffee: ${energies.coffee} medium cards`}
    >
      <Coffee aria-hidden="true" className="w-3 h-3 shrink-0" />
      <span>{energies.coffee}</span>
      <span className="opacity-70 text-[10px]">med</span>
    </span>
    <span
      className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-orange-50 dark:bg-orange-950/60 text-orange-800 dark:text-orange-300 border border-orange-200 dark:border-orange-800/60"
      title={`Snack: ${energies.snack} quick win cards`}
    >
      <Cookie aria-hidden="true" className="w-3 h-3 shrink-0" />
      <span>{energies.snack}</span>
      <span className="opacity-70 text-[10px]">quick</span>
    </span>
    {trailing && <span className="text-[10px] text-stone-400 dark:text-stone-500 ml-auto font-medium">{trailing}</span>}
  </div>
);

export const AssignmentsView: React.FC<AssignmentsViewProps> = ({
  cards,
  partners,
  columns = BOARD_COLUMNS,
  tagStyles,
  onOpenCard,
  onUpdateCard,
  onOpenNewCardModal,
}) => {
  const [partnerFilter, setPartnerFilter] = useState<PartnerFilter>('all');
  const [groupMode, setGroupMode] = useState<GroupMode>('by_partner');
  const [searchQuery, setSearchQuery] = useState('');
  const [energyFilter, setEnergyFilter] = useState<EnergyLevel | 'all'>('all');
  const [columnFilter, setColumnFilter] = useState<string>('all');
  const [activeDropdownCardId, setActiveDropdownCardId] = useState<string | null>(null);

  const activeColumns = columns || BOARD_COLUMNS;

  // Helper to extract assignees array for a card safely
  const getCardAssigneeIds = (card: KanbanCard): string[] => {
    if (Array.isArray(card.assigneeIds)) return card.assigneeIds;
    if (card.assigneeId) return [card.assigneeId];
    return [];
  };

  // Helper to count energies for an arbitrary card list
  const countEnergies = (cardList: KanbanCard[]): EnergyBreakdown => {
    const eb: EnergyBreakdown = { highVoltage: 0, coffee: 0, snack: 0 };
    for (const c of cardList) {
      const e = c.energy || 'coffee';
      if (e === 'high-voltage') eb.highVoltage++;
      else if (e === 'snack') eb.snack++;
      else eb.coffee++;
    }
    return eb;
  };

  /** Which group a card belongs to: one person alone, several people, or nobody. */
  const groupOf = (card: KanbanCard): PartnerFilter => {
    const ids = getCardAssigneeIds(card);
    if (ids.length === 0) return 'unassigned';
    if (ids.length > 1) return 'shared';
    return `solo:${ids[0]}`;
  };

  // Stats with full energy breakdowns for every group
  const stats = useMemo(() => {
    const perPartner = new Map<string, { total: number; solo: number; energies: EnergyBreakdown }>();
    for (const p of partners) perPartner.set(p.id, { total: 0, solo: 0, energies: { highVoltage: 0, coffee: 0, snack: 0 } });
    const sharedCards: KanbanCard[] = [];
    const unassignedCards: KanbanCard[] = [];
    for (const card of cards) {
      const ids = getCardAssigneeIds(card);
      if (ids.length === 0) unassignedCards.push(card);
      else if (ids.length > 1) sharedCards.push(card);
      for (const id of ids) {
        const entry = perPartner.get(id);
        if (!entry) continue;
        entry.total++;
        if (ids.length === 1) entry.solo++;
      }
    }
    // Energy per person counts everything they're on (solo and shared), as the original did.
    for (const [id, entry] of perPartner) entry.energies = countEnergies(cards.filter((c) => getCardAssigneeIds(c).includes(id)));
    return {
      total: cards.length,
      assignedTotal: cards.length - unassignedCards.length,
      shared: sharedCards.length,
      unassigned: unassignedCards.length,
      perPartner,
      allEnergies: countEnergies(cards),
      sharedEnergies: countEnergies(sharedCards),
      unassignedEnergies: countEnergies(unassignedCards),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cards, partners]);

  // Filtered Cards
  const filteredCards = useMemo(() => {
    return cards.filter((card) => {
      // Person / group filter
      if (partnerFilter !== 'all' && groupOf(card) !== partnerFilter) return false;

      // Energy filter
      if (energyFilter !== 'all' && (card.energy || 'coffee') !== energyFilter) return false;

      // Column filter
      if (columnFilter !== 'all' && card.columnId !== columnFilter) return false;

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const titleMatch = card.title.toLowerCase().includes(q);
        const descMatch = (card.notes || '').toLowerCase().includes(q);
        const tagMatch = (card.categoryTags || []).some((t: string) => t.toLowerCase().includes(q));
        const col = activeColumns.find((c) => c.id === card.columnId);
        const colMatch = col ? col.title.toLowerCase().includes(q) : false;
        if (!titleMatch && !descMatch && !tagMatch && !colMatch) return false;
      }

      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cards, partnerFilter, energyFilter, columnFilter, searchQuery, activeColumns]);

  // Quick assignment change
  const handleSetAssignment = (card: KanbanCard, assigneeIds: string[]) => {
    onUpdateCard(card.id, {
      assigneeIds,
      assigneeId: assigneeIds[0] || undefined,
    });
  };

  // Move card to next stage
  const handleQuickAdvanceStage = (card: KanbanCard) => {
    const currentIndex = activeColumns.findIndex((col) => col.id === card.columnId);
    if (currentIndex >= 0 && currentIndex < activeColumns.length - 1) {
      const nextCol = activeColumns[currentIndex + 1];
      onUpdateCard(card.id, { columnId: nextCol.id });
    }
  };

  // Grouped sections with energy breakdowns
  const partnerSections = useMemo(() => {
    const byGroup = new Map<PartnerFilter, KanbanCard[]>();
    for (const card of filteredCards) {
      const g = groupOf(card);
      byGroup.set(g, [...(byGroup.get(g) || []), card]);
    }
    const sections: {
      id: PartnerFilter;
      title: string;
      description: string;
      cards: KanbanCard[];
      energies: EnergyBreakdown;
      avatarBadge: React.ReactNode;
    }[] = [];
    if (partners.length > 1) {
      const shared = byGroup.get('shared') || [];
      sections.push({
        id: 'shared',
        title: 'Shared',
        description: 'Projects with two or more people on them — joint ownership and co-execution',
        cards: shared,
        energies: countEnergies(shared),
        avatarBadge: <PartnerStack partners={partners} size="md" />,
      });
    }
    for (const p of partners) {
      const own = byGroup.get(`solo:${p.id}`) || [];
      sections.push({
        id: `solo:${p.id}`,
        title: `${p.name}'s Assignments`,
        description: `${p.role === 'admin' ? 'Admin' : 'Editor'} • ${stats.perPartner.get(p.id)?.total ?? 0} cards in total (${own.length} on their own)`,
        cards: own,
        energies: countEnergies(own),
        avatarBadge: <PartnerDot partner={p} size="md" />,
      });
    }
    const unassigned = byGroup.get('unassigned') || [];
    sections.push({
      id: 'unassigned',
      title: 'Unassigned Backlog',
      description: 'Projects ready for dispatch that do not yet have an owner',
      cards: unassigned,
      energies: countEnergies(unassigned),
      avatarBadge: (
        <span className="w-5 h-5 rounded-full bg-amber-500 text-white font-bold text-[10px] flex items-center justify-center shadow-2xs">?</span>
      ),
    });
    return sections;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredCards, partners, stats]);

  const workloadCardClass = (active: boolean, activeClass: string, hoverClass: string) =>
    `p-3 rounded-xl border transition cursor-pointer ${
      active ? activeClass : `bg-stone-50 dark:bg-stone-800/60 border-stone-200 dark:border-stone-700 ${hoverClass}`
    }`;
  const toggleFilter = (f: PartnerFilter) => setPartnerFilter(partnerFilter === f ? 'all' : f);
  const pillClass = (active: boolean, activeClass: string) =>
    `px-2.5 py-1 rounded-lg font-medium transition flex items-center gap-1.5 ${
      active ? activeClass : 'bg-white dark:bg-stone-800 text-stone-600 dark:text-stone-400 border border-stone-200 dark:border-stone-700 hover:bg-stone-50'
    }`;

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-stone-50/70 dark:bg-stone-950">
      {/* Top Banner / Metrics Cards */}
      <div className="p-4 sm:p-6 pb-2 sm:pb-3 border-b border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 shadow-2xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shadow-xs">
                <Users className="w-4 h-4" />
              </div>
              <h1 className="text-xl font-bold text-stone-900 dark:text-stone-100">Assignments & Workload</h1>
              <span className="text-xs px-2 py-0.5 rounded-full font-bold bg-indigo-50 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                {stats.assignedTotal} Assigned / {stats.total} Total
              </span>
            </div>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
              Who is working on what: each person's own work, shared projects and the unassigned backlog, with a full energy breakdown.
            </p>
          </div>

          {/* Quick Create Card Button */}
          {onOpenNewCardModal && (
            <button
              onClick={() => onOpenNewCardModal('planning')}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-stone-900 hover:bg-stone-800 dark:bg-stone-100 dark:hover:bg-stone-200 text-white dark:text-stone-950 rounded-lg text-xs font-semibold shadow-xs transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create New Card</span>
            </button>
          )}
        </div>

        {/* Workload cards with full energy breakdowns */}
        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))' }}>
          {partners.length > 1 && (
            <div
              role="button"
              tabIndex={0}
              onKeyDown={clickOnEnter}
              aria-pressed={partnerFilter === 'shared'}
              onClick={() => toggleFilter('shared')}
              className={workloadCardClass(
                partnerFilter === 'shared',
                'bg-purple-50/80 dark:bg-purple-950/40 border-purple-400 dark:border-purple-600 ring-2 ring-purple-400/20 shadow-xs',
                'hover:border-purple-300 dark:hover:border-purple-800',
              )}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <PartnerStack partners={partners} />
                  <span className="text-xs font-bold text-stone-900 dark:text-stone-100">Shared</span>
                </div>
                <span className="text-xs font-extrabold px-1.5 py-0.5 rounded-full bg-purple-100 dark:bg-purple-900/60 text-purple-700 dark:text-purple-300">
                  {stats.shared}
                </span>
              </div>
              <EnergyChips energies={stats.sharedEnergies} trailing="Joint" />
            </div>
          )}

          {partners.map((p) => {
            const s = stats.perPartner.get(p.id);
            const t = themeOf(p);
            return (
              <div role="button" tabIndex={0} onKeyDown={clickOnEnter} aria-pressed={partnerFilter === `solo:${p.id}`} key={p.id} onClick={() => toggleFilter(`solo:${p.id}`)} className={workloadCardClass(partnerFilter === `solo:${p.id}`, t.cardActive, t.card)}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <PartnerDot partner={p} />
                    <span className="text-xs font-bold text-stone-900 dark:text-stone-100">{p.name}</span>
                    <span
                      className={`text-[10px] uppercase font-bold px-1 rounded ${
                        p.role === 'admin'
                          ? 'bg-purple-100 dark:bg-purple-950 text-purple-700 dark:text-purple-300'
                          : 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      {p.role}
                    </span>
                  </div>
                  <span className={`text-xs font-extrabold px-1.5 py-0.5 rounded-full ${t.count}`}>{s?.total ?? 0}</span>
                </div>
                <EnergyChips energies={s?.energies ?? { highVoltage: 0, coffee: 0, snack: 0 }} trailing={`Solo: ${s?.solo ?? 0}`} />
              </div>
            );
          })}

          <div
            role="button"
            tabIndex={0}
            onKeyDown={clickOnEnter}
            aria-pressed={partnerFilter === 'unassigned'}
            onClick={() => toggleFilter('unassigned')}
            className={workloadCardClass(
              partnerFilter === 'unassigned',
              'bg-amber-50/80 dark:bg-amber-950/40 border-amber-400 dark:border-amber-600 ring-2 ring-amber-400/20 shadow-xs',
              'hover:border-amber-300 dark:hover:border-amber-800',
            )}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <span className="w-4 h-4 rounded-full bg-amber-500 text-[10px] text-white flex items-center justify-center font-bold">?</span>
                <span className="text-xs font-bold text-stone-900 dark:text-stone-100">Unassigned</span>
              </div>
              <span
                className={`text-xs font-extrabold px-1.5 py-0.5 rounded-full ${
                  stats.unassigned > 0 ? 'bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-300' : 'bg-stone-100 dark:bg-stone-800 text-stone-500'
                }`}
              >
                {stats.unassigned}
              </span>
            </div>
            <EnergyChips energies={stats.unassignedEnergies} trailing="Unowned" />
          </div>
        </div>
      </div>

      {/* Control Bar: Filters & Grouping */}
      <div className="p-3 sm:px-6 bg-stone-100/70 dark:bg-stone-900/50 border-b border-stone-200 dark:border-stone-800 flex flex-wrap items-center justify-between gap-3 text-xs">
        {/* Left: Person / group filter pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          <button
            onClick={() => setPartnerFilter('all')}
            className={`px-2.5 py-1 rounded-lg font-medium transition ${
              partnerFilter === 'all'
                ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-950 font-bold shadow-2xs'
                : 'bg-white dark:bg-stone-800 text-stone-600 dark:text-stone-400 border border-stone-200 dark:border-stone-700 hover:bg-stone-50'
            }`}
          >
            All Cards ({cards.length})
          </button>
          {partners.length > 1 && (
            <button onClick={() => setPartnerFilter('shared')} className={pillClass(partnerFilter === 'shared', 'bg-purple-600 text-white font-bold shadow-2xs')}>
              <span>Shared</span>
              <span className="text-[10px] opacity-80">({stats.shared})</span>
            </button>
          )}
          {partners.map((p) => (
            <button key={p.id} onClick={() => setPartnerFilter(`solo:${p.id}`)} className={pillClass(partnerFilter === `solo:${p.id}`, themeOf(p).pill)}>
              <span>{p.name} Only</span>
              <span className="text-[10px] opacity-80">({stats.perPartner.get(p.id)?.solo ?? 0})</span>
            </button>
          ))}
          <button onClick={() => setPartnerFilter('unassigned')} className={pillClass(partnerFilter === 'unassigned', 'bg-amber-600 text-white font-bold shadow-2xs')}>
            <span>Unassigned</span>
            <span className="text-[10px] opacity-80">({stats.unassigned})</span>
          </button>
        </div>

        {/* Right: Search, Energy Level Selector, Stage Filter, and Grouping Mode */}
        <div className="flex items-center flex-wrap gap-2">
          {/* Search */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400" />
            <input
              aria-label="Search assigned cards"
              type="text"
              placeholder="Search assigned cards..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8 pr-3 py-1 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 placeholder-stone-400 focus:outline-none focus:ring-1 focus:ring-indigo-500 w-36 sm:w-40"
            />
          </div>

          {/* Energy Filter Dropdown */}
          <select
            aria-label="Filter by energy"
            value={energyFilter}
            onChange={(e) => setEnergyFilter(e.target.value as EnergyLevel | 'all')}
            className={`px-2 py-1 text-xs rounded-lg border font-medium focus:outline-none focus:ring-1 focus:ring-indigo-500 ${
              energyFilter !== 'all'
                ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 font-semibold'
                : 'border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-800 dark:text-stone-200'
            }`}
            title="Filter cards by energy requirement (High Voltage, Coffee, Snack)"
          >
            <option value="all">All Energies ({cards.length})</option>
            <option value="high-voltage">High Voltage ({stats.allEnergies.highVoltage})</option>
            <option value="coffee">Coffee ({stats.allEnergies.coffee})</option>
            <option value="snack">Snack ({stats.allEnergies.snack})</option>
          </select>

          {/* Reset Energy Filter button if active */}
          {energyFilter !== 'all' && (
            <button
              onClick={() => setEnergyFilter('all')}
              className="p-1 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 rounded hover:bg-stone-200 dark:hover:bg-stone-800"
              title="Clear energy filter"
            >
              <X className="w-3 h-3" />
            </button>
          )}

          {/* Stage Filter */}
          <select
            aria-label="Filter by column"
            value={columnFilter}
            onChange={(e) => setColumnFilter(e.target.value)}
            className="px-2 py-1 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-800 dark:text-stone-200 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          >
            <option value="all">All Stages</option>
            {activeColumns.map((col) => (
              <option key={col.id} value={col.id}>
                {col.emoji} {col.title}
              </option>
            ))}
          </select>

          {/* Group Mode Toggle */}
          <div className="flex items-center bg-white dark:bg-stone-800 rounded-lg border border-stone-200 dark:border-stone-700 p-0.5">
            <button
              onClick={() => setGroupMode('by_partner')}
              className={`px-2 py-0.5 rounded text-[11px] font-semibold transition ${
                groupMode === 'by_partner'
                  ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-950 shadow-2xs'
                  : 'text-stone-600 dark:text-stone-400 hover:text-stone-900'
              }`}
              title="Group the list by who is assigned"
            >
              By Person
            </button>
            <button
              onClick={() => setGroupMode('by_stage')}
              className={`px-2 py-0.5 rounded text-[11px] font-semibold transition ${
                groupMode === 'by_stage'
                  ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-950 shadow-2xs'
                  : 'text-stone-600 dark:text-stone-400 hover:text-stone-900'
              }`}
              title="Group list by board column stage"
            >
              By Stage
            </button>
            <button
              onClick={() => setGroupMode('flat')}
              className={`px-2 py-0.5 rounded text-[11px] font-semibold transition ${
                groupMode === 'flat'
                  ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-950 shadow-2xs'
                  : 'text-stone-600 dark:text-stone-400 hover:text-stone-900'
              }`}
              title="Unified flat list"
            >
              Flat List
            </button>
          </div>
        </div>
      </div>

      {/* Main List Content */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6 pb-40">
        {filteredCards.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center text-stone-400">
            <Users className="w-12 h-12 stroke-[1.5] text-stone-300 dark:text-stone-700 mb-3" />
            <h3 className="text-base font-bold text-stone-700 dark:text-stone-300 mb-1">
              No Cards Match Filter
            </h3>
            <p className="text-xs text-stone-500 dark:text-stone-400 max-w-sm mb-4">
              {energyFilter !== 'all'
                ? `No cards found with energy "${ENERGY_CONFIG[energyFilter]?.label || energyFilter}".`
                : partnerFilter === 'unassigned'
                ? 'Every project has someone on it — no unassigned backlog.'
                : 'Try adjusting your partner filter, energy selector, stage, or search keyword.'}
            </p>
            {(partnerFilter !== 'all' || energyFilter !== 'all' || columnFilter !== 'all' || searchQuery) && (
              <button
                onClick={() => {
                  setPartnerFilter('all');
                  setEnergyFilter('all');
                  setColumnFilter('all');
                  setSearchQuery('');
                }}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-950 hover:opacity-90 shadow-xs"
              >
                Reset All Filters
              </button>
            )}
          </div>
        ) : groupMode === 'by_partner' ? (
          /* Render by Partner Sections */
          partnerSections
            .filter((section) => {
              if (partnerFilter === 'all') return section.cards.length > 0;
              return section.id === partnerFilter;
            })
            .map((section) => (
              <div
                key={section.id}
                className="bg-white dark:bg-stone-900 rounded-xl border border-stone-200 dark:border-stone-800 shadow-2xs"
              >
                {/* Section Header */}
                <div className="px-4 py-3 bg-stone-50/80 dark:bg-stone-800/40 border-b border-stone-200 dark:border-stone-800 flex flex-wrap items-center justify-between gap-2 rounded-t-xl">
                  <div className="flex items-center gap-2.5">
                    {section.avatarBadge}
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                          {section.title}
                        </h2>
                        <span className="text-xs font-bold px-2 py-0.2 rounded-full bg-stone-200 dark:bg-stone-700 text-stone-800 dark:text-stone-200">
                          {section.cards.length}
                        </span>
                      </div>
                      <p className="text-[11px] text-stone-500 dark:text-stone-400">
                        {section.description}
                      </p>
                    </div>
                  </div>

                  {/* Section Energy Badges */}
                  <div className="flex items-center gap-1.5">
                    <span
                      className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60"
                      title={`High Voltage: ${section.energies.highVoltage} cards`}
                    >
                      <Zap aria-hidden="true" className="w-3 h-3 shrink-0" />
                      <span>{section.energies.highVoltage}</span>
                      <span className="text-[10px] opacity-75 hidden sm:inline">focus</span>
                    </span>
                    <span
                      className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 border border-stone-200 dark:border-stone-700"
                      title={`Coffee: ${section.energies.coffee} cards`}
                    >
                      <Coffee aria-hidden="true" className="w-3 h-3 shrink-0" />
                      <span>{section.energies.coffee}</span>
                      <span className="text-[10px] opacity-75 hidden sm:inline">med</span>
                    </span>
                    <span
                      className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded bg-orange-50 dark:bg-orange-950/60 text-orange-800 dark:text-orange-300 border border-orange-200 dark:border-orange-800/60"
                      title={`Snack: ${section.energies.snack} cards`}
                    >
                      <Cookie aria-hidden="true" className="w-3 h-3 shrink-0" />
                      <span>{section.energies.snack}</span>
                      <span className="text-[10px] opacity-75 hidden sm:inline">quick</span>
                    </span>

                    {section.id === 'unassigned' && section.cards.length > 0 && (
                      <span className="text-xs text-amber-700 dark:text-amber-400 font-semibold flex items-center gap-1 ml-2">
                        <AlertCircle className="w-3.5 h-3.5" />
                        <span>Ready</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Section Cards List */}
                <div className="divide-y divide-stone-100 dark:divide-stone-800">
                  <TableHeaderRow />
                  {section.cards.map((card) => (
                    <CardRowItem
                      key={card.id}
                      card={card}
                      columns={activeColumns}
                      tagStyles={tagStyles}
                      partners={partners}
                      onOpenCard={onOpenCard}
                      onSetAssignment={handleSetAssignment}
                      onQuickAdvanceStage={handleQuickAdvanceStage}
                      isDropdownOpen={activeDropdownCardId === card.id}
                      onToggleDropdown={() =>
                        setActiveDropdownCardId(
                          activeDropdownCardId === card.id ? null : card.id
                        )
                      }
                    />
                  ))}
                </div>
              </div>
            ))
        ) : groupMode === 'by_stage' ? (
          /* Render by Stage / Column Sections */
          activeColumns.map((col) => {
            const colCards = filteredCards.filter((c) => c.columnId === col.id);
            if (colCards.length === 0) return null;
            const colEnergies = countEnergies(colCards);

            return (
              <div
                key={col.id}
                className="bg-white dark:bg-stone-900 rounded-xl border border-stone-200 dark:border-stone-800 shadow-2xs"
              >
                <div className="px-4 py-2.5 bg-stone-50 dark:bg-stone-800/40 border-b border-stone-200 dark:border-stone-800 flex flex-wrap items-center justify-between gap-2 rounded-t-xl">
                  <div className="flex items-center gap-2">
                    <span className="text-base">{col.emoji}</span>
                    <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                      {col.title}
                    </h3>
                    <span className="text-xs font-bold px-2 py-0.2 rounded-full bg-stone-200 dark:bg-stone-700 text-stone-800 dark:text-stone-200">
                      {colCards.length}
                    </span>
                    <span className="text-xs text-stone-400 dark:text-stone-500 hidden md:inline ml-2">
                      {col.description}
                    </span>
                  </div>

                  {/* Stage Energies */}
                  <div className="flex items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60">
                      <Zap aria-hidden="true" className="w-3 h-3 shrink-0" />{colEnergies.highVoltage}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 border border-stone-200 dark:border-stone-700">
                      <Coffee aria-hidden="true" className="w-3 h-3 shrink-0" />{colEnergies.coffee}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-orange-50 dark:bg-orange-950/60 text-orange-800 dark:text-orange-300 border border-orange-200 dark:border-orange-800/60">
                      <Cookie aria-hidden="true" className="w-3 h-3 shrink-0" />{colEnergies.snack}
                    </span>
                  </div>
                </div>

                <div className="divide-y divide-stone-100 dark:divide-stone-800">
                  <TableHeaderRow />
                  {colCards.map((card) => (
                    <CardRowItem
                      key={card.id}
                      card={card}
                      columns={activeColumns}
                      tagStyles={tagStyles}
                      partners={partners}
                      onOpenCard={onOpenCard}
                      onSetAssignment={handleSetAssignment}
                      onQuickAdvanceStage={handleQuickAdvanceStage}
                      isDropdownOpen={activeDropdownCardId === card.id}
                      onToggleDropdown={() =>
                        setActiveDropdownCardId(
                          activeDropdownCardId === card.id ? null : card.id
                        )
                      }
                    />
                  ))}
                </div>
              </div>
            );
          })
        ) : (
          /* Flat List */
          <div className="bg-white dark:bg-stone-900 rounded-xl border border-stone-200 dark:border-stone-800 shadow-2xs">
            <div className="px-4 py-2.5 bg-stone-50 dark:bg-stone-800/40 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between text-xs text-stone-500 font-semibold rounded-t-xl">
              <span>All Projects ({filteredCards.length})</span>
              <span>Sorted by Column Stage & Due Date</span>
            </div>
            <div className="divide-y divide-stone-100 dark:divide-stone-800">
              <TableHeaderRow />
              {filteredCards.map((card) => (
                <CardRowItem
                  key={card.id}
                  card={card}
                  columns={activeColumns}
                  tagStyles={tagStyles}
                  partners={partners}
                  onOpenCard={onOpenCard}
                  onSetAssignment={handleSetAssignment}
                  onQuickAdvanceStage={handleQuickAdvanceStage}
                  isDropdownOpen={activeDropdownCardId === card.id}
                  onToggleDropdown={() =>
                    setActiveDropdownCardId(
                      activeDropdownCardId === card.id ? null : card.id
                    )
                  }
                />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

// Aligned Table Header for Assignments List
const TableHeaderRow: React.FC = () => (
  <div className="hidden sm:flex items-center justify-between gap-3 sm:gap-4 px-3 sm:px-4 py-2 bg-stone-50/90 dark:bg-stone-800/40 border-b border-stone-200/80 dark:border-stone-800 text-[10px] font-bold uppercase tracking-wider text-stone-400 dark:text-stone-500 select-none">
    <div className="flex items-center gap-3 sm:gap-4 flex-1 min-w-0">
      <div className="sm:w-32 md:w-36 shrink-0">Stage</div>
      <div className="sm:w-24 md:w-28 shrink-0">Energy</div>
      <div className="flex-1 min-w-0">Project / Task</div>
    </div>
    <div className="flex items-center gap-2 sm:gap-3 shrink-0">
      <div className="sm:w-36 md:w-40 shrink-0">Assignee</div>
      <div className="w-16 shrink-0 text-right pr-1">Actions</div>
    </div>
  </div>
);

// Reusable List Row Component
interface CardRowItemProps {
  card: KanbanCard;
  columns: ColumnConfig[];
  tagStyles?: Record<string, { emoji?: string; colorKey?: string }>;
  partners: Partner[];
  onOpenCard: (card: KanbanCard) => void;
  onSetAssignment: (card: KanbanCard, assigneeIds: string[]) => void;
  onQuickAdvanceStage: (card: KanbanCard) => void;
  isDropdownOpen: boolean;
  onToggleDropdown: () => void;
}

const CardRowItem: React.FC<CardRowItemProps> = ({
  card,
  columns,
  tagStyles,
  partners,
  onOpenCard,
  onSetAssignment,
  onQuickAdvanceStage,
  isDropdownOpen,
  onToggleDropdown,
}) => {
  const col = columns.find((c) => c.id === card.columnId) || columns[0];
  const energyCfg = ENERGY_CONFIG[card.energy || 'coffee'];
  const buttonRef = React.useRef<HTMLButtonElement>(null);
  const [menuPosition, setMenuPosition] = React.useState<{ top: number; right: number } | null>(null);

  const handleToggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isDropdownOpen && buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect();
      const menuHeight = 220; // estimated height of dropdown menu
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;

      let calculatedTop: number;
      if (spaceBelow >= menuHeight) {
        // Plenty of room below
        calculatedTop = rect.bottom + 6;
      } else if (spaceAbove >= menuHeight) {
        // Plenty of room above
        calculatedTop = rect.top - menuHeight - 6;
      } else {
        // Tight on both sides: clamp safely within viewport
        calculatedTop = Math.max(16, Math.min(window.innerHeight - menuHeight - 16, rect.bottom + 6));
      }

      // Hard clamp: never allow top edge to be less than 16px from top of window
      calculatedTop = Math.max(16, calculatedTop);

      const right = Math.max(12, window.innerWidth - rect.right);
      setMenuPosition({ top: calculatedTop, right });
    }
    onToggleDropdown();
  };

  // Close dropdown on window scroll or resize so it stays anchored
  React.useEffect(() => {
    if (!isDropdownOpen) return;
    const handleClose = () => {
      onToggleDropdown();
    };
    window.addEventListener('scroll', handleClose, true);
    window.addEventListener('resize', handleClose);
    return () => {
      window.removeEventListener('scroll', handleClose, true);
      window.removeEventListener('resize', handleClose);
    };
  }, [isDropdownOpen, onToggleDropdown]);

  // Calculate assignees safely
  const assigneeIds = Array.isArray(card.assigneeIds)
    ? card.assigneeIds
    : card.assigneeId
    ? [card.assigneeId]
    : [];

  const assigned = assigneeIds.map((id) => partners.find((p) => p.id === id)).filter(Boolean) as Partner[];
  const isShared = assigned.length > 1;
  const soloPartner = assigned.length === 1 ? assigned[0] : null;
  const isUnassigned = assigneeIds.length === 0;

  // Subtask counts
  const subtasks = card.subtasks || [];
  const completedSubtasks = subtasks.filter((s) => s.completed).length;

  // Deadline status
  const deadlineInfo = card.dueDate
    ? formatDeadlineStatus(card.dueDate, card.dueTime)
    : null;

  return (
    <div className="p-3 sm:px-4 hover:bg-stone-50/80 dark:hover:bg-stone-800/40 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 group">
      {/* Left: Stage, Energy, Title & Meta */}
      <div className="flex items-start sm:items-center gap-3 sm:gap-4 flex-1 min-w-0">
        {/* Stage Badge */}
        <div className="sm:w-32 md:w-36 shrink-0 flex items-center">
          <span
            className="text-xs px-2 py-0.5 rounded-full font-medium whitespace-nowrap bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 border border-stone-200 dark:border-stone-700 flex items-center gap-1"
            title={`Current Stage: ${col.title}`}
          >
            <span>{col.emoji}</span>
            <span className="hidden md:inline truncate max-w-[90px]">{col.title}</span>
          </span>
        </div>

        {/* Energy Badge with Emoji & Label */}
        <div className="sm:w-24 md:w-28 shrink-0 flex items-center">
          <span
            className={`text-xs px-2 py-0.5 rounded-full font-medium border flex items-center gap-1 shrink-0 ${energyCfg.badgeBg} ${energyCfg.badgeText} ${energyCfg.borderColor}`}
            title={`Energy: ${energyCfg.label} (${energyCfg.sublabel})`}
          >
            <energyCfg.icon aria-hidden="true" className="w-3 h-3 shrink-0" />
            <span className="text-[11px] font-semibold">{energyCfg.label}</span>
          </span>
        </div>

        {/* Card Title & Tags */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <button
              onClick={() => onOpenCard(card)}
              className="text-xs sm:text-sm font-semibold text-stone-900 dark:text-stone-100 hover:text-indigo-600 dark:hover:text-indigo-400 text-left truncate transition-colors"
            >
              {card.title}
            </button>
          </div>

          <div className="flex items-center flex-wrap gap-1.5 mt-0.5">
            {/* Tags */}
            {card.categoryTags &&
              card.categoryTags.slice(0, 3).map((tag: string) => {
                const styleResult = getTagColor(tag, tagStyles);
                return (
                  <span
                    key={tag}
                    className={`text-[10px] px-1.5 py-0.2 rounded-md font-medium border ${styleResult.bg} ${styleResult.border}`}
                  >
                    <span className="mr-0.5">{styleResult.emoji}</span>
                    {styleResult.label}
                  </span>
                );
              })}

            {/* Subtasks Progress */}
            {subtasks.length > 0 && (
              <span className="inline-flex items-center gap-1 text-[10px] text-stone-500 dark:text-stone-400 font-medium px-1.5 py-0.2 rounded bg-stone-100 dark:bg-stone-800">
                <CheckSquare className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                <span>
                  {completedSubtasks}/{subtasks.length}
                </span>
              </span>
            )}

            {/* Deadline Pill */}
            {deadlineInfo && (
              <span
                className={`inline-flex items-center gap-1 text-[10px] px-1.5 py-0.2 rounded-md font-medium border ${deadlineInfo.badgeClass}`}
              >
                <Clock className="w-3 h-3" />
                <span>{deadlineInfo.label}</span>
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Right: Assignee Badge & Quick Interactive Switcher */}
      <div className="flex items-center gap-2 sm:gap-3 shrink-0 self-end sm:self-center">
        {/* Assignee Interactive Dropdown */}
        <div className="relative sm:w-36 md:w-40 shrink-0">
          <button
            ref={buttonRef}
            onClick={handleToggle}
            className={`w-full flex items-center justify-between sm:justify-start gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
              isShared
                ? 'bg-purple-50 dark:bg-purple-950/60 border-purple-200 dark:border-purple-800 text-purple-900 dark:text-purple-200'
                : soloPartner
                ? `${themeOf(soloPartner).optionActive}`
                : 'bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
            }`}
            title="Click to quickly reassign this card"
          >
            {assigned.length > 0 ? (
              <PartnerStack partners={assigned} />
            ) : (
              <span className="w-4 h-4 rounded-full bg-amber-500 text-white font-bold text-[10px] flex items-center justify-center">?</span>
            )}

            <span className="text-xs truncate">
              {isUnassigned ? 'Unassigned' : assigned.length === partners.length && partners.length > 1 ? 'Everyone' : assigned.map((p) => p.name).join(' & ')}
            </span>
            <ChevronDown className="w-3 h-3 opacity-60 ml-0.5 shrink-0" />
          </button>

          {/* Assignment Dropdown Menu (fixed position, clamped to the viewport) */}
          {isDropdownOpen && menuPosition && (
            <>
              {/* Invisible full-screen backdrop to catch outside clicks */}
              <div
                className="fixed inset-0 z-60"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleDropdown();
                }}
              />
              <div
                style={{
                  position: 'fixed',
                  top: `${menuPosition.top}px`,
                  right: `${menuPosition.right}px`,
                }}
                onClick={(e) => e.stopPropagation()}
                className="w-60 bg-white dark:bg-stone-900 rounded-xl shadow-2xl border border-stone-200 dark:border-stone-700 p-1.5 z-70 text-xs select-none"
              >
                <div className="flex items-center justify-between px-2.5 py-1 text-[10px] font-bold uppercase text-stone-400 dark:text-stone-500 tracking-wider">
                  <span>Quick Reassign</span>
                  <span className="text-[10px] font-normal lowercase opacity-70">tick one or more</span>
                </div>

                {/* Everyone on the board */}
                {partners.length > 1 && (
                  <button
                    onClick={() => {
                      onSetAssignment(card, partners.map((p) => p.id));
                      onToggleDropdown();
                    }}
                    className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-left transition-colors mb-0.5 ${
                      assigned.length === partners.length
                        ? 'bg-purple-100 dark:bg-purple-950/80 text-purple-900 dark:text-purple-200 font-bold border border-purple-200 dark:border-purple-800'
                        : 'hover:bg-purple-50 dark:hover:bg-purple-950/40 text-stone-700 dark:text-stone-300'
                    }`}
                  >
                    <PartnerStack partners={partners} size="md" />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-xs text-purple-900 dark:text-purple-200">Everyone</span>
                        {assigned.length === partners.length && <span className="text-[10px] font-bold text-purple-600 dark:text-purple-400">✓</span>}
                      </div>
                      <span className="text-[10px] text-stone-400 dark:text-stone-500 block leading-tight">Shared joint project</span>
                    </div>
                  </button>
                )}

                {/* Each person: tick to add or remove them */}
                {partners.map((p) => {
                  const on = assigneeIds.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      onClick={() => onSetAssignment(card, on ? assigneeIds.filter((id) => id !== p.id) : [...assigneeIds, p.id])}
                      className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left transition-colors mb-0.5 ${
                        on ? themeOf(p).optionActive : `${themeOf(p).option} text-stone-700 dark:text-stone-300`
                      }`}
                    >
                      <PartnerDot partner={p} size="md" />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-xs">
                            {p.name} ({p.role === 'admin' ? 'Admin' : 'Editor'})
                          </span>
                          {on && <span className="text-[10px] font-bold">✓</span>}
                        </div>
                        <span className="text-[10px] text-stone-400 dark:text-stone-500 block leading-tight">
                          {on ? 'Click to take them off' : 'Click to add them'}
                        </span>
                      </div>
                    </button>
                  );
                })}

                <div className="my-1 border-t border-stone-100 dark:border-stone-800" />

                {/* Unassigned */}
                <button
                  onClick={() => {
                    onSetAssignment(card, []);
                    onToggleDropdown();
                  }}
                  className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left transition-colors ${
                    isUnassigned
                      ? 'bg-amber-100 dark:bg-amber-950/80 text-amber-900 dark:text-amber-200 font-bold border border-amber-200 dark:border-amber-800'
                      : 'hover:bg-amber-50 dark:hover:bg-amber-950/40 text-stone-700 dark:text-stone-300'
                  }`}
                >
                  <span className="w-5 h-5 rounded-full bg-amber-500 text-white font-bold text-[10px] flex items-center justify-center shrink-0">?</span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-xs">Unassign Card</span>
                      {isUnassigned && <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400">✓</span>}
                    </div>
                    <span className="text-[10px] text-stone-400 dark:text-stone-500 block leading-tight">Move to backlog</span>
                  </div>
                </button>
              </div>
            </>
          )}
        </div>

        {/* Actions (Advance & Details) */}
        <div className="w-16 shrink-0 flex items-center justify-end gap-0.5">
          {card.columnId !== 'done' && (
            <button
              onClick={() => onQuickAdvanceStage(card)}
              className="p-1.5 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-lg transition-colors"
              title="Advance card to next board column"
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Open Details Button */}
          <button
            onClick={() => onOpenCard(card)}
            className="p-1.5 text-stone-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-lg transition-colors"
            title="Open full card details modal"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
