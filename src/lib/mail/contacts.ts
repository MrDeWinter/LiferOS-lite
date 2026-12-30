import { useSyncExternalStore } from 'react';
import type { PersonId } from '../../types/crm';
import type { MailAddress } from './types';
import { canViewRecord, crmState, normalizeEmail, visibleSpaces } from '../crm/store';
import { recordTitle } from '../crm/schema';

/**
 * Mail's contact book: people the person writes to that aren't (or needn't be) in the CRM. Kept on this device per
 * person, like their mailboxes (nothing about Mail goes online); one contact per address. Write suggests from it, and
 * from the CRM's people, as addresses are typed.
 */

export interface MailContact {
  id: string;
  name: string;
  email: string;
  company?: string;
  phone?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
  /** When the person last wrote to them (suggestions put the people they write to most recently first). */
  lastWrittenAt?: string;
}

const keyFor = (personId: PersonId) => `liferos.mail.contacts.v1.${personId}`;
const CHANGED = 'liferos:mail-contacts';
const EMPTY: MailContact[] = [];
let cache: { personId: PersonId; raw: string | null; contacts: MailContact[] } | null = null;

function read(personId: PersonId): MailContact[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(keyFor(personId));
  } catch {
    return EMPTY;
  }
  if (cache && cache.personId === personId && cache.raw === raw) return cache.contacts;
  let contacts: MailContact[] = EMPTY;
  try {
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    contacts = Array.isArray(parsed) ? (parsed as MailContact[]).filter((c) => c && typeof c.email === 'string' && typeof c.id === 'string') : EMPTY;
  } catch {
    contacts = EMPTY;
  }
  cache = { personId, raw, contacts };
  return contacts;
}

function write(personId: PersonId, contacts: MailContact[]): void {
  try {
    localStorage.setItem(keyFor(personId), JSON.stringify(contacts));
  } catch {
    throw new Error('The contact couldn’t be saved: this browser’s storage is full or blocked.');
  }
  window.dispatchEvent(new Event(CHANGED));
}

export const contactsOf = (personId: PersonId): MailContact[] => read(personId);

/** The person's contacts, newest change shown at once in every window on this computer. */
export function useContacts(personId: PersonId): MailContact[] {
  return useSyncExternalStore(
    (onChange) => {
      const fromElsewhere = (e: StorageEvent) => {
        if (e.key === keyFor(personId)) onChange();
      };
      window.addEventListener(CHANGED, onChange);
      window.addEventListener('storage', fromElsewhere);
      return () => {
        window.removeEventListener(CHANGED, onChange);
        window.removeEventListener('storage', fromElsewhere);
      };
    },
    () => read(personId),
    () => EMPTY,
  );
}

