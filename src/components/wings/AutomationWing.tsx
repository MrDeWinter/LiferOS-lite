import React from 'react';
import { Zap } from 'lucide-react';
import { ActivepiecesViewport, type AutomationPerson } from '../ActivepiecesViewport';
import type { ThemeMode } from '../../lib/theme';

/**
 * Automation — flows that connect LiferOS to your apps and services, built in
 * Activepieces (core/activepieces, MIT community edition). Its server runs
 * locally in the background (vite-plugins/activepieces.mjs). It replaced n8n,
 * whose licence can't ship in LiferOS's MIT release. Each person is signed in
 * to their own private automations automatically.
 */
export const AutomationWing: React.FC<{ theme: ThemeMode; person: AutomationPerson }> = ({ theme, person }) => (
  <div className="citadel-wing" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
    <div className="hud-panel" style={{ padding: '0.9rem 1.25rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem' }}>
      <div>
        <h2 style={{ fontSize: '1.2rem', fontWeight: 800, margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Zap color="var(--amber)" size={20} />
          Automation
        </h2>
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.8125rem', margin: '0.2rem 0 0' }}>
          Build flows that connect LiferOS to your apps: when something happens in one place, do something in another.
        </p>
      </div>
      <span className="hud-badge badge-amber">POWERED BY ACTIVEPIECES</span>
    </div>

    <div className="hud-panel" style={{ padding: 0, height: 'calc(100dvh - 230px)', minHeight: '560px', overflow: 'hidden' }}>
      <ActivepiecesViewport theme={theme} person={person} />
    </div>
  </div>
);
