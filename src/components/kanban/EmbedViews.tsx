import React, { useMemo, useState } from 'react';
import { Plus, ChevronLeft, ChevronRight, CalendarDays, CheckSquare } from 'lucide-react';
import type { ColumnConfig, KanbanCard, Partner } from '../../types/kanban';
import { ENERGY_CONFIG, formatDeadlineStatus } from '../../data/kanbanConstants';
import { useCountUp } from '../../lib/motion';
import { dateLocale, daysIntoWeek } from '../../lib/region';

/**
 * The compact views a Kanban board offers when it sits inside a document:
 * Overview, Board (compact cards), List, This week and People. They share the
 * full board's data and actions (KanbanStudioBoard), so dragging a card here
 * runs the same ready check as on the full board.
 */

export type EmbedView = 'overview' | 'board' | 'list' | 'week' | 'people';
export type EmbedSize = 'small' | 'medium' | 'large';

export const EMBED_HEIGHTS: Record<EmbedSize, number> = { small: 260, medium: 440, large: 680 };

/* Stage colours in a fixed order (never cycled by rank): the default columns
   have their own, custom columns take the extra hues in the order they appear. */
const STAGE_COLORS: Record<string, string> = {
  idea: 'var(--text-faint)',
  planning: 'var(--accent-cyan)',
  ready: 'var(--accent-primary)',
  inprogress: 'var(--accent-amber)',
  blocked: 'var(--accent-rose)',
  review: 'var(--accent-purple)',
  done: 'var(--accent-emerald)',
};
const EXTRA_STAGE_COLORS = ['#ff375f', '#30b0c7', '#a2845e', '#ac8e68', '#64d2ff'];

export function stageColor(columns: ColumnConfig[], columnId: string): string {
  if (STAGE_COLORS[columnId]) return STAGE_COLORS[columnId];
  const custom = columns.filter((c) => !STAGE_COLORS[c.id]);
  const i = custom.findIndex((c) => c.id === columnId);
  return EXTRA_STAGE_COLORS[(i < 0 ? 0 : i) % EXTRA_STAGE_COLORS.length];
}

const assigneeIds = (c: KanbanCard) => (Array.isArray(c.assigneeIds) ? c.assigneeIds : c.assigneeId ? [c.assigneeId] : []);
const FIVE_DAYS = 5 * 24 * 60 * 60 * 1000;
const isStuck = (c: KanbanCard) => c.columnId !== 'done' && Date.now() - new Date(c.movedToColumnAt).getTime() > FIVE_DAYS;
const hasDue = (c: KanbanCard) => Boolean(c.dueDate && c.dueDate.trim() && c.dueDate !== 'null' && c.dueDate !== 'none');

interface CommonProps {
  cards: KanbanCard[];
  columns: ColumnConfig[];
  partners: Partner[];
  viewersByCard: Record<string, Partner[]>;
  onOpenCard: (card: KanbanCard) => void;
}

// ---- A compact card ---------------------------------------------------------

const Faces: React.FC<{ ids: string[]; partners: Partner[]; size?: number }> = ({ ids, partners, size = 18 }) => (
  <span className="inline-flex items-center">
    {ids.slice(0, 3).map((id, i) => {
      const p = partners.find((x) => x.id === id);
      if (!p) return null;
      return (
        <span
          key={id}
          className="person-avatar"
          data-person={p.id}
          title={p.name}
          style={{ width: size, height: size, fontSize: size * 0.55, marginLeft: i ? -5 : 0, boxShadow: '0 0 0 1.5px var(--bg-card)' }}
        >
          {p.avatar}
        </span>
      );
    })}
  </span>
);

