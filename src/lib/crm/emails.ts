import type { Contact, CrmActivity, CrmRecord, CrmSpace, EmailParty, EmailTemplate, Lead, PersonId } from '../../types/crm';
import { canEditSpace, canViewRecord, canViewSpace, normalizeEmail, type CrmState } from './store';
import { recordTitle } from './schema';

/**
 * Email in the CRM: which CRM people an email is with (by address), what of
 * an email goes on a timeline, the emails a record's Emails tab shows, and
 * email templates with blanks filled in from the CRM. Only leads and contacts
 * are matched, so email with anyone who isn't in the CRM is never picked up.
 */

/** The most of an email's text a timeline keeps (the mailbox has the rest). */
export const TIMELINE_TEXT_LIMIT = 5000;

// ---- Who an email is with ----------------------------------------------------------

export interface CrmPersonMatch {
  record: Lead | Contact;
  space: CrmSpace;
  /** May put emails on their timeline (people who can only view a space can't). */
  canEdit: boolean;
}

let index: { records: CrmRecord[]; spaces: CrmSpace[]; personId: PersonId; byAddress: Map<string, CrmPersonMatch[]> } | null = null;

/** Every lead and contact this person can see, by email address (worked out again only when the CRM changes). */
function peopleByAddress(s: CrmState, personId: PersonId): Map<string, CrmPersonMatch[]> {
  if (index && index.records === s.records && index.spaces === s.spaces && index.personId === personId) return index.byAddress;
  const spaces = new Map(s.spaces.map((sp) => [sp.id, sp]));
  const byAddress = new Map<string, CrmPersonMatch[]>();
  for (const r of s.records) {
    if ((r.type !== 'lead' && r.type !== 'contact') || !r.email) continue;
    const space = spaces.get(r.spaceId);
    if (!space || !canViewRecord(r, space, personId)) continue;
    const address = normalizeEmail(r.email)!;
    byAddress.set(address, [...(byAddress.get(address) ?? []), { record: r, space, canEdit: canEditSpace(space, personId) }]);
  }
  // A lead that became a contact: its emails go to the contact from then on.
  for (const [address, list] of byAddress) {
    const contactSpaces = new Set(list.filter((m) => m.record.type === 'contact').map((m) => m.space.id));
    const kept = list.filter((m) => !(m.record.type === 'lead' && m.record.convertedDealId && contactSpaces.has(m.space.id)));
    if (kept.length !== list.length) byAddress.set(address, kept);
  }
  index = { records: s.records, spaces: s.spaces, personId, byAddress };
  return byAddress;
}

/** The CRM people with these addresses that this person can see. */
export function crmPeopleFor(s: CrmState, personId: PersonId, addresses: string[]): CrmPersonMatch[] {
  const byAddress = peopleByAddress(s, personId);
  const seen = new Set<string>();
  const found: CrmPersonMatch[] = [];
  for (const address of addresses) {
    for (const match of byAddress.get(normalizeEmail(address) ?? '') ?? []) {
      if (seen.has(match.record.id)) continue;
      seen.add(match.record.id);
      found.push(match);
    }
  }
  return found;
}

/** The people a record's emails are with: itself (a lead or contact), or its people (a deal's contacts, a company's contacts…), those with an address. */
export function peopleOf(s: CrmState, record: CrmRecord): (Lead | Contact)[] {
  return sourcesOf(s, record)
    .map((id) => s.records.find((r) => r.id === id))
    .filter((r): r is Lead | Contact => (r?.type === 'lead' || r?.type === 'contact') && Boolean(r.email));
}

/** The email addresses a record is reached at: its own, or its people's. */
export function addressesOf(s: CrmState, record: CrmRecord): EmailParty[] {
  const people = peopleOf(s, record);
  const seen = new Set<string>();
  return people
    .filter((p) => !seen.has(p.email!) && seen.add(p.email!))
    .map((p) => ({ name: recordTitle(p), address: p.email! }));
}

