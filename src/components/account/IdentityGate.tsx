import React, { useEffect, useLayoutEffect } from 'react';
import { applyTheme, getInitialTheme, getThemePreference } from '../../lib/theme';
import { useSettings } from '../../lib/settings';
import { PeopleProvider, useLiferosIdentity, type PeopleState } from '../../lib/people';
import { isCompanionHost, reportCompanionState } from '../../lib/companion/host';
import { SignInScreen } from './SignInScreen';
import { NotSetUpScreen } from './NotSetUpScreen';
import { NewPasswordScreen } from './NewPasswordScreen';
import { ProfileSetup } from './ProfileSetup';

/**
 * Who is using LiferOS, before anything else shows: one sign-in for all of it (when the online account is set up),
 * then "Set up your profile" the first time, then `children` as that person. Without an online account it opens on
 * this computer's own profiles. LiferOS itself (App.tsx) and LiferCompanion's own LiferOS (CompanionApp.tsx) both
 * start here.
 */
export const IdentityGate: React.FC<{ children: (people: PeopleState) => React.ReactNode }> = ({ children }) => {
  const identity = useLiferosIdentity();
  const settings = useSettings();

  // The sign-in and setup screens follow the chosen look too.
  useLayoutEffect(() => {
    applyTheme(getInitialTheme(), getThemePreference());
  }, []);
  useEffect(() => {
    document.documentElement.toggleAttribute('data-reduce-motion', settings.reduceMotion);
  }, [settings.reduceMotion]);

  // Inside LiferCompanion (companion/host.ts): the phone shows the sign-in until this says it's ready.
  useEffect(() => {
    if (!isCompanionHost()) return;
    if (identity.status === 'signed-out' || identity.status === 'new-password' || identity.status === 'setup') reportCompanionState('signed-out');
    else if (identity.status === 'unconfigured') reportCompanionState('unconfigured');
    else if (identity.status === 'loading') reportCompanionState('loading');
  }, [identity.status]);

  if (identity.status === 'loading') {
    return (
      <main className="account-screen" aria-busy="true">
        <span className="t-subheadline" style={{ color: 'var(--text-muted)' }}>
          Opening LiferOS…
        </span>
      </main>
    );
  }
  if (identity.status === 'unconfigured') return <NotSetUpScreen />;
  if (identity.status === 'signed-out') return <SignInScreen client={identity.client} />;
  if (identity.status === 'new-password') return <NewPasswordScreen client={identity.client} />;
  if (identity.status === 'setup') return <ProfileSetup state={identity.state} />;

  const { status: _ready, ...people } = identity;
  return <PeopleProvider value={people}>{children(people)}</PeopleProvider>;
};
