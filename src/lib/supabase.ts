import { useEffect, useState, useSyncExternalStore } from 'react';
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import { getSettings, useSettings } from './settings';
import { isWebEdition } from './edition';
import { withoutNul } from './jsonText';

/**
 * LiferOS's online account (Supabase): sign-in, and where the CRM lives once
 * it's online. Configured in Settings → Online setup (or baked into the
 * hosted build). Without it, everything keeps working in this browser.
 */

export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

export function supabaseConfig(settings = getSettings()): SupabaseConfig | null {
  // The website is built for one online project (Netlify's settings); a browser's own setting never moves it.
  const own = isWebEdition ? { supabaseUrl: '', supabaseAnonKey: '' } : settings;
  const url = (own.supabaseUrl || import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const anonKey = (own.supabaseAnonKey || import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();
  return url && anonKey ? { url, anonKey } : null;
}

/**
 * The signed-in person's sign-in for LiferOS's own server parts, sent with each request to them. The website's
 * functions (Mail, Mailjet, the job search) serve only people in this LiferOS; the desktop's own server ignores it.
 */
export async function signedInHeaders(): Promise<Record<string, string>> {
  const client = supabaseClient();
  if (!client) return {};
  try {
    const { data } = await client.auth.getSession();
    return data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {};
  } catch {
    return {};
  }
}

export { signedInNow } from './signedIn';

/** Every JSON request to the online database, with any NUL character taken out first (see `withoutNul`). */
const fetchWithoutNul: typeof fetch = (input, init) => {
  const body = init?.body;
  return fetch(input, typeof body === 'string' && body.includes('\\u0000') ? { ...init, body: withoutNul(body) } : init);
};

let cached: { key: string; client: SupabaseClient } | null = null;

export function supabaseClient(config: SupabaseConfig | null = supabaseConfig()): SupabaseClient | null {
  if (!config) return null;
  const key = `${config.url}|${config.anonKey}`;
  if (cached?.key !== key) {
    cached = { key, client: createClient(config.url, config.anonKey, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'liferos.supabase.auth' }, global: { fetch: fetchWithoutNul } }) };
  }
  return cached.client;
}

/** Checks a project URL and key before they're saved. */
export async function testSupabase(config: SupabaseConfig): Promise<string | null> {
  try {
    const response = await fetch(`${config.url}/auth/v1/settings`, { headers: { apikey: config.anonKey } });
    if (response.status === 401) return 'The key doesn’t belong to this project.';
    if (!response.ok) return `The project answered ${response.status}.`;
    return null;
  } catch {
    return 'No Supabase project answered at that address.';
  }
}

export interface OnlinePerson {
  id: string;
  email: string;
  name: string;
  avatar: string;
  /** Their own photo as a small data URL ('' for none; the profile pictures migration adds it). */
  picture: string;
  /** Profile columns (added by the profiles migration; empty until it has run). */
  role: string;
  title: string;
  color: string;
  prefs: Record<string, unknown>;
  progress: Record<string, unknown>;
}

/** The profile columns each person may change on their own row. */
export type OnlineProfilePatch = Partial<Pick<OnlinePerson, 'name' | 'avatar' | 'picture' | 'role' | 'title' | 'color' | 'prefs' | 'progress'>>;

export interface OnlineAccount {
  configured: boolean;
  client: SupabaseClient | null;
  /** undefined while the saved sign-in is being read. */
  session: Session | null | undefined;
  people: OnlinePerson[];
  /** Whether the people list has been read for this sign-in (or couldn't be). */
  peopleStatus: 'loading' | 'loaded' | 'failed';
  /** Opened from a "set a new password" link, and no new password chosen yet. */
  recovering: boolean;
}

// Who's in this LiferOS: one list for every screen, read again when someone may have joined.
let peopleNow: { key: string; people: OnlinePerson[]; failed?: boolean } = { key: '', people: [] };
const peopleListeners = new Set<() => void>();
let peopleSource: { key: string; client: SupabaseClient; at: number } | null = null;
const PEOPLE_FRESH_FOR = 30_000;

const PROFILE_COLUMNS = 'id, email, name, avatar, role, title, color, prefs, progress';
const PICTURE_COLUMNS = `${PROFILE_COLUMNS}, picture`;
const BASE_COLUMNS = 'id, email, name, avatar';
/** False when the project hasn't had the profiles setup yet (its columns are missing). */
let profilesReady = true;
export const onlineProfilesReady = () => profilesReady;
/** False when the project hasn't had the profile pictures setup yet: everything else about profiles still works. */
let picturesReady = true;
export const onlinePicturesReady = () => picturesReady;

