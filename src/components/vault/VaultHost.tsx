import { useEffect, useRef } from 'react';
import { usePeople } from '../../lib/people';
import { connectVault, forgetVaultKey } from '../../lib/vault/store';

/**
 * Keeps this window's keys the same as the person's account (lib/vault/store.ts), for whoever is signed in online, in
 * LiferOS and in LiferCompanion's own LiferOS. Signing out forgets this device's key to the vault.
 */
export function VaultHost(): null {
  const { me, mode, client, isOwner } = usePeople();
  const online = mode === 'online' && client !== null;
  const last = useRef<string | null>(null);

  useEffect(() => {
    if (online) last.current = me.id;
    void connectVault(online ? me.id : null, online ? client : null, isOwner);
  }, [me.id, online, client, isOwner]);

  useEffect(() => {
    if (!client) return;
    const { data } = client.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT' && last.current) void forgetVaultKey(last.current);
    });
    return () => data.subscription.unsubscribe();
  }, [client]);

  return null;
}