export const CompactCard: React.FC<{
  card: KanbanCard;
  partners: Partner[];
  viewers?: Partner[];
  onOpen: (card: KanbanCard) => void;
  onDragStart?: (e: React.DragEvent, cardId: string) => void;
  showStage?: { title: string; color: string };
  dense?: boolean;
}> = ({ card, partners, viewers = [], onOpen, onDragStart, showStage, dense }) => {
  const energy = ENERGY_CONFIG[card.energy] || ENERGY_CONFIG.coffee;
  const due = formatDeadlineStatus(card.dueDate, card.dueTime);
  const done = card.subtasks?.filter((s) => s.completed).length ?? 0;
  const total = card.subtasks?.length ?? 0;
  return (
    <div
      data-flip-id={card.id}
      draggable={Boolean(onDragStart)}
      onDragStart={onDragStart ? (e) => onDragStart(e, card.id) : undefined}
      onClick={() => onOpen(card)}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onOpen(card))}
      role="button"
      tabIndex={0}
      className={`group rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 hover:border-stone-300 dark:hover:border-stone-700 hover:shadow-sm transition-[border-color,box-shadow] cursor-pointer select-none ${dense ? 'px-2.5 py-2' : 'px-3 py-2.5'}`}
    >
      {showStage && (
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-stone-500 dark:text-stone-400 mb-1">
          <span className="w-1.5 h-1.5 rounded-full" style={{ background: showStage.color }} />
          {showStage.title}
        </div>
      )}
      <div className="flex items-start gap-1.5">
        <span className="inline-flex h-5 items-center shrink-0" title={`${energy.label} — ${energy.sublabel}`}>
          <energy.icon role="img" aria-label={energy.label} className={`w-3 h-3 ${energy.badgeText}`} />
        </span>
        <span className={`flex-1 font-medium text-stone-900 dark:text-stone-100 leading-5 line-clamp-2 ${dense ? 'text-[13px]' : 'text-[13px]'}`}>{card.title}</span>
      </div>
      {(due || total > 0 || assigneeIds(card).length > 0 || viewers.length > 0) && (
        <div className="mt-1.5 flex items-center gap-2 text-[11px] text-stone-500 dark:text-stone-400">
          {due && (
            <span
              className={`inline-flex items-center gap-1 ${due.isOverdue ? 'text-rose-600 dark:text-rose-400 font-semibold' : due.isToday || due.isSoon ? 'text-amber-700 dark:text-amber-400 font-medium' : ''}`}
              title={due.label}
            >
              <CalendarDays className="w-3 h-3" /> {due.formattedDate}
            </span>
          )}
          {total > 0 && (
            <span className="inline-flex items-center gap-1" title={`${done} of ${total} steps done`}>
              <CheckSquare className="w-3 h-3" /> {done}/{total}
            </span>
          )}
          <span className="ml-auto inline-flex items-center gap-1.5">
            {viewers.length > 0 && (
              <span className="card-viewers" title={`${viewers.map((v) => v.name).join(' and ')} ${viewers.length === 1 ? 'has' : 'have'} this card open`}>
                {viewers.map((v) => (
                  <span key={v.id} className="person-avatar" data-person={v.id}>{v.avatar}</span>
                ))}
              </span>
            )}
            <Faces ids={assigneeIds(card)} partners={partners} />
          </span>
        </div>
      )}
    </div>
  );
};

const Empty: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="h-full min-h-[120px] grid place-items-center text-center text-[13px] text-stone-400 dark:text-stone-500 px-6">{children}</div>
);

// ---- Overview -----------------------------------------------------------------

const Stat: React.FC<{ label: string; value: number; suffix?: string; tone?: string; hint: string }> = ({ label, value, suffix, tone, hint }) => {
  const shown = useCountUp(value);
  return (
    <div className="rounded-xl bg-stone-50 dark:bg-stone-800/60 px-3 py-2 min-w-0" title={hint}>
      <div className="text-[11px] text-stone-500 dark:text-stone-400 truncate">{label}</div>
      <div className="text-[19px] font-semibold tabular leading-tight" style={tone ? { color: tone } : undefined}>
        {shown}
        {suffix && <span className="text-[12px] font-medium text-stone-400 dark:text-stone-500 ml-0.5">{suffix}</span>}
      </div>
    </div>
  );
};

