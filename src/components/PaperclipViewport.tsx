import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Maximize2, Minimize2, RotateCcw } from 'lucide-react';
import type { ThemeMode } from '../lib/theme';
import { OrganizationSetupHost } from './connector/OrganizationSetup';

/**
 * Mounts the real Paperclip board (core/paperclip) natively inside LiferOS —
 * no iframe. Its actual React app, built as one module by
 * core/paperclip/ui/vite.liferos.config.ts, renders straight into this
 * panel's DOM and talks to the Paperclip server through LiferOS's /api
 * proxy (vite-plugins/paperclip.mjs). It brings its own React 19, and its
 * styles are scoped to `.paperclip-root`, so it neither affects nor is
 * affected by the rest of LiferOS.
 *
 * While mounted, Paperclip owns the address bar (its pages are real URLs such
 * as /LIF/dashboard); leaving the wing puts the address back to "/".
 */
interface PaperclipEmbed {
  setTheme(theme: ThemeMode): void;
  unmount(): void;
}

interface Status {
  server: 'ready' | 'starting' | 'failed' | 'unknown';
  embed: 'ready' | 'building' | 'failed' | 'unknown';
  message: string | null;
  version: number | null;
}

const EMBED_BASE = '/paperclip-embed';
const CSS_LINK_ID = 'paperclip-embed-css';

function ensureStylesheet(version: number) {
  const href = `${EMBED_BASE}/paperclip-embed.css?v=${version}`;
  let link = document.getElementById(CSS_LINK_ID) as HTMLLinkElement | null;
  if (link?.getAttribute('href') === href) return Promise.resolve();
  if (!link) {
    link = document.createElement('link');
    link.id = CSS_LINK_ID;
    link.rel = 'stylesheet';
    document.head.appendChild(link);
  }
  const el = link;
  return new Promise<void>((resolve) => {
    el.onload = () => resolve();
    el.onerror = () => resolve();
    el.href = href;
  });
}

