import React from 'react';
import { Plus } from 'lucide-react';
import { SegmentedControl } from '../ui/SegmentedControl';
import { propertiesOf, typeAndBelow, typeOf, type Card, TYPE_COLOR_VAR } from '../../lib/worlds/model';
import { openCardPage, setWorldsNav, useWorldsNav } from '../../lib/worlds/nav';
import type { OpenWorld } from '../../lib/worlds/useWorld';
import { CardFace, TypeGlyph } from './WorldIcon';
import { Spot } from '../illustrations/Spot';

/** Every card of the world as a gallery of portraits or as a table, filtered by type. */
export const CardsView: React.FC<{ ow: OpenWorld; onNewCard: (typeId?: string) => void }> = ({ ow, onNewCard }) => {
  const nav = useWorldsNav();
  const { world, cards } = ow;
  const tops = world.types.filter((t) => !t.parentId);
  const filterIds = nav.typeFilter && world.types.some((t) => t.id === nav.typeFilter) ? typeAndBelow(world.types, nav.typeFilter) : null;
  const shown = filterIds ? cards.filter((c) => filterIds.has(c.typeId)) : cards;
  const countOf = (typeId: string) => {
    const ids = typeAndBelow(world.types, typeId);
    return cards.filter((c) => ids.has(c.typeId)).length;
  };
  // The table's columns: the properties the shown cards' types share most, at most four.
  const columns = (() => {
    const seen = new Map<string, { name: string; n: number }>();
    for (const c of shown) for (const p of propertiesOf(world.types, c.typeId)) {
      if (p.kind === 'reference') continue;
      const s = seen.get(p.id) ?? { name: p.name, n: 0 };
      s.n += 1;
      seen.set(p.id, s);
    }
    return [...seen.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 4).map(([id, s]) => ({ id, name: s.name }));
  })();
  const valueText = (c: Card, id: string) => {
    const v = c.values[id];
    return v === undefined ? '' : Array.isArray(v) ? v.join(', ') : String(v);
  };

  return (
    <div className="world-pad">
      <div className="world-listbar">
        <button type="button" className="crm-control" data-active={!filterIds ? '' : undefined} aria-pressed={!filterIds} onClick={() => setWorldsNav({ typeFilter: '' })}>
          All <span className="crm-sidebar__count">{cards.length}</span>
        </button>
        {tops.map((t) => (
          <button key={t.id} type="button" className="crm-control" data-active={nav.typeFilter === t.id ? '' : undefined} aria-pressed={nav.typeFilter === t.id} onClick={() => setWorldsNav({ typeFilter: t.id })}>
            <TypeGlyph icon={t.icon} size={13} /> {t.plural} <span className="crm-sidebar__count">{countOf(t.id)}</span>
          </button>
        ))}
        <span style={{ flex: 1 }} />
        <SegmentedControl<'gallery' | 'table'>
          ariaLabel="Show as"
          size="small"
          value={nav.cardsLook}
          onChange={(v) => setWorldsNav({ cardsLook: v })}
          options={[
            { value: 'gallery', label: 'Gallery' },
            { value: 'table', label: 'Table' },
          ]}
        />
      </div>

      {shown.length === 0 ? (
        <div className="world-empty">
          <Spot kind="worlds" />
          <p className="t-callout muted">{filterIds ? `No ${typeOf(world, nav.typeFilter)?.plural.toLowerCase() ?? 'cards'} yet.` : 'No cards yet.'}</p>
          {ow.canEdit && (
            <button type="button" className="btn-modern-primary" onClick={() => onNewCard(nav.typeFilter || undefined)}>
              <Plus size={14} /> New card
            </button>
          )}
        </div>
      ) : nav.cardsLook === 'gallery' ? (
        <div className="world-gallery">
          {shown.map((c) => {
            const type = typeOf(world, c.typeId);
            return (
              <button key={c.id} type="button" className="world-tile" onClick={() => openCardPage(c.id)}>
                <span className="world-tile__art" style={{ ['--world-tone' as string]: TYPE_COLOR_VAR[type?.color ?? 'grey'] }}>
                  {c.picture ? <img src={c.picture} alt="" /> : <CardFace card={c} type={type} size={64} />}
                </span>
                <span className="world-tile__cap">
                  <strong>{c.name}</strong>
                  <small>
                    {type?.name}
                    {c.parentId && ow.byId.get(c.parentId) ? ` · ${ow.byId.get(c.parentId)!.name}` : ''}
                  </small>
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="hud-panel" style={{ overflowX: 'auto', borderRadius: 'var(--radius-md)' }}>
          <table className="crm-table">
            <thead>
              <tr>
                <th scope="col"><span className="crm-table__sort" style={{ cursor: 'default' }}>Name</span></th>
                <th scope="col"><span className="crm-table__sort" style={{ cursor: 'default' }}>Type</span></th>
                <th scope="col"><span className="crm-table__sort" style={{ cursor: 'default' }}>Part of</span></th>
                {columns.map((col) => (
                  <th key={col.id} scope="col"><span className="crm-table__sort" style={{ cursor: 'default' }}>{col.name}</span></th>
                ))}
                <th scope="col"><span className="crm-table__sort" style={{ cursor: 'default' }}>Mentioned in</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((c) => (
                <tr key={c.id} onClick={() => openCardPage(c.id)}>
                  <td data-name="">
                    <button type="button" className="world-table__name" onClick={(e) => { e.stopPropagation(); openCardPage(c.id); }}>
                      <CardFace card={c} type={typeOf(world, c.typeId)} size={22} />
                      {c.name}
                    </button>
                  </td>
                  <td>{typeOf(world, c.typeId)?.name}</td>
                  <td>{c.parentId ? ow.byId.get(c.parentId)?.name ?? '' : ''}</td>
                  {columns.map((col) => (
                    <td key={col.id}>{valueText(c, col.id)}</td>
                  ))}
                  <td>{ow.mentionsOf(c.id).length || ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
