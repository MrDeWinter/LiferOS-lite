import { useSyncExternalStore } from 'react';
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { DamagedVault, WrongPassword, fingerprint, lockKey, newVaultId, newVaultKey, openWith, sealWith, unlockKey, type VaultLock } from './crypto';
import { planSync, type SyncBase, type VaultEntries } from './merge';
import { VAULT_NAMES, readLocal, writeLocal } from './local';

/**
 * Keys that follow a person's account (2026-12-29; crypto.ts says how they're sealed, merge.ts how devices agree,
 * local.ts what follows). One per window, connected by VaultHost for whoever is signed in online.
 *
 * - The owner's switch (Settings → Online setup) decides whether anyone may keep keys online; off, nothing goes.
 * - Each person turns it on for themselves with their password, which makes their vault. A new device opens it when
 *   they sign in there (SignInScreen hands the password over once, `openAfterSignIn`); a device already signed in asks
 *   for the password once (Settings → Keys & connections).
 * - Open, this device's keys and the account's are kept the same: every few seconds a change here is sent, and a change
 *   from another device (live, or read again on return) is written here so open screens show it at once.
 * - The vault key is kept on this device (IndexedDB), as the keys themselves already are; signing out forgets it.
 */

export type VaultStatus = 'off' | 'loading' | 'not-allowed' | 'none' | 'locked' | 'open' | 'error';

export interface VaultState {
  status: VaultStatus;
  personId: string | null;
  /** The owner's switch. */
  allowed: boolean;
  /** Whether the person is this LiferOS's owner (they flip the switch). */
  owner: boolean;
  /** When the account's copy last changed. */
  savedAt: string | null;
  /** The vault was made again elsewhere (a forgotten password): this device's key no longer opens it. */
  remade: boolean;
  problem: string | null;
  /** The online setup doesn't have the vault yet (its migration hasn't been run). */
  missing: boolean;
}

const EMPTY: VaultState = { status: 'off', personId: null, allowed: false, owner: false, savedAt: null, remade: false, problem: null, missing: false };

let state: VaultState = EMPTY;
const listeners = new Set<() => void>();
function set(next: VaultState) {
  state = next;
  for (const l of listeners) l();
}
export const vaultState = () => state;
export const useVault = <T>(select: (s: VaultState) => T): T =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => select(state),
    () => select(EMPTY),
  );

// ---- The vault key on this device ---------------------------------------------------------------------------------

