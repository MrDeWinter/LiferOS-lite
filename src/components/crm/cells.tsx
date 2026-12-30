import React from 'react';
import { AlertTriangle, Briefcase, Building2, Handshake } from 'lucide-react';
import type { CrmRecord, CrmSpace, Money, StatusOption } from '../../types/crm';
import { recordTitle, statusesOf, type FieldDef } from '../../lib/crm/schema';
import { rawValue } from '../../lib/crm/display';
import { closeDatePassed } from '../../lib/crm/closeDates';
import { markdownPreview } from '../../lib/markdownPreview';
import {
  TEMPERATURE_HINT,
  TEMPERATURE_LABEL,
  displayUrl,
  formatDay,
  formatEmployees,
  formatFullDate,
  formatLocation,
  formatMoney,
  formatRelative,
  hrefFor,
} from '../../lib/crm/format';
import { firstName, type CrmPerson } from './CrmContext';

/** Rich, read-only renderings of field values, shared by the table, Kanban cards and the record page. */

/** "Marta Kowalska" → "MK" (letters only, so "Arcfield — portal" never yields "A—"). */
export const initials = (title: string) =>
  title
    .split(/\s+/)
    .filter((word) => /^\p{L}/u.test(word))
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join('');

export const RecordAvatar: React.FC<{ record: CrmRecord; size?: number }> = ({ record, size = 24 }) => {
  const kind = record.type === 'organization' ? 'company' : record.type === 'deal' ? 'deal' : record.type === 'application' ? 'job' : 'person';
  const icon = Math.round(size / 2);
  return (
    <span className="crm-avatar" data-kind={kind} aria-hidden="true" style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {kind === 'company' ? <Building2 size={icon} /> : kind === 'deal' ? <Handshake size={icon} /> : kind === 'job' ? <Briefcase size={icon} /> : initials(recordTitle(record))}
    </span>
  );
};

/** A 0–100 match as a short bar and a number ("82%"). Colour only repeats what the number says. */
export const MatchMeter: React.FC<{ value: number }> = ({ value }) => {
  const level = value >= 75 ? 'high' : value >= 50 ? 'mid' : 'low';
  return (
    <span className="crm-match" data-level={level} title={`${value}% match with your profile`}>
      <span className="crm-match__bar" aria-hidden="true">
        <i style={{ width: `${Math.max(4, Math.min(100, value))}%` }} />
      </span>
      <span className="crm-cell__number">{value}%</span>
    </span>
  );
};

export function statusOf(space: CrmSpace, record: CrmRecord): StatusOption | undefined {
  if (record.type !== 'lead' && record.type !== 'deal' && record.type !== 'application') return undefined;
  return statusesOf(space, record.type).find((s) => s.id === record.status);
}

/** A deal's chance to win: its own override, else its stage's default. */
export function probabilityOf(space: CrmSpace, record: CrmRecord): number | undefined {
  if (record.type !== 'deal') return undefined;
  return record.probability ?? statusOf(space, record)?.probability;
}

export const StatusPill: React.FC<{ status: StatusOption | undefined }> = ({ status }) =>
  status ? (
    <span className="crm-pill" data-color={status.color}>
      <span className="crm-pill__dot" aria-hidden="true" />
      {status.label}
    </span>
  ) : (
    <Muted />
  );

export const Muted: React.FC<{ children?: React.ReactNode }> = ({ children }) => <span className="crm-cell__muted">{children ?? '—'}</span>;

export const PersonChip: React.FC<{ id: string; people: Record<string, CrmPerson>; compact?: boolean }> = ({ id, people, compact }) => {
  const person = people[id];
  if (!person) return <Muted />;
  return (
    <span className="crm-cell__person" title={person.name}>
      <span className="person-avatar" data-person={id} aria-hidden="true">{person.avatar}</span>
      {!compact && firstName(person.name)}
    </span>
  );
};

/** Tags as small chips; with `limit`, the rest show as "+N". */
export const TagList: React.FC<{ tags: string[]; limit?: number }> = ({ tags, limit }) => {
  const shown = limit ? tags.slice(0, limit) : tags;
  return (
    <span className="crm-tags">
      {shown.map((tag) => (
        <span key={tag} className="crm-tag">
          {tag}
        </span>
      ))}
      {limit && tags.length > limit && <span className="crm-tag crm-tag--more">+{tags.length - limit}</span>}
    </span>
  );
};

interface FieldValueProps {
  field: FieldDef;
  record: CrmRecord;
  space: CrmSpace;
  lookup: Map<string, CrmRecord>;
  people: Record<string, CrmPerson>;
  /** Opens a linked record (a deal's organization…). */
  onOpenLink?: (record: CrmRecord) => void;
  /**
   * False inside something that is itself clickable (a list row, a Kanban card,
   * an edit button): emails, phones, websites and linked names are then plain
   * text, so a click always does the one thing the row or card does.
   */
  interactive?: boolean;
}

