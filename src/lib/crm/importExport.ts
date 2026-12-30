import type { CrmLocation, CrmRecord, CrmRecordType, CrmSpace, CustomFieldValue, EmployeeRange, Money, Organization, PersonId } from '../../types/crm';
import { EMPLOYEE_RANGES, RECORD_TYPES, YES_NO, fieldsOf, recordTitle, statusesOf, type FieldDef } from './schema';
import { displayValue, rawValue, type DisplayContext } from './display';
import { newId, normalizeDomain, normalizeEmail, type CrmState } from './store';
import { dateLocale } from '../region';
import { csvBlob, downloadBlob, parseCsv, parseNumber } from '../csv';

export { csvBlob, downloadBlob, parseCsv, parseNumber };

/**
 * Import and export (a CRM list's menu). Export: the list as it's shown, or
 * with every field, as a CSV or Excel file, values as they read. Import:
 * leads, contacts, organizations, deals (or applications) from a CSV or Excel
 * file; each column is matched to a field by its name, values are turned into
 * what the field holds (numbers and dates as the person's region writes them,
 * stages and choices by name), and people and companies already in the space
 * are skipped or updated. Files are read in the browser (Excel files by
 * read-excel-file, MIT, loaded when one is chosen); only the records go anywhere.
 */

export type Cell = string | number | boolean | Date | null;

/** A spreadsheet as read: its column names, and its rows. */
export interface Table {
  name: string;
  headers: string[];
  rows: Cell[][];
  /** More rows than are read at once were left out. */
  truncated: boolean;
}

/** The most rows one import reads. */
export const IMPORT_ROW_LIMIT = 5000;

// ---- Reading a file ------------------------------------------------------------------


const isBlank = (c: Cell) => c === null || c === undefined || (typeof c === 'string' && c.trim() === '');

/** A CSV or Excel file as a table (its first filled-in row names the columns). */
export async function readTable(file: File): Promise<Table> {
  let grid: Cell[][];
  if (/\.(xlsx|xlsm)$/i.test(file.name) || file.type.includes('spreadsheetml')) {
    const { readSheet } = await import('read-excel-file/browser');
    grid = (await readSheet(file)) as unknown as Cell[][];
  } else if (/\.xls$/i.test(file.name)) {
    throw new Error('Older Excel files (.xls) can’t be read here. Save it as .xlsx or CSV in Excel, then import that.');
  } else {
    grid = parseCsv(await file.text());
  }
  const rows = grid.filter((r) => r.some((c) => !isBlank(c)));
  const [head, ...body] = rows;
  if (!head) throw new Error('The file is empty.');
  const width = Math.max(head.length, ...body.slice(0, 50).map((r) => r.length));
  const headers = Array.from({ length: width }, (_, i) => String(head[i] ?? '').trim() || `Column ${i + 1}`);
  return { name: file.name, headers, rows: body.slice(0, IMPORT_ROW_LIMIT), truncated: body.length > IMPORT_ROW_LIMIT };
}

// ---- Columns to fields -------------------------------------------------------------------

/** Where a column's values can go besides a field: a person's whole name, a city, a country. */
export const FULL_NAME = 'import.fullName';
export const CITY = 'import.city';
export const COUNTRY = 'import.country';

export interface ImportTarget {
  key: string;
  label: string;
}

const SKIPPED_KINDS = new Set(['people', 'products', 'match', 'datetime', 'location']);

/** The fields a column can fill in for this record type, in the space (its own fields too). */
export function importTargets(space: CrmSpace, type: CrmRecordType): ImportTarget[] {
  const fields = fieldsOf(space, type).filter((f) => !f.readOnly && !SKIPPED_KINDS.has(f.kind));
  const extra: ImportTarget[] = [];
  if (type === 'lead' || type === 'contact') extra.push({ key: FULL_NAME, label: 'Full name (split into first and last)' });
  if (fieldsOf(space, type).some((f) => f.kind === 'location')) extra.push({ key: CITY, label: 'City' }, { key: COUNTRY, label: 'Country' });
  return [...extra, ...fields.map((f) => ({ key: f.key, label: f.label }))];
}

