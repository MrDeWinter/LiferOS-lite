import React, { useState } from 'react';
import { CheckCircle2, CloudCog, KeyRound, Loader2, Lock, LockOpen } from 'lucide-react';
import { confirmAction } from '../../lib/confirm';
import { dateLocale } from '../../lib/region';
import { lockHere, removeVault, setKeysOnline, startVault, startVaultAgain, unlockVault, useVault, WrongPassword } from '../../lib/vault/store';
import { VAULT_WORDS } from '../../lib/vault/local';

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' }) : '');

/** What it is, said the same everywhere it's offered. */
const SAFE_WORDS = 'They’re locked on your device with your LiferOS password before they go. Only that password opens them: not the owner of this LiferOS, not the online database, not a backup. They’re as safe as your password, so use a long one you use nowhere else.';

/**
 * Settings → Keys & connections: the person's keys following their account (lib/vault). Off until the owner allows it;
 * then each person turns it on with their password, and opens it once on each device already signed in.
 */
export const KeysInAccountCard: React.FC<{ onOpenOnlineSetup?: () => void }> = ({ onOpenOnlineSetup }) => {
  const v = useVault((s) => s);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [forgot, setForgot] = useState(false);

  if (v.status === 'off') return null;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    try {
      await fn();
      setPassword('');
      setForgot(false);
    } catch (error) {
      setProblem(error instanceof WrongPassword || error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const passwordRow = (label: string, action: () => Promise<void>, icon: React.ReactNode) => (
    <label className="settings-field">
      <span className="settings-field__label">Your LiferOS password</span>
      <span className="settings-input-row">
        <input className="settings-input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && password && !busy && void run(action)} />
        <button type="button" className="btn-modern-primary" disabled={!password || busy} onClick={() => void run(action)}>
          {busy ? <Loader2 size={13} className="spin" /> : icon} {label}
        </button>
      </span>
    </label>
  );

  const head = (title: string, line: string) => (
    <div className="settings-card__head">
      <span className="settings-card__icon" style={{ background: 'linear-gradient(145deg, #7d7aff, #5856d6)' }}>
        <KeyRound size={16} />
      </span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="t-headline">{title}</div>
        <div className="t-footnote">{line}</div>
      </div>
    </div>
  );

  const what = (
    <ul className="settings-steps">
      {VAULT_WORDS.map((w) => (
        <li key={w}>{w}</li>
      ))}
    </ul>
  );

  return (
    <section className="settings-card" aria-busy={busy || v.status === 'loading'}>
      {v.status === 'loading' && head('Your keys in your account', 'Looking…')}

      {v.status === 'not-allowed' &&
        (v.owner ? (
          <>
            {head('Your keys in your account', v.missing ? 'Needs the latest online setup first.' : 'Off for everyone in this LiferOS. You can switch it on in Online setup.')}
            {onOpenOnlineSetup && (
              <div className="settings-input-row">
                <button type="button" className="btn-modern-secondary" onClick={onOpenOnlineSetup}>
                  <CloudCog size={13} /> Online setup…
                </button>
              </div>
            )}
          </>
        ) : (
          head('Your keys in your account', 'The owner of this LiferOS hasn’t switched this on. Until then, your keys stay on each device.')
        ))}

      {v.status === 'none' && (
        <>
          {head('Keep your keys in your account', 'Add a key once, and it’s on the website, your phone and the desktop app wherever you sign in.')}
          <p className="settings-note">{SAFE_WORDS}</p>
          {what}
          {passwordRow('Keep them in my account', () => startVault(password), <Lock size={13} />)}
        </>
      )}

      {v.status === 'locked' && (
        <>
          {head('Open your keys on this device', v.remade ? 'Your keys were put in your account again from another device (after a new password).' : 'They’re in your account, locked. Your password opens them here once.')}
          {passwordRow('Open them here', () => unlockVault(password), <LockOpen size={13} />)}
          {!forgot ? (
            <button type="button" className="settings-link settings-link--button" onClick={() => setForgot(true)}>
              It was locked with a password I no longer use
            </button>
          ) : (
            <>
              <p className="settings-note">
                Try your old password above first: it still opens them. If you can’t, start them again from this device: what’s on this device goes into your account, locked with the password you type now, and your other devices open it with that password. Keys that were only in the account and are on no device are lost.
              </p>
              {passwordRow('Start again from this device', async () => {
                if (!(await confirmAction({ title: 'Start your keys again from this device?', description: 'Keys that are in your account but not on this device or any other are lost.', confirmLabel: 'Start again' }))) return;
                await startVaultAgain(password);
              }, <Lock size={13} />)}
            </>
          )}
        </>
      )}

      {v.status === 'open' && (
        <>
          {head('Your keys follow your account', v.savedAt ? `Last saved to your account ${when(v.savedAt)}.` : 'Kept the same on every device where you’ve opened them.')}
          <p className="t-footnote">
            <CheckCircle2 size={13} aria-hidden="true" /> {SAFE_WORDS}
          </p>
          {what}
          <div className="settings-input-row">
            <button type="button" className="btn-modern-secondary" disabled={busy} onClick={() => void run(lockHere)}>
              <Lock size={13} /> Lock on this device
            </button>
            <button
              type="button"
              className="btn-modern-destructive"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  if (!(await confirmAction({ title: 'Take your keys out of your account?', description: 'Each device keeps the keys it has now. New keys stop following you until you turn this on again.', confirmLabel: 'Take them out' }))) return;
                  await removeVault();
                })
              }
            >
              Take them out of my account
            </button>
          </div>
        </>
      )}

      {v.status === 'error' && head('Your keys in your account', v.problem ?? 'Couldn’t be read just now.')}
      {v.status === 'open' && v.problem && (
        <p className="settings-note" data-tone="error">
          {v.problem}
        </p>
      )}
      {problem && (
        <p className="settings-note" data-tone="error">
          {problem}
        </p>
      )}
    </section>
  );
};

