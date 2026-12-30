import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { confirmAction } from '../../lib/confirm';
import { TAG_COLORS, nextTagColor } from '../../lib/social/rules';
import { deleteTag, newTagId, saveTag } from '../../lib/social/store';
import type { SocialTag } from '../../lib/social/types';
import { CrmDialog } from '../crm/forms';

/** Tags: names and colours for sorting posts. Made here or in the composer. */

export { TAG_COLORS, nextTagColor };

export const TagDot: React.FC<{ color: string }> = ({ color }) => <span className="social-tagdot" style={{ background: `#${color}` }} aria-hidden="true" />;

export const TagsDialog: React.FC<{ open: boolean; onClose: () => void; personId: string; tags: SocialTag[]; postsWith: (tagId: string) => number }> = ({ open, onClose, personId, tags, postsWith }) => {
  const [name, setName] = useState('');

  const add = () => {
    const clean = name.trim().slice(0, 40);
    if (!clean || tags.some((t) => t.name.toLowerCase() === clean.toLowerCase())) return;
    void saveTag(personId, { id: newTagId(), name: clean, color: nextTagColor(tags) });
    setName('');
  };

  const remove = async (tag: SocialTag) => {
    const used = postsWith(tag.id);
    const ok = await confirmAction({
      title: `Delete the tag “${tag.name}”?`,
      description: used ? `It comes off ${used} post${used === 1 ? '' : 's'}. The posts stay.` : 'No post uses it.',
      confirmLabel: 'Delete',
    });
    if (ok) void deleteTag(personId, tag.id);
  };

  return (
    <CrmDialog open={open} onOpenChange={(o) => !o && onClose()} title="Tags" description="Mark posts by campaign, topic or whatever helps you find them again." width={460} onSubmit={add} footer={<button type="button" className="btn-modern-secondary" onClick={onClose}>Done</button>}>
      <ul data-wide className="social-tags-list">
        {tags.length === 0 && <li className="social-note">No tags yet.</li>}
        {tags.map((tag) => (
          <li key={tag.id} className="social-tags-list__row">
            <input type="color" aria-label={`Colour of ${tag.name}`} value={`#${tag.color}`} onChange={(e) => void saveTag(personId, { ...tag, color: e.target.value.replace('#', '').toUpperCase() })} />
            <input className="crm-input" aria-label="Tag name" defaultValue={tag.name} maxLength={40} onBlur={(e) => e.target.value.trim() && e.target.value !== tag.name && void saveTag(personId, { ...tag, name: e.target.value.trim() })} />
            <span className="social-note">{postsWith(tag.id)}</span>
            <button type="button" className="crm-icon-btn" onClick={() => void remove(tag)} aria-label={`Delete ${tag.name}`}>
              <Trash2 size={14} />
            </button>
          </li>
        ))}
      </ul>
      <div data-wide className="social-tags-list__add">
        <input className="crm-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="New tag" maxLength={40} aria-label="New tag" />
        <button type="submit" className="btn-modern-secondary" disabled={!name.trim()}>
          <Plus size={14} /> Add
        </button>
      </div>
    </CrmDialog>
  );
};
