import React, { useMemo, useState } from 'react';
import { RefreshCw, Table2, LineChart as LineChartIcon } from 'lucide-react';
import type { PersonId } from '../../types';
import { dateLocale } from '../../lib/region';
import { collectMetrics, metricsAskedAt, type MetricsOutcome } from '../../lib/social/metrics';
import { PROVIDERS } from '../../lib/social/providers';
import { PERIODS, audienceSeries, bestTimes, ENOUGH_POSTS, followerChange, postRows, postedIn, type Period } from '../../lib/social/reports';
import { headline } from '../../lib/social/rules';
import { useSocialData, useSocialDevice } from '../../lib/social/store';
import { SegmentedControl } from '../ui/SegmentedControl';
import { AccountAvatar, relativeText, whenText } from './parts';
import { Spot } from '../illustrations/Spot';

/**
 * Social → Reports: followers by day, how many posts went out, what people did with them, and when posts did best.
 * Every number is the network's, as of the last time LiferOS asked it while it was open (about every six hours; the
 * button asks now), so a day LiferOS wasn't open has no number of its own. Nothing is guessed.
 */

const SERIES_STYLES = [
  { color: 'var(--accent-blue)', dash: undefined },
  { color: 'var(--accent-amber)', dash: '7 4' },
  { color: 'var(--accent-emerald)', dash: '2 4' },
  { color: 'var(--accent-purple)', dash: '9 3 2 3' },
];

const W = 720;
const H = 230;
const PAD = { left: 52, right: 14, top: 14, bottom: 28 };

