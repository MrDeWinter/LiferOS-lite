import React, { useState } from 'react';
import { BarChart3, Table2 } from 'lucide-react';
import { Sheet } from '../ui/Sheet';
import { SegmentedControl } from '../ui/SegmentedControl';
import { attributeColor, attributeOf, levelOf, type AttributeKey, type SubKey } from '../../lib/temple/attributes';
import { addDays } from '../../lib/temple/days';
import { lastDays, latestEntries, type DayPoint } from '../../lib/temple/derive';
import { DAY_FULL_XP, DAY_LIMIT_XP, xpBetween, type TempleDay } from '../../lib/temple/record';
import { AttributeIcon } from './AttributeIcon';
import { TipHost, XpChart, XpTable } from './TempleCharts';
import { LatestList } from './LatestPanel';
import { longDate, shortDate } from './format';

/**
 * One attribute up close: its level, its three parts (each with its own
 * level, what counts toward it, and the last 30 days), its XP day by day, and
 * what earned it lately.
 */
export const AttributeDetail: React.FC<{
  attribute: AttributeKey | null;
  onClose: () => void;
  xp: Record<AttributeKey, number>;
  subs: Record<SubKey, number>;
  days: Record<string, TempleDay>;
  today: string;
}> = ({ attribute, onClose, xp, subs, days, today }) => {
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const shown = attribute ?? 'vitality';
  const a = attributeOf(shown);
  const level = levelOf(xp[shown]);
  const lastMonth = xpBetween(days, addDays(today, -29), today);
  const points = lastDays(days, 28, today, shown);
  const nothing = points.every((p) => p.xp === 0);
  const label = (p: DayPoint) => shortDate(p.date);
  const title = (p: DayPoint) => longDate(p.date);
  const tone = attributeColor(shown);

  return (
    <Sheet
      open={attribute !== null}
      onClose={onClose}
      title={a.label}
      subtitle={a.about}
      width={760}
      className="temple-scope temple-sheet"
      headerExtra={
        <span className="temple-sheet__icon" style={{ '--attr': tone } as React.CSSProperties} aria-hidden="true">
          <AttributeIcon attribute={shown} size={18} />
        </span>
      }
    >
      <div className="temple-detail" style={{ '--attr': tone } as React.CSSProperties}>
        <div className="temple-detail__level">
          <div className="temple-detail__level-row">
            <span className="temple-detail__level-num">Level {level.level}</span>
            <span className="tabular">
              {level.into.toLocaleString()} / {level.need.toLocaleString()} XP to level {level.level + 1}
            </span>
          </div>
          <div className="temple-meter temple-meter--attr" role="progressbar" aria-label={`${a.label}: XP toward level ${level.level + 1}`} aria-valuemin={0} aria-valuemax={level.need} aria-valuenow={level.into}>
            <span style={{ width: `${level.share * 100}%` }} />
          </div>
          <p className="temple-detail__note">{xp[shown].toLocaleString()} XP in all. Each level needs a little more than the one before.</p>
        </div>

        <div className="temple-detail__subs">
          {a.subs.map((sub) => {
            const subLevel = levelOf(subs[sub.key]);
            return (
              <section key={sub.key} className="temple-sub" aria-label={sub.label}>
                <div className="temple-sub__head">
                  <span className="temple-sub__name">{sub.label}</span>
                  <span className="temple-sub__level">Lv {subLevel.level}</span>
                </div>
                <p className="temple-sub__about">{sub.about}</p>
                <div className="temple-meter temple-meter--attr" role="progressbar" aria-label={`${sub.label}: XP toward level ${subLevel.level + 1}`} aria-valuemin={0} aria-valuemax={subLevel.need} aria-valuenow={subLevel.into}>
                  <span style={{ width: `${subLevel.share * 100}%` }} />
                </div>
                <p className="temple-sub__month tabular">+{lastMonth[sub.key].toLocaleString()} XP in the last 30 days</p>
                <p className="temple-sub__counts">{sub.counts ? `Counts by itself: ${sub.counts}` : sub.later}</p>
              </section>
            );
          })}
        </div>

        <section className="temple-detail__chart" aria-label="XP each day">
          <header className="temple-panel__head">
            <div>
              <h3 className="temple-panel__title">XP each day</h3>
              <p className="temple-panel__sub">The last 4 weeks</p>
            </div>
            {!nothing && (
              <SegmentedControl
                size="small"
                ariaLabel={`Show ${a.label} XP as`}
                value={view}
                onChange={setView}
                options={[
                  { value: 'chart', label: <BarChart3 size={13} />, title: 'Chart' },
                  { value: 'table', label: <Table2 size={13} />, title: 'Table' },
                ]}
              />
            )}
          </header>
          <TipHost>
            {nothing ? (
              <p className="temple-empty">No {a.label} XP in the last 4 weeks yet.</p>
            ) : view === 'chart' ? (
              <XpChart points={points} label={label} title={title} ariaLabel={`${a.label} XP each day of the last 4 weeks`} tone={tone} height={180} />
            ) : (
              <XpTable points={points} label={title} />
            )}
          </TipHost>
        </section>

        <section aria-label="Latest">
          <header className="temple-panel__head">
            <div>
              <h3 className="temple-panel__title">Latest</h3>
              <p className="temple-panel__sub">
                Each part earns full XP up to {DAY_FULL_XP} a day, then half, up to {DAY_LIMIT_XP}.
              </p>
            </div>
          </header>
          <LatestList entries={latestEntries(days, 12, shown)} today={today} empty={`Nothing has earned ${a.label} XP yet.`} />
        </section>
      </div>
    </Sheet>
  );
};
