import type { CrmRecord, CrmSpace, Money } from '../../types/crm';
import { CUSTOM_PREFIX, recordTitle, statusesOf, type FieldDef } from './schema';
import { TEMPERATURE_LABEL, formatDay, formatEmployees, formatFullDate, formatLocation, formatMoney } from './format';

/**
 * A field's value as plain text — for the timeline ("€58,000 → €64,500"),
 * filters, grouping, search and CSV export. Tables draw richer cells, but
 * they agree with this.
 */
export interface DisplayContext {
  space: CrmSpace;
  lookup: Map<string, CrmRecord>;
  people: Record<string, { name: string }>;
}

export const rawValue = (record: CrmRecord, key: string): unknown =>
  key === 'name' ? recordTitle(record) : key.startsWith(CUSTOM_PREFIX) ? record.custom?.[key.slice(CUSTOM_PREFIX.length)] : (record as unknown as Record<string, unknown>)[key];

export function statusLabel(space: CrmSpace, type: CrmRecord['type'], id: unknown): string {
  const list = statusesOf(space, type);
  if (!list.length) return '';
  return list.find((s) => s.id === id)?.label ?? (typeof id === 'string' ? id : '');
}

export function personName(people: DisplayContext['people'], id: unknown): string {
  return typeof id === 'string' ? (people[id]?.name.split(' (')[0] ?? id) : '';
}

export function displayValue(field: FieldDef, value: unknown, recordType: CrmRecord['type'], ctx: DisplayContext): string {
  if (value === undefined || value === null || value === '') return '';
  switch (field.kind) {
    case 'money':
      return formatMoney(value as Money);
    case 'percent':
      return `${value}%`;
    case 'match':
      return `${value}% match`;
    case 'option':
      return field.options?.find((o) => o.value === value)?.label ?? String(value);
    case 'year':
      return String(value);
    case 'number':
      return typeof value === 'number' ? value.toLocaleString() : String(value);
    case 'tags':
      return Array.isArray(value) ? value.join(', ') : String(value);
    case 'products':
      return Array.isArray(value) ? (value.length === 1 ? '1 item' : `${value.length} items`) : '';
    case 'date':
      return formatDay(String(value));
    case 'datetime':
      return formatFullDate(String(value));
    case 'status':
      return statusLabel(ctx.space, recordType, value);
    case 'temperature':
      return TEMPERATURE_LABEL[value as keyof typeof TEMPERATURE_LABEL] ?? String(value);
    case 'employees':
      return formatEmployees(value as never);
    case 'location':
      return formatLocation(value as never);
    case 'person':
      return personName(ctx.people, value);
    case 'people':
      return Array.isArray(value) ? value.map((id) => personName(ctx.people, id)).join(', ') : '';
    case 'link': {
      const linked = typeof value === 'string' ? ctx.lookup.get(value) : undefined;
      return linked ? recordTitle(linked) : '';
    }
    default:
      return Array.isArray(value) ? value.join(', ') : String(value);
  }
}
