import { useEffect, useState } from 'react';

/**
 * One LiferOS window does a piece of background work (several open windows would each do it, and
 * notify twice): the first to ask, until it closes and the next one takes over. Uses the browser's
 * Web Locks; without them (very old browsers) every window does it.
 */
export function useLeader(name: string): boolean {
  const [leader, setLeader] = useState(false);
  useEffect(() => {
    if (!('locks' in navigator)) {
      setLeader(true);
      return;
    }
    const controller = new AbortController();
    let release: (() => void) | null = null;
    navigator.locks
      .request(name, { signal: controller.signal }, () => {
        setLeader(true);
        return new Promise<void>((resolve) => {
          release = resolve;
        });
      })
      .catch(() => undefined);
    return () => {
      controller.abort();
      release?.();
      setLeader(false);
    };
  }, [name]);
  return leader;
}
