import { useSyncExternalStore } from 'react';
import type { WingTab, WorkspacePage } from '../types';

/**
 * LiferOS settings kept in this browser on this computer: keys for outside
 * services, the online project's address, and this device's preferences.
 * (Your profile and Language & region follow your account instead: lib/people.)
 *
 * Keys entered here stay on this computer: they are sent only to the service
 * they belong to (e.g. the GIPHY key only to api.giphy.com), never to LiferOS
 * servers, the online database or anyone else.
 */
export type GiphyRating = 'g' | 'pg' | 'pg-13' | 'r';

export interface LiferosSettings {
  giphyApiKey: string;
  giphyRating: GiphyRating;
  /** OpenRouter, for Jev's quick decisions (lib/jev.ts): sent only to openrouter.ai. */
  openRouterKey: string;
  /** Mailjet, for CRM campaigns (lib/mailjet.ts): sent only to api.mailjet.com, through LiferOS's relay. */
  mailjetApiKey: string;
  mailjetSecretKey: string;
  /** Default page fonts (Fontshare slugs; '' = the system font). */
  docHeadingFont: string;
  docBodyFont: string;
  /**
   * The online account (Supabase). Both are public by design (row-level
   * security protects the data); the hosted build can bake them in instead
   * (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY).
   */
  supabaseUrl: string;
  supabaseAnonKey: string;
  /** Keep animations to a minimum on this device, whatever the computer's own setting. */
  reduceMotion: boolean;
}

const STORAGE_KEY = 'liferos.settings.v1';
const EVENT = 'liferos:settings-changed';

const DEFAULTS: LiferosSettings = {
  giphyApiKey: '',
  giphyRating: 'pg-13',
  openRouterKey: '',
  mailjetApiKey: '',
  mailjetSecretKey: '',
  docHeadingFont: '',
  docBodyFont: '',
  supabaseUrl: '',
  supabaseAnonKey: '',
  reduceMotion: false,
};

let cache: LiferosSettings | null = null;

function read(): LiferosSettings {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    cache = { ...DEFAULTS, ...(raw ? (JSON.parse(raw) as Partial<LiferosSettings>) : {}) };
  } catch {
    cache = { ...DEFAULTS };
  }
  return cache;
}

export function getSettings(): LiferosSettings {
  return read();
}

export function updateSettings(patch: Partial<LiferosSettings>): LiferosSettings {
  cache = { ...read(), ...patch };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cache));
  } catch {
    /* storage full or blocked: the change still applies until reload */
  }
  window.dispatchEvent(new Event(EVENT));
  return cache;
}

function subscribe(onChange: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY) return;
    cache = null;
    onChange();
  };
  window.addEventListener(EVENT, onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener('storage', onStorage);
  };
}

export function useSettings(): LiferosSettings {
  return useSyncExternalStore(subscribe, read, read);
}

/**
 * The Settings window's sections. "You" follows your account to every device
 * (profile, region, account); "This device" stays on this computer
 * (appearance, keys); then each wing's preferences and the people in LiferOS.
 */
export type SettingsSection = 'profile' | 'region' | 'account' | 'appearance' | 'api' | 'connections' | 'move' | 'workspace' | 'mail' | 'calendar' | 'phone' | 'odin' | 'temple' | 'skills' | 'people' | 'online';
export const OPEN_SETTINGS_EVENT = 'liferos:open-settings';
/** Open the Settings window from anywhere (optionally at a section). */
export function openSettings(section: SettingsSection = 'profile') {
  window.dispatchEvent(new CustomEvent<SettingsSection>(OPEN_SETTINGS_EVENT, { detail: section }));
}

export const OPEN_WORKSPACE_PAGE_EVENT = 'liferos:open-workspace-page';
/** Go to one of Workspace's sub-pages from anywhere (closes Settings if it's open). */
export function openWorkspacePage(page: WorkspacePage) {
  window.dispatchEvent(new CustomEvent<WorkspacePage>(OPEN_WORKSPACE_PAGE_EVENT, { detail: page }));
}

export const OPEN_WING_EVENT = 'liferos:open-wing';
/** Open a wing from anywhere (closes Settings if it's open), e.g. Odin for an AI app showing something on the globe. */
export function openWing(wing: WingTab) {
  window.dispatchEvent(new CustomEvent<WingTab>(OPEN_WING_EVENT, { detail: wing }));
}
