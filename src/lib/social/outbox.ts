import { supabaseClient } from '../supabase';

/**
 * Instagram only takes a picture from a public web address: it fetches the picture itself. So just before a post goes out,
 * each picture is put in the online account's `social-outbox` (a public bucket, supabase/migrations/…_liferos_social_outbox.sql)
 * under a random name in the person's own folder, Instagram is given the address, and the picture is deleted right after.
 * The post is public anyway; the picture is there for about a minute and its name can't be guessed. Anything a crash left
 * behind is cleared after a day (`sweepOutbox`). It needs the online account, which is said in words when it's missing.
 */

const BUCKET = 'social-outbox';
const KEEP_MS = 24 * 60 * 60 * 1000;
const SWEEP_EVERY_MS = 60 * 60 * 1000;

export interface Outbox {
  /** Puts the pictures where Instagram can fetch them: their public addresses, and the paths to delete afterwards. */
  handOver(pictures: Blob[]): Promise<{ urls: string[]; paths: string[] }>;
  remove(paths: string[]): Promise<void>;
  /** Clears what has waited longer than a day. */
  sweep(): Promise<void>;
}

const NEEDS_ONLINE = 'Instagram needs LiferOS’s online account: your pictures are handed to Instagram through a temporary public address, which lives there. Sign in with your online account (Settings → Online setup) and try again.';
const NEEDS_SETUP = 'LiferOS’s online setup needs its latest update before Instagram can be used (it adds the place your pictures wait in for a minute). The owner can run it from Settings → Online setup.';

async function who() {
  const client = supabaseClient();
  const { data } = client ? await client.auth.getSession() : { data: { session: null } };
  const id = data.session?.user.id;
  if (!client || !id) throw new Error(NEEDS_ONLINE);
  return { client, id };
}

const online: Outbox = {
  async handOver(pictures) {
    const { client, id } = await who();
    const paths: string[] = [];
    const urls: string[] = [];
    try {
      for (const blob of pictures) {
        const path = `${id}/${crypto.randomUUID()}.jpg`;
        const { error } = await client.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false, cacheControl: '300' });
        if (error) throw new Error(/bucket/i.test(error.message) && /not found/i.test(error.message) ? NEEDS_SETUP : `The online account wouldn’t take a picture for Instagram: ${error.message}`);
        paths.push(path);
        urls.push(client.storage.from(BUCKET).getPublicUrl(path).data.publicUrl);
      }
    } catch (error) {
      // Whatever went up before the failure comes down again.
      if (paths.length) await client.storage.from(BUCKET).remove(paths).catch(() => undefined);
      throw error;
    }
    return { urls, paths };
  },

  async remove(paths) {
    if (!paths.length) return;
    const client = supabaseClient();
    if (client) await client.storage.from(BUCKET).remove(paths);
  },

  async sweep() {
    const { client, id } = await who();
    const { data } = await client.storage.from(BUCKET).list(id, { limit: 100 });
    const old = (data ?? []).filter((f) => f.created_at && Date.now() - Date.parse(f.created_at) > KEEP_MS).map((f) => `${id}/${f.name}`);
    if (old.length) await client.storage.from(BUCKET).remove(old);
  },
};

let current: Outbox = online;
let lastSweep = 0;

export const handOverPictures = (pictures: Blob[]) => current.handOver(pictures);
/** Takes the pictures down again; never throws (what is left is cleared by the sweep). */
export const removeHandedOver = (paths: string[]) => current.remove(paths).catch(() => undefined);

/** Clears what a crash left in the outbox, at most once an hour and only where there is an online account. */
export async function maybeSweepOutbox(): Promise<void> {
  if (Date.now() - lastSweep < SWEEP_EVERY_MS) return;
  lastSweep = Date.now();
  await current.sweep().catch(() => undefined);
}

/** Tests stand in for the online account. */
export function setOutboxForTests(outbox: Outbox | null) {
  current = outbox ?? online;
  lastSweep = 0;
}