const FollowersChart: React.FC<{ days: string[]; series: ReturnType<typeof audienceSeries>['series']; names: Record<string, string>; format: (n: number) => string }> = ({ days, series, names, format }) => {
  const [focus, setFocus] = useState<number | null>(null);
  const values = series.flatMap((s) => s.values).filter((v): v is number => v !== null);
  if (!values.length) return null;
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const room = (max - min) * 0.12;
  min = Math.max(0, Math.floor(min - room));
  max = Math.ceil(max + room);
  const x = (i: number) => PAD.left + (days.length === 1 ? 0 : (i / (days.length - 1)) * (W - PAD.left - PAD.right));
  const y = (v: number) => PAD.top + (1 - (v - min) / (max - min)) * (H - PAD.top - PAD.bottom);
  const ticks = [0, 1, 2, 3].map((i) => Math.round(min + ((max - min) * i) / 3));
  const label = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' });
  const labelAt = [0, Math.floor((days.length - 1) / 2), days.length - 1];

  return (
    <div className="social-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Followers by day" onMouseLeave={() => setFocus(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} className="social-chart__grid" />
            <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end" className="social-chart__axis">
              {format(t)}
            </text>
          </g>
        ))}
        {labelAt.map((i) => (
          <text key={i} x={x(i)} y={H - 8} textAnchor={i === 0 ? 'start' : i === days.length - 1 ? 'end' : 'middle'} className="social-chart__axis">
            {label(days[i]!)}
          </text>
        ))}
        {series.map((s, k) => {
          const style = SERIES_STYLES[k % SERIES_STYLES.length]!;
          const points = s.values.map((v, i) => (v === null ? null : ([x(i), y(v)] as const)));
          const path = points.reduce((d, p, i) => (p ? `${d}${points[i - 1] ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}` : d), '');
          return (
            <g key={s.accountId}>
              <path d={path} fill="none" stroke={style.color} strokeWidth={2} strokeDasharray={style.dash} strokeLinejoin="round" strokeLinecap="round" />
              {points.map((p, i) => (p && s.measured[i] ? <circle key={i} cx={p[0]} cy={p[1]} r={3} fill={style.color} /> : null))}
            </g>
          );
        })}
        {focus !== null && <line x1={x(focus)} x2={x(focus)} y1={PAD.top} y2={H - PAD.bottom} className="social-chart__cursor" />}
        {/* One column per day, to hover or tab to. */}
        {days.map((day, i) => (
          <rect
            key={day}
            x={x(i) - (W - PAD.left - PAD.right) / Math.max(1, days.length - 1) / 2}
            width={(W - PAD.left - PAD.right) / Math.max(1, days.length - 1)}
            y={PAD.top}
            height={H - PAD.top - PAD.bottom}
            fill="transparent"
            tabIndex={0}
            aria-label={`${label(day)}: ${series.map((s) => `${names[s.accountId] ?? 'account'} ${s.values[i] === null ? 'no number' : format(s.values[i]!)}`).join(', ')}`}
            onMouseEnter={() => setFocus(i)}
            onFocus={() => setFocus(i)}
            onBlur={() => setFocus(null)}
          />
        ))}
      </svg>
      {focus !== null && (
        <div className="social-chart__tip" role="status" style={{ left: `${(x(focus) / W) * 100}%` }}>
          <strong>{label(days[focus]!)}</strong>
          {series.map((s, k) => (
            <span key={s.accountId}>
              <i style={{ background: SERIES_STYLES[k % SERIES_STYLES.length]!.color }} /> {names[s.accountId] ?? 'account'}: {s.values[focus] === null ? 'no number' : format(s.values[focus]!)}
            </span>
          ))}
        </div>
      )}
      {Math.max(...series.map((s) => s.measured.filter(Boolean).length)) < 2 && (
        <p className="social-note">A line needs a second day: LiferOS draws one once it has asked the networks on more than one day.</p>
      )}
      {series.length > 1 && (
        <ul className="social-chart__legend">
          {series.map((s, k) => (
            <li key={s.accountId}>
              <svg width="26" height="8" aria-hidden="true">
                <line x1="0" x2="26" y1="4" y2="4" stroke={SERIES_STYLES[k % SERIES_STYLES.length]!.color} strokeWidth="2" strokeDasharray={SERIES_STYLES[k % SERIES_STYLES.length]!.dash} />
              </svg>
              {names[s.accountId]}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export const ReportsView: React.FC<{ personId: PersonId }> = ({ personId }) => {
  const { audience, stats, posts } = useSocialData(personId);
  const { accounts } = useSocialDevice(personId);
  const [period, setPeriod] = useState<Period>(30);
  const [accountId, setAccountId] = useState('');
  const [asking, setAsking] = useState(false);
  const [outcome, setOutcome] = useState<MetricsOutcome | null>(null);
  const [table, setTable] = useState(false);
  const number = useMemo(() => new Intl.NumberFormat(dateLocale()), []);
  const format = (n: number) => number.format(n);

  const today = new Date();
  const shown = accountId ? accounts.filter((a) => a.id === accountId) : accounts;
  const names = Object.fromEntries(accounts.map((a) => [a.id, a.name]));
  const { days, series } = useMemo(() => audienceSeries(audience, shown.map((a) => a.id), period, today), [audience, shown.map((a) => a.id).join(), period]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = postRows(posts, stats, accounts, period, today, accountId || undefined);
  // 4 January 2026 is a Sunday: day 0 is Sunday, as Date.getDay() counts.
  const best = bestTimes(rows, (d) => new Date(2026, 0, 4 + d).toLocaleDateString(dateLocale(), { weekday: 'long' }));
  const changes = series.map((s) => followerChange(s.values));
  const totalNow = changes.reduce((n, c) => n + (c?.now ?? 0), 0);
  const totalChange = changes.reduce((n, c) => n + (c?.change ?? 0), 0);
  const haveFollowers = changes.some(Boolean);
  const totals = rows.reduce((t, r) => ({ likes: t.likes + r.stats.likes, reposts: t.reposts + r.stats.reposts, replies: t.replies + r.stats.replies }), { likes: 0, reposts: 0, replies: 0 });
  const asked = metricsAskedAt(personId);

  const ask = async () => {
    setAsking(true);
    setOutcome(await collectMetrics(personId));
    setAsking(false);
  };

  return (
    <div className="crm-view">
      <header className="crm-page-header">
        <nav className="crm-breadcrumbs" aria-label="Breadcrumb">
          <span className="crm-breadcrumbs__current">Reports</span>
        </nav>
        <div className="crm-page-header__actions">
          <SegmentedControl ariaLabel="Period" size="small" value={String(period) as '7' | '30' | '90'} onChange={(v) => setPeriod(Number(v) as Period)} options={PERIODS.map((p) => ({ value: String(p) as '7' | '30' | '90', label: `${p} days` }))} />
          {accounts.length > 1 && (
            <select className="crm-input crm-select" value={accountId} onChange={(e) => setAccountId(e.target.value)} aria-label="Account" style={{ width: 'auto', height: 30 }}>
              <option value="">All accounts</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} · {PROVIDERS[a.provider].name}
                </option>
              ))}
            </select>
          )}
          <button type="button" className="btn-modern-ghost" onClick={() => void ask()} disabled={asking || accounts.length === 0}>
            <RefreshCw size={13} className={asking ? 'mail-spin' : undefined} /> Ask the networks now
          </button>
        </div>
      </header>
      <div className="crm-view__body crm-view__body--padded social-scroll">
        {accounts.length === 0 ? (
          <div className="crm-empty">
            <Spot kind="connect" icon={LineChartIcon} />
            <strong>No accounts yet</strong>
            <p>Add an account in Accounts. Reports fill in once LiferOS has asked its network for its numbers.</p>
          </div>
        ) : (
          <div className="social-reports">
            <p className="social-note">
              {asked ? `Numbers are the networks’, as of ${relativeText(new Date(asked).toISOString())} (${whenText(new Date(asked).toISOString())}). ` : 'LiferOS hasn’t asked the networks yet. '}
              It asks about every six hours while it’s open, so a day it wasn’t open has no number of its own.
            </p>
            {outcome && (
              <p className="crm-banner social-inline-banner" data-tone={outcome.problems.length ? 'error' : 'info'} role="status">
                {outcome.asked ? `Asked ${outcome.asked} account${outcome.asked === 1 ? '' : 's'}.` : 'No account could be asked.'} {outcome.problems.map((p) => `${p.account}: ${p.message}`).join(' ')}
              </p>
            )}

            <div className="social-cards">
              <div className="social-card">
                <span>Followers</span>
                <strong>{haveFollowers ? format(totalNow) : '–'}</strong>
                <small data-tone={totalChange > 0 ? 'up' : totalChange < 0 ? 'down' : undefined}>{haveFollowers ? `${totalChange > 0 ? '+' : ''}${format(totalChange)} in ${period} days` : 'no number yet'}</small>
              </div>
              <div className="social-card">
                <span>Posts that went out</span>
                <strong>{format(postedIn(posts, period, today, accountId || undefined))}</strong>
                <small>in {period} days</small>
              </div>
              <div className="social-card">
                <span>Likes</span>
                <strong>{format(totals.likes)}</strong>
                <small>on {rows.length} post{rows.length === 1 ? '' : 's'} with numbers</small>
              </div>
              <div className="social-card">
                <span>Reposts and replies</span>
                <strong>{format(totals.reposts + totals.replies)}</strong>
                <small>
                  {format(totals.reposts)} reposts · {format(totals.replies)} replies
                </small>
              </div>
            </div>

            <section aria-labelledby="rep-followers">
              <div className="social-section-head">
                <h2 id="rep-followers">Followers</h2>
                <button type="button" className="btn-modern-ghost" onClick={() => setTable(!table)} aria-pressed={table}>
                  {table ? <LineChartIcon size={13} /> : <Table2 size={13} />} {table ? 'Chart' : 'Table'}
                </button>
              </div>
              {!haveFollowers ? (
                <p className="social-note">Nothing to draw yet. Press “Ask the networks now”.</p>
              ) : table ? (
                <div className="crm-table-wrap">
                  <table className="crm-table">
                    <thead>
                      <tr>
                        <th>Day</th>
                        {series.map((s) => (
                          <th key={s.accountId} data-numeric>
                            {names[s.accountId]}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {days.map((day, i) => (
                        <tr key={day}>
                          <td>{new Date(`${day}T12:00:00`).toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short' })}</td>
                          {series.map((s) => (
                            <td key={s.accountId} data-numeric>
                              {s.values[i] === null ? '–' : format(s.values[i]!)}
                              {s.values[i] !== null && !s.measured[i] ? '*' : ''}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="social-note">* Repeated from the last day LiferOS asked.</p>
                </div>
              ) : (
                <FollowersChart days={days} series={series} names={names} format={format} />
              )}
            </section>

            <section aria-labelledby="rep-posts">
              <div className="social-section-head">
                <h2 id="rep-posts">Your posts</h2>
              </div>
              {rows.length === 0 ? (
                <p className="social-note">No numbers for posts yet. Posts LiferOS made in the last {period} days get theirs the next time it asks the networks.</p>
              ) : (
                <div className="crm-table-wrap">
                  <table className="crm-table">
                    <thead>
                      <tr>
                        <th>Post</th>
                        <th>Account</th>
                        <th>When</th>
                        <th data-numeric>Likes</th>
                        <th data-numeric>Reposts</th>
                        <th data-numeric>Replies</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.slice(0, 10).map((r) => (
                        <tr key={r.stats.id}>
                          <td data-name>
                            <span className="social-clip">{headline(r.post, 90)}</span>
                          </td>
                          <td>{r.account ? <AccountAvatar account={r.account} size={20} /> : '–'}</td>
                          <td>{whenText(r.at)}</td>
                          <td data-numeric>{format(r.stats.likes)}</td>
                          <td data-numeric>{format(r.stats.reposts)}</td>
                          <td data-numeric>{format(r.stats.replies)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section aria-labelledby="rep-times">
              <div className="social-section-head">
                <h2 id="rep-times">When posts do best</h2>
              </div>
              {!best.enough ? (
                <p className="social-note">Once {ENOUGH_POSTS} posts have numbers, LiferOS tells you which days and times did best. Fewer than that would be chance.</p>
              ) : best.sentences.length === 0 ? (
                <p className="social-note">No day or time stands out from the rest yet.</p>
              ) : (
                <ul className="social-sentences">
                  {best.sentences.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              )}
              {best.enough && <p className="social-note">Likes, reposts and replies are counted together.</p>}
            </section>
          </div>
        )}
      </div>
    </div>
  );
};
