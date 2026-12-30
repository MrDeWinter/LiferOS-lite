import { getSettings } from './settings';

/**
 * GIPHY (developers.giphy.com): search and trending GIFs for documents and
 * covers. Requests go straight from the browser to api.giphy.com with the key
 * from Settings → Keys & connections; GIPHY serves the media itself (embedding is what
 * its API is for, with a "Powered by GIPHY" credit shown next to results).
 */
const API = 'https://api.giphy.com/v1';

export interface GifItem {
  /** "giphy:<id>" or "link:<hash>" — unique across sources. */
  id: string;
  source: 'giphy' | 'link';
  title: string;
  /** The animation used in documents and covers. */
  url: string;
  /** A lighter version for grids. */
  previewUrl: string;
  width: number;
  height: number;
  /** Where it came from (GIPHY page, or the pasted link). */
  pageUrl?: string;
  /** GIPHY creator, when there is one. */
  creator?: string;
}

export interface GifPage {
  items: GifItem[];
  total: number;
  nextOffset: number | null;
}

export class GiphyError extends Error {
  constructor(
    message: string,
    public readonly kind: 'no-key' | 'bad-key' | 'rate-limit' | 'network' | 'other',
  ) {
    super(message);
  }
}

interface GiphyImage {
  url?: string;
  webp?: string;
  width?: string;
  height?: string;
}

interface GiphyGif {
  id: string;
  title?: string;
  alt_text?: string;
  url?: string;
  username?: string;
  user?: { display_name?: string; username?: string };
  images: Record<string, GiphyImage | undefined>;
}

export function fromGiphy(g: GiphyGif): GifItem {
  const full = g.images.original ?? g.images.downsized_medium ?? {};
  const small = g.images.fixed_width ?? g.images.fixed_width_downsampled ?? full;
  const title = (g.title || g.alt_text || 'GIF').replace(/\s+GIF(\s+by\s+.*)?$/i, '').trim() || 'GIF';
  return {
    id: `giphy:${g.id}`,
    source: 'giphy',
    title,
    url: full.webp || full.url || '',
    previewUrl: small.webp || small.url || full.url || '',
    width: Number(full.width) || 480,
    height: Number(full.height) || 270,
    pageUrl: g.url,
    creator: g.user?.display_name || g.username || undefined,
  };
}

// ---- GIFs in messages ---------------------------------------------------------
// GIPHY serves every GIF under its id in fixed renditions, so a message needs only the id
// (also for GIFs saved before these were known, and GIPHY links pasted into the library).

