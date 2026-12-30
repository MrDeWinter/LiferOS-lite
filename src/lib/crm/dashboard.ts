import type { CrmRecord, CrmSpace, CrmTask, Deal, Lead, PersonId } from '../../types/crm';
import { localToday } from './closeDates';
import { dateLocale, daysIntoWeek } from '../region';

/**
 * The numbers behind the CRM dashboard (Frappe CRM's dashboard: pipeline,
 * what's likely to close, conversion, why deals are lost, where leads come
 * from, and how it all trends). One filter slice feeds every tile and chart,
 * so the numbers always agree.
 */

export type RangeId = '7d' | '30d' | '90d' | 'year' | 'all';

export const RANGES: { id: RangeId; label: string; days: number | null }[] = [
  { id: '7d', label: 'Last 7 days', days: 7 },
  { id: '30d', label: 'Last 30 days', days: 30 },
  { id: '90d', label: 'Last 90 days', days: 90 },
  { id: 'year', label: 'Last 12 months', days: 365 },
  { id: 'all', label: 'All time', days: null },
];

const DAY = 24 * 60 * 60 * 1000;

export interface BarItem {
  key: string;
  label: string;
  value: number;
  /** How many records make up the bar, when the bar is money. */
  count?: number;
  /** The money behind the bar, when the bar is a count (or the unweighted total). */
  amount?: number;
}

export interface TrendPoint {
  /** Bucket start (ISO date). */
  start: string;
  label: string;
  leads: number;
  deals: number;
  won: number;
}

export interface DashboardData {
  openPipeline: number;
  expectedValue: number;
  openDeals: number;
  newLeads: number;
  wonCount: number;
  wonValue: number;
  lostCount: number;
  /** 0–100, or null when nothing closed in the range. */
  winRate: number | null;
  avgWonValue: number | null;
  avgDaysToClose: number | null;
  overdueTasks: number;
  byStage: BarItem[];
  /** Open pipeline per deal owner. */
  byOwner: BarItem[];
  forecast: BarItem[];
  /** Deals left out of the forecast because they have no expected close date. */
  forecastUndated: number;
  /** Open deals whose expected close date has passed: left out until someone says whether they closed. */
  closeDatePassed: number;
  funnel: BarItem[];
  lostReasons: BarItem[];
  leadSources: BarItem[];
  trend: TrendPoint[];
  /** Deals in other currencies aren't added to money totals (no silent conversion). */
  otherCurrencyDeals: number;
}

interface Input {
  space: CrmSpace;
  records: CrmRecord[];
  tasks: CrmTask[];
  range: RangeId;
  /** Only records this person owns or is assigned to, or everyone's. */
  ownerId: PersonId | null;
  nameOf: (personId: PersonId) => string;
  today?: Date;
}

const monthLabel = (d: Date, today: Date) =>
  d.toLocaleDateString(dateLocale(), d.getFullYear() === today.getFullYear() ? { month: 'short' } : { month: 'short', year: 'numeric' });
const weekLabel = (d: Date) => d.toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' });

function groupCount<T>(items: T[], keyOf: (item: T) => string, valueOf: (item: T) => number = () => 1): Map<string, { value: number; count: number }> {
  const map = new Map<string, { value: number; count: number }>();
  for (const item of items) {
    const key = keyOf(item);
    const entry = map.get(key) ?? { value: 0, count: 0 };
    entry.value += valueOf(item);
    entry.count += 1;
    map.set(key, entry);
  }
  return map;
}

