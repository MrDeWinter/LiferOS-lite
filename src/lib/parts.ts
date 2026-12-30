import { useCallback, useEffect, useState } from 'react';

/**
 * The desktop app's downloadable parts (vite-plugins/parts.mjs): The Business and Automation, downloaded when the person
 * switches them on. In development they're this folder's own and always ready.
 */

export type PartName = 'business' | 'automation';

export interface PartStatus {
  name: PartName;
  label: string;
  about: string;
  state: 'built-in' | 'ready' | 'not-installed' | 'update' | 'downloading' | 'installing' | 'failed' | 'unavailable';
  size?: number | null;
  received?: number;
  message?: string | null;
}

async function fetchStatus(): Promise<PartStatus[] | null> {
  try {
    const response = await fetch('/api/liferos/parts/status', { cache: 'no-store' });
    if (!response.ok) return null;
    return ((await response.json()) as { parts: PartStatus[] }).parts;
  } catch {
    // LiferOS's server is starting again after a part was set up: asked again shortly.
    return null;
  }
}

/** One part's state, asked again every second while it's being downloaded or set up. */
export function usePart(name: PartName) {
  const [part, setPart] = useState<PartStatus | null | undefined>(undefined);

  const refresh = useCallback(async () => {
    const parts = await fetchStatus();
    if (parts) setPart(parts.find((p) => p.name === name) ?? null);
    return parts;
  }, [name]);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const parts = await refresh();
      if (!alive) return;
      const now = parts?.find((p) => p.name === name);
      // While it's downloading or setting up, and while LiferOS starts again afterwards (no answer), keep asking.
      const busy = !parts || now?.state === 'downloading' || now?.state === 'installing';
      timer = setTimeout(tick, busy ? 1000 : 15000);
    };
    void tick();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [name, refresh]);

  const install = useCallback(async () => {
    const response = await fetch('/api/liferos/parts/install', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
    if (!response.ok) {
      const error = ((await response.json().catch(() => null)) as { error?: string } | null)?.error;
      setPart((p) => (p ? { ...p, state: 'failed', message: error ?? `LiferOS answered ${response.status}.` } : p));
      return;
    }
    setPart((p) => (p ? { ...p, state: 'downloading', received: 0, message: null } : p));
    void refresh();
  }, [name, refresh]);

  return { part, install };
}

/** Whether a part can be used as it is (set up, or this folder's own in development). */
export const partUsable = (part: PartStatus | null | undefined) => part === null || part?.state === 'ready' || part?.state === 'built-in' || part?.state === 'update';
