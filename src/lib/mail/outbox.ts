import { useEffect, useState } from 'react';
import type { PersonId } from '../../types';
import type { ComposeDraft, ComposeRequest } from './compose';
import type { MailMessage, OutgoingMail } from './types';
import { mailAccountsOf } from './accounts';
import { sendMail } from './relay';
import { noteWritten } from './contacts';
import { answeredEmail } from './assistant';
import { logSentEmail } from './crmMail';
import { newId } from './localStore';

/**
 * Emails waiting to go: a scheduled email (sent at its time), and every email during its Undo seconds. They're kept in
 * this browser (IndexedDB, files included) so a reload or a closed window loses nothing, and sent by whichever
 * LiferOS window gets to it first: an email is claimed before it's sent (a lease of a few minutes, in one
 * transaction), so two windows never send it twice. A scheduled email whose time came more than three hours ago while
 * LiferOS was closed isn't sent by surprise: it's Missed, and waits for the person.
 */

export type OutboxStatus = 'waiting' | 'sending' | 'sent' | 'missed' | 'failed';

export interface OutboxItem {
  id: string;
  personId: PersonId;
  accountId: string;
  /** undo: the few seconds after Send; scheduled: the person chose a time. */
  kind: 'undo' | 'scheduled';
  mail: OutgoingMail;
  sentFolder?: string | null;
  /** The plain text the person wrote (what the CRM's timeline keeps). */
  text: string;
  /** Written from this CRM record. */
  recordId?: string;
  /** Answering this email (its star from the Mail assistant comes off once it's sent). */
  answering?: { messageId: string | null; folder?: string; uid?: number };
  sendAt: string;
  status: OutboxStatus;
  claimedBy?: string;
  claimUntil?: number;
  problem?: string;
  createdAt: string;
  sentAt?: string;
  /** To open it again as it was (Undo, changing a scheduled email). */
  draft: ComposeDraft & { kind: ComposeRequest['kind']; original?: MailMessage; folder?: string; inReplyTo?: string; references?: string[] };
}

/** A scheduled email this late is Missed rather than sent by surprise. */
export const MISSED_AFTER_MS = 3 * 60 * 60_000;
const CLAIM_MS = 3 * 60_000;
const KEEP_SENT_MS = 24 * 60 * 60_000;
const DB = 'liferos-mail-outbox';
const STORE = 'items';
const CHANNEL = 'liferos-mail-outbox';
/** This window, as the one that claims emails. */
const WINDOW_ID = newId('win');

let dbPromise: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: 'id' });
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  return dbPromise;
}

const request = <T,>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

let channel: BroadcastChannel | null = null;
const listeners = new Set<() => void>();
function told() {
  for (const l of listeners) l();
}
function tell() {
  told();
  try {
    channel ??= new BroadcastChannel(CHANNEL);
    channel.postMessage('changed');
  } catch {
    // no channel: this window still knows
  }
}
function listen(onChange: () => void): () => void {
  listeners.add(onChange);
  try {
    channel ??= new BroadcastChannel(CHANNEL);
    channel.onmessage = () => told();
  } catch {
    // no channel
  }
  return () => listeners.delete(onChange);
}

export async function outboxOf(personId: PersonId): Promise<OutboxItem[]> {
  const store = (await db()).transaction(STORE, 'readonly').objectStore(STORE);
  const all = (await request(store.getAll())) as OutboxItem[];
  return all.filter((i) => i.personId === personId).sort((a, b) => a.sendAt.localeCompare(b.sendAt));
}

async function put(item: OutboxItem) {
  const store = (await db()).transaction(STORE, 'readwrite').objectStore(STORE);
  await request(store.put(item));
  tell();
}

async function remove(id: string) {
  const store = (await db()).transaction(STORE, 'readwrite').objectStore(STORE);
  await request(store.delete(id));
  tell();
}

/** Changes an item in one transaction, from what's stored now; null when `change` says no (or it's gone). */
async function changeItem(id: string, change: (item: OutboxItem) => OutboxItem | null): Promise<OutboxItem | null> {
  const tx = (await db()).transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  const current = (await request(store.get(id))) as OutboxItem | undefined;
  const next = current ? change(current) : null;
  if (next) store.put(next);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  if (next) tell();
  return next;
}

/** Puts an email in the outbox; it goes at `sendAt`. */
export async function queueEmail(item: Omit<OutboxItem, 'id' | 'status' | 'createdAt'>): Promise<OutboxItem> {
  const full: OutboxItem = { ...item, id: newId('out'), status: 'waiting', createdAt: new Date().toISOString() };
  await put(full);
  if (full.kind === 'undo') setTimeout(() => void deliver(full.id), Math.max(0, Date.parse(full.sendAt) - Date.now()) + 50);
  return full;
}

/** Takes an email out of the outbox before it goes (Undo, Cancel); null when it's already on its way or gone. */
export async function takeBack(id: string): Promise<OutboxItem | null> {
  // Read and delete in one transaction, so no window can claim it in between.
  const tx = (await db()).transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  const item = (await request(store.get(id))) as OutboxItem | undefined;
  const mayTake = item && (item.status === 'waiting' || item.status === 'missed' || item.status === 'failed');
  if (mayTake) store.delete(id);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  if (!mayTake) return null;
  tell();
  return item;
}

