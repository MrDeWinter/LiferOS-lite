/**
 * Moving this device's own settings to another device (Settings → This device → Move to another device): what
 * LiferOS keeps per device, never online. That's keys, mailboxes and their passwords, Mail's contacts and
 * assistant, GIFs, voice choices and the look. What the online account keeps is already everywhere you sign in.
 *
 * The file is sealed with a password the person chooses: PBKDF2 (SHA-256, 600,000 rounds) makes an AES-256-GCM key,
 * so the file is useless without it. Only the keys listed in CARRIED travel. Never this device's identity
 * (liferos.temple.device), a sign-in, a running ritual, or what the phone link remembers.
 */

const FORMAT = 'liferos-device-settings';
const VERSION = 1;
const ROUNDS = 600_000;

/** What travels: exact keys, or prefixes ending in '.' (per person). */
const CARRIED = [
  'liferos.settings.v1',
  'liferos.theme',
  'liferos.sidebar',
  'liferos.gifs.v1',
  'liferos.emoji.recent.v1',
  'liferos.emoji.tone.v1',
  'liferos.markets.currency.v1',
  'liferos.newsFeed.filters.v1',
  'liferos.mail.whereabouts.v1',
  'liferos.workspace.page',
  'liferos.temple.tab',
  'liferos.mail.v1.',
  'liferos.mail.contacts.v1.',
  'liferos.mail.assistant.v1.',
  'liferos.social.v1.',
  'liferos.odin.voice.v1.',
  'liferos.temple.companion.v1.',
  'liferos.temple.gamemaster.v1.',
  'liferos.temple.calendars.v1.',
  'liferos.chat.agents.v1.',
  'liferos.chat.organizations.v1.',
  'liferos.crm.list.',
  'liferos.crm.discover.',
];

const carried = (key: string) => CARRIED.some((k) => (k.endsWith('.') ? key.startsWith(k) : key === k));

export interface DeviceSettings {
  /** localStorage key -> value, as stored. */
  values: Record<string, string>;
  madeAt: string;
  /** Where it was made: "the website", "the desktop app". */
  madeIn: string;
}

/** What a settings file holds, in words a person can check before it's put in. */
export function describe(settings: DeviceSettings): string[] {
  const keys = Object.keys(settings.values);
  const mailboxes = keys
    .filter((k) => k.startsWith('liferos.mail.v1.'))
    .reduce((n, k) => {
      try {
        const parsed = JSON.parse(settings.values[k]) as { accounts?: unknown[] } | unknown[];
        return n + (Array.isArray(parsed) ? parsed.length : Array.isArray(parsed?.accounts) ? parsed.accounts.length : 0);
      } catch {
        return n;
      }
    }, 0);
  const lines = [];
  if (settings.values['liferos.settings.v1']) lines.push('Keys & connections, and the rest of this device’s settings');
  if (mailboxes) lines.push(`${mailboxes} mailbox${mailboxes === 1 ? '' : 'es'}, with ${mailboxes === 1 ? 'its password' : 'their passwords'}`);
  if (keys.some((k) => k.startsWith('liferos.mail.contacts.v1.'))) lines.push('Mail’s contacts');
  if (keys.some((k) => k.startsWith('liferos.mail.assistant.v1.'))) lines.push('The Mail assistant’s choices');
  const social = keys.filter((k) => k.startsWith('liferos.social.v1.')).reduce((n, k) => {
    try {
      return n + ((JSON.parse(settings.values[k]) as { accounts?: unknown[] }).accounts?.length ?? 0);
    } catch {
      return n;
    }
  }, 0);
  if (social) lines.push(`${social} social account${social === 1 ? '' : 's'}, with ${social === 1 ? 'its sign-in' : 'their sign-ins'}`);
  if (settings.values['liferos.gifs.v1']) lines.push('Your GIF library');
  if (keys.some((k) => k.startsWith('liferos.odin.voice.v1.') || k.startsWith('liferos.temple.companion.v1.'))) lines.push('Voice and journal companion choices');
  if (keys.some((k) => k.startsWith('liferos.temple.gamemaster.v1.'))) lines.push('The Gamemaster’s choices');
  if (keys.some((k) => k.startsWith('liferos.temple.calendars.v1.'))) lines.push('Your calendars’ private addresses');
  lines.push('The look and other preferences');
  return lines;
}