export const EmbedOverview: React.FC<CommonProps & { size: EmbedSize; onJumpToColumn: (columnId: string) => void }> = ({
  cards,
  columns,
  partners,
  viewersByCard,
  onOpenCard,
  size,
  onJumpToColumn,
}) => {
  const counts = columns.map((c) => ({ col: c, n: cards.filter((x) => x.columnId === c.id).length }));
  const total = cards.length;
  const doneN = cards.filter((c) => c.columnId === 'done').length;
  const active = cards.filter((c) => c.columnId !== 'idea' && c.columnId !== 'done').length;
  const stuck = cards.filter(isStuck).length;
  const weekEnd = Date.now() + 7 * 24 * 60 * 60 * 1000;
  const dueSoon = cards
    .filter((c) => c.columnId !== 'done' && hasDue(c))
    .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
  const dueThisWeek = dueSoon.filter((c) => new Date(`${c.dueDate}T23:59:00`).getTime() <= weekEnd).length;
  const upNext = cards.filter((c) => c.columnId === 'ready').sort((a, b) => a.order - b.order)[0];

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-4 gap-2">
        <Stat label="In motion" value={active} hint="Cards past the idea stage and not finished yet" />
        <Stat label="Finished" value={doneN} suffix={total ? `/ ${total}` : undefined} tone="var(--accent-emerald)" hint="Cards in the last column" />
        <Stat label="Due this week" value={dueThisWeek} tone={dueThisWeek ? 'var(--accent-amber)' : undefined} hint="Unfinished cards with a deadline in the next 7 days" />
        <Stat label="Stuck 5+ days" value={stuck} tone={stuck ? 'var(--accent-rose)' : undefined} hint="Unfinished cards that haven't moved for more than 5 days" />
      </div>

      {/* Where the work is: one bar, a segment per stage, sized by card count. */}
      <div>
        <div className="flex h-2.5 w-full gap-[2px] rounded-full overflow-hidden bg-stone-100 dark:bg-stone-800" role="img" aria-label={counts.map(({ col, n }) => `${col.title}: ${n}`).join(', ')}>
          {counts
            .filter(({ n }) => n > 0)
            .map(({ col, n }) => (
              <span key={col.id} title={`${col.title}: ${n} card${n === 1 ? '' : 's'}`} style={{ flexGrow: n, background: stageColor(columns, col.id), minWidth: 6 }} />
            ))}
        </div>
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
          {counts.map(({ col, n }) => (
            <button
              key={col.id}
              type="button"
              onClick={() => onJumpToColumn(col.id)}
              className="inline-flex items-center gap-1.5 text-[12px] text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-100 rounded"
              title={`Show ${col.title} on the board`}
            >
              <span className="w-2 h-2 rounded-full" style={{ background: stageColor(columns, col.id) }} />
              {col.title}
              <span className="tabular text-stone-400 dark:text-stone-500">{n}</span>
            </button>
          ))}
        </div>
      </div>

      {size !== 'small' && (
        <div className="grid grid-cols-2 gap-3">
          <section>
            <h4 className="text-[12px] font-semibold text-stone-500 dark:text-stone-400 mb-1.5">Up next</h4>
            {upNext ? (
              <CompactCard card={upNext} partners={partners} viewers={viewersByCard[upNext.id]} onOpen={onOpenCard} />
            ) : (
              <p className="text-[12px] text-stone-400 dark:text-stone-500">Nothing is waiting in Ready to Start.</p>
            )}
          </section>
          <section>
            <h4 className="text-[12px] font-semibold text-stone-500 dark:text-stone-400 mb-1.5">Coming up</h4>
            {dueSoon.length ? (
              <div className="flex flex-col gap-1.5">
                {dueSoon.slice(0, size === 'large' ? 5 : 3).map((c) => (
                  <CompactCard key={c.id} card={c} partners={partners} viewers={viewersByCard[c.id]} onOpen={onOpenCard} dense />
                ))}
              </div>
            ) : (
              <p className="text-[12px] text-stone-400 dark:text-stone-500">No deadlines set. Give a card a date to see it here.</p>
            )}
          </section>
        </div>
      )}
    </div>
  );
};

// ---- Compact board -------------------------------------------------------------

export const EmbedBoard: React.FC<
  CommonProps & {
    onDragStartCard: (e: React.DragEvent, cardId: string) => void;
    onDropCardOnColumn: (e: React.DragEvent, columnId: string) => void;
    onAddCard: (columnId: string) => void;
    highlightColumn?: string | null;
  }
