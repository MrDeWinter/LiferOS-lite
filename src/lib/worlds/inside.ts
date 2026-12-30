/**
 * What's inside: a placed asset (a chest, a desk, a wardrobe,
 * a safe, a locker…) holds the story's things: notes, letters and diaries (their words), objects (a card), and
 * pictures (a world file). Each thing is shown to a published site's readers, blurred until a reader opens it, or
 * hidden from them; the whole may be locked by a word, and then a site carries what's inside only encrypted with that
 * word (AES-GCM, the key made from the word with PBKDF2), so it can't be read from the site's files without it. And
 * links to websites (`cleanUrl`): http and https only. Pure (the encryption uses WebCrypto, in browsers and Node).
 */

export const INSIDE_KINDS = [
  { id: 'note', name: 'A note' },
  { id: 'letter', name: 'A letter' },
  { id: 'diary', name: 'A diary' },
  { id: 'object', name: 'A thing' },
  { id: 'picture', name: 'A picture' },
] as const;
export type InsideKind = (typeof INSIDE_KINDS)[number]['id'];

export const SHOW_TO_READERS = [
  { id: 'shown', name: 'Shown' },
  { id: 'blurred', name: 'Blurred until opened' },
  { id: 'hidden', name: 'Hidden from readers' },
] as const;
export type ShowToReaders = (typeof SHOW_TO_READERS)[number]['id'];

export interface InsideThing {
  id: string;
  kind: InsideKind;
  title: string;
  /** Its words (plain text, its lines kept). */
  text?: string;
  /** The card it is (an object, a letter's writer…). */
  cardId?: string;
  /** A picture of it: a world file. */
  picture?: string;
  show: ShowToReaders;
}

export interface InsideLock {
  /** The word that opens it on a published site. */
  word: string;
  /** What readers are told. */
  hint?: string;
  /** The card that's its key, in the story. */
  keyCardId?: string;
}

export const INSIDE_LIMITS = { things: 40, title: 120, text: 20_000, word: 60, hint: 200, url: 600 } as const;

const isId = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/i.test(v);
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\u0000/g, '').trim().slice(0, max) : '');

export function cleanInside(raw: unknown): InsideThing[] {
  const out: InsideThing[] = [];
  for (const x of Array.isArray(raw) ? raw.slice(0, INSIDE_LIMITS.things * 2) : []) {
    const r = x as Record<string, unknown>;
    if (!isId(r?.id) || out.some((t) => t.id === r.id)) continue;
    const kind = INSIDE_KINDS.some((k) => k.id === r.kind) ? (r.kind as InsideKind) : 'note';
    const title = str(r.title, INSIDE_LIMITS.title);
    const text = typeof r.text === 'string' ? r.text.replace(/\u0000/g, '').slice(0, INSIDE_LIMITS.text) : '';
    if (!title && !text.trim() && !isId(r.cardId) && !isId(r.picture)) continue;
    out.push({
      id: r.id,
      kind,
      title: title || INSIDE_KINDS.find((k) => k.id === kind)!.name,
      ...(text.trim() ? { text } : {}),
      ...(isId(r.cardId) ? { cardId: r.cardId } : {}),
      ...(isId(r.picture) ? { picture: r.picture } : {}),
      show: SHOW_TO_READERS.some((s) => s.id === r.show) ? (r.show as ShowToReaders) : 'shown',
    });
  }
  return out.slice(0, INSIDE_LIMITS.things);
}

export function cleanLock(raw: unknown): InsideLock | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const word = str(r.word, INSIDE_LIMITS.word);
  if (!word) return undefined;
  const hint = str(r.hint, INSIDE_LIMITS.hint);
  return { word, ...(hint ? { hint } : {}), ...(isId(r.keyCardId) ? { keyCardId: r.keyCardId } : {}) };
}

/** A link to a website: http or https only, a real address, or nothing. */
export function cleanUrl(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  if (!t || t.length > INSIDE_LIMITS.url) return undefined;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`;
  try {
    const u = new URL(withScheme);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return undefined;
    if (!u.hostname || !u.hostname.includes('.') || u.username || u.password) return undefined;
    return u.toString();
  } catch {
    return undefined;
  }
}
/** Why a link was refused, in words, or null when it's fine. */
export function urlProblem(v: string): string | null {
  const t = v.trim();
  if (!t) return null;
  if (/^(javascript|data|vbscript|file|blob):/i.test(t)) return 'Only links to websites (http or https) can be kept.';
  return cleanUrl(t) ? null : 'That isn’t a website’s address (like https://example.com/page).';
}
/** A link's site, for showing it: "example.com". */
export const urlSite = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

/** What readers of a published site may have of what's inside: hidden things left out. */
export const forReaders = (things: InsideThing[]) => things.filter((t) => t.show !== 'hidden');

// ---- Locked: encrypted with the word ----

export interface Sealed {
  salt: string;
  iv: string;
  data: string;
}
const enc = new TextEncoder();
const dec = new TextDecoder();
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
/** The word as it's typed: case and spaces round it don't matter. */
export const lockWord = (word: string) => word.trim().toLowerCase().normalize('NFC');

async function keyOf(word: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(lockWord(word)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 120_000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
/** Anything (as JSON), sealed with a word. */
export async function seal(value: unknown, word: string): Promise<Sealed> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyOf(word, salt);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(value))));
  return { salt: b64(salt), iv: b64(iv), data: b64(data) };
}
/** What was sealed, opened with a word; null when the word is wrong. */
export async function unseal<T = unknown>(sealed: Sealed, word: string): Promise<T | null> {
  try {
    const key = await keyOf(word, unb64(sealed.salt));
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(sealed.iv) }, key, unb64(sealed.data));
    return JSON.parse(dec.decode(plain)) as T;
  } catch {
    return null;
  }
}

let counter = 0;
export const insideId = () => `in-${Date.now().toString(36)}${(counter++ % 1296).toString(36)}${Math.random().toString(36).slice(2, 5)}`;
