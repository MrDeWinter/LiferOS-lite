import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import type { CrmRecord, CrmRecordType, Deal } from '../../types/crm';
import { fieldOf, recordTitle, type FieldDef } from '../../lib/crm/schema';
import { isDraggableGroupField, type RecordGroup } from '../../lib/crm/query';
import { formatMoneyCompact } from '../../lib/crm/format';
import { closeDatePassed } from '../../lib/crm/closeDates';
import { FieldValue, PersonChip, RecordAvatar, probabilityOf } from './cells';
import { useCrm } from './CrmContext';

/**
 * Kanban (Frappe's Kanban view): one column per stage — or per value of the
 * chosen field — with cards you drag between columns to change that value.
 * Deal columns show how much money is in them.
 */
interface KanbanBoardProps {
  type: CrmRecordType;
  groups: RecordGroup[];
  groupBy: string;
  cardFields: string[];
  onOpen: (record: CrmRecord) => void;
  /** Moves a record to a column; the page decides whether to ask for a lost reason first. */
  onMove: (record: CrmRecord, value: string) => void;
  onCreateIn: (value: string) => void;
  /** For people who can only view the space: no dragging, no adding. */
  readOnly?: boolean;
}

export const KanbanBoard: React.FC<KanbanBoardProps> = ({ type, groups, groupBy, cardFields, onOpen, onMove, onCreateIn, readOnly }) => {
  const { space, ctx, people } = useCrm();
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const movable = !readOnly && isDraggableGroupField(type, groupBy, space);
  const fields = cardFields.map((key) => fieldOf(type, key, space)).filter((f): f is FieldDef => Boolean(f));
  const byId = new Map(groups.flatMap((g) => g.records.map((r) => [r.id, r] as const)));

  const columnTotal = (records: CrmRecord[]) => {
    const deals = records.filter((r): r is Deal => r.type === 'deal' && r.value?.currency === space.currency);
    if (deals.length === 0) return null;
    const amount = deals.reduce((sum, d) => sum + (d.value?.amount ?? 0), 0);
    const weighted = deals.reduce((sum, d) => sum + (d.value?.amount ?? 0) * ((probabilityOf(space, d) ?? 0) / 100), 0);
    return { amount, weighted };
  };

  return (
    <div className="crm-kanban">
      {groups.map((group) => {
        const total = type === 'deal' ? columnTotal(group.records) : null;
        return (
          <section
            key={group.key || '__none'}
            className="crm-kanban__col"
            data-over={over === group.key && dragging ? '' : undefined}
            onDragOver={(e) => {
              if (!movable || !dragging) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              if (over !== group.key) setOver(group.key);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver((o) => (o === group.key ? null : o));
            }}
            onDrop={(e) => {
              e.preventDefault();
              const record = byId.get(e.dataTransfer.getData('text/plain'));
              setOver(null);
              setDragging(null);
              if (record && movable) onMove(record, group.key);
            }}
            aria-label={`${group.label}, ${group.records.length}`}
          >
            <header className="crm-kanban__head">
              <span className="crm-kanban__title">
                {group.color && (
                  <span className="crm-pill" data-color={group.color} style={{ padding: 0, border: 0, background: 'none' }}>
                    <span className="crm-pill__dot" />
                  </span>
                )}
                {group.label}
                <span className="crm-kanban__count">{group.records.length}</span>
              </span>
              {movable && (
                <button type="button" className="crm-icon-btn" onClick={() => onCreateIn(group.key)} aria-label={`New in ${group.label}`} title={`New in ${group.label}`}>
                  <Plus size={14} />
                </button>
              )}
            </header>
            {total && (
              <div className="crm-kanban__total" title="Total value · expected (weighted by chance to win)">
                {formatMoneyCompact({ amount: total.amount, currency: space.currency })}
                <span> · expected {formatMoneyCompact({ amount: total.weighted, currency: space.currency })}</span>
              </div>
            )}
            <div className="crm-kanban__cards">
              {group.records.map((record) => (
                <article
                  key={record.id}
                  className="crm-card"
                  data-overdue={closeDatePassed(record, space) ? '' : undefined}
                  draggable={movable}
                  data-dragging={dragging === record.id ? '' : undefined}
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/plain', record.id);
                    e.dataTransfer.effectAllowed = 'move';
                    setDragging(record.id);
                  }}
                  onDragEnd={() => {
                    setDragging(null);
                    setOver(null);
                  }}
                  onClick={() => onOpen(record)}
                  onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onOpen(record)}
                  tabIndex={0}
                  role="button"
                  aria-label={`Open ${recordTitle(record)}${closeDatePassed(record, space) ? ', expected close date has passed' : ''}`}
                >
                  <div className="crm-card__title">
                    <RecordAvatar record={record} size={20} />
                    <span>{recordTitle(record)}</span>
                  </div>
                  {fields.length > 0 && (
                    <dl className="crm-card__fields">
                      {fields.map((field) => (
                        <div key={field.key}>
                          <dt>{field.label}</dt>
                          <dd>
                            <FieldValue field={field} record={record} space={space} lookup={ctx.lookup} people={people} interactive={false} />
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  <div className="crm-card__foot">
                    <PersonChip id={record.ownerId} people={people} compact />
                  </div>
                </article>
              ))}
              {group.records.length === 0 && <p className="crm-kanban__empty">{movable ? 'Drop here' : 'Nothing here'}</p>}
            </div>
          </section>
        );
      })}
    </div>
  );
};
