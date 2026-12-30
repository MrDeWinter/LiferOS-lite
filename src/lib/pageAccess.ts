import type { PageShare, PersonId } from '../types';

export type PageAccess = 'owner' | 'editor' | 'viewer';

/**
 * What you may do with a page or notebook. Online it belongs to whoever made
 * it, and one shared with you opens to view or to edit. On this computer every
 * profile may change everything, as before.
 */
export function pageAccess(item: { ownerId?: PersonId; sharedWith?: PageShare[] }, personId: PersonId, mode: 'online' | 'local'): PageAccess {
  if (mode === 'local' || !item.ownerId || item.ownerId === personId) return 'owner';
  return item.sharedWith?.find((s) => s.personId === personId)?.role ?? 'viewer';
}

/**
 * What taking a page out of your list means: your own page is deleted; a page
 * shared with you only leaves your list (its owner keeps it).
 */
export function removePageWording(
  item: { title?: string; ownerId?: PersonId; sharedWith?: PageShare[] },
  personId: PersonId,
  mode: 'online' | 'local',
  people: { id: PersonId; name: string }[],
): { menuLabel: string; title: string; description: string; confirmLabel: string } {
  const name = item.title || 'Untitled';
  if (pageAccess(item, personId, mode) === 'owner') {
    return { menuLabel: 'Delete Page', title: `Delete "${name}"?`, description: "The page and everything on it will be removed. This can't be undone.", confirmLabel: 'Delete Page' };
  }
  const owner = people.find((p) => p.id === item.ownerId)?.name || 'Its owner';
  return {
    menuLabel: 'Remove from My Pages',
    title: `Remove "${name}" from your pages?`,
    description: `${owner} shared it with you and keeps it. It stops being shared with you; they can share it again.`,
    confirmLabel: 'Remove',
  };
}
