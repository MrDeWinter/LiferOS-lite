import React from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Columns3, Filter, LayoutGrid, ListFilter, Plus, Rows3, X } from 'lucide-react';
import type { CrmRecord, CrmRecordType, FilterOperator, ViewFilter, ViewSettings, ViewSort } from '../../types/crm';
import { fieldOf, fieldsOf, groupableFields } from '../../lib/crm/schema';
import { choicesFor, defaultViewSettings, filterableFields, operatorsFor } from '../../lib/crm/query';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { SelectInput, TextInput } from './forms';
import { useCrm } from './CrmContext';

/** The controls on the right of a list's toolbar (Frappe's ViewControls): group by, filter, sort, columns / card fields. */
interface ViewControlsProps {
  type: CrmRecordType;
  settings: ViewSettings;
  onChange: (settings: ViewSettings) => void;
  records: CrmRecord[];
}

const ControlButton = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement> & { count?: number }>(({ count, children, ...props }, ref) => (
  <button ref={ref} type="button" {...props} className="crm-control" data-active={count ? '' : undefined}>
    {children}
    {count ? <span className="crm-control__count">{count}</span> : null}
  </button>
));
ControlButton.displayName = 'ControlButton';

/** Conditions on a record type's fields (a view's filters; an assignment rule's conditions). */
export function FilterEditor({ type, filters, onChange, records }: { type: CrmRecordType; filters: ViewFilter[]; onChange: (f: ViewFilter[]) => void; records: CrmRecord[] }) {
  const { ctx, space } = useCrm();
  const fields = filterableFields(type, space);
  const update = (i: number, patch: Partial<ViewFilter>) => onChange(filters.map((f, k) => (k === i ? { ...f, ...patch } : f)));
  const add = () => {
    const field = fields[0];
    onChange([...filters, { field: field.key, op: operatorsFor(field)[0].op }]);
  };
  return (
    <div className="crm-popover__body">
      {filters.length === 0 && <p className="crm-popover__empty">No filters — every record is shown.</p>}
      {filters.map((filter, i) => {
        const field = fieldOf(type, filter.field, space) ?? fields[0];
        const ops = operatorsFor(field);
        const op = ops.find((o) => o.op === filter.op) ?? ops[0];
        return (
          <div className="crm-filter-row" key={i}>
            <span className="crm-filter-row__where">{i === 0 ? 'Where' : 'and'}</span>
            <SelectInput
              aria-label="Field"
              value={field.key}
              onChange={(key) => {
                const next = fieldOf(type, key, space)!;
                update(i, { field: key, op: operatorsFor(next)[0].op, value: undefined });
              }}
              choices={fields.map((f) => ({ value: f.key, label: f.label }))}
            />
            <SelectInput aria-label="Condition" value={op.op} onChange={(v) => update(i, { op: v as FilterOperator })} choices={ops.map((o) => ({ value: o.op, label: o.label }))} />
            {op.input === 'choice' && (
              <SelectInput aria-label="Value" value={filter.value ?? ''} onChange={(v) => update(i, { value: v })} choices={choicesFor(field, type, records, ctx)} placeholder="Choose…" />
            )}
            {(op.input === 'text' || op.input === 'number' || op.input === 'days' || op.input === 'date') && (
              <TextInput
                aria-label="Value"
                type={op.input === 'date' ? 'date' : op.input === 'text' ? 'text' : 'number'}
                value={filter.value ?? ''}
                onChange={(e) => update(i, { value: e.target.value })}
                placeholder={op.input === 'days' ? 'days' : ''}
              />
            )}
            {op.input === 'none' && <span />}
            <button type="button" className="crm-icon-btn" onClick={() => onChange(filters.filter((_, k) => k !== i))} aria-label="Remove filter">
              <X size={13} />
            </button>
          </div>
        );
      })}
      <div className="crm-popover__footer">
        <button type="button" className="btn-modern-ghost" onClick={add}>
          <Plus size={13} /> Add filter
        </button>
        {filters.length > 0 && (
          <button type="button" className="btn-modern-ghost" onClick={() => onChange([])}>
            Clear all
          </button>
        )}
      </div>
    </div>
  );
}

function SortEditor({ type, sort, onChange }: { type: CrmRecordType; sort: ViewSort[]; onChange: (s: ViewSort[]) => void }) {
  const { space } = useCrm();
  const fields = fieldsOf(space, type).filter((f) => f.kind !== 'longText' && f.kind !== 'people');
  const update = (i: number, patch: Partial<ViewSort>) => onChange(sort.map((s, k) => (k === i ? { ...s, ...patch } : s)));
  return (
    <div className="crm-popover__body">
      {sort.length === 0 && <p className="crm-popover__empty">Not sorted.</p>}
      {sort.map((s, i) => (
        <div className="crm-filter-row" data-kind="sort" key={i}>
          <span className="crm-filter-row__where">{i === 0 ? 'Sort by' : 'then'}</span>
          <SelectInput aria-label="Field" value={s.field} onChange={(v) => update(i, { field: v })} choices={fields.map((f) => ({ value: f.key, label: f.label }))} />
          <SelectInput
            aria-label="Direction"
            value={s.dir}
            onChange={(v) => update(i, { dir: v as 'asc' | 'desc' })}
            choices={[
              { value: 'asc', label: 'Ascending' },
              { value: 'desc', label: 'Descending' },
            ]}
          />
          <button type="button" className="crm-icon-btn" onClick={() => onChange(sort.filter((_, k) => k !== i))} aria-label="Remove sort">
            <X size={13} />
          </button>
        </div>
      ))}
      <div className="crm-popover__footer">
        <button type="button" className="btn-modern-ghost" onClick={() => onChange([...sort, { field: fields.find((f) => !sort.some((s) => s.field === f.key))?.key ?? 'updatedAt', dir: 'asc' }])}>
          <Plus size={13} /> Add sort
        </button>
      </div>
    </div>
  );
}

