import React from 'react';
import { Check, UserPlus } from 'lucide-react';
import type { CrmRecord } from '../../types/crm';
import { updateRecord } from '../../lib/crm/store';
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { firstName, useCrm } from './CrmContext';

/** People who can see the space (its owner and members) — the only ones a record can be assigned to. */
export function useAssignablePeople() {
  const { space, people } = useCrm();
  return Object.entries(people).filter(([id]) => id === space.ownerId || space.members.some((m) => m.personId === id));
}

/** Frappe's "Assign to": who is working on this record, shown as stacked avatars, changed from a menu. */
export const AssignTo: React.FC<{ record: CrmRecord }> = ({ record }) => {
  const { personId, people, canEdit } = useCrm();
  const assignable = useAssignablePeople();
  const assigned = record.assignedTo.filter((id) => people[id]);
  const who = assigned.length ? `Assigned to ${assigned.map((id) => firstName(people[id].name)).join(', ')}` : 'Not assigned to anyone';

  if (!canEdit) {
    return assigned.length ? (
      <span className="crm-assign" data-static="" aria-label={who} title={who}>
        <span className="crm-assign__stack">
          {assigned.map((id) => (
            <span key={id} className="person-avatar" data-person={id}>
              {people[id].avatar}
            </span>
          ))}
        </span>
      </span>
    ) : null;
  }

  const toggle = (id: string) => {
    const next = record.assignedTo.includes(id) ? record.assignedTo.filter((x) => x !== id) : [...record.assignedTo, id];
    updateRecord(personId, record.id, { assignedTo: next } as Partial<CrmRecord>, people);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            className="crm-assign"
            aria-label={assigned.length ? `Assigned to ${assigned.map((id) => firstName(people[id].name)).join(', ')}` : 'Assign to someone'}
            title={assigned.length ? `Assigned to ${assigned.map((id) => firstName(people[id].name)).join(', ')}` : 'Assign to someone'}
          />
        }
      >
        {assigned.length ? (
          <span className="crm-assign__stack">
            {assigned.map((id) => (
              <span key={id} className="person-avatar" data-person={id}>
                {people[id].avatar}
              </span>
            ))}
          </span>
        ) : (
          <>
            <UserPlus size={13} /> Assign
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" style={{ minWidth: 220 }}>
        <DropdownMenuGroup>
          <DropdownMenuLabel>Assign to</DropdownMenuLabel>
          {assignable.map(([id, person]) => (
            <DropdownMenuItem key={id} onClick={() => toggle(id)} closeOnClick={false}>
              <span className="person-avatar" data-person={id} style={{ width: 20, height: 20, fontSize: '0.625rem' }}>
                {person.avatar}
              </span>
              {firstName(person.name)}
              {id === personId && <span style={{ color: 'var(--text-muted)' }}>(you)</span>}
              {record.assignedTo.includes(id) && <Check size={13} style={{ marginLeft: 'auto' }} />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        {assignable.length === 1 && (
          <p className="crm-menu-hint">Share this space to assign records to other people.</p>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
