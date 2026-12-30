import React from 'react';
import { OdinRaven } from '../OdinRaven';
import { GodsEyeViewport } from '../GodsEyeViewport';
import { NewsFeedPanel } from '../NewsFeedPanel';
import { ForecastPanel } from '../ForecastPanel';
import { FindFromClues } from '../odin/FindFromClues';
import type { Notebook } from '../../types';
import type { SourcePage } from '../../lib/osint/cases';

interface IntelligenceWingProps {
  /** The investigations (Pages) a search from clues can be saved to. */
  cases?: Notebook[];
  onSaveFinding?: (caseId: string, source: SourcePage, at: string) => void;
}

export const IntelligenceWing: React.FC<IntelligenceWingProps> = ({ cases = [], onSaveFinding }) => {
  return (
    <div className="citadel-wing" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {/* Header — same structure as the other wings (see CompanyWing). */}
      <div className="hud-panel" style={{ padding: '0.9rem 1.25rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
          <OdinRaven size={40} showCrest={false} />
          <div style={{ minWidth: 0 }}>
            <h2 style={{ fontSize: '1.2rem', fontWeight: 800, margin: 0 }}>Odin</h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.8125rem', margin: '0.2rem 0 0' }}>
              The live world: planes, ships, satellites, quakes and fires on a 3D globe, with the news and market forecasts beside it.
            </p>
          </div>
        </div>
        <span className="hud-badge badge-rose">POWERED BY GOD'S EYE VIEW</span>
      </div>

      {/* Main Grid: real God's Eye View globe + TimesFM Forecast */}
      <div style={{ display: 'grid', gridTemplateColumns: '1.8fr 1fr', gap: '1.25rem' }}>
        {/* Natively mounted God's Eye View instance */}
        <div className="hud-panel" style={{ height: 'calc(100dvh - 230px)', minHeight: '560px', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <GodsEyeViewport />
        </div>

        {/* Right column: real news feed (same data as the globe's World Events
            layer, takes the free height) stacked above the TimesFM forecast
            panel (sized to its content). This column is
            LiferOS's own React tree, not part of the Cesium-mounted app — when
            God's Eye View's own fullscreen is active it covers this column
            like everything else on the page, so it only shows in the
            embedded (non-fullscreen) view without needing extra logic for that. */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', height: 'calc(100dvh - 230px)', minHeight: '560px' }}>
          <FindFromClues cases={cases} onSave={(id, source, at) => onSaveFinding?.(id, source, at)} />
          <NewsFeedPanel />

          {/* Real TimesFM forecasts (skills/timesfm, runs locally) */}
          <ForecastPanel />
        </div>
      </div>
    </div>
  );
};
