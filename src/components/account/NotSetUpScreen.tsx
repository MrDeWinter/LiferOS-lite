import React from 'react';
import { LiferosLogo, LiferosName } from '../LiferosLogo';
import './account.css';

/**
 * The website before its online project is set: Netlify's VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY were
 * missing when it was built (docs/going-live.md, Part 3). Says so instead of opening an empty LiferOS.
 */
export const NotSetUpScreen: React.FC = () => (
  <main className="account-screen">
    <section className="account-card" aria-labelledby="not-set-up-title">
      <div className="account-brand">
        <LiferosLogo />
        <span className="t-headline">
          <LiferosName />
        </span>
      </div>
      <h1 id="not-set-up-title" className="t-title2 account-title">
        This LiferOS isn’t set up yet
      </h1>
      <p className="account-lead">
        The website doesn’t know its online account yet, so there’s nothing to sign in to. Whoever runs this LiferOS adds the project’s address and publishable key to the site’s settings on Netlify, then deploys it again.
      </p>
    </section>
  </main>
);
