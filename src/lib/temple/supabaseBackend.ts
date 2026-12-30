import type { SupabaseClient } from '@supabase/supabase-js';
import type { DayChange, TempleBackend, TempleChange, TempleData } from './backend';
import { signedInNow } from '../signedIn';
import { cleanCard, cleanDay, cleanItem, cleanJournalDay, cleanTotals, NEW_TOTALS, type JournalDay, type TempleCard, type TempleDay, type TempleItem, type TempleTotals } from './record';

/**
 * The Temple online (supabase/migrations/…_liferos_temple.sql): one row per
 * person per day, merged in the database by `temple_record` so devices never
 * overwrite each other; quests, habits and things to avoid as one row each;
 * and the totals, saved only if no other device folded days first. Everything
 * is private to its person (row-level security). Health details never come
 * here, only daily totals (a later stage).
 */

const missingTable = (error: { code?: string; message: string }) => error.code === '42P01' || error.code === 'PGRST205' || error.code === 'PGRST202' || /does not exist|Could not find the (table|function)/i.test(error.message);

/** Plain words for what the database refuses. */
function plain(error: { code?: string; message: string }): Error {
  if (missingTable(error)) return new Error('The Temple isn’t set up online yet. The owner copies the setup again in Settings → Online setup and runs it in Supabase.');
  if (/temple_days_size/i.test(error.message)) return new Error('This day has too much on it to save online.');
  // A kind of item from a newer LiferOS (training's routines) before its setup was run online.
  if (/temple_items_kind_check/i.test(error.message)) return new Error('Training isn’t set up online yet: the owner copies the setup again in Settings → Online setup and runs it in Supabase. Until then, routines made here last only until LiferOS closes.');
  if (/JWT expired|not authenticated/i.test(error.message)) return new Error('Your sign-in has expired. Sign in again.');
  if (/Failed to fetch|NetworkError/i.test(error.message)) return new Error('You’re offline, so this couldn’t be saved online yet.');
  return new Error(error.message);
}

/** What a load says while the sign-in isn't back yet (store.ts tries again). */
export const NOT_SIGNED_IN = 'Waiting for your sign-in before opening the Temple.';

export class SupabaseTempleBackend implements TempleBackend {
  readonly persistent = true;
  constructor(private readonly client: SupabaseClient) {}

  async load(_personId: string, journalFrom: string): Promise<TempleData> {
    // Without a sign-in the database answers every table with no rows, and the Temple would open as if it had nothing
    // (on 2026-12-19 the phone's own LiferOS, opened in the background, showed a third of the XP and no routines, and
    // never read it again). Not an answer: the store tries again.
    if (!(await signedInNow(this.client))) throw new Error(NOT_SIGNED_IN);
    const [days, items, totals, journal, cards] = await Promise.all([
      this.client.from('temple_days').select('day, entries'),
      this.client.from('temple_items').select('data'),
      this.client.from('temple_totals').select('data, version').maybeSingle(),
      this.client.from('temple_journal').select('day, data').gte('day', journalFrom),
      this.allCards(),
    ]);
    // Until the owner runs the Temple's setup online, it opens empty and says why on the first save.
    if (days.error && missingTable(days.error)) return { days: [], items: [], totals: NEW_TOTALS, journal: [], cards: [] };
    for (const r of [days, items, totals]) if (r.error) throw plain(r.error);
    const t = totals.data as { data?: unknown; version?: number } | null;
    return {
      days: ((days.data ?? []) as { day: string; entries: unknown }[]).map((r) => cleanDay(r.day, r.entries)),
      items: ((items.data ?? []) as { data: unknown }[]).map((r) => cleanItem(r.data)).filter((i): i is TempleItem => i !== null),
      totals: t ? { ...cleanTotals(t.data), version: t.version ?? 0 } : NEW_TOTALS,
      // The journal and flashcards came with a later setup: until it's run, they're simply empty.
      journal: journal.error ? [] : ((journal.data ?? []) as { day: string; data: unknown }[]).map((r) => cleanJournalDay(r.day, r.data)),
      cards,
    };
  }

  /** Every card, a page at a time. */
  private async allCards(): Promise<TempleCard[]> {
    const out: TempleCard[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await this.client.from('temple_cards').select('data').range(from, from + 999);
      if (error) return out;
      for (const row of (data ?? []) as { data: unknown }[]) {
        const card = cleanCard(row.data);
        if (card) out.push(card);
      }
      if (!data || data.length < 1000) return out;
    }
  }

