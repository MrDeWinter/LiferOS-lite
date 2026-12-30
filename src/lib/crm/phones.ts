import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/min';
import type { Contact, CrmActivity, CrmRecord, CrmSpace, Lead, MessageChannel, PersonId } from '../../types/crm';
import { canEditSpace, canViewRecord, type CrmState } from './store';
import { sourcesOf } from './emails';

/**
 * Phones in the CRM: the numbers leads and contacts are reached at, written the
 * way WhatsApp and texts name them (digits with the country code), which CRM
 * people a message is with, and the messages a record's Messages tab shows.
 * Only leads and contacts are matched, so messages with anyone who isn't in the
 * CRM are never picked up.
 */

/**
 * A number as messages name it: digits with the country code ("+45 12 34 56 78"
 * and "0045 12345678" → "4512345678"). Numbers written without a country code are
 * read as `country`'s. Null when it isn't a phone number.
 */
export function phoneDigits(input: string | undefined | null, country?: string): string | null {
  const raw = input?.trim();
  if (!raw || !/\d/.test(raw)) return null;
  const international = raw.replace(/^00(?=\d)/, '+');
  const parsed = parsePhoneNumberFromString(international, country ? (country.toUpperCase() as CountryCode) : undefined);
  if (parsed?.isPossible()) return parsed.number.slice(1);
  // Written with its country code but without the "+" ("4512345678").
  if (!international.startsWith('+')) {
    const withPlus = parsePhoneNumberFromString(`+${raw.replace(/\D/g, '')}`);
    if (withPlus?.isPossible()) return withPlus.number.slice(1);
  }
  return null;
}

/**
 * A short fingerprint of a list (FNV-1a), the same as LiferOS's WhatsApp
 * connector and Relay work out for the list they have: when the two differ, the
 * page sends its list (vite-plugins/whatsapp/connector.mjs, relay/server.mjs).
 */
