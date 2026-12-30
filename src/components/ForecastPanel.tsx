import React, { useEffect, useRef, useState } from 'react';
import { TrendingUp, RefreshCw } from 'lucide-react';
import { dateLocale } from '../lib/region';
import { ForecastSetupCard, useForecastStatus } from './odin/ForecastSetup';

/**
 * Real forecasts from Google TimesFM 2.5, running on this computer
 * (skills/timesfm, started by the dev server on first use). Shows where the
 * model expects a few key markets to be in 30 trading days, with the range
 * it thinks is 80% likely. Free — no API, no key.
 */
const ASSETS = [
  { symbol: 'GC=F', name: 'Gold' },
  { symbol: 'BZ=F', name: 'Oil (Brent)' },
  { symbol: '^GSPC', name: 'S&P 500' },
  { symbol: 'EURUSD=X', name: 'Euro → US dollar' },
  { symbol: 'BTC-USD', name: 'Bitcoin' },
  { symbol: 'ZW=F', name: 'Wheat' },
];

interface Forecast {
  summary: { expectedPct: number; lowPct: number; highPct: number; end: number };
}

type Row = { symbol: string; name: string; forecast?: Forecast; error?: string };

// Shared with God's Eye View's market analysis (src/layers/markets/currency.js there).
const CURRENCY_KEY = 'liferos.markets.currency.v1';
const CURRENCY_EVENT = 'liferos:market-currency';

function readCurrency(): string {
  try {
    return localStorage.getItem(CURRENCY_KEY) || '';
  } catch {
    return '';
  }
}

