import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Cloud, Copy, ExternalLink, Eye, EyeOff, Loader2 } from 'lucide-react';
import { updateSettings, useSettings } from '../../lib/settings';
import { supabaseConfig, testSupabase, useOnlineAccount } from '../../lib/supabase';
import { usePeople } from '../../lib/people';
import { isWebEdition } from '../../lib/edition';
import { SectionHead } from './SectionHead';
import { KeysOnlineSwitch } from './KeysInAccountCard';

/**
 * Settings → Online setup: connecting LiferOS to a Supabase project (its
 * address and public key) and the database setup to run there. Shown to
 * anyone before it's set up, and to the owner after.
 */

const SUPABASE_DASHBOARD = 'https://supabase.com/dashboard';

// Every database change LiferOS has, in order. Running them again is safe.
const MIGRATIONS = import.meta.glob('../../../supabase/migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const SETUP_SQL = Object.entries(MIGRATIONS)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([file, sql]) => `-- ==== ${file.split('/').pop()} ====\n${sql}`)
  .join('\n\n');

export const OnlineSetupSection: React.FC = () => {
  const settings = useSettings();
  const account = useOnlineAccount();
  const { mode, profilesReady } = usePeople();
  const [url, setUrl] = useState(settings.supabaseUrl);
  const [key, setKey] = useState(settings.supabaseAnonKey);
  const [reveal, setReveal] = useState(false);
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // The website is always the project it was built for (Netlify's settings).
  const fromBuild = isWebEdition || (!settings.supabaseUrl && Boolean(supabaseConfig()));
  useEffect(() => {
    setUrl(settings.supabaseUrl);
    setKey(settings.supabaseAnonKey);
  }, [settings.supabaseUrl, settings.supabaseAnonKey]);

  const save = async () => {
    const config = { url: url.trim().replace(/\/+$/, ''), anonKey: key.trim() };
    if (!config.url || !config.anonKey) {
      updateSettings({ supabaseUrl: '', supabaseAnonKey: '' });
      setProblem(null);
      return;
    }
    setChecking(true);
    const issue = await testSupabase(config);
    setChecking(false);
    setProblem(issue);
    if (!issue) updateSettings({ supabaseUrl: config.url, supabaseAnonKey: config.anonKey });
  };

  const copySetup = async () => {
    try {
      await navigator.clipboard.writeText(SETUP_SQL);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setProblem('Couldn’t copy. The setup is also in supabase/migrations in the LiferOS folder.');
    }
  };

  return (
    <>
      <SectionHead
        title="Online setup"
        scope="Shared by everyone in this LiferOS"
        intro="Optional. With it, everyone signs in to their own account and LiferOS is the same on every device; without it, LiferOS stays on this computer."
      />
      {mode === 'online' && !profilesReady && (
        <p className="settings-note" data-tone="error">
          <AlertCircle size={13} /> This project needs the latest setup (profiles were added). Copy the setup below and run it in the project’s SQL editor; it’s safe to run again.
        </p>
      )}
      <section className="settings-card">
        <div className="settings-card__head">
          <span className="settings-card__icon" style={{ background: 'linear-gradient(145deg, #3ecf8e, #1f7a53)' }}>
            <Cloud size={16} />
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="t-headline">Supabase project</div>
            <div className="t-footnote">Where LiferOS keeps your accounts and what you share online.</div>
          </div>
          {account.configured ? (
            <span className="settings-status" data-ok>
              <CheckCircle2 size={13} /> Connected
            </span>
          ) : (
            <span className="settings-status">Not connected</span>
          )}
        </div>
        {fromBuild ? (
          <p className="settings-note">This LiferOS was built with its project already set, so there’s nothing to fill in here.</p>
        ) : (
          <>
            <label className="settings-field">
              <span className="settings-field__label">Project address</span>
              <span className="settings-input-row">
                <input className="settings-input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://xxxx.supabase.co" spellCheck={false} />
              </span>
            </label>
            <label className="settings-field">
              <span className="settings-field__label">Public (anon) key</span>
              <span className="settings-input-row">
                <input className="settings-input" type={reveal ? 'text' : 'password'} value={key} onChange={(e) => setKey(e.target.value)} placeholder="eyJ…" spellCheck={false} />
                <button type="button" className="icon-btn" onClick={() => setReveal((v) => !v)} aria-label={reveal ? 'Hide key' : 'Show key'} title={reveal ? 'Hide key' : 'Show key'}>
                  {reveal ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
                <button type="button" className="btn-modern-primary" onClick={save} disabled={checking}>
                  {checking ? <Loader2 size={13} className="spin" /> : null} {url.trim() || key.trim() ? 'Save and check' : 'Disconnect'}
                </button>
              </span>
            </label>
            {mode === 'local' && <p className="settings-note">Once it’s saved, LiferOS asks you to sign in, or to create the first account.</p>}
          </>
        )}
        {problem && (
          <p className="settings-note" data-tone="error">
            {problem}
          </p>
        )}
      </section>

      <section className="settings-card">
        <div className="t-headline">Setting it up</div>
        <ol className="settings-steps">
          <li>
            Create a free project at{' '}
            <a href={SUPABASE_DASHBOARD} target="_blank" rel="noreferrer" className="settings-link">
              supabase.com <ExternalLink size={11} />
            </a>
            . In its Project Settings → API, copy the project address and the <em>anon public</em> key into the fields above.
          </li>
          <li>
            Open the project’s SQL editor, paste the setup and run it. Run it again whenever LiferOS gets an update; it’s safe to run more than once.{' '}
            <button type="button" className="settings-link settings-link--button" onClick={copySetup}>
              <Copy size={11} /> {copied ? 'Copied' : 'Copy the setup'}
            </button>
          </li>
          <li>
            In Authentication → Sign In / Providers → Email, turn off <em>Confirm email</em>. Supabase’s own email service only reaches the project’s team, so without this the others can’t create
            their accounts. (To keep confirmation emails, set up your own email sending under Authentication → Emails → SMTP instead.)
          </li>
          <li>Create the first account on LiferOS’s sign-in screen: it owns this LiferOS. Then invite the others in Settings → People.</li>
        </ol>
        <p className="settings-note">The public key is meant to be public: the database’s own rules decide who sees what. Never paste the “service role” key anywhere in LiferOS.</p>
      </section>
      <KeysOnlineSwitch />
    </>
  );
};
