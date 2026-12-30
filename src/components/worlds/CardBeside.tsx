import React from 'react';
import { ArrowLeft, Map as MapIcon, Maximize2, Network, Sparkles, X } from 'lucide-react';
import { propertiesOf, typeOf, TYPE_COLOR_VAR } from '../../lib/worlds/model';
import { backBeside, closeBeside, openBeside, openCardPage, openMap, openTree } from '../../lib/worlds/nav';
import { nodeName } from '../../lib/worlds/trees';
import type { OpenWorld } from '../../lib/worlds/useWorld';
import { CardFace, TypeChip, TypeGlyph } from './WorldIcon';

/**
 * Beside the work (the CRM record page's side panel): a card in brief, opened from a name, a hover card, a search
 * result or anything else that points at a card, so the work stays where it was. A name that isn't a card yet offers
 * Make a card.
 */
export const CardBeside: React.FC<{ ow: OpenWorld; id: string; canBack: boolean; onMake: (name: string, typeId: string) => void }> = ({ ow, id, canBack, onMake }) => {
  const head = (title: string, card?: string) => (
    <div className="world-side__head">
      {canBack && (
        <button type="button" className="icon-btn" style={{ width: 28, height: 28 }} onClick={backBeside} aria-label="Back to the card before">
          <ArrowLeft size={14} />
        </button>
      )}
      <strong>{title}</strong>
      <span style={{ flex: 1 }} />
      {card && (
        <button type="button" className="icon-btn" style={{ width: 28, height: 28 }} onClick={() => openCardPage(card)} aria-label="Open as the main page" title="Open as the main page">
          <Maximize2 size={14} />
        </button>
      )}
      <button type="button" className="icon-btn" style={{ width: 28, height: 28 }} onClick={closeBeside} aria-label="Close">
        <X size={14} />
      </button>
    </div>
  );

  if (id.startsWith('spot:')) {
    const name = id.slice(5);
    const count = ow.spotted.find((s) => s.name === name)?.count ?? 0;
    return (
      <>
        {head('A name in your writing')}
        <div className="world-side__body">
          <div className="world-side__who">
            <span className="world-face world-face--spot" style={{ width: 56, height: 56 }} aria-hidden="true">
              <Sparkles size={18} />
            </span>
            <h2 className="t-title2">{name}</h2>
          </div>
          <p className="t-callout muted" style={{ margin: 0 }}>
            “{name}” comes up {count > 1 ? `${count} times ` : ''}in this world’s writing but isn’t a card yet. Make one and every mention links to it.
          </p>
          {ow.canEdit && (
            <div>
              <div className="world-section__title">Make it a…</div>
              <div className="world-typepick">
                {ow.world.types
                  .filter((t) => !t.parentId)
                  .map((t) => (
                    <button key={t.id} type="button" className="world-typepick__item" style={{ ['--world-tone' as string]: TYPE_COLOR_VAR[t.color] }} onClick={() => onMake(name, t.id)}>
                      <TypeGlyph icon={t.icon} size={13} /> {t.name}
                    </button>
                  ))}
              </div>
            </div>
          )}
        </div>
      </>
    );
  }

  const card = ow.byId.get(id);
  if (!card) {
    return (
      <>
        {head('Beside your work')}
        <div className="world-side__body">
          <p className="t-callout muted">That card isn’t in this world any more.</p>
        </div>
      </>
    );
  }
  const type = typeOf(ow.world, card.typeId);
  const facts = propertiesOf(ow.world.types, card.typeId)
    .map((p) => ({ p, v: card.values[p.id] }))
    .filter(({ v }) => v !== undefined && v !== '')
    .slice(0, 5);
  const text = ow.texts.get(card.id)?.text ?? '';
  const firstLines = text.split('\n').filter((l) => l.trim().length > 30).slice(0, 2).join(' ');
  const mentions = ow.mentionsOf(card.id);
  const places = ow.placesOf(card.id);
  const relations = ow.relationsOf(card.id).slice(0, 8);
  return (
    <>
      {head('Beside your work', card.id)}
      <div className="world-side__body">
        <div className="world-side__who">
          <CardFace card={card} type={type} size={56} />
          <div style={{ minWidth: 0 }}>
            <h2 className="t-title2" style={{ margin: 0 }}>{card.name}</h2>
            <div className="world-side__chips">
              <TypeChip type={type} />
              {card.aliases.slice(0, 2).map((a) => (
                <span key={a} className="t-subheadline">“{a}”</span>
              ))}
            </div>
          </div>
        </div>
        {firstLines && <p className="world-quote">{firstLines.length > 260 ? `${firstLines.slice(0, 260)}…` : firstLines}</p>}
        {facts.length > 0 && (
          <dl className="world-facts world-facts--side">
            {facts.map(({ p, v }) => (
              <React.Fragment key={p.id}>
                <dt>{p.name}</dt>
                <dd>
                  {p.kind === 'reference'
                    ? (Array.isArray(v) ? v : [String(v)]).map((rid, i) => {
                        const r = ow.byId.get(rid);
                        return (
                          <React.Fragment key={rid}>
                            {i > 0 && ', '}
                            {r ? (
                              <button type="button" className="world-inline-link" onClick={() => openBeside(r.id)}>
                                {r.name}
                              </button>
                            ) : (
                              rid
                            )}
                          </React.Fragment>
                        );
                      })
                    : Array.isArray(v)
                      ? v.join(', ')
                      : String(v)}
                </dd>
              </React.Fragment>
            ))}
          </dl>
        )}
        <button type="button" className="btn-modern-secondary" onClick={() => openCardPage(card.id)}>
          <Maximize2 size={13} /> Open {card.name}
        </button>
        {relations.length > 0 && (
          <div>
            <h3 className="world-section__title">Relations</h3>
            <dl className="world-facts world-facts--side">
              {relations.map((r, i) => (
                <React.Fragment key={i}>
                  <dt>{r.says}</dt>
                  <dd>
                    {r.other.cardId && ow.byId.has(r.other.cardId) ? (
                      <button type="button" className="world-inline-link" onClick={() => openBeside(r.other.cardId!)}>
                        {ow.byId.get(r.other.cardId)!.name}
                      </button>
                    ) : (
                      nodeName(r.other, (id) => ow.byId.get(id)?.name)
                    )}{' '}
                    <button type="button" className="world-inline-link t-footnote" title={`Open ${r.tree.name}`} onClick={() => openTree(r.tree.id, { versionId: r.version.id, focus: r.other.id })}>
                      <Network size={10} />
                    </button>
                  </dd>
                </React.Fragment>
              ))}
            </dl>
          </div>
        )}
        {places.length > 0 && (
          <div>
            <h3 className="world-section__title">On maps</h3>
            <div className="world-chiprow">
              {places.map((pl) => (
                <button
                  key={`${pl.map.id}-${pl.id}`}
                  type="button"
                  className="crm-chip"
                  onClick={() => openMap(pl.map.id, { focus: pl.id })}
                >
                  <MapIcon size={13} /> {pl.map.name}
                </button>
              ))}
            </div>
          </div>
        )}
        <div>
          <h3 className="world-section__title">Mentioned in{mentions.length ? ` · ${mentions.length}` : ''}</h3>
          {mentions.length ? (
            <div className="world-mentions">
              {mentions.slice(0, 6).map((m) => {
                const from = ow.byId.get(m.fromId);
                if (!from) return null;
                return (
                  <button key={`${m.fromId}-${m.via}-${m.context}`} type="button" onClick={() => openBeside(from.id)}>
                    <small>
                      {from.name}
                      {m.via === 'property' ? ` · ${m.context}` : ''}
                    </small>
                    {m.via === 'text' && m.context && <span>{m.context}</span>}
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="t-subheadline" style={{ margin: 0 }}>Nothing names {card.name} yet.</p>
          )}
        </div>
      </div>
    </>
  );
};