function FieldPicker({ type, chosen, onChange, onReset, orderable }: { type: CrmRecordType; chosen: string[]; onChange: (keys: string[]) => void; onReset: () => void; orderable?: boolean }) {
  const { space } = useCrm();
  const all = fieldsOf(space, type).filter((f) => f.key !== 'firstName' && f.key !== 'lastName');
  const rest = all.filter((f) => !chosen.includes(f.key));
  const move = (i: number, by: number) => {
    const next = [...chosen];
    const [item] = next.splice(i, 1);
    next.splice(Math.max(0, Math.min(next.length, i + by)), 0, item);
    onChange(next);
  };
  return (
    <div className="crm-popover__body">
      <div className="crm-field-list">
        {chosen.map((key, i) => {
          const field = fieldOf(type, key, space);
          if (!field) return null;
          return (
            <div key={key} className="crm-field-list__row">
              <label>
                <input type="checkbox" checked disabled={key === 'name'} onChange={() => onChange(chosen.filter((k) => k !== key))} />
                {field.label}
              </label>
              {orderable && (
                <span className="crm-field-list__move">
                  <button type="button" className="crm-icon-btn" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${field.label} up`}>
                    <ArrowUp size={12} />
                  </button>
                  <button type="button" className="crm-icon-btn" disabled={i === chosen.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${field.label} down`}>
                    <ArrowDown size={12} />
                  </button>
                </span>
              )}
            </div>
          );
        })}
        {rest.map((field) => (
          <div key={field.key} className="crm-field-list__row" data-off="">
            <label>
              <input type="checkbox" checked={false} onChange={() => onChange([...chosen, field.key])} />
              {field.label}
            </label>
          </div>
        ))}
      </div>
      <div className="crm-popover__footer">
        <button type="button" className="btn-modern-ghost" onClick={onReset}>
          Reset to default
        </button>
      </div>
    </div>
  );
}

export const ViewControls: React.FC<ViewControlsProps> = ({ type, settings, onChange, records }) => {
  const { space } = useCrm();
  const defaults = defaultViewSettings(type);
  const patch = (p: Partial<ViewSettings>) => onChange({ ...settings, ...p });
  const grouped = settings.viewType === 'group' || settings.viewType === 'kanban';

  return (
    <div className="crm-controls">
      {grouped && (
        <label className="crm-control crm-control--select" title={settings.viewType === 'kanban' ? 'Columns by' : 'Group by'}>
          {settings.viewType === 'kanban' ? <LayoutGrid size={13} /> : <Rows3 size={13} />}
          <select value={settings.groupBy ?? defaults.groupBy} onChange={(e) => patch({ groupBy: e.target.value })} aria-label={settings.viewType === 'kanban' ? 'Columns by' : 'Group by'}>
            {groupableFields(space, type).map((key) => (
              <option key={key} value={key}>
                {settings.viewType === 'kanban' ? 'Columns: ' : 'Group: '}
                {fieldOf(type, key, space)?.label}
              </option>
            ))}
          </select>
        </label>
      )}

      <Popover>
        <PopoverTrigger render={<ControlButton count={settings.filters.length} title="Filter" />}>
          <Filter size={13} /> Filter
        </PopoverTrigger>
        <PopoverContent align="end" className="crm-popover" style={{ width: 560 }}>
          <FilterEditor type={type} filters={settings.filters} onChange={(filters) => patch({ filters })} records={records} />
        </PopoverContent>
      </Popover>

      <Popover>
        <PopoverTrigger render={<ControlButton count={settings.sort.length} title="Sort" />}>
          <ArrowUpDown size={13} /> Sort
        </PopoverTrigger>
        <PopoverContent align="end" className="crm-popover" style={{ width: 420 }}>
          <SortEditor type={type} sort={settings.sort} onChange={(sort) => patch({ sort })} />
        </PopoverContent>
      </Popover>

      <Popover>
        <PopoverTrigger render={<ControlButton title={settings.viewType === 'kanban' ? 'Card fields' : 'Columns'} />}>
          {settings.viewType === 'kanban' ? <ListFilter size={13} /> : <Columns3 size={13} />}
          {settings.viewType === 'kanban' ? 'Card fields' : 'Columns'}
        </PopoverTrigger>
        <PopoverContent align="end" className="crm-popover" style={{ width: 280 }}>
          {settings.viewType === 'kanban' ? (
            <FieldPicker type={type} chosen={settings.cardFields ?? defaults.cardFields ?? []} onChange={(cardFields) => patch({ cardFields })} onReset={() => patch({ cardFields: defaults.cardFields })} />
          ) : (
            <FieldPicker type={type} chosen={settings.columns} onChange={(columns) => patch({ columns })} onReset={() => patch({ columns: defaults.columns })} orderable />
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
};