const digitsOnly = (n: string | undefined) => (n ?? '').replace(/\D/g, '');
/** The same number, written with or without its country code ("+45 12 34 56 78", "12345678"). */
const sameNumber = (a: string, b: string) => Math.min(a.length, b.length) >= 7 && (a.endsWith(b) || b.endsWith(a));

/**
 * The contacts a converted lead became: on the deal it was converted to, with its
 * email or phone. Its emails and messages go to them from then on (one person is
 * matched once), so the lead's tabs show theirs too.
 */
export function successorsOf(s: CrmState, lead: Lead): Contact[] {
  if (!lead.convertedDealId) return [];
  const deal = s.records.find((r) => r.id === lead.convertedDealId);
  if (deal?.type !== 'deal') return [];
  const email = normalizeEmail(lead.email);
  const phone = digitsOnly(lead.phone);
  return deal.contactIds
    .map((id) => s.records.find((r) => r.id === id))
    .filter(
      (c): c is Contact =>
        c?.type === 'contact' &&
        c.spaceId === lead.spaceId &&
        ((email !== undefined && normalizeEmail(c.email) === email) || sameNumber(digitsOnly(c.phone), phone) || sameNumber(digitsOnly(c.mobile), phone)),
    );
}

/**
 * The records whose emails (and messages) show on a record's tab: itself, plus
 * its people (a deal's contacts and the lead it came from, a company's contacts,
 * a job's contacts, the contact a converted lead became).
 */
export function sourcesOf(s: CrmState, record: CrmRecord): string[] {
  switch (record.type) {
    case 'lead':
      return [record.id, ...successorsOf(s, record).map((c) => c.id)];
    case 'contact':
      return [record.id];
    case 'deal':
      return [record.id, ...record.contactIds, ...(record.leadId ? [record.leadId] : [])];
    case 'application':
      return [record.id, ...record.contactIds];
    case 'organization':
      return [record.id, ...s.records.filter((r) => r.type === 'contact' && r.organizationId === record.id).map((r) => r.id)];
  }
}

/**
 * The emails on a record's Emails tab, newest first, each once (an email can
 * be on a contact and on the deal it was written from). An email taken off the
 * record itself stays off, even if it's still on one of its people.
 */
export function emailsFor(s: CrmState, record: CrmRecord): CrmActivity[] {
  const sources = new Set(sourcesOf(s, record));
  const byMessage = new Map<string, CrmActivity>();
  for (const a of s.activities) {
    if (a.kind !== 'email' || !a.email || !sources.has(a.recordId)) continue;
    const key = a.email.messageId.trim().toLowerCase();
    const have = byMessage.get(key);
    if (!have || (a.recordId === record.id && have.recordId !== record.id)) byMessage.set(key, a);
  }
  return [...byMessage.values()].filter((a) => !a.email!.removed).sort((a, b) => b.at.localeCompare(a.at));
}

// ---- What of an email goes on a timeline ----------------------------------------------

/**
 * The line a reply puts above the email it quotes, in the languages mail apps
 * write it in: "On 2 Oct 2026, Anna <anna@…> wrote:", "Den fre 2 okt. 2026 kl
 * 17:02 skrev Anna <anna@…>:", "Op … schreef …:". The verb comes last or just
 * before who wrote, and the line has a date or an address in it.
 */