> = ({ cards, columns, partners, viewersByCard, onOpenCard, onDragStartCard, onDropCardOnColumn, onAddCard, highlightColumn }) => {
  const [over, setOver] = useState<string | null>(null);
  return (
    <div className="flex gap-2.5 h-full overflow-x-auto board-scrollbar pb-1">
      {columns.map((col) => {
        const colCards = cards.filter((c) => c.columnId === col.id).sort((a, b) => a.order - b.order);
        const overLimit = col.wipLimit && colCards.length > col.wipLimit;
        return (
          <div
            key={col.id}
            data-column={col.id}
            onDragOver={(e) => {
              e.preventDefault();
              if (over !== col.id) setOver(col.id);
            }}
            onDragLeave={() => setOver((o) => (o === col.id ? null : o))}
            onDrop={(e) => {
              setOver(null);
              onDropCardOnColumn(e, col.id);
            }}
            className={`w-[228px] shrink-0 flex flex-col min-h-0 rounded-2xl border transition-colors ${
              over === col.id
                ? 'border-stone-400 dark:border-stone-500 bg-stone-100 dark:bg-stone-800/70'
                : highlightColumn === col.id
                ? 'border-stone-300 dark:border-stone-600 bg-stone-50 dark:bg-stone-900/70'
                : 'border-transparent bg-stone-50 dark:bg-stone-900/40'
            }`}
          >
            <div className="flex items-center gap-1.5 px-2.5 pt-2 pb-1.5">
              <span className="w-2 h-2 rounded-full shrink-0" style={{ background: stageColor(columns, col.id) }} />
              <span className="text-[13px] font-semibold text-stone-800 dark:text-stone-200 truncate" title={col.description}>
                {col.title}
              </span>
              <span className={`text-[11px] tabular ${overLimit ? 'text-rose-600 dark:text-rose-400 font-semibold' : 'text-stone-400 dark:text-stone-500'}`} title={col.wipLimit ? `Limit: ${col.wipLimit} at a time` : undefined}>
                {colCards.length}
                {col.wipLimit ? `/${col.wipLimit}` : ''}
              </span>
              <button
                type="button"
                onClick={() => onAddCard(col.id)}
                className="ml-auto w-6 h-6 grid place-items-center rounded-full text-stone-400 hover:text-stone-800 dark:hover:text-stone-100 hover:bg-stone-200/70 dark:hover:bg-stone-700/70"
                title={`Add a card to ${col.title}`}
                aria-label={`Add a card to ${col.title}`}
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto column-scrollbar px-2 pb-2 flex flex-col gap-1.5">
              {colCards.map((c) => (
                <CompactCard key={c.id} card={c} partners={partners} viewers={viewersByCard[c.id]} onOpen={onOpenCard} onDragStart={onDragStartCard} dense />
              ))}
              {colCards.length === 0 && <div className="text-[12px] text-stone-400 dark:text-stone-500 px-1 py-3 text-center">Drop a card here</div>}
            </div>
          </div>
        );
      })}
    </div>
  );
};

// ---- List ------------------------------------------------------------------------

