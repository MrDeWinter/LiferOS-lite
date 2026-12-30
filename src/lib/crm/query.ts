import type { CrmRecord, CrmRecordType, CrmSpace, FilterOperator, Money, StatusColor, ViewFilter, ViewSettings, ViewSort } from '../../types/crm';
import { DEFAULT_CARD_FIELDS, EMPLOYEE_RANGES, GROUPABLE_FIELDS, RECORD_TYPES, fieldOf, fieldsOf, statusesOf, type FieldDef, type FieldKind } from './schema';
import { displayValue, rawValue, type DisplayContext } from './display';

/**
 * Filtering, sorting and grouping for list, Group-by and Kanban views. Values
 * are compared the way people read them (via display.ts), so a filter on
 * "Organization is Nordlys Analytics" works on the name, not an internal id.
 */

export const DAY_MS = 24 * 60 * 60 * 1000;

export function defaultViewSettings(type: CrmRecordType): ViewSettings {
  return {
    viewType: 'list',
    filters: [],
    sort: [{ field: 'updatedAt', dir: 'desc' }],
    columns: [...RECORD_TYPES[type].listColumns],
    groupBy: GROUPABLE_FIELDS[type][0],
    cardFields: [...DEFAULT_CARD_FIELDS[type]],
  };
}

// ---- Operators ------------------------------------------------------------------

export interface OperatorDef {
  op: FilterOperator;
  label: string;
  /** Whether the operator takes a value (and what kind of input). */
  input: 'none' | 'text' | 'number' | 'date' | 'days' | 'choice';
}

const TEXTY: OperatorDef[] = [
  { op: 'contains', label: 'contains', input: 'text' },
  { op: 'not-contains', label: 'doesn’t contain', input: 'text' },
  { op: 'is', label: 'is', input: 'text' },
  { op: 'is-set', label: 'is filled in', input: 'none' },
  { op: 'is-not-set', label: 'is empty', input: 'none' },
];

const CHOICE: OperatorDef[] = [
  { op: 'is', label: 'is', input: 'choice' },
  { op: 'is-not', label: 'is not', input: 'choice' },
  { op: 'is-set', label: 'is filled in', input: 'none' },
  { op: 'is-not-set', label: 'is empty', input: 'none' },
];

const NUMBER: OperatorDef[] = [
  { op: 'gt', label: 'is more than', input: 'number' },
  { op: 'lt', label: 'is less than', input: 'number' },
  { op: 'is-set', label: 'is filled in', input: 'none' },
  { op: 'is-not-set', label: 'is empty', input: 'none' },
];

const DATE: OperatorDef[] = [
  { op: 'last-days', label: 'in the last … days', input: 'days' },
  { op: 'next-days', label: 'in the next … days', input: 'days' },
  { op: 'before', label: 'is before', input: 'date' },
  { op: 'after', label: 'is after', input: 'date' },
  { op: 'is-set', label: 'is filled in', input: 'none' },
  { op: 'is-not-set', label: 'is empty', input: 'none' },
];

const CHOICE_KINDS: FieldKind[] = ['status', 'option', 'employees', 'temperature', 'person', 'people', 'link'];

export function operatorsFor(field: FieldDef): OperatorDef[] {
  if (CHOICE_KINDS.includes(field.kind)) return CHOICE;
  if (field.kind === 'money' || field.kind === 'number' || field.kind === 'percent' || field.kind === 'year' || field.kind === 'match') return NUMBER;
  if (field.kind === 'date' || field.kind === 'datetime') return DATE;
  return TEXTY;
}

/** Filterable fields (everything but the computed name, which the search box covers), the space's own too. */
export function filterableFields(type: CrmRecordType, space?: CrmSpace): FieldDef[] {
  return fieldsOf(space, type).filter((f) => f.key !== 'name' && f.kind !== 'longText' && f.kind !== 'products');
}

