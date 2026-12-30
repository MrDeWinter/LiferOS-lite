import React, { useRef, useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import type { PersonId } from '../../types';
import { confirmAction } from '../../lib/confirm';
import { describePicture, isPictureType, pictureProblem } from '../../lib/social/pictures';
import { newMediaId, removeMedia, saveMedia, saveMediaMeta, useSocialData } from '../../lib/social/store';
import { Thumb } from './parts';
import { Spot } from '../illustrations/Spot';

/** Social → Pictures: the pictures posts can use. Kept in this browser. */

const size = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

export const MediaView: React.FC<{ personId: PersonId }> = ({ personId }) => {
  const { media: all, posts } = useSocialData(personId);
  // Documents are kept with the pictures but belong to the posts that use them.
  const media = all.filter((m) => isPictureType(m.type));
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [over, setOver] = useState(false);

  const add = async (list: FileList | File[] | null) => {
    setProblem(null);
    for (const file of [...(list ?? [])]) {
      const bad = pictureProblem(file);
      if (bad) {
        setProblem(bad);
        continue;
      }
      await saveMedia(personId, { id: newMediaId(), name: file.name, type: file.type, size: file.size, createdAt: new Date().toISOString(), ...(await describePicture(file)) }, file);
    }
  };

  const usedBy = (id: string) => posts.filter((p) => [p.original, ...Object.values(p.versions)].some((v) => v.parts.some((part) => part.mediaIds.includes(id)))).length;

  const remove = async (id: string, name: string) => {
    const used = usedBy(id);
    const ok = await confirmAction({
      title: `Delete “${name}”?`,
      description: used ? `${used} post${used === 1 ? ' uses' : 's use'} it. ${used === 1 ? 'It' : 'They'} will need another picture before ${used === 1 ? 'it' : 'they'} can go out. Posts that already went out aren’t changed.` : 'No post uses it.',
      confirmLabel: 'Delete',
    });
    if (ok) void removeMedia(personId, [id]);
  };

  return (
    <div className="crm-view">
      <header className="crm-page-header">
        <nav className="crm-breadcrumbs" aria-label="Breadcrumb">
          <span className="crm-breadcrumbs__current">Pictures</span>
        </nav>
        <div className="crm-page-header__actions">
          <button type="button" className="btn-modern-primary" onClick={() => input.current?.click()}>
            <ImagePlus size={14} /> Add pictures
          </button>
        </div>
      </header>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/gif,image/webp" multiple hidden onChange={(e) => (void add(e.target.files), (e.target.value = ''))} />
      <div
        className="crm-view__body crm-view__body--padded social-scroll"
        data-over={over ? '' : undefined}
        onDragOver={(e) => (e.preventDefault(), setOver(true))}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => (e.preventDefault(), setOver(false), void add(e.dataTransfer.files))}
      >
        {problem && (
          <p className="crm-banner social-inline-banner" data-tone="error" role="alert">
            {problem}
          </p>
        )}
        {media.length === 0 ? (
          <div className="crm-empty">
            <Spot kind="pictures" />
            <strong>No pictures yet</strong>
            <p>Add JPEG, PNG, GIF or WebP pictures, or drop them here. Each can be up to 20 MB; LiferOS makes one smaller when a network needs it.</p>
            <button type="button" className="btn-modern-primary" onClick={() => input.current?.click()}>
              <ImagePlus size={14} /> Add pictures
            </button>
          </div>
        ) : (
          <ul className="social-media">
            {media.map((m) => (
              <li key={m.id}>
                <Thumb personId={personId} id={m.id} alt={m.alt ?? m.name} className="social-media__thumb" />
                <div className="social-media__info">
                  <strong title={m.name}>{m.name}</strong>
                  <span>
                    {size(m.size)}
                    {m.width && m.height ? ` · ${m.width}×${m.height}` : ''}
                    {usedBy(m.id) ? ` · used in ${usedBy(m.id)} post${usedBy(m.id) === 1 ? '' : 's'}` : ''}
                  </span>
                  <input
                    className="crm-input"
                    placeholder="Describe it (for screen readers)"
                    aria-label={`Description of ${m.name}`}
                    defaultValue={m.alt ?? ''}
                    maxLength={1500}
                    onBlur={(e) => (m.alt ?? '') !== e.target.value.trim() && void saveMediaMeta(personId, { ...m, alt: e.target.value.trim() || undefined })}
                  />
                </div>
                <button type="button" className="crm-icon-btn" onClick={() => void remove(m.id, m.name)} aria-label={`Delete ${m.name}`}>
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};