export const EmbedList: React.FC<CommonProps> = ({ cards, columns, partners, viewersByCard, onOpenCard }) => {
  const order = new Map(columns.map((c, i) => [c.id, i]));
  const sorted = [...cards].sort((a, b) => (order.get(a.columnId) ?? 99) - (order.get(b.columnId) ?? 99) || a.order - b.order);
  if (!sorted.length) return <Empty>No cards to show.</Empty>;
  return (
    <div role="list" className="flex flex-col">
      {sorted.map((c) => {
        const col = columns.find((x) => x.id === c.columnId);
        const energy = ENERGY_CONFIG[c.energy] || ENERGY_CONFIG.coffee;
        const due = formatDeadlineStatus(c.dueDate, c.dueTime);
        const viewers = viewersByCard[c.id] || [];
        return (
          <div
            key={c.id}
            role="listitem"
            data-flip-id={c.id}
            tabIndex={0}
            onClick={() => onOpenCard(c)}
            onKeyDown={(e) => e.key === 'Enter' && onOpenCard(c)}
            className="flex items-center gap-3 px-2 py-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800/60 cursor-pointer border-b border-stone-100 dark:border-stone-800/70 last:border-b-0"
          >
            <span className="w-[128px] shrink-0 inline-flex items-center gap-1.5 text-[12px] text-stone-500 dark:text-stone-400 truncate">
              <span className="w-2 h-2 rounded-full shrink-0" style={{ background: stageColor(columns, c.columnId) }} />
              <span className="truncate">{col?.title ?? c.columnId}</span>
            </span>
            <span className="inline-flex shrink-0" title={energy.label}><energy.icon role="img" aria-label={energy.label} className={`w-3 h-3 ${energy.badgeText}`} /></span>
            <span className="flex-1 min-w-0 truncate text-[13px] font-medium text-stone-900 dark:text-stone-100">{c.title}</span>
            {due && (
              <span className={`text-[11px] shrink-0 ${due.isOverdue ? 'text-rose-600 dark:text-rose-400 font-semibold' : 'text-stone-500 dark:text-stone-400'}`} title={due.label}>
                {due.formattedDate}
              </span>
            )}
            {viewers.length > 0 && (
              <span className="card-viewers" title={`${viewers.map((v) => v.name).join(' and ')} ${viewers.length === 1 ? 'has' : 'have'} this card open`}>
                {viewers.map((v) => (
                  <span key={v.id} className="person-avatar" data-person={v.id}>{v.avatar}</span>
                ))}
              </span>
            )}
            <Faces ids={assigneeIds(c)} partners={partners} />
          </div>
        );
      })}
    </div>
  );
};

