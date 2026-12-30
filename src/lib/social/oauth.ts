import { oauthFinish, oauthStart, oauthWait, SocialProblem, type SignedInAccount } from './relay';
import { PROVIDERS } from './providers';
import type { SocialProviderId } from './types';

/**
 * Signing an account in with OAuth (X, LinkedIn, Facebook): the person's own developer app, LiferOS's address as its
 * redirect address, a window for the network's "allow LiferOS?" page, and the code that comes back turned into the
 * account's sign-in by the relay. The page keeps PKCE's secret (the verifier) until then; nothing is stored by the relay.
 *
 * Two ways the answer gets back to the page that asked: in a browser, the window opened for the sign-in sends it with
 * postMessage (oauthReturn.ts); in the desktop app the sign-in opens in the person's own browser, so the page that comes
 * back leaves the code at LiferOS's own server (oauth-result) and this page collects it (oauth-wait).
 */

export const OAUTH_MESSAGE = 'liferos-social-oauth';
const WAIT_LIMIT_MS = 5 * 60 * 1000;

/** The address every OAuth app is told to send people back to: LiferOS's own front page. */
export const redirectUriHere = () => `${window.location.origin}/`;

interface Returned {
  code?: string;
  error?: string;
  error_description?: string;
}

/** Waits for the sign-in's answer: from the window opened for it, or (in the desktop app) from LiferOS's server. Google's sign-in uses it too. */
export function waitForReturn(state: string, popup: Window | null, signal: AbortSignal): Promise<Returned> {
  return new Promise((resolve, reject) => {
    let finished = false;
    const end = (fn: () => void) => {
      if (finished) return;
      finished = true;
      window.removeEventListener('message', onMessage);
      window.clearInterval(watch);
      window.clearTimeout(limit);
      fn();
    };
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; state?: string } & Returned;
      if (event.origin !== window.location.origin || data?.type !== OAUTH_MESSAGE || data.state !== state) return;
      end(() => resolve(data));
    };
    window.addEventListener('message', onMessage);
    const limit = window.setTimeout(() => end(() => reject(new SocialProblem('The sign-in took too long. Try again.'))), WAIT_LIMIT_MS);
    signal.addEventListener('abort', () => end(() => reject(new SocialProblem('The sign-in was cancelled.'))));

    // The server's door: where the desktop app's sign-in leaves its answer. The website has none (it answers 404).
    void (async () => {
      while (!finished) {
        const got = await oauthWait(state, signal);
        if (got === undefined) {
          if (!popup) end(() => reject(new SocialProblem('Your browser blocked the sign-in window. Allow pop-ups for LiferOS and try again.')));
          return;
        }
        if (got) return end(() => resolve(got));
      }
    })();

    // A window the person closed without answering ends the wait (where there is a window to watch).
    const watch = window.setInterval(() => {
      if (popup?.closed) window.setTimeout(() => end(() => reject(new SocialProblem('The sign-in window was closed before you finished.'))), 1500);
    }, 1000);
  });
}

/**
 * Signs in with the network and answers the accounts it gave (one for X and LinkedIn, one for each Page for Facebook). The
 * person's own developer app is `clientId` (and `clientSecret`). Throws a SocialProblem saying what went wrong in words.
 */
export async function signInWithOAuth(provider: SocialProviderId, app: { clientId: string; clientSecret?: string }, signal: AbortSignal): Promise<SignedInAccount[]> {
  const redirectUri = redirectUriHere();
  const start = await oauthStart(provider, app.clientId.trim(), redirectUri);
  const popup = window.open(start.url, 'liferos-social-oauth', 'popup=yes,width=640,height=800');
  const back = await waitForReturn(start.state, popup, signal);
  popup?.close();
  if (back.error || !back.code) {
    throw new SocialProblem(`${PROVIDERS[provider].name} didn’t sign you in${back.error_description || back.error ? `: ${back.error_description ?? back.error}` : ''}.`);
  }
  const done = await oauthFinish({ provider, clientId: app.clientId.trim(), clientSecret: app.clientSecret?.trim() || undefined, redirectUri, code: back.code, verifier: start.verifier });
  return done.accounts;
}