const asPerson = (row: Partial<OnlinePerson>): OnlinePerson => ({
  id: row.id ?? '',
  email: row.email ?? '',
  name: row.name ?? '',
  avatar: row.avatar ?? '',
  picture: row.picture ?? '',
  role: row.role ?? '',
  title: row.title ?? '',
  color: row.color ?? '',
  prefs: row.prefs ?? {},
  progress: row.progress ?? {},
});

function loadPeople(client: SupabaseClient, key: string, force = false) {
  if (!force && peopleSource?.key === key && Date.now() - peopleSource.at < PEOPLE_FRESH_FOR) return;
  peopleSource = { key, client, at: Date.now() };
  void (async () => {
    // Profiles between members (20261208010000_liferos_profile_privacy.sql): everyone's name, picture, role and
    // title, and the rest (email, region, progress) only of yourself. Before that setup is run the table still
    // answers with everything.
    const seen = await client.rpc('liferos_people_seen');
    if (!seen.error && Array.isArray(seen.data)) {
      if (peopleSource?.key !== key) return;
      picturesReady = true;
      profilesReady = true;
      peopleNow = { key, people: (seen.data as Partial<OnlinePerson>[]).map(asPerson) };
      peopleListeners.forEach((listener) => listener());
      return;
    }
    const full = await client.from('liferos_people').select(PICTURE_COLUMNS).order('created_at');
    let data = full.data as Partial<OnlinePerson>[] | null;
    let error = full.error;
    picturesReady = !error;
    // A project set up before profile pictures: profiles without them.
    if (error && /column/i.test(error.message)) {
      const profiles = await client.from('liferos_people').select(PROFILE_COLUMNS).order('created_at');
      data = profiles.data as Partial<OnlinePerson>[] | null;
      error = profiles.error;
    }
    // A project set up before profiles existed: still show who's here.
    if (error && /column/i.test(error.message)) {
      profilesReady = false;
      const base = await client.from('liferos_people').select(BASE_COLUMNS).order('created_at');
      data = base.data as Partial<OnlinePerson>[] | null;
      error = base.error;
    } else if (!error) profilesReady = true;
    if (peopleSource?.key !== key) return;
    if (error) {
      // Keep what's known; with nothing known yet, say so (LiferOS still opens).
      if (peopleNow.key === key) return;
      peopleNow = { key, people: [], failed: true };
    } else peopleNow = { key, people: (data ?? []).map(asPerson) };
    peopleListeners.forEach((listener) => listener());
  })();
}

/** Everyone known right now (for work that runs after an await). */
export const currentOnlinePeople = (): OnlinePerson[] => peopleNow.people;

/** Saves your own profile; shown straight away, and put back if the save is refused. */
export async function saveOnlineProfile(client: SupabaseClient, personId: string, patch: OnlineProfilePatch): Promise<string | null> {
  const before = peopleNow;
  peopleNow = { ...peopleNow, people: peopleNow.people.map((p) => (p.id === personId ? { ...p, ...patch } : p)) };
  peopleListeners.forEach((listener) => listener());
  const { error } = await client.from('liferos_people').update(patch).eq('id', personId);
  if (!error) return null;
  peopleNow = before;
  peopleListeners.forEach((listener) => listener());
  if (/column/i.test(error.message)) return 'The online database needs the latest LiferOS setup first (Settings → Online setup).';
  if (patch.picture !== undefined && /liferos_people_picture/i.test(error.message)) return 'That picture is too big to save. Try another one.';
  return error.message;
}

/** Reads the people list again now (e.g. opening Share, when someone may just have joined). */
export function refreshOnlinePeople() {
  if (peopleSource) loadPeople(peopleSource.client, peopleSource.key, true);
}

const subscribePeople = (listener: () => void) => {
  peopleListeners.add(listener);
  return () => peopleListeners.delete(listener);
};

// ---- Opened from an email link ----------------------------------------------------------------

/**
 * Supabase's email links come back to LiferOS with what happened in the address:
 * `type=recovery` for "set a new password", or an error for a link that expired or
 * was already used. Read once, before the client takes the address in and clears it.
 */
const linkParams = new URLSearchParams(typeof window === 'undefined' ? '' : `${window.location.search.slice(1)}&${window.location.hash.slice(1)}`);