// ---- This week -------------------------------------------------------------------

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const EmbedWeek: React.FC<CommonProps> = ({ cards, partners, viewersByCard, onOpenCard }) => {
  const [offset, setOffset] = useState(0);
  const days = useMemo(() => {
    const now = new Date();
    const first = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysIntoWeek(now) + offset * 7);
    return Array.from({ length: 7 }, (_, i) => new Date(first.getFullYear(), first.getMonth(), first.getDate() + i));
  }, [offset]);
  const todayKey = dayKey(new Date());
  const unscheduled = cards.filter((c) => !hasDue(c) && c.columnId !== 'done').length;
  const range = `${days[0].toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' })} – ${days[6].toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' })}`;

  return (
    <div className="flex flex-col h-full gap-2">
      <div className="flex items-center gap-1.5">
        <button type="button" className="icon-btn" style={{ width: 26, height: 26 }} onClick={() => setOffset((o) => o - 1)} aria-label="Previous week">
          <ChevronLeft size={15} />
        </button>
        <button type="button" className="icon-btn" style={{ width: 26, height: 26 }} onClick={() => setOffset((o) => o + 1)} aria-label="Next week">
          <ChevronRight size={15} />
        </button>
        <span className="text-[13px] font-semibold text-stone-800 dark:text-stone-200">{offset === 0 ? 'This week' : range}</span>
        {offset === 0 && <span className="text-[12px] text-stone-400 dark:text-stone-500">{range}</span>}
        {offset !== 0 && (
          <button type="button" className="text-[12px] text-stone-500 hover:text-stone-900 dark:hover:text-stone-100 underline-offset-2 hover:underline" onClick={() => setOffset(0)}>
            Back to this week
          </button>
        )}
        <span className="ml-auto text-[12px] text-stone-400 dark:text-stone-500">
          {unscheduled} card{unscheduled === 1 ? '' : 's'} without a date
        </span>
      </div>
      <div className="grid grid-cols-7 gap-1.5 flex-1 min-h-0">
        {days.map((d) => {
          const key = dayKey(d);
          const dayCards = cards.filter((c) => c.dueDate === key);
          const isToday = key === todayKey;
          return (
            <div
              key={key}
              className={`flex flex-col min-h-0 rounded-xl border ${isToday ? 'border-amber-400/70 dark:border-amber-500/60 bg-amber-50/50 dark:bg-amber-950/20' : 'border-stone-200/80 dark:border-stone-800 bg-stone-50/60 dark:bg-stone-900/40'}`}
            >
              <div className="px-2 pt-1.5 pb-1 flex items-baseline gap-1">
                <span className={`text-[11px] font-semibold ${isToday ? 'text-amber-700 dark:text-amber-400' : 'text-stone-500 dark:text-stone-400'}`}>
                  {d.toLocaleDateString(dateLocale(), { weekday: 'short' })}
                </span>
                <span className={`text-[13px] font-semibold tabular ${isToday ? 'text-amber-700 dark:text-amber-400' : 'text-stone-800 dark:text-stone-200'}`}>{d.getDate()}</span>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto column-scrollbar px-1 pb-1 flex flex-col gap-1">
                {dayCards.map((c) => (
                  <CompactCard key={c.id} card={c} partners={partners} viewers={viewersByCard[c.id]} onOpen={onOpenCard} dense />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ---- People ------------------------------------------------------------------------

export const EmbedPeople: React.FC<CommonProps & { hereIds: string[]; onShowPerson: (id: string) => void }> = ({
  cards,
  columns,
  partners,
  viewersByCard,
  onOpenCard,
  hereIds,
  onShowPerson,
}) => {
  const open = cards.filter((c) => c.columnId !== 'done');
  const rows: { id: string; person?: Partner; cards: KanbanCard[] }[] = [
    ...partners.map((p) => ({ id: p.id, person: p, cards: open.filter((c) => assigneeIds(c).includes(p.id)) })),
    { id: '__none', cards: open.filter((c) => assigneeIds(c).length === 0) },
  ];
  return (
    <div className="flex flex-col gap-2">
      {rows.map((r) => (
        <div key={r.id} className="rounded-xl border border-stone-200/80 dark:border-stone-800 bg-stone-50/60 dark:bg-stone-900/40 px-3 py-2.5">
          <div className="flex items-center gap-2">
            {r.person ? (
              <span className="relative">
                <span className="person-avatar" data-person={r.person.id}>{r.person.avatar}</span>
                {hereIds.includes(r.person.id) && <span className="bp-live" style={{ ['--bp-ring' as string]: 'var(--bg-card)' }} />}
              </span>
            ) : (
              <span className="person-avatar" style={{ background: 'rgba(var(--overlay-rgb), 0.08)', color: 'var(--text-muted)' }}>?</span>
            )}
            <span className="text-[13px] font-semibold text-stone-900 dark:text-stone-100">{r.person ? r.person.name : 'Nobody yet'}</span>
            <span className="text-[12px] text-stone-400 dark:text-stone-500">
              {r.cards.length} open card{r.cards.length === 1 ? '' : 's'}
            </span>
            <span className="ml-auto flex items-center gap-2 text-[12px] text-stone-500 dark:text-stone-400">
              {(['high-voltage', 'coffee', 'snack'] as const).map((e) => {
                const n = r.cards.filter((c) => c.energy === e).length;
                const EnergyGlyph = ENERGY_CONFIG[e].icon;
                return n ? (
                  <span key={e} title={`${n} × ${ENERGY_CONFIG[e].label}`}>
                    <EnergyGlyph role="img" aria-label={ENERGY_CONFIG[e].label} className="inline w-3 h-3 mr-0.5 align-[-2px]" />{n}
                  </span>
                ) : null;
              })}
              {r.person && r.cards.length > 0 && (
                <button type="button" onClick={() => onShowPerson(r.person!.id)} className="text-stone-500 hover:text-stone-900 dark:hover:text-stone-100 hover:underline underline-offset-2">
                  Show on board
                </button>
              )}
            </span>
          </div>
          {r.cards.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {r.cards.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onOpenCard(c)}
                  className="inline-flex items-center gap-1.5 max-w-[260px] rounded-full border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-2 py-0.5 text-[12px] text-stone-700 dark:text-stone-200 hover:border-stone-400 dark:hover:border-stone-500"
                  title={`${columns.find((x) => x.id === c.columnId)?.title ?? ''}: ${c.title}`}
                >
                  <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: stageColor(columns, c.columnId) }} />
                  <span className="truncate">{c.title}</span>
                  {(viewersByCard[c.id] || []).length > 0 && <span className="w-1.5 h-1.5 rounded-full bg-[#30d158] shrink-0" title="Someone has this card open" />}
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
};
