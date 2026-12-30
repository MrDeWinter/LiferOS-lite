import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import type { ThemeMode } from '../lib/theme';
import { automationKey } from '../lib/automation';

/**
 * Shows the real Activepieces builder (core/activepieces) in the Automation
 * wing. Its server runs locally in the background, started on demand by
 * vite-plugins/activepieces.mjs; this panel waits for it and then shows the
 * builder's own web app.
 *
 * For now that is an iframe of Activepieces' dev server. Drawing it natively
 * like Paperclip's board is planned (core/activepieces/LIFEROS.md).
 *
 * Sign-in is automatic: LiferOS keeps one Activepieces account per LiferOS
 * person (created and stored on this computer by the launcher, never in code)
 * and hands the builder a signed-in session through its /authenticate page,
 * so whoever is selected in LiferOS lands straight in their own automations.
 */
interface Status {
  server: 'ready' | 'starting' | 'failed' | 'unknown';
  message: string | null;
  url: string;
}

export interface AutomationPerson {
  id: string;
  name: string;
}

// The key Automation knows a person by (also what AI apps working in their Automation use).
export { automationKey };

export const ActivepiecesViewport: React.FC<{ theme: ThemeMode; person: AutomationPerson }> = ({ theme, person }) => {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [frameSrc, setFrameSrc] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let timer = 0;

    const poll = async () => {
      try {
        const res = await fetch('/api/liferos/activepieces/status');
        const next = (await res.json()) as Status;
        if (cancelled) return;
        setStatus(next);
        if (next.server === 'failed') {
          setError(next.message || 'Activepieces could not start.');
          return;
        }
        if (next.server !== 'ready') timer = window.setTimeout(poll, 2000);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    };
    poll();

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  // Once it's running — and again whenever a different person is selected — sign in as them.
  const serverReady = status?.server === 'ready';
  const baseUrl = status?.url;
  useEffect(() => {
    if (!serverReady || !baseUrl) return;
    let cancelled = false;
    setSigningIn(true);
    setFrameSrc(null);
    (async () => {
      try {
        const params = new URLSearchParams({ user: automationKey(person.id), name: person.name });
        const res = await fetch(`/api/liferos/activepieces/session?${params}`);
        const body = (await res.json()) as { response?: unknown; error?: string };
        if (cancelled) return;
        if (!res.ok || !body.response) throw new Error(body.error || `Signing in failed (${res.status}).`);
        setFrameSrc(`${baseUrl}/authenticate?response=${encodeURIComponent(JSON.stringify(body.response))}`);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!cancelled) setSigningIn(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [serverReady, baseUrl, person.id, person.name]);

  useEffect(() => {
    const handler = () => setIsFullscreen(document.fullscreenElement === wrapperRef.current);
    document.addEventListener('fullscreenchange', handler);
    return () => document.removeEventListener('fullscreenchange', handler);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen();
    else wrapperRef.current?.requestFullscreen().catch(() => {});
  }, []);

  const ready = Boolean(frameSrc) && !error;
  const loadingText = signingIn
    ? `Signing ${person.name} in…`
    : status?.message || (status?.server === 'starting' ? 'Starting Activepieces…' : 'Connecting to Activepieces…');

  return (
    <div
      ref={wrapperRef}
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

      {!ready && !error && (
        <div style={{
          position: 'absolute', inset: 0, zIndex: 9999, display: 'flex', flexDirection: 'column',
          alignItems: 'center', justifyContent: 'center', gap: '0.5rem', color: 'var(--text-secondary)',
          fontFamily: 'var(--font-mono)', fontSize: '0.8125rem', textAlign: 'center', padding: '1rem',
        }}>
          {loadingText}
        </div>
      )}

      {error && (
        <div style={{
          position: 'absolute', inset: 0, zIndex: 9999, display: 'flex', flexDirection: 'column',
          alignItems: 'center', justifyContent: 'center', gap: '0.5rem', color: 'var(--accent-rose)',
          fontFamily: 'var(--font-mono)', fontSize: '0.8125rem', padding: '1rem', textAlign: 'center', whiteSpace: 'pre-wrap',
        }}>
          Activepieces couldn’t load: {error}
        </div>
      )}

      {ready && frameSrc && (
        <iframe
          key={person.id}
          src={frameSrc}
          title="Activepieces automation builder"
          allow="clipboard-read; clipboard-write"
          style={{ width: '100%', height: '100%', border: 'none' }}
        />
      )}
    </div>
  );
};
