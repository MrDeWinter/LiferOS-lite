import React from 'react';
import { AlertTriangle, Download, Loader2, RefreshCw } from 'lucide-react';
import { partUsable, usePart, type PartName } from '../../lib/parts';
import './download.css';

const megabytes = (bytes: number) => `${Math.max(1, Math.round(bytes / (1024 * 1024)))} MB`;

/**
 * A wing that needs a part of the desktop app (The Business, Automation): until it's on this computer, what it is
 * and Set it up, with how far the download has come; once it's ready, the wing itself. An update waiting is offered
 * above the wing without getting in its way.
 */
export const PartGate: React.FC<{ name: PartName; icon: React.ReactNode; children: React.ReactNode }> = ({ name, icon, children }) => {
  const { part, install } = usePart(name);

  if (part === undefined) return <div className="hud-panel" style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>Opening…</div>;
  if (partUsable(part) && part?.state !== 'update') return <>{children}</>;

  if (part?.state === 'update') {
    return (
      <>
        <div className="part-update" role="status">
          <RefreshCw size={14} aria-hidden="true" />
          <span>A newer {part.label} is ready to download{part.size ? ` (${megabytes(part.size)})` : ''}. It stops for a minute while it’s put in.</span>
          <button type="button" className="btn-modern-secondary" onClick={() => void install()}>
            Update
          </button>
        </div>
        {children}
      </>
    );
  }

  const busy = part?.state === 'downloading' || part?.state === 'installing';
  const share = part?.size && part.received ? Math.min(1, part.received / part.size) : 0;
  return (
    <section className="desktop-only hud-panel" aria-labelledby={`part-${name}`}>
      <span className="desktop-only__icon" aria-hidden="true">
        {icon}
      </span>
      <h1 id={`part-${name}`} className="t-title2">
        Set up {part?.label ?? 'this part'}
      </h1>
      <p className="desktop-only__text">{part?.about}</p>
      {part?.state === 'unavailable' ? (
        <p className="desktop-only__note t-footnote">{part.message}</p>
      ) : busy ? (
        <div className="part-progress" aria-live="polite">
          <div className="part-progress__track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}>
            <div className="part-progress__fill" style={{ width: `${part?.state === 'installing' ? 100 : Math.round(share * 100)}%` }} />
          </div>
          <span className="t-footnote">
            {part?.state === 'installing' ? (
              <>
                <Loader2 size={12} className="spin" aria-hidden="true" /> Setting it up… LiferOS starts again by itself when it’s done.
              </>
            ) : (
              `Downloading… ${part?.received ? megabytes(part.received) : '0 MB'}${part?.size ? ` of ${megabytes(part.size)}` : ''}`
            )}
          </span>
        </div>
      ) : (
        <>
          <button type="button" className="btn-modern-primary" onClick={() => void install()}>
            <Download size={15} aria-hidden="true" />
            Set it up{part?.size ? ` (${megabytes(part.size)} download)` : ''}
          </button>
          {part?.state === 'failed' && (
            <p className="part-problem" role="alert">
              <AlertTriangle size={13} aria-hidden="true" /> {part.message}
            </p>
          )}
          <p className="desktop-only__note t-footnote">It’s downloaded once, then kept on this computer and updated with LiferOS.</p>
        </>
      )}
    </section>
  );
};