export const PaperclipViewport: React.FC<{ theme: ThemeMode }> = ({ theme }) => {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const embedRef = useRef<PaperclipEmbed | null>(null);
  const themeRef = useRef(theme);
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  // Each Restart is a new attempt: the status is asked for again from the start.
  const [attempt, setAttempt] = useState(0);
  const [restarting, setRestarting] = useState(false);
  const [restartProblem, setRestartProblem] = useState<string | null>(null);
  // A start that has been waited on this long gets Restart too (a Business that hangs while starting).
  const [slow, setSlow] = useState(false);

  themeRef.current = theme;

  useEffect(() => {
    if (mounted || error) return;
    setSlow(false);
    const timer = window.setTimeout(() => setSlow(true), 60_000);
    return () => window.clearTimeout(timer);
  }, [attempt, mounted, error]);

  const restart = useCallback(async () => {
    setRestarting(true);
    setRestartProblem(null);
    try {
      const res = await fetch('/api/liferos/paperclip/restart', { method: 'POST' });
      const answer = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(answer.error || `LiferOS answered ${res.status}.`);
      setError(null);
      setStatus(null);
      setAttempt((n) => n + 1);
    } catch (err) {
      setRestartProblem(err instanceof Error ? err.message : String(err));
    } finally {
      setRestarting(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let timer = 0;

    const poll = async () => {
      try {
        const res = await fetch('/api/liferos/paperclip/status');
        const next = (await res.json()) as Status;
        if (cancelled) return;
        setStatus(next);
        if (next.server === 'failed' || next.embed === 'failed') {
          setError(next.message || 'Paperclip could not start.');
          return;
        }
        if (next.server !== 'ready' || next.embed !== 'ready' || !next.version) {
          timer = window.setTimeout(poll, 1500);
          return;
        }
        await ensureStylesheet(next.version);
        const mod = await import(/* @vite-ignore */ `${EMBED_BASE}/paperclip-embed.js?v=${next.version}`);
        if (cancelled || !hostRef.current) return;
        embedRef.current = mod.mountPaperclip(hostRef.current, { theme: themeRef.current }) as PaperclipEmbed;
        setMounted(true);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    };
    poll();

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      embedRef.current?.unmount();
      embedRef.current = null;
      // The address bar goes back to LiferOS in App, when another wing opens.
      // Doing it here also ran on StrictMode's dev-only unmount, before the
      // board had loaded, so a reload on /ACQ/company/settings lost the page.
    };
  }, [attempt]);

  useEffect(() => {
    embedRef.current?.setTheme(theme);
  }, [theme]);

  useEffect(() => {
    const handler = () => setIsFullscreen(document.fullscreenElement === wrapperRef.current);
    document.addEventListener('fullscreenchange', handler);
    return () => document.removeEventListener('fullscreenchange', handler);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen();
    else wrapperRef.current?.requestFullscreen().catch(() => {});
  }, []);

  const loadingText =
    status?.message ||
    (status?.server === 'starting' ? 'Starting Paperclip…' : status?.embed === 'building' ? 'Preparing the board…' : 'Connecting to Paperclip…');

  return (
    <div
      ref={wrapperRef}
      className="paperclip-native-wrapper"
      style={{
        position: 'relative',
        isolation: 'isolate',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        borderRadius: isFullscreen ? 0 : 'inherit',
        background: theme === 'dark' ? '#18181b' : '#ffffff',
      }}
    >
      <button
        onClick={toggleFullscreen}
        title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
        aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
        style={{
          position: 'absolute',
          bottom: '0.6rem',
          right: '0.6rem',
          zIndex: 10000,
          width: '28px',
          height: '28px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'rgba(4, 7, 13, 0.7)',
          border: '1px solid rgba(255,255,255,0.12)',
          borderRadius: '6px',
          color: '#e8eaed',
          cursor: 'pointer',
        }}
      >
        {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
      </button>

      {!mounted && !error && (
        <div style={{
          position: 'absolute', inset: 0, zIndex: 9999, display: 'flex', flexDirection: 'column',
          alignItems: 'center', justifyContent: 'center', gap: '0.75rem', color: 'var(--text-secondary)',
          fontFamily: 'var(--font-mono)', fontSize: '0.8125rem', textAlign: 'center', padding: '1rem',
        }}>
          <span>{restarting ? 'Restarting The Business…' : loadingText}</span>
          {slow && !restarting && (
            <>
              <span className="t-footnote" style={{ fontFamily: 'var(--font-sans, inherit)', color: 'var(--text-muted)' }}>
                Taking a long time? Restarting it usually helps.
              </span>
              <button type="button" className="btn-modern-secondary" onClick={() => void restart()}>
                <RotateCcw size={14} aria-hidden="true" />
                Restart The Business
              </button>
            </>
          )}
          {restartProblem && <span role="alert" style={{ color: 'var(--accent-rose)' }}>{restartProblem}</span>}
        </div>
      )}

      {error && (
        <div
          role="alert"
          style={{
            position: 'absolute', inset: 0, zIndex: 9999, display: 'flex', flexDirection: 'column',
            alignItems: 'center', justifyContent: 'center', gap: '0.75rem', padding: '1rem', textAlign: 'center',
          }}
        >
          <span className="t-headline" style={{ color: 'var(--text-primary)' }}>The Business couldn’t start</span>
          <span
            className="t-footnote"
            style={{ color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)', whiteSpace: 'pre-wrap', maxWidth: '42rem' }}
          >
            {error}
          </span>
          <button type="button" className="btn-modern-primary" disabled={restarting} onClick={() => void restart()}>
            {restarting ? <Loader2 size={14} className="spin" aria-hidden="true" /> : <RotateCcw size={14} aria-hidden="true" />}
            {restarting ? 'Restarting…' : 'Restart The Business'}
          </button>
          {restartProblem && (
            <span className="t-footnote" style={{ color: 'var(--accent-rose)' }}>
              {restartProblem}
            </span>
          )}
        </div>
      )}

      <div ref={hostRef} style={{ width: '100%', height: '100%' }} />
      {/* A new organization is set up in LiferOS before its first task starts. */}
      <OrganizationSetupHost />
    </div>
  );
};
