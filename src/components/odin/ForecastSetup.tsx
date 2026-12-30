import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, Loader2, RefreshCw, TriangleAlert } from 'lucide-react';

/**
 * Odin's price forecasts run a model (Google's TimesFM) on this computer. It needs PyTorch and its own packages, about
 * 2 GB, which the desktop app sets up itself the first time: its own copy of LiferOS's Python in LiferOS's data
 * folder, so an update never takes it away (vite-plugins/forecasting). This is the card that says where it stands and
 * starts it; Odin's forecast panel and Settings → Odin both show it.
 */

export interface ForecastStatus {
  state: 'ready' | 'missing' | 'installing' | 'failed' | 'unavailable';
  by?: string;
  note?: string;
  error?: string;
  step?: string;
  detail?: string;
  steps?: { id: string; label: string }[];
}

async function ask(action: 'status' | 'install'): Promise<ForecastStatus> {
  try {
    const res = await fetch(`/api/liferos/forecast/${action}`, { method: 'POST' });
    // The website has no such address: forecasting is the desktop app's.
    if (res.status === 404) return { state: 'unavailable', note: 'Forecasting runs in the LiferOS desktop app.' };
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as ForecastStatus;
  } catch {
    return { state: 'unavailable', note: 'LiferOS couldn’t be asked just now.' };
  }
}

/** Where forecasting stands, asked again every two seconds while it is being set up. */
export function useForecastStatus(): { status: ForecastStatus | null; install: () => void; refresh: () => void } {
  const [status, setStatus] = useState<ForecastStatus | null>(null);
  const alive = useRef(true);
  const refresh = useCallback(() => void ask('status').then((s) => alive.current && setStatus(s)), []);
  useEffect(() => {
    alive.current = true;
    refresh();
    return () => {
      alive.current = false;
    };
  }, [refresh]);
  useEffect(() => {
    if (status?.state !== 'installing') return;
    const timer = window.setInterval(refresh, 2000);
    return () => window.clearInterval(timer);
  }, [status?.state, refresh]);
  const install = useCallback(() => void ask('install').then((s) => alive.current && setStatus(s)), []);
  return { status, install, refresh };
}

export const ForecastSetupCard: React.FC<{ status: ForecastStatus; install: () => void; compact?: boolean }> = ({ status, install, compact }) => {
  const at = status.steps?.findIndex((s) => s.id === status.step) ?? -1;
  return (
    <div className="forecast-setup" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: compact ? '0.75rem' : '0.8125rem', lineHeight: 1.45 }}>
      {status.state === 'ready' && (
        <p style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem', color: 'var(--emerald)' }}>
          <CheckCircle2 size={14} /> Forecasting is set up{status.by ? ` (${status.by})` : ''}.
        </p>
      )}
      {status.state === 'unavailable' && <p style={{ margin: 0, color: 'var(--text-muted)' }}>{status.note}</p>}
      {(status.state === 'missing' || status.state === 'failed') && (
        <>
          <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
            The forecasts need a model that runs on this computer. LiferOS sets it up once: about 2 GB of downloads (PyTorch and TimesFM, then the model’s own 800 MB with the first forecast) and a few minutes. You can keep using LiferOS while it works.
          </p>
          {status.state === 'failed' && (
            <p style={{ margin: 0, color: 'var(--amber)', display: 'flex', gap: '0.4rem', whiteSpace: 'pre-wrap' }} role="alert">
              <TriangleAlert size={14} style={{ flexShrink: 0, marginTop: 2 }} /> It didn’t finish: {status.error}
            </p>
          )}
          <div>
            <button type="button" className="btn-modern-primary" onClick={install}>
              {status.state === 'failed' ? <RefreshCw size={14} /> : <Download size={14} />} {status.state === 'failed' ? 'Try again' : 'Set up forecasting'}
            </button>
          </div>
        </>
      )}
      {status.state === 'installing' && (
        <>
          <p style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem' }} role="status">
            <Loader2 size={14} className="spin" /> {status.steps?.[at]?.label ?? 'Setting up…'}
            {at >= 0 && status.steps ? ` (${at + 1} of ${status.steps.length})` : ''}
          </p>
          {status.detail && <p style={{ margin: 0, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', fontSize: '0.6875rem' }}>{status.detail}</p>}
          <p style={{ margin: 0, color: 'var(--text-faint)' }}>This takes a few minutes and needs the internet. It carries on if you leave this screen.</p>
        </>
      )}
    </div>
  );
};
