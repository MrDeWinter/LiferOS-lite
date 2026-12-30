import React, { useEffect, useRef, useState } from 'react';
import { currencyChoices } from '../../lib/region';
import { ArrowUpRight, X } from 'lucide-react';
import type { CrmLocation, CrmRecord, Money } from '../../types/crm';
import { EMPLOYEE_RANGES, recordTitle, statusesOf, type FieldDef } from '../../lib/crm/schema';
import { rawValue } from '../../lib/crm/display';
import { markdownPreview } from '../../lib/markdownPreview';
import { TEMPERATURE_LABEL } from '../../lib/crm/format';
import { FieldValue, TagList, probabilityOf } from './cells';
import { CURRENCIES } from './dialogs';
import { firstName, useCrm } from './CrmContext';

/**
 * A value in the record page's side panel that turns into an editor when
 * clicked (Frappe's inline field editing). Enter or clicking away saves,
 * Escape cancels. Read-only fields (timestamps, links made by conversion)
 * just show their value.
 */
interface EditableFieldProps {
  record: CrmRecord;
  field: FieldDef;
  /** Called with the new value (undefined clears it). */
  onCommit: (value: unknown) => void;
}

const selectChoices = (field: FieldDef, record: CrmRecord, ctx: ReturnType<typeof useCrm>): { value: string; label: string }[] => {
  const { space, people } = ctx;
  switch (field.kind) {
    case 'status':
      return statusesOf(space, record.type).map((s) => ({ value: s.id, label: s.label }));
    case 'option': {
      if (field.options) return field.options;
      const list = field.optionsFrom ? space[field.optionsFrom] : [];
      const current = rawValue(record, field.key);
      return [...new Set([...list, ...(typeof current === 'string' && current ? [current] : [])])].map((v) => ({ value: v, label: v }));
    }
    case 'employees':
      return EMPLOYEE_RANGES.map((v) => ({ value: v, label: `${v} people` }));
    case 'temperature':
      return (['cold', 'warm', 'hot'] as const).map((v) => ({ value: v, label: TEMPERATURE_LABEL[v] }));
    case 'person':
      return Object.entries(people)
        .filter(([id]) => id === space.ownerId || space.members.some((m) => m.personId === id))
        .map(([id, p]) => ({ value: id, label: firstName(p.name) }));
    case 'link': {
      // "Part of" can't point at the company itself or at one of its own subsidiaries.
      const descendants = new Set<string>();
      if (field.key === 'parentOrganizationId') {
        let frontier = [record.id];
        while (frontier.length) {
          const children = [...ctx.ctx.lookup.values()].filter((r) => r.type === 'organization' && r.parentOrganizationId && frontier.includes(r.parentOrganizationId) && !descendants.has(r.id));
          children.forEach((c) => descendants.add(c.id));
          frontier = children.map((c) => c.id);
        }
      }
      return [...ctx.ctx.lookup.values()]
        .filter((r) => r.type === field.linkTo && r.id !== record.id && !descendants.has(r.id))
        .map((r) => ({ value: r.id, label: recordTitle(r) }))
        .sort((a, b) => a.label.localeCompare(b.label));
    }
    default:
      return [];
  }
};