const normal = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Other names columns go by, per field. */
const SYNONYMS: Record<string, string[]> = {
  [FULL_NAME]: ['name', 'full name', 'contact name', 'lead name', 'contact', 'person'],
  firstName: ['first name', 'firstname', 'given name', 'forename', 'first'],
  lastName: ['last name', 'lastname', 'surname', 'family name', 'last'],
  email: ['email', 'e mail', 'email address', 'mail', 'work email'],
  phone: ['phone', 'telephone', 'tel', 'phone number', 'work phone', 'office phone'],
  mobile: ['mobile', 'cell', 'mobile phone', 'cell phone', 'mobile number'],
  jobTitle: ['job title', 'title', 'position', 'role'],
  organizationName: ['company', 'company name', 'organization', 'organisation', 'account', 'account name', 'business'],
  organizationId: ['company', 'company name', 'organization', 'organisation', 'account', 'account name'],
  website: ['website', 'web', 'url', 'site', 'homepage', 'web address'],
  domain: ['website', 'domain', 'url', 'web', 'homepage'],
  source: ['source', 'lead source', 'origin', 'found via', 'channel'],
  industry: ['industry', 'sector', 'main industry'],
  status: ['status', 'stage', 'lead status', 'deal stage'],
  linkedin: ['linkedin', 'linkedin url', 'linkedin profile'],
  value: ['value', 'amount', 'deal value', 'deal amount', 'deal size'],
  expectedCloseDate: ['close date', 'expected close', 'expected close date', 'closing date'],
  employees: ['company size', 'size', 'employees range'],
  employeeCount: ['employees', 'number of employees', 'employee count', 'headcount'],
  annualRevenue: ['revenue', 'annual revenue', 'turnover'],
  temperature: ['interest', 'temperature', 'rating'],
  [CITY]: ['city', 'town'],
  [COUNTRY]: ['country'],
  description: ['description', 'about', 'notes'],
};

/** A guess at the field each column fills in (by its name), each field at most once. */
export function guessMapping(headers: string[], targets: ImportTarget[], type: CrmRecordType): string[] {
  const taken = new Set<string>();
  const byName = (header: string): string => {
    // "Value (EUR)" is the Value column too.
    for (const h of new Set([normal(header), normal(header.replace(/\s*\([^)]*\)\s*$/, ''))])) {
      const direct = targets.find((t) => !taken.has(t.key) && (normal(t.label) === h || normal(t.key) === h));
      if (direct) return direct.key;
      const synonym = targets.find((t) => !taken.has(t.key) && (SYNONYMS[t.key] ?? []).includes(h));
      if (synonym) return synonym.key;
      // A deal's or company's own name.
      if ((type === 'deal' || type === 'organization') && ['name', 'deal name', 'company', 'company name', 'organization', 'deal'].includes(h) && targets.some((t) => t.key === 'name') && !taken.has('name')) return 'name';
    }
    return '';
  };
  return headers.map((header) => {
    const key = byName(header);
    if (key) taken.add(key);
    return key;
  });
}

// ---- Values -----------------------------------------------------------------------------


const CURRENCY_SIGNS: Record<string, string> = { '€': 'EUR', $: 'USD', '£': 'GBP', '¥': 'JPY', kr: 'DKK', CHF: 'CHF' };

/** An amount with its currency ("€1,200", "1.200 EUR", "1200"): the space's currency unless the value says another. */
export function parseMoney(cell: Cell, currency: string): Money | undefined {
  const amount = parseNumber(cell);
  if (amount === undefined) return undefined;
  const text = typeof cell === 'string' ? cell : '';
  const code = /\b([A-Z]{3})\b/.exec(text)?.[1] ?? Object.entries(CURRENCY_SIGNS).find(([sign]) => text.includes(sign))?.[1];
  return { amount, currency: code ?? currency };
}

