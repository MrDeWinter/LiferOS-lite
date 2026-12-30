import React from 'react';
import { UserProfile } from '../../../types';
import { ATTRIBUTES, attributeColor, levelOf } from '../../../lib/temple/attributes';
import { AttributeIcon } from '../../temple/AttributeIcon';

interface ProgressDashboardBlockProps {
  user: UserProfile;
}

// Same entity -> same color everywhere (dataviz skill's consistency rule):
// the Temple's attribute colours and icons (--attr-* in index.css), so
// "Strength" reads the same everywhere it appears.
// Embedded, live progression dashboard — pulls the real currentUser XP/stat
// state (the same data the Temple wing renders), so a document can carry a
// "how am I doing" snapshot inline rather than only linking out to Temple.
export const ProgressDashboardBlock: React.FC<ProgressDashboardBlockProps> = ({ user }) => {
  const xpPercent = Math.min(100, Math.round((user.currentXp / user.nextLevelXp) * 100));

  return (
    <div
      style={{
        margin: '0.75rem 0',
        padding: '1rem 1.15rem',
        background: 'var(--bg-card)',
        border: '1px solid var(--border-subtle)',
        borderRadius: 'var(--radius-md)'
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <span style={{ fontSize: '1.1rem' }}>{user.avatar}</span>
          <span style={{ fontSize: '0.875rem', fontWeight: 700 }}>{user.name}</span>
          <span style={{ fontSize: '0.6875rem', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>LVL {user.level}</span>
        </div>
        <span style={{ fontSize: '0.6875rem', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
          {user.currentXp} / {user.nextLevelXp} XP
        </span>
      </div>

      <div style={{ height: '4px', background: 'rgba(var(--overlay-rgb), 0.08)', borderRadius: '2px', overflow: 'hidden', marginBottom: '0.85rem' }}>
        <div style={{ width: `${xpPercent}%`, height: '100%', background: 'linear-gradient(90deg, #f59e0b, #00f0ff)' }} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '0.6rem' }}>
        {ATTRIBUTES.map(({ key, label }) => {
          // Each attribute's level, and the way to its next one.
          const level = levelOf(user.stats[key] ?? 0);
          return (
            <div key={key}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', marginBottom: '0.25rem', fontSize: '0.6875rem', color: 'var(--text-secondary)' }}>
                <AttributeIcon attribute={key} size={13} /> {label}
                <span style={{ marginLeft: 'auto', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>Lv {level.level}</span>
              </div>
              <div style={{ height: '4px', background: 'rgba(var(--overlay-rgb), 0.06)', borderRadius: '2px', overflow: 'hidden' }}>
                <div style={{ width: `${level.share * 100}%`, height: '100%', background: attributeColor(key) }} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
