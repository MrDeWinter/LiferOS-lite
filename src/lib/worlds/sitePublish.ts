import type { SupabaseClient } from '@supabase/supabase-js';
import { isWebEdition } from '../edition';
import { mapPicture } from '../images';
import { buildSnapshot, sealLocked, SNAPSHOT_MAX_CHARS, type SiteSnapshot, type SnapshotFile, type SnapshotResult, type WorldContent, type WorldSite } from './sites';
import { isCard, isChapter, isJourney, isMap, isStory, isTimeline, isTree } from './items';
import type { Journey } from './journeys';
import type { Card } from './model';
import type { Chapter, Story } from './writing';
import type { WorldMap } from './maps';
import type { Timeline } from './timelines';
import type { RelationTree } from './trees';
import { worldById, worldFileBlob, worldFileUrl, worldsState } from './store';

/**
 * Publishing a site: what the author's browser does, against the online project (20261126000000):
 * claim the address, set a password if asked, make the snapshot from the world as it is now, copy its pictures and
 * sounds into the public world-sites bucket under names made from the site's file key, put the snapshot up, and
 * only then tidy away files neither the new snapshot nor the one before uses (so a reader never meets a missing
 * picture). Also the preview, which hands a snapshot to world.html in another tab or frame on this computer.
 */

const BUCKET = 'world-sites';

export interface SiteStatus {
  address: string;
  publishedAt: string | null;
  previousAt: string | null;
  hasPassword: boolean;
}

/** A locked thing's picture, made small (900 px) and as a data address, to go inside what's sealed. */
const lockedPicture = (worldId: string) => async (fileId: string): Promise<string | null> => {
  const blob = await worldFileBlob(worldId, fileId);
  if (!blob) return null;
  // A drawing (an SVG) goes in as it is; a picture is made small.
  const pic = blob.type === 'image/svg+xml' ? { blob } : await mapPicture(blob, 900, 1);
  return new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => no(r.error);
    r.readAsDataURL(pic.blob);
  });
};

/** The world as it is now, for a snapshot. */
export function contentOf(worldId: string): WorldContent | null {
  const world = worldById(worldId);
  if (!world) return null;
  const items = worldsState().items.filter((i) => i.worldId === worldId);
  return {
    world,
    cards: items.filter((i): i is Card => isCard(i)),
    maps: items.filter((i): i is WorldMap => isMap(i)),
    timelines: items.filter((i): i is Timeline => isTimeline(i)),
    trees: items.filter((i): i is RelationTree => isTree(i)),
    stories: items.filter((i): i is Story => isStory(i)),
    chapters: items.filter((i): i is Chapter => isChapter(i)),
    journeys: items.filter((i): i is Journey => isJourney(i)),
  };
}

/** Where readers find a site: the website's /w/<address>. Null when this computer doesn't know the website. */
export function siteLink(address: string): string | null {
  const base = isWebEdition ? window.location.origin : String(import.meta.env.VITE_LIFEROS_WEBSITE ?? '').trim().replace(/\/+$/, '');
  return base ? `${base}/w/${address}` : null;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e));

/** Database answers in plain words (a migration not run yet reads as one). */
function plainly(e: unknown): Error {
  const m = errorText(e);
  if (/world_site_|world_sites|Could not find the function|schema cache|does not exist/i.test(m) && !/Only the world|address|password|isn.t a site/i.test(m)) {
    return new Error('Publishing needs the latest online setup: Settings → Online setup → Copy the setup, then run it in Supabase’s SQL editor.');
  }
  return new Error(m);
}

export async function siteStatus(client: SupabaseClient, siteId: string): Promise<SiteStatus | null> {
  const { data, error } = await client.from('world_sites').select('address, published_at, previous_at, has_password').eq('id', siteId).maybeSingle();
  if (error) throw plainly(error);
  if (!data) return null;
  return { address: data.address as string, publishedAt: (data.published_at as string | null) ?? null, previousAt: (data.previous_at as string | null) ?? null, hasPassword: !!data.has_password };
}

