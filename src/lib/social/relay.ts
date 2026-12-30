import { signedInHeaders } from '../supabase';
import type { PostedPart, PostPoll, SocialAccount, SocialProviderId, SocialSecret } from './types';

/**
 * Calls LiferOS's social relay (/api/liferos/social/<action>, vite-plugins/social/relay.mjs), which talks to
 * Mastodon and Bluesky for the browser. The account's sign-in goes with each request and on to its own server only.
 * Every message it can fail with is already plain words.
 */

const BASE = '/api/liferos/social/';

export class SocialProblem extends Error {
  constructor(
    message: string,
    /** The relay's answer, or 0 when it couldn't be reached. */
    readonly status = 0,
    /** A sign-in the relay renewed on the way: it has to be kept, or the old one (now used up) is all that is left. */
    readonly renewedSecret?: SocialSecret,
  ) {
    super(message);
  }
}

export interface CheckedAccount {
  handle: string;
  name: string;
  picture?: string;
  profileUrl?: string;
  server?: string;
  limits: { maxChars?: number; maxImages?: number };
}

/** Why a message didn't go, as the network told it. */
export type FailureKind = 'sign-in' | 'rate-limit' | 'temporary' | 'rejected';
export type PublishOutcome = { ok: true; posted: PostedPart; renewedSecret?: SocialSecret } | { ok: false; kind: FailureKind; message: string; retryAfter?: number; renewedSecret?: SocialSecret };

/** What the relay needs to sign in as an account. */
export function secretFor(provider: SocialProviderId, handle: string, secret: SocialSecret) {
  if (provider === 'bluesky') return { identifier: handle, appPassword: secret.appPassword };
  if (provider === 'mastodon') return { token: secret.token };
  // The networks that sign in with OAuth: the whole sign-in (tokens, and the app it was made with).
  return secret;
}

async function ask<T>(action: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(await signedInHeaders()) }, body: JSON.stringify(body) });
  } catch {
    throw new SocialProblem('Couldn’t reach LiferOS’s social relay. Check your internet connection.');
  }
  const json = (await res.json().catch(() => null)) as ({ error?: string } & T) | null;
  if (res.ok && json) return json;
  if (!json?.error && res.status === 404) throw new SocialProblem('Social needs LiferOS’s social relay, which comes with LiferOS on your computer. (The hosted version gets it when it’s set up.)', 404);
  throw new SocialProblem(json?.error ?? `The social relay answered ${res.status}.`, res.status);
}

/** Signs in to the account with what the person gave, and says who it is. */
export async function checkAccount(provider: SocialProviderId, input: { server?: string; handle?: string; secret: SocialSecret }): Promise<CheckedAccount> {
  // Networks that answer a refusal as data (Telegram, Discord, X, LinkedIn…) become a problem the dialog says, never an account.
  return orProblem(await ask<CheckedAccount | Failed>('check', { provider, server: input.server, secret: secretFor(provider, input.handle ?? '', input.secret) }));
}

export interface MessageToSend {
  text: string;
  pictures: { type: string; data: string; alt?: string }[];
  /** Instagram: public addresses the network fetches the pictures from (see outbox.ts), in place of `pictures`. */
  pictureUrls?: string[];
  /** LinkedIn: a poll on the first message. */
  poll?: PostPoll;
  /** LinkedIn: a document (base64) on the first message, with the title it is shown under. */
  document?: { type: string; data: string; title: string };
  /** What it answers, for the second message of a thread on: the one just before and the first. */
  replyTo?: { parent: PostedPart; root: PostedPart };
  /** The same for every try of this message: a server that can recognise a repeat then posts it once. */
  key: string;
  /** The time the message is stamped with; the same for every try, so a try that went through can be found. */
  createdAt: string;
  /** This isn't the first try: look for the message before posting it again. */
  recheck: boolean;
}

export async function publishMessage(account: SocialAccount, message: MessageToSend): Promise<PublishOutcome> {
  try {
    return await ask<PublishOutcome>('publish', { provider: account.provider, server: account.server, secret: secretFor(account.provider, account.handle, account.secret), ...message });
  } catch (error) {
    if (!(error instanceof SocialProblem)) throw error;
    // The relay itself couldn't be reached or refused: not the network's word, so try again later, unless it's final.
    return { ok: false, kind: error.status === 400 || error.status === 413 ? 'rejected' : 'temporary', message: error.message };
  }
}

export interface AccountMetrics {
  /** Null where the network doesn't tell (LinkedIn gives ordinary apps no numbers). */
  followers: number | null;
  following: number | null;
  posts: number | null;
  renewedSecret?: SocialSecret;
  /** By the id of the message on the network (a status id, a record's address): a message the network doesn't know is left out. */
  stats: Record<string, { likes: number; reposts: number; replies: number }>;
}

/** How many follow the account, and what people did with some of its messages. */
export async function fetchMetrics(account: SocialAccount, ids: string[]): Promise<AccountMetrics> {
  return orProblem(await ask<AccountMetrics | Failed>('metrics', { provider: account.provider, server: account.server, secret: secretFor(account.provider, account.handle, account.secret), ids }));
}

/** What the networks that sign in with OAuth answer when it didn't work: data, with the renewed sign-in if there was one. */
interface Failed {
  ok: false;
  kind: FailureKind;
  message: string;
  renewedSecret?: SocialSecret;
}

function orProblem<T>(answer: T | Failed): T {
  if (typeof answer === 'object' && answer !== null && (answer as Failed).ok === false) {
    const failed = answer as Failed;
    throw new SocialProblem(failed.message, failed.kind === 'sign-in' ? 401 : failed.kind === 'rejected' ? 400 : 502, failed.renewedSecret);
  }
  return answer as T;
}

/** An account already added, asked who it is: does its sign-in still work? (Mastodon and Bluesky from the server's reply, the others the same way.) */
export async function checkStoredAccount(account: SocialAccount): Promise<CheckedAccount & { renewedSecret?: SocialSecret }> {
  return orProblem(await ask<(CheckedAccount & { renewedSecret?: SocialSecret }) | Failed>('check', { provider: account.provider, server: account.server, secret: secretFor(account.provider, account.handle, account.secret) }));
}

// ---- Signing in with OAuth ---------------------------------------------------------------------------

/** What the page does with an account an OAuth sign-in gave: add it. */
export interface SignedInAccount {
  handle: string;
  name: string;
  picture?: string;
  profileUrl?: string;
  limits?: { maxChars?: number; maxImages?: number };
  secret: SocialSecret;
}

export const oauthStart = (provider: SocialProviderId, clientId: string, redirectUri: string) => ask<{ url: string; state: string; verifier: string }>('oauth-start', { provider, clientId, redirectUri });

export const oauthFinish = (input: { provider: SocialProviderId; clientId: string; clientSecret?: string; redirectUri: string; code: string; verifier: string }) => ask<{ accounts: SignedInAccount[] }>('oauth-finish', input);

/** The sign-in that came back in the person's own browser (the desktop app), or null when nothing came in this time; undefined where there is no such door (the website). */
export async function oauthWait(state: string, signal?: AbortSignal): Promise<{ code?: string; error?: string; error_description?: string } | null | undefined> {
  try {
    const res = await fetch(`${BASE}oauth-wait`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(await signedInHeaders()) }, body: JSON.stringify({ state }), signal });
    if (res.status === 404) return undefined;
    if (!res.ok) return null;
    return ((await res.json()) as { result: { code?: string; error?: string; error_description?: string } | null }).result;
  } catch {
    return null;
  }
}