/** The choices a choice-filter offers, as { value, label }. */
export function choicesFor(field: FieldDef, type: CrmRecordType, records: CrmRecord[], ctx: DisplayContext): { value: string; label: string }[] {
  switch (field.kind) {
    case 'status':
      return statusesOf(ctx.space, type).map((s) => ({ value: s.id, label: s.label }));
    case 'temperature':
      return (['cold', 'warm', 'hot'] as const).map((v) => ({ value: v, label: displayValue(field, v, type, ctx) }));
    case 'employees':
      return EMPLOYEE_RANGES.map((v) => ({ value: v, label: `${v} people` }));
    case 'option': {
      if (field.options) return field.options;
      const listed = field.optionsFrom ? ctx.space[field.optionsFrom] : [];
      const used = records.map((r) => rawValue(r, field.key)).filter((v): v is string => typeof v === 'string');
      return [...new Set([...listed, ...used])].map((v) => ({ value: v, label: v }));
    }
    case 'person':
    case 'people':
      return Object.entries(ctx.people).map(([id, p]) => ({ value: id, label: p.name.split(' (')[0] }));
    case 'link': {
      const targets = [...ctx.lookup.values()].filter((r) => r.type === field.linkTo);
      return targets.map((r) => ({ value: r.id, label: displayValue(field, r.id, type, ctx) })).sort((a, b) => a.label.localeCompare(b.label));
    }
    default:
      return [];
  }
}

// ---- Evaluation -----------------------------------------------------------------

const isEmpty = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

function numberOf(field: FieldDef, record: CrmRecord, ctx: DisplayContext): number | undefined {
  const raw = rawValue(record, field.key);
  if (field.kind === 'money') return (raw as Money | undefined)?.amount;
  if (field.kind === 'percent' && record.type === 'deal') {
    return record.probability ?? ctx.space.statuses.deal.find((s) => s.id === record.status)?.probability;
  }
  return typeof raw === 'number' ? raw : undefined;
}

function timeOf(raw: unknown): number | undefined {
  if (typeof raw !== 'string' || !raw) return undefined;
  const t = new Date(raw.length === 10 ? `${raw}T12:00:00` : raw).getTime();
  return Number.isFinite(t) ? t : undefined;
}

export function matchesFilter(record: CrmRecord, filter: ViewFilter, ctx: DisplayContext): boolean {
  const field = fieldOf(record.type, filter.field, ctx.space);
  if (!field) return true;
  const raw = field.kind === 'percent' ? numberOf(field, record, ctx) : rawValue(record, field.key);
  const value = filter.value ?? '';
  switch (filter.op) {
    case 'is-set':
      return !isEmpty(raw);
    case 'is-not-set':
      return isEmpty(raw);
    case 'contains':
      return displayValue(field, raw, record.type, ctx).toLowerCase().includes(value.toLowerCase());
    case 'not-contains':
      return !displayValue(field, raw, record.type, ctx).toLowerCase().includes(value.toLowerCase());
    case 'is':
    case 'is-not': {
      const hit = CHOICE_KINDS.includes(field.kind)
        ? Array.isArray(raw) ? raw.includes(value) : raw === value
        : displayValue(field, raw, record.type, ctx).toLowerCase() === value.toLowerCase();
      return filter.op === 'is' ? hit : !hit;
    }
    case 'gt':
    case 'lt': {
      const n = numberOf(field, record, ctx);
      const target = Number(value);
      if (n === undefined || !Number.isFinite(target)) return false;
      return filter.op === 'gt' ? n > target : n < target;
    }
    case 'before':
    case 'after': {
      const t = timeOf(raw);
      const target = timeOf(value);
      if (t === undefined || target === undefined) return false;
      return filter.op === 'before' ? t < target : t > target;
    }
    case 'last-days':
    case 'next-days': {
      const t = timeOf(raw);
      const days = Number(value);
      if (t === undefined || !Number.isFinite(days)) return false;
      const now = Date.now();
      return filter.op === 'last-days' ? t <= now && t >= now - days * DAY_MS : t >= now - DAY_MS && t <= now + days * DAY_MS;
    }
  }
}

/** A value that sorts the way the column reads (stage order for status, amount for money…). */
export function sortKey(field: FieldDef, record: CrmRecord, ctx: DisplayContext): string | number {
  switch (field.kind) {
    case 'money':
    case 'number':
    case 'year':
    case 'percent':
    case 'match':
      return numberOf(field, record, ctx) ?? -Infinity;
    case 'status':
      return statusesOf(ctx.space, record.type).findIndex((s) => s.id === rawValue(record, field.key));
    case 'temperature': {
      const v = rawValue(record, field.key);
      return v === 'hot' ? 3 : v === 'warm' ? 2 : v === 'cold' ? 1 : 0;
    }
    case 'employees':
      return EMPLOYEE_RANGES.indexOf(rawValue(record, field.key) as never);
    case 'date':
    case 'datetime':
      return timeOf(rawValue(record, field.key)) ?? -Infinity;
    default:
      return displayValue(field, rawValue(record, field.key), record.type, ctx).toLowerCase();
  }
}

