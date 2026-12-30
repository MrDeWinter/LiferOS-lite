import React, { useEffect, useRef, useState } from 'react';
import { Archive, Clock, Clock3, EyeOff, Undo2, Wand2, Frame, ImagePlus, Map as MapIcon, Network, Plus, Trash2, X } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { cardPicture } from '../../lib/images';
import { confirmAction } from '../../lib/confirm';
import { hasEraVersion, withChangeIn, withoutEra, withPatchIn, LIMITS, propertiesOf, typeAndBelow, typeLine, typeOf, type Card, type PropertyDef, type PropertyValue, TYPE_COLOR_VAR } from '../../lib/worlds/model';
import { openBeside, openCanvas, openCardPage, openMap, openTimeline, openTree, openView } from '../../lib/worlds/nav';
import { dateName } from '../../lib/worlds/calendar';
import { eventName } from '../../lib/worlds/timelines';
import { nodeName } from '../../lib/worlds/trees';
import { archiveCard, saveCard } from '../../lib/worlds/store';
import type { OpenWorld } from '../../lib/worlds/useWorld';
import { CardEditor } from './CardEditor';
import { noteWordsWritten } from '../../lib/temple/sources';
import { GuidedDialog, guidedBefore } from './GuidedDialog';
import { isEmptyCard } from '../../lib/worlds/guided';
import { usePeople } from '../../lib/people';
import { cursorColor } from '../../lib/collab/usePageRoom';
import { localRoomsOn } from '../../lib/collab/transports';
import { useWorldRoom } from '../../lib/worlds/useWorldRoom';
import { CardFace, TypeChip, TypeGlyph } from './WorldIcon';
import { CardJourneys } from './MapJourneys';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Saves a card change a moment after the last keystroke, and at once when the card is left. */
function useDelayedSave(card: Card, onProblem: (p: string) => void, apply: (patch: Partial<Card>) => Card) {
  const waiting = useRef<{ patch: Partial<Card>; timer: number } | null>(null);
  const applyRef = useRef(apply);
  applyRef.current = apply;
  const flush = () => {
    const w = waiting.current;
    if (!w) return;
    window.clearTimeout(w.timer);
    waiting.current = null;
    saveCard(applyRef.current(w.patch)).catch((e) => onProblem(errorText(e)));
  };
  useEffect(() => flush, [card.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return {
    later: (patch: Partial<Card>, ms = 700) => {
      const w = waiting.current;
      if (w) window.clearTimeout(w.timer);
      waiting.current = { patch: { ...(w?.patch ?? {}), ...patch }, timer: window.setTimeout(flush, ms) };
    },
    now: (patch: Partial<Card>) => {
      const w = waiting.current;
      if (w) window.clearTimeout(w.timer);
      waiting.current = null;
      return saveCard(applyRef.current({ ...(w?.patch ?? {}), ...patch })).catch((e) => onProblem(errorText(e)));
    },
  };
}

export const CardPage: React.FC<{ ow: OpenWorld; card: Card }> = ({ ow, card }) => {
  const { world, canEdit } = ow;
  const type = typeOf(world, card.typeId);
  const [problem, setProblem] = useState('');
  // In an era, the page writes into the card's version there when it has one (withPatchIn); else into the card itself.
  const eraId = ow.era?.id;
  const base = ow.baseById.get(card.id) ?? card;
  const ownVersion = hasEraVersion(base, eraId);
  const save = useDelayedSave(card, setProblem, (patch) => withPatchIn(ow.baseById.get(card.id) ?? card, eraId, patch));
  // A shared world's card is written together live (as its chapters are).
  const { me, mode, client } = usePeople();
  const online = mode === 'online' ? client : null;
  const sharedNow = online ? world.members.length > 0 : localRoomsOn();
  const who = { id: me.id, name: me.name.split(' ')[0] || me.name, color: cursorColor(me.id) };
  const room = useWorldRoom({ worldId: world.id, roomKey: ownVersion ? `${card.id}:era:${eraId}:text` : `${card.id}:text`, enabled: sharedNow && canEdit, user: who, client: online });
  const live = room.state === 'ready' && room.room ? { room: room.room, user: { name: who.name, color: who.color } } : null;
  const [name, setName] = useState(card.name);
  const [aliasDraft, setAliasDraft] = useState('');
  const [guided, setGuided] = useState(false);
  const [before, setBefore] = useState<string | null>(() => guidedBefore(card.id));
  useEffect(() => setBefore(guidedBefore(card.id)), [card.id, card.html]);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => setName(card.name), [card.id, card.name]);
  const parent = card.parentId ? ow.byId.get(card.parentId) : undefined;
  const children = ow.cards.filter((c) => c.parentId === card.id);
  const mentions = ow.mentionsOf(card.id);
  const places = ow.placesOf(card.id);
  const relations = ow.relationsOf(card.id);
  const moments = ow.momentsOf(card.id);
  const onCanvases = ow.canvases.flatMap((c) => c.objects.filter((o) => o.kind === 'embed' && o.of === 'card' && o.refId === card.id).slice(0, 1).map((o) => ({ canvas: c, objectId: o.id })));
  const props = propertiesOf(world.types, card.typeId);
  const line = typeLine(world.types, card.typeId).reverse();

  const addAlias = () => {
    const a = aliasDraft.trim();
    if (!a || card.aliases.some((x) => x.toLowerCase() === a.toLowerCase()) || a.toLowerCase() === card.name.toLowerCase()) return setAliasDraft('');
    void save.now({ aliases: [...card.aliases, a].slice(0, LIMITS.aliases) });
    setAliasDraft('');
  };

  return (
    <div className="world-pad">
      <nav className="world-crumbs" aria-label="Where this card is">
        <button type="button" onClick={() => openView('cards')}>Cards</button>
        {line.map((t) => (
          <React.Fragment key={t.id}>
            <span aria-hidden="true">›</span>
            <span>{t.plural}</span>
          </React.Fragment>
        ))}
        {parent && (
          <>
            <span aria-hidden="true">›</span>
            <button type="button" onClick={() => openCardPage(parent.id)}>{parent.name}</button>
          </>
        )}
      </nav>
      <div className="world-cardpage">
        <div className="world-cardpage__main">
          <input
            className="world-cardpage__name"
            aria-label="Name"
            value={name}
            readOnly={!canEdit}
            maxLength={LIMITS.name}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => (name.trim() ? name.trim() !== card.name && save.now({ name: name.trim() }) : setName(card.name))}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
          <div className="world-cardpage__meta">
            <TypeChip type={type} />
            {card.aliases.map((a) => (
              <span key={a} className="crm-chip world-alias">
                also “{a}”
                {canEdit && (
                  <button type="button" aria-label={`Remove the other name ${a}`} onClick={() => save.now({ aliases: card.aliases.filter((x) => x !== a) })}>
                    <X size={11} />
                  </button>
                )}
              </span>
            ))}
            {canEdit && (
              <input
                className="world-alias__add"
                placeholder="+ another name"
                aria-label="Add another name it goes by"
                value={aliasDraft}
                maxLength={LIMITS.alias}
                onChange={(e) => setAliasDraft(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addAlias()}
                onBlur={addAlias}
              />
            )}
            {(canEdit || card.secret) && (
              <button
                type="button"
                className="crm-chip world-secret"
                aria-pressed={!!card.secret}
                disabled={!canEdit}
                title={card.secret ? 'Kept out of every published site. Click to let sites have it.' : 'Keep this card out of every published site (its name isn’t linked there either)'}
                onClick={() => save.now({ secret: !card.secret || undefined })}
              >
                <EyeOff size={11} /> {card.secret ? 'Kept out of published sites' : 'Keep out of sites'}
              </button>
            )}
            {card.by && <span className="t-footnote">Last changed by {card.by}</span>}
          </div>
          {ow.era && (
            <div className="world-era-card" style={{ ['--world-hue' as string]: String(ow.era.hue ?? world.hue) }}>
              <Clock3 size={14} aria-hidden="true" />
              {ownVersion ? (
                <>
                  <span>
                    <strong>In {ow.era.name}</strong>: its own version here (its name, picture, facts and text). Other names and its type are the card’s own.
                  </span>
                  {canEdit && (
                    <button
                      type="button"
                      className="btn-modern-ghost"
                      onClick={async () => {
                        if (!(await confirmAction({ title: `Take away ${card.name}’s version in ${ow.era!.name}?`, description: 'In this era it’s then the card as it always is. Its version’s text and facts go.', confirmLabel: 'Take it away' }))) return;
                        await saveCard(withoutEra(base, ow.era!.id)).catch((e) => setProblem(String(e?.message ?? e)));
                      }}
                    >
                      Back to the card as it always is
                    </button>
                  )}
                </>
              ) : (
                <>
                  <span>
                    <strong>In {ow.era.name}</strong> it’s the card as it always is.
                  </span>
                  {canEdit && (
                    <>
                      <button type="button" className="btn-modern-secondary" onClick={() => void saveCard(withChangeIn(base, ow.era!.id, {}, { start: true })).catch((e) => setProblem(String(e?.message ?? e)))}>
                        Make a version for {ow.era.name}
                      </button>
                      <button type="button" className="btn-modern-ghost" title={`${card.name} isn’t there in ${ow.era.name} (not yet born, long gone)`} onClick={() => void saveCard(withChangeIn(base, ow.era!.id, { gone: true }, { start: true })).catch((e) => setProblem(String(e?.message ?? e)))}>
                        Not there then
                      </button>
                    </>
                  )}
                </>
              )}
            </div>
          )}
          {canEdit && (isEmptyCard(card.html, type?.template) || before !== null) && (
            <div className="world-guided__offer">
              {isEmptyCard(card.html, type?.template) ? (
                <button type="button" className="btn-modern-secondary" onClick={() => setGuided(true)}>
                  <Wand2 size={13} /> Fill it in with questions
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-modern-ghost"
                  title="Puts the card back as it was before your answers went in, with your answers still there"
                  onClick={async () => {
                    await save.now({ html: before ?? '' });
                    try {
                      const last = localStorage.getItem(`liferos.worlds.guided.v1.${card.id}.last`);
                      if (last) localStorage.setItem(`liferos.worlds.guided.v1.${card.id}`, last);
                    } catch {
                      // the answers weren't kept
                    }
                    sessionStorage.removeItem(`liferos.worlds.guided.before.v1.${card.id}`);
                    setBefore(null);
                    setGuided(true);
                  }}
                >
                  <Undo2 size={13} /> Back to the questions
                </button>
              )}
              <span className="t-footnote">{isEmptyCard(card.html, type?.template) ? 'Answer a few questions, typing or speaking; your words are sorted into its sections, nothing added.' : 'Your answers went in.'}</span>
            </div>
          )}
          <GuidedDialog open={guided} onOpenChange={setGuided} ow={ow} card={card} personId={me.id} onApply={(html) => void save.now({ html }).then(() => setBefore(guidedBefore(card.id)))} />
          {room.state === 'ready' && (
            <span className="live-pill" data-here={room.peers.length ? '' : undefined} style={{ alignSelf: 'flex-start' }}>
              <span className="live-pill__dot" aria-hidden="true" />
              Live{room.peers.length ? ` · ${room.peers.map((p) => p.user.name).join(', ')}` : ''}
            </span>
          )}
          {sharedNow && canEdit && room.state === 'joining' ? (
            <p className="t-footnote">Opening the card for writing together…</p>
          ) : (
          <CardEditor
            open={ow}
            card={card}
            live={live}
            onChange={(html) => save.later({ html })}
            onWords={(added) => noteWordsWritten(`worldcard:${card.id}`, card.name, added)}
            onUnlinkName={(n) => n.trim() && save.now({ unlinked: [...(card.unlinked ?? []), n.trim()] })}
          />
          )}
          {children.length > 0 && (
            <section className="surface-card world-section">
              <h2 className="world-section__title">Inside {card.name}</h2>
              <div className="world-chiprow">
                {children.map((c) => (
                  <button key={c.id} type="button" className="crm-chip" onClick={() => openCardPage(c.id)}>
                    <CardFace card={c} type={typeOf(world, c.typeId)} size={18} />
                    {c.name}
                  </button>
                ))}
              </div>
            </section>
          )}
          {places.length > 0 && (
            <section className="surface-card world-section">
              <h2 className="world-section__title">On maps · {places.length}</h2>
              <div className="world-chiprow">
                {places.map((pl) => (
                  <button key={`${pl.map.id}-${pl.id}`} type="button" className="crm-chip" onClick={() => openMap(pl.map.id, { focus: pl.id })}>
                    <MapIcon size={13} /> {pl.map.name}
                    {pl.kind === 'region' ? ' · a region' : pl.kind === 'decoration' ? ' · a placed asset' : ''}
                  </button>
                ))}
              </div>
            </section>
          )}
          <CardJourneys ow={ow} cardId={card.id} />
          {relations.length > 0 && (
            <section className="surface-card world-section">
              <h2 className="world-section__title">Relations · {relations.length}</h2>
              <div className="world-relations">
                {relations.map((r, i) => {
                  const other = r.other.cardId ? ow.byId.get(r.other.cardId) : undefined;
                  return (
                    <div key={i} className="world-relation">
                      <span className="t-subheadline">{r.says}</span>
                      {other ? (
                        <button type="button" className="crm-chip" onClick={() => openBeside(other.id)}>
                          <CardFace card={other} type={typeOf(world, other.typeId)} size={16} /> {other.name}
                        </button>
                      ) : (
                        <span className="crm-chip">{nodeName(r.other, (id) => ow.byId.get(id)?.name)}</span>
                      )}
                      <button type="button" className="world-inline-link t-footnote" onClick={() => openTree(r.tree.id, { versionId: r.version.id, focus: r.other.id })}>
                        <Network size={11} /> {r.tree.name}
                        {r.versions.length < r.tree.versions.length ? ` · ${r.versions.join(', ')}` : ''}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
          {moments.length > 0 && (
            <section className="surface-card world-section">
              <h2 className="world-section__title">On timelines · {moments.length}</h2>
              <div className="world-relations">
                {moments.map((m) => {
                  const ev = m.kind === 'event' ? m.timeline.events.find((e) => e.id === m.id) : undefined;
                  const age = m.kind === 'age' ? m.timeline.ages.find((a) => a.id === m.id) : undefined;
                  return (
                    <button key={`${m.timeline.id}-${m.id}`} type="button" className="world-relation world-relation--button" onClick={() => openTimeline(m.timeline.id, m.id)}>
                      <span className="t-subheadline">{dateName(ow.calendar, m.at)}{m.end ? ` – ${dateName(ow.calendar, m.end)}` : ''}</span>
                      <strong>{ev ? eventName(ev, (id) => ow.byId.get(id)?.name) : age?.name}</strong>
                      <span className="t-footnote">
                        <Clock size={11} /> {m.timeline.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
          {onCanvases.length > 0 && (
            <section className="surface-card world-section">
              <h2 className="world-section__title">On canvases · {onCanvases.length}</h2>
              <div className="world-chiprow">
                {onCanvases.map((p) => (
                  <button key={p.canvas.id} type="button" className="crm-chip" onClick={() => openCanvas(p.canvas.id, p.objectId)}>
                    <Frame size={13} /> {p.canvas.name}
                  </button>
                ))}
              </div>
            </section>
          )}
          <section className="surface-card world-section">
            <h2 className="world-section__title">Mentioned in{mentions.length ? ` · ${mentions.length}` : ''}</h2>
            {mentions.length ? (
              <div className="world-mentions">
                {mentions.map((m) => {
                  const from = ow.byId.get(m.fromId);
                  if (!from) return null;
                  return (
                    <button key={`${m.fromId}-${m.via}-${m.context}`} type="button" onClick={() => openBeside(from.id)}>
                      <small>
                        <CardFace card={from} type={typeOf(world, from.typeId)} size={16} /> {from.name}
                        {m.via === 'property' ? ` · ${m.context}` : m.times > 1 ? ` · ${m.times} times` : ''}
                      </small>
                      {m.via === 'text' && m.context && <span>{m.context}</span>}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="t-subheadline" style={{ margin: 0 }}>Nothing names {card.name} yet. Write the name anywhere in this world and it shows here.</p>
            )}
          </section>
          {problem && <p className="world-problem">{problem}</p>}
        </div>

        <aside className="world-infobox hud-panel" aria-label="Facts">
          <div className="world-infobox__art" style={{ ['--world-tone' as string]: TYPE_COLOR_VAR[type?.color ?? 'grey'] }}>
            <CardFace card={card} type={type} size={150} shape="portrait" />
            {canEdit && (
              <div className="world-infobox__picture">
                <button type="button" className="btn-modern-secondary" onClick={() => fileRef.current?.click()}>
                  <ImagePlus size={13} /> {card.picture ? 'Change picture' : 'Add a picture'}
                </button>
                {card.picture && (
                  <button type="button" className="icon-btn" aria-label="Remove the picture" onClick={() => save.now({ picture: undefined })}>
                    <Trash2 size={13} />
                  </button>
                )}
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    try {
                      setProblem('');
                      void save.now({ picture: await cardPicture(file, LIMITS.picture) });
                    } catch (err) {
                      setProblem(errorText(err));
                    }
                  }}
                />
              </div>
            )}
          </div>
          <dl className="world-facts">
            <dt>Type</dt>
            <dd>
              {canEdit ? (
                <select className="world-plain-select" aria-label="Type" value={card.typeId} onChange={(e) => save.now({ typeId: e.target.value })}>
                  {world.types.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.parentId ? '  ' : ''}
                      {t.name}
                    </option>
                  ))}
                </select>
              ) : (
                type?.name
              )}
            </dd>
            <dt>Part of</dt>
            <dd>
              {canEdit ? (
                <select className="world-plain-select" aria-label="Part of" value={card.parentId ?? ''} onChange={(e) => save.now({ parentId: e.target.value || undefined })}>
                  <option value="">Nothing</option>
                  {ow.cards
                    .filter((c) => c.id !== card.id && !isInside(ow, c.id, card.id))
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              ) : (
                parent?.name ?? '—'
              )}
            </dd>
            {props.map((p) => (
              <React.Fragment key={p.id}>
                <dt>{p.name}</dt>
                <dd>
                  <PropertyField ow={ow} card={card} def={p} value={card.values[p.id]} onChange={(v) => save.now({ values: withValue(card.values, p.id, v) })} />
                </dd>
              </React.Fragment>
            ))}
          </dl>
          {canEdit && (
            <div className="world-infobox__foot">
              <button
                type="button"
                className="btn-modern-ghost"
                onClick={() =>
                  archiveCard(card.id)
                    .then(() => openView('cards'))
                    .catch((e) => setProblem(errorText(e)))
                }
              >
                <Archive size={13} /> Archive
              </button>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};

function isInside(ow: OpenWorld, cardId: string, ancestorId: string): boolean {
  let p = ow.byId.get(cardId)?.parentId;
  const seen = new Set<string>();
  while (p && !seen.has(p)) {
    if (p === ancestorId) return true;
    seen.add(p);
    p = ow.byId.get(p)?.parentId;
  }
  return false;
}

function withValue(values: Card['values'], id: string, v: PropertyValue | undefined): Card['values'] {
  const next = { ...values };
  if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) delete next[id];
  else next[id] = v;
  return next;
}

/** One property's value, edited the way its kind is. */
export const PropertyField: React.FC<{ ow: OpenWorld; card: Card; def: PropertyDef; value: PropertyValue | undefined; onChange: (v: PropertyValue | undefined) => void }> = ({ ow, card, def, value, onChange }) => {
  const { canEdit, world } = ow;
  const [draft, setDraft] = useState(value === undefined ? '' : String(value));
  useEffect(() => setDraft(value === undefined || Array.isArray(value) ? '' : String(value)), [value, card.id]);

  if (def.kind === 'reference') {
    const ids = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
    const allowed = def.refType ? typeAndBelow(world.types, def.refType) : null;
    const choices = ow.cards.filter((c) => c.id !== card.id && !ids.includes(c.id) && (!allowed || allowed.has(c.typeId)));
    return (
      <span className="world-refs">
        {ids.map((id) => {
          const c = ow.byId.get(id);
          return (
            <span key={id} className="crm-chip">
              {c ? (
                <button type="button" className="world-refs__open" onClick={() => openBeside(c.id)}>
                  <CardFace card={c} type={typeOf(world, c.typeId)} size={16} />
                  {c.name}
                </button>
              ) : (
                <span>{id}</span>
              )}
              {canEdit && (
                <button type="button" aria-label={`Take ${c?.name ?? id} off`} onClick={() => onChange(def.many ? ids.filter((x) => x !== id) : undefined)}>
                  <X size={11} />
                </button>
              )}
            </span>
          );
        })}
        {canEdit && (def.many || ids.length === 0) && choices.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger render={<button type="button" className="world-refs__add" aria-label={`Add to ${def.name}`} />}>
              <Plus size={12} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="world-refs__menu">
              {choices.slice(0, 60).map((c) => (
                <DropdownMenuItem key={c.id} onClick={() => onChange(def.many ? [...ids, c.id] : c.id)}>
                  <TypeGlyph icon={typeOf(world, c.typeId)?.icon ?? 'sparkles'} /> {c.name}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {!canEdit && ids.length === 0 && '—'}
      </span>
    );
  }

  if (def.kind === 'choice') {
    const options = def.options ?? [];
    if (def.many) {
      const picked = Array.isArray(value) ? value : value ? [String(value)] : [];
      return (
        <span className="world-refs">
          {options.map((o) => (
            <button key={o} type="button" className="world-option" aria-pressed={picked.includes(o)} disabled={!canEdit} onClick={() => onChange(picked.includes(o) ? picked.filter((x) => x !== o) : [...picked, o])}>
              {o}
            </button>
          ))}
          {!options.length && <span className="t-footnote">No options yet (World settings → Card types)</span>}
        </span>
      );
    }
    return (
      <select className="world-plain-select" aria-label={def.name} disabled={!canEdit} value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(e.target.value || undefined)}>
        <option value="">—</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  }

  return (
    <input
      className="world-plain-input"
      aria-label={def.name}
      readOnly={!canEdit}
      inputMode={def.kind === 'number' ? 'decimal' : undefined}
      placeholder={canEdit ? (def.kind === 'date' ? 'e.g. 412 AS' : def.kind === 'number' ? '0' : '—') : '—'}
      value={draft}
      maxLength={LIMITS.value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== (value === undefined ? '' : String(value)) && onChange(draft.trim() ? (def.kind === 'number' ? Number(draft.replace(',', '.')) : draft.trim()) : undefined)}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
};
