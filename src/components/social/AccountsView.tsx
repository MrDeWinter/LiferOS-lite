import React, { useRef, useState } from 'react';
import { Copy, ExternalLink, Lock, Pause, Play, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { usePeople } from '../../lib/people';
import { confirmAction } from '../../lib/confirm';
import { signInWithOAuth, redirectUriHere } from '../../lib/social/oauth';
import { PROVIDER_LIST, PROVIDERS } from '../../lib/social/providers';
import { checkAccount, checkStoredAccount, SocialProblem, type SignedInAccount } from '../../lib/social/relay';
import { addAccount, removeAccount, updateAccount, useSocialData, useSocialDevice } from '../../lib/social/store';
import type { SocialAccount, SocialProviderId } from '../../lib/social/types';
import { DialogButtons, FormField, TextInput, CrmDialog } from '../crm/forms';
import { AccountAvatar, whenText } from './parts';
import { SocialManagerCard } from './SocialManagerCard';
import { Spot } from '../illustrations/Spot';

/** Social → Accounts: the networks the person posts to, signed in from this device. */

const HELP: Partial<Record<SocialProviderId, React.ReactNode>> = {
  mastodon: (
    <ol className="social-help">
      <li>On your Mastodon server open <strong>Preferences → Development → New application</strong>.</li>
      <li>Name it “LiferOS” and tick <strong>write:statuses</strong>, <strong>write:media</strong> and <strong>read:accounts</strong>.</li>
      <li>Save it, open it and copy <strong>Your access token</strong> into the box below.</li>
    </ol>
  ),
  bluesky: (
    <ol className="social-help">
      <li>In Bluesky open <strong>Settings → Privacy and security → App passwords</strong>.</li>
      <li>Add one called “LiferOS” and copy it. Don’t use your real password: an app password can be taken away on its own.</li>
    </ol>
  ),
  x: (
    <ol className="social-help">
      <li>At <a href="https://developer.x.com/en/portal/dashboard" target="_blank" rel="noreferrer">developer.x.com <ExternalLink size={11} /></a> make a Project and an App.</li>
      <li>In the app’s <strong>User authentication settings</strong> turn on <strong>OAuth 2.0</strong>, with permission <strong>Read and write</strong>, and add the redirect address below as its <strong>Callback URI</strong>.</li>
      <li>Copy the app’s <strong>Client ID</strong> (and its <strong>Client Secret</strong>, if it has one) into the boxes below. X’s free access allows only a few posts a day; LiferOS waits when X says to.</li>
    </ol>
  ),
  linkedin: (
    <ol className="social-help">
      <li>At <a href="https://www.linkedin.com/developers/apps" target="_blank" rel="noreferrer">linkedin.com/developers <ExternalLink size={11} /></a> create an app (it needs a LinkedIn Page to belong to).</li>
      <li>On its <strong>Products</strong> tab both <strong>Share on LinkedIn</strong> and <strong>Sign In with LinkedIn using OpenID Connect</strong> must be under <em>Added products</em>. The second is what lets LiferOS know who you are, and it’s added with one click under <em>Available products</em>.</li>
      <li>On the <strong>Auth</strong> tab, under OAuth 2.0 settings, add the redirect address below to <strong>Authorized redirect URLs</strong>, then copy the <strong>Client ID</strong> and the <strong>Primary Client Secret</strong> here. LinkedIn’s sign-in lasts about 60 days; LiferOS says when to sign in again.</li>
    </ol>
  ),
  facebook: (
    <ol className="social-help">
      <li>At <a href="https://developers.facebook.com/apps" target="_blank" rel="noreferrer">developers.facebook.com <ExternalLink size={11} /></a> create an app of type <strong>Business</strong>, and add <strong>Facebook Login for Business</strong>.</li>
      <li>In its settings add the redirect address below as a <strong>Valid OAuth Redirect URI</strong>. While the app is in development mode it works for you and the people you add as testers, with no review.</li>
      <li>Copy the <strong>App ID</strong> and <strong>App Secret</strong> here, then pick which of your Pages to add.</li>
    </ol>
  ),
};

HELP.threads = (
  <ol className="social-help">
    <li>At <a href="https://developers.facebook.com/apps" target="_blank" rel="noreferrer">developers.facebook.com <ExternalLink size={11} /></a> make an app and add the <strong>Threads</strong> use case.</li>
    <li>In the use case’s settings add the redirect address below as a <strong>Redirect Callback URL</strong>. Under <strong>App roles → Roles</strong> add your own Threads account as a <strong>Threads Tester</strong>, then accept the invitation in Threads (Settings → Account → Website permissions). That is all a post to your own account needs; no review.</li>
    <li>Copy the <strong>Threads App ID</strong> and <strong>Threads App secret</strong> (not the Facebook ones) into the boxes below. Threads takes words only from LiferOS: it wants pictures at a public web address.</li>
  </ol>
);

HELP.instagram = (
  <ol className="social-help">
    <li>The Instagram account has to be a <strong>professional</strong> one (Business or Creator; free to switch): in the Instagram app, Settings → <strong>Account type and tools → Switch to professional account</strong>.</li>
    <li>At <a href="https://developers.facebook.com/apps" target="_blank" rel="noreferrer">developers.facebook.com <ExternalLink size={11} /></a> make an app, add the <strong>Instagram</strong> product and open <strong>API setup with Instagram login</strong>. Add your Instagram account there as a tester, and under <strong>Set up Instagram business login</strong> add the redirect address below as a <strong>Valid OAuth Redirect URI</strong>.</li>
    <li>Copy the <strong>Instagram app ID</strong> and <strong>Instagram app secret</strong> (they’re not the Facebook app’s) into the boxes below.</li>
    <li>A post needs a picture: up to 10 (a carousel), shaped between 4:5 and 1.91:1. LiferOS makes each a JPEG and hands it to Instagram through a temporary public address in your <strong>online account</strong>, deleted right after, so Instagram needs that account. Videos and stories aren’t offered yet.</li>
  </ol>
);

HELP.telegram = (
  <ol className="social-help">
    <li>In Telegram, message <a href="https://t.me/BotFather" target="_blank" rel="noreferrer">@BotFather <ExternalLink size={11} /></a>, send <strong>/newbot</strong>, choose a name, and copy the <strong>token</strong> it gives you.</li>
    <li>Add the bot to your channel as an <strong>administrator</strong> who may post messages (the channel → Administrators → Add administrator). For a group, add the bot as a member.</li>
    <li>Paste the token below, and the channel’s name like <strong>@mychannel</strong> (a private channel’s number works too).</li>
  </ol>
);

HELP.discord = (
  <ol className="social-help">
    <li>In Discord open the channel’s settings → <strong>Integrations → Webhooks → New Webhook</strong>.</li>
    <li>Name it, pick the channel, and press <strong>Copy Webhook URL</strong>.</li>
    <li>Paste it below. Whoever has that address can post in the channel, so LiferOS keeps it only on this device. A post never pings anyone: “@everyone” stays plain words.</li>
  </ol>
);

/** What the sign-in boxes call the app's two parts for each network. */
const APP_WORDS: Partial<Record<SocialProviderId, { id: string; secret: string; secretNeeded: boolean }>> = {
  x: { id: 'Client ID', secret: 'Client Secret (only if your app has one)', secretNeeded: false },
  linkedin: { id: 'Client ID', secret: 'Client Secret', secretNeeded: true },
  facebook: { id: 'App ID', secret: 'App Secret', secretNeeded: true },
  threads: { id: 'Threads App ID', secret: 'Threads App Secret', secretNeeded: true },
  instagram: { id: 'Instagram App ID', secret: 'Instagram App Secret', secretNeeded: true },
};

export const AccountDialog: React.FC<{ open: boolean; onClose: () => void; personId: string; again?: SocialAccount | null; onAdded?: (account: SocialAccount) => void }> = ({ open, onClose, personId, again, onAdded }) => {
  const [provider, setProvider] = useState<SocialProviderId>(again?.provider ?? 'mastodon');
  const [server, setServer] = useState(again?.server ?? '');
  // Bluesky is at bsky.social unless the account is on a server of its own.
  const [ownServer, setOwnServer] = useState(again?.provider === 'bluesky' && again.server && again.server !== 'https://bsky.social' ? again.server : '');
  const [handle, setHandle] = useState(again?.provider === 'bluesky' ? again.handle : again?.provider === 'telegram' ? again.secret.chatId ?? '' : '');
  const [secret, setSecret] = useState('');
  // The networks that sign in with OAuth: the person's own app, and (Facebook) the Pages to pick from.
  const [clientId, setClientId] = useState(again?.secret.clientId ?? '');
  const [clientSecret, setClientSecret] = useState(again?.secret.clientSecret ?? '');
  const [pages, setPages] = useState<SignedInAccount[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const cancel = useRef<AbortController | null>(null);

  const info = PROVIDERS[provider];
  const oauth = info.auth === 'oauth';
  const words = APP_WORDS[provider];

  const reset = () => {
    cancel.current?.abort();
    setSecret('');
    setPages(null);
    setPicked(new Set());
    setProblem(null);
    setBusy(false);
  };

  const keep = (found: SignedInAccount) => {
    const added = addAccount(personId, { provider, handle: found.handle, name: found.name, picture: found.picture, profileUrl: found.profileUrl, limits: found.limits, secret: found.secret });
    onAdded?.(added);
  };

  const submitToken = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const sign = provider === 'mastodon' ? { token: secret.trim() } : provider === 'telegram' ? { botToken: secret.trim(), chatId: handle.trim() } : provider === 'discord' ? { webhookUrl: secret.trim() } : { appPassword: secret.trim() };
      const own = provider === 'mastodon' ? server.trim() : provider === 'bluesky' ? ownServer.trim() || undefined : undefined;
      const who = await checkAccount(provider, { server: own, handle: handle.trim().replace(/^@/, ''), secret: sign });
      const added = addAccount(personId, { provider, handle: who.handle, name: who.name, picture: who.picture, profileUrl: who.profileUrl, server: who.server, limits: who.limits, secret: sign });
      onAdded?.(added);
      reset();
      onClose();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
      setBusy(false);
    }
  };

  const submitOAuth = async () => {
    setBusy(true);
    setProblem(null);
    const controller = new AbortController();
    cancel.current = controller;
    try {
      const found = await signInWithOAuth(provider, { clientId, clientSecret }, controller.signal);
      // Signing a Page in again picks that Page; adding a new one lets the person choose among their Pages.
      if (again && provider === 'facebook') {
        const same = found.find((f) => f.secret.pageId === again.secret.pageId);
        if (!same) throw new SocialProblem(`Facebook didn’t list “${again.name}” this time. Sign in with an account that manages it.`);
        keep(same);
        reset();
        return onClose();
      }
      if (found.length === 1) {
        keep(found[0]!);
        reset();
        return onClose();
      }
      setPages(found);
      setPicked(new Set(found.map((f) => f.secret.pageId ?? f.handle)));
      setBusy(false);
    } catch (error) {
      if (!controller.signal.aborted) setProblem(error instanceof Error ? error.message : String(error));
      setBusy(false);
    }
  };

  const addPicked = () => {
    for (const found of pages ?? []) if (picked.has(found.secret.pageId ?? found.handle)) keep(found);
    reset();
    onClose();
  };

  const ready = oauth ? clientId.trim() && (!words?.secretNeeded || clientSecret.trim()) : secret.trim() && (provider === 'mastodon' ? server.trim() : provider === 'discord' ? true : handle.trim());
  const settingsLink = provider === 'mastodon' && server.trim() ? `https://${server.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '')}/settings/applications` : undefined;
  const redirect = redirectUriHere();

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(redirect);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // the address is on screen to copy by hand
    }
  };

  const choosing = oauth && pages !== null;

  return (
    <CrmDialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          reset();
          onClose();
        }
      }}
      title={again ? `Sign ${again.name} in again` : 'Add an account'}
      description="Posts go out from this computer’s LiferOS. The sign-in stays on this device and is only ever sent to the network it belongs to."
      width={600}
      onSubmit={() => (choosing ? addPicked() : ready && !busy && void (oauth ? submitOAuth() : submitToken()))}
      footer={
        choosing ? (
          <DialogButtons onCancel={onClose} submitLabel={`Add ${picked.size} Page${picked.size === 1 ? '' : 's'}`} disabled={picked.size === 0} />
        ) : (
          <DialogButtons onCancel={onClose} submitLabel={busy ? (oauth ? `Waiting for ${info.name}…` : 'Checking…') : oauth ? `Sign in with ${info.name}…` : again ? 'Sign in' : 'Add account'} disabled={!ready || busy} />
        )
      }
    >
      {!again && (
        <div data-wide className="social-networks" role="radiogroup" aria-label="Network">
          {PROVIDER_LIST.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={provider === p.id} className="social-network" data-selected={provider === p.id ? '' : undefined} disabled={busy || choosing} onClick={() => (setProvider(p.id), setProblem(null))}>
              <AccountAvatar account={{ provider: p.id, name: p.name }} size={30} />
              <span>
                <strong>{p.name}</strong>
                <small>{p.signInWith}</small>
              </span>
            </button>
          ))}
        </div>
      )}

      {choosing ? (
        <div data-wide>
          <p className="social-note">Signed in. Which Pages should LiferOS post to?</p>
          <ul className="social-rows social-rows--plain">
            {pages!.map((found) => {
              const id = found.secret.pageId ?? found.handle;
              return (
                <li key={id}>
                  <label className="social-pick">
                    <input type="checkbox" checked={picked.has(id)} onChange={(e) => setPicked((s) => (e.target.checked ? new Set([...s, id]) : new Set([...s].filter((x) => x !== id))))} />
                    <AccountAvatar account={{ provider, name: found.name, picture: found.picture }} size={24} />
                    <span>{found.name}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>
      ) : (
        <>
          <div data-wide>{HELP[provider]}</div>
          {oauth ? (
            <>
              <div data-wide className="social-redirect">
                <span className="crm-form__label">Redirect address to register in your app</span>
                <div>
                  <code>{redirect}</code>
                  <button type="button" className="btn-modern-ghost" onClick={() => void copy()}>
                    <Copy size={13} /> {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>
              <FormField label={words!.id} wide>
                <TextInput value={clientId} onChange={(e) => setClientId(e.target.value)} autoComplete="off" spellCheck={false} autoFocus={!again} disabled={busy} />
              </FormField>
              <FormField label={words!.secret} wide>
                <TextInput type="password" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} autoComplete="off" spellCheck={false} disabled={busy} />
              </FormField>
              {busy && (
                <p data-wide className="social-note" role="status">
                  A window opened for {info.name}. Say yes there and this carries on by itself. If nothing opened, allow pop-ups for LiferOS.
                </p>
              )}
            </>
          ) : provider === 'mastodon' ? (
            <>
              <FormField label="Your server" hint="Like mastodon.social: the address you sign in at." wide>
                <TextInput value={server} onChange={(e) => setServer(e.target.value)} placeholder="mastodon.social" autoFocus={!again} disabled={Boolean(again)} />
              </FormField>
              {settingsLink && (
                <p data-wide className="social-note">
                  <a href={settingsLink} target="_blank" rel="noreferrer">
                    Open {new URL(settingsLink).host}’s applications page <ExternalLink size={12} />
                  </a>
                </p>
              )}
            </>
          ) : provider === 'telegram' ? (
            <FormField label="Channel or chat" hint="Like @mychannel, or a number for a private one." wide>
              <TextInput value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="@mychannel" autoFocus={!again} />
            </FormField>
          ) : provider === 'discord' ? null : (
            <>
              <FormField label="Your handle" hint="Like you.bsky.social" wide>
                <TextInput value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="you.bsky.social" autoFocus={!again} disabled={Boolean(again)} />
              </FormField>
              <details data-wide className="social-advanced" open={Boolean(ownServer)}>
                <summary>Your account is on its own server</summary>
                <FormField label="Server" hint="Only if you run your own Bluesky server. Everyone else leaves this empty." wide>
                  <TextInput value={ownServer} onChange={(e) => setOwnServer(e.target.value)} placeholder="pds.example.com" aria-label="Bluesky server" />
                </FormField>
              </details>
            </>
          )}
          {!oauth && (
            <FormField label={provider === 'mastodon' ? 'Access token' : provider === 'telegram' ? 'Bot token' : provider === 'discord' ? 'Webhook address' : 'App password'} wide>
              <TextInput type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="off" spellCheck={false} placeholder={provider === 'bluesky' ? 'xxxx-xxxx-xxxx-xxxx' : provider === 'telegram' ? '123456789:ABC…' : provider === 'discord' ? 'https://discord.com/api/webhooks/…' : ''} autoFocus={Boolean(again) || provider === 'discord'} />
            </FormField>
          )}
        </>
      )}
      {problem && (
        <p data-wide className="crm-banner social-inline-banner" data-tone="error" role="alert">
          {problem}
        </p>
      )}
    </CrmDialog>
  );
};

/** When an OAuth sign-in runs out, in words ("in 12 days", "today"); nothing when it doesn't run out. */
const runsOut = (account: SocialAccount): string | null => {
  const at = account.secret.expiresAt;
  if (!at || PROVIDERS[account.provider].auth !== 'oauth' || account.secret.refreshToken || account.secret.issuedAt) return null;
  const days = Math.ceil((at - Date.now()) / 86_400_000);
  if (days <= 0) return 'The sign-in has run out.';
  return days <= 14 ? `The sign-in runs out ${days === 1 ? 'tomorrow' : `in ${days} days`} (${whenText(new Date(at).toISOString()).split(',').slice(0, 2).join(',')}). Sign in again before then.` : null;
};

export const AccountsView: React.FC = () => {
  const { me } = usePeople();
  const device = useSocialDevice(me.id);
  const { posts } = useSocialData(me.id);
  const [adding, setAdding] = useState(false);
  const [signingIn, setSigningIn] = useState<SocialAccount | null>(null);
  const [checking, setChecking] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ id: string; text: string; bad?: boolean } | null>(null);

  const check = async (account: SocialAccount) => {
    setChecking(account.id);
    setNotice(null);
    try {
      const who = await checkStoredAccount(account);
      updateAccount(me.id, account.id, { needsSignIn: false, limits: who.limits, ...(who.renewedSecret ? { secret: who.renewedSecret } : {}) });
      setNotice({ id: account.id, text: 'Signed in and working.' });
    } catch (error) {
      updateAccount(me.id, account.id, { needsSignIn: true, ...(error instanceof SocialProblem && error.renewedSecret ? { secret: error.renewedSecret } : {}) });
      setNotice({ id: account.id, text: error instanceof Error ? error.message : String(error), bad: true });
    }
    setChecking(null);
  };

  const remove = async (account: SocialAccount) => {
    const waiting = posts.filter((p) => (p.status === 'scheduled' || p.status === 'draft') && p.accountIds.includes(account.id)).length;
    const ok = await confirmAction({
      title: `Remove ${account.name}?`,
      description: `${PROVIDERS[account.provider].name} (${account.handle}) is taken out of LiferOS and its sign-in forgotten here. Nothing on the network changes.${waiting ? ` ${waiting} draft or scheduled post${waiting === 1 ? '' : 's'} used it and will need another account.` : ''}`,
      confirmLabel: 'Remove',
    });
    if (ok) removeAccount(me.id, account.id);
  };

  return (
    <div className="crm-view">
      <header className="crm-page-header">
        <nav className="crm-breadcrumbs" aria-label="Breadcrumb">
          <span className="crm-breadcrumbs__current">Accounts</span>
        </nav>
        <div className="crm-page-header__actions">
          <button type="button" className="btn-modern-primary" onClick={() => setAdding(true)}>
            <Plus size={14} /> Add account
          </button>
        </div>
      </header>
      <div className="crm-view__body crm-view__body--padded social-scroll">
        <p className="social-privacy">
          <Lock size={13} /> Sign-ins stay on this device. They’re never saved online and no agent is ever shown one.
        </p>
        <ul className="social-accounts">
          <li>
            <SocialManagerCard personId={me.id} />
          </li>
        </ul>
        {device.accounts.length === 0 ? (
          <div className="crm-empty">
            <Spot kind="connect" />
            <strong>No accounts yet</strong>
            <p>Add a Mastodon, Bluesky, X, LinkedIn, Facebook Page, Threads, Instagram, Telegram or Discord account to start posting from LiferOS.</p>
            <button type="button" className="btn-modern-primary" onClick={() => setAdding(true)}>
              <Plus size={14} /> Add account
            </button>
          </div>
        ) : (
          <ul className="social-accounts">
            {device.accounts.map((a) => {
              const running = runsOut(a);
              return (
                <li key={a.id} className="social-account" data-warn={a.needsSignIn || running ? '' : undefined}>
                  <AccountAvatar account={a} size={40} />
                  <div className="social-account__who">
                    <strong>{a.name}</strong>
                    <span>
                      {PROVIDERS[a.provider].name} · {a.profileUrl ? <a href={a.profileUrl} target="_blank" rel="noreferrer">{a.handle}</a> : a.handle}
                    </span>
                    <span className="social-account__state">{a.needsSignIn ? 'Needs to be signed in again' : a.paused ? 'Paused: scheduled posts skip it' : 'Signed in'}</span>
                    {running && !a.needsSignIn && <span className="social-account__state" data-bad="">{running}</span>}
                    {notice?.id === a.id && (
                      <span className="social-account__state" data-bad={notice.bad ? '' : undefined} role={notice.bad ? 'alert' : 'status'}>
                        {notice.text}
                      </span>
                    )}
                  </div>
                  <div className="social-account__actions">
                    {(a.needsSignIn || running) && (
                      <button type="button" className="btn-modern-primary" onClick={() => setSigningIn(a)}>
                        Sign in again
                      </button>
                    )}
                    <button type="button" className="btn-modern-ghost" onClick={() => void check(a)} disabled={checking === a.id}>
                      <RefreshCw size={13} className={checking === a.id ? 'mail-spin' : undefined} /> Check
                    </button>
                    <button type="button" className="btn-modern-ghost" onClick={() => updateAccount(me.id, a.id, { paused: !a.paused })}>
                      {a.paused ? <Play size={13} /> : <Pause size={13} />} {a.paused ? 'Resume' : 'Pause'}
                    </button>
                    <button type="button" className="crm-icon-btn" onClick={() => void remove(a)} aria-label={`Remove ${a.name}`} title="Remove">
                      <Trash2 size={14} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {adding && <AccountDialog open onClose={() => setAdding(false)} personId={me.id} />}
      {signingIn && <AccountDialog open onClose={() => setSigningIn(null)} personId={me.id} again={signingIn} />}
    </div>
  );
};
