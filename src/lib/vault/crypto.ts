/**
 * The sealing behind keys that follow a person's account (every key, under the admin's
 * switch, done safely). Nothing here ever leaves the device unsealed:
 *
 * - Each person's keys are sealed with their own random 256-bit vault key (AES-256-GCM, a fresh 96-bit IV each time,
 *   bound to the person and the vault by its additional data, so one person's sealed keys can't be passed off as
 *   another's or moved into an older vault).
 * - The vault key is itself sealed with a key made from the person's LiferOS password (PBKDF2-SHA256, 600,000 rounds,
 *   a random 128-bit salt). Only that sealed copy goes online; the password never does, nor is it kept anywhere.
 *
 * So the online database (its owner, Supabase, anyone who reads a backup) holds only what nobody can open without the
 * person's password. A device that opened the vault keeps the vault key, as it already keeps the keys themselves.
 * Pure Web Crypto: the same in the browser, the desktop app, the phone's WebView and Node (the tests).
 */

export const VAULT_FORMAT = 1;
export const VAULT_ROUNDS = 600_000;

export interface VaultLock {
  v: 1;
  kdf: 'PBKDF2-SHA256';
  rounds: number;
  salt: string;
  iv: string;
  /** The vault key, sealed with the password's key. */
  key: string;
}

export class WrongPassword extends Error {}
export class DamagedVault extends Error {}

const enc = new TextEncoder();
const dec = new TextDecoder();

export function b64(bytes: ArrayBuffer | Uint8Array): string {
  const all = new Uint8Array(bytes);
  let text = '';
  for (let i = 0; i < all.length; i += 0x8000) text += String.fromCharCode(...all.subarray(i, i + 0x8000));
  return btoa(text);
}
export const unb64 = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

/** A new vault key's 32 bytes. */
export const newVaultKey = (): Uint8Array<ArrayBuffer> => random(32);

/** A vault's id: random, so a vault made again (a forgotten password) is told apart from the one before. */
export const newVaultId = (): string => b64(random(18)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function passwordKey(password: string, salt: Uint8Array<ArrayBuffer>, rounds: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

const vaultCryptoKey = (raw: Uint8Array<ArrayBuffer>) => crypto.subtle.importKey('raw', raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);

/** What a vault's sealed keys are bound to. */
const boundTo = (personId: string, vaultId: string) => enc.encode(`liferos-vault:v${VAULT_FORMAT}:${personId}:${vaultId}`);

/** The vault key sealed with the person's password (what goes online, in place of the key). */
export async function lockKey(raw: Uint8Array<ArrayBuffer>, password: string, personId: string, vaultId: string, rounds = VAULT_ROUNDS): Promise<VaultLock> {
  if (raw.length !== 32) throw new Error('A vault key is 32 bytes.');
  if (!password) throw new WrongPassword('Your password is needed.');
  const salt = random(16);
  const iv = random(12);
  const key = await passwordKey(password, salt, rounds);
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: boundTo(personId, vaultId) }, key, raw);
  return { v: 1, kdf: 'PBKDF2-SHA256', rounds, salt: b64(salt), iv: b64(iv), key: b64(sealed) };
}

/** Opens the vault key with the person's password; WrongPassword when it doesn't open. */
export async function unlockKey(lock: VaultLock, password: string, personId: string, vaultId: string): Promise<Uint8Array<ArrayBuffer>> {
  if (!lock || lock.v !== 1 || lock.kdf !== 'PBKDF2-SHA256' || !lock.salt || !lock.iv || !lock.key) throw new DamagedVault('Your keys’ online copy isn’t one this LiferOS can open.');
  // A lock made with fewer rounds than LiferOS's own is refused: it would make guessing the password cheaper.
  if (!Number.isInteger(lock.rounds) || lock.rounds < VAULT_ROUNDS || lock.rounds > 10_000_000) throw new DamagedVault('Your keys’ online copy isn’t one this LiferOS can open.');
  const key = await passwordKey(password, unb64(lock.salt), lock.rounds);
  try {
    const raw = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(lock.iv), additionalData: boundTo(personId, vaultId) }, key, unb64(lock.key)));
    if (raw.length !== 32) throw new Error('size');
    return raw;
  } catch {
    throw new WrongPassword('That password doesn’t open your keys.');
  }
}

/** Sealed text: the IV and the data, both base64. */
export interface Sealed {
  iv: string;
  data: string;
}

/** Anything as JSON, sealed with the vault key and bound to the person and the vault. */
export async function sealWith(raw: Uint8Array<ArrayBuffer>, personId: string, vaultId: string, value: unknown): Promise<Sealed> {
  const iv = random(12);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: boundTo(personId, vaultId) }, await vaultCryptoKey(raw), enc.encode(JSON.stringify(value)));
  return { iv: b64(iv), data: b64(data) };
}

/** Opens what sealWith sealed; DamagedVault when it's been changed or isn't this person's and vault's. */
export async function openWith<T>(raw: Uint8Array<ArrayBuffer>, personId: string, vaultId: string, sealed: Sealed): Promise<T> {
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(sealed.iv), additionalData: boundTo(personId, vaultId) }, await vaultCryptoKey(raw), unb64(sealed.data));
    return JSON.parse(dec.decode(plain)) as T;
  } catch {
    throw new DamagedVault('Your keys’ online copy couldn’t be opened: it isn’t whole.');
  }
}

/** A value's fingerprint (SHA-256, hex), to know what changed since the last sync without keeping a second copy. */
export async function fingerprint(value: string | null): Promise<string> {
  if (value === null) return 'none';
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
