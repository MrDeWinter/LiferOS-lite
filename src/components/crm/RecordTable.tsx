import React, { useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight } from 'lucide-react';
import type { CrmRecord, CrmRecordType, ViewSort } from '../../types/crm';
import { recordTitle, fieldOf, type FieldDef } from '../../lib/crm/schema';
import type { RecordGroup } from '../../lib/crm/query';
import { FieldValue, RecordAvatar } from './cells';
import { useCrm } from './CrmContext';
import { clickOnEnter } from '../../lib/press';

/**
 * The record engine's list (Frappe's list view): columns come from the view,
 * cells are drawn by field kind, a click opens the record, and checkboxes pick
 * rows for bulk actions. Clicking a column title sorts by it.
 */
interface RecordTableProps {
  type: CrmRecordType;
  records: CrmRecord[];
  columns: string[];
  sort: ViewSort[];
  onSortChange: (sort: ViewSort[]) => void;
  selected: Set<string>;
  onSelectedChange: (selected: Set<string>) => void;
  onOpen: (record: CrmRecord) => void;
  /** Group-by: rows are shown under a collapsible header per group (one table, so columns line up). */
  groups?: RecordGroup[];
}

export const RecordTable: React.FC<RecordTableProps> = ({ type, records, columns, sort, onSortChange, selected, onSelectedChange, onOpen, groups }) => {
  const { space, ctx, people } = useCrm();
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const fields = columns.map((key) => fieldOf(type, key, space)).filter((f): f is FieldDef => Boolean(f));
  const allSelected = records.length > 0 && records.every((r) => selected.has(r.id));

  const toggleAll = () => {
    const next = new Set(selected);
    records.forEach((r) => (allSelected ? next.delete(r.id) : next.add(r.id)));
    onSelectedChange(next);
  };
  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onSelectedChange(next);
  };
  const sortBy = (key: string) => {
    const current = sort[0]?.field === key ? sort[0].dir : null;
    onSortChange([{ field: key, dir: current === 'asc' ? 'desc' : 'asc' }]);
  };

  return (
    <div className="crm-table-wrap">
      <table className="crm-table">
        {(
          <thead>
            <tr>
              <th className="crm-table__check">
                <input type="checkbox" checked={allSelected} onChange={toggleAll} aria-label="Select all" />
              </th>
              {fields.map((field) => {
                const active = sort[0]?.field === field.key ? sort[0].dir : null;
                return (
                  <th key={field.key} data-numeric={field.numeric ? '' : undefined} aria-sort={active === 'asc' ? 'ascending' : active === 'desc' ? 'descending' : 'none'}>
                    <button type="button" className="crm-table__sort" onClick={() => sortBy(field.key)}>
                      {field.label}
                      {active === 'asc' && <ArrowUp size={11} />}
                      {active === 'desc' && <ArrowDown size={11} />}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
        )}
        {(groups ?? [{ key: '__all', label: '', records }]).map((group) => {
          const isCollapsed = collapsed.has(group.key);
          return (
            <tbody key={group.key}>
              {groups && (
                <tr className="crm-table__group">
                  <td colSpan={fields.length + 1}>
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsed((prev) => {
                          const next = new Set(prev);
                          if (next.has(group.key)) next.delete(group.key);
                          else next.add(group.key);
                          return next;
                        })
                      }
                      aria-expanded={!isCollapsed}
                    >
                      {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                      {group.color && <span className="crm-pill" data-color={group.color} style={{ padding: 0, border: 0, background: 'none' }}><span className="crm-pill__dot" /></span>}
                      {group.label}
                      <span className="crm-table__group-count">{group.records.length}</span>
                    </button>
                  </td>
                </tr>
              )}
              {!isCollapsed &&
                group.records.map((record) => (
                  <tr key={record.id} tabIndex={0} onKeyDown={clickOnEnter} onClick={() => onOpen(record)} data-selected={selected.has(record.id) ? '' : undefined}>
                    <td className="crm-table__check" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" checked={selected.has(record.id)} onChange={() => toggle(record.id)} aria-label={`Select ${recordTitle(record)}`} />
                    </td>
                    {fields.map((field) => (
                      <td key={field.key} data-numeric={field.numeric ? '' : undefined} data-name={field.key === 'name' ? '' : undefined}>
                        {field.key === 'name' ? (
                          <span className="crm-cell__name">
                            <RecordAvatar record={record} />
                            <span className="crm-cell__title">{recordTitle(record)}</span>
                          </span>
                        ) : (
                          <FieldValue field={field} record={record} space={space} lookup={ctx.lookup} people={people} interactive={false} />
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
            </tbody>
          );
        })}
      </table>
    </div>
  );
};
