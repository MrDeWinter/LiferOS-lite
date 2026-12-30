import type { PersonId } from '../../types';
import { personStore } from '../mail/localStore';
import { signedInHeaders } from '../supabase';
import { redirectUriHere, waitForReturn } from '../social/oauth';

/**
 * The person's Google account in LiferOS (Settings → Calendar → Google): their own Google Cloud app (Client ID and
 * secret) and the sign-in it gave, kept on this device like every other key, never online and never in an answer
 * to an agent. It makes Google Meet links for meetings and keeps the Google calendars they pick in step with
 * LiferOS's calendar both ways. Calls go through LiferOS's Google relay (vite-plugins/google/relay.mjs), which
 * renews the sign-in when it's about to run out and hands the renewed one back; it's kept at once.
 */

export interface GoogleSecret {
  clientId: string;
  clientSecret: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

export interface GoogleAccount {
  email: string;
  name?: string;
  secret: GoogleSecret;
  /** What Google allowed. */
  calendar: boolean;
  meet: boolean;
  /** Google Docs and Sheets allowed (asked for the first time the Workspace opens or saves one). */
  drive?: boolean;
  connectedAt: string;
  /** The sign-in stopped working: connect again. */
  needsSignIn?: boolean;
  problem?: string;
}

interface GoogleState {
  /** The person's own Google Cloud app, kept to connect (again). */
  app: { clientId: string; clientSecret: string } | null;
  account: GoogleAccount | null;
}

const store = personStore<GoogleState>('liferos.google.v1', { app: null, account: null });

export const googleOf = (personId: PersonId) => store.read(personId);
export const useGoogle = (personId: PersonId) => store.use(personId);
export const setGoogleApp = (personId: PersonId, app: GoogleState['app']) => store.update(personId, (s) => ({ ...s, app }));
export const forgetGoogle = (personId: PersonId) => store.update(personId, (s) => ({ ...s, account: null }));
const setAccount = (personId: PersonId, account: GoogleAccount | null) => store.update(personId, (s) => ({ ...s, account }));

export class GoogleProblem extends Error {
  constructor(
    message: string,
    readonly kind: 'sign-in' | 'rate-limit' | 'temporary' | 'rejected' | 'other' = 'other',
  ) {
    super(message);
  }
}

async function relay<T>(action: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/liferos/google/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(await signedInHeaders()) }, body: JSON.stringify(body) });
  } catch {
    throw new GoogleProblem('LiferOS’s Google relay couldn’t be reached. Is LiferOS still running?', 'temporary');
  }
  const json = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (res.status === 404 && !json?.error) throw new GoogleProblem('Google needs LiferOS’s Google relay, which this LiferOS doesn’t have yet.');
  if (!res.ok || !json) throw new GoogleProblem(json?.error ?? `The Google relay answered ${res.status}.`);
  return json;
}

/** Signs in with Google through the person's own app; keeps the account on this device. */
/** `wants.drive` also asks for Google Docs and Sheets; `wants.calendar: false` asks only for that (what was allowed before stays). */
export async function connectGoogle(personId: PersonId, app: { clientId: string; clientSecret: string }, signal: AbortSignal, wants: { drive?: boolean; calendar?: boolean } = {}): Promise<GoogleAccount> {
  setGoogleApp(personId, { clientId: app.clientId.trim(), clientSecret: app.clientSecret.trim() });
  const redirectUri = redirectUriHere();
  const start = await relay<{ url: string; state: string; verifier: string }>('oauth-start', { clientId: app.clientId.trim(), redirectUri, drive: wants.drive === true || googleOf(personId).account?.drive === true, calendar: wants.calendar });
  const popup = window.open(start.url, 'liferos-google-oauth', 'popup=yes,width=560,height=760');
  const back = await waitForReturn(start.state, popup, signal);
  popup?.close();
  if (back.error || !back.code) throw new GoogleProblem(`Google didn’t sign you in${back.error_description || back.error ? `: ${back.error_description ?? back.error}` : ''}.`, 'sign-in');
  const done = await relay<{ secret: GoogleSecret; email: string; name?: string; calendar: boolean; meet: boolean; drive?: boolean }>('oauth-finish', {
    clientId: app.clientId.trim(),
    clientSecret: app.clientSecret.trim(),
    redirectUri,
    code: back.code,
    verifier: start.verifier,
  });
  const account: GoogleAccount = { email: done.email, name: done.name, secret: done.secret, calendar: done.calendar, meet: done.meet, drive: done.drive === true, connectedAt: new Date().toISOString() };
  setAccount(personId, account);
  return account;
}

interface Answer {
  ok: boolean;
  kind?: 'sign-in' | 'rate-limit' | 'temporary' | 'rejected';
  message?: string;
  /** Google Docs isn't allowed for this sign-in (yet). */
  needsDrive?: boolean;
  renewedSecret?: GoogleSecret;
}

/** One call with the person's Google sign-in: a renewed sign-in is kept first, a refused one marks the account. */
export async function googleCall<T extends object>(personId: PersonId, action: string, body: Record<string, unknown> = {}): Promise<T> {
  const account = googleOf(personId).account;
  if (!account) throw new GoogleProblem('Google isn’t connected. Connect it in Settings → Calendar.', 'sign-in');
  const answer = await relay<T & Answer>(action, { ...body, secret: account.secret });
  if (answer.renewedSecret) {
    const now = googleOf(personId).account;
    if (now) setAccount(personId, { ...now, secret: answer.renewedSecret, needsSignIn: false, problem: undefined });
  }
  if (!answer.ok) {
    if (answer.kind === 'sign-in') {
      const now = googleOf(personId).account;
      if (now) setAccount(personId, { ...now, needsSignIn: true, problem: answer.message });
    }
    if (answer.needsDrive) {
      const now = googleOf(personId).account;
      if (now) setAccount(personId, { ...now, drive: false });
    }
    throw new GoogleProblem(answer.message ?? 'Google refused it.', answer.kind ?? 'other');
  }
  return answer;
}

/** A Google Meet link of the person's own, for a meeting. */
export async function newMeetLink(personId: PersonId): Promise<{ url: string; code?: string }> {
  const got = await googleCall<{ url: string; code?: string }>(personId, 'meet');
  return { url: got.url, code: got.code };
}

export const googleReady = (personId: PersonId) => {
  const a = googleOf(personId).account;
  return Boolean(a && !a.needsSignIn);
};