/** Whether the person's region writes the day before the month (3/2/2026 is 3 February). */
function dayFirst(): boolean {
  const parts = new Intl.DateTimeFormat(dateLocale(), { day: 'numeric', month: 'numeric', year: 'numeric' }).formatToParts(new Date(2001, 1, 3));
  return parts.findIndex((p) => p.type === 'day') < parts.findIndex((p) => p.type === 'month');
}

const pad = (n: number) => String(n).padStart(2, '0');
const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** A spreadsheet's day: spreadsheets have no time zones, so their days arrive as midnight UTC. */
const sheetDayOf = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

/** The currency a column's name gives its amounts: "Value (EUR)". */
export function currencyOfHeader(header: string): string | undefined {
  const code = /\(\s*([A-Za-z]{3})\s*\)\s*$/.exec(header)?.[1]?.toUpperCase();
  if (!code) return undefined;
  const known = (Intl as unknown as { supportedValuesOf?: (key: 'currency') => string[] }).supportedValuesOf?.('currency') ?? Object.values(CURRENCY_SIGNS);
  return known.includes(code) ? code : undefined;
}

/** A day ("2026-03-31", "31/03/2026", "31.3.26", an Excel date) as YYYY-MM-DD. */
export function parseDate(cell: Cell): string | undefined {
  if (cell instanceof Date) return Number.isFinite(cell.getTime()) ? sheetDayOf(cell) : undefined;
  // An Excel day number without a date format.
  if (typeof cell === 'number') return cell > 20000 && cell < 80000 ? sheetDayOf(new Date(Math.round((cell - 25569) * 86_400_000))) : undefined;
  if (typeof cell !== 'string') return undefined;
  const text = cell.trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
  if (iso) return valid(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const parts = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/.exec(text);
  if (!parts) {
    const parsed = Date.parse(text);
    return Number.isFinite(parsed) ? dayOf(new Date(parsed)) : undefined;
  }
  const a = Number(parts[1]);
  const b = Number(parts[2]);
  const year = Number(parts[3]) < 100 ? 2000 + Number(parts[3]) : Number(parts[3]);
  // The region's order, unless the numbers say otherwise (a day over 12).
  const [day, month] = a > 12 ? [a, b] : b > 12 ? [b, a] : dayFirst() ? [a, b] : [b, a];
  return valid(year, month, day);
}

function valid(year: number, month: number, day: number): string | undefined {
  const d = new Date(year, month - 1, day);
  return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day ? `${year}-${pad(month)}-${pad(day)}` : undefined;
}

const text = (cell: Cell): string => (cell instanceof Date ? sheetDayOf(cell) : cell === null ? '' : String(cell)).trim();
const same = (a: string, b: string) => normal(a) === normal(b);

/** What converting one value gave: the value, or why it couldn't be used. */
export type Converted = { value?: unknown; problem?: string; newInList?: { list: 'sources' | 'industries' | 'lostReasons'; value: string } };

export interface ConvertContext {
  space: CrmSpace;
  type: CrmRecordType;
  people: Record<string, { name: string }>;
  records: CrmRecord[];
  /** The currency the column's name gives its amounts. */
  currency?: string;
}

/** One cell as the value a field holds (also how an agent's values are read, src/lib/connector/executor.ts). */
export function convert(field: FieldDef, cell: Cell, c: ConvertContext): Converted {
  const raw = text(cell);
  if (isBlank(cell) || raw === '') return {};
  const bad = (what: string) => ({ problem: `“${raw.slice(0, 40)}” isn’t ${what} (${field.label})` });
  switch (field.kind) {
    case 'email': {
      const email = normalizeEmail(raw);
      return email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? { value: email } : bad('an email address');
    }
    case 'number':
    case 'year':
    case 'percent': {
      let n = parseNumber(cell);
      if (n === undefined) return bad('a number');
      // A spreadsheet's percentages are fractions (30% is 0.3).
      if (field.kind === 'percent' && n > 0 && n < 1 && !raw.includes('%')) n *= 100;
      return { value: field.kind === 'percent' ? Math.max(0, Math.min(100, n)) : n };
    }
    case 'money': {
      const money = parseMoney(cell, c.currency ?? c.space.currency);
      return money ? { value: money } : bad('an amount');
    }
    case 'date': {
      const day = parseDate(cell);
      return day ? { value: day } : bad('a date');
    }
    case 'status': {
      const stage = statusesOf(c.space, c.type).find((s) => same(s.label, raw) || same(s.id, raw));
      return stage ? { value: stage.id } : bad('one of the stages');
    }
    case 'temperature': {
      const t = normal(raw);
      const value = ['hot', 'warm', 'cold'].find((v) => t === v || t.startsWith(v));
      return value ? { value } : bad('hot, warm or cold');
    }
    case 'employees': {
      const range = EMPLOYEE_RANGES.find((r) => normal(r) === normal(raw.replace(/\s*(people|employees)$/i, '')));
      if (range) return { value: range };
      const n = parseNumber(cell);
      if (n === undefined) return bad('a company size');
      const bands: [number, EmployeeRange][] = [[10, '1-10'], [50, '11-50'], [200, '51-200'], [500, '201-500'], [1000, '501-1000']];
      return { value: bands.find(([max]) => n <= max)?.[1] ?? '1000+' };
    }
    case 'option': {
      if (field.options) {
        const truthy = ['yes', 'y', 'true', '1', 'x', 'ja'];
        const falsy = ['no', 'n', 'false', '0', 'nej', 'nein'];
        if (field.options === YES_NO) return truthy.includes(normal(raw)) ? { value: 'yes' } : falsy.includes(normal(raw)) ? { value: 'no' } : bad('yes or no');
        const option = field.options.find((o) => same(o.label, raw) || same(o.value, raw));
        return option ? { value: option.value } : bad(`one of ${field.options.map((o) => o.label).join(', ')}`);
      }
      const list = field.optionsFrom ? c.space[field.optionsFrom] : [];
      const known = list.find((v) => same(v, raw));
      return known ? { value: known } : { value: raw, ...(field.optionsFrom ? { newInList: { list: field.optionsFrom, value: raw } } : {}) };
    }
    case 'tags':
      return { value: [...new Set(raw.split(/[,;|]/).map((t) => t.trim()).filter(Boolean))] };
    case 'person': {
      const match = Object.entries(c.people).find(([, p]) => same(p.name.split(' (')[0]!, raw) || same(p.name.split(' ')[0]!, raw));
      return match ? { value: match[0] } : bad('someone in this space');
    }
    case 'link': {
      // Companies by name are matched (or added, separately); other links only match.
      const target = c.records.find((r) => r.type === field.linkTo && same(recordTitle(r), raw));
      return target ? { value: target.id } : field.linkTo === 'organization' ? { value: { company: raw } } : bad(`a ${field.linkTo} in this space`);
    }
    default:
      return { value: raw };
  }
}

// ---- A whole import, planned -------------------------------------------------------------

export interface ImportOptions {
  /** People and companies already in the space: left as they are, or filled in from the file. */
  duplicates: 'skip' | 'update';
  /** Companies the file names that aren't in the space yet are added. */
  addCompanies: boolean;
}

export interface PlannedRow {
  /** Its line in the file (the column names are line 1). */
  line: number;
  /** What will be added or changed; null when the row is skipped. */
  record: CrmRecord | null;
  /** Already in the space: the record it updates (or would). */
  existing?: CrmRecord;
  /** Why it's skipped. */
  skipped?: string;
  /** Values that couldn't be used (the rest of the row still is). */
  problems: string[];
}

export interface ImportPlan {
  rows: PlannedRow[];
  /** Organizations added for the companies the file names. */
  companies: Organization[];
  /** Values new to the space's lists (sources, industries, lost reasons), which are added to them. */
  newInLists: { list: 'sources' | 'industries' | 'lostReasons'; value: string }[];
  added: number;
  updated: number;
  skipped: number;
}

/** A record's own address, when it has one: a person's email, a company's website, a job's page. */
function addressOf(record: CrmRecord): string | undefined {
  switch (record.type) {
    case 'lead':
    case 'contact': {
      const email = normalizeEmail(record.email);
      return email && `email:${email}`;
    }
    case 'organization': {
      const domain = normalizeDomain(record.domain ?? record.website);
      return domain && `domain:${domain}`;
    }
    case 'application':
      return record.jobUrl ? `job:${record.jobUrl}` : undefined;
    default:
      return undefined;
  }
}

/** The record a row is about, or the several it could be. */
type Found = { record: CrmRecord; several?: undefined } | { record?: undefined; several: CrmRecord[] };

/**
 * Finds the record a row is about among the ones added to it: by its address
 * (email, website, job page) first, else by its name (a person's, a company's,
 * a deal's, a job's role). A name only matches where nothing tells the two
 * apart: different addresses or different companies mean different records.
 * People are the same person whether they're a lead or a contact.
 */
function recordFinder(companyName: (id: string | undefined) => string | undefined) {
  const byKey = new Map<string, CrmRecord[]>();
  const companyOf = (r: CrmRecord): string | undefined => {
    const name =
      r.type === 'lead' ? r.organizationName
      : r.type === 'contact' || r.type === 'deal' ? companyName(r.organizationId)
      : r.type === 'application' ? companyName(r.organizationId) ?? r.companyName
      : undefined;
    return name ? normal(name) || undefined : undefined;
  };
  const nameOf = (r: CrmRecord): string | undefined => {
    const name = normal(r.type === 'lead' || r.type === 'contact' ? `${r.firstName ?? ''} ${r.lastName ?? ''}` : r.type === 'application' ? r.title ?? '' : r.name ?? '');
    return name ? `${r.type === 'contact' ? 'lead' : r.type}:${name}` : undefined;
  };
  // Its name at its company, and its name alone (for rows that don't say which company).
  const namesOf = (r: CrmRecord): string[] => {
    const name = nameOf(r);
    const company = companyOf(r);
    return name ? (company ? [`${name}|${company}`, name] : [name]) : [];
  };
  const differ = (a: string | undefined, b: string | undefined) => Boolean(a && b && a !== b);
  return {
    add(record: CrmRecord) {
      for (const key of [addressOf(record), ...namesOf(record)]) if (key) byKey.set(key, [...(byKey.get(key) ?? []), record]);
    },
    find(record: CrmRecord): Found | undefined {
      const address = addressOf(record);
      const company = companyOf(record);
      const pick = (found: CrmRecord[]) => found.filter((r) => r.type === record.type)[0] ?? found[0];
      const byAddress = address ? byKey.get(address) : undefined;
      if (byAddress?.length) return { record: pick(byAddress) };
      for (const key of namesOf(record)) {
        const found = (byKey.get(key) ?? []).filter((r) => !differ(address, addressOf(r)) && !differ(company, companyOf(r)));
        if (!found.length) continue;
        const sameType = found.filter((r) => r.type === record.type);
        // Several with this name and nothing to tell them apart: which one the row means isn't known.
        return sameType.length > 1 ? { several: sameType } : { record: pick(found) };
      }
      return undefined;
    },
  };
}

/** What importing a table would do, row by row (nothing is changed until it's carried out). */
export function planImport(s: CrmState, space: CrmSpace, personId: PersonId, type: CrmRecordType, table: Table, mapping: string[], options: ImportOptions, people: Record<string, { name: string }>): ImportPlan {
  const records = s.records.filter((r) => r.spaceId === space.id);
  const c: ConvertContext = { space, type, people, records };
  const fields = new Map(fieldsOf(space, type).map((f) => [f.key, f]));
  const companies: Organization[] = [];
  const newInLists: ImportPlan['newInLists'] = [];
  const companyNames = new Map(records.flatMap((r) => (r.type === 'organization' ? [[r.id, r.name] as const] : [])));
  const companyName = (id: string | undefined) => (id ? companyNames.get(id) : undefined);
  const existing = recordFinder(companyName);
  records.forEach((r) => existing.add(r));
  // The rows before, to find the same one twice in the file, and the records they fill in.
  const inFile = recordFinder(companyName);
  const lineOf = new Map<CrmRecord, number>();
  const filledIn = new Map<string, number>();
  const plural = RECORD_TYPES[type].pluralLabel.toLowerCase();
  const firstOpen = statusesOf(space, type).find((st) => st.outcome === 'open')?.id ?? statusesOf(space, type)[0]?.id;

  const companyFor = (name: string): string | null => {
    const known = records.find((r) => r.type === 'organization' && same(r.name, name)) ?? companies.find((o) => same(o.name, name));
    if (known) return known.id;
    if (!options.addCompanies) return null;
    const org: Organization = { id: newId('org'), type: 'organization', name: name.trim(), spaceId: space.id, ownerId: personId, assignedTo: [personId], sharedWith: [], custom: {}, createdAt: '', updatedAt: '' };
    companies.push(org);
    companyNames.set(org.id, org.name);
    return org.id;
  };

  // Amounts in a column named "Value (EUR)" are euros.
  const contexts = table.headers.map((header): ConvertContext => {
    const currency = currencyOfHeader(header);
    return currency ? { ...c, currency } : c;
  });

  // The companies each row names (added only for rows that are carried out).
  const usedCompanies = new Map<number, string[]>();
  const rows = table.rows.map((row, i): PlannedRow => {
    const line = i + 2;
    const problems: string[] = [];
    const values: Record<string, unknown> = {};
    const custom: Record<string, CustomFieldValue> = {};
    let location: CrmLocation | undefined;
    mapping.forEach((target, col) => {
      if (!target) return;
      const cell = row[col] ?? null;
      if (isBlank(cell)) return;
      if (target === FULL_NAME) {
        const parts = text(cell).split(/\s+/);
        values.firstName ??= parts.length > 1 ? parts.slice(0, -1).join(' ') : parts[0];
        if (parts.length > 1) values.lastName ??= parts[parts.length - 1];
        return;
      }
      if (target === CITY || target === COUNTRY) {
        location = { ...location, [target === CITY ? 'city' : 'country']: text(cell) };
        return;
      }
      const field = fields.get(target);
      if (!field) return;
      const got = convert(field, cell, contexts[col] ?? c);
      if (got.problem) problems.push(got.problem);
      if (got.newInList && !newInLists.some((n) => n.list === got.newInList!.list && same(n.value, got.newInList!.value))) newInLists.push(got.newInList);
      if (got.value === undefined) return;
      let value = got.value;
      if (field.kind === 'link' && typeof value === 'object' && value && 'company' in value) {
        const id = companyFor(String((value as { company: string }).company));
        if (!id) {
          problems.push(`“${(value as { company: string }).company}” isn’t a company in this space (${field.label})`);
          return;
        }
        usedCompanies.set(line, [...(usedCompanies.get(line) ?? []), id]);
        value = id;
      }
      if (field.customId) custom[field.customId] = value as CustomFieldValue;
      else values[target] = value;
    });
    if (location) values.location = location;

    const draft = {
      id: newId(type),
      type,
      spaceId: space.id,
      ownerId: personId,
      assignedTo: [personId],
      sharedWith: [],
      createdAt: '',
      updatedAt: '',
      ...(type === 'deal' || type === 'application' ? { contactIds: [] } : {}),
      ...(firstOpen && (type === 'lead' || type === 'deal' || type === 'application') ? { status: firstOpen } : {}),
      ...values,
      ...(type === 'organization' && values.website && !values.domain ? { domain: normalizeDomain(String(values.website)) } : {}),
      custom,
    } as unknown as CrmRecord;

    const before = inFile.find(draft);
    if (before) return { line, record: null, skipped: before.record ? `The same as line ${lineOf.get(before.record)}` : `The same name as lines ${before.several.map((r) => lineOf.get(r)).join(' and ')}`, problems };
    // Rows that add or fill in a record are what later rows are compared with.
    const carriedOut = (planned: PlannedRow): PlannedRow => {
      inFile.add(draft);
      lineOf.set(draft, line);
      return planned;
    };
    // Already there: no name is needed to fill one in.
    const there = existing.find(draft);
    if (there?.several) return { line, record: null, skipped: `${there.several.length} ${plural} here have this name`, problems };
    if (there) {
      const known = there.record;
      if (known.type !== type) return { line, record: null, existing: known, skipped: `Already in this space as a ${RECORD_TYPES[known.type].label.toLowerCase()}`, problems };
      if (options.duplicates === 'skip') return { line, record: null, existing: known, skipped: 'Already in this space', problems };
      const again = filledIn.get(known.id);
      if (again) return { line, record: null, existing: known, skipped: `Fills in the same one as line ${again}`, problems };
      filledIn.set(known.id, line);
      // Filled in from the file: what it has, over what's there.
      const merged = { ...known, ...values, custom: { ...known.custom, ...custom } } as CrmRecord;
      return carriedOut({ line, record: merged, existing: known, problems });
    }
    // What every new record of this type needs.
    const named = type === 'lead' || type === 'contact' ? Boolean(values.firstName) : type === 'application' ? Boolean(values.title) : Boolean(values.name);
    if (!named) return { line, record: null, skipped: type === 'lead' || type === 'contact' ? 'No first name' : type === 'application' ? 'No role' : 'No name', problems };
    return carriedOut({ line, record: draft, problems });
  });

  const kept = new Set(rows.filter((r) => r.record).flatMap((r) => usedCompanies.get(r.line) ?? []));
  return {
    rows,
    companies: companies.filter((o) => kept.has(o.id)),
    newInLists,
    added: rows.filter((r) => r.record && !r.existing).length,
    updated: rows.filter((r) => r.record && r.existing).length,
    skipped: rows.filter((r) => !r.record).length,
  };
}

// ---- Export --------------------------------------------------------------------------

/** How a column is written: as it reads, or as numbers, amounts, days and times a spreadsheet can count with. */
export type ExportKind = 'text' | 'number' | 'percent' | 'money' | 'day' | 'time';

export interface ExportTable {
  /** The column names; an amount column whose amounts share one currency names it: "Value (EUR)". */
  head: string[];
  kinds: ExportKind[];
  /** Text; numbers (amounts without their currency, percentages as 0–100); days as YYYY-MM-DD; times as ISO timestamps; null for nothing. */
  rows: (string | number | null)[][];
}

const EXPORT_KINDS: Partial<Record<FieldDef['kind'], ExportKind>> = { number: 'number', year: 'number', percent: 'percent', match: 'percent', money: 'money', date: 'day', datetime: 'time' };

const isMoney = (value: unknown): value is Money => typeof value === 'object' && value !== null && typeof (value as Money).amount === 'number';

/** A table for a file: the column names, then each record's values. */
export function exportTable(records: CrmRecord[], fields: FieldDef[], type: CrmRecordType, ctx: DisplayContext): ExportTable {
  const columns = fields.map((f) => {
    const values = records.map((r) => (f.key === 'name' ? recordTitle(r) : rawValue(r, f.key)));
    let kind: ExportKind = f.key === 'name' ? 'text' : EXPORT_KINDS[f.kind] ?? 'text';
    let head = f.label;
    if (kind === 'money') {
      const currencies = [...new Set(values.filter(isMoney).map((m) => m.currency))];
      // Amounts in different currencies say theirs: "1234.5 EUR".
      if (currencies.length > 1) kind = 'text';
      else if (currencies.length === 1) head = `${f.label} (${currencies[0]})`;
    }
    const cells = values.map((value): string | number | null => {
      if (value === undefined || value === null || value === '') return null;
      if (f.key === 'name') return String(value);
      if (f.kind === 'money' && isMoney(value)) return kind === 'money' ? value.amount : `${value.amount} ${value.currency}`;
      if ((kind === 'number' || kind === 'percent') && typeof value === 'number' && Number.isFinite(value)) return value;
      if (kind === 'day' && /^\d{4}-\d{2}-\d{2}/.test(String(value))) return String(value).slice(0, 10);
      if (kind === 'time' && Number.isFinite(Date.parse(String(value)))) return String(value);
      const shown = displayValue(f, value, type, ctx);
      return shown === '' ? null : shown;
    });
    return { head, kind, cells };
  });
  return { head: columns.map((c) => c.head), kinds: columns.map((c) => c.kind), rows: records.map((_, i) => columns.map((c) => c.cells[i])) };
}

/** A time as the person's own clock read it: "2026-10-05 13:15". */
function localTime(iso: string): string {
  const d = new Date(iso);
  return `${dayOf(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** A table's rows as a CSV writes them: numbers with a point, days as YYYY-MM-DD, times on the person's clock. */
export function csvRows(table: ExportTable): string[][] {
  return [
    table.head,
    ...table.rows.map((row) =>
      row.map((cell, i) => {
        if (cell === null) return '';
        if (table.kinds[i] === 'percent' && typeof cell === 'number') return `${cell}%`;
        if (table.kinds[i] === 'time' && typeof cell === 'string' && Number.isFinite(Date.parse(cell))) return localTime(cell);
        return String(cell);
      }),
    ),
  ];
}

/** The fields an export with every field has (a deal's products are their own list). */
export function allExportFields(space: CrmSpace, type: CrmRecordType): FieldDef[] {
  return fieldsOf(space, type).filter((f) => f.kind !== 'products');
}



/** How the person's region writes a day, as Excel writes it: "dd/mm/yyyy", "mm/dd/yyyy", "dd.mm.yyyy"… */
function excelDayFormat(): string {
  return new Intl.DateTimeFormat(dateLocale(), { day: '2-digit', month: '2-digit', year: 'numeric' })
    .formatToParts(new Date(2001, 1, 3))
    .map((p) => (p.type === 'day' ? 'dd' : p.type === 'month' ? 'mm' : p.type === 'year' ? 'yyyy' : p.value.replace(/[^\s./-]/g, '')))
    .join('');
}

/**
 * An Excel file (write-excel-file, MIT, loaded when it's asked for): the column
 * names in bold and kept in view, numbers and amounts as numbers, days and
 * times as dates written the way the person's region writes them.
 */
export async function excelBlob(table: ExportTable): Promise<Blob> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const day = excelDayFormat();
  // Spreadsheets have no time zones: a day is written as its midnight in UTC, a time as the person's clock read it.
  const sheetDay = (text: string) => new Date(Date.UTC(Number(text.slice(0, 4)), Number(text.slice(5, 7)) - 1, Number(text.slice(8, 10))));
  const sheetTime = (iso: string) => {
    const d = new Date(iso);
    return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()));
  };
  const cellOf = (value: string | number | null, kind: ExportKind) => {
    if (value === null) return null;
    if (typeof value === 'number') {
      if (kind === 'money') return { value, type: Number, format: '#,##0.00' };
      if (kind === 'percent') return { value, type: Number, format: '0"%"' };
      return { value, type: Number };
    }
    if (kind === 'day' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return { value: sheetDay(value), type: Date, format: day };
    if (kind === 'time' && Number.isFinite(Date.parse(value))) return { value: sheetTime(value), type: Date, format: `${day} hh:mm` };
    return { value, type: String };
  };
  const data = [table.head.map((value) => ({ value, type: String, fontWeight: 'bold' as const })), ...table.rows.map((row) => row.map((value, i) => cellOf(value, table.kinds[i])))];
  // Columns as wide as what's in them (within reason).
  const columns = table.head.map((head, i) => ({ width: Math.min(48, Math.max(10, head.length + 2, ...table.rows.slice(0, 500).map((row) => String(row[i] ?? '').length + 2))) }));
  return writeXlsxFile(data, { columns, stickyRowsCount: 1 }).toBlob();
}