export const EditableField: React.FC<EditableFieldProps> = ({ record, field, onCommit }) => {
  const crm = useCrm();
  const { space, people, ctx, navigate } = crm;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  // Long texts and tag lists start folded (Apollo's "Show more" / "Show all").
  const [expanded, setExpanded] = useState(false);
  const firstInput = useRef<HTMLInputElement & HTMLSelectElement & HTMLTextAreaElement>(null);
  const raw = rawValue(record, field.key);

  useEffect(() => {
    if (editing) firstInput.current?.focus();
  }, [editing]);

  // Read-only values keep their links; inside the edit button everything is plain text.
  const linked = field.kind === 'link' && typeof raw === 'string' ? ctx.lookup.get(raw) : undefined;
  const openLinked = linked ? () => navigate({ page: 'record', type: linked.type, id: linked.id }) : undefined;
  const TAG_PREVIEW = 8;
  const allTags = field.kind === 'tags' && Array.isArray(raw) ? (raw as string[]) : [];
  const longText = field.kind === 'longText' && typeof raw === 'string' ? raw : '';
  const foldable = allTags.length > TAG_PREVIEW || longText.length > 220 || longText.split('\n').length > 4;
  const display =
    field.kind === 'tags' && allTags.length ? (
      <TagList tags={expanded ? allTags : allTags.slice(0, TAG_PREVIEW)} />
    ) : field.kind === 'longText' && longText ? (
      <span className="crm-panel__long" data-folded={expanded ? undefined : ''}>
        {markdownPreview(longText)}
      </span>
    ) : (
      <FieldValue field={field} record={record} space={space} lookup={ctx.lookup} people={people} interactive={false} />
    );
  if (field.readOnly || field.kind === 'people' || field.kind === 'datetime' || !crm.canEdit) {
    return (
      <span className="crm-panel__value" data-readonly="">
        <FieldValue field={field} record={record} space={space} lookup={ctx.lookup} people={people} onOpenLink={() => openLinked?.()} />
      </span>
    );
  }

  const start = () => {
    const money = raw as Money | undefined;
    const loc = raw as CrmLocation | undefined;
    setDraft({
      value: field.kind === 'percent' ? String(record.type === 'deal' ? (record.probability ?? '') : '') : typeof raw === 'string' || typeof raw === 'number' ? String(raw) : '',
      amount: money?.amount !== undefined ? String(money.amount) : '',
      currency: money?.currency ?? space.currency,
      city: loc?.city ?? '',
      country: loc?.country ?? '',
    });
    setTags(Array.isArray(raw) ? [...(raw as string[])] : []);
    setTagInput('');
    setEditing(true);
  };

  const commit = () => {
    setEditing(false);
    let next: unknown;
    switch (field.kind) {
      case 'money': {
        const amount = Number(draft.amount);
        next = draft.amount.trim() !== '' && Number.isFinite(amount) ? { amount, currency: draft.currency || space.currency } : undefined;
        break;
      }
      case 'tags': {
        const pending = tagInput.trim();
        const list = pending && !tags.includes(pending) ? [...tags, pending] : tags;
        next = list.length ? list : undefined;
        break;
      }
      case 'number':
      case 'year':
      case 'percent': {
        const n = Number(draft.value);
        next = draft.value.trim() !== '' && Number.isFinite(n) ? n : undefined;
        break;
      }
      case 'location':
        next = draft.city.trim() || draft.country.trim() ? { ...(raw as CrmLocation | undefined), city: draft.city.trim() || undefined, country: draft.country.trim() || undefined } : undefined;
        break;
      default:
        next = draft.value.trim() || undefined;
    }
    if (JSON.stringify(next ?? null) !== JSON.stringify(field.kind === 'percent' ? (record.type === 'deal' ? record.probability ?? null : null) : raw ?? null)) onCommit(next);
  };

  const cancel = () => setEditing(false);
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      cancel();
    } else if (e.key === 'Enter' && !(e.target instanceof HTMLTextAreaElement)) {
      e.preventDefault();
      commit();
    }
  };
  const blurOutside = (e: React.FocusEvent<HTMLElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) commit();
  };

  if (!editing) {
    return (
      <span className="crm-panel__value-stack">
        <span className="crm-panel__value-row">
          <button type="button" className="crm-panel__value" data-multiline={field.kind === 'tags' || field.kind === 'longText' ? '' : undefined} onClick={start} title={`Edit ${field.label.toLowerCase()}`}>
            {display}
          </button>
          {openLinked && linked && (
            <button type="button" className="crm-icon-btn crm-panel__open" onClick={openLinked} aria-label={`Open ${recordTitle(linked)}`} title={`Open ${recordTitle(linked)}`}>
              <ArrowUpRight size={13} />
            </button>
          )}
        </span>
        {foldable && (
          <button type="button" className="crm-panel__more" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded}>
            {expanded ? 'Show less' : field.kind === 'tags' ? `Show all ${allTags.length}` : 'Show more'}
          </button>
        )}
      </span>
    );
  }

  const addTag = (value: string) => {
    const tag = value.trim().replace(/,$/, '').trim();
    if (tag && !tags.some((t) => t.toLowerCase() === tag.toLowerCase())) setTags((list) => [...list, tag]);
    setTagInput('');
  };

  if (field.kind === 'tags') {
    return (
      <span className="crm-panel__editor crm-tag-editor" onBlur={blurOutside}>
        <span className="crm-tags">
          {tags.map((tag) => (
            <span key={tag} className="crm-tag">
              {tag}
              <button type="button" className="crm-tag__remove" onClick={() => setTags((list) => list.filter((x) => x !== tag))} aria-label={`Remove ${tag}`}>
                <X size={10} />
              </button>
            </span>
          ))}
          <input
            ref={firstInput}
            className="crm-tag-editor__input"
            value={tagInput}
            placeholder={tags.length ? 'Add…' : 'Type and press Enter'}
            aria-label={`Add to ${field.label.toLowerCase()}`}
            onChange={(e) => {
              const value = e.target.value;
              if (value.includes(',')) value.split(',').slice(0, -1).forEach(addTag);
              setTagInput(value.includes(',') ? value.split(',').pop() ?? '' : value);
            }}
            onPaste={(e) => {
              const text = e.clipboardData.getData('text');
              if (!text.includes(',')) return;
              e.preventDefault();
              text.split(',').forEach(addTag);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (tagInput.trim()) addTag(tagInput);
                else commit();
              } else if (e.key === 'Backspace' && !tagInput && tags.length) {
                setTags((list) => list.slice(0, -1));
              } else if (e.key === 'Escape') {
                e.preventDefault();
                cancel();
              }
            }}
          />
        </span>
      </span>
    );
  }

  const choices = selectChoices(field, record, crm);
  return (
    <span className="crm-panel__editor" onBlur={blurOutside} onKeyDown={keys}>
      {choices.length > 0 || ['status', 'option', 'employees', 'temperature', 'person', 'link'].includes(field.kind) ? (
        <select
          aria-label={field.label}
          ref={firstInput}
          className="crm-input crm-select"
          value={draft.value}
          onChange={(e) => {
            // Choosing is the edit: save straight away.
            const value = e.target.value || undefined;
            setEditing(false);
            if (value !== raw) onCommit(value);
          }}
        >
          {field.kind !== 'status' && <option value="">—</option>}
          {choices.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      ) : field.kind === 'money' ? (
        <span className="crm-input-group">
          <input aria-label={field.label} ref={firstInput} className="crm-input" type="number" step="any" value={draft.amount} onChange={(e) => setDraft((d) => ({ ...d, amount: e.target.value }))} />
          <select className="crm-input crm-select" value={draft.currency} onChange={(e) => setDraft((d) => ({ ...d, currency: e.target.value }))} aria-label="Currency">
            {currencyChoices(CURRENCIES).map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </span>
      ) : field.kind === 'location' ? (
        <span className="crm-input-group">
          <input ref={firstInput} className="crm-input" value={draft.city} onChange={(e) => setDraft((d) => ({ ...d, city: e.target.value }))} placeholder="City" aria-label="City" />
          <input className="crm-input" value={draft.country} onChange={(e) => setDraft((d) => ({ ...d, country: e.target.value }))} placeholder="Country" aria-label="Country" />
        </span>
      ) : field.kind === 'longText' ? (
        <textarea aria-label={field.label} ref={firstInput} className="crm-input crm-textarea" rows={Math.min(12, Math.max(3, draft.value.split('\n').length + Math.ceil(draft.value.length / 60)))} value={draft.value} onChange={(e) => setDraft((d) => ({ ...d, value: e.target.value }))} />
      ) : (
        <input
          aria-label={field.label}
          ref={firstInput}
          className="crm-input"
          type={field.kind === 'date' ? 'date' : field.kind === 'email' ? 'email' : field.kind === 'phone' ? 'tel' : field.kind === 'number' || field.kind === 'percent' || field.kind === 'year' ? 'number' : 'text'}
          min={field.kind === 'year' ? 1800 : field.kind === 'number' || field.kind === 'percent' ? 0 : undefined}
          max={field.kind === 'year' ? new Date().getFullYear() : field.kind === 'percent' ? 100 : undefined}
          value={draft.value}
          placeholder={field.kind === 'percent' && record.type === 'deal' ? `Stage default: ${probabilityOf(space, { ...record, probability: undefined }) ?? 0}` : undefined}
          onChange={(e) => setDraft((d) => ({ ...d, value: e.target.value }))}
        />
      )}
    </span>
  );
};
