import React, { useMemo, useState } from 'react';
import { AlertTriangle, ChevronRight } from 'lucide-react';
import { computeDashboard, RANGES, type BarItem, type RangeId } from '../../lib/crm/dashboard';
import { recordsInSpace, useCrmState } from '../../lib/crm/store';
import { formatMoney, formatMoneyCompact } from '../../lib/crm/format';
import { personName } from '../../lib/crm/display';
import { ChartCard, ColumnChart, HBarChart, LineChart, type LineSeries } from './DashboardCharts';
import { CloseDateReview } from './CloseDateCheck';
import { DASHBOARD_ICON } from './icons';
import { useCrm } from './CrmContext';

/**
 * Frappe CRM's dashboard: how much is in the pipeline, what's likely to close
 * and when, how leads turn into deals, why deals are lost and where leads come
 * from. One filter row drives every number on the page.
 */

const FUNNEL_COLORS = ['var(--chart-seq-1)', 'var(--chart-seq-2)', 'var(--chart-seq-3)', 'var(--chart-seq-4)'];
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Tile({ label, value, detail, tone, onClick }: { label: string; value: string; detail: string; tone?: 'attention'; onClick?: () => void }) {
  const body = (
    <>
      <span className="crm-dash__tile-label">{label}</span>
      <span className="crm-dash__tile-value">{value}</span>
      <span className="crm-dash__tile-detail" data-tone={tone}>
        {tone === 'attention' && <AlertTriangle size={12} aria-hidden="true" />}
        {detail}
        {onClick && <ChevronRight size={12} aria-hidden="true" className="crm-dash__tile-go" />}
      </span>
    </>
  );
  return onClick ? (
    <button type="button" className="crm-dash__tile" data-link="" onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className="crm-dash__tile">{body}</div>
  );
}