const VALID = /^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/;
const newId = () => `mc-${typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`}`;
const clean = (value: unknown, max: number) => String(value ?? '').trim().slice(0, max);

export const contactWithAddress = (personId: PersonId, address: string): MailContact | undefined => {
  const wanted = normalizeEmail(address);
  return wanted ? read(personId).find((c) => normalizeEmail(c.email) === wanted) : undefined;
};

/**
 * Adds a contact, or changes one (by id). An address belongs to one contact: adding one that's there already
 * changes that contact instead. Answers the contact as saved.
 */
export function saveContact(personId: PersonId, input: { id?: string; name?: string; email: string; company?: string; phone?: string; notes?: string }): MailContact {
  // Written as Mail writes addresses (lower case), whatever case it was typed in.
  const email = clean(input.email, 254).toLowerCase();
  if (!VALID.test(email)) throw new Error(`“${email || 'That'}” isn’t an email address.`);
  const contacts = read(personId);
  const now = new Date().toISOString();
  const sameAddress = contacts.find((c) => normalizeEmail(c.email) === normalizeEmail(email));
  const existing = (input.id ? contacts.find((c) => c.id === input.id) : undefined) ?? sameAddress;
  if (input.id && sameAddress && sameAddress.id !== input.id) throw new Error(`${sameAddress.name || sameAddress.email} already has ${email}.`);
  const next: MailContact = {
    ...(existing ?? { id: newId(), createdAt: now }),
    name: clean(input.name, 120) || existing?.name || email.split('@')[0]!,
    email,
    company: input.company !== undefined ? clean(input.company, 120) || undefined : existing?.company,
    phone: input.phone !== undefined ? clean(input.phone, 40) || undefined : existing?.phone,
    notes: input.notes !== undefined ? clean(input.notes, 2000) || undefined : existing?.notes,
    updatedAt: now,
  } as MailContact;
  write(personId, existing ? contacts.map((c) => (c.id === existing.id ? next : c)) : [...contacts, next]);
  return next;
}

export function deleteContact(personId: PersonId, id: string): void {
  write(
    personId,
    read(personId).filter((c) => c.id !== id),
  );
}

/** The contacts written to now go first in Write's suggestions. */
export function noteWritten(personId: PersonId, addresses: string[]): void {
  const wanted = new Set(addresses.map((a) => normalizeEmail(a)).filter(Boolean));
  const contacts = read(personId);
  if (!contacts.some((c) => wanted.has(normalizeEmail(c.email)))) return;
  const now = new Date().toISOString();
  try {
    write(
      personId,
      contacts.map((c) => (wanted.has(normalizeEmail(c.email)) ? { ...c, lastWrittenAt: now } : c)),
    );
  } catch {
    // Only the order of suggestions; nothing lost.
  }
}

const norm = (text: string) => text.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

/** Contacts whose name, address or company has these words, people written to most recently first. */
export function findContacts(personId: PersonId, query: string): MailContact[] {
  const words = norm(query).split(/\s+/).filter(Boolean);
  const all = [...read(personId)].sort((a, b) => (b.lastWrittenAt ?? '').localeCompare(a.lastWrittenAt ?? '') || a.name.localeCompare(b.name));
  if (!words.length) return all;
  return all.filter((c) => {
    const text = norm(`${c.name} ${c.email} ${c.company ?? ''}`);
    return words.every((w) => text.includes(w));
  });
}

export interface AddressSuggestion extends MailAddress {
  /** Where it came from: the contact book or the CRM. */
  from: 'contact' | 'crm';
  detail?: string;
}

/** Who Write suggests for what's being typed: contacts first, then the CRM's leads and contacts the person can see. */
export function suggestAddresses(personId: PersonId, typed: string, skip: string[] = [], limit = 8): AddressSuggestion[] {
  const text = norm(typed.trim());
  if (!text) return [];
  const skipped = new Set(skip.map((a) => normalizeEmail(a)));
  const out: AddressSuggestion[] = [];
  const seen = new Set<string>();
  const add = (s: AddressSuggestion) => {
    const key = normalizeEmail(s.address);
    if (!key || seen.has(key) || skipped.has(key)) return;
    seen.add(key);
    out.push(s);
  };
  for (const c of findContacts(personId, text)) add({ name: c.name, address: c.email, from: 'contact', detail: c.company });
  const s = crmState();
  if (s.status === 'ready' && out.length < limit) {
    const spaces = new Map(visibleSpaces(s, personId).map((sp) => [sp.id, sp]));
    for (const r of s.records) {
      if (out.length >= limit * 2) break;
      if ((r.type !== 'lead' && r.type !== 'contact') || !r.email) continue;
      const space = spaces.get(r.spaceId);
      if (!space || !canViewRecord(r, space, personId)) continue;
      const name = recordTitle(r);
      if (!norm(`${name} ${r.email}`).includes(text)) continue;
      add({ name, address: r.email, from: 'crm', detail: r.type === 'lead' ? 'Lead in the CRM' : 'Contact in the CRM' });
    }
  }
  return out.slice(0, limit);
}