/** This device's settings, as they'd travel. */
export function collect(madeIn: string): DeviceSettings {
  const values: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !carried(key)) continue;
    const value = localStorage.getItem(key);
    if (value !== null) values[key] = value;
  }
  return { values, madeAt: new Date().toISOString(), madeIn };
}

/** Puts a file's settings on this device (replacing the same ones here). Answers how many were put in. */
export function apply(settings: DeviceSettings): number {
  let count = 0;
  for (const [key, value] of Object.entries(settings.values)) {
    if (!carried(key) || typeof value !== 'string') continue;
    localStorage.setItem(key, key === 'liferos.settings.v1' ? keepOwnProject(value) : value);
    count++;
  }
  return count;
}

/**
 * Settings from another device, with this device's own online project kept: the website and each desktop app know
 * which project they belong to, and a file from a development setup must never move them to another one.
 */
function keepOwnProject(incoming: string): string {
  try {
    const next = JSON.parse(incoming) as Record<string, unknown>;
    const here = JSON.parse(localStorage.getItem('liferos.settings.v1') ?? '{}') as Record<string, unknown>;
    for (const name of ['supabaseUrl', 'supabaseAnonKey']) {
      if (name in here) next[name] = here[name];
      else delete next[name];
    }
    return JSON.stringify(next);
  } catch {
    return incoming;
  }
}

/** Base64, a chunk at a time (a GIF library can be too big to spread into one call). */
function b64(bytes: ArrayBuffer | Uint8Array): string {
  const all = new Uint8Array(bytes);
  let text = '';
  for (let i = 0; i < all.length; i += 0x8000) text += String.fromCharCode(...all.subarray(i, i + 0x8000));
  return btoa(text);
}
const unb64 = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function keyFrom(password: string, salt: Uint8Array<ArrayBuffer>) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ROUNDS }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** The sealed file's text. */
export async function seal(settings: DeviceSettings, password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFrom(password, salt);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(settings)));
  return JSON.stringify({ format: FORMAT, version: VERSION, kdf: { name: 'PBKDF2-SHA256', rounds: ROUNDS, salt: b64(salt) }, iv: b64(iv), data: b64(data) }, null, 2);
}

export class NotASettingsFile extends Error {}
export class WrongPassword extends Error {}

/** Opens a sealed file with its password. */
export async function unseal(text: string, password: string): Promise<DeviceSettings> {
  let file: { format?: string; version?: number; kdf?: { rounds?: number; salt?: string }; iv?: string; data?: string };
  try {
    file = JSON.parse(text);
  } catch {
    throw new NotASettingsFile('That isn’t a LiferOS settings file.');
  }
  if (file.format !== FORMAT || !file.kdf?.salt || !file.iv || !file.data) throw new NotASettingsFile('That isn’t a LiferOS settings file.');
  if (file.version !== VERSION || file.kdf.rounds !== ROUNDS) throw new NotASettingsFile('This settings file is from another version of LiferOS. Make a new one on the other device.');
  const key = await keyFrom(password, unb64(file.kdf.salt));
  let plain: ArrayBuffer;
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(file.iv) }, key, unb64(file.data));
  } catch {
    throw new WrongPassword('That password doesn’t open this file.');
  }
  const settings = JSON.parse(new TextDecoder().decode(plain)) as DeviceSettings;
  if (!settings || typeof settings.values !== 'object') throw new NotASettingsFile('That isn’t a LiferOS settings file.');
  return settings;
}

/** The file's name: LiferOS settings 2026-10-20.liferos */
export const fileName = () => `LiferOS settings ${new Date().toISOString().slice(0, 10)}.liferos`;
