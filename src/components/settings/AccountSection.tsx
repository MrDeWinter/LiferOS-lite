import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, LogIn, LogOut, Monitor } from 'lucide-react';
import { setStayLocal, usePeople } from '../../lib/people';
import { confirmAction } from '../../lib/confirm';
import { deleteMyCrmData, switchCrmSource } from '../../lib/crm/store';
import { MIN_PASSWORD_LENGTH, signInMessage } from '../../lib/supabase';
import { SectionHead } from './SectionHead';
import { relockVault } from '../../lib/vault/store';

/**
 * Settings → Account: signing in and out, your password, and removing what
 * you made. Only ever touches your own account and your own data.
 */
export const AccountSection: React.FC<{ onOpenOnlineSetup: () => void }> = ({ onOpenOnlineSetup }) => {
  const { me, mode, client, signOut } = usePeople();
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [passwordNote, setPasswordNote] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [dataNote, setDataNote] = useState<string | null>(null);

  const deleteMyData = async () => {
    const ok = await confirmAction({
      title: 'Delete your CRM data?',
      description: 'Deletes every CRM space you own, with all its records, notes, tasks and files. Spaces other people shared with you stay theirs. There’s no undo.',
      confirmLabel: 'Delete My CRM Data',
    });
    if (!ok) return;
    // Make sure the CRM in use is yours, online or in this browser, before deleting.
    await switchCrmSource(mode === 'online' && client ? { kind: 'online', userId: me.id, client } : { kind: 'local' });
    await deleteMyCrmData(me.id);
    setDataNote('Your CRM spaces are deleted. A fresh private space is made the next time you open the CRM.');
  };

  const dataCard = (
    <section className="settings-card">
      <div className="settings-row">
        <div>
          <div className="t-headline">Your CRM data</div>
          <div className="t-footnote">Removes the spaces you own and everything in them. Nobody else’s data is touched.</div>
        </div>
        <button type="button" className="btn-modern-secondary settings-danger" onClick={() => void deleteMyData()}>
          Delete…
        </button>
      </div>
      {dataNote && (
        <p className="settings-note" data-tone="ok">
          <CheckCircle2 size={13} /> {dataNote}
        </p>
      )}
    </section>
  );

  if (mode === 'local' || !client) {
    // The online account may already be set up, with this visit kept on this computer for now.
    const accountReady = client !== null;
    return (
      <>
        <SectionHead title="Account" scope="On this computer" />
        <section className="settings-card">
          <div className="settings-card__head">
            <span className="settings-card__icon" style={{ background: 'linear-gradient(145deg, #8e8e93, #48484a)' }}>
              <Monitor size={16} />
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="t-headline">LiferOS on this computer only</div>
              <div className="t-footnote">
                {accountReady
                  ? 'You’re using LiferOS on this computer only, for now. Profiles here have no passwords. Sign in to your online account to use LiferOS on every device and share with the people you choose; what you made here can come along.'
                  : 'Profiles here have no passwords: anyone using this computer can continue as them. To sign in on every device and share with the people you choose, set up the online account.'}
              </div>
            </div>
          </div>
          <div>
            {accountReady ? (
              <button type="button" className="btn-modern-primary" onClick={() => setStayLocal(false)}>
                <LogIn size={14} /> Sign in…
              </button>
            ) : (
              <button type="button" className="btn-modern-secondary" onClick={onOpenOnlineSetup}>
                Online setup…
              </button>
            )}
          </div>
        </section>
        {dataCard}
      </>
    );
  }

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < MIN_PASSWORD_LENGTH) return setPasswordNote({ tone: 'error', text: `Use at least ${MIN_PASSWORD_LENGTH} characters (longer is better).` });
    if (password !== repeat) return setPasswordNote({ tone: 'error', text: 'The two passwords don’t match.' });
    setBusy(true);
    const { error } = await client.auth.updateUser({ password });
    setBusy(false);
    if (error) return setPasswordNote({ tone: 'error', text: signInMessage(error.message) });
    // Keys kept in the account are sealed with the new password from now on.
    await relockVault(client, password);
    setPassword('');
    setRepeat('');
    setPasswordNote({ tone: 'ok', text: 'Your password is changed.' });
  };

  return (
    <>
      <SectionHead title="Account" scope="Your online account" />
      <section className="settings-card">
        <div className="settings-row">
          <div>
            <div className="t-headline">{me.email}</div>
            <div className="t-footnote">You’re signed in on this device. Other people in LiferOS see your profile, never your password.</div>
          </div>
          <span className="settings-input-row" style={{ flex: 'none' }}>
            <button type="button" className="btn-modern-secondary" onClick={() => void signOut()}>
              <LogOut size={13} /> Sign out
            </button>
          </span>
        </div>
        <div className="settings-row">
          <div>
            <div className="t-headline">Sign out everywhere</div>
            <div className="t-footnote">Signs this account out on every device, for example a lost laptop.</div>
          </div>
          <button type="button" className="btn-modern-secondary" onClick={() => void signOut(true)}>
            Sign Out Everywhere
          </button>
        </div>
      </section>

      <form className="settings-card" onSubmit={changePassword}>
        <div>
          <div className="t-headline">Change password</div>
          <div className="t-footnote">You stay signed in here.</div>
        </div>
        <div className="settings-grid">
          <label className="settings-field">
            <span className="settings-field__label">New password</span>
            <input className="settings-input settings-input--text" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          <label className="settings-field">
            <span className="settings-field__label">Once more</span>
            <input className="settings-input settings-input--text" type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} />
          </label>
        </div>
        <div>
          <button type="submit" className="btn-modern-primary" disabled={busy || !password}>
            {busy ? 'One moment…' : 'Change Password'}
          </button>
        </div>
        {passwordNote && (
          <p className="settings-note" data-tone={passwordNote.tone}>
            {passwordNote.tone === 'ok' ? <CheckCircle2 size={13} /> : <AlertCircle size={13} />} {passwordNote.text}
          </p>
        )}
      </form>
      {dataCard}
    </>
  );
};
