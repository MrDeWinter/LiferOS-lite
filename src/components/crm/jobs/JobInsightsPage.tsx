import React, { useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { RANGES, type RangeId } from '../../../lib/crm/dashboard';
import { recordsInSpace, useCrmState } from '../../../lib/crm/store';
import { computeJobInsights } from '../../../lib/jobs/insights';
import { jobProfileOf } from '../../../lib/jobs/jobSearch';
import { ChartCard, HBarChart, LineChart, type LineSeries } from '../DashboardCharts';
import { DASHBOARD_ICON } from '../icons';
import { useCrm } from '../CrmContext';

/**
 * Insights for a job search: how far applications get, how many hear back
 * and how fast, why they end, which sources work, and the skills employers
 * keep asking for. Drawn with the dashboard's charts and colours.
 */

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const waitText = (days: number) => (days === 0 ? 'the same day' : `within ${plural(days, 'day')}`);

function Tile({ label, value, detail, onClick }: { label: string; value: string; detail: string; onClick?: () => void }) {
  const body = (
    <>
      <span className="crm-dash__tile-label">{label}</span>
      <span className="crm-dash__tile-value">{value}</span>
      <span className="crm-dash__tile-detail">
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

export const JobInsightsPage: React.FC = () => {
  const { personId, space, navigate } = useCrm();
  const crm = useCrmState();
  const [range, setRange] = useState<RangeId>('90d');
  const period = RANGES.find((r) => r.id === range)!.label.toLowerCase();
  const inPeriod = range === 'all' ? 'so far' : `in the ${period}`;

  const data = useMemo(
    () =>
      computeJobInsights({
        space,
        applications: recordsInSpace(crm, personId, space.id, 'application'),
        activities: crm.activities.filter((a) => a.spaceId === space.id && a.recordType === 'application'),
        profile: jobProfileOf(space),
        range,
      }),
    [crm, personId, space, range],
  );

  const first = data.funnel[0]?.value ?? 0;
  const pct = (n: number) => (first ? `${Math.round((n / first) * 100)}%` : '—');
  const series: LineSeries[] = [
    { key: 'saved', label: 'Saved', color: 'var(--chart-1)', values: data.trend.map((t) => t.leads) },
    { key: 'applied', label: 'Applied', color: 'var(--chart-2)', values: data.trend.map((t) => t.deals) },
    { key: 'interviews', label: 'Interviews', color: 'var(--chart-3)', values: data.trend.map((t) => t.won) },
  ];
  const weekly = range !== 'year' && range !== 'all';

  return (
    <div className="crm-view crm-dash">
      <header className="crm-page-header">
        <nav className="crm-breadcrumbs" aria-label="Breadcrumb">
          <span className="crm-breadcrumbs__root" data-static="">
            <span aria-hidden="true">{DASHBOARD_ICON}</span>
            Insights
          </span>
          <span className="crm-breadcrumbs__count">Your job search, {inPeriod}</span>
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
        </div>
      </div>

      <div className="crm-view__body crm-view__body--padded">
        <div className="crm-dash__top">
          <section className="crm-dash__hero" aria-label="Applications sent">
            <span className="crm-dash__tile-label">Applications sent {inPeriod}</span>
            <span className="crm-dash__hero-value">{data.applied}</span>
            <span className="crm-dash__hero-detail">
              {data.replyRate === null ? (
                'Nothing sent yet. Applications count from the day you mark them Applied.'
              ) : (
                <>
                  <strong>{data.replyRate}%</strong> heard back{data.typicalWait !== null && <>, usually <strong>{waitText(data.typicalWait)}</strong></>}
                </>
              )}
            </span>
          </section>
          <div className="crm-dash__tiles">
            <Tile label="Heard back" value={String(data.heardBack)} detail={`of ${plural(data.applied, 'application')}`} />
            <Tile label="Interviewed" value={String(data.interviewed)} detail={inPeriod} />
            <Tile label="Offers" value={String(data.offers)} detail={inPeriod} />
            <Tile label="Still open" value={String(data.openNow)} detail="applications in progress" onClick={() => navigate({ page: 'list', type: 'application' })} />
            <Tile label="Interviews coming up" value={String(data.upcomingInterviews)} detail="in the next two weeks" onClick={() => navigate({ page: 'tasks' })} />
            <Tile label="Typical wait" value={data.typicalWait === null ? '—' : data.typicalWait === 0 ? 'Same day' : plural(data.typicalWait, 'day')} detail="from applying to a first answer" />
          </div>
        </div>

        <div className="crm-dash__grid">
          <ChartCard
            title="How far your applications got"
            subtitle={`Applications sent ${inPeriod}`}
            empty={first ? null : `No applications were sent ${inPeriod}.`}
            table={{ columns: ['Step', 'Applications', 'Of those sent'], rows: data.funnel.map((f) => [f.label, String(f.value), pct(f.value)]) }}
          >
            <HBarChart
              items={data.funnel}
              valueLabel={(f, i) => (i === 0 ? String(f.value) : `${f.value} · ${pct(f.value)}`)}
              tip={(f, i) => ({ title: f.label, lines: i === 0 ? [plural(f.value, 'application')] : [plural(f.value, 'application'), `${pct(f.value)} of those sent`] })}
            />
          </ChartCard>

          <ChartCard
            title="Why applications ended"
            subtitle={`Closed ${inPeriod}`}
            empty={data.endReasons.length ? null : `No applications ended ${inPeriod}.`}
            table={{ columns: ['Reason', 'Applications'], rows: data.endReasons.map((r) => [r.label, String(r.value)]) }}
          >
            <HBarChart items={data.endReasons} valueLabel={(r) => String(r.value)} tip={(r) => ({ title: r.label, lines: [plural(r.value, 'application')] })} />
          </ChartCard>

          <ChartCard
            wide
            title="Your search over time"
            subtitle={`Jobs saved, applications sent and interviews, per ${weekly ? 'week' : 'month'}`}
            legend={[
              { label: 'Jobs saved', color: 'var(--chart-1)' },
              { label: 'Applications sent', color: 'var(--chart-2)' },
              { label: 'Interviews', color: 'var(--chart-3)' },
            ]}
            empty={data.trend.some((t) => t.leads || t.deals || t.won) ? null : `Nothing happened ${inPeriod} yet.`}
            table={{ columns: [weekly ? 'Week of' : 'Month', 'Jobs saved', 'Applications sent', 'Interviews'], rows: data.trend.map((t) => [t.label, String(t.leads), String(t.deals), String(t.won)]) }}
          >
            <LineChart labels={data.trend.map((t) => t.label)} series={series} ariaLabel={`Jobs saved, applications sent and interviews per ${weekly ? 'week' : 'month'}`} />
          </ChartCard>

          <ChartCard
            title="Where your applications came from"
            subtitle="How many were sent from each source, and how many reached an interview"
            empty={data.sources.length ? null : `No applications were sent ${inPeriod}.`}
            table={{ columns: ['Source', 'Sent', 'Interviewed'], rows: data.sources.map((s) => [s.label, String(s.value), String(s.count ?? 0)]) }}
          >
            <HBarChart
              items={data.sources}
              valueLabel={(s) => `${s.value} · ${s.count ?? 0} interviewed`}
              tip={(s) => ({ title: s.label, lines: [`${plural(s.value, 'application')} sent`, `${s.count ?? 0} reached an interview`] })}
            />
          </ChartCard>

          <ChartCard
            title="Skills employers keep asking for"
            subtitle="Asked for by the jobs you saved, but not on your profile"
            empty={data.missingSkills.length ? null : 'Nothing stands out yet: the jobs you saved mostly ask for skills you’ve listed.'}
            table={{ columns: ['Skill', 'Jobs asking for it'], rows: data.missingSkills.map((s) => [s.label, String(s.value)]) }}
            footnote="If you have one of these, add it to your profile. If not, it may be worth learning."
          >
            <HBarChart items={data.missingSkills} valueLabel={(s) => String(s.value)} tip={(s) => ({ title: s.label, lines: [`Asked for by ${plural(s.value, 'job')} you saved`] })} />
          </ChartCard>
        </div>
      </div>
    </div>
  );
};