const GIPHY_ID = /^https:\/\/(?:media\d*\.giphy\.com\/media\/(?:v1\.[^/]+\/)?([A-Za-z0-9]+)\/|i\.giphy\.com\/(?:media\/)?([A-Za-z0-9]+)[./]|giphy\.com\/gifs\/(?:[^/?#]*-)?([A-Za-z0-9]+)(?:[/?#]|$))/;

/** The GIPHY id of a GIF from GIPHY, or of a GIPHY link; null for anything else. */
export function giphyIdOf(gif: Pick<GifItem, 'id' | 'url' | 'pageUrl'>): string | null {
  if (gif.id.startsWith('giphy:')) return gif.id.slice(6) || null;
  for (const address of [gif.url, gif.pageUrl]) {
    const m = address?.match(GIPHY_ID);
    if (m) return m[1] ?? m[2] ?? m[3] ?? null;
  }
  return null;
}

/** A GIF for a message: its MP4 (WhatsApp plays GIFs as short videos), how it shows on a timeline, and a link to it (texts). */
export function messageGif(gif: GifItem): { mp4?: string; shown: string; link: string } {
  const id = giphyIdOf(gif);
  if (id) return { mp4: `https://media.giphy.com/media/${id}/giphy.mp4`, shown: `https://media.giphy.com/media/${id}/200w.webp`, link: `https://i.giphy.com/${id}.gif` };
  return { shown: gif.url, link: gif.url };
}

/** GIFs are only drawn from GIPHY (or Tenor, the other GIF library WhatsApp knows): a timeline never loads a picture from anywhere else. */
export function isGifAddress(address: string | undefined): address is string {
  if (!address) return false;
  try {
    const url = new URL(address);
    return url.protocol === 'https:' && /(^|\.)(giphy\.com|tenor\.com)$/i.test(url.hostname);
  } catch {
    return false;
  }
}

/** How a GIF in a conversation shows: with Reduce Motion on (the computer's or LiferOS's), a GIPHY GIF is its still picture. */
export function gifOnScreen(address: string): string {
  const still = getSettings().reduceMotion || (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  return still ? address.replace(/^(https:\/\/media\.giphy\.com\/media\/[A-Za-z0-9]+)\/200w\.webp$/, '$1/200w_s.gif') : address;
}

/** A GIPHY GIF's link at the end of a text (how a GIF goes by text): the text before it, and the GIF to show. */
export function gifInText(text: string): { text: string; gif: string } | null {
  const m = text.match(/(?:^|\s)(https:\/\/(?:i\.giphy\.com\/[A-Za-z0-9]+\.(?:gif|webp)|media\d*\.giphy\.com\/media\/[A-Za-z0-9]+\/[\w.-]+\.(?:gif|webp)))\s*$/);
  if (!m) return null;
  const id = giphyIdOf({ id: '', url: m[1]! });
  return id ? { text: text.slice(0, m.index).trim(), gif: `https://media.giphy.com/media/${id}/200w.webp` } : null;
}

async function call(path: string, params: Record<string, string | number>, signal?: AbortSignal, keyOverride?: string) {
  const { giphyApiKey, giphyRating } = getSettings();
  const key = (keyOverride ?? giphyApiKey).trim();
  if (!key) throw new GiphyError('Add your GIPHY key in Settings → Keys & connections to search GIFs.', 'no-key');
  const qs = new URLSearchParams({ api_key: key, rating: giphyRating, lang: 'en', ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])) });
  let res: Response;
  try {
    res = await fetch(`${API}${path}?${qs}`, { signal });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new GiphyError("Couldn't reach GIPHY. Check the internet connection and try again.", 'network');
  }
  if (res.status === 401 || res.status === 403) throw new GiphyError("GIPHY didn't accept that key. Check it in Settings → Keys & connections.", 'bad-key');
  if (res.status === 429) throw new GiphyError("GIPHY's free key allows a limited number of searches per hour. Try again in a little while.", 'rate-limit');
  if (!res.ok) throw new GiphyError(`GIPHY answered with an error (${res.status}). Try again shortly.`, 'other');
  return res.json();
}

const PAGE = 24;

function toPage(json: { data?: GiphyGif[]; pagination?: { total_count?: number; count?: number; offset?: number } }): GifPage {
  const items = (json.data || []).map(fromGiphy).filter((g) => g.url);
  const offset = json.pagination?.offset ?? 0;
  const count = json.pagination?.count ?? items.length;
  const total = json.pagination?.total_count ?? items.length;
  return { items, total, nextOffset: offset + count < total && count > 0 ? offset + count : null };
}

export async function searchGifs(query: string, offset = 0, signal?: AbortSignal): Promise<GifPage> {
  return toPage(await call('/gifs/search', { q: query, limit: PAGE, offset, bundle: 'messaging_non_clips' }, signal));
}

export async function trendingGifs(offset = 0, signal?: AbortSignal): Promise<GifPage> {
  return toPage(await call('/gifs/trending', { limit: PAGE, offset, bundle: 'messaging_non_clips' }, signal));
}

/** Check a key before saving it: resolves with nothing, or throws GiphyError. */
export async function testGiphyKey(key: string): Promise<void> {
  await call('/gifs/trending', { limit: 1 }, undefined, key);
}

export const GIPHY_KEY_URL = 'https://developers.giphy.com/dashboard/';