export const FieldValue: React.FC<FieldValueProps> = ({ field, record, space, lookup, people, onOpenLink, interactive = true }) => {
  const raw = rawValue(record, field.key);
  const empty = raw === undefined || raw === null || raw === '' || (Array.isArray(raw) && raw.length === 0);
  const stop = (e: React.MouseEvent) => e.stopPropagation();

  switch (field.kind) {
    case 'status':
      return <StatusPill status={statusOf(space, record)} />;
    case 'temperature':
      return empty ? (
        <Muted />
      ) : (
        <span className="crm-temperature" data-level={String(raw)} title={TEMPERATURE_HINT[raw as keyof typeof TEMPERATURE_HINT]}>
          <span className="crm-temperature__bars" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          {TEMPERATURE_LABEL[raw as keyof typeof TEMPERATURE_LABEL]}
        </span>
      );
    case 'money':
      return empty ? <Muted /> : <span className="crm-cell__number">{formatMoney(raw as Money)}</span>;
    case 'percent': {
      const p = probabilityOf(space, record);
      return p === undefined ? <Muted /> : <span className="crm-cell__number">{p}%</span>;
    }
    case 'date':
      if (empty) return <Muted />;
      if (field.key === 'expectedCloseDate' && closeDatePassed(record, space)) {
        return (
          <span className="crm-cell__passed" title={`Expected to close ${formatRelative(`${String(raw).slice(0, 10)}T12:00:00`)}. Did this deal close?`}>
            <AlertTriangle size={12} aria-hidden="true" />
            {formatDay(String(raw))}
          </span>
        );
      }
      return <span title={formatRelative(`${String(raw)}T12:00:00`)}>{formatDay(String(raw))}</span>;
    case 'datetime':
      return empty ? <Muted /> : <span title={formatFullDate(String(raw))}>{formatRelative(String(raw))}</span>;
    case 'email':
      if (empty) return <Muted />;
      return interactive ? <a className="crm-cell__link" href={`mailto:${String(raw)}`} onClick={stop}>{String(raw)}</a> : <span>{String(raw)}</span>;
    case 'phone':
      if (empty) return <Muted />;
      return interactive ? <a className="crm-cell__link" href={`tel:${String(raw).replace(/\s+/g, '')}`} onClick={stop}>{String(raw)}</a> : <span>{String(raw)}</span>;
    case 'url':
      if (!empty && !interactive) return <span>{displayUrl(String(raw))}</span>;
      return empty ? (
        <Muted />
      ) : (
        <a className="crm-cell__link" href={hrefFor(String(raw))} target="_blank" rel="noreferrer" onClick={stop}>
          {displayUrl(String(raw))}
        </a>
      );
    case 'employees':
      return empty ? <Muted /> : <span>{formatEmployees(raw as never)}</span>;
    case 'location':
      return empty ? <Muted /> : <span>{formatLocation(raw as never) || '—'}</span>;
    case 'link': {
      const linked = typeof raw === 'string' ? lookup.get(raw) : undefined;
      if (!linked && record.type === 'application' && field.key === 'organizationId' && record.companyName) return <span>{record.companyName}</span>;
      if (!linked) return <Muted />;
      return onOpenLink && interactive ? (
        <button
          type="button"
          className="crm-cell__linked-btn"
          onClick={(e) => {
            e.stopPropagation();
            onOpenLink(linked);
          }}
        >
          {recordTitle(linked)}
        </button>
      ) : (
        <span className="crm-cell__linked">{recordTitle(linked)}</span>
      );
    }
    case 'person':
      return typeof raw === 'string' ? <PersonChip id={raw} people={people} /> : <Muted />;
    case 'people': {
      const ids = Array.isArray(raw) ? (raw as string[]) : [];
      return ids.length ? (
        <span className="crm-cell__people">
          {ids.map((id) => (
            <span key={id} className="person-avatar" data-person={id} title={people[id]?.name ?? id}>{people[id]?.avatar ?? '?'}</span>
          ))}
        </span>
      ) : (
        <Muted />
      );
    }
    case 'longText':
      return empty ? <Muted /> : <span className="crm-cell__long">{markdownPreview(String(raw))}</span>;
    case 'tags':
      return empty ? <Muted /> : <TagList tags={raw as string[]} limit={3} />;
    case 'year':
      return empty ? <Muted /> : <span className="crm-cell__number">{String(raw)}</span>;
    case 'products': {
      const lines = Array.isArray(raw) ? (raw as { name: string }[]) : [];
      return lines.length ? <span title={lines.map((l) => l.name).join(', ')}>{lines.length === 1 ? lines[0].name : `${lines.length} products`}</span> : <Muted />;
    }
    case 'number':
      return empty ? <Muted /> : <span className="crm-cell__number">{typeof raw === 'number' ? raw.toLocaleString() : String(raw)}</span>;
    case 'match':
      return typeof raw === 'number' ? <MatchMeter value={raw} /> : <Muted />;
    case 'option':
      return empty ? <Muted /> : <span>{field.options?.find((o) => o.value === raw)?.label ?? String(raw)}</span>;
    default:
      return empty ? <Muted /> : <span>{String(raw)}</span>;
  }
};
