import { createContext, useContext } from 'react';
import type { CrmSpace, PersonId } from '../../types/crm';
import type { DisplayContext } from '../../lib/crm/display';
import type { CrmRoute } from '../../lib/crm/route';
import type { SpaceAccess } from '../../lib/crm/store';

/** A LiferOS person as the CRM shows them. */
export interface CrmPerson {
  name: string;
  avatar: string;
}

/** What every CRM screen needs: who is looking, the open space, and how to move around. */
export interface CrmContextValue {
  personId: PersonId;
  people: Record<string, CrmPerson>;
  space: CrmSpace;
  /** Owner, or the role the space was shared with this person in. */
  access: SpaceAccess;
  /** False for people who can only view (and comment on) this space. */
  canEdit: boolean;
  /** May change who the space is shared with. */
  canShare: boolean;
  /** For turning values into readable text (names for ids, labels for statuses). */
  ctx: DisplayContext;
  navigate: (route: CrmRoute, options?: { replace?: boolean }) => void;
}

export const CrmContext = createContext<CrmContextValue | null>(null);

export function useCrm(): CrmContextValue {
  const value = useContext(CrmContext);
  if (!value) throw new Error('useCrm() must be used inside the CRM');
  return value;
}

export const firstName = (name: string) => name.split(' (')[0];