/** Settings → Online setup (the owner): whether people may keep their keys in their accounts. */
export const KeysOnlineSwitch: React.FC = () => {
  const v = useVault((s) => s);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (v.status === 'off' || !v.owner) return null;
  const flip = async (on: boolean) => {
    if (!on && !(await confirmAction({ title: 'Switch keys in accounts off?', description: 'Everyone’s keys are taken out of their accounts at once. Each device keeps the keys it has now.', confirmLabel: 'Switch off' }))) return;
    setBusy(true);
    setProblem(null);
    try {
      await setKeysOnline(on);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="settings-card">
      <div className="settings-card__head">
        <span className="settings-card__icon" style={{ background: 'linear-gradient(145deg, #7d7aff, #5856d6)' }}>
          <KeyRound size={16} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="t-headline">Keys in people’s accounts</div>
          <div className="t-footnote">
            {v.missing
              ? 'Copy the setup again and run it first: it adds what this needs.'
              : v.allowed
                ? 'On: each person may keep their keys, mailbox passwords and sign-ins in their account, so they follow them to every device.'
                : 'Off: everyone’s keys stay on each of their devices. On, each person may choose to keep them in their account.'}
          </div>
        </div>
        {!v.missing && (
          <button type="button" className={v.allowed ? 'btn-modern-secondary' : 'btn-modern-primary'} disabled={busy} onClick={() => void flip(!v.allowed)}>
            {busy ? <Loader2 size={13} className="spin" /> : null} {v.allowed ? 'Switch off' : 'Switch on'}
          </button>
        )}
      </div>
      <p className="settings-note">{SAFE_WORDS} Switching it off takes everyone’s keys out of their accounts at once.</p>
      {problem && (
        <p className="settings-note" data-tone="error">
          {problem}
        </p>
      )}
    </section>
  );
};
