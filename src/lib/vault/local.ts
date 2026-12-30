import { getSettings, updateSettings, type LiferosSettings } from '../settings';
import type { MergeKind } from './merge';

/**
 * What follows a person's account (every key they add): the keys in Keys & connections,
 * their mailboxes with passwords, their social accounts with sign-ins, their Google app and sign-in, and their
 * calendars' private addresses. Only the signed-in person's own; never this device's identity, the online project,
 * a sign-in to LiferOS itself, or a desktop tool's own keys (Odin's and The Business's stay in those tools).
 */
type SettingsField = keyof Pick<LiferosSettings, 'giphyApiKey' | 'openRouterKey' | 'mailjetApiKey' | 'mailjetSecretKey'>;

interface FieldItem {
  name: string;
  merge: MergeKind;
  field: SettingsField;
  /** In words, for Settings. */
  words: string;
}
interface StoredItem {
  name: string;
  merge: MergeKind;
  key: (personId: string) => string;
  words: string;
}
type Item = FieldItem | StoredItem;

export const VAULT_ITEMS: Item[] = [
  { name: 'settings.giphyApiKey', merge: 'whole', field: 'giphyApiKey', words: 'Your GIPHY key' },
  { name: 'settings.openRouterKey', merge: 'whole', field: 'openRouterKey', words: 'Your OpenRouter key' },
  { name: 'settings.mailjetApiKey', merge: 'whole', field: 'mailjetApiKey', words: 'Your Mailjet keys' },
  { name: 'settings.mailjetSecretKey', merge: 'whole', field: 'mailjetSecretKey', words: '' },
  { name: 'mail', merge: 'accounts', key: (p) => `liferos.mail.v1.${p}`, words: 'Your mailboxes, with their passwords' },
  { name: 'social', merge: 'accounts', key: (p) => `liferos.social.v1.${p}`, words: 'Your social accounts, with their sign-ins' },
  { name: 'google', merge: 'whole', key: (p) => `liferos.google.v1.${p}`, words: 'Your Google app and sign-in' },
  { name: 'calendars', merge: 'list', key: (p) => `liferos.temple.calendars.v1.${p}`, words: 'Your calendars’ private addresses' },
];

export const VAULT_NAMES = VAULT_ITEMS.map((i) => ({ name: i.name, merge: i.merge }));
export const VAULT_WORDS = VAULT_ITEMS.map((i) => i.words).filter(Boolean);

const isField = (i: Item): i is FieldItem => 'field' in i;

/** An empty store counts as nothing (so a fresh device doesn't send "no mailboxes" over someone's mailboxes). */
function emptyish(text: string | null): boolean {
  if (text === null || text === '') return true;
  try {
    const v = JSON.parse(text) as unknown;
    if (Array.isArray(v)) return v.length === 0;
    if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      if ('accounts' in o && Array.isArray(o.accounts) && o.accounts.length === 0 && !('app' in o && o.app)) return true;
      if ('app' in o && !o.app && !o.account) return true;
    }
  } catch {
    return false;
  }
  return false;
}

/** This device's copy of each item (null: nothing here). */
export function readLocal(personId: string): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  const settings = getSettings();
  for (const item of VAULT_ITEMS) {
    if (isField(item)) {
      out[item.name] = settings[item.field] || null;
      continue;
    }
    let text: string | null = null;
    try {
      text = localStorage.getItem(item.key(personId));
    } catch {
      text = null;
    }
    out[item.name] = emptyish(text) ? null : text;
  }
  return out;
}

/** Writes what came from the account, telling every screen on this device as another window's change would. */
export function writeLocal(personId: string, values: Record<string, string | null>): void {
  const patch: Partial<LiferosSettings> = {};
  for (const item of VAULT_ITEMS) {
    if (!(item.name in values)) continue;
    const value = values[item.name];
    if (isField(item)) {
      (patch as Record<string, string>)[item.field] = typeof value === 'string' ? value.slice(0, 4000) : '';
      continue;
    }
    const key = item.key(personId);
    let before: string | null = null;
    try {
      before = localStorage.getItem(key);
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {
      continue;
    }
    // Each store reads again on a storage event, as it does for another window's save.
    window.dispatchEvent(new StorageEvent('storage', { key, oldValue: before, newValue: value, storageArea: localStorage }));
  }
  if (Object.keys(patch).length) updateSettings(patch);
}