interface KeptKey {
  vaultId: string;
  raw: Uint8Array<ArrayBuffer>;
}

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('liferos-vault', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('keys');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}
async function keptKey(personId: string): Promise<KeptKey | null> {
  try {
    const d = await db();
    return await new Promise((resolve) => {
      const r = d.transaction('keys').objectStore('keys').get(personId);
      r.onsuccess = () => {
        const v = r.result as KeptKey | undefined;
        resolve(v && typeof v.vaultId === 'string' && v.raw instanceof Uint8Array && v.raw.length === 32 ? v : null);
      };
      r.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}
async function keepKey(personId: string, key: KeptKey | null): Promise<void> {
  const d = await db();
  await new Promise<void>((resolve, reject) => {
    const t = d.transaction('keys', 'readwrite');
    if (key) t.objectStore('keys').put(key, personId);
    else t.objectStore('keys').delete(personId);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}

// What both sides had at the last sync, as fingerprints (never the keys), per person on this device.
const baseKey = (personId: string) => `liferos.vault.base.v1.${personId}`;
function readBase(personId: string, vaultId: string): SyncBase | null {
  try {
    const b = JSON.parse(localStorage.getItem(baseKey(personId)) ?? 'null') as SyncBase | null;
    return b && b.vaultId === vaultId && b.prints && b.dirty ? b : null;
  } catch {
    return null;
  }
}
function writeBase(personId: string, base: SyncBase | null) {
  try {
    if (base) localStorage.setItem(baseKey(personId), JSON.stringify(base));
    else localStorage.removeItem(baseKey(personId));
  } catch {
    // storage blocked: the next sync compares again
  }
}

// ---- The account's copy ---------------------------------------------------------------------------------------------

interface VaultRow {
  vault_id: string;
  lock: VaultLock;
  iv: string;
  data: string;
  version: number;
  updated_at: string;
}
interface Sealed {
  v: 1;
  entries: VaultEntries;
}

const missingTable = (e: { code?: string; message: string }) => e.code === '42P01' || e.code === 'PGRST205' || e.code === 'PGRST202' || /does not exist|Could not find the (table|function)/i.test(e.message);

let client: SupabaseClient | null = null;
let channel: RealtimeChannel | null = null;
let ticker: ReturnType<typeof setInterval> | null = null;
let key: KeptKey | null = null;
let lastPrints = '';

async function readRow(c: SupabaseClient, personId: string): Promise<VaultRow | null> {
  const { data, error } = await c.from('liferos_vaults').select('vault_id, lock, iv, data, version, updated_at').eq('person_id', personId).maybeSingle();
  if (error) throw error;
  return (data as VaultRow | null) ?? null;
}
async function readAllowed(c: SupabaseClient): Promise<boolean> {
  const { data, error } = await c.from('liferos_options').select('keys_online').maybeSingle();
  if (error) throw error;
  return Boolean((data as { keys_online?: boolean } | null)?.keys_online);
}

/** Connects this window's vault for the person signed in online (null: no online account, nothing follows). */
export async function connectVault(personId: string | null, online: SupabaseClient | null, owner = false): Promise<void> {
  if (state.personId === personId && client === online && state.status !== 'off') return;
  disconnect();
  client = online;
  if (!personId || !online) return set({ ...EMPTY, personId });
  set({ ...EMPTY, status: 'loading', personId, owner });
  channel = online
    .channel(`liferos-vault-${personId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'liferos_vaults' }, () => void reload())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'liferos_options' }, () => void reload())
    .subscribe();
  // A change made here goes within a few seconds; one made elsewhere while away is read on return.
  ticker = setInterval(() => void syncIfChangedHere(), 4000);
  document.addEventListener('visibilitychange', onVisible);
  await reload();
}

function disconnect() {
  if (channel && client) void client.removeChannel(channel);
  channel = null;
  if (ticker) clearInterval(ticker);
  ticker = null;
  document.removeEventListener('visibilitychange', onVisible);
  key = null;
  lastPrints = '';
}
const onVisible = () => {
  if (document.visibilityState === 'visible') void reload();
};

/** Reads the switch and the account's copy again, and syncs if it's open here. */
async function reload(): Promise<void> {
  const c = client;
  const personId = state.personId;
  if (!c || !personId) return;
  try {
    const allowed = await readAllowed(c);
    const row = await readRow(c, personId);
    if (state.personId !== personId || client !== c) return;
    if (!row) {
      // Taken out (here, on another device, or by the owner's switch): this device keeps its keys, and its key to a
      // vault that's gone is forgotten.
      if (key || (await keptKey(personId))) await keepKey(personId, null);
      key = null;
      writeBase(personId, null);
      return set({ ...state, status: allowed ? 'none' : 'not-allowed', allowed, savedAt: null, remade: false, problem: null, missing: false });
    }
    key ??= await keptKey(personId);
    if (!key || key.vaultId !== row.vault_id) {
      const remade = Boolean(key && key.vaultId !== row.vault_id);
      key = null;
      return set({ ...state, status: 'locked', allowed, savedAt: row.updated_at, remade, problem: null, missing: false });
    }
    set({ ...state, status: 'open', allowed, savedAt: row.updated_at, remade: false, missing: false });
    await sync(row);
  } catch (error) {
    const e = error as { code?: string; message?: string };
    if (missingTable({ code: e.code, message: e.message ?? '' })) return set({ ...state, status: 'not-allowed', allowed: false, missing: true, problem: null });
    set({ ...state, status: state.status === 'open' ? 'open' : 'error', problem: 'Your keys’ online copy couldn’t be read. LiferOS tries again when you come back.' });
  }
}

let syncing: Promise<void> | null = null;

/** Sends a change made here, when there is one. */
async function syncIfChangedHere(): Promise<void> {
  if (state.status !== 'open' || !state.personId || syncing) return;
  const local = readLocal(state.personId);
  const prints = JSON.stringify(await printsOf(local));
  if (prints === lastPrints) return;
  void sync(null);
}

async function printsOf(values: Record<string, string | null>): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const { name } of VAULT_NAMES) out[name] = await fingerprint(values[name] ?? null);
  return out;
}

/** One sync: this device's keys and the account's made the same. Saves wait their turn; a clash reads again once. */
function sync(known: VaultRow | null): Promise<void> {
  if (syncing) return syncing;
  syncing = (async () => {
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        if (await syncOnce(attempt === 0 ? known : null)) return;
      }
    } finally {
      syncing = null;
    }
  })();
  return syncing;
}

async function syncOnce(known: VaultRow | null): Promise<boolean> {
  const c = client;
  const personId = state.personId;
  const k = key;
  if (!c || !personId || !k || state.status !== 'open') return true;
  const row = known ?? (await readRow(c, personId));
  if (!row || row.vault_id !== k.vaultId) {
    // Taken out or made again elsewhere: read again once this sync has finished (reload syncs, so not from inside it).
    setTimeout(() => void reload(), 0);
    return true;
  }
  let remote: VaultEntries;
  try {
    remote = (await openWith<Sealed>(k.raw, personId, k.vaultId, { iv: row.iv, data: row.data })).entries ?? {};
  } catch (error) {
    set({ ...state, problem: error instanceof DamagedVault ? error.message : 'Your keys’ online copy couldn’t be opened.' });
    return true;
  }
  const local = readLocal(personId);
  const base = readBase(personId, k.vaultId);
  const localPrints = await printsOf(local);
  const remotePrints = await printsOf(Object.fromEntries(Object.entries(remote).map(([n, e]) => [n, e.value])));
  const now = new Date().toISOString();
  // A change first seen here keeps that time, so a clash with another device is settled by when each happened.
  const dirty = { ...(base?.dirty ?? {}) };
  for (const { name } of VAULT_NAMES) if (base && localPrints[name] !== base.prints[name]) dirty[name] ??= now;
  const plan = planSync({ names: VAULT_NAMES, local, localPrints, remote, remotePrints, base: base ? { ...base, dirty } : null, now });
  if (Object.keys(plan.toLocal).length) writeLocal(personId, plan.toLocal);
  if (plan.send) {
    const sealed = await sealWith(k.raw, personId, k.vaultId, { v: 1, entries: plan.entries } satisfies Sealed);
    const { data, error } = await c.from('liferos_vaults').update({ iv: sealed.iv, data: sealed.data, version: row.version + 1 }).eq('person_id', personId).eq('version', row.version).select('updated_at');
    if (error && !/liferos_vault_stale/.test(error.message)) {
      set({ ...state, problem: /row-level security/i.test(error.message) ? 'The owner has switched keys in the account off.' : 'Your keys couldn’t be saved to your account just now. LiferOS tries again.' });
      return true;
    }
    // Another device saved first: read again and merge with what it sent.
    if (error || !data?.length) return false;
    set({ ...state, savedAt: (data[0] as { updated_at: string }).updated_at, problem: null });
  } else if (state.problem) set({ ...state, problem: null });
  const finalPrints = await printsOf(plan.final);
  writeBase(personId, { vaultId: k.vaultId, prints: finalPrints, dirty: {} });
  lastPrints = JSON.stringify(await printsOf(readLocal(personId)));
  return true;
}

// ---- What the person does -------------------------------------------------------------------------------------------

/** Checks that it's the person's own LiferOS password (it's what will open their keys on every device). */
async function checkPassword(c: SupabaseClient, password: string): Promise<void> {
  const { data } = await c.auth.getUser();
  const email = data.user?.email;
  if (!email) throw new Error('You’re not signed in.');
  const { error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw new WrongPassword('That isn’t your LiferOS password.');
}

/** Turns it on for the person: a new vault, sealed with their password, holding this device's keys. */
export async function startVault(password: string): Promise<void> {
  const c = client;
  const personId = state.personId;
  if (!c || !personId) throw new Error('Sign in to your online account first.');
  await checkPassword(c, password);
  const raw = newVaultKey();
  const vaultId = newVaultId();
  const lock = await lockKey(raw, password, personId, vaultId);
  const local = readLocal(personId);
  const now = new Date().toISOString();
  const entries: VaultEntries = {};
  for (const [name, value] of Object.entries(local)) if (value !== null) entries[name] = { value, at: now };
  const sealed = await sealWith(raw, personId, vaultId, { v: 1, entries } satisfies Sealed);
  const existing = await readRow(c, personId);
  const row = { vault_id: vaultId, lock, iv: sealed.iv, data: sealed.data };
  const { error } = existing
    ? await c.from('liferos_vaults').update({ ...row, version: existing.version + 1 }).eq('person_id', personId).eq('version', existing.version)
    : await c.from('liferos_vaults').insert({ person_id: personId, ...row });
  if (error) throw new Error(/row-level security/i.test(error.message) ? 'The owner hasn’t switched keys in the account on.' : `Your keys couldn’t be put in your account: ${error.message}`);
  key = { vaultId, raw };
  await keepKey(personId, key);
  writeBase(personId, { vaultId, prints: await printsOf(local), dirty: {} });
  await reload();
}

/** Opens the account's keys on this device with the person's password. */
export async function unlockVault(password: string): Promise<void> {
  const c = client;
  const personId = state.personId;
  if (!c || !personId) throw new Error('Sign in to your online account first.');
  const row = await readRow(c, personId);
  if (!row) throw new Error('There are no keys in your account to open.');
  const raw = await unlockKey(row.lock, password, personId, row.vault_id);
  key = { vaultId: row.vault_id, raw };
  await keepKey(personId, key);
  await reload();
}

/**
 * Right after signing in on a device (SignInScreen), with the password just typed: opens the person's keys here if
 * they keep them in their account. Never throws; the password isn't kept.
 */
export async function openAfterSignIn(c: SupabaseClient, password: string): Promise<void> {
  try {
    const { data } = await c.auth.getUser();
    const personId = data.user?.id;
    if (!personId) return;
    const row = await readRow(c, personId);
    if (!row) return;
    const raw = await unlockKey(row.lock, password, personId, row.vault_id);
    await keepKey(personId, { vaultId: row.vault_id, raw });
    if (state.personId === personId) {
      key = { vaultId: row.vault_id, raw };
      await reload();
    }
  } catch {
    // A vault sealed with an older password, or none: Settings offers to open it.
  }
}

/** The person's password changed (Settings → Account, or a reset link): the vault key is sealed with the new one. */
export async function relockVault(c: SupabaseClient, password: string): Promise<void> {
  try {
    const { data } = await c.auth.getUser();
    const personId = data.user?.id;
    if (!personId) return;
    const k = (state.personId === personId ? key : null) ?? (await keptKey(personId));
    const row = await readRow(c, personId);
    if (!k || !row || row.vault_id !== k.vaultId) return;
    const lock = await lockKey(k.raw, password, personId, k.vaultId);
    await c.from('liferos_vaults').update({ lock, version: row.version + 1 }).eq('person_id', personId).eq('version', row.version);
  } catch {
    // Not open here: it stays sealed with the old password, which still opens it (Settings says so).
  }
}

/** A forgotten password: a new vault from this device's keys (other devices open it with the new password). */
export async function startVaultAgain(password: string): Promise<void> {
  await startVault(password);
}

/** Locks this device: its key to the vault is forgotten here (the keys on this device stay, as before). */
export async function lockHere(): Promise<void> {
  if (!state.personId) return;
  await keepKey(state.personId, null);
  key = null;
  writeBase(state.personId, null);
  await reload();
}

/** Takes the person's keys out of their account. Every device keeps its own copy. */
export async function removeVault(): Promise<void> {
  const c = client;
  const personId = state.personId;
  if (!c || !personId) return;
  const { error } = await c.from('liferos_vaults').delete().eq('person_id', personId);
  if (error) throw new Error(`Your keys couldn’t be taken out of your account: ${error.message}`);
  await keepKey(personId, null);
  key = null;
  writeBase(personId, null);
  await reload();
}

/** The owner's switch. Off takes everyone's keys out of the account (each device keeps its own). */
export async function setKeysOnline(on: boolean): Promise<void> {
  const c = client;
  if (!c) throw new Error('Sign in to your online account first.');
  const { error } = await c.rpc('liferos_set_keys_online', { p_on: on });
  if (error) throw new Error(missingTable(error) ? 'Run the latest setup first: Settings → Online setup → Copy the setup, then run it in Supabase.' : error.message);
  await reload();
}

/** Signing out: this device forgets the person's key to their vault (their keys here stay, as they always have). */
export async function forgetVaultKey(personId: string): Promise<void> {
  await keepKey(personId, null).catch(() => undefined);
  writeBase(personId, null);
  if (state.personId === personId) disconnect();
}

export { WrongPassword };
