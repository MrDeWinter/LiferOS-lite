import React from 'react';
import { Sparkles } from 'lucide-react';
import type { LatestEntry } from '../../lib/temple/derive';
import { attributeColor } from '../../lib/temple/attributes';
import { AttributeIcon } from './AttributeIcon';
import { dayWords } from './format';
import { entryTime } from '../../lib/temple/entryTime';

/** What earned XP lately, newest first: so every XP can be traced to what earned it. */
export const LatestList: React.FC<{ entries: LatestEntry[]; today: string; empty: string }> = ({ entries, today, empty }) =>
  entries.length === 0 ? (
    <p className="temple-empty">{empty}</p>
  ) : (
    <ul className="temple-latest">
      {entries.map(({ key, day, entry, xp, attribute }) => (
        <li key={`${day}:${key}`} className="temple-latest__item" style={attribute ? ({ '--attr': attributeColor(attribute) } as React.CSSProperties) : undefined}>
          <span className="temple-latest__icon">{attribute ? <AttributeIcon attribute={attribute} size={14} /> : <Sparkles size={14} aria-hidden="true" />}</span>
          <span className="temple-latest__text">
            <span className="temple-latest__label">{entry.label}</span>
            <span className="temple-latest__when">
              {[dayWords(day, today), entryTime(entry, day), entry.by ? `recorded by ${entry.by}` : ''].filter(Boolean).join(' · ')}
            </span>
          </span>
          <span className="temple-latest__xp tabular">+{xp.toLocaleString()} XP</span>
        </li>
      ))}
    </ul>
  );

export const LatestPanel: React.FC<{ entries: LatestEntry[]; today: string }> = ({ entries, today }) => (
  <section className="temple-glass temple-panel" aria-labelledby="temple-latest-title">
    <header className="temple-panel__head">
      <div>
        <h3 id="temple-latest-title" className="temple-panel__title">
          Latest XP
        </h3>
        <p className="temple-panel__sub">What earned it</p>
      </div>
    </header>
    <LatestList entries={entries} today={today} empty="Finished cards, CRM stages, reading and learning apps, words you write, quests and habits all show up here." />
  </section>
);
