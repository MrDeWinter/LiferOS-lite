import React, { useState } from 'react';
import { DEFAULT_REGION, colorFor, createFirstLocalPerson, initialsOf, setStayLocal, type PeopleState, type PersonRegion } from '../../lib/people';
import { guessCountry } from '../../data/regions';
import { onlinePicturesReady, useOnlineAccount } from '../../lib/supabase';
import type { PersonColor } from '../../types';
import { AvatarChoices, AvatarPreview, ColorChoices, CountrySelect, CurrencySelect, PictureChoice, usesInitials } from './ProfileFields';
import { LiferosLogo, LiferosName } from '../LiferosLogo';
import './account.css';

/**
 * "Set up your profile": the first thing someone sees after creating their
 * account (or the first time LiferOS opens on a computer). The same fields as
 * Settings → Profile, so it can all be changed later.
 */
export const ProfileSetup: React.FC<{ state: PeopleState | null }> = ({ state }) => {
  const me = state?.me;
  const account = useOnlineAccount();
  const [name, setName] = useState(me?.name ?? '');
  const [role, setRole] = useState(me?.role ?? '');
  const [title, setTitle] = useState(me?.title ?? '');
  const [avatar, setAvatar] = useState(me && !usesInitials(me.avatar) ? me.avatar : '');
  const [picture, setPicture] = useState(me?.picture ?? '');
  const [color, setColor] = useState<PersonColor>(me?.color ?? colorFor(String(Date.now())));
  const [region, setRegion] = useState<PersonRegion>(() => ({ ...DEFAULT_REGION, ...(me?.region ?? {}), country: me?.region.country || guessCountry() }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const online = state?.mode === 'online';
  // Online, a photo needs the profile pictures setup; the rest of the profile doesn't wait for it.
  const photos = !online || onlinePicturesReady();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const displayName = name.trim();
    if (!displayName) {
      setError('Add the name you’d like people to see.');
      return;
    }
    const profile = { name: displayName, role: role.trim(), title: title.trim(), avatar: usesInitials(avatar) ? initialsOf(displayName) : avatar, ...(photos && picture ? { picture } : {}), color, region, setUp: true };
    setBusy(true);
    setError(null);
    if (!state) {
      createFirstLocalPerson(profile);
      return;
    }
    const problem = await state.updateMe(profile);
    setBusy(false);
    if (problem) setError(problem);
  };

  return (
    <main className="account-screen">
      <form className="account-card account-card--wide" onSubmit={submit} aria-labelledby="setup-title">
        <div className="account-brand">
          <LiferosLogo />
          <span className="t-headline"><LiferosName /></span>
        </div>
        <h1 id="setup-title" className="t-title2 account-title">
          Set up your profile
        </h1>
        <p className="account-lead">
          {online
            ? 'This is how the others in LiferOS see you. Describe yourself in your own words; you can change it any time in Settings → Profile.'
            : 'This is how you appear in LiferOS on this computer. You can change it any time in Settings → Profile.'}
        </p>

        <div className="profile-preview">
          <AvatarPreview avatar={usesInitials(avatar) ? '' : avatar} name={name || '?'} color={color} picture={picture || undefined} />
          <div className="profile-preview__text">
            <span className="t-headline">{name.trim() || 'Your name'}</span>
            <span className="account-muted">{[role.trim(), title.trim()].filter(Boolean).join(' · ') || 'Role · Title'}</span>
          </div>
        </div>

        <label className="account-field">
          <span className="account-label">Display name</span>
          <input className="account-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="nickname" autoFocus placeholder="What people call you" />
        </label>
        <div className="account-grid">
          <label className="account-field">
            <span className="account-label">Role</span>
            <input className="account-input" value={role} onChange={(e) => setRole(e.target.value)} maxLength={80} placeholder="e.g. Founder" />
          </label>
          <label className="account-field">
            <span className="account-label">Title</span>
            <input className="account-input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="e.g. Product strategist" />
          </label>
        </div>

        {photos && (
          <div className="account-field">
            <span className="account-label">Photo</span>
            <PictureChoice picture={picture || undefined} onChange={setPicture} />
          </div>
        )}
        <div className="account-field">
          <span className="account-label">Avatar</span>
          <AvatarChoices name={name} value={usesInitials(avatar) ? '' : avatar} color={color} onChange={setAvatar} />
        </div>
        <div className="account-field">
          <span className="account-label">Colour</span>
          <ColorChoices value={color} onChange={setColor} />
        </div>

        <div className="account-grid">
          <label className="account-field">
            <span className="account-label">Where you live</span>
            <CountrySelect className="account-input" value={region.country} onChange={(country) => setRegion((r) => ({ ...r, country }))} />
          </label>
          <label className="account-field">
            <span className="account-label">Currency</span>
            <CurrencySelect className="account-input" value={region.currency} onChange={(currency) => setRegion((r) => ({ ...r, currency }))} />
          </label>
        </div>

        {error && (
          <p className="account-message" data-tone="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn-modern-primary account-submit" disabled={busy}>
          {busy ? 'One moment…' : 'Continue'}
        </button>

        <div className="account-foot">
          {online ? (
            <>
              <span className="account-muted">Signed in as {me?.email}</span>
              <button type="button" className="account-link" onClick={() => void state?.signOut()}>
                Sign out
              </button>
            </>
          ) : account.configured ? (
            <button type="button" className="account-link" onClick={() => setStayLocal(false)}>
              Sign in to your online account instead
            </button>
          ) : (
            <span className="account-muted">Everything stays in this browser on this computer.</span>
          )}
        </div>
      </form>
    </main>
  );
};