  async record(_personId: string, change: DayChange): Promise<TempleDay> {
    const { data, error } = await this.client.rpc('temple_record', {
      p_day: change.day,
      p_add: change.add ?? {},
      p_replace: change.replace ?? {},
      p_remove: change.remove ?? [],
    });
    if (error) throw plain(error);
    return cleanDay(change.day, data);
  }

  async putItem(_personId: string, item: TempleItem): Promise<void> {
    const { error } = await this.client.from('temple_items').upsert({ id: item.id, kind: item.kind, data: item }, { onConflict: 'id' });
    if (error) throw plain(error);
  }

  async removeItem(_personId: string, id: string): Promise<void> {
    const { error } = await this.client.from('temple_items').delete().eq('id', id);
    if (error) throw plain(error);
  }

  async saveTotals(_personId: string, totals: TempleTotals, expected: number): Promise<boolean> {
    const { version: _version, ...data } = totals;
    const { data: saved, error } = await this.client.rpc('temple_save_totals', { p_data: data, p_expected: expected });
    if (error) throw plain(error);
    return saved === true;
  }

  async removeDays(_personId: string, days: string[]): Promise<void> {
    if (!days.length) return;
    const { error } = await this.client.from('temple_days').delete().in('day', days);
    if (error) throw plain(error);
  }

  async saveJournal(_personId: string, journal: JournalDay): Promise<void> {
    const { day, ...data } = journal;
    const { error } = await this.client.from('temple_journal').upsert({ day, data: { ...data, day } }, { onConflict: 'person_id,day' });
    if (error) throw plain(error);
  }

  async loadJournalDay(_personId: string, day: string): Promise<JournalDay | null> {
    const { data, error } = await this.client.from('temple_journal').select('day, data').eq('day', day).maybeSingle();
    if (error || !data) return null;
    return cleanJournalDay((data as { day: string }).day, (data as { data: unknown }).data);
  }

  async putCards(_personId: string, cards: TempleCard[]): Promise<void> {
    if (!cards.length) return;
    for (let i = 0; i < cards.length; i += 500) {
      const rows = cards.slice(i, i + 500).map((card) => ({ id: card.id, deck_id: card.deckId, data: card }));
      const { error } = await this.client.from('temple_cards').upsert(rows, { onConflict: 'id' });
      if (error) throw plain(error);
    }
  }

  async removeCards(_personId: string, ids: string[]): Promise<void> {
    for (let i = 0; i < ids.length; i += 500) {
      const { error } = await this.client.from('temple_cards').delete().in('id', ids.slice(i, i + 500));
      if (error) throw plain(error);
    }
  }

  subscribe(_personId: string, onChange: (change: TempleChange) => void): () => void {
    const channel = this.client.channel('liferos-temple');
    channel.on('postgres_changes', { event: '*', schema: 'public', table: 'temple_days' }, (payload) => {
      if (payload.eventType === 'DELETE') {
        const day = (payload.old as { day?: string }).day;
        if (day) onChange({ type: 'day-removed', day });
      } else {
        const row = payload.new as { day?: string; entries?: unknown };
        if (row.day) onChange({ type: 'day', day: cleanDay(row.day, row.entries) });
      }
    });
    channel.on('postgres_changes', { event: '*', schema: 'public', table: 'temple_items' }, (payload) => {
      if (payload.eventType === 'DELETE') {
        const id = (payload.old as { id?: string }).id;
        if (id) onChange({ type: 'item-removed', id });
      } else {
        const item = cleanItem((payload.new as { data?: unknown }).data);
        if (item) onChange({ type: 'item', item });
      }
    });
    channel.on('postgres_changes', { event: '*', schema: 'public', table: 'temple_journal' }, (payload) => {
      if (payload.eventType === 'DELETE') return;
      const row = payload.new as { day?: string; data?: unknown };
      if (row.day) onChange({ type: 'journal', day: cleanJournalDay(row.day, row.data) });
    });
    channel.on('postgres_changes', { event: '*', schema: 'public', table: 'temple_cards' }, (payload) => {
      if (payload.eventType === 'DELETE') {
        const id = (payload.old as { id?: string }).id;
        if (id) onChange({ type: 'card-removed', id });
      } else {
        const card = cleanCard((payload.new as { data?: unknown }).data);
        if (card) onChange({ type: 'card', card });
      }
    });
    channel.on('postgres_changes', { event: '*', schema: 'public', table: 'temple_totals' }, (payload) => {
      if (payload.eventType === 'DELETE') return;
      const row = payload.new as { data?: unknown; version?: number };
      onChange({ type: 'totals', totals: { ...cleanTotals(row.data), version: row.version ?? 0 } });
    });
    channel.subscribe();
    return () => {
      void this.client.removeChannel(channel);
    };
  }
}