export function computeDashboard({ space, records, tasks, range, ownerId, nameOf, today = new Date() }: Input): DashboardData {
  const days = RANGES.find((r) => r.id === range)?.days ?? null;
  const from = days === null ? -Infinity : today.getTime() - days * DAY;
  const inRange = (iso: string | undefined) => {
    if (!iso) return false;
    const t = new Date(iso).getTime();
    return t >= from && t <= today.getTime() + DAY;
  };
  const mine = (r: CrmRecord) => !ownerId || r.ownerId === ownerId || r.assignedTo.includes(ownerId);
  const outcome = (deal: Deal) => space.statuses.deal.find((s) => s.id === deal.status)?.outcome ?? 'open';
  const probability = (deal: Deal) => deal.probability ?? space.statuses.deal.find((s) => s.id === deal.status)?.probability ?? 0;

  const leads = records.filter((r): r is Lead => r.type === 'lead' && mine(r));
  const allDeals = records.filter((r): r is Deal => r.type === 'deal' && mine(r));
  const deals = allDeals.filter((d) => !d.value || d.value.currency === space.currency);
  const amount = (d: Deal) => d.value?.amount ?? 0;

  const open = deals.filter((d) => outcome(d) === 'open');
  const won = deals.filter((d) => outcome(d) === 'won' && inRange(d.closedAt ?? d.updatedAt));
  const lost = deals.filter((d) => outcome(d) === 'lost' && inRange(d.closedAt ?? d.updatedAt));
  const newLeads = leads.filter((l) => inRange(l.createdAt));
  const closedCount = won.length + lost.length;
  const closeDays = won.map((d) => (new Date(d.closedAt ?? d.updatedAt).getTime() - new Date(d.createdAt).getTime()) / DAY).filter((n) => n >= 0);

  // Pipeline: every open stage, in pipeline order (empty stages too, so gaps show).
  const openStages = space.statuses.deal.filter((s) => s.outcome === 'open');
  const byStage = openStages.map((s) => {
    const inStage = open.filter((d) => d.status === s.id);
    return { key: s.id, label: s.label, value: inStage.reduce((sum, d) => sum + amount(d), 0), count: inStage.length };
  });

  const ownerMap = groupCount(open, (d) => d.ownerId, amount);
  const byOwner = [...ownerMap.entries()].map(([id, v]) => ({ key: id, label: nameOf(id), value: v.value, count: v.count })).sort((a, b) => b.value - a.value);

  // Forecast: open deals' weighted value by expected close month, this month and the next five.
  // Deals whose date has passed aren't guessed at; they wait for someone to say whether they closed.
  const todayIso = localToday(today);
  const passed = open.filter((d) => d.expectedCloseDate !== undefined && d.expectedCloseDate.slice(0, 10) < todayIso);
  const upcoming = open.filter((d) => !passed.includes(d));
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
  const forecast: BarItem[] = Array.from({ length: 6 }, (_, i) => {
    const start = new Date(monthStart.getFullYear(), monthStart.getMonth() + i, 1);
    const end = new Date(start.getFullYear(), start.getMonth() + 1, 1);
    const inMonth = upcoming.filter((d) => {
      if (!d.expectedCloseDate) return false;
      const t = new Date(`${d.expectedCloseDate.slice(0, 10)}T12:00:00`);
      return t >= start && t < end;
    });
    return {
      key: `${start.getFullYear()}-${start.getMonth() + 1}`,
      label: monthLabel(start, today),
      value: inMonth.reduce((sum, d) => sum + amount(d) * (probability(d) / 100), 0),
      count: inMonth.length,
      amount: inMonth.reduce((sum, d) => sum + amount(d), 0),
    };
  });

  // Funnel: follows this range's new leads, so each step is part of the one before.
  const dealById = new Map(allDeals.map((d) => [d.id, d]));
  const qualified = newLeads.filter((l) => l.convertedDealId || space.statuses.lead.find((s) => s.id === l.status)?.outcome === 'won');
  const becameDeals = newLeads.map((l) => (l.convertedDealId ? dealById.get(l.convertedDealId) : undefined)).filter((d): d is Deal => Boolean(d));
  const funnel: BarItem[] = [
    { key: 'leads', label: 'New leads', value: newLeads.length },
    { key: 'qualified', label: 'Qualified', value: qualified.length },
    { key: 'deals', label: 'Became deals', value: becameDeals.length },
    { key: 'won', label: 'Won', value: becameDeals.filter((d) => outcome(d) === 'won').length },
  ];

  const lostMap = groupCount(lost, (d) => d.lostReason || 'No reason given', amount);
  const lostReasons = [...lostMap.entries()].map(([label, v]) => ({ key: label, label, value: v.count, amount: v.value })).sort((a, b) => b.value - a.value);

  const sourceMap = groupCount(newLeads, (l) => l.source || 'Unknown');
  const leadSources = [...sourceMap.entries()].map(([label, v]) => ({ key: label, label, value: v.count })).sort((a, b) => b.value - a.value);

  // Trend: weekly for short ranges, monthly for long ones.
  const weekly = days !== null && days <= 90;
  const firstTime = days !== null ? from : Math.min(...[...leads, ...allDeals].map((r) => new Date(r.createdAt).getTime()), today.getTime());
  const buckets: { start: Date; end: Date }[] = [];
  if (weekly) {
    const start = new Date(firstTime);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - daysIntoWeek(start)); // the person's first day of the week
    for (let s = start; s.getTime() <= today.getTime(); s = new Date(s.getTime() + 7 * DAY)) buckets.push({ start: s, end: new Date(s.getTime() + 7 * DAY) });
  } else {
    const first = new Date(firstTime);
    for (let s = new Date(first.getFullYear(), first.getMonth(), 1); s.getTime() <= today.getTime(); s = new Date(s.getFullYear(), s.getMonth() + 1, 1)) {
      buckets.push({ start: s, end: new Date(s.getFullYear(), s.getMonth() + 1, 1) });
    }
  }
  const within = (iso: string | undefined, b: { start: Date; end: Date }) => {
    if (!iso) return false;
    const t = new Date(iso).getTime();
    return t >= b.start.getTime() && t < b.end.getTime();
  };
  const trend: TrendPoint[] = buckets.slice(-26).map((b) => ({
    start: b.start.toISOString().slice(0, 10),
    label: weekly ? weekLabel(b.start) : monthLabel(b.start, today),
    leads: leads.filter((l) => within(l.createdAt, b)).length,
    deals: allDeals.filter((d) => within(d.createdAt, b)).length,
    won: deals.filter((d) => outcome(d) === 'won' && within(d.closedAt ?? d.updatedAt, b)).length,
  }));

  const overdueTasks = tasks.filter(
    (t) => t.spaceId === space.id && (!ownerId || t.assigneeId === ownerId) && t.status !== 'done' && t.status !== 'canceled' && t.dueDate !== undefined && t.dueDate < todayIso,
  ).length;

  return {
    openPipeline: open.reduce((sum, d) => sum + amount(d), 0),
    expectedValue: open.reduce((sum, d) => sum + amount(d) * (probability(d) / 100), 0),
    openDeals: open.length,
    newLeads: newLeads.length,
    wonCount: won.length,
    wonValue: won.reduce((sum, d) => sum + amount(d), 0),
    lostCount: lost.length,
    winRate: closedCount ? Math.round((won.length / closedCount) * 100) : null,
    avgWonValue: won.length ? won.reduce((sum, d) => sum + amount(d), 0) / won.length : null,
    avgDaysToClose: closeDays.length ? Math.round(closeDays.reduce((a, b) => a + b, 0) / closeDays.length) : null,
    overdueTasks,
    byStage,
    byOwner,
    forecast,
    forecastUndated: open.filter((d) => !d.expectedCloseDate).length,
    closeDatePassed: passed.length,
    funnel,
    lostReasons,
    leadSources,
    trend,
    otherCurrencyDeals: allDeals.length - deals.length,
  };
}
