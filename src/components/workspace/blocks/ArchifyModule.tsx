import React from 'react';
import { GitBranch } from 'lucide-react';

export const ArchifyModule: React.FC = () => (
  <div
    style={{
      background: 'var(--bg-surface)',
      border: '1px solid var(--border-subtle)',
      borderRadius: 'var(--radius-lg)',
      padding: '1.25rem'
    }}
  >
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8125rem', fontWeight: 600, color: 'var(--accent-primary-text)' }}>
        <GitBranch size={15} /> Archify Verifiable Architecture Snapshot
      </div>
      <span className="badge-clean badge-indigo">tt-a1i/archify</span>
    </div>
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', justifyContent: 'center', padding: '1rem', background: 'rgba(var(--overlay-rgb), 0.04)', borderRadius: 'var(--radius-sm)' }}>
      <div style={{ padding: '0.5rem 0.85rem', background: 'var(--bg-card)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-sm)', boxShadow: 'var(--shadow-sm)', fontSize: '0.75rem', fontWeight: 600 }}>
        Frontend Shell
      </div>
      <span style={{ color: 'var(--text-muted)' }}>➔</span>
      <div style={{ padding: '0.5rem 0.85rem', background: 'var(--bg-card)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-sm)', boxShadow: 'var(--shadow-sm)', fontSize: '0.75rem', fontWeight: 600 }}>
        Activepieces + Paperclip
      </div>
      <span style={{ color: 'var(--text-muted)' }}>➔</span>
      <div style={{ padding: '0.5rem 0.85rem', background: 'var(--bg-card)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-sm)', boxShadow: 'var(--shadow-sm)', fontSize: '0.75rem', fontWeight: 600 }}>
        Odin & TimesFM
      </div>
    </div>
  </div>
);