/** A scheduled email at another time (and Missed or failed ones waiting again). */
export const reschedule = (id: string, sendAt: string) => changeItem(id, (item) => (item.status === 'sending' || item.status === 'sent' ? null : { ...item, sendAt, status: 'waiting', problem: undefined, claimedBy: undefined, claimUntil: undefined }));

/** Sends one now (Send now on a scheduled or Missed email). */
export async function sendNow(id: string): Promise<void> {
  await reschedule(id, new Date(Date.now()).toISOString());
  await deliver(id);
}

/** Claims an email and sends it, if it's due and nobody else has it. */
export async function deliver(id: string): Promise<'sent' | 'not due' | 'taken' | 'missed' | 'failed'> {
  const now = Date.now();
  let missed = false;
  const claimed = await changeItem(id, (item) => {
    if (item.status !== 'waiting') return null;
    if (item.claimUntil && item.claimUntil > now && item.claimedBy !== WINDOW_ID) return null;
    const due = Date.parse(item.sendAt);
    if (due > now) return null;
    if (item.kind === 'scheduled' && now - due > MISSED_AFTER_MS) {
      missed = true;
      return { ...item, status: 'missed' };
    }
    return { ...item, status: 'sending', claimedBy: WINDOW_ID, claimUntil: now + CLAIM_MS };
  });
  if (missed) return 'missed';
  if (!claimed) return 'taken';
  const account = mailAccountsOf(claimed.personId).find((a) => a.id === claimed.accountId);
  if (!account) {
    await changeItem(id, (item) => ({ ...item, status: 'failed', problem: 'That mailbox isn’t on this device any more.' }));
    return 'failed';
  }
  try {
    const result = await sendMail(account, claimed.mail, claimed.sentFolder ?? undefined);
    await changeItem(id, (item) => ({ ...item, status: 'sent', sentAt: new Date().toISOString(), claimUntil: undefined }));
    noteWritten(claimed.personId, [...claimed.mail.to, ...claimed.mail.cc, ...claimed.mail.bcc].map((a) => a.address));
    if (claimed.answering?.messageId) {
      await answeredEmail(claimed.personId, account, claimed.answering.messageId, claimed.answering.folder && claimed.answering.uid ? { folder: claimed.answering.folder, uid: claimed.answering.uid } : undefined).catch(() => undefined);
    }
    logSentEmail(claimed.personId, account, { mail: claimed.mail, text: claimed.text, messageId: result.messageId, date: new Date().toISOString() }, claimed.recordId);
    return 'sent';
  } catch (error) {
    await changeItem(id, (item) => ({ ...item, status: 'failed', claimUntil: undefined, problem: error instanceof Error ? error.message : String(error) }));
    return 'failed';
  }
}

/** Removes sent emails older than a day, and an email the person discards. */
export async function discard(id: string) {
  await remove(id);
}

async function tidy(personId: PersonId) {
  const cutoff = Date.now() - KEEP_SENT_MS;
  for (const item of await outboxOf(personId)) if (item.status === 'sent' && Date.parse(item.sentAt ?? item.sendAt) < cutoff) await remove(item.id);
}

/** The person's outbox, kept up to date in every window. */
export function useOutbox(personId: PersonId): OutboxItem[] {
  const [items, setItems] = useState<OutboxItem[]>([]);
  useEffect(() => {
    let alive = true;
    const load = () =>
      void outboxOf(personId)
        .then((list) => alive && setItems(list))
        .catch(() => undefined);
    load();
    const stop = listen(load);
    return () => {
      alive = false;
      stop();
    };
  }, [personId]);
  return items;
}

/**
 * Sends what's due, while LiferOS is open (one window per person runs it: useLeader). Every few seconds, so an Undo
 * window that closed early still sends its email on time, and a scheduled email goes within moments of its time.
 */
export function useOutboxRunner(personId: PersonId, leader: boolean): void {
  useEffect(() => {
    if (!leader) return;
    let running = false;
    const tick = async () => {
      if (running) return;
      running = true;
      try {
        const now = Date.now();
        for (const item of await outboxOf(personId)) {
          // A claim that ran out (a window that closed mid-send) is waiting again: it was never confirmed sent.
          if (item.status === 'sending' && (item.claimUntil ?? 0) < now) await changeItem(item.id, (i) => (i.status === 'sending' ? { ...i, status: 'waiting', claimedBy: undefined, claimUntil: undefined } : null));
          if (item.status === 'waiting' && Date.parse(item.sendAt) <= now) await deliver(item.id);
        }
        await tidy(personId);
      } catch {
        // the next tick tries again
      } finally {
        running = false;
      }
    };
    void tick();
    const timer = window.setInterval(() => void tick(), 5000);
    return () => window.clearInterval(timer);
  }, [personId, leader]);
}
