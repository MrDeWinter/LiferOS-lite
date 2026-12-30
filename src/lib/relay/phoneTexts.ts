import { useSyncExternalStore } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Texts written in LiferOS that the person's own phone sends, kept in the online account (phone_texts, migration
 * 20261210000000_liferos_phone_texts.sql), so they can be written on the website, or anywhere, with the computer off.
 * Each text's id is made here (`ptext-…`): the phone's own LiferOS hands waiting texts
 * to the phone (CompanionHost), a computer that's on passes them on too (useRelayCrm, the same id), and the phone sends
 * each id once and says how it went. phone_devices says which phones have LiferCompanion signed in to the account,
 * so LiferOS offers texts without a computer. Online only: on this computer alone, texts go through the relay as before.
 */

export interface PhoneText {
  id: string;
  number: string;
  text: string;
  status: 'waiting' | 'sent' | 'failed' | 'discarded';
  error?: string;
  createdAt: string;
  sentAt?: string;
}

export interface PhoneDevice {
  id: string;
  name: string;
  seenAt: string;
}

interface State {
  status: 'off' | 'loading' | 'ready' | 'missing' | 'error';
  texts: PhoneText[];
  phones: PhoneDevice[];
}

/** A phone counts as able to text when its LiferCompanion was signed in this recently. */
const PHONE_FRESH_MS = 30 * 24 * 3_600_000;
/** Texts this old are let go of on the screens (a sent one is on the timeline anyway). */
const KEEP_MS = 14 * 24 * 3_600_000;
export const TEXT_LIMIT = 2000;

const OFF: State = { status: 'off', texts: [], phones: [] };
let state: State = OFF;
const listeners = new Set<() => void>();
let connection: { client: SupabaseClient; me: string; stop: () => void } | null = null;

function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

type Row = Record<string, unknown>;
const textOf = (r: Row): PhoneText => ({
  id: String(r.id),
  number: String(r.number),
  text: String(r.body ?? ''),
  status: (['waiting', 'sent', 'failed', 'discarded'].includes(String(r.status)) ? r.status : 'waiting') as PhoneText['status'],
  ...(r.error ? { error: String(r.error) } : {}),
  createdAt: String(r.created_at ?? ''),
  ...(r.sent_at ? { sentAt: String(r.sent_at) } : {}),
});

/** Digits only, as the phone's relay keeps numbers. */
export const textNumber = (n: string): string | null => {
  const digits = String(n ?? '').replace(/\D/g, '');
  return digits.length >= 6 && digits.length <= 15 ? digits : null;
};

const isMissing = (e: { code?: string; message: string }) => e.code === '42P01' || e.code === 'PGRST205' || /does not exist|Could not find the table/i.test(e.message);

async function load(): Promise<void> {
  if (!connection) return;
  const { client, me } = connection;
  const since = new Date(Date.now() - KEEP_MS).toISOString();
  const [texts, phones] = await Promise.all([
    client.from('phone_texts').select('*').gte('created_at', since).neq('status', 'discarded').order('created_at').limit(500),
    client.from('phone_devices').select('device_id, name, seen_at'),
  ]);
  if (connection?.me !== me) return;
  const bad = texts.error ?? phones.error;
  if (bad) {
    set({ status: isMissing(bad) ? 'missing' : 'error' });
    return;
  }
  set({
    status: 'ready',
    texts: (texts.data ?? []).map(textOf),
    phones: (phones.data ?? []).map((r) => ({ id: String(r.device_id), name: String(r.name ?? ''), seenAt: String(r.seen_at ?? '') })),
  });
}

