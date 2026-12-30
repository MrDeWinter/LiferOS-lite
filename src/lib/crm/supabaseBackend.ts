import type { SupabaseClient } from '@supabase/supabase-js';
import { COLLECTIONS, emptyData, type BlobRef, type Collection, type CrmBackend, type CrmData, type RemoteChange } from './db';

/**
 * The CRM online (Supabase), behind the same interface as the browser's
 * IndexedDB. Each item is one row: its JSON, plus the few columns the
 * privacy rules and indexes need (see supabase/migrations). Row-level
 * security decides what each person can read and write; this code never
 * filters by itself. Files go to the private "crm-files" bucket, filed by space.
 */

const TABLE: Record<Collection, string> = {
  spaces: 'crm_spaces',
  records: 'crm_records',
  activities: 'crm_activities',
  notes: 'crm_notes',
  tasks: 'crm_tasks',
  views: 'crm_views',
  notifications: 'crm_notifications',
  files: 'crm_files',
  campaigns: 'crm_campaigns',
};
/** Added after the first online setup: until its migration is run, it's left out (not an error). */
const LATER: Collection[] = ['campaigns'];
const missingTable = (error: { code?: string; message: string }) => error.code === '42P01' || error.code === 'PGRST205' || /does not exist|Could not find the table/i.test(error.message);
const COLLECTION_OF = Object.fromEntries(Object.entries(TABLE).map(([c, t]) => [t, c])) as Record<string, Collection>;
const BUCKET = 'crm-files';
const PAGE = 1000;

type Item = { id: string } & Record<string, unknown>;

/** The row for an item: columns the database can't fill in itself from the JSON. */
function toRow(collection: Collection, item: Item): Record<string, unknown> {
  switch (collection) {
    case 'spaces':
      // owner_id and member lists are filled in by a trigger from the JSON.
      return { id: item.id, owner_id: item.ownerId, data: item };
    case 'records':
      return { id: item.id, space_id: item.spaceId, type: item.type, data: item };
    case 'activities':
      return { id: item.id, space_id: item.spaceId, record_id: item.recordId, actor_id: item.actorId, kind: item.kind, data: item };
    case 'views':
      return { id: item.id, space_id: item.spaceId, owner_id: item.ownerId, shared: Boolean(item.shared), data: item };
    case 'notifications':
      return { id: item.id, space_id: item.spaceId, person_id: item.personId, data: item };
    case 'files':
      return { id: item.id, space_id: item.spaceId, record_id: item.recordId, data: item };
    default:
      return { id: item.id, space_id: item.spaceId, data: item };
  }
}

/** Plain words for what the database refuses. */
function plain(message: string): Error {
  if (/row-level security/i.test(message)) return new Error('You can’t change this: it was shared with you to view only, or it isn’t yours.');
  if (/crm_records_one_per_thing|duplicate key/i.test(message)) return new Error('That’s already in this space (same website, email or job posting).');
  if (/Only the owner/i.test(message)) return new Error('Only the owner can change who this space is shared with.');
  if (/JWT expired|not authenticated/i.test(message)) return new Error('Your sign-in has expired. Sign in again.');
  if (/Failed to fetch|NetworkError/i.test(message)) return new Error('You’re offline, so this change couldn’t be saved online.');
  return new Error(message);
}

export class SupabaseBackend implements CrmBackend {
  readonly persistent = true;
  /** userId: the signed-in person (saves are made as them). */
  constructor(
    private readonly client: SupabaseClient,
    private readonly userId: string,
  ) {}

  async loadAll(): Promise<CrmData> {
    const data = emptyData();
    await Promise.all(
      COLLECTIONS.map(async (collection) => {
        const items: unknown[] = [];
        for (let from = 0; ; from += PAGE) {
          const { data: rows, error } = await this.client.from(TABLE[collection]).select('data').range(from, from + PAGE - 1);
          if (error && LATER.includes(collection) && missingTable(error)) break;
          if (error) throw plain(error.message);
          items.push(...(rows ?? []).map((r) => (r as { data: unknown }).data));
          if (!rows || rows.length < PAGE) break;
        }
        (data as unknown as Record<Collection, unknown[]>)[collection] = items;
      }),
    );
    return data;
  }

