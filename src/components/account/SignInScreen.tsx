import React, { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { MIN_PASSWORD_LENGTH, emailLinkProblem, signInMessage } from '../../lib/supabase';
import { setStayLocal } from '../../lib/people';
import { isWebEdition } from '../../lib/edition';
import { LiferosLogo, LiferosName } from '../LiferosLogo';
import { openAfterSignIn } from '../../lib/vault/store';
import './account.css';

/**
 * Signing in to LiferOS (its online account). One screen for the whole of
 * LiferOS: once signed in you're yourself everywhere, and the tools inside
 * LiferOS sign you in on their own. The first account created owns this
 * LiferOS; after that only people the owner invited can create one.
 */
export const SignInScreen: React.FC<{ client: SupabaseClient }> = ({ client }) => {
  const [mode, setModeState] = useState<'signin' | 'signup' | 'reset'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  // Opened from an email link that had expired or was already used: say so.
  const [error, setError] = useState<string | null>(() => emailLinkProblem());
  const [info, setInfo] = useState<string | null>(null);
  const setMode = (next: typeof mode) => {
    setModeState(next);
    setError(null);
    setInfo(null);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      if (mode === 'signin') {
        const { error: err } = await client.auth.signInWithPassword({ email: email.trim(), password });
        if (err) throw err;
        // Keys kept in the account open on this device with the password just typed (used once here, never kept).
        void openAfterSignIn(client, password);
      } else if (mode === 'signup') {
        const { data, error: err } = await client.auth.signUp({ email: email.trim(), password, options: { data: { name: name.trim() } } });
        if (err) throw err;
        if (!data.session) setInfo('Check your email and open the link to confirm your account, then sign in here.');
      } else {
        const { error: err } = await client.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin });
        if (err) throw err;
        setInfo('If that email has an account, a link to set a new password is on its way.');
      }
    } catch (err) {
      setError(signInMessage(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="account-screen">
      <form className="account-card" onSubmit={submit} aria-labelledby="signin-title">
        <div className="account-brand">
          <LiferosLogo />
          <span className="t-headline"><LiferosName /></span>
        </div>
        <h1 id="signin-title" className="t-title2 account-title">
          {mode === 'signup' ? 'Create your account' : mode === 'reset' ? 'Set a new password' : 'Sign in to LiferOS'}
        </h1>
        <p className="account-lead">
          {mode === 'signup'
            ? 'The first account owns this LiferOS. After that, only people the owner invited can create one.'
            : mode === 'reset'
              ? 'We’ll email you a link to choose a new password.'
              : 'One account for all of LiferOS: your Workspace, CRM and the rest, the same on every device.'}
        </p>
        {mode === 'signup' && (
          <label className="account-field">
            <span className="account-label">Your name</span>
            <input className="account-input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
          </label>
        )}
        <label className="account-field">
          <span className="account-label">Email</span>
          <input className="account-input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        </label>
        {mode !== 'reset' && (
          <label className="account-field">
            <span className="account-label">Password</span>
            <input
              className="account-input"
              type="password"
              required
              // New passwords need the minimum; signing in takes whatever was chosen before.
              minLength={mode === 'signup' ? MIN_PASSWORD_LENGTH : undefined}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            />
            {mode === 'signup' && <span className="account-muted">At least {MIN_PASSWORD_LENGTH} characters.</span>}
          </label>
        )}
        {error && (
          <p className="account-message" data-tone="error" role="alert">
            {error}
          </p>
        )}
        {info && (
          <p className="account-message" role="status">
            {info}
          </p>
        )}
        <button type="submit" className="btn-modern-primary account-submit" disabled={busy}>
          {busy ? 'One moment…' : mode === 'signup' ? 'Create account' : mode === 'reset' ? 'Send the link' : 'Sign in'}
        </button>
        <div className="account-links">
          {mode !== 'signin' && (
            <button type="button" className="account-link" onClick={() => setMode('signin')}>
              I have an account
            </button>
          )}
          {mode !== 'signup' && (
            <button type="button" className="account-link" onClick={() => setMode('signup')}>
              Create an account
            </button>
          )}
          {mode === 'signin' && (
            <button type="button" className="account-link" onClick={() => setMode('reset')}>
              Forgot your password?
            </button>
          )}
        </div>
        {/* Profiles kept on one computer are the desktop app's; the website is the online account. */}
        {!isWebEdition && (
          <div className="account-foot">
            <button type="button" className="account-link" onClick={() => setStayLocal(true)}>
              Use LiferOS on this computer only, for now
            </button>
          </div>
        )}
      </form>
    </main>
  );
};
