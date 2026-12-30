import React, { useEffect, useState } from 'react';
import { LiferosLogo, LiferosName } from '../LiferosLogo';
import { unlockVault, useVault, WrongPassword } from '../../lib/vault/store';
import { reportCompanionKeys } from '../../lib/companion/host';
import '../account/account.css';

/**
 * LiferCompanion's own LiferOS (companion.html): when the person keeps their keys in their account and this phone
 * hasn't opened them, LiferCompanion shows this page (its "Open your keys") so the password opens them once. The
 * password is used here and never kept or sent anywhere. Tells LiferCompanion how the keys are.
 */
export const OpenKeysScreen: React.FC = () => {
  const status = useVault((s) => s.status);
  const remade = useVault((s) => s.remade);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => reportCompanionKeys(status), [status]);

  if (status !== 'locked') return null;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await unlockVault(password);
      setPassword('');
    } catch (err) {
      setError(err instanceof WrongPassword ? 'That password doesn’t open your keys. If you changed it, try the one you had before.' : err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="account-screen">
      <form className="account-card" onSubmit={submit} aria-labelledby="keys-title">
        <div className="account-brand">
          <LiferosLogo />
          <span className="t-headline">
            <LiferosName />
          </span>
        </div>
        <h1 id="keys-title" className="t-title2 account-title">
          Open your keys
        </h1>
        <p className="account-lead">
          {remade ? 'Your keys were put in your account again from another device. ' : ''}Your keys, mailboxes and sign-ins are in your account, locked with your LiferOS password. Type it once, and they’re on this phone too.
        </p>
        <label className="account-field">
          <span className="account-label">Your LiferOS password</span>
          <input className="account-input" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </label>
        {error && (
          <p className="account-message" data-tone="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn-modern-primary account-submit" disabled={busy || !password}>
          {busy ? 'One moment…' : 'Open them'}
        </button>
      </form>
    </main>
  );
};
