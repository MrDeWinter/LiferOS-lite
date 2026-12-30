import React, { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { MIN_PASSWORD_LENGTH, finishPasswordRecovery, signInMessage } from '../../lib/supabase';
import { LiferosLogo, LiferosName } from '../LiferosLogo';
import './account.css';
import { relockVault } from '../../lib/vault/store';

/**
 * Opened from a "set a new password" email: the link has signed the person in,
 * and the new password comes before anything else. "Not now" carries on with
 * the password they have (Settings → Account can change it later).
 */
export const NewPasswordScreen: React.FC<{ client: SupabaseClient }> = ({ client }) => {
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== repeat) return setError('The two passwords don’t match.');
    setBusy(true);
    setError(null);
    const { error: err } = await client.auth.updateUser({ password });
    setBusy(false);
    if (err) return setError(signInMessage(err.message));
    // Keys kept in the account, if this device has them open, are sealed with the new password.
    await relockVault(client, password);
    finishPasswordRecovery();
  };

  return (
    <main className="account-screen">
      <form className="account-card" onSubmit={submit} aria-labelledby="new-password-title">
        <div className="account-brand">
          <LiferosLogo />
          <span className="t-headline"><LiferosName /></span>
        </div>
        <h1 id="new-password-title" className="t-title2 account-title">
          Choose a new password
        </h1>
        <p className="account-lead">You opened the link to reset your password. Choose a new one to finish.</p>
        <label className="account-field">
          <span className="account-label">New password</span>
          <input
            className="account-input"
            type="password"
            required
            minLength={MIN_PASSWORD_LENGTH}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            autoFocus
          />
          <span className="account-muted">At least {MIN_PASSWORD_LENGTH} characters.</span>
        </label>
        <label className="account-field">
          <span className="account-label">Repeat it</span>
          <input className="account-input" type="password" required value={repeat} onChange={(e) => setRepeat(e.target.value)} autoComplete="new-password" />
        </label>
        {error && (
          <p className="account-message" data-tone="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn-modern-primary account-submit" disabled={busy}>
          {busy ? 'One moment…' : 'Save password'}
        </button>
        <div className="account-foot">
          <button type="button" className="account-link" onClick={finishPasswordRecovery}>
            Not now
          </button>
        </div>
      </form>
    </main>
  );
};
