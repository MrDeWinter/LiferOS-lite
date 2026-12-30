import type { UserProfile } from '../types';
import type { Partner, PartnerRole } from '../types/kanban';

/**
 * The kanban's "partners" are LiferOS's own people — whoever is using
 * LiferOS is the one acting on the board, in their own colour.
 */

/** A name without a trailing note in brackets ("Alex (sample)" → "Alex"). */
export function shortName(fullName: string): string {
  return fullName.replace(/\s*\(.*\)\s*$/, '').trim() || fullName;
}

export function partnerFromUser(user: UserProfile, role: PartnerRole = 'editor'): Partner {
  return {
    id: user.id,
    username: user.id,
    name: shortName(user.name),
    role,
    avatar: user.avatar || shortName(user.name).charAt(0),
    color: user.color,
    isOnline: true,
  };
}
