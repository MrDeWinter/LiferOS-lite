import React, { useState } from 'react';
import { Lock, Share2, Users } from 'lucide-react';
import type { DocumentNote, PageShare } from '../../types';
import { usePeople } from '../../lib/people';
import { pageAccess } from '../../lib/pageAccess';
import { Sheet } from '../ui/Sheet';

const ACCESS_LABEL: Record<'' | PageShare['role'], string> = { '': 'No access', viewer: 'Can view', editor: 'Can edit' };

/**
 * Sharing a page (online only): private until its owner shares it, to view or
 * to edit, with the people in this LiferOS. Someone it's shared with sees who
 * shared it and what they may do.
 */
export const PageShareControl: React.FC<{ doc: DocumentNote; onUpdateDoc: (docId: string, patch: Partial<DocumentNote>) => void }> = ({ doc, onUpdateDoc }) => {
  const { me, mode, people } = usePeople();
  const [open, setOpen] = useState(false);
  if (mode !== 'online') return null;

  const access = pageAccess(doc, me.id, mode);
  const shares = doc.sharedWith ?? [];
  if (access !== 'owner') {
    const owner = people.find((p) => p.id === doc.ownerId);
    return (
      <span className="page-share-chip" title="Shared with you">
        <Users size={12} /> {owner?.name ?? 'Someone'} shared this · {access === 'editor' ? 'you can edit' : 'view only'}
      </span>
    );
  }

  const others = people.filter((p) => p.id !== me.id);
  const setRole = (personId: string, role: '' | PageShare['role']) => {
    const rest = shares.filter((s) => s.personId !== personId);
    onUpdateDoc(doc.id, { sharedWith: role ? [...rest, { personId, role }] : rest });
  };

  return (
    <>
      <button type="button" className="btn-modern-ghost page-share-btn" onClick={() => setOpen(true)} title="Who can see this page">
        {shares.length ? <Users size={13} /> : <Lock size={13} />} {shares.length ? `Shared with ${shares.length}` : 'Private'}
        <Share2 size={12} style={{ opacity: 0.7 }} />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={`Share “${doc.title || 'Untitled'}”`} subtitle="Only you can see a page until you share it" width={500}>
        <div className="settings-content" style={{ overflow: 'visible' }}>
          {others.length === 0 ? (
            <p className="settings-note">Nobody else has joined this LiferOS yet. Invite people in Settings → People.</p>
          ) : (
            <ul className="settings-people-list">
              {others.map((p) => {
                const role = shares.find((s) => s.personId === p.id)?.role ?? '';
                return (
                  <li key={p.id} className="settings-person">
                    <span className="person-avatar" data-person={p.id}>
                      {p.avatar}
                    </span>
                    <span className="settings-person__text">
                      <span className="t-headline">{p.name}</span>
                      <span className="t-footnote">{[p.role, p.title].filter(Boolean).join(' · ') || p.email}</span>
                    </span>
                    <select className="settings-input" style={{ flex: 'none', width: 150 }} value={role} onChange={(e) => setRole(p.id, e.target.value as '' | PageShare['role'])} aria-label={`${p.name}’s access`}>
                      {(['', 'viewer', 'editor'] as const).map((r) => (
                        <option key={r} value={r}>
                          {ACCESS_LABEL[r]}
                        </option>
                      ))}
                    </select>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="settings-note">People you share with see this page in their Workspace, under Pages. Changes apply straight away, on every device. Only you can change who it’s shared with.</p>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="button" className="btn-modern-primary" onClick={() => setOpen(false)}>
              Done
            </button>
          </div>
        </div>
      </Sheet>
    </>
  );
};
