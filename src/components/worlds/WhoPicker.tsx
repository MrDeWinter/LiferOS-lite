import React, { useEffect, useRef, useState } from 'react';
import { User } from 'lucide-react';
import { newId, typeOf, TYPE_COLOR_VAR } from '../../lib/worlds/model';
import { saveCard } from '../../lib/worlds/store';
import type { OpenWorld } from '../../lib/worlds/useWorld';
import { CardFace, TypeGlyph } from './WorldIcon';

/**
 * "Who is it?": a small search over the world's cards that picks one, makes a new card of a type, or keeps just a
 * name. Used where a tree gets a person and a timeline gets an event. Escape or a click away closes it.
 */
export const WhoPicker: React.FC<{
  ow: OpenWorld;
  at: { x: number; y: number };
  placeholder: string;
  /** Cards already there, shown last and marked. */
  already?: Set<string>;
  alreadyLabel?: string;
  /** Types offered first when making a card (people for a tree). */
  preferType?: RegExp;
  nameLabel?: string;
  onClose: () => void;
  onChoose: (who: { cardId: string } | { name: string }) => void;
}> = ({ ow, at, placeholder, already = new Set(), alreadyLabel = 'already here', preferType, nameLabel = 'Just a name', onClose, onChoose }) => {
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: PointerEvent) => ref.current && !ref.current.contains(e.target as Node) && onClose();
    const t = window.setTimeout(() => window.addEventListener('pointerdown', away), 0);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('pointerdown', away);
    };
  }, [onClose]);
  const query = q.trim().toLowerCase();
  const cards = ow.cards
    .filter((c) => !query || c.name.toLowerCase().includes(query) || c.aliases.some((a) => a.toLowerCase().includes(query)))
    .sort((a, b) => Number(already.has(a.id)) - Number(already.has(b.id)) || Number(preferType ? !preferType.test(typeOf(ow.world, a.typeId)?.name ?? '') : 0) - Number(preferType ? !preferType.test(typeOf(ow.world, b.typeId)?.name ?? '') : 0) || a.name.localeCompare(b.name))
    .slice(0, 7);
  const tops = ow.world.types.filter((t) => !t.parentId).sort((a, b) => Number(preferType ? !preferType.test(a.name) : 0) - Number(preferType ? !preferType.test(b.name) : 0));
  const make = async (typeId: string) => {
    const id = newId('card');
    await saveCard({ id, worldId: ow.world.id, name: q.trim(), typeId, html: typeOf(ow.world, typeId)?.template ?? '', aliases: [], values: {} });
    onChoose({ cardId: id });
  };
  return (
    <div ref={ref} className="menu-surface world-map__ask" style={{ left: Math.max(8, at.x - 140), top: at.y + 14 }} role="group" aria-label={placeholder}>
      <input
        className="crm-input"
        autoFocus
        placeholder={placeholder}
        aria-label={placeholder}
        value={q}
        maxLength={120}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose();
          if (e.key === 'Enter' && query) {
            const exact = cards.find((c) => c.name.toLowerCase() === query) ?? cards[0];
            if (exact) onChoose({ cardId: exact.id });
            else onChoose({ name: q.trim() });
          }
        }}
      />
      {cards.map((c) => (
        <button key={c.id} type="button" className="menu-item" onClick={() => onChoose({ cardId: c.id })}>
          <CardFace card={c} type={typeOf(ow.world, c.typeId)} size={20} />
          <span style={{ flex: 1, minWidth: 0 }}>{c.name}</span>
          {already.has(c.id) && <span className="menu-item__sub">{alreadyLabel}</span>}
        </button>
      ))}
      {q.trim() && (
        <>
          <div className="menu-separator" />
          {ow.canEdit && (
            <>
              <div className="menu-label">Make “{q.trim()}” a…</div>
              <div className="world-typepick" style={{ padding: '0 0.4rem 0.3rem' }}>
                {tops.map((t) => (
                  <button key={t.id} type="button" className="world-typepick__item" style={{ ['--world-tone' as string]: TYPE_COLOR_VAR[t.color] }} onClick={() => void make(t.id)}>
                    <TypeGlyph icon={t.icon} size={12} /> {t.name}
                  </button>
                ))}
              </div>
            </>
          )}
          <button type="button" className="menu-item" onClick={() => onChoose({ name: q.trim() })}>
            <User size={14} /> {nameLabel}: {q.trim()}
          </button>
        </>
      )}
    </div>
  );
};
