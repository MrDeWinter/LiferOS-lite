import type { SiteSnapshot } from '../lib/worlds/sites';

/** The online project a published site is read from (the website's own build settings). */
export const ONLINE = String(import.meta.env.VITE_SUPABASE_URL ?? '').trim().replace(/\/+$/, '');

/** Where a file of the snapshot is: the author's own copy in a preview, else the published one. */
export function fileUrl(snap: SiteSnapshot, ref: string | undefined): string {
  if (!ref) return '';
  const v = snap.files[ref];
  if (!v) return '';
  if (/^(blob:|data:image\/|data:audio\/|https?:)/.test(v)) return v;
  return `${ONLINE}/storage/v1/object/public/world-sites/${v.split('/').map(encodeURIComponent).join('/')}`;
}
