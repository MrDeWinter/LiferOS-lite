/**
 * The page a social network sends the person back to after they said yes (or no) to LiferOS: LiferOS's own front page with
 * `?code=…&state=liferos-social.…` on it. It isn't LiferOS: it hands the answer to the page that asked and says it is done,
 * so the whole app doesn't open in a small window. Answers true when this is such a page.
 *
 *  - in a browser, the window was opened by the page that asked: the answer goes back to it (postMessage);
 *  - in the desktop app the sign-in is in the person's own browser: the answer is left at LiferOS's server
 *    (oauth-result), where the app's window collects it.
 */

const OAUTH_MESSAGE = 'liferos-social-oauth';

export function handleOAuthReturn(): boolean {
  const params = new URLSearchParams(window.location.search);
  const state = params.get('state') ?? '';
  if (!state.startsWith('liferos-social.') || !(params.has('code') || params.has('error'))) return false;
  const answer = { type: OAUTH_MESSAGE, state, code: params.get('code') ?? undefined, error: params.get('error') ?? undefined, error_description: params.get('error_description') ?? undefined };

  try {
    window.opener?.postMessage(answer, window.location.origin);
  } catch {
    // no window to tell: the server's door is the other way
  }
  void fetch('/api/liferos/social/oauth-result', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(answer) }).catch(() => undefined);

  // The address no longer carries the code.
  window.history.replaceState(null, '', window.location.pathname);
  document.title = 'Signed in · LiferOS';
  document.body.textContent = '';
  const note = document.createElement('p');
  note.textContent = answer.error ? 'The sign-in didn’t go through. You can close this window and try again in LiferOS.' : 'You’re signed in. You can close this window and go back to LiferOS.';
  note.style.cssText = 'font-family: system-ui, sans-serif; font-size: 16px; text-align: center; margin: 3rem 1rem; color: #888;';
  document.body.append(note);
  window.setTimeout(() => window.close(), 800);
  return true;
}