export function listFingerprint(values: string[]): string {
  let h = 0x811c9dc5;
  const text = values.join('\n');
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${(h >>> 0).toString(36)}:${values.length}`;
}

/** A number written for people: "+45 12 34 56 78". */
export function formatPhone(digits: string): string {
  return parsePhoneNumberFromString(`+${digits}`)?.formatInternational() ?? `+${digits}`;
}

/**
 * The country numbers without a country code are read in: where the person
 * lives (Settings → Language & region), or else their own phone's country.
 */
export function defaultCountry(regionCountry: string | undefined, ownNumber?: string | null): string | undefined {
  if (regionCountry) return regionCountry.toUpperCase();
  return ownNumber ? parsePhoneNumberFromString(`+${ownNumber}`)?.country : undefined;
}

/** The numbers a lead or contact is reached at (a contact's mobile first). */
export function numbersOfPerson(record: Lead | Contact, country?: string): string[] {
  const written = record.type === 'contact' ? [record.mobile, record.phone] : [record.phone];
  return [...new Set(written.map((n) => phoneDigits(n, country)).filter((n): n is string => Boolean(n)))];
}

export interface PhoneMatch {
  record: Lead | Contact;
  space: CrmSpace;
  /** May put messages on their timeline (people who can only view a space can't). */
  canEdit: boolean;
  /** Messages with them go on this timeline by themselves: in the person's own space, or one where they chose so. */
  auto: boolean;
}

/** Messages with this lead or contact go on its timeline by themselves for this person. */
export function logsMessages(record: Lead | Contact, space: CrmSpace, personId: PersonId): boolean {
  return space.ownerId === personId || (record.messagesLoggedBy ?? []).includes(personId);
}

let index: { records: CrmRecord[]; spaces: CrmSpace[]; personId: PersonId; country?: string; byNumber: Map<string, PhoneMatch[]> } | null = null;

/** Every lead and contact this person can see, by number (worked out again only when the CRM changes). */
function peopleByNumber(s: CrmState, personId: PersonId, country?: string): Map<string, PhoneMatch[]> {
  if (index && index.records === s.records && index.spaces === s.spaces && index.personId === personId && index.country === country) return index.byNumber;
  const spaces = new Map(s.spaces.map((sp) => [sp.id, sp]));
  const byNumber = new Map<string, PhoneMatch[]>();
  for (const r of s.records) {
    if (r.type !== 'lead' && r.type !== 'contact') continue;
    const space = spaces.get(r.spaceId);
    if (!space || !canViewRecord(r, space, personId)) continue;
    const match: PhoneMatch = { record: r, space, canEdit: canEditSpace(space, personId), auto: logsMessages(r, space, personId) };
    for (const number of numbersOfPerson(r, country)) byNumber.set(number, [...(byNumber.get(number) ?? []), match]);
  }
  // A lead that became a contact: its messages go to the contact from then on.
  for (const [number, list] of byNumber) {
    const contactSpaces = new Set(list.filter((m) => m.record.type === 'contact').map((m) => m.space.id));
    const kept = list.filter((m) => !(m.record.type === 'lead' && m.record.convertedDealId && contactSpaces.has(m.space.id)));
    if (kept.length !== list.length) byNumber.set(number, kept);
  }
  index = { records: s.records, spaces: s.spaces, personId, country, byNumber };
  return byNumber;
}

/** The CRM people with this number that this person can see. */
export function crmPeopleForNumber(s: CrmState, personId: PersonId, number: string, country?: string): PhoneMatch[] {
  return peopleByNumber(s, personId, country).get(number) ?? [];
}

/**
 * The numbers whose messages are kept: CRM people whose timelines messages go on
 * by themselves (anyone else's messages are dropped the moment they arrive).
 */
export function numbersToKeep(s: CrmState, personId: PersonId, country?: string): string[] {
  return [...peopleByNumber(s, personId, country).entries()]
    .filter(([, list]) => list.some((m) => m.canEdit && m.auto))
    .map(([number]) => number)
    .sort();
}

/** The people a record's messages are with (itself, or a deal's or company's people), with their numbers. */
export function phonesOf(s: CrmState, record: CrmRecord, country?: string): { person: Lead | Contact; numbers: string[] }[] {
  return sourcesOf(s, record)
    .map((id) => s.records.find((r) => r.id === id))
    .filter((r): r is Lead | Contact => r?.type === 'lead' || r?.type === 'contact')
    .map((person) => ({ person, numbers: numbersOfPerson(person, country) }))
    .filter((p) => p.numbers.length > 0);
}

/**
 * The messages on a record's Messages tab, oldest first, each once (a message
 * can be on a contact and on a deal). Deleted ones aren't shown.
 */
export function messagesFor(s: CrmState, record: CrmRecord): CrmActivity[] {
  const sources = new Set(sourcesOf(s, record));
  const byMessage = new Map<string, CrmActivity>();
  for (const a of s.activities) {
    if (a.kind !== 'message' || !a.message || !sources.has(a.recordId)) continue;
    const key = `${a.message.channel}:${a.message.messageId}`;
    const have = byMessage.get(key);
    if (!have || (a.recordId === record.id && have.recordId !== record.id)) byMessage.set(key, a);
  }
  return [...byMessage.values()].filter((a) => !a.message!.removed).sort((a, b) => a.at.localeCompare(b.at));
}

/**
 * A record's whole conversation for its Messages tab: its WhatsApp messages,
 * texts and calls (its own and its people's), oldest first, each once.
 */
export function conversationFor(s: CrmState, record: CrmRecord): CrmActivity[] {
  const sources = new Set(sourcesOf(s, record));
  const calls = new Map<string, CrmActivity>();
  for (const a of s.activities) {
    if (a.kind !== 'call' || !a.call || a.call.removed || !sources.has(a.recordId)) continue;
    const have = calls.get(a.call.callId);
    if (!have || (a.recordId === record.id && have.recordId !== record.id)) calls.set(a.call.callId, a);
  }
  return [...messagesFor(s, record), ...calls.values()].sort((a, b) => a.at.localeCompare(b.at));
}

export interface Conversation {
  record: Lead | Contact;
  /** The newest message or call. */
  last: CrmActivity;
  /** Messages (WhatsApp and texts), and calls. */
  count: number;
  calls: number;
  channels: MessageChannel[];
}

/** Every conversation with a lead or contact in these spaces (messages and calls), the newest first (the CRM's Messages page). */
export function conversationsIn(s: CrmState, spaceIds: Set<string>): Conversation[] {
  const records = new Map(s.records.map((r) => [r.id, r]));
  const byRecord = new Map<string, Conversation>();
  for (const a of s.activities) {
    const message = a.kind === 'message' && a.message && !a.message.removed;
    const call = a.kind === 'call' && a.call && !a.call.removed;
    if ((!message && !call) || !spaceIds.has(a.spaceId)) continue;
    const record = records.get(a.recordId);
    if (record?.type !== 'lead' && record?.type !== 'contact') continue;
    const have = byRecord.get(record.id);
    if (!have) {
      byRecord.set(record.id, { record, last: a, count: a.message ? 1 : 0, calls: a.call ? 1 : 0, channels: a.message ? [a.message.channel] : [] });
      continue;
    }
    if (a.call) have.calls += 1;
    else have.count += 1;
    // Message times are to the second: of two in the same second, the one put on the timeline later is newer.
    if (a.at >= have.last.at) have.last = a;
    if (a.message && !have.channels.includes(a.message.channel)) have.channels.push(a.message.channel);
  }
  return [...byRecord.values()].sort((a, b) => b.last.at.localeCompare(a.last.at));
}