const signed = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}%`;

/** Horizontal range bar: the 80% band, the best guess, and where "no change" is. */
function RangeBar({ low, mid, high, scale }: { low: number; mid: number; high: number; scale: number }) {
  const pos = (v: number) => `${50 + (v / scale) * 50}%`;
  return (
    <div style={{ position: 'relative', height: 8, borderRadius: 4, background: 'rgba(var(--overlay-rgb), 0.06)' }}>
      <div style={{ position: 'absolute', top: 0, bottom: 0, left: '50%', width: 1, background: 'var(--text-faint)' }} />
      <div
        style={{
          position: 'absolute',
          top: 1,
          bottom: 1,
          left: pos(low),
          width: `calc(${pos(high)} - ${pos(low)})`,
          borderRadius: 3,
          background: mid >= 0 ? 'rgba(16, 185, 129, 0.35)' : 'rgba(244, 63, 94, 0.35)',
        }}
      />
      <div style={{ position: 'absolute', top: -2, bottom: -2, left: pos(mid), width: 3, marginLeft: -1, borderRadius: 2, background: mid >= 0 ? 'var(--emerald)' : 'var(--rose)' }} />
    </div>
  );
}

export const ForecastPanel: React.FC = () => {
  const [rows, setRows] = useState<Row[]>(ASSETS);
  const [loading, setLoading] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const [currency, setCurrency] = useState(readCurrency);
  // The model has to be set up on this computer once (the desktop app does it): until then, the card for that.
  const forecasting = useForecastStatus();
  const needsSetup = forecasting.status !== null && ['missing', 'installing', 'failed'].includes(forecasting.status.state);

  const load = async (to: string = currency) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setRows(ASSETS);
    // One at a time: the model runs locally and the first call also starts it.
    for (const asset of ASSETS) {
      try {
        const res = await fetch(`/api/intel/markets/forecast?symbol=${encodeURIComponent(asset.symbol)}&horizon=30${to ? `&to=${to}` : ''}`, { signal: controller.signal });
        const body = await res.json();
        if (!res.ok) throw new Error(body?.error || `HTTP ${res.status}`);
        setRows((prev) => prev.map((r) => (r.symbol === asset.symbol ? { ...r, forecast: body, error: undefined } : r)));
      } catch (err) {
        if (controller.signal.aborted) return;
        setRows((prev) => prev.map((r) => (r.symbol === asset.symbol ? { ...r, error: (err as Error).message } : r)));
      }
    }
    if (!controller.signal.aborted) setLoading(false);
  };

  useEffect(() => {
    // Wait to hear whether the model is there; set up, run the forecasts.
    if (forecasting.status === null || needsSetup) return;
    load();
  }, [forecasting.status === null, needsSetup]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // Follow the 'Show prices in' choice made in market analysis.
    const onCurrency = (e: Event) => {
      const to = (e as CustomEvent<string>).detail || '';
      setCurrency(to);
      if (!needsSetup) load(to);
    };
    window.addEventListener(CURRENCY_EVENT, onCurrency);
    return () => {
      abortRef.current?.abort();
      window.removeEventListener(CURRENCY_EVENT, onCurrency);
    };
  }, []);

  const done = rows.filter((r) => r.forecast);
  const scale = Math.max(5, ...done.map((r) => Math.max(Math.abs(r.forecast!.summary.lowPct), Math.abs(r.forecast!.summary.highPct))));
  const byDate = done[0]
    ? new Date(done[0].forecast!.summary.end).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'long' })
    : null;

  return (
    <div className="hud-panel" style={{ padding: '1.15rem', flex: '0 0 auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <TrendingUp size={16} color="var(--cyan)" />
          <span style={{ fontSize: '0.875rem', fontWeight: 700 }}>30-day forecast (TimesFM)</span>
        </div>
        <button onClick={() => load()} className="btn-hud-secondary" style={{ padding: '0.2rem 0.4rem' }} title="Run again" aria-label="Run the forecasts again">
          <RefreshCw size={12} className={loading ? 'spin' : ''} />
        </button>
      </div>
      <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', lineHeight: 1.4, margin: '0 0 0.7rem' }}>
        Where Google’s TimesFM model expects prices{byDate ? ` around ${byDate}` : ''}, from past prices alone{currency ? ` (changes in ${currency}, except the S&P 500 and the euro rate)` : ''}. Bar = the range it thinks is 80% likely; the tick is its best guess.
      </p>
      {needsSetup && forecasting.status && <ForecastSetupCard status={forecasting.status} install={forecasting.install} compact />}
      <div style={{ display: needsSetup ? 'none' : 'flex', flexDirection: 'column', gap: '0.55rem' }}>
        {rows.map((r) => (
          <div key={r.symbol} style={{ display: 'grid', gridTemplateColumns: '7.5rem 1fr 4.2rem', alignItems: 'center', gap: '0.6rem', fontSize: '0.75rem' }}>
            <span style={{ fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.name}</span>
            {r.forecast ? (
              <RangeBar low={r.forecast.summary.lowPct} mid={r.forecast.summary.expectedPct} high={r.forecast.summary.highPct} scale={scale} />
            ) : (
              <span style={{ color: r.error ? 'var(--amber)' : 'var(--text-muted)', fontSize: '0.6875rem' }}>
                {r.error || (loading ? 'Forecasting…' : '')}
              </span>
            )}
            <span
              style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', color: r.forecast ? (r.forecast.summary.expectedPct >= 0 ? 'var(--emerald)' : 'var(--rose)') : 'var(--text-muted)' }}
              title={r.forecast ? `80% range ${signed(r.forecast.summary.lowPct)} to ${signed(r.forecast.summary.highPct)}` : undefined}
            >
              {r.forecast ? signed(r.forecast.summary.expectedPct) : '…'}
            </span>
          </div>
        ))}
      </div>
      <div style={{ fontSize: '0.6875rem', color: 'var(--text-faint)', marginTop: '0.75rem', lineHeight: 1.4 }}>
        Runs on this computer (free). The first run starts the model and can take a minute. It can’t see news — for that, switch on World Markets, open market analysis and press “Explain outlook”. Not trading advice.
      </div>
    </div>
  );
};