let recovering = linkParams.get('type') === 'recovery';
const recoveryListeners = new Set<() => void>();
function setRecovering(value: boolean) {
  if (recovering === value) return;
  recovering = value;
  recoveryListeners.forEach((listener) => listener());
}
const subscribeRecovery = (listener: () => void) => {
  recoveryListeners.add(listener);
  return () => recoveryListeners.delete(listener);
};

/** True while someone who opened a "set a new password" link hasn't chosen one yet. */
export const usePasswordRecovery = (): boolean => useSyncExternalStore(subscribeRecovery, () => recovering, () => recovering);

/** The new password is saved, or they chose to carry on with the one they have. */
export const finishPasswordRecovery = () => setRecovering(false);

/** Plain words for an email link that didn't work, when that's how LiferOS was opened. */
export function emailLinkProblem(): string | null {
  const code = linkParams.get('error_code');
  const description = linkParams.get('error_description');
  if (!code && !description) return null;
  if (code === 'otp_expired' || /expired|invalid/i.test(description ?? '')) return 'That email link has expired or was already used. Ask for a new one below.';
  return description || 'That email link didn’t work. Ask for a new one below.';
}

/** The signed-in account (if any) and the people in this LiferOS. */
export function useOnlineAccount(): OnlineAccount {
  const settings = useSettings();
  const config = supabaseConfig(settings);
  const client = supabaseClient(config);
  const [session, setSession] = useState<Session | null | undefined>(client ? undefined : null);

  useEffect(() => {
    if (!client) {
      setSession(null);
      return;
    }
    let alive = true;
    client.auth.getSession().then(({ data }) => {
      if (!alive) return;
      setSession(data.session);
      // A reset link that signed nobody in (expired or used) leaves nothing to finish.
      if (!data.session) setRecovering(false);
    });
    const { data } = client.auth.onAuthStateChange((event, next) => {
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      if (event === 'SIGNED_OUT') setRecovering(false);
      setSession(next);
    });
    return () => {
      alive = false;
      data.subscription.unsubscribe();
    };
  }, [client]);

  const userId = session?.user.id;
  const key = client && userId && config ? `${config.url}|${userId}` : '';
  useEffect(() => {
    if (!client || !key) return;
    loadPeople(client, key);
    // Someone may have joined while this tab was in the background.
    const onReturn = () => document.visibilityState === 'visible' && loadPeople(client, key);
    document.addEventListener('visibilitychange', onReturn);
    return () => document.removeEventListener('visibilitychange', onReturn);
  }, [client, key]);
  const known = useSyncExternalStore(subscribePeople, () => peopleNow);
  const people = key && known.key === key ? known.people : NO_PEOPLE;
  const peopleStatus = key && known.key === key ? (known.failed ? 'failed' : 'loaded') : 'loading';

  const recovery = usePasswordRecovery();

  return { configured: Boolean(client), client, session, people, peopleStatus, recovering: recovery };
}

const NO_PEOPLE: OnlinePerson[] = [];

/**
 * The shortest password LiferOS accepts for a new account or a changed password.
 * Keep it the same as Supabase → Authentication → Sign In / Providers → Email →
 * Minimum password length, which enforces it online.
 */
export const MIN_PASSWORD_LENGTH = 8;

/** Plain words for the errors people actually see when signing in. */
export function signInMessage(message: string): string {
  if (/invalid login credentials/i.test(message)) return 'That email and password don’t match.';
  if (/email not confirmed/i.test(message)) return 'Confirm your email first: open the link Supabase sent you, then sign in.';
  if (/invite-only/i.test(message)) return 'This LiferOS is invite-only. Ask its owner to add your email in Settings → People.';
  if (/(four|20) people/i.test(message)) return 'This LiferOS already has as many people as it takes (20).';
  if (/database error saving new user/i.test(message)) return 'This LiferOS is invite-only, or already full. Ask its owner.';
  if (/different from the old password/i.test(message)) return 'That’s the password you have now. Choose a different one.';
  const atLeast = /password should be at least (\d+)/i.exec(message);
  if (atLeast) return `Use a password of at least ${atLeast[1]} characters (longer is better).`;
  if (/not authorized|error sending (confirmation|recovery|magic link)/i.test(message))
    return 'The online account can’t email this address yet. The owner needs to set up email sending, or turn off email confirmation, in Supabase (see Settings → Online setup).';
  if (/rate limit/i.test(message)) return 'Too many tries. Wait a minute and try again.';
  if (/fetch|network/i.test(message)) return 'Couldn’t reach the online account. Check your internet connection, or the project address in Settings → Online setup.';
  return message;
}
