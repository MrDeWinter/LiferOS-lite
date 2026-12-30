import { useSyncExternalStore } from 'react';
import type { PersonId } from '../../types';

/**
 * A small store kept in this browser per person (localStorage), that every LiferOS window follows: a change made in
 * one window shows in the others at once (the `storage` event), and in this window through its own event. The same
 * shape Mail's other device-kept parts use (accounts.ts, assistant.ts), written once for the new ones.
 */
export interface PersonStore<T> {
  read: (personId: PersonId) => T;
  update: (personId: PersonId, change: (current: T) => T) => T;
  use: (personId: PersonId) => T;
  subscribe: (onChange: () => void) => () => void;
  /** Replaces what's kept (e.g. with what came from the online account), without telling it back online. */
  replace: (personId: PersonId, next: T) => void;
}

export function personStore<T extends object>(prefix: string, empty: T, normalize: (raw: Partial<T>) => T = (raw) => ({ ...empty, ...raw }), trim?: (value: T) => T): PersonStore<T> {
  const event = `liferos:${prefix}`;
  const cache = new Map<string, T>();
  const keyFor = (personId: PersonId) => `${prefix}.${personId}`;

  const read = (personId: PersonId): T => {
    const hit = cache.get(personId);
    if (hit) return hit;
    let value = empty;
    try {
      const raw = localStorage.getItem(keyFor(personId));
      if (raw) value = normalize(JSON.parse(raw) as Partial<T>);
    } catch {
      value = empty;
    }
    cache.set(personId, value);
    return value;
  };

  const write = (personId: PersonId, next: T) => {
    const kept = trim ? trim(next) : next;
    cache.set(personId, kept);
    try {
      localStorage.setItem(keyFor(personId), JSON.stringify(kept));
    } catch {
      // storage full or blocked: it works until the page is closed
    }
    window.dispatchEvent(new CustomEvent(event, { detail: personId }));
    return kept;
  };

  const subscribe = (onChange: () => void) => {
    const onStorage = (e: StorageEvent) => {
      if (!e.key?.startsWith(`${prefix}.`)) return;
      cache.delete(e.key.slice(prefix.length + 1));
      onChange();
    };
    window.addEventListener(event, onChange);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(event, onChange);
      window.removeEventListener('storage', onStorage);
    };
  };

  return {
    read,
    update: (personId, change) => write(personId, change(read(personId))),
    use: (personId) => useSyncExternalStore(subscribe, () => read(personId), () => read(personId)),
    subscribe,
    replace: (personId, next) => {
      write(personId, next);
    },
  };
}

/** A short id that sorts by when it was made. */
export const newId = (prefix: string) => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

/** An email's key in a mailbox: its Message-ID without the brackets, in lower case. */
export const messageKey = (messageId: string | null | undefined) => (messageId ?? '').trim().replace(/^<|>$/g, '').toLowerCase();