const QUOTE_VERB = /(?:^|[\s,])(wrote|schreef|schrieb|a écrit|escribió|escreveu|ha scritto|skrev|kirjoitti|napisał|napisała|napisal\(a\)|napsal|napísal|írta|написал|написала|έγραψε|yazdı)(?:\s[^:]{0,200})?\s*:\s*$/iu;
const isQuoteHeader = (line: string) => line.length < 400 && QUOTE_VERB.test(line) && (/\d/.test(line) || line.includes('@'));
/** "-----Original Message-----" and its translations. */
const ORIGINAL_MESSAGE = /^-{2,} ?(Original Message|Oorspronkelijk bericht|Ursprüngliche Nachricht|Message d['’]origine|Mensaje original|Ursprungligt meddelande|Opprinnelig melding|Oprindelig meddelelse|Alkuperäinen viesti) ?-{2,}$/i;
/** Outlook's header for the quoted email: "From: …" with "Sent:" or "Date:" just below. */
const OUTLOOK_FROM = /^(From|Van|Von|De|Från|Fra|Lähettäjä|Od):\s/i;
const OUTLOOK_SENT = /^(Sent|Date|Verzonden|Datum|Gesendet|Envoyé|Skickat|Sendt|Lähetetty|Wysłano):\s/i;

/** What an email itself says: without the earlier emails it quotes. */
export function newPartOf(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    // Some apps break the line before the verb ("… <anna@…>" then "wrote:").
    const withNext = i + 1 < lines.length ? `${line} ${lines[i + 1].trim()}` : line;
    if (isQuoteHeader(line) || isQuoteHeader(withNext) || ORIGINAL_MESSAGE.test(line)) break;
    if (OUTLOOK_FROM.test(line) && lines.slice(i + 1, i + 4).some((l) => OUTLOOK_SENT.test(l.trim()))) break;
    if (line.startsWith('>')) continue;
    kept.push(lines[i].replace(/\s+$/, ''));
  }
  return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** The text a timeline keeps, and whether it had to be cut short. */
export function timelineText(text: string): { text: string; trimmed?: boolean } {
  const fresh = newPartOf(text);
  if (fresh.length <= TIMELINE_TEXT_LIMIT) return { text: fresh };
  const cut = fresh.slice(0, TIMELINE_TEXT_LIMIT);
  return { text: `${cut.slice(0, Math.max(cut.lastIndexOf(' '), TIMELINE_TEXT_LIMIT - 200))}…`, trimmed: true };
}

// ---- Names from an email address ------------------------------------------------------

/** Webmail and internet-provider addresses say nothing about where someone works. */
const PERSONAL_DOMAINS = new Set(
  (
    'gmail.com googlemail.com outlook.com hotmail.com hotmail.nl hotmail.co.uk live.com live.nl msn.com yahoo.com yahoo.co.uk ymail.com ' +
    'icloud.com me.com mac.com aol.com proton.me protonmail.com pm.me gmx.com gmx.net gmx.de web.de t-online.de mail.com zoho.com ' +
    'yandex.com yandex.ru hey.com fastmail.com tutanota.com tuta.io ziggo.nl kpnmail.nl planet.nl home.nl xs4all.nl hetnet.nl ' +
    'telenet.be skynet.be orange.fr free.fr laposte.net libero.it qq.com 163.com naver.com'
  ).split(' '),
);

const capitalise = (word: string) => (word ? word[0]!.toUpperCase() + word.slice(1) : word);

/** First and last name from how an email names someone ("Anna Berg", "Berg, Anna"), or from the address ("anna.berg@…"). */
export function namesFrom(party: EmailParty): { firstName: string; lastName?: string } {
  const name = party.name.replace(/["']/g, '').trim();
  if (name && !name.includes('@')) {
    if (name.includes(',')) {
      const [last, first] = name.split(',').map((p) => p.trim());
      if (first) return { firstName: first, lastName: last || undefined };
    }
    const words = name.split(/\s+/);
    return { firstName: words[0]!, lastName: words.slice(1).join(' ') || undefined };
  }
  const local = party.address.split('@')[0] ?? '';
  const words = local.split(/[._-]+/).filter((w) => w && !/^\d+$/.test(w));
  return { firstName: capitalise(words[0] ?? local), lastName: words.length > 1 ? words.slice(1).map(capitalise).join(' ') : undefined };
}

/** The company's web domain for an address, unless it's a personal mail provider. */
export function companyDomainOf(address: string): string | undefined {
  const domain = address.split('@')[1]?.trim().toLowerCase();
  return domain && !PERSONAL_DOMAINS.has(domain) ? domain : undefined;
}

/** A readable company name from a domain: "nordlys-energy.co.uk" → "Nordlys Energy". */
export function companyNameFrom(domain: string): string {
  const parts = domain.split('.');
  parts.pop();
  if (parts.length > 1 && ['co', 'com', 'org', 'net', 'ac', 'gov'].includes(parts[parts.length - 1]!)) parts.pop();
  return (parts.pop() ?? domain).split('-').map(capitalise).join(' ');
}

// ---- Templates ---------------------------------------------------------------------

/** The blanks a template can have, written in it as they read: "[First name]". */
export const TEMPLATE_BLANKS = [
  { key: 'firstName', label: 'First name' },
  { key: 'lastName', label: 'Last name' },
  { key: 'fullName', label: 'Full name' },
  { key: 'organization', label: 'Organization' },
  { key: 'deal', label: 'Deal', only: 'sales' },
  { key: 'job', label: 'Job', only: 'jobs' },
  { key: 'myName', label: 'My name' },
  { key: 'myFirstName', label: 'My first name' },
] as const;

export type TemplateBlank = (typeof TEMPLATE_BLANKS)[number]['key'];
export type TemplateValues = Partial<Record<TemplateBlank, string>>;

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const BLANK_PATTERN = new RegExp(`\\[(${TEMPLATE_BLANKS.map((b) => b.label).join('|')})\\]`, 'gi');

/** The template with its blanks filled in; blanks nothing is known for stay as they are, and are listed. */
export function fillTemplate(template: Pick<EmailTemplate, 'subject' | 'html'>, values: TemplateValues): { subject: string; html: string; missing: string[] } {
  const missing = new Set<string>();
  const fill = (text: string, asHtml: boolean) =>
    text.replace(BLANK_PATTERN, (whole, label: string) => {
      const blank = TEMPLATE_BLANKS.find((b) => b.label.toLowerCase() === label.toLowerCase())!;
      const value = values[blank.key]?.trim();
      if (!value) {
        missing.add(blank.label);
        return whole;
      }
      return asHtml ? escapeHtml(value) : value;
    });
  return { subject: fill(template.subject, false), html: fill(template.html, true), missing: [...missing] };
}

/**
 * What a template's blanks are filled in with: the record it's written from
 * (a deal fills in its first contact and company), otherwise the CRM person the
 * email is going to, and your own name.
 */
export function templateValuesFor(s: CrmState, personId: PersonId, me: string, record: CrmRecord | undefined, recipient: string | undefined): TemplateValues {
  const find = (id: string | undefined) => (id ? s.records.find((r) => r.id === id) : undefined);
  const values: TemplateValues = { myName: me.trim() || undefined, myFirstName: me.trim().split(/\s+/)[0] || undefined };
  let person: Lead | Contact | undefined;
  let organization: string | undefined;
  if (record?.type === 'lead' || record?.type === 'contact') person = record;
  if (record?.type === 'deal' || record?.type === 'application') {
    const first = find(record.contactIds[0]);
    if (first?.type === 'contact') person = first;
    if (record.type === 'deal') values.deal = record.name;
    else values.job = record.title;
  }
  if (record?.type === 'organization') organization = record.name;
  if (!person && recipient) person = crmPeopleFor(s, personId, [recipient])[0]?.record;
  if (person) {
    values.firstName = person.firstName;
    values.lastName = person.lastName;
    values.fullName = recordTitle(person);
  }
  const orgOf = (r: CrmRecord | undefined): string | undefined => {
    if (r?.type === 'lead') return r.organizationName;
    if (r?.type !== 'contact' && r?.type !== 'deal' && r?.type !== 'application') return undefined;
    const org = find(r.organizationId);
    return org ? recordTitle(org) : r.type === 'application' ? r.companyName : undefined;
  };
  values.organization = organization ?? orgOf(record) ?? orgOf(person);
  return values;
}

/** Templates this person can use: the record's space first, then the other spaces they can see. */
export function templatesFor(s: CrmState, personId: PersonId, spaceId?: string): { space: CrmSpace; templates: EmailTemplate[] }[] {
  return s.spaces
    .filter((sp) => canViewSpace(sp, personId) && (sp.emailTemplates?.length ?? 0) > 0)
    .sort((a, b) => Number(b.id === spaceId) - Number(a.id === spaceId) || a.createdAt.localeCompare(b.createdAt))
    .map((space) => ({ space, templates: [...space.emailTemplates!].sort((a, b) => a.name.localeCompare(b.name)) }));
}
