import type { ReferenceLink } from '../types/kanban';
import { openOrDownload } from './openFile';

/**
 * Pictures on board cards. Added by their address, only the link is kept, so
 * they take no room in the board; dropped in, they're shrunk and kept in the
 * board (src/lib/images.ts).
 */

const IMAGE_EXTENSION = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i;
/** Hosts that serve pictures at addresses without a file extension. */
const IMAGE_HOSTS = /(^|\.)(images\.unsplash\.com|plus\.unsplash\.com|images\.pexels\.com|i\.imgur\.com|i\.pinimg\.com|pbs\.twimg\.com|cdn\.dribbble\.com|upload\.wikimedia\.org|lh\d\.googleusercontent\.com)$/i;

/** True for an http(s) address that points straight at a picture. */
export function looksLikeImageUrl(raw: string): boolean {
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
    if (IMAGE_EXTENSION.test(url.pathname) || IMAGE_HOSTS.test(url.hostname)) return true;
    const format = url.searchParams.get('format') ?? url.searchParams.get('fm');
    return Boolean(format && /^(png|jpe?g|gif|webp|avif)$/i.test(format));
  } catch {
    return false;
  }
}

/** A card attachment that's shown as a picture. */
export const isPicture = (link: ReferenceLink) => link.type === 'image' || /^data:image\//i.test(link.url);

/** A readable name for a picture from its address ("sunset-beach.jpg" → "sunset beach"). */
export function pictureTitle(raw: string): string {
  try {
    const last = new URL(raw).pathname.split('/').filter(Boolean).pop() ?? '';
    const name = decodeURIComponent(last).replace(/\.[a-z0-9]+$/i, '').replace(/[-_+]+/g, ' ').trim();
    return name && name.length <= 60 && !/^[0-9a-f-]{16,}$/i.test(name) ? name : 'Picture';
  } catch {
    return 'Picture';
  }
}

/** The picture in something dragged from another web page (its <img>), if there is one. */
export function pictureFromDraggedHtml(html: string): { url: string; title: string } | null {
  if (!html) return null;
  // DOMParser gives an inert document: nothing in it runs or loads.
  const img = new DOMParser().parseFromString(html, 'text/html').querySelector('img[src]');
  const src = img?.getAttribute('src') ?? '';
  if (!/^https?:\/\//i.test(src)) return null;
  return { url: src, title: img?.getAttribute('alt')?.trim() || pictureTitle(src) };
}

/**
 * Opens a card attachment. Links open in a new tab; files kept in the board open
 * when that's safe, or download (a browser won't open them from a link).
 */
export function openCardAttachment(link: ReferenceLink): void {
  if (!link.url.startsWith('data:')) {
    window.open(link.url, '_blank', 'noopener,noreferrer');
    return;
  }
  const parts = /^data:([^;,]*)((?:;[^;,]*)*?)(;base64)?,([\s\S]*)$/.exec(link.url);
  if (!parts) return;
  const [, type, , base64, body] = parts;
  const bytes = base64 ? Uint8Array.from(atob(body), (c) => c.charCodeAt(0)) : new TextEncoder().encode(decodeURIComponent(body));
  openOrDownload(bytes, type || 'application/octet-stream', link.title || 'attachment');
}