export const DashboardPage: React.FC = () => {
  const { personId, people, space, navigate } = useCrm();
  const crm = useCrmState();
  const [range, setRange] = useState<RangeId>('90d');
  const [who, setWho] = useState<'all' | 'me'>('all');
  const [reviewing, setReviewing] = useState(false);

  const data = useMemo(
    () =>
      computeDashboard({
        space,
        records: [...recordsInSpace(crm, personId, space.id, 'lead'), ...recordsInSpace(crm, personId, space.id, 'deal')],
        tasks: crm.tasks,
        range,
        ownerId: who === 'me' ? personId : null,
        nameOf: (id) => (people[id] ? personName(people, id) : 'Someone else'),
      }),
    [crm, personId, space, range, who, people],
  );

  const money = (amount: number) => formatMoney({ amount, currency: space.currency });
  const compact = (amount: number) => formatMoneyCompact({ amount, currency: space.currency });
  const period = RANGES.find((r) => r.id === range)!.label.toLowerCase();
  const inPeriod = range === 'all' ? 'so far' : `in the ${period}`;
  const closed = data.wonCount + data.lostCount;
  const firstLeads = data.funnel[0]?.value ?? 0;
  const pct = (n: number) => (firstLeads ? `${Math.round((n / firstLeads) * 100)}%` : '—');

  const trendSeries: LineSeries[] = [
    { key: 'leads', label: 'Leads', color: 'var(--chart-1)', values: data.trend.map((t) => t.leads) },
    { key: 'deals', label: 'Deals', color: 'var(--chart-2)', values: data.trend.map((t) => t.deals) },
    { key: 'won', label: 'Won', color: 'var(--chart-3)', values: data.trend.map((t) => t.won) },
  ];
  const weekly = range !== 'year' && range !== 'all';
  const sum = (items: BarItem[]) => items.reduce((total, item) => total + item.value, 0);

  return (
    <div className="crm-view crm-dash">
      <header className="crm-page-header">
        <nav className="crm-breadcrumbs" aria-label="Breadcrumb">
          <span className="crm-breadcrumbs__root" data-static="">
            <span aria-hidden="true">{DASHBOARD_ICON}</span>
            Dashboard
          </span>
          <span className="crm-breadcrumbs__count">Amounts in {space.currency}</span>
        </nav>
      </header>
      <div className="crm-toolbar">
        <div className="crm-toolbar__quick">
          <label className="crm-control crm-control--select">
            <select value={range} onChange={(e) => setRange(e.target.value as RangeId)} aria-label="Period">
              {RANGES.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
          <label className="crm-control crm-control--select">
            <select value={who} onChange={(e) => setWho(e.target.value as typeof who)} aria-label="Whose deals">
              <option value="all">Everyone</option>
              <option value="me">Just mine</option>
            </select>
          </label>
        </div>
      </div>

      <div className="crm-view__body crm-view__body--padded">
        <div className="crm-dash__top">
          <section className="crm-dash__hero" aria-label="Open pipeline">
            <span className="crm-dash__tile-label">Open pipeline right now</span>
            <span className="crm-dash__hero-value">{money(data.openPipeline)}</span>
            <span className="crm-dash__hero-detail">
              {plural(data.openDeals, 'open deal')}
              {data.openDeals > 0 && (
                <>
                  {' · '}about <strong>{money(data.expectedValue)}</strong> likely, based on each stage’s chance of closing
                </>
              )}
            </span>
          </section>
          <div className="crm-dash__tiles">
            <Tile label="New leads" value={String(data.newLeads)} detail={inPeriod} onClick={() => navigate({ page: 'list', type: 'lead' })} />
            <Tile label="Deals won" value={String(data.wonCount)} detail={data.wonCount ? `worth ${money(data.wonValue)}` : inPeriod} />
            <Tile label="Win rate" value={data.winRate === null ? '—' : `${data.winRate}%`} detail={closed ? `of ${plural(closed, 'closed deal')}` : `No deals closed ${inPeriod}`} />
            <Tile label="Average won deal" value={data.avgWonValue === null ? '—' : money(data.avgWonValue)} detail={inPeriod} />
            <Tile label="Time to close" value={data.avgDaysToClose === null ? '—' : plural(data.avgDaysToClose, 'day')} detail="on average, from new deal to won" />
            <Tile
              label="Overdue tasks"
              value={String(data.overdueTasks)}
              detail={data.overdueTasks ? 'Past their due date' : who === 'me' ? 'Nothing overdue for you' : 'Nothing overdue'}
              tone={data.overdueTasks ? 'attention' : undefined}
              onClick={() => navigate({ page: 'tasks' })}
            />
          </div>
        </div>

        <div className="crm-dash__grid">
          <ChartCard
            title="Pipeline by stage"
            subtitle="Open deals right now"
            empty={data.openDeals ? null : 'No open deals right now.'}
            table={{ columns: ['Stage', 'Deals', 'Value'], rows: data.byStage.map((s) => [s.label, String(s.count ?? 0), money(s.value)]) }}
            footnote={data.otherCurrencyDeals ? `${plural(data.otherCurrencyDeals, 'deal')} in other currencies ${data.otherCurrencyDeals === 1 ? 'isn’t' : 'aren’t'} counted in money totals.` : undefined}
          >
            <HBarChart items={data.byStage} valueLabel={(s) => compact(s.value)} tip={(s) => ({ title: s.label, lines: [plural(s.count ?? 0, 'deal'), money(s.value)] })} />
          </ChartCard>

          <ChartCard
            title="Expected to close"
            subtitle="Likely value by month, weighted by each stage’s chance of closing"
            empty={data.forecast.some((f) => f.count) ? null : 'No open deals are expected to close in the next 6 months. Give a deal an expected close date to see it here.'}
            table={{ columns: ['Month', 'Deals', 'If all close', 'Likely'], rows: data.forecast.map((f) => [f.label, String(f.count ?? 0), money(f.amount ?? 0), money(f.value)]) }}
            footnote={data.forecastUndated ? `${plural(data.forecastUndated, 'open deal')} ${data.forecastUndated === 1 ? 'has' : 'have'} no expected close date.` : undefined}
            notice={
              data.closeDatePassed > 0 && (
                <button type="button" className="crm-dash__notice" onClick={() => setReviewing(true)}>
                  <AlertTriangle size={13} aria-hidden="true" />
                  <span>
                    {plural(data.closeDatePassed, 'deal')} passed {data.closeDatePassed === 1 ? 'its' : 'their'} expected close date and {data.closeDatePassed === 1 ? 'isn’t' : 'aren’t'} counted here. Did{' '}
                    {data.closeDatePassed === 1 ? 'it' : 'they'} close?
                  </span>
                  <span className="crm-dash__notice-go">
                    Check <ChevronRight size={12} aria-hidden="true" />
                  </span>
                </button>
              )
            }
          >
            <ColumnChart
              items={data.forecast}
              axisLabel={compact}
              ariaLabel="Likely value by expected close month"
              tip={(f) => ({ title: f.label, lines: [`About ${money(f.value)} likely`, `${plural(f.count ?? 0, 'deal')} worth ${money(f.amount ?? 0)} if all close`] })}
            />
          </ChartCard>

          <ChartCard
            wide
            title="Activity over time"
            subtitle={`New leads, new deals and deals won, per ${weekly ? 'week' : 'month'}`}
            legend={[
              { label: 'Leads added', color: 'var(--chart-1)' },
              { label: 'Deals created', color: 'var(--chart-2)' },
              { label: 'Deals won', color: 'var(--chart-3)' },
            ]}
            empty={data.trend.some((t) => t.leads || t.deals || t.won) ? null : `Nothing was added or won ${inPeriod}.`}
            table={{
              columns: [weekly ? 'Week of' : 'Month', 'Leads added', 'Deals created', 'Deals won'],
              rows: data.trend.map((t) => [t.label, String(t.leads), String(t.deals), String(t.won)]),
            }}
          >
            <LineChart labels={data.trend.map((t) => t.label)} series={trendSeries} ariaLabel={`Leads added, deals created and deals won per ${weekly ? 'week' : 'month'}`} />
          </ChartCard>

          <ChartCard
            title="From lead to won deal"
            subtitle={`What happened to the leads added ${inPeriod}`}
            empty={firstLeads ? null : `No leads were added ${inPeriod}.`}
            table={{ columns: ['Step', 'Leads', 'Of new leads'], rows: data.funnel.map((f) => [f.label, String(f.value), pct(f.value)]) }}
          >
            <HBarChart
              items={data.funnel}
              colors={FUNNEL_COLORS}
              valueLabel={(f, i) => (i === 0 ? String(f.value) : `${f.value} · ${pct(f.value)}`)}
              tip={(f, i) => ({ title: f.label, lines: i === 0 ? [plural(f.value, 'lead')] : [plural(f.value, 'lead'), `${pct(f.value)} of new leads`] })}
            />
          </ChartCard>

          <ChartCard
            title="Where leads come from"
            subtitle={`Leads added ${inPeriod}`}
            empty={data.leadSources.length ? null : `No leads were added ${inPeriod}.`}
            table={{ columns: ['Source', 'Leads', 'Share'], rows: data.leadSources.map((s) => [s.label, String(s.value), `${Math.round((s.value / sum(data.leadSources)) * 100)}%`]) }}
          >
            <HBarChart
              items={data.leadSources}
              valueLabel={(s) => String(s.value)}
              tip={(s) => ({ title: s.label, lines: [plural(s.value, 'lead'), `${Math.round((s.value / sum(data.leadSources)) * 100)}% of new leads`] })}
            />
          </ChartCard>

          <ChartCard
            title="Why deals were lost"
            subtitle={`Deals lost ${inPeriod}`}
            empty={data.lostReasons.length ? null : `No deals were lost ${inPeriod}.`}
            table={{ columns: ['Reason', 'Deals', 'Value'], rows: data.lostReasons.map((r) => [r.label, String(r.value), money(r.amount ?? 0)]) }}
          >
            <HBarChart items={data.lostReasons} valueLabel={(r) => String(r.value)} tip={(r) => ({ title: r.label, lines: [plural(r.value, 'deal'), `${money(r.amount ?? 0)} lost`] })} />
          </ChartCard>

          <ChartCard
            title="Open deals by owner"
            subtitle="Who is carrying the pipeline right now"
            empty={data.byOwner.length ? null : 'No open deals right now.'}
            table={{ columns: ['Owner', 'Deals', 'Value'], rows: data.byOwner.map((o) => [o.label, String(o.count ?? 0), money(o.value)]) }}
          >
            <HBarChart items={data.byOwner} valueLabel={(o) => compact(o.value)} tip={(o) => ({ title: o.label, lines: [plural(o.count ?? 0, 'open deal'), money(o.value)] })} />
          </ChartCard>
        </div>
      </div>
      <CloseDateReview open={reviewing} onOpenChange={setReviewing} onlyFor={who === 'me' ? personId : undefined} />
    </div>
  );
};