/** Starts (or stops, with no client) the person's texts online, followed live and read again on return. */
export function connectPhoneTexts(client: SupabaseClient | null, me: string | null): void {
  if (connection && (connection.client !== client || connection.me !== me)) {
    connection.stop();
    connection = null;
    state = OFF;
    listeners.forEach((l) => l());
  }
  if (!client || !me || connection) return;
  set({ status: 'loading' });
  const channel = client
    .channel(`liferos-phone-texts-${me}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'phone_texts', filter: `person_id=eq.${me}` }, () => void load().catch(() => undefined))
    .subscribe((status) => {
      // What changed while the connection was down isn't replayed.
      if (status === 'SUBSCRIBED') void load().catch(() => undefined);
    });
  const onBack = () => {
    if (document.visibilityState === 'visible') void load().catch(() => undefined);
  };
  document.addEventListener('visibilitychange', onBack);
  window.addEventListener('online', onBack);
  connection = {
    client,
    me,
    stop: () => {
      void client.removeChannel(channel);
      document.removeEventListener('visibilitychange', onBack);
      window.removeEventListener('online', onBack);
    },
  };
  void load().catch(() => undefined);
}

export const phoneTextsState = (): State => state;
export const onPhoneTextsChange = subscribe;
export const usePhoneTexts = (): State => useSyncExternalStore(subscribe, () => state, () => state);

/** Whether a phone with LiferCompanion is signed in to the account (so texts can go from here). */
export const hasTextingPhone = (s: State = state): boolean => s.phones.some((p) => Date.now() - Date.parse(p.seenAt) < PHONE_FRESH_MS);

const newId = () => `ptext-${Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'[b % 64]).join('')}`;

function need(): { client: SupabaseClient; me: string } {
  if (!connection) throw new Error('Texts from here need LiferOS online.');
  if (state.status === 'missing') throw new Error('Texts from here aren’t set up online yet. The owner copies the setup again in Settings → Online setup and runs it in Supabase.');
  return connection;
}

/** Writes a text for the phone to send: it waits in the account until the phone has sent it. */
export async function queuePhoneText(number: string, text: string): Promise<PhoneText> {
  const { client, me } = need();
  const to = textNumber(number);
  const body = text.trim();
  if (!to || !body) throw new Error('There’s nothing to send.');
  if (body.length > TEXT_LIMIT) throw new Error('That’s too long for a text.');
  const minuteAgo = Date.now() - 60_000;
  if (state.texts.filter((t) => Date.parse(t.createdAt) > minuteAgo).length >= 20) throw new Error('That’s a lot of texts in a minute. Wait a moment.');
  const row = { id: newId(), person_id: me, number: to, body, status: 'waiting' };
  const { error } = await client.from('phone_texts').insert(row);
  if (error) throw new Error(isMissing(error) ? 'Texts from here aren’t set up online yet. The owner copies the setup again in Settings → Online setup and runs it in Supabase.' : error.message);
  const made = textOf({ ...row, created_at: new Date().toISOString() });
  set({ texts: [...state.texts.filter((t) => t.id !== made.id), made] });
  return made;
}

/** A text that didn't go goes again, as a new text (the phone sends each only once), in the old one's place. */
export async function retryPhoneText(id: string): Promise<PhoneText> {
  const old = state.texts.find((t) => t.id === id);
  if (!old || old.status !== 'failed') throw new Error('That text isn’t waiting to go again.');
  const made = await queuePhoneText(old.number, old.text);
  await discardPhoneText(id);
  return made;
}

/** Lets go of a text that didn't go. */
export async function discardPhoneText(id: string): Promise<void> {
  const { client } = need();
  const { error } = await client.from('phone_texts').update({ status: 'discarded' }).eq('id', id);
  if (error) throw new Error(error.message);
  set({ texts: state.texts.filter((t) => t.id !== id) });
}

/** How a text went, as the phone said (from the phone's own LiferOS, or a computer that passed it on). Safe twice. */
export async function markPhoneText(id: string, ok: boolean, error?: string): Promise<void> {
  if (!connection || !/^ptext-/.test(id)) return;
  const had = state.texts.find((t) => t.id === id);
  if (had && had.status === (ok ? 'sent' : 'failed')) return;
  const { error: problem } = await connection.client
    .from('phone_texts')
    .update({ status: ok ? 'sent' : 'failed', error: ok ? null : (error ?? 'The phone couldn’t send it.').slice(0, 200) })
    .eq('id', id)
    .in('status', ['waiting', 'failed']);
  if (problem) throw new Error(problem.message);
  void load().catch(() => undefined);
}

/** The phone's own LiferOS says this phone is there (at most once an hour per phone). */
const noted = new Map<string, number>();
export function notePhoneHere(deviceId: string, name: string): void {
  if (!connection || !deviceId) return;
  const last = noted.get(deviceId) ?? 0;
  if (Date.now() - last < 3_600_000) return;
  noted.set(deviceId, Date.now());
  const { client, me } = connection;
  void client
    .from('phone_devices')
    .upsert({ person_id: me, device_id: deviceId.slice(0, 100), name: name.slice(0, 80), seen_at: new Date().toISOString() }, { onConflict: 'person_id,device_id' })
    .then(({ error }) => {
      if (error) noted.delete(deviceId);
      else void load().catch(() => undefined);
    });
}