async function sha(text: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const EXT: Record<string, string> = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/webm': 'webm', 'audio/x-m4a': 'm4a' };

async function blobOf(worldId: string, f: SnapshotFile): Promise<Blob | null> {
  if ('dataUrl' in f.from) return (await fetch(f.from.dataUrl)).blob();
  const blob = await worldFileBlob(worldId, f.from.fileId);
  if (!blob) return null;
  // Maps go out at most 2,400 px a side: enough to read, small enough for a phone.
  if (f.kind === 'map') return (await mapPicture(blob, 2400, 32)).blob;
  return blob;
}

export interface PublishOptions {
  /** A new password ('' takes it off); left out, the password stays as it is. */
  password?: string;
  onStage?: (stage: string) => void;
}

/** Publishes a site as the world is now. Answers when it went up and what went in. */
export async function publishSite(client: SupabaseClient, site: WorldSite, options: PublishOptions = {}): Promise<{ publishedAt: string; result: SnapshotResult }> {
  const say = options.onStage ?? (() => {});
  const content = contentOf(site.worldId);
  if (!content) throw new Error('That world isn’t here any more.');
  say('Taking the address…');
  const claim = await client.rpc('world_site_claim', { sid: site.id, wid: site.worldId, addr: site.address });
  if (claim.error) throw plainly(claim.error);
  let fileKey = String((claim.data as { fileKey: string }).fileKey);
  if (options.password !== undefined) {
    say(options.password ? 'Setting the password…' : 'Taking the password off…');
    const pw = await client.rpc('world_site_set_password', { sid: site.id, pass: options.password });
    if (pw.error) throw plainly(pw.error);
    fileKey = String(pw.data);
  }

  say('Making the site…');
  const at = new Date().toISOString();
  const result = await sealLocked(buildSnapshot(site, content, at), lockedPicture(site.worldId));
  const { snapshot, files } = result;

  say(files.length ? `Copying ${files.length} picture${files.length === 1 ? '' : 's'} and sound${files.length === 1 ? '' : 's'}…` : 'Copying files…');
  const listed = await client.storage.from(BUCKET).list(site.id, { limit: 1000 });
  const there = new Set((listed.data ?? []).map((f) => f.name));
  const used = new Set<string>();
  let done = 0;
  for (const f of files) {
    const source = 'fileId' in f.from ? `file:${f.from.fileId}` : `data:${await sha(f.from.dataUrl)}`;
    const blob = await blobOf(site.worldId, f);
    if (!blob) continue;
    const name = `${(await sha(`${fileKey}:${f.kind}:${source}`)).slice(0, 40)}.${EXT[blob.type] ?? (f.kind === 'sound' ? 'mp3' : 'webp')}`;
    used.add(name);
    snapshot.files[f.ref] = `${site.id}/${name}`;
    if (!there.has(name)) {
      const up = await client.storage.from(BUCKET).upload(`${site.id}/${name}`, blob, { contentType: blob.type || undefined, upsert: true, cacheControl: '31536000' });
      if (up.error) throw plainly(up.error.message.includes('Bucket not found') ? new Error('world_sites bucket missing') : up.error);
    }
    done += 1;
    if (files.length > 3) say(`Copying files… ${done} of ${files.length}`);
  }

  const chars = JSON.stringify(snapshot).length;
  if (chars > SNAPSHOT_MAX_CHARS) throw new Error(`This site is too big to publish (${Math.round(chars / 100_000) / 10} MB of text; 3.5 MB at most). Leave out some chapters or cards, or move pictures out of long chapters.`);

  say('Putting it up…');
  const before = await client.from('world_sites').select('files:snapshot->files').eq('id', site.id).maybeSingle();
  const pub = await client.rpc('world_site_publish', { sid: site.id, snap: snapshot });
  if (pub.error) throw plainly(pub.error);

  // Files neither this version nor the one before uses go.
  const keep = new Set(used);
  const prior = ((before.data as { files?: Record<string, string> | null } | null)?.files ?? {}) as Record<string, string>;
  for (const path of Object.values(prior)) keep.add(String(path).split('/').pop() ?? '');
  const stale = [...there].filter((n) => !keep.has(n)).map((n) => `${site.id}/${n}`);
  if (stale.length) await client.storage.from(BUCKET).remove(stale).catch(() => undefined);
  return { publishedAt: String(pub.data), result };
}

export async function rollBackSite(client: SupabaseClient, siteId: string): Promise<void> {
  const r = await client.rpc('world_site_rollback', { sid: siteId });
  if (r.error) throw plainly(r.error);
}

export async function unpublishSite(client: SupabaseClient, siteId: string): Promise<void> {
  const r = await client.rpc('world_site_unpublish', { sid: siteId });
  if (r.error) throw plainly(r.error);
}

/** A new password straight away (the next publish copies its files under new names). */
export async function setSitePassword(client: SupabaseClient, siteId: string, password: string): Promise<void> {
  const r = await client.rpc('world_site_set_password', { sid: siteId, pass: password });
  if (r.error) throw plainly(r.error);
}

/** Takes a site off the web for good: its files, its published copies and its address. */
export async function removeSiteOnline(client: SupabaseClient, siteId: string): Promise<void> {
  const listed = await client.storage.from(BUCKET).list(siteId, { limit: 1000 });
  const names = (listed.data ?? []).map((f) => `${siteId}/${f.name}`);
  if (names.length) await client.storage.from(BUCKET).remove(names);
  const r = await client.rpc('world_site_remove', { sid: siteId });
  if (r.error) throw plainly(r.error);
}

// ---- The preview ------------------------------------------------------------------------------------------------------

export const PREVIEW_CHANNEL = 'liferos-world-preview';

/** A snapshot for a preview on this computer: its files are this browser's own copies. */
export async function previewSnapshot(site: WorldSite): Promise<SnapshotResult | null> {
  const content = contentOf(site.worldId);
  if (!content) return null;
  const result = await sealLocked(buildSnapshot(site, content, new Date().toISOString()), lockedPicture(site.worldId));
  for (const f of result.files) {
    if ('dataUrl' in f.from) result.snapshot.files[f.ref] = f.from.dataUrl;
    else {
      const url = await worldFileUrl(site.worldId, f.from.fileId);
      if (url) result.snapshot.files[f.ref] = url;
    }
  }
  return result;
}

/**
 * Answers previews of a site (world.html?preview=<key>, in a tab or the editor's frame) with its snapshot, now and
 * whenever `send` is called again. Answers what stops it.
 */
export function servePreview(key: string, current: () => SiteSnapshot | null): { send: () => void; stop: () => void } {
  if (typeof BroadcastChannel === 'undefined') return { send: () => {}, stop: () => {} };
  const ch = new BroadcastChannel(PREVIEW_CHANNEL);
  const send = () => {
    const snapshot = current();
    if (snapshot) ch.postMessage({ key, snapshot });
  };
  ch.onmessage = (e: MessageEvent<{ ask?: string }>) => {
    if (e.data?.ask === key) send();
  };
  return { send, stop: () => ch.close() };
}
