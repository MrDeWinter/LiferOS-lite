import { useSyncExternalStore } from 'react';
import type { PersonId } from '../../types';
import type { MailAccount } from './types';

/**
 * Each person's mailboxes, kept on this device only (passwords included, like
 * every other key in LiferOS: they never go to the online database). Another
 * device asks for the password once. Profiles on one computer each have their own.
 */

const keyFor = (personId: PersonId) => `liferos.mail.v1.${personId}`;
const EVENT = 'liferos:mail-accounts';

interface Stored {
  accounts: MailAccount[];
  /** Where Mail opens next time. */
  lastAccountId?: string;
  lastFolder?: Record<string, string>;
}

const EMPTY: Stored = { accounts: [] };
const cache = new Map<string, Stored>();
/** What was last read for each person: kept so an unchanged mailbox stays the very same object. */
const lastRead = new Map<string, Stored>();

function read(personId: PersonId): Stored {
  const hit = cache.get(personId);
  if (hit) return hit;
  let stored: Stored = EMPTY;
  try {
    const raw = localStorage.getItem(keyFor(personId));
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Stored>;
      // Read again (another tab saved something): a mailbox that didn't change keeps its object,
      // so Mail doesn't start that mailbox over (losing the email you're reading).
      const before = new Map((lastRead.get(personId)?.accounts ?? []).map((a) => [a.id, a]));
      const accounts = (Array.isArray(parsed.accounts) ? parsed.accounts : []).map((a) => {
        const same = before.get(a.id);
        return same && JSON.stringify(same) === JSON.stringify(a) ? same : a;
      });
      stored = { accounts, lastAccountId: parsed.lastAccountId, lastFolder: parsed.lastFolder ?? {} };
    }
  } catch {
    stored = EMPTY;
  }
  cache.set(personId, stored);
  lastRead.set(personId, stored);
  return stored;
}

function write(personId: PersonId, next: Stored) {
  cache.set(personId, next);
  lastRead.set(personId, next);
  try {
    localStorage.setItem(keyFor(personId), JSON.stringify(next));
  } catch {
    // storage blocked: works until the page is closed
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(onChange: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (!e.key?.startsWith('liferos.mail.v1.')) return;
    cache.clear();
    onChange();
  };
  window.addEventListener(EVENT, onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener('storage', onStorage);
  };
}

/** This person's mailboxes on this device (outside React: e.g. sending for their agent). */
export const mailAccountsOf = (personId: PersonId): MailAccount[] => read(personId).accounts;

/** This person's mailboxes on this device, and where Mail last was. */
export function useMailStore(personId: PersonId): Stored {
  return useSyncExternalStore(subscribe, () => read(personId), () => read(personId));
}

export function addMailAccount(personId: PersonId, account: MailAccount): void {
  const now = read(personId);
  const others = now.accounts.filter((a) => a.email.toLowerCase() !== account.email.toLowerCase());
  write(personId, { ...now, accounts: [...others, account], lastAccountId: account.id });
}

export function updateMailAccount(personId: PersonId, id: string, patch: Partial<MailAccount>): void {
  const now = read(personId);
  write(personId, { ...now, accounts: now.accounts.map((a) => (a.id === id ? { ...a, ...patch, id } : a)) });
}

/** Takes a mailbox off this device (its mail stays on the mail server). */
export function removeMailAccount(personId: PersonId, id: string): void {
  const now = read(personId);
  const accounts = now.accounts.filter((a) => a.id !== id);
  const lastFolder = { ...(now.lastFolder ?? {}) };
  delete lastFolder[id];
  write(personId, { accounts, lastFolder, lastAccountId: now.lastAccountId === id ? accounts[0]?.id : now.lastAccountId });
}

export function rememberMailPlace(personId: PersonId, accountId: string, folder?: string): void {
  const now = read(personId);
  if (now.lastAccountId === accountId && (!folder || now.lastFolder?.[accountId] === folder)) return;
  write(personId, { ...now, lastAccountId: accountId, lastFolder: folder ? { ...(now.lastFolder ?? {}), [accountId]: folder } : now.lastFolder });
}

// "Add a mailbox" from elsewhere (Settings → Mail): Mail opens on the setup, whether or not it's open yet.
const SETUP_EVENT = 'liferos:mail-setup';
let setupWanted = false;

export function askForMailSetup(): void {
  setupWanted = true;
  window.dispatchEvent(new Event(SETUP_EVENT));
}

/** True once after askForMailSetup (Mail shows the setup). */
export function takeMailSetupRequest(): boolean {
  const wanted = setupWanted;
  setupWanted = false;
  return wanted;
}

export function onMailSetupRequest(listener: () => void): () => void {
  window.addEventListener(SETUP_EVENT, listener);
  return () => window.removeEventListener(SETUP_EVENT, listener);
}

export const newMailAccountId = () => `mbox-${typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Date.now().toString(36)}`;
