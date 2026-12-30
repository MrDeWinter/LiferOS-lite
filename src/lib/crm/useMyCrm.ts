import { useEffect } from 'react';
import { usePeople } from '../people';
import { switchCrmSource, useCrmValue } from './store';

/**
 * Loads the CRM from where it lives for the person using LiferOS: online once
 * they've signed in to their account, otherwise this browser (again after
 * signing in or out). Answers where it's loaded from, or null until what's
 * loaded is theirs. The CRM, Mail and Mail's CRM timelines all use this.
 */
export function useMyCrm(): 'local' | 'online' | null {
  const { mode, me, client } = usePeople();
  const online = mode === 'online' && client !== null;
  useEffect(() => {
    void switchCrmSource(online && client ? { kind: 'online', userId: me.id, client } : { kind: 'local' });
  }, [online, me.id, client]);
  const loaded = useCrmValue((s) => (s.status === 'ready' ? s.source : null));
  const wanted = online ? 'online' : 'local';
  return loaded === wanted ? wanted : null;
}
