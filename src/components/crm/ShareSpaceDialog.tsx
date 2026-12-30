import React, { useEffect } from 'react';
import type { SpaceRole } from '../../types/crm';
import { setSpaceAccess, useCrmState, type SpaceAccess } from '../../lib/crm/store';
import { refreshOnlinePeople } from '../../lib/supabase';
import { CrmDialog } from './forms';
import { firstName, useCrm } from './CrmContext';

/**
 * Share a space with the other people in LiferOS. A space is private until
 * someone is added here; they then see everything in it, and nothing else in
 * your CRM.
 */

export const ACCESS_LABEL: Record<SpaceAccess, string> = {
  owner: 'Owner',
  viewer: 'Can view and comment',
  editor: 'Can edit',
  admin: 'Can edit and share',
};

/** Short form for the sidebar ("Anna’s · View only"). */
export const ACCESS_SHORT: Record<SpaceAccess, string> = {
  owner: 'Owner',
  viewer: 'View only',
  editor: 'Can edit',
  admin: 'Can edit and share',
};

const ROLES: SpaceRole[] = ['viewer', 'editor', 'admin'];

export const ShareSpaceDialog: React.FC<{ open: boolean; onOpenChange: (open: boolean) => void }> = ({ open, onOpenChange }) => {
  const { personId, people, space } = useCrm();
  const online = useCrmState().source === 'online';
  // Online, someone may have created their account since the list was read.
  useEffect(() => {
    if (open) refreshOnlinePeople();
  }, [open]);
  const owner = people[space.ownerId];
  const others = Object.entries(people).filter(([id]) => id !== space.ownerId);

  const avatar = (id: string, text: string) => (
    <span className="person-avatar crm-share__avatar" data-person={id} aria-hidden="true">
      {text}
    </span>
  );
  const you = (id: string) => (id === personId ? <span className="crm-share__you"> (you)</span> : null);

  return (
    <CrmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Share “${space.name}”`}
      description="People you add see everything in this space: its leads, deals, contacts, organizations, notes and tasks. Your other spaces stay private."
      width={520}
      footer={
        <button type="button" className="btn-modern-primary" onClick={() => onOpenChange(false)}>
          Done
        </button>
      }
    >
      <ul className="crm-share">
        <li className="crm-share__row">
          {avatar(space.ownerId, owner?.avatar ?? '?')}
          <span className="crm-share__name">
            {owner ? firstName(owner.name) : 'Someone else'}
            {you(space.ownerId)}
          </span>
          <span className="crm-share__owner">Owner</span>
        </li>
        {others.map(([id, person]) => {
          const role = space.members.find((m) => m.personId === id)?.role;
          return (
            <li key={id} className="crm-share__row" data-shared={role ? '' : undefined}>
              {avatar(id, person.avatar)}
              <span className="crm-share__name">
                {firstName(person.name)}
                {you(id)}
              </span>
              <label className="crm-control crm-control--select">
                <select
                  value={role ?? ''}
                  // Changing your own access here could lock you out; "Leave this space" is the way out.
                  disabled={id === personId}
                  onChange={(e) => setSpaceAccess(personId, space.id, id, (e.target.value || null) as SpaceRole | null)}
                  aria-label={`${firstName(person.name)}’s access`}
                >
                  <option value="">No access</option>
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ACCESS_LABEL[r]}
                    </option>
                  ))}
                </select>
              </label>
            </li>
          );
        })}
      </ul>
      {others.length === 0 && <p className="crm-share__note">There’s nobody else in LiferOS to share with yet.</p>}
      <p className="crm-share__note">
        {online
          ? 'Changes apply straight away, on every device. Someone who isn’t listed hasn’t created their account yet.'
          : 'Changes apply straight away. The CRM is saved in this browser for now, so a shared space shows up when that person switches to their LiferOS profile on this computer. To share across devices, set up the online account in Settings.'}
      </p>
    </CrmDialog>
  );
};