  async put<C extends Collection>(collection: C, items: CrmData[C]): Promise<void> {
    if (items.length === 0) return;
    const rows = (items as unknown as Item[]).map((item) => toRow(collection, item));
    if (collection === 'notifications') {
      // A notification for someone else is only theirs to read, and "insert or
      // update" needs read access to the new row, so those go in as plain inserts
      // (a fresh id each, so nothing to update; a repeat is simply already there).
      const forOthers = rows.filter((r) => r.person_id !== this.userId);
      if (forOthers.length) {
        const { error } = await this.client.from(TABLE.notifications).insert(forOthers);
        if (error && error.code !== '23505') throw plain(error.message);
      }
      const own = rows.filter((r) => r.person_id === this.userId);
      if (own.length === 0) return;
      const { error } = await this.client.from(TABLE.notifications).upsert(own, { onConflict: 'id' });
      if (error) throw plain(error.message);
      return;
    }
    if (collection === 'spaces') {
      // Insert-or-update also needs the insert rule (your own spaces only), so a
      // space someone else owns (you edit it as an editor) is saved with an update.
      const others = rows.filter((r) => r.owner_id !== this.userId);
      for (const row of others) {
        const { error } = await this.client.from(TABLE.spaces).update({ data: row.data }).eq('id', row.id as string);
        if (error) throw plain(error.message);
      }
      const own = rows.filter((r) => r.owner_id === this.userId);
      if (own.length === 0) return;
      const { error } = await this.client.from(TABLE.spaces).upsert(own, { onConflict: 'id' });
      if (error) throw plain(error.message);
      return;
    }
    if (collection === 'activities') {
      // An email's, message's or call's entry has the same id wherever it's logged from
      // (another device, or someone else in the space), and entries other than comments are
      // never changed: one that's already there is left as it is.
      const logged = (r: Record<string, unknown>) => r.kind === 'email' || r.kind === 'message' || r.kind === 'call' || r.kind === 'meeting';
      const emails = rows.filter(logged);
      if (emails.length) {
        const { error } = await this.client.from(TABLE.activities).upsert(emails, { onConflict: 'id', ignoreDuplicates: true });
        if (error) throw plain(error.message);
      }
      const rest = rows.filter((r) => !logged(r));
      if (rest.length === 0) return;
      const { error } = await this.client.from(TABLE.activities).upsert(rest, { onConflict: 'id' });
      if (error) throw plain(error.message);
      return;
    }
    const { error } = await this.client.from(TABLE[collection]).upsert(rows, { onConflict: 'id' });
    if (error && LATER.includes(collection) && missingTable(error)) {
      throw new Error('Campaigns aren’t set up online yet. The owner copies the setup again in Settings → Online setup and runs it in Supabase.');
    }
    if (error) throw plain(error.message);
  }

  async remove(collection: Collection, ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const { error } = await this.client.from(TABLE[collection]).delete().in('id', ids);
    if (error) throw plain(error.message);
  }

  async putBlob(file: BlobRef, blob: Blob): Promise<void> {
    const { error } = await this.client.storage.from(BUCKET).upload(`${file.spaceId}/${file.id}`, blob, { upsert: true, contentType: blob.type || 'application/octet-stream' });
    if (error) throw plain(error.message);
  }

  async getBlob(file: BlobRef): Promise<Blob | undefined> {
    const { data, error } = await this.client.storage.from(BUCKET).download(`${file.spaceId}/${file.id}`);
    if (error) return undefined;
    return data ?? undefined;
  }

  async removeBlobs(files: BlobRef[]): Promise<void> {
    if (files.length === 0) return;
    await this.client.storage.from(BUCKET).remove(files.map((f) => `${f.spaceId}/${f.id}`));
  }

  /** Live changes from other people and devices (only rows this person may see arrive). */
  subscribe(onChange: (change: RemoteChange) => void): () => void {
    const channel = this.client.channel('liferos-crm');
    for (const table of Object.values(TABLE)) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, (payload) => {
        const collection = COLLECTION_OF[payload.table];
        if (!collection) return;
        if (payload.eventType === 'DELETE') {
          const id = (payload.old as { id?: string }).id;
          if (id) onChange({ collection, deletedId: id } as RemoteChange);
        } else {
          const item = (payload.new as { data?: unknown }).data;
          if (item) onChange({ collection, item } as RemoteChange);
        }
      });
    }
    channel.subscribe();
    return () => {
      void this.client.removeChannel(channel);
    };
  }
}