export function sortRecords(records: CrmRecord[], sort: ViewSort[], type: CrmRecordType, ctx: DisplayContext): CrmRecord[] {
  const fields = sort.map((s) => ({ s, field: fieldOf(type, s.field, ctx.space) })).filter((x): x is { s: ViewSort; field: FieldDef } => Boolean(x.field));
  if (fields.length === 0) return records;
  return [...records].sort((a, b) => {
    for (const { s, field } of fields) {
      const va = sortKey(field, a, ctx);
      const vb = sortKey(field, b, ctx);
      if (va !== vb) return (va < vb ? -1 : 1) * (s.dir === 'asc' ? 1 : -1);
    }
    return 0;
  });
}

/** Everything a search box should match on for a record. */
export function searchText(record: CrmRecord, ctx: DisplayContext): string {
  return fieldsOf(ctx.space, record.type)
    .filter((f) => ['text', 'email', 'phone', 'url', 'option', 'link', 'location', 'status'].includes(f.kind))
    .map((f) => displayValue(f, rawValue(record, f.key), record.type, ctx))
    .join(' ')
    .toLowerCase();
}

export function applyView(records: CrmRecord[], settings: ViewSettings, search: string, type: CrmRecordType, ctx: DisplayContext): CrmRecord[] {
  const needle = search.trim().toLowerCase();
  const filtered = records.filter(
    (r) => settings.filters.every((f) => matchesFilter(r, f, ctx)) && (!needle || searchText(r, ctx).includes(needle)),
  );
  return sortRecords(filtered, settings.sort, type, ctx);
}

// ---- Grouping -------------------------------------------------------------------

export interface RecordGroup {
  /** The raw value (status id, option text, record id…) — '' for "not set". */
  key: string;
  label: string;
  color?: StatusColor;
  records: CrmRecord[];
}

/**
 * Groups for Group-by and Kanban. Status groups follow the pipeline order and
 * include empty stages (so a card can be dragged into them); other fields list
 * the values in use, alphabetically, with "Not set" last.
 */
export function groupRecords(records: CrmRecord[], groupBy: string, type: CrmRecordType, ctx: DisplayContext): RecordGroup[] {
  const field = fieldOf(type, groupBy, ctx.space);
  if (!field) return [{ key: '', label: 'All', records }];
  if (field.kind === 'status' && statusesOf(ctx.space, type).length) {
    return statusesOf(ctx.space, type).map((s) => ({ key: s.id, label: s.label, color: s.color, records: records.filter((r) => rawValue(r, groupBy) === s.id) }));
  }
  const byKey = new Map<string, CrmRecord[]>();
  for (const r of records) {
    const raw = rawValue(r, groupBy);
    const key = typeof raw === 'string' ? raw : Array.isArray(raw) ? String(raw[0] ?? '') : '';
    byKey.set(key, [...(byKey.get(key) ?? []), r]);
  }
  const groups = [...byKey.entries()].map(([key, list]) => ({ key, label: key ? displayValue(field, key, type, ctx) || key : 'Not set', records: list }));
  if (field.kind === 'employees') groups.sort((a, b) => EMPLOYEE_RANGES.indexOf(a.key as never) - EMPLOYEE_RANGES.indexOf(b.key as never));
  else groups.sort((a, b) => (a.key === '' ? 1 : b.key === '' ? -1 : a.label.localeCompare(b.label)));
  return groups;
}

/** Whether dragging a card between columns of this field can change the record (it's a single, editable value). */
export function isDraggableGroupField(type: CrmRecordType, groupBy: string, space?: CrmSpace): boolean {
  const field = fieldOf(type, groupBy, space);
  return Boolean(field && !field.readOnly && ['status', 'option', 'temperature', 'employees', 'person', 'link'].includes(field.kind));
}
