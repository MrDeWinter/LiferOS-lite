import React from 'react';
import { Building2 } from 'lucide-react';
import { PaperclipViewport } from '../PaperclipViewport';
import type { ThemeMode } from '../../lib/theme';

/**
 * The Company — LiferOS's AI workforce, run by Paperclip (core/paperclip):
 * org chart, agents, tasks, budgets, approvals and routines. The board below
 * is Paperclip's real app mounted natively in this wing (no iframe); its
 * server runs locally in the background (vite-plugins/paperclip.mjs).
 */
export const CompanyWing: React.FC<{ theme: ThemeMode }> = ({ theme }) => (
  <div className="citadel-wing" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
    <div className="hud-panel" style={{ padding: '0.9rem 1.25rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem' }}>
      <div>
        <h2 style={{ fontSize: '1.2rem', fontWeight: 800, margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Building2 color="var(--violet)" size={20} />
          The Company
        </h2>
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.8125rem', margin: '0.2rem 0 0' }}>
          Your AI workforce: hire agents, give them goals and tasks, set budgets, and approve what they do.
        </p>
      </div>
      <span className="hud-badge badge-violet">POWERED BY PAPERCLIP</span>
    </div>

    <div className="hud-panel" style={{ padding: 0, height: 'calc(100dvh - 230px)', minHeight: '560px', overflow: 'hidden' }}>
      <PaperclipViewport theme={theme} />
    </div>
  </div>
);
