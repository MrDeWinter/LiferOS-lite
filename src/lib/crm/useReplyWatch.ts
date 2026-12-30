import { useEffect } from 'react';
import { checkReplyTargets, useCrmValue } from './store';
import { useLeader } from '../leader';

/**
 * While LiferOS is open with the CRM loaded (by the CRM, Mail or the phone's
 * work): every minute, leads this person looks after that have waited past
 * their space's reply target become a notification, once each. One window does it. `whenHidden`: LiferCompanion's own
 * LiferOS, which is never on screen, checks too (it opens now and then to do the person's background work).
 */
export function useReplyWatch(personId: string, { whenHidden = false }: { whenHidden?: boolean } = {}): void {
  const leader = useLeader(`liferos-replies-${personId}`);
  const ready = useCrmValue((s) => s.status === 'ready');
  useEffect(() => {
    if (!leader || !ready) return;
    const check = () => {
      if (whenHidden || document.visibilityState === 'visible') checkReplyTargets(personId);
    };
    check();
    const timer = window.setInterval(check, 60_000);
    return () => window.clearInterval(timer);
  }, [leader, ready, personId, whenHidden]);
}
